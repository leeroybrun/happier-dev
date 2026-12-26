import { captureRuntimeDependencies } from './captured_runtime_dependencies.mjs';
import { removeOwnedDirectorySync, setBundleReadOnly } from '../utils/fs/fs.mjs';
import { removeOwnedDirectory } from '../utils/fs/remove_owned_directory.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { resolveStackSourceRuntimeDir, sourceBundleBuildLockPath, sourceRuntimeProducerBuildLockPath } from '../runtime/shared/runtime_paths.mjs';
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync } from 'node:fs';
import { chmod, cp, lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
import { tmpdir } from 'node:os';
import { runSourceBuildCommand, sourceBuildNodeArgs } from '../utils/proc/runSourceBuildCommand.mjs';
import { runWorkspaceBuildAdmission } from '../utils/proc/workspace_build_admission.mjs';
import { inspectWorkerDiskBudget } from '../utils/dev_targets/worker_disk_budget.mjs';
import { loadDevTargetExecutionConfig, resolveDevTargetExecutionPolicy } from '../utils/dev_targets/config.mjs';
import { isRepoStackIdentityName } from '../utils/stack/repo_stack_identity.mjs';
import { assertSharedDatabaseMigrationsApplied, SharedDatabaseMigrationError } from '../utils/server/shared_database_migration_gate.mjs';
import { filterCommittedMigrations } from './committed_migrations.mjs';
import { isWorkspaceBundleLockActive, withWorkspaceBundleLock } from '../../../../packages/cli-common/workspaceBundleLock.mjs';
import { isPidAlive, observePidLiveness } from '../utils/proc/pids.mjs';
import { getStackRuntimeProcessEntries, hasTrustedStackRuntimeLifecycle, isStackRuntimeProcessTrusted } from '../utils/stack/runtime_state.mjs';
import { EMBEDDED_FEATURE_POLICIES_OUTPUT, readWorkspaceBuildInputs, readSourceComponentBuildInputs, isSourceServerGeneratedInput } from '../utils/fs/workspaceBuildInputs.mjs';
import { readCachedFileDigestSync } from '../utils/fs/cached_file_digest.mjs';
import { writeJsonAtomic } from '../utils/fs/json.mjs';
import { withJsonOwnerFileLock } from '../utils/proc/jsonOwnerFileLock.mjs';
import { redactFailureDiagnostic, run, runCapture, runCaptureResult } from '../utils/proc/proc.mjs';
import { BuildInputDriftError, assertBuildInputDependencies, captureBuildInputFiles, isTerminalBuildFailure, mountCapturedWorkspaceDependencies, mountInstalledNodeModules, readBuildInputDependencies, readBuildInputIdentity, readTerminalBuildFailure, serializeTerminalBuildFailure, withBuildInputDependencies, withSingleTrailingBuildPass } from '../../../../scripts/workspaces/buildInputConvergence.mjs';
import { assertSourceRuntimeDependenciesCurrent, sourceRuntimeDependencyIdentityMatches } from '../../../../packages/cli-common/sourceRuntimeDependencies.mjs';
import { probeCliDistRuntimeImport } from '../utils/cli/cliDistIntegrity.mjs';
import { pendingSourceSelectionAwaitsActivation, retainPendingSourcePreparation, updatePendingSourcePreparationPhase } from '../runtime/shared/pending_source_start.mjs';
import { readBundledPluginPackageResourceRelativePaths } from '../../../../packages/cli-common/bundledPluginResources.mjs';
import { BUNDLED_PLUGIN_PUBLICATION_FAILURES_RELATIVE_PATH } from '../../../../packages/cli-common/bundledPluginPublicationPolicy.mjs';
import { HISTORICAL_TEMP_RETENTION_MS, isHistoricalTreeReferenced, reapHistoricalTempRoots } from '../utils/dev_targets/historical_temp_roots.mjs';
import { assertWebArtifactPayload } from '../runtime/shared/web_payload.mjs';
import { readPublishedSourceRuntimeRecord, readSelectedSourceRuntimeRecord, readSourceRuntimeBundleRecord, sourceBundleCandidatePath, sourceRuntimeCandidateKey, sourceRuntimeServerDependenciesAvailable } from '../runtime/shared/source_bundle_record.mjs';
import { resolveDependencyInstallRoot, resolveDependencyRefreshMarkerPath, resolveDependencyRefreshLockPath, withDependencyConsumption } from '../utils/proc/dependency_refresh.mjs';
import { diagnoseSourceReloadFailure, emitSourceReloadRefusal, isSourceBundleDiskRefusal, parseSourceReloadRefusalLine, recordSourceReloadRefusal } from '../runtime/shared/source_reload_refusal.mjs';
import { shareSourceImmutablePayload } from './source_immutable_payload.mjs';
import { readStaleServerGeneratedClients, resolveServerGeneratedClients } from './server_generated_clients.mjs';
import { emitSourceAuthorPackages, isFirstPartyBuiltInput } from './source_author_packages.mjs';
import { readSourceRuntimeDependencyIdentity } from './source_author_inputs.mjs';
import { buildSourceGuestPayload, readSourceGuestPayloadArchiveImports, readSourceGuestPayloadTargets, sourceGuestPayloadEnvironment } from './source_guest_payload.mjs';
import { readSourceRunnerPublicKey, resolveSourceRunnerServerDefine } from '../../../../scripts/pipeline/release/lib/source-runner-trust-root.mjs';
import { resolveRuntimeBuildAuthority } from '../runtime/shared/runtime_build_authority.mjs';
import { isCommittedSourceMode } from '../runtime/shared/runtime_mode.mjs';
import { readGreenSourceRuntimeCandidateGroups, sourceRuntimeCaptureUnavailable } from './source_runtime_last_green.mjs';
import { assertSourceReloadBundledPluginFailures } from '../runtime/launch/sourceReloadPluginFailures.mjs';
import { rememberSourceCaptureFailure, withSourceCaptureRetry } from './source_capture_retry.mjs';
import { readSourceSelectionPaths, readSourceSelectionRollbackPaths, sourceRecordReferencePaths } from '../runtime/shared/source_selection_rollback.mjs';
import { REVISION_DEPENDENCIES_MISMATCH_CODE, cloneTree, readRevisionServerClientRoots, resolveRevisionDependencyRoot, sourceRevisionTreesRoot, releaseRevisionInstallPins } from './source_revision_install.mjs';
// Link before the finite worker's top-level await: the tree owner imports this
// module too, so importing it during retirement would await our own completion.
import { isStoppedAppSeatStack, newestPublishedRevisionDir, sweepSourceRevisionBases } from './source_revision_tree.mjs';
import { assertControllerDiskFloor, COMMIT_GATE_DISK_LOW, CONTROLLER_DISK_FLOOR_BYTES } from '../../../../scripts/workspaces/commitGateDiskFloor.mjs';
import { resolveRuntimeRemoteServiceObservation } from '../utils/tui/runtime_placement_summary.mjs';
import { observeSourceRuntimePaths, readSourceRuntimeProcessCommands } from './source_runtime_processes.mjs';
import { applySourceRevision, canResolveSourceRevisions, parseSourceOverlayPaths, readSourceCaptureBuildInputs, readSourceRevisionDescriptor, resolveCommittedCheckoutCapture, resolveSourceRevisionIdentity, sourceRevisionIdentity, writeSourceRevisionDescriptor } from './source_revision.mjs';

import { SOURCE_CONDITION, SOURCE_RUNTIME_COMMONJS_BANNER, SOURCE_RUNTIME_COMMONJS_DEFINE, SOURCE_RUNTIME_OUTPUT_OPTIONS, assertSourceRuntimeCode, dropRedundantSourceRuntimeChunkImports, stripUnusedSourceRuntimeBanners, sourceExport, readWorkspacePackages, resolveWorkspaceSource, packageNameOfSpecifier, readCliSourceEntries, createCliSourceProjectionResolver, createWorkspaceSourceResolver, bundleCliSourceSidecars, runtimePackageExports } from '../../../../packages/cli-common/sourceRuntimeEntries.mjs';
export { setBundleReadOnly };
export { readWorkspacePackages, resolveWorkspaceSource } from '../../../../packages/cli-common/sourceRuntimeEntries.mjs';

const SHARED_SOURCE_INPUT_MANIFEST = '.source-runtime-shared-inputs.json';

/** Own only this preparation's allocations, including explicit worker exits. */
export async function withSourceRuntimeStaging(sourceRoot, prepare) {
  if (process.platform === 'linux') {
    const candidates = (await readdir(sourceRoot, { withFileTypes: true }))
      .filter(entry => entry.isDirectory() && /^(?:shared-inputs|revision)-/.test(entry.name)).map(entry => entry.name);
    if (candidates.length) await reapHistoricalTempRoots(sourceRoot, '/proc', { candidateNames: candidates,
      retainCandidate: directory => {
        const pid = /^(?:shared-inputs|revision)-(\d+)-/.exec(basename(directory))?.[1];
        return pid !== undefined && observePidLiveness(pid).status !== 'dead';
      } });
  }
  const directories = [];
  const cleanup = () => {
    for (const directory of directories) {
      try { removeOwnedDirectorySync(directory); }
      catch (error) { console.error(`[source-runtime] staging cleanup failed (${error.code ?? error.message})`); }
    }
  };
  // Existing worker interrupt handlers own graceful shutdown. In phases with
  // no handler, preserve the default signal exit after releasing our staging.
  const interrupts = ['SIGINT', 'SIGTERM'].map(signal => {
    const interrupt = () => {
      if (process.listenerCount(signal) !== 1) return;
      process.off(signal, interrupt);
      cleanup();
      process.kill(process.pid, signal);
    };
    process.on(signal, interrupt);
    return [signal, interrupt];
  });
  process.once('exit', cleanup);
  try {
    return await prepare(async prefix => {
      const directory = await mkdtemp(join(sourceRoot, `${prefix}${process.pid}-`));
      directories.push(directory);
      return directory;
    });
  } finally {
    for (const [signal, interrupt] of interrupts) process.off(signal, interrupt);
    process.off('exit', cleanup);
    cleanup();
  }
}

function logSourceRuntimePhase(component, phase, started, status, logger = console) {
  logger.error(`[source-bundle] phase=${phase} elapsedMs=${Math.round(performance.now() - started)} component=${component}${status ? ` status=${status}` : ''}`);
}

/** Both roles derive from one authored-input capture, including their imports
 * and manifests. Capturing only Protocol would mix it with later SDK/host bytes.
 * Installed third-party tools retain their existing dependency-publication owner. */
export async function captureSourceRuntimeSharedInputs({ repoDir, outputDir, components = ['server', 'daemon'], signal, env = process.env, revision,
  treesRoot = sourceRevisionTreesRoot(outputDir), revisionArchivePath, requestBaseArchive, dependencyRootDir: selectedDependencyRoot }) {
  const installPins = [];
  try {
  repoDir = resolve(repoDir);
  const descriptor = revision ? await readSourceRevisionDescriptor(revision.descriptorPath) : null;
  const dependencyRootDir = selectedDependencyRoot ?? (descriptor ? await resolveRevisionDependencyRoot({ pins: installPins, pinPath: outputDir, repoDir, descriptor, treesRoot,
    archivePath: revisionArchivePath, requestBaseArchive, env, signal }) : repoDir);
  const { ensureServerGeneratedProviderOutputs } = await import('../utils/proc/pm.mjs');
  if (!descriptor && components.includes('server')) await ensureServerGeneratedProviderOutputs(join(repoDir, 'apps/server'), repoDir, { env, quiet: true, signal });
  return await withBuildInputDependencies({ sourceDir: dependencyRootDir, env, signal }, async () => {
    let filesByComponent = {};
    let ownerDirsByComponent = {};
    const capture = await captureBuildInputFiles({ sourceDir: repoDir, captureDir: outputDir,
      readPaths: async () => {
        signal?.throwIfAborted();
        const inputs = Object.fromEntries(await Promise.all(components.map(async component => [
          component, await readSourceCaptureBuildInputs({ repoDir, component, descriptor })])));
        filesByComponent = Object.fromEntries(Object.entries(inputs).map(([component, { files }]) => [component, files]));
        ownerDirsByComponent = Object.fromEntries(Object.entries(inputs).map(([component, { workspaceDirs }]) => [component, workspaceDirs]));
        return [...new Set(Object.values(filesByComponent).flat())];
      } });
    if (!descriptor) capture.files = await filterCommittedMigrations({ repoDir, captureDir: outputDir, files: capture.files, env });
    const captured = new Set(capture.files);
    let revisionIdentity;
    if (descriptor) {
      // Both roles derive from the revision's one selected installation.
      const selectedFiles = Object.keys(filesByComponent).flatMap(component => descriptor.inputsByComponent?.[component]?.files ?? []);
      const restoredOwners = Object.fromEntries(Object.entries(ownerDirsByComponent).map(([component, dirs]) =>
        [component, descriptor.inputsByComponent?.[component] ? [] : dirs]));
      const files = await applySourceRevision({ captureDir: outputDir, sourceDir: dependencyRootDir,
        files: [...new Set([...capture.files, ...selectedFiles])],
        ownerDirs: [...new Set(Object.values(ownerDirsByComponent).flat())],
        restoreOwnerDirs: [...new Set(Object.values(restoredOwners).flat())], descriptor, env, signal });
      // Include inputs generated in the capture even when the checkout had no copy.
      const serverClientRoots = readRevisionServerClientRoots(outputDir);
      filesByComponent = Object.fromEntries(Object.entries(filesByComponent).map(([component, componentFiles]) => {
        const members = new Set(componentFiles);
        return [component, files.filter(path => members.has(path)
          || (path === EMBEDDED_FEATURE_POLICIES_OUTPUT && members.has('packages/protocol/package.json'))
          || (component === 'server' && (isSourceServerGeneratedInput(path)
            || serverClientRoots.some(dir => path.startsWith(`${dir}/`))))
          || (!captured.has(path) && restoredOwners[component].some(dir => path.startsWith(`${dir}/`))))];
      }));
      revisionIdentity = sourceRevisionIdentity(descriptor);
    } else {
      filesByComponent = Object.fromEntries(Object.entries(filesByComponent)
        .map(([component, files]) => [component, files.filter(path => captured.has(path))]));
    }
    const ownDependencies = dependencyRootDir && dependencyRootDir !== repoDir ? { dependencyRootDir } : {};
    await writeFile(join(outputDir, SHARED_SOURCE_INPUT_MANIFEST), JSON.stringify({
      filesByComponent: { server: [], daemon: [], ...filesByComponent }, capturedAt: capture.capturedAt,
      ...(revisionIdentity ? { revision: revisionIdentity } : {}), ...ownDependencies }));
    return { repoDir: realpathSync(outputDir), ...(revisionIdentity ? { revision: revisionIdentity } : {}) };
  });
  } finally {
    await releaseRevisionInstallPins(installPins);
  }
}

async function readSharedSourceInputManifest(sharedSourceInputs) {
  if (!sharedSourceInputs) return null;
  const manifest = JSON.parse(await readFile(join(sharedSourceInputs.repoDir, SHARED_SOURCE_INPUT_MANIFEST), 'utf8'));
  if (!manifest?.filesByComponent || !Array.isArray(manifest.filesByComponent.server)
      || !Array.isArray(manifest.filesByComponent.daemon)) {
    throw new Error('[source-bundle] invalid shared source input capture');
  }
  return manifest;
}

export async function captureSourceWebBuildInputs({ repoDir, outputDir, component = 'expo', signal, sharedSourceInputs, revision, includeGuestPayload = false, env = process.env, treesRoot = sourceRevisionTreesRoot(outputDir), requestBaseArchive, dependencyRootDir: selectedDependencyRoot }) {
  const installPins = [];
  try {
  repoDir = resolve(repoDir);
  const sharedManifest = await readSharedSourceInputManifest(sharedSourceInputs);
  const sourceDir = sharedSourceInputs?.repoDir ?? repoDir;
  const descriptor = !sharedManifest && revision ? await readSourceRevisionDescriptor(revision.descriptorPath) : null;
  const dependencyRootDir = sharedManifest?.dependencyRootDir ?? selectedDependencyRoot ?? (descriptor
    ? await resolveRevisionDependencyRoot({ pins: installPins, pinPath: outputDir, repoDir, descriptor, treesRoot, requestBaseArchive, env, signal }) : repoDir);
  const inputs = await readSourceCaptureBuildInputs({ repoDir: sourceDir, component, descriptor });
  const guestInputs = includeGuestPayload && component === 'server'
    ? await readSourceCaptureBuildInputs({ repoDir: sourceDir, component: 'daemon', descriptor }) : null;
  const workspaceDirs = [...new Set([...inputs.workspaceDirs, ...(guestInputs?.workspaceDirs ?? [])])];
  signal?.throwIfAborted();
  const started = performance.now();
  const capture = await captureBuildInputFiles({ sourceDir, captureDir: outputDir,
    readPaths: async () => {
      signal?.throwIfAborted();
      const files = sharedManifest ? sharedManifest.filesByComponent[component]
        : (await readSourceCaptureBuildInputs({ repoDir, component, descriptor })).files;
      return [...new Set([...files, ...(guestInputs ? sharedManifest?.filesByComponent.daemon ?? guestInputs.files : [])])];
    } });
  if (!descriptor && !sharedManifest && component === 'server') {
    capture.files = await filterCommittedMigrations({ repoDir, captureDir: outputDir, files: capture.files, env });
  }
  // A shared capture already holds the revision's bytes; a direct capture applies it here.
  if (descriptor) {
    const restoreOwnerDirs = [
      ...(descriptor.inputsByComponent?.[component] ? [] : inputs.workspaceDirs),
      ...(guestInputs && !descriptor.inputsByComponent?.daemon ? guestInputs.workspaceDirs : []),
    ];
    capture.files = await applySourceRevision({ captureDir: outputDir, sourceDir: dependencyRootDir,
      files: [...new Set([...capture.files, ...(descriptor.inputsByComponent?.[component]?.files ?? []),
        ...(guestInputs ? descriptor.inputsByComponent?.daemon?.files ?? [] : [])])],
      ownerDirs: workspaceDirs, restoreOwnerDirs, descriptor, env, signal });
  }
  const revisionIdentity = sharedManifest?.revision ?? (descriptor ? sourceRevisionIdentity(descriptor) : undefined);
  // The checkout's workspace list can name another lane's untracked package,
  // which the revision drops; mount only the workspaces the capture holds.
  const captured = descriptor ? new Set(capture.files) : null;
  await mountCapturedWorkspaceDependencies({ sourceDir: dependencyRootDir ?? repoDir, captureDir: outputDir,
    workspaceDirs: captured ? workspaceDirs.filter(dir => captured.has(`${dir.replaceAll('\\', '/')}/package.json`)) : workspaceDirs });
  if (component === 'expo') {
    const uiManifest = JSON.parse(await readFile(join(outputDir, 'apps/ui/package.json'), 'utf8'));
    const workspaces = await readWorkspacePackages(outputDir);
    const fromSource = createRequire(join(dependencyRootDir, 'apps/ui/package.json'));
    const fromCapture = createRequire(join(outputDir, 'apps/ui/package.json'));
    for (const name of Object.keys(uiManifest.dependencies ?? {})) {
      if (workspaces.has(name) || name.startsWith('@types/')) continue;
      try {
        let resolved;
        try { resolved = fromSource.resolve(name); }
        catch (error) {
          // Subpath-only packages intentionally have no root runtime export.
          if (error.code === 'ERR_PACKAGE_PATH_NOT_EXPORTED') continue;
          throw error;
        }
        await lstat(resolved);
        await lstat(fromCapture.resolve(name));
      } catch (cause) {
        if (!['MODULE_NOT_FOUND', 'ENOENT', 'ENOTDIR'].includes(cause.code)) throw cause;
        const error = new Error(`[source-ui] installed package input is missing: ${name}. Complete dependency refresh before capture.`, { cause });
        error.code = 'HAPPIER_EXPO_DEPENDENCIES_NOT_READY';
        throw error;
      }
    }
  }
  signal?.throwIfAborted();
  const log = component === 'expo' ? console.log : console.error;
  log(`[source-${component === 'expo' ? 'ui' : 'bundle'}] phase=input-capture elapsedMs=${Math.round(performance.now() - started)} files=${capture.files.length}`);
  // Node resolves an entry script's module URL through filesystem aliases.
  // Return that same physical root so /var/folders on macOS cannot skip a
  // generator's direct-entry guard against its /private/var module URL.
  const capturedRepoDir = realpathSync(outputDir);
  return { repoDir: capturedRepoDir, uiProjectDir: join(capturedRepoDir, 'apps/ui'), files: capture.files,
    capturedAt: sharedManifest?.capturedAt ?? capture.capturedAt, ...(revisionIdentity ? { revision: revisionIdentity } : {}),
    ...(dependencyRootDir !== repoDir ? { dependencyRootDir } : {}), inputIdentity: await readBuildInputIdentity({ sourceDir: outputDir, files: capture.files }) };
  } finally {
    await releaseRevisionInstallPins(installPins);
  }
}

async function linkInstalledDirectory(from, to) {
  if (!existsSync(from)) return;
  await mkdir(dirname(to), { recursive: true });
  await symlink(from, to, process.platform === 'win32' ? 'junction' : 'dir');
}

function isCompilerTracedSource(path) {
  return /^apps\/(?:cli\/src|server\/sources)\/.*\.[cm]?[jt]sx?$/.test(path)
    && !path.endsWith('/generatedBundledPluginManifests.ts');
}

async function sourceBundleFingerprint({ repoDir, identityRepoDir = repoDir, component, serverComponent, dbProvider, consumedPaths, sharedSourceInputs, env = process.env }) {
  const sharedManifest = await readSharedSourceInputManifest(sharedSourceInputs);
  const projectDir = join(sharedManifest?.dependencyRootDir ?? repoDir, 'apps', component === 'daemon' ? 'cli' : 'server');
  const esbuild = createRequire(pathToFileURL(join(projectDir, 'package.json')))('esbuild');
  const componentFiles = sharedManifest ? sharedManifest.filesByComponent[component]
    : (await readSourceComponentBuildInputs({ repoDir, component })).files;
  const exportGuestPayload = env.HAPPIER_DEV_GUEST_CLI_EXPORT === '1';
  const files = component === 'server' && exportGuestPayload
    ? [...new Set([...componentFiles, ...(sharedManifest?.filesByComponent.daemon
      ?? (await readSourceComponentBuildInputs({ repoDir, component: 'daemon' })).files)])] : componentFiles;
  const consumed = consumedPaths && new Set(consumedPaths);
  const guestPayloadTargets = component === 'daemon' || component === 'server' && exportGuestPayload ? readSourceGuestPayloadTargets(env) : null;
  const fingerprintFiles = consumed && !guestPayloadTargets ? files.filter(path => !isCompilerTracedSource(path) || consumed.has(path)) : files;
  // The compiled source Runner key is bundle content; absent, fingerprints are unchanged.
  const sourceRunnerPublicKey = component === 'server' ? await readSourceRunnerPublicKey(env) : null;
  const options = [identityRepoDir, component, serverComponent, dbProvider, process.version, process.platform, process.arch, esbuild.version, files,
    guestPayloadTargets?.map(({ target, relativeDir }) => [target.bunTarget, relativeDir]) ?? null,
    exportGuestPayload,
    readSourceGuestPayloadArchiveImports(env).map(({ target, sha256 }) => [target.os, target.arch, sha256]),
    component === 'server' ? env.HAPPIER_BUILD_GUEST_CLI_SOURCE ?? 'home-payload' : null,
    component === 'server' ? env.HAPPIER_BUILD_GUEST_CLI_CHANNEL ?? 'publicdev' : null,
    // A revision's own installation is part of what its graph links and captures.
    ...(sharedManifest?.dependencyRootDir ? [sharedManifest.dependencyRootDir] : []),
    ...(sourceRunnerPublicKey ? [sourceRunnerPublicKey] : [])];
  return await readBuildInputIdentity({ sourceDir: sharedSourceInputs?.repoDir ?? repoDir,
    files: fingerprintFiles, options });
}

/** Exact revision (+overlay) locator: the selection key of a revision build. */
function sourceRuntimeRevisionCandidateKey({ repoDir, component, serverComponent, dbProvider, revisionKey }) {
  return `rev-${createHash('sha256').update(JSON.stringify([repoDir, component, serverComponent, dbProvider, revisionKey])).digest('hex')}`;
}

function sameSourceRevision(capture, revision) {
  return capture?.revision === revision.revision && (capture.overlayDigest ?? null) === (revision.overlayDigest ?? null);
}

function sourceRuntimeRevisionAlias(record, candidate) {
  const alias = candidate?.alias;
  return record?.inputIdentity && alias?.inputIdentity === record.inputIdentity
    && candidate.reuseFingerprint === record.reuseFingerprint ? alias : null;
}

function sourceRuntimeCandidateCapture(record, candidate) {
  const alias = sourceRuntimeRevisionAlias(record, candidate);
  return alias ? { ...record.sourceCapture, revision: alias.revision, overlayDigest: alias.overlayDigest ?? null }
    : record?.sourceCapture;
}

/** The controller resolves `--rev`/`--overlay` (default: the latest built HEAD)
 * from its Git checkout; an execution host receives the controller's
 * descriptor. A mirror without either keeps the checkout capture. */
async function resolveProducerRevision({ repoDir, sourceRevision, env }) {
  if (sourceRevision?.descriptorPath) {
    const descriptor = await readSourceRevisionDescriptor(sourceRevision.descriptorPath);
    return { ...sourceRevisionIdentity(descriptor), overlay: descriptor.overlay,
      descriptorPath: sourceRevision.descriptorPath, latest: sourceRevision.latest === true };
  }
  if (!await canResolveSourceRevisions({ repoDir, env })) return null;
  const overlay = parseSourceOverlayPaths(sourceRevision?.overlay ?? env.HAPPIER_STACK_SOURCE_OVERLAY ?? '');
  const identity = await resolveSourceRevisionIdentity({ repoDir, rev: sourceRevision?.rev ?? 'HEAD', overlay });
  return { ...identity, descriptorPath: null, latest: !sourceRevision?.rev && !overlay.length };
}

/** The revision of this host's most recently captured, still retained, non-overlay
 * daemon revision build: the default a reload selects, so it adopts a finished build
 * instead of waiting for HEAD. Revision locators are read directly so a checkout
 * capture published as the current candidate cannot hide them. */
export async function readLatestBuiltSourceRevision({ repoDir, stackBaseDir }) {
  const bundleRoot = join(dirname(resolve(stackBaseDir)), 'source-bundles');
  let names;
  try { names = await readdir(bundleRoot); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  const repo = resolve(repoDir);
  let latest = null;
  for (const name of names) {
    const match = /^candidate-(rev-[a-f0-9]{64})\.json$/.exec(name);
    if (!match) continue;
    const candidate = await readOptionalJson(join(bundleRoot, name));
    if (!/^(?:bundle|runtime)-[^\\/\0]+$/.test(candidate?.outputName ?? '')) continue;
    const record = await readOptionalJson(join(bundleRoot, candidate.outputName, 'source-bundle.json'));
    const capture = sourceRuntimeCandidateCapture(record, candidate);
    if (!record || record.inputIdentity !== candidate.inputIdentity || !record.cliDir || !capture?.revision || capture.overlayDigest) continue;
    if (match[1] !== sourceRuntimeRevisionCandidateKey({ repoDir: repo, component: 'daemon', serverComponent: 'happier-server-light',
      dbProvider: undefined, revisionKey: capture.revision })) continue;
    if (!latest || Date.parse(capture.capturedAt) > Date.parse(latest.capturedAt)) latest = capture;
  }
  return latest?.revision ?? null;
}

function sourceRuntimeCaptureCandidateKey(fingerprint) {
  return `capture-${fingerprint}`;
}

/** The completed product's publisher owns its exact locator. Domains choose
 * their key from their real capture contract, not from retained directories. */
/** `alias` names what a producer proved equal for this key (e.g. another
 * revision with identical inputs); readers verify it against the record. */
export async function publishSourceBundleCandidate({ bundleRoot, candidateKey, outputDir, record, producerCompletedAt, producerCandidateKey, alias }) {
  const candidatePath = sourceBundleCandidatePath({ bundleRoot, candidateKey });
  if (producerCompletedAt) {
    const previous = await readOptionalJson(candidatePath);
    if ((!previous?.producerCompletedAt || previous.outputName !== basename(outputDir))
      && /^(?:bundle|runtime|web)-[^\\/\0]+$/.test(previous?.outputName ?? '')) {
      // A legacy current locator also proves a successful producer. Preserve
      // it before the newest pointer advances to an unverified capture.
      const preservedPath = sourceBundleCandidatePath({ bundleRoot, candidateKey: `capture-${previous.outputName}` });
      const legacyTimestamp = previous.producerCompletedAt ? null : await lstat(candidatePath);
      await writeJsonAtomic(preservedPath, {
        ...previous, producerCandidateKey: previous.producerCandidateKey ?? candidateKey,
      });
      if (legacyTimestamp) await utimes(preservedPath, legacyTimestamp.atime, legacyTimestamp.mtime);
    }
  }
  const candidate = {
    outputName: basename(outputDir), inputIdentity: record.inputIdentity, reuseFingerprint: record.reuseFingerprint,
    ...(producerCompletedAt ? { producerCompletedAt, producerCandidateKey } : {}), ...(alias ? { alias } : {}),
  };
  if (producerCompletedAt) {
    const historyPath = sourceBundleCandidatePath({ bundleRoot, candidateKey: `capture-${candidate.outputName}` });
    const historical = await readOptionalJson(historyPath);
    // One retained graph can serve multiple completed pairs. Keep the prior
    // membership so last-green selection can still recover either pair.
    if (historical && historical.producerCompletedAt !== producerCompletedAt) {
      const completedMs = Date.parse(historical.producerCompletedAt);
      const previousPath = sourceBundleCandidatePath({ bundleRoot,
        candidateKey: `capture-${candidate.outputName}-${Number.isFinite(completedMs) ? completedMs : 'legacy'}` });
      await writeJsonAtomic(previousPath, historical);
      if (!Number.isFinite(completedMs)) {
        const { atime, mtime } = await lstat(historyPath);
        await utimes(previousPath, atime, mtime);
      }
    }
    await writeJsonAtomic(historyPath, candidate);
  }
  await writeJsonAtomic(candidatePath, candidate);
}

function sourceRuntimeInputsMatch(sourceInputDigests, resolveInput) {
  return Object.entries(sourceInputDigests).every(([path, digest]) => {
    // Installed dependency bytes retain their dependency-publication owner.
    const absolute = resolveInput(path);
    return digest && existsSync(absolute)
      && readCachedFileDigestSync(absolute, statSync(absolute, { bigint: true })) === digest;
  });
}

/** Committed dev still uses the live producer. Identify the selected bytes
 * without letting a new Git revision influence reuse, migrations or cutover. */
export async function readCommittedServerSourceCapture({ repoDir, built, env }) {
  const capture = built.sourceCapture;
  if (!isCommittedSourceMode(env) || !capture || capture.revision) return capture;
  try {
    const record = await readSourceRuntimeBundleRecord(built.entrypoint);
    if (record?.identity !== built.identity || !Object.keys(record.sourceInputDigests ?? {}).length) return capture;
    const selected = await resolveCommittedCheckoutCapture({ repoDir, env,
      matchesCheckout: () => sourceRuntimeInputsMatch(record.sourceInputDigests, path => resolve(repoDir, path)) });
    return selected ? { ...capture, ...selected } : capture;
  } catch {
    // Checkout movement or unavailable provenance leaves the generation usable.
    return capture;
  }
}

async function readReusableSourceBundle({ outputDir, record, repoDir, component, serverComponent, dbProvider, sharedSourceInputs, env, newestCompleted = false, sourceCapturedAfter }) {
  if (!record.sourceInputDigests) return null;
  // Opting in requests archives from the producer, including when a consumer
  // adopts a completed revision without comparing the checkout fingerprint.
  if (env.HAPPIER_DEV_GUEST_CLI_EXPORT === '1') {
    const targets = readSourceGuestPayloadTargets(env);
    if (targets?.some(({ target }) => !record.guestPayload?.archives?.some(archive =>
      archive.target.os === target.os && archive.target.arch === target.arch))) return null;
    const imported = readSourceGuestPayloadArchiveImports(env);
    const retained = (record.guestPayload?.archives ?? []).filter(archive => !targets?.some(({ target }) =>
      archive.target.os === target.os && archive.target.arch === target.arch));
    if (imported.length !== retained.length || imported.some(archive => !retained.some(existing =>
      existing.target.os === archive.target.os && existing.target.arch === archive.target.arch && existing.sha256 === archive.sha256))) return null;
  }
  if (component === 'server'
      && (record.serverComponent !== serverComponent || record.dbProvider !== (dbProvider ?? (serverComponent === 'happier-server-light' ? 'sqlite' : 'postgres')))) return null;
  if (component === 'server' && (!record.entrypoint || !existsSync(record.entrypoint)
    || !sourceRuntimeServerDependenciesAvailable(record))) return null;
  // A bundle carries the source Runner key it was built with; adopting it must not widen or drop trust.
  if (component === 'server' && (record.sourceRunnerPublicKey ?? null) !== await readSourceRunnerPublicKey(env)) return null;
  // A capture older than an explicit boundary is adopted only when its consumed inputs are still
  // byte-identical (checked below): identical bytes already satisfy the boundary. A future boundary waits.
  const predatesBoundary = sourceCapturedAfter != null && !(Date.parse(record.sourceCapture?.capturedAt) >= sourceCapturedAfter);
  if (predatesBoundary && sourceCapturedAfter > Date.now()) return null;
  const sharedManifest = await readSharedSourceInputManifest(sharedSourceInputs);
  const sharedFiles = sharedManifest && new Set([...sharedManifest.filesByComponent[component],
    ...(component === 'server' && env.HAPPIER_DEV_GUEST_CLI_EXPORT === '1' ? sharedManifest.filesByComponent.daemon : [])]);
  const dependencyPublication = await readBuildInputDependencies({ sourceDir: record.dependencyRootDir ?? repoDir, env });
  if (!sourceRuntimeDependencyIdentityMatches(record.dependencyPublication, dependencyPublication, component)) return null;
  if (newestCompleted && !predatesBoundary) {
    const { reuseFingerprint, sourceInputDigests, payloadDigests, inputIdentity, ...built } = record;
    return { outputDir, built: { ...built, dependencyPublication: { ...record.dependencyPublication, ...dependencyPublication } } };
  }
  if (record.inputIdentity !== await sourceBundleFingerprint({ repoDir, component, serverComponent, dbProvider, sharedSourceInputs, env,
    consumedPaths: Object.keys(record.sourceInputDigests) })) return null;
  // A consumed file can change and be undone during preparation. The wide
  // membership fingerprint is only a cache hint; captured load bytes decide
  // whether this emitted graph is reusable for the current source.
  if (!sourceRuntimeInputsMatch(record.sourceInputDigests,
    path => resolve(sharedFiles?.has(path) ? sharedSourceInputs.repoDir : repoDir, path))) return null;
  // A freshness boundary only requires a new capture when the authored inputs
  // changed. An older capture with the same current input identity already
  // contains the exact bytes the new capture would read, so rebuilding it
  // would only repeat plugin/UI and author-package work on a daemon reload.
  const {reuseFingerprint, sourceInputDigests, payloadDigests, inputIdentity, ...built} = record;
  return {outputDir, built: { ...built,
    dependencyPublication: { ...record.dependencyPublication, ...dependencyPublication } }};
}

export { sourceBundleBuildLockPath, sourceRuntimeProducerBuildLockPath };

/** Runtime connection state never participates in an authored build. Keep the
 * host/tool/dependency environment, and rebase Stack identity to its producer. */
export function resolveSourceRuntimeProducerContext({ repoDir, stackBaseDir, env = process.env }) {
  const authority = resolveRuntimeBuildAuthority({ rootDir: repoDir, consumerStackName: basename(stackBaseDir),
    env: { ...env, HAPPIER_STACK_REPO_DIR: repoDir, HAPPIER_STACK_STORAGE_DIR: dirname(resolve(stackBaseDir)) } });
  const producerEnv = Object.fromEntries(Object.entries(env).filter(([key]) =>
    !/^(?:DATABASE_URL|DIRECT_URL|HAPPIER_(?:SERVER_|WEBAPP_|PUBLIC_|AUTH_|ACCOUNT_|MACHINE_|HOME_DIR|CLI_HOME_DIR)|HAPPIER_STACK_(?:PORT|SERVER_URL|PUBLIC_URL|WEB_URL|CLI_HOME|STACK_BASE_DIR|EXPO_SOURCE_STACK))/.test(key)));
  Object.assign(producerEnv, { HAPPIER_STACK_REPO_DIR: resolve(repoDir), HAPPIER_STACK_STACK: authority.producerStackName,
    HAPPIER_STACK_RUNTIME_BUILD_AUTHORITY_STACK: authority.producerStackName,
    HAPPIER_STACK_STORAGE_DIR: dirname(authority.producerStackBaseDir) });
  return { ...authority, env: producerEnv };
}

// What a controller source-bundle build physically writes, measured with `df /`
// before and after on the controller on 2026-12-15: the full repo-dev
// prepare-before-retire build (install refresh, daemon and server bundles)
// went 46.0 → 31 GB; the daemon bundle alone 47.5 → 44.0 GB. A server bundle
// is smaller than a daemon bundle (1.8–1.9 GB on disk), so it uses the daemon figure.
const SOURCE_BUNDLE_MEASURED_NEED_BYTES = Object.freeze({
  full: 16_000_000_000,
  daemon: 3_500_000_000,
  server: 3_500_000_000,
});

/** Free space a controller source-bundle build needs: its measured physical
 * need plus the gate's emergency level, so no fixed reserve stops ordinary work
 * (owner ruling 2026-12-14 22:05). */
export function resolveSourceBundleRequiredFreeBytes({ need = 'full' } = {}) {
  const bytes = SOURCE_BUNDLE_MEASURED_NEED_BYTES[need];
  if (bytes === undefined) throw new Error(`Unknown source-bundle build kind: ${need}`);
  return bytes + CONTROLLER_DISK_FLOOR_BYTES;
}

export async function assertSourceBundleWriteBudget(path, env, stackName = env.HAPPIER_STACK_STACK, { need = 'full' } = {}) {
  // Local repository producers on the controller need the build's measured
  // space; placed producers use the host floor carried by admission.
  const phase = 'source-bundle-disk';
  const nextAction = 'Restore free disk space on the producer and retry';
  const controller = env.HAPPIER_DEV_TARGET_EXECUTION !== '1';
  let budget;
  try {
    let controllerFloor = 0;
    if (controller && isRepoStackIdentityName(stackName)) {
      const { config } = await loadDevTargetExecutionConfig({ stackName, env });
      if (resolveDevTargetExecutionPolicy(config).commands.mode !== 'local') controllerFloor = resolveSourceBundleRequiredFreeBytes({ need });
    }
    const configuredFloor = Number(env.HAPPIER_WORKER_DISK_FLOOR_BYTES ?? 0);
    budget = await inspectWorkerDiskBudget({ commandClass: 'source-bundle', cacheBaseDir: path,
      minimumFreeBytes: Math.max(controllerFloor, configuredFloor) });
    if (controller) assertControllerDiskFloor(path, budget.filesystems[0]);
  } catch (cause) {
    if (cause.code === COMMIT_GATE_DISK_LOW) {
      throw Object.assign(cause, { phase, reason: cause.message, nextAction });
    }
    throw Object.assign(new Error('[source-bundle] disk observation failed', { cause }), {
      code: 'HSTACK_DISK_UNAVAILABLE', phase, reason: cause.message, nextAction,
    });
  }
  if (budget.admitted) return;
  const freeBytes = budget.filesystems[0].availableBytes;
  const reason = `${budget.reason}, freeBytes=${freeBytes}, buildKind=${need}`;
  throw Object.assign(new Error(`[source-bundle] ${reason}`), {
    code: budget.code ?? 'HSTACK_DISK_UNAVAILABLE', phase, reason, nextAction,
  });
}

async function readOptionalJson(path) {
  try { return JSON.parse(await readFile(path, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

// A Stack runs only while a recorded owner or process is verifiably its own
// live process: the canonical runtime lifecycle owner checks the recorded
// start witness and boot, then the Stack's launch binding. A recycled PID or a
// remote-service flag left in a stale state file proves nothing. Inconclusive
// observation retains.
async function privateSourceStackActive(stackBaseDir, state, pending) {
  if (Number.isSafeInteger(Number(pending?.pid)) && Number(pending.pid) > 1
    && observePidLiveness(pending.pid).status !== 'dead') return true;
  if (!state) return false;
  try {
    return await hasTrustedStackRuntimeLifecycle(state, {
      stackName: String(state.stackName ?? '').trim() || basename(stackBaseDir),
      envPath: join(stackBaseDir, 'env'), cliHomeDir: join(stackBaseDir, 'cli'),
    }, { throwOnInconclusive: true });
  } catch (error) {
    if (error?.code === 'ESTACKRUNTIMEPROCESSINCONCLUSIVE' || error?.code === 'EPROCESSIDENTITYINCONCLUSIVE') return true;
    throw error;
  }
}

function readSourceRetentionRecord(path) {
  try { return JSON.parse(readFileSync(path, 'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT') return null;
    throw Object.assign(new Error('Source retention record unavailable'), { code: 'ERETENTIONRECORD' });
  }
}

const sourceRuntimeServicePids = new Set([
  'serverPid', 'serverWrapperPid', 'serverBackendPid', 'serverDrainingPid', 'daemonPid', 'daemonPids',
]);

async function sourceRevisionCloneIsStopped(stackBaseDir) {
  const pending = readSourceRetentionRecord(join(stackBaseDir, 'source-runtime', 'start.pending.json'));
  if (pendingSourceSelectionAwaitsActivation(pending)
      || (Number(pending?.pid) > 1 && observePidLiveness(pending.pid).status !== 'dead')) return false;
  const state = readSourceRetentionRecord(join(stackBaseDir, 'stack.runtime.json'));
  const context = {
    stackName: String(state?.stackName ?? '').trim() || basename(stackBaseDir),
    envPath: join(stackBaseDir, 'env'), cliHomeDir: join(stackBaseDir, 'cli'),
    recordedStartedAt: state?.startedAt,
  };
  for (const { key, pid, processInstanceFingerprint } of getStackRuntimeProcessEntries(state)) {
    if (!sourceRuntimeServicePids.has(key)) continue;
    try {
      if (await isStackRuntimeProcessTrusted(pid, { ...context, key, processInstanceFingerprint },
        { throwOnInconclusive: true })) return false;
    } catch (error) {
      if (error?.code === 'ESTACKRUNTIMEPROCESSINCONCLUSIVE' || error?.code === 'EPROCESSIDENTITYINCONCLUSIVE') return false;
      throw error;
    }
  }
  return true;
}

async function readSourceRetentionStack(stackBaseDir) {
  const sourceRoot = resolveStackSourceRuntimeDir(stackBaseDir);
  const pending = readSourceRetentionRecord(join(sourceRoot, 'start.pending.json'));
  const state = readSourceRetentionRecord(join(stackBaseDir, 'stack.runtime.json'));
  const active = await privateSourceStackActive(stackBaseDir, state, pending);
  const references = [];
  if (pending && isPidAlive(pending.pid)) references.push(...(pending.preparationDirs ?? []), pending.preparationDir);
  const selections = readSourceSelectionPaths(stackBaseDir);
  const pinsSelections = active || pendingSourceSelectionAwaitsActivation(pending);
  // A live reload or pending activation may restart its incumbent. An
  // abandoned rollback record on an inactive Stack is no longer a holder.
  if (pinsSelections) references.push(...readSourceSelectionRollbackPaths(stackBaseDir));
  if (active && [state?.ownerPid, state?.processes?.daemonPid, ...(state?.processes?.daemonPids ?? [])].some(isPidAlive)) {
    references.push(...sourceRecordReferencePaths(state?.sourceRuntimeLaunch));
  }
  if (active && [state?.ownerPid, state?.processes?.serverPid].some(isPidAlive)) {
    const { target } = resolveRuntimeRemoteServiceObservation(state, 'server');
    const remoteServer = state?.remoteTargets?.[target];
    // Controller state also mirrors a placed server's observed UI path. Its
    // worker owns that path. Keep any local server launch and selection pins.
    const remoteUiDir = !state?.processes?.serverPid && remoteServer?.services?.server === true
      ? remoteServer.sourceUiLaunch?.uiDir : undefined;
    references.push(...sourceRecordReferencePaths(state?.sourceUiLaunch).filter(path => path !== remoteUiDir));
  }
  // A Stack's own outputs stay pinned by its selections. A shared bundle stays
  // pinned by a selection only while its Stack runs or prepares, or while a
  // reload's selection awaits activation (owner ruling 2026-11-15, growth
  // fixes): a stopped Stack with no pending selection releases it, and its
  // next start treats a reclaimed selection as absent.
  return { state, pending, active, references: [...references, ...selections],
    sharedReferences: pinsSelections ? [...references, ...selections] : references };
}

function canonicalSourceReferences(references) {
  return references.filter(Boolean).flatMap(path => {
    try { return [realpathSync(path)]; }
    catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  });
}

function privateSourceRecordRetains(directory, records) {
  if (records.active) return true;
  const canonicalDirectory = realpathSync(directory);
  return canonicalSourceReferences(records.references)
    .some(path => path === canonicalDirectory || path.startsWith(canonicalDirectory + sep));
}

function sourceRetentionStat(path) {
  try { return lstatSync(path); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

function sameSourceRetentionStat(left, right) {
  if (left === null || right === null) return left === right;
  return left.dev === right.dev && left.ino === right.ino && left.mtimeMs === right.mtimeMs;
}

function retireSourceDirectory(directory) {
  if (basename(directory).startsWith('.retired-')) return directory;
  const retiredDirectory = join(dirname(directory), `.retired-${basename(directory)}-${randomUUID()}`);
  renameSync(directory, retiredDirectory);
  return retiredDirectory;
}

async function withSourceBundlePublicationCustody({ bundleRoot, component = 'shared', signal, operation, onTiming }, publish) {
  const started = performance.now();
  let acquired;
  try {
    return await withJsonOwnerFileLock(() => {
      acquired = performance.now();
      return publish();
    }, { lockPath: join(bundleRoot, 'publication.lock'), timeoutMs: Infinity, staleAfterMs: Infinity,
      signal, errorLabel: 'source-bundle publication lock' });
  } finally {
    const finished = performance.now();
    const timing = { acquireMs: (acquired ?? finished) - started,
      holdMs: acquired === undefined ? 0 : finished - acquired };
    if (onTiming) onTiming(timing);
    else console.error(`[source-bundle] phase=${operation}-custody component=${component} acquireMs=${Math.round(timing.acquireMs)} holdMs=${Math.round(timing.holdMs)}`);
  }
}

async function retireSourceCandidates({ stacksRoot, bundleRoot, candidates, dryRun, signal }) {
  const sharedRoots = [];
  if (!candidates.length) return sharedRoots;
  const retired = [];
  const qualify = async () => {
    // Refresh the narrow canonical pin records after expensive qualification.
    // Every publisher/adopter uses this same custody; no await separates a
    // candidate's final pin check from the atomic removal of its reusable name.
    const stacks = new Map();
    for (const entry of readdirSync(stacksRoot, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === 'source-bundles') continue;
      stacks.set(join(stacksRoot, entry.name), await readSourceRetentionStack(join(stacksRoot, entry.name)));
    }
    const references = canonicalSourceReferences([...stacks.values()].flatMap(stack => stack.sharedReferences));
    for (const candidate of candidates) {
      const info = sourceRetentionStat(candidate.directory);
      const completion = candidate.privateStack ? null : sourceRetentionStat(join(candidate.directory, 'source-bundle.json'));
      const canonicalDirectory = info && realpathSync(candidate.directory);
      const retained = info && (!sameSourceRetentionStat(info, candidate.info)
        || !sameSourceRetentionStat(completion, candidate.completion ?? null)
        || (candidate.fingerprint && isWorkspaceBundleLockActive(sourceBundleBuildLockPath(bundleRoot, candidate.fingerprint), { staleAfterMs: Infinity }))
        || references.some(path => path === canonicalDirectory || path.startsWith(canonicalDirectory + sep))
        || (candidate.runtimeStack && canonicalSourceReferences(stacks.get(candidate.runtimeStack)?.references ?? [])
          .some(path => path === canonicalDirectory || path.startsWith(canonicalDirectory + sep)))
        || (candidate.privateStack && privateSourceRecordRetains(candidate.directory, stacks.get(candidate.privateStack))));
      if (!info || retained) {
        if (candidate.result) {
          candidate.result.reclaimableRoots--;
          candidate.result.reclaimableBytes -= candidate.bytes;
          if (retained) candidate.result.retainedRoots++;
        }
        continue;
      }
      if (!candidate.result) sharedRoots.push(candidate.directory);
      if (dryRun) continue;
      retired.push({ ...candidate, directory: retireSourceDirectory(candidate.directory) });
    }
  };
  // A preview observes current pins without acquiring a filesystem lock.
  if (dryRun) await qualify();
  else await withSourceBundlePublicationCustody({ bundleRoot, signal, operation: 'retirement' }, qualify);
  for (const candidate of retired) {
    try {
      await removeOwnedDirectory(candidate.directory);
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (candidate.result) {
      candidate.result.reclaimedRoots++;
      candidate.result.reclaimedBytes += candidate.bytes;
    }
  }
  return sharedRoots;
}

async function retainSourceBundles({ stacksRoot, repoDir, bundleRoot, newest, dryRun = false, privateStackNames,
  reclaimShared = !privateStackNames, reclaimStoppedRevisionClones = false, guestPayloadRoot, satisfied, signal }) {
  if (!dryRun) await mkdir(bundleRoot, { recursive: true });
  const references = [newest];
  const revisionReferences = [];
  const candidates = [];
  const privateWeb = [];
  const runtimeStacks = [];
  const completedByService = new Map();
  // Completion and selection share publication custody. Allocation names bind
  // unfinished graphs to existing fingerprint custody, so cancellation leaves
  // no new ledger and a later publication can reclaim an abandoned allocation.
  const entries = await readdir(bundleRoot, { withFileTypes: true })
    .catch(error => error.code === 'ENOENT' ? [] : Promise.reject(error));
  const revisionCandidates = new Map();
  for (const entry of entries) {
    if (!entry.isFile() || !/^candidate-rev-[a-f0-9]{64}\.json$/.test(entry.name)) continue;
    const candidate = await readOptionalJson(join(bundleRoot, entry.name));
    if (!candidate?.alias?.revision || candidate.alias.overlayDigest) continue;
    const aliases = revisionCandidates.get(candidate.outputName) ?? [];
    aliases.push(candidate);
    revisionCandidates.set(candidate.outputName, aliases);
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || !/^(?:\.retired-)?(?:bundle|runtime|web)-/.test(entry.name)) continue;
    const directory = join(bundleRoot, entry.name);
    const info = sourceRetentionStat(directory);
    if (!info) continue;
    const record = await readOptionalJson(join(directory, 'source-bundle.json'));
    const completion = sourceRetentionStat(join(directory, 'source-bundle.json'));
    const fingerprint = record?.reuseFingerprint
      ?? /^(?:\.retired-)?(?:bundle|runtime|web)-([a-f0-9]{64})-/.exec(entry.name)?.[1];
    if (!record) {
      // Old allocation names cannot prove unfinished-producer custody. A
      // retired name already surrendered that authority before cleanup, which
      // may have removed its completion record before being interrupted.
      if (!fingerprint && !entry.name.startsWith('.retired-')) continue;
      if (fingerprint && isWorkspaceBundleLockActive(sourceBundleBuildLockPath(bundleRoot, fingerprint), {staleAfterMs:Infinity})) continue;
      candidates.push({ directory, info, completion: null, fingerprint });
      continue;
    }
    if (!completion) continue; // Another reclaimer already retired this directory.
    // Completion is immutable; allocation-directory metadata can change
    // independently and must not make an older product the newest fallback.
    const createdMs = completion.mtimeMs;
    const retainedAliasRevisions = (revisionCandidates.get(entry.name) ?? [])
      .map(candidate => sourceRuntimeRevisionAlias(record, candidate)?.revision).filter(Boolean);
    const component = record.component ?? (record.cliDir ? 'daemon' : 'server');
    // Interrupted retirement remains ordinary cleanup input, never a reusable
    // product or a replacement for the newest completed fallback.
    // Overlay builds are retained by their declaring Stack's selection.
    // The control archive follows selection and rollback references; only
    // products qualify for fallback when no Stack references them.
    if (component !== 'stack-control' && !entry.name.startsWith('.retired-') && !record.sourceCapture?.overlayDigest) {
      const key = JSON.stringify([component, record.serverComponent, record.dbProvider]);
      const products = completedByService.get(key) ?? [];
      products.push({ directory, createdMs,
        committedRuntime: (component === 'daemon' || component === 'server')
          && Boolean(record.sourceCapture?.revision || retainedAliasRevisions.length) });
      completedByService.set(key, products);
    }
    if (fingerprint && isWorkspaceBundleLockActive(sourceBundleBuildLockPath(bundleRoot, fingerprint), {staleAfterMs:Infinity})) continue;
    candidates.push({ directory, info, completion, fingerprint });
  }
  for (const products of completedByService.values()) {
    products.sort((a, b) => b.createdMs - a.createdMs || a.directory.localeCompare(b.directory));
    const [latest, ...older] = products;
    references.push(latest.directory);
    // When the head is a runtime checkout, use the same predecessor slot for
    // QA's newest committed fallback. Checkout and commit history share the budget.
    const previous = (latest.committedRuntime ? undefined : older.find(product => product.committedRuntime)) ?? older[0];
    if (previous) references.push(previous.directory);
  }
  for (const entry of await readdir(stacksRoot, {withFileTypes:true})) {
    if (!entry.isDirectory() || entry.name === 'source-bundles') continue;
    const stackBaseDir = join(stacksRoot, entry.name);
    const sourceRoot = resolveStackSourceRuntimeDir(stackBaseDir);
    const records = await readSourceRetentionStack(stackBaseDir);
    const { active, sharedReferences } = records;
    references.push(...sharedReferences);
    if (reclaimStoppedRevisionClones && !isStoppedAppSeatStack(stackBaseDir)) {
      revisionReferences.push(...records.references, ...readSourceSelectionRollbackPaths(stackBaseDir));
    }
    if (existsSync(sourceRoot)) {
      const entries = await readdir(sourceRoot, {withFileTypes:true});
      // Maintenance nominates only its exact private stacks; ordinary
      // publication keeps the existing runtime-bundle retention scope.
      const maintenanceRuntime = reclaimShared && entry.name.startsWith('agent-qa-');
      const stackRuntimeCandidates = [];
      if (!privateStackNames || maintenanceRuntime) for (const bundle of entries) {
        if (bundle.isDirectory() && /^(?:\.retired-)?bundle-/.test(bundle.name)) {
          const directory = join(sourceRoot, bundle.name);
          const info = sourceRetentionStat(directory);
          if (!info) continue;
          const completion = sourceRetentionStat(join(directory, 'source-bundle.json'));
          const record = completion && readSourceRetentionRecord(join(directory, 'source-bundle.json'));
          const candidate = { directory, info, completion, fingerprint: record?.reuseFingerprint,
            ...(maintenanceRuntime ? { runtimeStack: stackBaseDir } : {}) };
          candidates.push(candidate);
          if (maintenanceRuntime && record) stackRuntimeCandidates.push({ ...candidate,
            component: record.component ?? (record.cliDir ? 'daemon' : 'server') });
        }
      }
      if (maintenanceRuntime) {
        // Legacy private runtime products have no shared pool fallback. Keep
        // the selection and one completed predecessor for each service role.
        const selected = canonicalSourceReferences(records.references).filter(path => path.startsWith(realpathSync(sourceRoot) + sep));
        references.push(...selected);
        const previous = new Map();
        for (const candidate of stackRuntimeCandidates) {
          if (basename(candidate.directory).startsWith('.retired-')) continue;
          if (selected.some(path => path === candidate.directory || path.startsWith(candidate.directory + sep))) continue;
          const incumbent = previous.get(candidate.component);
          if (!incumbent || candidate.completion.mtimeMs > incumbent.completion.mtimeMs) previous.set(candidate.component, candidate);
        }
        references.push(...[...previous.values()].map(candidate => candidate.directory));
        runtimeStacks.push({ stack: entry.name, runtimeRoots: stackRuntimeCandidates.length, active });
      }
      if (privateStackNames && !privateStackNames.includes(entry.name)) continue;
      const names = entries.filter(bundle => bundle.isDirectory() && /^(?:\.retired-)?web-/.test(bundle.name)).map(bundle => bundle.name);
      if (!names.length) continue;
      const group = { stack: entry.name, parent: sourceRoot, names, active, records };
      privateWeb.push(group);
      if (active) continue; // Another program's running or preparing Stack is untouched.
      // Legacy private exports have no completion record. Reuse the producer's
      // payload validator; a newer partial output cannot replace last green.
      let lastGreen;
      for (const name of names) {
        if (name.startsWith('.retired-')) continue;
        const payloadDir = join(sourceRoot, name, 'export');
        try {
          await assertWebArtifactPayload({ payloadDir, entrypoint: 'index.html' });
          const completedMs = (await lstat(join(payloadDir, 'index.html'))).mtimeMs;
          if (!lastGreen || completedMs > lastGreen.completedMs) lastGreen = { payloadDir, completedMs };
        }
        catch { continue; }
      }
      if (lastGreen) references.push(lastGreen.payloadDir);
    }
  }
  // A detached daemon may outlive its Stack owner and its recorded launch.
  // Observe the actual command before reclaiming its lazy-loadable JS tree.
  const liveCommands = await readSourceRuntimeProcessCommands();
  if (liveCommands === null) return { observationUnavailable: true, stacks: [] };
  // Serving links and managed storage aliases can name the same retained
  // product differently. Compare their actual filesystem authority before
  // reclamation; missing references no longer retain a reader.
  const canonicalReferences = canonicalSourceReferences(references);
  const isPinned = directory => {
    let canonicalDirectory;
    try { canonicalDirectory = realpathSync(directory); }
    catch (error) { if (error.code === 'ENOENT') return true; throw error; }
    return canonicalReferences.some(path => path === canonicalDirectory || path.startsWith(canonicalDirectory + sep))
      || liveCommands.includes(directory + sep) || liveCommands.includes(canonicalDirectory + sep);
  };
  // Dry-run qualifies shared products exactly like a real run, without retiring them.
  let nominations = (!reclaimShared || guestPayloadRoot ? [] : candidates)
    .filter(candidate => !isPinned(candidate.directory));
  // A live reader need not name its open bundle in argv. Linux observes it
  // through procfs, macOS through lsof; elsewhere every runtime stays retained.
  let activeRuntimeReferences;
  if (!['linux', 'darwin'].includes(process.platform)) nominations = [];
  else if (nominations.length) {
    // Shared runtime payloads have independent names for deduplicated files.
    // A live descriptor or mapping pins its own path, even if another runtime
    // has a hardlink to the same inode. Retiring the other name is safe.
    const isSharedRuntime = candidate => dirname(candidate.directory) === bundleRoot
      && /^(?:\.retired-)?runtime-/.test(basename(candidate.directory));
    const sharedRuntimes = nominations.filter(isSharedRuntime);
    if (sharedRuntimes.length) {
      activeRuntimeReferences = await observeSourceRuntimePaths();
      if (!activeRuntimeReferences) return { observationUnavailable: true, stacks: [] };
    }
    const qualified = new Set();
    for (const candidate of sharedRuntimes) {
      const directory = candidate.directory;
      if (candidate.info.uid !== process.getuid()) continue;
      const [canonicalDirectory] = canonicalSourceReferences([directory]);
      if (canonicalDirectory && !isHistoricalTreeReferenced(canonicalDirectory, activeRuntimeReferences)) {
        qualified.add(directory);
      }
    }
    // Private legacy runtimes also need environment bindings, which only procfs observes.
    const legacy = process.platform === 'linux' ? nominations.filter(candidate => !isSharedRuntime(candidate)) : [];
    for (const parent of new Set(legacy.map(candidate => dirname(candidate.directory)))) {
      const observation = await reapHistoricalTempRoots(parent, '/proc', {
        candidateNames: legacy.filter(candidate => dirname(candidate.directory) === parent).map(candidate => basename(candidate.directory)),
        minimumAgeMs: null, dryRun: true,
        // The reaper names the real path; the candidates keep the name of their own parent.
        retainCandidate: directory => { qualified.add(join(parent, basename(directory))); return false; },
      });
      if (observation.observationUnavailable) return { observationUnavailable: true, stacks: [] };
    }
    nominations = nominations.filter(candidate => qualified.has(candidate.directory));
  }
  const stacks = [...runtimeStacks];
  for (const group of guestPayloadRoot ? [] : privateWeb) {
    const candidateNames = group.active ? [] : group.names.filter(name => !isPinned(join(group.parent, name)));
    // Private historical outputs retain the canonical historical age boundary,
    // ownership, descendant/inode, binding and immediate process-reference checks.
    const qualified = [];
    // Web exports are served outputs, never a process's scratch binding, so a
    // macOS run (no readable environments) still decides each root.
    const qualification = await reapHistoricalTempRoots(group.parent, '/proc', { candidateNames, dryRun: true, bindingFree: true,
      retainCandidate: (directory, _references, tree) => {
        if (privateSourceRecordRetains(directory, group.records)) return true;
        qualified.push({ directory, info: tree.info, bytes: tree.bytes, privateStack: dirname(group.parent) });
        return false;
      } });
    const result = { stack: group.stack, roots: group.names.length, protectedRoots: group.names.length - candidateNames.length,
      active: group.active, ...qualification };
    stacks.push(result);
    nominations.push(...qualified.map(candidate => ({ ...candidate, result })));
  }
  const sharedRoots = [];
  // A free-space sweep retires one product at a time, oldest first, so it can stop at its target.
  const batches = satisfied
    ? nominations.toSorted((a, b) => a.info.mtimeMs - b.info.mtimeMs).map(candidate => [candidate]) : [nominations];
  for (const batch of batches) {
    if (satisfied?.()) break;
    sharedRoots.push(...await retireSourceCandidates({ stacksRoot, bundleRoot, candidates: batch, dryRun, signal }));
  }
  const revisions = { bases: [], bytes: 0 };
  await sweepSourceRevisionBases({ treesRoot: join(stacksRoot, 'source-revision-trees'), repoDir, dryRun, signal,
    references: [...canonicalReferences, ...canonicalSourceReferences(revisionReferences)], liveCommands,
    processReferences: activeRuntimeReferences, retiredBundles: sharedRoots, result: revisions,
    stackCloneIsStopped: reclaimStoppedRevisionClones ? sourceRevisionCloneIsStopped : undefined, guestPayloadRoot, satisfied });
  const siblings = reclaimShared && !guestPayloadRoot && !satisfied?.() ? await retainSourceBundleSiblings({ bundleRoot, newest, dryRun, signal }) : undefined;
  return { observationUnavailable: false, stacks, sharedRoots, revisions, ...(siblings ? { siblings } : {}) };
}

/** Cargo inputs and candidate locators share the source-bundle lifecycle. */
async function retainSourceBundleSiblings({ bundleRoot, newest, dryRun, signal }) {
  const entries = () => {
    try { return readdirSync(bundleRoot, { withFileTypes: true }); }
    catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  };
  const records = () => entries().filter(entry => entry.isDirectory() && /^(?:bundle|runtime|web)-/.test(entry.name))
    .map(entry => readSourceRetentionRecord(join(bundleRoot, entry.name, 'source-bundle.json'))).filter(Boolean);
  const newestRecord = newest && readSourceRetentionRecord(join(newest, 'source-bundle.json'));
  const lockNames = () => entries().filter(entry => entry.isFile() && /^build-.*\.lock$/.test(entry.name)).map(entry => entry.name);
  const active = name => isWorkspaceBundleLockActive(join(bundleRoot, name), { staleAfterMs: HISTORICAL_TEMP_RETENTION_MS });
  const unfinishedBuild = () => {
    const completed = records();
    return lockNames().some(name => {
      if (!active(name)) return false;
      const owner = readSourceRetentionRecord(join(bundleRoot, name));
      // Publication runs after native compilation. Only this producer's own
      // completed fingerprints may surrender cache custody before lock release.
      if (newestRecord && owner?.pid === process.pid && (name === 'build-producer.lock'
        || completed.some(record => name === `build-${record.reuseFingerprint}.lock`))) return false;
      return true;
    });
  };
  const cargoRoot = join(bundleRoot, 'iroh-cargo-target', 'source-runtime');
  const cargo = (await readdir(cargoRoot, { withFileTypes: true }).catch(error => error.code === 'ENOENT' ? [] : Promise.reject(error)))
    .filter(entry => entry.isDirectory() && /^[a-f0-9]{64}$/.test(entry.name))
    .map(entry => ({ name: entry.name, at: sourceRetentionStat(join(cargoRoot, entry.name))?.mtimeMs ?? 0 }))
    .sort((left, right) => right.at - left.at || left.name.localeCompare(right.name));
  const result = { cargo: null, reclaimableFiles: [], reclaimedFiles: [] };
  if (cargo.length > 1 && !unfinishedBuild()) {
    result.cargo = await reapHistoricalTempRoots(cargoRoot, '/proc', { candidateNames: cargo.slice(1).map(entry => entry.name),
      minimumAgeMs: null, dryRun, retainCandidate: directory => unfinishedBuild()
        || records().some(record => record.irohInputDigest === basename(directory)) });
  }
  const pruneMetadata = () => {
    for (const entry of entries()) {
      if (!entry.isFile()) continue;
      const path = join(bundleRoot, entry.name);
      if (/^candidate-.*\.json$/.test(entry.name)) {
        const candidate = readSourceRetentionRecord(path);
        if (!/^(?:bundle|runtime|web)-[^\\/\0]+$/.test(candidate?.outputName ?? '')
          || existsSync(join(bundleRoot, candidate.outputName))) continue;
      } else if (/^build-.*\.lock$/.test(entry.name)) {
        const info = sourceRetentionStat(path);
        if (!info || Date.now() - info.mtimeMs <= HISTORICAL_TEMP_RETENTION_MS || active(entry.name)) continue;
      } else continue;
      result.reclaimableFiles.push(path);
      if (!dryRun) {
        rmSync(path, { force: true });
        result.reclaimedFiles.push(path);
      }
    }
  };
  if (dryRun) pruneMetadata();
  else await withSourceBundlePublicationCustody({ bundleRoot, signal, operation: 'metadata-retention' }, pruneMetadata);
  return result;
}

/** Explicit private-export maintenance uses exactly the publication owner's
 * nominations and lock. Dry-run never changes output bytes or selections. */
export async function reclaimPrivateSourceWebExports({ stacksRoot, repoDir, stackNames, dryRun = true, signal }) {
  if (!Array.isArray(stackNames) || stackNames.some(name => typeof name !== 'string' || !name
      || name === '.' || name === '..' || /[\\/\0]/.test(name))) throw new Error('Private retention requires exact Stack names');
  const bundleRoot = join(stacksRoot, 'source-bundles');
  return await retainSourceBundles({ stacksRoot, repoDir, bundleRoot, dryRun, privateStackNames: stackNames, signal });
}

/** Reuse publication retention without publishing a replacement or nominating
 * any Stack's private outputs. Current selections and live readers stay pinned. */
export async function reclaimSourceBundles({ stacksRoot, repoDir, dryRun = true, guestPayloadRoot, satisfied, signal }) {
  return await retainSourceBundles({ stacksRoot, repoDir, bundleRoot: join(stacksRoot, 'source-bundles'),
    dryRun, privateStackNames: [], reclaimShared: true, reclaimStoppedRevisionClones: true, guestPayloadRoot, satisfied, signal });
}

export async function retainAfterSourcePublication({ stackBaseDir, repoDir, newest, signal }) {
  const bundleRoot = join(dirname(stackBaseDir), 'source-bundles');
  if (!existsSync(bundleRoot)) return;
  try {
    const result = await retainSourceBundles({ stacksRoot: dirname(stackBaseDir), repoDir, bundleRoot, newest, signal });
    if (result.sharedRoots?.length) console.error(`[source-bundle] reclaimed sharedRoots=${result.sharedRoots.length}`);
  }
  catch (error) {
    console.error(`[source-bundle] published graph retained; reclamation failed (${error.code ?? error.message})`);
  }
}

/** Runtime and finite web products share completion and reclamation custody.
 * The consumer pins/selects the completed product inside this short section;
 * qualification and recursive retirement run after publication release. */
export async function withSourceBundlePublication({ stackBaseDir, repoDir, outputDir, record, retainedRuntime, signal,
  dependencySourceDir, dependencyEnv }, publish) {
  const bundleRoot = join(dirname(stackBaseDir), 'source-bundles');
  let timing = { acquireMs: 0, holdMs: 0 };
  let payloadShareMs = 0;
  let payloadShareRefused = 0;
  let recordMs = 0;
  let publishMs = 0;
  let retainMs = 0;
  let published = false;
  let failedRetirement;
  try {
    // Hash private output before publication custody. Every adopted inode has
    // its own name, independently of retirement of the previous graph.
    if (record) {
      const shareStarted = performance.now();
      try {
        await shareSourceImmutablePayload({ bundleRoot, outputDir, record, retainedRuntime, signal,
          onRefused: () => { payloadShareRefused++; } });
      } finally { payloadShareMs = performance.now() - shareStarted; }
    }
    const result = await withSourceBundlePublicationCustody({ bundleRoot, signal,
      component: record?.component, operation: 'publication', onTiming: value => { timing = value; } }, async () => {
      let result;
      try {
        if (record) {
          const recordStarted = performance.now();
          try {
            if (record.dependencyPublication) await assertBuildInputDependencies({ sourceDir: dependencySourceDir,
              env: dependencyEnv, state: record.dependencyPublication });
            await writeJsonAtomic(join(outputDir, 'source-bundle.json'), record);
            await setBundleReadOnly(outputDir, true);
          } finally { recordMs = performance.now() - recordStarted; }
        }
        const publishStarted = performance.now();
        try { result = await publish(); }
        finally { publishMs = performance.now() - publishStarted; }
      } catch (error) {
        // Distinct admission hints can converge on the same captured inputs.
        // Retire a failed new product before releasing publication custody, so
        // another producer cannot adopt it during caller-side error cleanup.
        if (record) {
          try {
            failedRetirement = retireSourceDirectory(outputDir);
          } catch (retirementError) {
            throw new AggregateError([error, retirementError], '[source-bundle] publication and failed-product retirement both failed');
          }
        }
        throw error;
      }
      return result;
    });
    published = true;
    const retainStarted = performance.now();
    try { await retainAfterSourcePublication({ stackBaseDir, repoDir, newest: outputDir, signal }); }
    finally { retainMs = performance.now() - retainStarted; }
    return result;
  } catch (error) {
    if (failedRetirement) {
      const retainStarted = performance.now();
      try {
        removeOwnedDirectorySync(failedRetirement);
      } catch (retirementError) {
        throw new AggregateError([error, retirementError], '[source-bundle] publication and failed-product retirement both failed');
      } finally { retainMs = performance.now() - retainStarted; }
    }
    throw error;
  } finally {
    console.error(`[source-bundle] phase=publication-custody component=${record?.component ?? 'shared'} acquireMs=${Math.round(timing.acquireMs)} payloadShareMs=${Math.round(payloadShareMs)} payloadShareRefused=${payloadShareRefused} recordMs=${Math.round(recordMs)} publishMs=${Math.round(publishMs)} holdMs=${Math.round(timing.holdMs)} retainMs=${Math.round(retainMs)} status=${published ? 'published' : 'failed'}`);
  }
}

async function readSelectedSourceRuntimeBundle(options) {
  const record = await readSelectedSourceRuntimeRecord(options);
  if (!record) return null;
  const { reuseFingerprint, sourceInputDigests, payloadDigests, inputIdentity, ...built } = record;
  return built;
}

function isProtocolSourceInput(path) {
  return /^packages\/protocol\/src\/.*\.(?:[cm]?ts|tsx)$/.test(path) && !/\.d\.[cm]?ts$/.test(path);
}

export async function readSourceRuntimeInputConflict({ stackBaseDir, replacements = {} }) {
  const records = {};
  for (const component of ['server', 'daemon']) {
    records[component] = replacements[component]
      ? await readSourceRuntimeBundleRecord(replacements[component].entrypoint)
      : await readSelectedSourceRuntimeRecord({ stackBaseDir, component, required: false, forLaunch: false });
  }
  if (!records.server || !records.daemon) return null;
  const serverInputs = records.server.sourceInputDigests;
  const daemonInputs = records.daemon.sourceInputDigests;
  if (!serverInputs || !daemonInputs) return null;
  const conflict = Object.keys(serverInputs).find(path => isProtocolSourceInput(path)
    && Object.hasOwn(daemonInputs, path)
    && (!serverInputs[path] || !daemonInputs[path] || serverInputs[path] !== daemonInputs[path]));
  return conflict ? {
    components: { server: records.server.identity, daemon: records.daemon.identity },
    conflictingInput: conflict,
  } : null;
}

async function assertSourceRuntimeInputCoherence({ stackBaseDir, replacements }) {
  const conflict = await readSourceRuntimeInputConflict({ stackBaseDir, replacements });
  if (!conflict) return;
  throw Object.assign(
    new Error(`[source-bundle] selected source server and daemon use conflicting protocol input ${conflict.conflictingInput}; restart with --restart to prepare one coherent Stack runtime`),
    { code: 'source_runtime_input_skew', ...conflict },
  );
}

function sourceRuntimeSelection(built) {
  return { entrypoint: built.entrypoint, ...(built.sourceCapture?.revision ? { sourceCapture: built.sourceCapture } : {}) };
}

async function selectCompletedSourceRuntimeBundle({ stackBaseDir, component, built, signal, reuseSelected, pendingRequestId, allowSuperseded }) {
  const outputDir = resolve(built.runtimeDir, '../..');
  const completed = await readOptionalJson(join(outputDir, 'source-bundle.json'));
  if (completed?.identity !== built.identity || completed?.entrypoint !== built.entrypoint || !existsSync(built.entrypoint)) {
    throw new Error('[source-bundle] cannot select an incomplete source runtime graph');
  }
  signal?.throwIfAborted();
  if (pendingRequestId) {
    await retainPendingSourcePreparation({ stackBaseDir, requestId: pendingRequestId, preparationDir: outputDir, signal, allowSuperseded });
    return built;
  }
  // The only selection writer, after completion/read-only success. A failed
  // construction, completion rename or selection rename preserves the prior
  // coherent selection; unfinished output remains protected until cleanup.
  // A CLI bootstrap may have started before startup selected its graph.
  // Recheck under publication custody so it cannot replace that selection.
  const selectedBundle = reuseSelected === 'if-available'
    ? await readSelectedSourceRuntimeBundle({ stackBaseDir, component, required: false }) : null;
  if (!selectedBundle) {
    await writeJsonAtomic(join(stackBaseDir, 'source-runtime', `selected-${component}.json`), sourceRuntimeSelection(built));
  }
  return selectedBundle ?? built;
}

export async function probePreparedSourceRuntimeBundle({ built, component, repoDir, env, signal }) {
  if (component !== 'daemon') return;
  await assertSourceRuntimeDependenciesCurrent({ entrypoint: built.entrypoint, record: built, component, env, signal });
  try { await probeCliDistRuntimeImport(built.entrypoint, { cwd: built.cliDir, env, signal, timeoutMs: null }); }
  catch (error) {
    if (signal?.aborted || error?.signal || error?.name === 'AbortError') throw error;
    await assertBuildInputDependencies({ sourceDir: built.dependencyRootDir ?? repoDir, env, state: built.dependencyPublication });
    throw error;
  }
}

/** Completed immutable runtime/web products need only the narrow publication
 * owner for metadata reads and their final selected/pending pin. */
export async function adoptReusableSourceBundle({ bundleRoot, candidateKey, publishedCandidate, component, signal, verify, publish }) {
  const candidate = publishedCandidate ?? await readOptionalJson(sourceBundleCandidatePath({ bundleRoot, candidateKey }));
  if (typeof candidate?.outputName !== 'string' || !/^(?:bundle|runtime|web)-[^\\/\0]+$/.test(candidate.outputName)
      || !candidate.inputIdentity || !/^[a-f0-9]{64}$/.test(candidate.reuseFingerprint)) return null;
  const outputDir = join(bundleRoot, candidate.outputName);
  const record = await withSourceBundlePublicationCustody({ bundleRoot, component, signal, operation: 'reuse-read' },
    () => readOptionalJson(join(outputDir, 'source-bundle.json')));
  if (record?.inputIdentity !== candidate.inputIdentity || record?.reuseFingerprint !== candidate.reuseFingerprint) return null;
  const reusable = await verify({ record, outputDir, candidate });
  if (!reusable) return null;
  return await withSourceBundlePublicationCustody({ bundleRoot, component, signal, operation: 'reuse-select' }, async () => {
    const completed = await readOptionalJson(join(outputDir, 'source-bundle.json'));
    if (completed?.inputIdentity !== candidate.inputIdentity || completed?.reuseFingerprint !== candidate.reuseFingerprint) return null;
    return await publish({ ...reusable, record: completed });
  });
}

export function normalizeSourceCapturedAfter(value) {
  if (value == null) return undefined;
  const timestamp = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(timestamp)) throw new TypeError('[source-bundle] sourceCapturedAfter must be a timestamp');
  return timestamp;
}

export function sourceRuntimeProducerUnavailable(cause, context) {
  if (isSourceBundleDiskRefusal(cause) || cause.code === 'HSTACK_DISK_UNAVAILABLE') return Object.assign(cause, {
    phase: 'source-bundle-disk', sourceStack: context.producerStackName,
    reason: cause.reason ?? cause.message, nextAction: cause.nextAction ?? 'Restore free disk space on the producer and retry',
  });
  const nextAction = cause.nextAction ?? 'Repair repository producer inputs and retry the Stack reload';
  const producerCode = cause.producerFailed || cause.code === 'source_runtime_producer_failed'
    ? 'source_runtime_producer_failed' : 'source_runtime_producer_unavailable';
  return Object.assign(new Error(`[source-bundle] repository producer ${context.producerStackName} unavailable (${cause.code ?? cause.name}): ${redactFailureDiagnostic(cause.message, context.env)}; ${nextAction}`, { cause }), {
    code: cause.code === REVISION_DEPENDENCIES_MISMATCH_CODE ? cause.code : producerCode,
    reason: cause.code ?? 'producer_request_failed', phase: 'source-producer',
    retryable: cause.retryable ?? true,
    producerStackName: context.producerStackName, sourceStack: context.producerStackName,
    nextAction,
  });
}

async function readCompletedProducerComponents({ repoDir, stackBaseDir, components, env, signal,
  sourceCapturedAfter, pending, reuseSelected, requireCurrentSource = false, captureFingerprints, onSibling,
  requireLastGreen = false, revision, sharedSourceInputs, pinCheckout = false, select = true, allowSuperseded }) {
  const bundleRoot = join(dirname(stackBaseDir), 'source-bundles');
  // A revision selects the exact revision build, or (by default) the latest
  // built revision; content-equal captures go through captureFingerprints.
  const exactRevision = revision && !revision.latest && !captureFingerprints;
  const keys = components.map((component, index) => captureFingerprints
    ? sourceRuntimeCaptureCandidateKey(captureFingerprints[index])
    : exactRevision ? sourceRuntimeRevisionCandidateKey({ repoDir, serverComponent: 'happier-server-light', ...component, revisionKey: revision.key })
      : sourceRuntimeCandidateKey({ repoDir, serverComponent: 'happier-server-light', ...component }));
  const candidateSets = await withSourceBundlePublicationCustody({ bundleRoot, signal, operation: 'producer-read' }, async () => {
    if (requireLastGreen && !revision) {
      const groups = await readGreenSourceRuntimeCandidateGroups({ bundleRoot });
      return groups.filter(group => keys.every(key => group.candidates.has(key)))
        .map(group => keys.map(key => group.candidates.get(key)));
    }
    const readCandidates = candidateKeys => Promise.all(candidateKeys.map(candidateKey =>
      readOptionalJson(sourceBundleCandidatePath({ bundleRoot, candidateKey }))));
    const matched = await readCandidates(keys);
    if (!revision || !captureFingerprints) return [matched];
    // The full capture locator includes source the compiler may never consume.
    // Compare the current products against the immutable revision as well.
    const current = await readCandidates(components.map(descriptor => sourceRuntimeCandidateKey({ repoDir, ...descriptor })));
    const mixed = matched.map((candidate, index) => candidate ?? current[index]);
    const distinct = (left, right) => left.some((candidate, index) => candidate?.outputName !== right[index]?.outputName);
    return [matched, ...(distinct(mixed, matched) && distinct(mixed, current) ? [mixed] : []),
      ...(distinct(current, matched) ? [current] : [])];
  });
  let sibling;
  for (const candidates of candidateSets) {
    if (!onSibling && candidates.some(candidate => !candidate?.reuseFingerprint)) continue;
    const prepared = {};
    const records = {};
    for (const [index, descriptor] of components.entries()) {
      const candidate = candidates[index];
      if (index && !onSibling && !prepared[components[index - 1].component]) break;
      if (!candidate?.reuseFingerprint) continue;
      if (sibling?.component === descriptor.component && sibling.outputName === candidate.outputName) {
        prepared[descriptor.component] = sibling.built;
        records[descriptor.component] = sibling.record;
        continue;
      }
      const record = await withSourceBundlePublicationCustody({ bundleRoot, signal, operation: 'producer-record' },
        () => readPublishedSourceRuntimeRecord({ bundleRoot, candidate }));
      if (!record) continue;
      const outputDir = join(bundleRoot, candidate.outputName);
      // A legacy linked product cannot satisfy a pinned capture, even when
      // its authored revision is equal. The producer must materialize it once.
      if (descriptor.component === 'daemon' && (revision || pinCheckout || env.HAPPIER_STACK_RUNTIME_MODE === 'source-snapshot')
        && record.runtimeDependencyClosure?.captured !== true) continue;
      // Without immutable revision inputs, require the original revision or
      // the alias already proved by a previous comparison.
      const capture = sourceRuntimeCandidateCapture(record, candidate);
      if (revision && !captureFingerprints && (exactRevision ? !sameSourceRevision(capture, revision)
        : !capture?.revision || capture.overlayDigest)) continue;
      const reusable = await readReusableSourceBundle({ outputDir, record, repoDir, env, serverComponent: 'happier-server-light',
        // Every component, single or paired (Systemic ruling 2026-11-13 12:43Z).
        ...descriptor, sharedSourceInputs, sourceCapturedAfter,
        newestCompleted: Boolean(revision && !captureFingerprints) || !requireCurrentSource });
      if (!reusable) continue;
      await probePreparedSourceRuntimeBundle({ built: reusable.built, component: descriptor.component, repoDir, env, signal });
      prepared[descriptor.component] = revision && captureFingerprints
        ? { ...reusable.built, sourceCapture: { ...capture, revision: revision.revision, overlayDigest: revision.overlayDigest ?? null } }
        : { ...reusable.built, sourceCapture: capture };
      records[descriptor.component] = record;
    }
    if (Object.keys(prepared).length !== components.length) {
      // Keep one verified sibling only for the immutable revision build.
      const [component] = Object.keys(prepared);
      if (onSibling && component && !sibling) sibling = {
        component, built: prepared[component], record: records[component],
        outputName: basename(resolve(prepared[component].runtimeDir, '../..')),
      };
      continue;
    }
    if (prepared.server && prepared.daemon && await readSourceRuntimeInputConflict({ stackBaseDir, replacements: prepared })) continue;
    // A completed immutable product needs no producer/fingerprint lease.
    // Publication custody validates completion and pins the chosen product;
    // probes stay outside this short publication section.
    const adopted = await withSourceBundlePublicationCustody({ bundleRoot, signal, operation: 'producer-adoption' }, async () => {
      if (captureFingerprints) for (const [index, descriptor] of components.entries()) {
        const outputDir = resolve(prepared[descriptor.component].runtimeDir, '../..');
        // A content-equal capture also serves this revision from now on.
        if (revision) {
          const record = records[descriptor.component];
          await publishSourceBundleCandidate({ bundleRoot, outputDir, record,
            candidateKey: sourceRuntimeRevisionCandidateKey({ repoDir, ...descriptor, revisionKey: revision.key }),
            alias: { revision: revision.revision, overlayDigest: revision.overlayDigest, inputIdentity: record.inputIdentity } });
        }
        if (!revision?.overlayDigest && !records[descriptor.component].sourceCapture?.overlayDigest) await publishSourceBundleCandidate({ bundleRoot, outputDir, record: records[descriptor.component],
          candidateKey: sourceRuntimeCandidateKey({ repoDir, ...descriptor }),
          producerCompletedAt: candidates[index].producerCompletedAt,
          producerCandidateKey: candidates[index].producerCandidateKey,
          alias: candidates[index].alias });
      }
      if (select) for (const [component, built] of Object.entries(prepared)) prepared[component] = await selectCompletedSourceRuntimeBundle({
        stackBaseDir, component, built, signal, reuseSelected, pendingRequestId: pending?.requestId, allowSuperseded });
      return true;
    });
    if (adopted) return prepared;
  }
  if (sibling) onSibling(sibling);
  return null;
}

// Compiler children can write inherited stdout, including during exit. Keep
// their diagnostics on stderr and use the same result-file boundary as workspace
// package workers so those writes cannot corrupt the finite build result.
async function withSourceRuntimeWorkerResult(run) {
  const directory = await mkdtemp(join(tmpdir(), 'hstack-source-result-'));
  const resultPath = join(directory, 'result.json');
  try {
    await run(resultPath);
    return JSON.parse(await readFile(resultPath, 'utf8'));
  } finally { await rm(directory, { recursive: true, force: true }); }
}

/** QA adopts completed products. Only this repository producer request enters
 * the compiler owner, under the execution host's shared admission locks. */
export async function prepareSourceRuntimeProducer({ repoDir, stackBaseDir, components, env = process.env,
  signal, sourceCapturedAfter, pending, reuseSelected, requireLastGreen = false, sourceRevision, devStartup = false,
  requestBaseArchive, dependencyRootDir: selectedDependencyRoot, logger = console, stderrStream = process.stderr }) {
  const installPins = [];
  let stopForwardingAbort;
  try {
  repoDir = resolve(repoDir);
  stackBaseDir = resolve(stackBaseDir);
  signal ??= pending?.signal;
  sourceCapturedAfter = normalizeSourceCapturedAfter(sourceCapturedAfter);
  components = components.map(component => ({ ...component, serverComponent: component.serverComponent ?? 'happier-server-light',
    ...(component.component === 'daemon' ? { serverComponent: 'happier-server-light', dbProvider: undefined } : {}) }));
  const context = resolveSourceRuntimeProducerContext({ repoDir, stackBaseDir, env });
  const requireCurrentSource = context.consumerStackName === context.producerStackName;
  const pinCheckout = !sourceRevision && devStartup && requireCurrentSource
    && isRepoStackIdentityName(context.producerStackName)
    && context.env.HAPPIER_STACK_RUNTIME_MODE !== 'source-snapshot'
    && components.length === 1 && components[0].component === 'daemon';
  let revision;
  // The producer's own source-dev Stack keeps its live-checkout runtime; a revision it
  // builds for QA consumers is published to the store, never selected into that Stack.
  const adopt = () => readCompletedProducerComponents({ repoDir, stackBaseDir, components, env: context.env,
    signal, sourceCapturedAfter, pending, reuseSelected, requireCurrentSource, requireLastGreen, revision, pinCheckout, select: !(requireCurrentSource && revision) });
  const report = prepared => {
    for (const [component, built] of Object.entries(prepared)) logger.error(`[source-bundle] adopted component=${component} producer=${context.producerStackName} rev=${built.sourceCapture?.revision ?? 'checkout'}${built.sourceCapture?.overlayDigest ? `+overlay:${built.sourceCapture.overlayDigest}` : ''} capturedAt=${built.sourceCapture?.capturedAt} inputIdentity=${built.sourceCapture?.inputIdentity}`);
    return prepared;
  };
  try {
    // QA consumers run a committed revision (+ declared overlay). The producer's own
    // development Stack keeps following its live checkout unless a revision is requested.
    if (sourceRevision || !requireCurrentSource) {
      revision = await resolveProducerRevision({ repoDir, sourceRevision, env: context.env });
    }
    if (!revision && !requireCurrentSource) logger.error('[source-bundle] capture source=checkout: no revision descriptor reached this host; other lanes\' uncommitted edits can enter this capture');
    const completed = await adopt();
    const buildsCheckoutServer = !revision && components.some(component => component.component === 'server');
    if (buildsCheckoutServer) {
      // Checkout captures can preflight their live catalog before build admission.
      // Revision captures use the selected server's catalog at migration admission;
      // another lane's untracked checkout migrations do not belong to that runtime.
      await assertSharedDatabaseMigrationsApplied({ serverDir: join(repoDir, 'apps/server'), env });
    }
    if (completed) return report(completed);
    if (requireLastGreen && !revision) throw sourceRuntimeCaptureUnavailable();
    if (!existsSync(join(repoDir, 'package.json'))) throw Object.assign(new Error('producer checkout is unavailable'), { code: 'ENOENT' });
    // Resolve before admission while the controller's archive transport is live.
    // Every worker pass consumes this root instead of re-deciding against the
    // checkout installation, which can change while the worker is queued.
    if (!selectedDependencyRoot && revision?.descriptorPath && context.env.HAPPIER_DEV_TARGET_EXECUTION !== '1') {
      await assertSourceBundleWriteBudget(sourceRevisionTreesRoot(context.producerStackBaseDir), context.env);
    }
    const dependencyRootDir = selectedDependencyRoot ?? (revision?.descriptorPath ? await resolveRevisionDependencyRoot({ pins: installPins, repoDir,
      descriptor: await readSourceRevisionDescriptor(revision.descriptorPath), treesRoot: sourceRevisionTreesRoot(context.producerStackBaseDir),
      requestBaseArchive, env: context.env, signal }) : null);
    signal?.throwIfAborted();
    let producerSignal = signal;
    const allowSuperseded = Boolean(pending?.requestId && pending.signal);
    if (allowSuperseded) {
      // Replacing an activation request revokes its selection. The admitted
      // compiler still owns the producer lease and publishes for its successor.
      const producer = new AbortController();
      const forwardAbort = () => {
        const reason = signal.reason;
        if (reason === pending.signal.reason && reason?.supersededByRequestId) return;
        producer.abort(reason);
      };
      signal.addEventListener('abort', forwardAbort, { once: true });
      stopForwardingAbort = () => signal.removeEventListener('abort', forwardAbort);
      producerSignal = producer.signal;
    }
    const response = await withSingleTrailingBuildPass({ run: async trailingPass => {
      if (trailingPass) signal?.throwIfAborted();
      const response = await withSourceRuntimeWorkerResult(async resultPath => {
        const result = await runWorkspaceBuildAdmission({ command: process.execPath,
          args: sourceBuildNodeArgs({ repoDir, scriptPath: fileURLToPath(import.meta.url), args: [JSON.stringify({ repoDir,
            stackBaseDir: context.producerStackBaseDir, consumerStackBaseDir: stackBaseDir, pendingRequestId: pending?.requestId,
            producerComponents: components, sourceCapturedAfter, reuseSelected, requireCurrentSource,
            revision: revision && { ...revision, latest: false }, pinCheckout, select: !(requireCurrentSource && revision), dependencyRootDir, trailingPass, resultPath,
            allowSuperseded })] }),
          // A revision and a moving-checkout capture share the same disk.
          // Keep the lease through the worker's publication and retirement.
          locks: [{ path: sourceRuntimeProducerBuildLockPath(context.producerStackBaseDir), kind: 'workspace', timeoutMs: null,
            errorLabel: 'source runtime producer lock' }],
          cwd: repoDir, env: context.env, signal: producerSignal, startsAtOnce: true,
          stdio: ['ignore', 'pipe', 'pipe'],
          captureStdout: false, onStdout: chunk => stderrStream.write(chunk),
          onStderr: chunk => stderrStream.write(chunk) });
        if (result.error) throw result.error;
        if (result.status !== 0) {
          const refusal = String(result.stderr).split('\n').map(line => parseSourceReloadRefusalLine(line, context.env))
            .find(refusal => refusal?.code);
          throw Object.assign(new Error(`producer exited with ${result.signal ?? result.status}`),
            { code: 'source_runtime_producer_failed', signal: result.signal, diagnostic: result.stderr, ...refusal, producerFailed: true });
        }
      });
      const failure = readTerminalBuildFailure(response);
      if (failure) throw failure;
      return response;
    } }).catch(async cause => {
      // The worker has settled and released its build locks. Reclaim abandoned
      // allocations even when the signal that interrupted the build is aborted.
      await retainAfterSourcePublication({ stackBaseDir: context.producerStackBaseDir, repoDir });
      throw cause;
    });
    signal?.throwIfAborted();
    return report(response);
  } catch (cause) {
    if (signal?.aborted) signal.throwIfAborted();
    if (cause instanceof SharedDatabaseMigrationError) throw cause;
    throw sourceRuntimeProducerUnavailable(cause, context);
  }
  } finally {
    stopForwardingAbort?.();
    await releaseRevisionInstallPins(installPins);
  }
}

async function prepareSourceRuntimeProducerInProcess({ repoDir, stackBaseDir, consumerStackBaseDir, pendingRequestId,
  producerComponents: components, sourceCapturedAfter, reuseSelected, requireCurrentSource, revision, pinCheckout = false, select = true, revisionArchivePath, dependencyRootDir, trailingPass, env = process.env, signal, allowSuperseded }) {
  if (pendingRequestId) await updatePendingSourcePreparationPhase({ stackBaseDir: consumerStackBaseDir,
    requestId: pendingRequestId, phase: 'building', allowSuperseded,
    ...(components.length === 1 ? { component: components[0].component } : {}), signal });
  const lookup = { repoDir, stackBaseDir: consumerStackBaseDir, components, env, signal, sourceCapturedAfter, reuseSelected,
    revision, pinCheckout, select, pending: { requestId: pendingRequestId }, allowSuperseded };
  const completed = await readCompletedProducerComponents({ ...lookup, requireCurrentSource });
  if (completed) return completed;
  // A checkout capture keys its locks before capture. A revision capture is
  // its own identity: capture first, then match content-equal builds by it.
  const checkoutFingerprints = revision ? null
    : await Promise.all(components.map(component => sourceBundleFingerprint({ repoDir, ...component, env })));
  if (checkoutFingerprints) {
    const historical = await readCompletedProducerComponents({ ...lookup, requireCurrentSource: true, captureFingerprints: checkoutFingerprints });
    if (historical) return historical;
  }
  const bundleRoot = join(dirname(stackBaseDir), 'source-bundles');
  const withBuildLocks = async (fingerprints, build) => {
    const locks = [...new Set(fingerprints)].sort().map(fingerprint => sourceBundleBuildLockPath(bundleRoot, fingerprint));
    const lock = async index => index < locks.length ? await withWorkspaceBundleLock(() => lock(index + 1), {
      lockPath: locks[index], timeoutMs: Infinity, staleAfterMs: Infinity, env, signal, errorLabel: 'source-bundle build lock' }) : await build();
    return await lock(0);
  };
  const buildComponents = async (fingerprints, sharedSourceInputs, adopted = {}) => {
    const prepared = { ...adopted };
    const emissions = [];
    try {
      for (const [index, descriptor] of components.entries()) {
        if (adopted[descriptor.component]) continue;
        emissions.push(await emitSharedSourceRuntimeBundle({
          repoDir, stackBaseDir, ...descriptor, fingerprint: fingerprints[index], sharedSourceInputs, pinCheckout, env, signal,
        }));
      }
      // Older callers may retry in this process. Current callers launch a new
      // admitted worker for a trailing compiler pass if publication detects drift.
      for (const emission of emissions) prepared[emission.component] = await emission.publish();
    } finally {
      for (const emission of emissions) emission.dispose();
    }
    // Adoption already checked the boundary against the revision's consumed bytes.
    if (sourceCapturedAfter != null && emissions.some(({ component }) => !(Date.parse(prepared[component].sourceCapture?.capturedAt) >= sourceCapturedAfter))) {
      throw sourceRuntimeCaptureUnavailable({
        message: 'Producer capture predates the requested sourceCapturedAfter boundary',
        nextAction: 'Request a fresh capture with a valid --source-after=<ISO timestamp> boundary',
      });
    }
    if (Object.keys(adopted).length) await assertSourceRuntimeInputCoherence({ stackBaseDir, replacements: prepared });
    await withSourceBundlePublicationCustody({ bundleRoot, signal, operation: 'producer-completion' }, async () => {
      const producerCompletedAt = new Date().toISOString();
      for (const descriptor of components) {
        const built = prepared[descriptor.component];
        const outputDir = resolve(built.runtimeDir, '../..');
        const record = await readOptionalJson(join(outputDir, 'source-bundle.json'));
        const alias = adopted[descriptor.component]?.sourceCapture && {
          revision: revision.revision, overlayDigest: revision.overlayDigest, inputIdentity: record.inputIdentity,
        };
        if (revision) await publishSourceBundleCandidate({ bundleRoot, outputDir, record,
          candidateKey: sourceRuntimeRevisionCandidateKey({ repoDir, ...descriptor, revisionKey: revision.key }), alias });
        // An overlay build serves only its declaring Stack and identical overlays.
        if (revision?.overlayDigest || record.sourceCapture?.overlayDigest) continue;
        const producerCandidateKey = sourceRuntimeCandidateKey({ repoDir, ...descriptor });
        await publishSourceBundleCandidate({ bundleRoot, outputDir, record,
          candidateKey: producerCandidateKey, producerCompletedAt, producerCandidateKey, alias });
      }
      if (select) for (const [component, built] of Object.entries(prepared)) prepared[component] = await selectCompletedSourceRuntimeBundle({
        stackBaseDir: consumerStackBaseDir, component, built, signal, reuseSelected, pendingRequestId, allowSuperseded });
    });
    return prepared;
  };
  const prepare = async () => {
    const sourceRoot = resolveStackSourceRuntimeDir(stackBaseDir);
    await mkdir(sourceRoot, { recursive: true });
    return await withSourceRuntimeStaging(sourceRoot, async allocate => {
      if (!revision) return await withBuildLocks(checkoutFingerprints, async () => {
        if (components.length > 1 && env.HAPPIER_DEV_TARGET_EXECUTION !== '1') await assertSourceBundleWriteBudget(sourceRoot, env, basename(stackBaseDir));
        const sharedSourceInputs = components.length > 1
          ? await captureSourceRuntimeSharedInputs({ repoDir, outputDir: await allocate('shared-inputs-'), env, signal }) : undefined;
        return await buildComponents(checkoutFingerprints, sharedSourceInputs);
      });
      // The controller describes its revision only once a capture needs it.
      if (env.HAPPIER_DEV_TARGET_EXECUTION !== '1') await assertSourceBundleWriteBudget(sourceRoot, env, basename(stackBaseDir));
      const captureComponents = components.map(({ component }) => component);
      if (captureComponents.length === 1 && captureComponents[0] === 'server' && env.HAPPIER_DEV_GUEST_CLI_EXPORT === '1') {
        captureComponents.push('daemon');
      }
      const descriptorPath = revision.descriptorPath ?? await writeSourceRevisionDescriptor({ repoDir, identity: revision,
        outputDir: await allocate('revision-'), components: captureComponents });
      const sharedSourceInputs = await captureSourceRuntimeSharedInputs({ repoDir, env, signal, treesRoot: sourceRevisionTreesRoot(stackBaseDir), revisionArchivePath, dependencyRootDir,
        outputDir: await allocate('shared-inputs-'), components: captureComponents, revision: { descriptorPath } });
      const fingerprints = await Promise.all(components.map(component => sourceBundleFingerprint({ repoDir, ...component, sharedSourceInputs, env })));
      // Digest adoption (94ce557e60c) against the revision's bytes, never the checkout's.
      const readCompletedCapture = onSibling => readCompletedProducerComponents({ ...lookup, requireCurrentSource: true,
        captureFingerprints: fingerprints, sharedSourceInputs, onSibling: components.length === 2 ? onSibling : undefined });
      const locks = [...fingerprints];
      const historical = await readCompletedCapture(({ record }) => locks.push(record.reuseFingerprint));
      if (historical) return historical;
      // The current graph can match consumed bytes despite a different full
      // fingerprint. Protect its actual directory from retirement during emit.
      return await withBuildLocks(locks, async () => {
        const adopted = {};
        const completed = await readCompletedCapture(({ component, record, built }) => {
          if (locks.includes(record.reuseFingerprint)) adopted[component] = built;
        });
        return completed ?? await buildComponents(fingerprints, sharedSourceInputs, adopted);
      });
    });
  };
  if (pinCheckout || trailingPass === true) return await prepare();
  return await withSourceCaptureRetry({ repoDir, env, signal,
    // The parent must release admission before another capture. Requests already
    // queued by an older parent retain the previous in-worker retry.
    beforeRetry: trailingPass === false ? error => {
      throw new BuildInputDriftError(error.message, { cause: error });
    } : undefined,
  }, prepare);
}

/** Build from the execution host's installed source. Stack consumers adopt the
 * newest completed producer result; explicit outputDir is the finite producer
 * boundary used by source-bundle tests and probes. A pending Stack
 * request prepares and retains shared candidates; its activation selects them.
 */
export async function buildSourceRuntimeBundle(options) {
  try {
    if (options.stackBaseDir) return await buildSourceRuntimeBundlePass(options);
    return await withSingleTrailingBuildPass({ run: () => buildSourceRuntimeBundlePass(options) });
  } catch (error) {
    await diagnoseSourceReloadFailure(error, options);
    await recordSourceReloadRefusal({ stackBaseDir: options.stackBaseDir, error, env: options.env });
    throw error;
  }
}

async function buildSourceRuntimeBundlePass(options) {
  // Explicit live-development starts resolve current inputs before launch.
  // Pending QA starts retain their revision and startup admission policy.
  const developmentServerStartup = options.devStartup === true;
  // A pending Stack start/reload is runtime-host startup work, just like dev
  // construction. Select the existing startup admission policy here so every
  // local/remote role shares it; standalone validation keeps capacity admission.
  options = { devStartup: Boolean(options.preparation ?? options.pending), ...options };
  if (options.pending && (!options.stackBaseDir || !options.pending.requestId || options.reuseSelected)) {
    throw new Error('[source-bundle] pending preparation requires a Stack request and current-input lookup');
  }
  // An explicit capture boundary belongs to producer selection, including
  // the controller daemon prepared for a remotely placed source Stack.
  const readLastGreen = Boolean(options.devStartup && options.preparation && !options.pending && !options.reuseSelected
    && options.sourceCapturedAfter == null);
  // Ordinary dev startup demands current source. Recovery starts the selected
  // daemon, with the same cold-start path when a live checkout has no selection.
  const liveDevStartup = developmentServerStartup && !options.sourceRevision
    && (options.env ?? process.env).HAPPIER_STACK_RUNTIME_MODE !== 'source-snapshot';
  if (options.reuseSelected === 'recovery') {
    options = { ...options, reuseSelected: liveDevStartup ? 'if-available' : true };
  } else if (liveDevStartup) {
    options = { ...options, reuseSelected: false };
  }
  const selection = options.reuseSelected || (!liveDevStartup && readLastGreen ? 'if-available' : false);
  if (options.stackBaseDir && selection) {
    const stackBaseDir = resolve(options.stackBaseDir);
    // Recovery and CLI commands read the pinned graph without consulting
    // moving source inputs or reserving source-build capacity.
    const readSelected = async () => {
      const record = await readSelectedSourceRuntimeRecord({
        stackBaseDir, component: options.component, required: selection !== 'if-available',
      });
      if (!record) return null;
      const { reuseFingerprint, sourceInputDigests, payloadDigests, inputIdentity, ...built } = record;
      return built;
    };
    // Read the component pair under the selection owner so a multi-component
    // activation cannot be observed halfway through its atomic publication.
    let selectedBundle = await withSourceBundlePublicationCustody({
      bundleRoot: join(dirname(stackBaseDir), 'source-bundles'), component: options.component,
      signal: options.signal, operation: 'selection-read',
    }, async () => {
      const selected = await readSelected();
      if (options.requireCoherentSelection === true) {
        await assertSourceRuntimeInputCoherence({ stackBaseDir });
      }
      return selected;
    });
    if (selectedBundle && options.component === 'server'
      && ((options.serverComponent && selectedBundle.serverComponent !== options.serverComponent)
        || (options.dbProvider && selectedBundle.dbProvider !== options.dbProvider))) {
      if (selection !== 'if-available') throw new Error('[source-bundle] selected server configuration does not match the requested server');
      selectedBundle = null;
    }
    if (selectedBundle) {
      if (options.component === 'daemon') {
        // The shared record reader also serves reload/recovery. Refuse only
        // where this request actually consumes the retained executable graph.
        await assertSourceRuntimeDependenciesCurrent({ entrypoint: selectedBundle.entrypoint, record: selectedBundle,
          component: options.component, env: options.env, signal: options.signal });
        await probeCliDistRuntimeImport(selectedBundle.entrypoint,
          { cwd: selectedBundle.cliDir, env: options.env, signal: options.signal, timeoutMs: null });
      }
      return developmentServerStartup ? { ...selectedBundle, lastGreen: true } : selectedBundle;
    }
  }
  if (!options.stackBaseDir) return await buildSourceRuntimeBundleOnce(options);
  return (await prepareSourceRuntimeProducer({ ...options, components: [{ component: options.component,
    serverComponent: options.serverComponent, dbProvider: options.dbProvider }] }))[options.component];
}

async function buildSourceRuntimeBundleOnce({ repoDir, outputDir, component, serverComponent = 'happier-server-light', dbProvider,
  env = process.env, signal, devStartup = false, sharedSourceInputs, logger = console, stderrStream = process.stderr }) {
  repoDir = resolve(repoDir);
  outputDir = resolve(outputDir);
  const result = await withSourceRuntimeWorkerResult(resultPath => runSourceBuildCommand({ repoDir, scriptPath: fileURLToPath(import.meta.url),
    args: [JSON.stringify({ repoDir, outputDir, component, serverComponent, dbProvider, sharedSourceInputs, resultPath })],
    env, signal, startsAtOnce: devStartup, captureStderr: true, captureStdout: false, stdoutStream: stderrStream, stderrStream }))
    .catch(error => {
      const refusal = error.message.split('\n').map(line => parseSourceReloadRefusalLine(line, env)).find(isSourceBundleDiskRefusal);
      if (refusal) Object.assign(error, refusal);
      throw error;
    });
  const failure = readTerminalBuildFailure(result);
  if (failure) throw failure;
  const {sourceInputDigests, inputIdentity, captureFingerprint, ...built} = result;
  try {
    signal?.throwIfAborted();
    const probeStarted = performance.now();
    await probePreparedSourceRuntimeBundle({ built, component, repoDir, env, signal });
    logSourceRuntimePhase(component, 'probe', probeStarted, undefined, logger);
    const publicationStarted = performance.now();
    await assertBuildInputDependencies({ sourceDir: built.dependencyRootDir ?? repoDir, env, state: built.dependencyPublication });
    await writeJsonAtomic(join(outputDir, 'source-bundle.json'), {...built, sourceInputDigests, inputIdentity});
    logSourceRuntimePhase(component, 'publication', publicationStarted, undefined, logger);
    return built;
  } catch (error) {
    if (error.code === 'BUILD_INPUTS_CHANGED') removeOwnedDirectorySync(outputDir);
    throw error;
  }
}

async function emitSharedSourceRuntimeBundle({ repoDir, stackBaseDir, component, serverComponent, dbProvider,
  fingerprint, sharedSourceInputs, pinCheckout, env = process.env, signal }) {
  const bundleRoot = join(dirname(stackBaseDir), 'source-bundles');
  const inputs = { repoDir, component, serverComponent, dbProvider, sharedSourceInputs, pinCheckout };
  // The selected bundle already has Stack retention. The dependency and UI
  // owners can share its bytes under the replacement's own paths.
  const incumbent = await withSourceBundlePublicationCustody({ bundleRoot, component, signal,
    operation: 'selection-read' }, () => readSelectedSourceRuntimeBundle({ stackBaseDir, component, required: false }));
  const retainedPluginUiInventoryPath = component === 'daemon' && incumbent && join(incumbent.runtimeDir, 'plugin-ui-inventory.js');
  await assertSourceBundleWriteBudget(bundleRoot, env, basename(stackBaseDir), { need: component === 'daemon' ? 'daemon' : 'server' });
  await mkdir(bundleRoot, {recursive:true});
  // This allocation is not a claim about checkout bytes. The existing
  // emitted-code identity below describes what this finite build produced.
  // Typed allocation kinds stay in the same store. Already-loaded legacy
  // retainers do not nominate these newly deferred shared candidates.
  const outputDir = await mkdtemp(join(bundleRoot, `runtime-${fingerprint}-`));
  let published = false;
  const dispose = () => {
    if (!published && existsSync(outputDir)) removeOwnedDirectorySync(outputDir);
  };
  try {
    // This worker inherits dependency custody and owns fingerprint custody and compiler admission.
    // There is no second launch/admission for the same finite graph.
    const {sourceInputDigests, inputIdentity, captureFingerprint, payloadDigests, ...built} = await buildSourceRuntimeBundleInProcess({
      ...inputs, outputDir, retainedPluginUiInventoryPath, retainedRuntime: incumbent,
      captureServerDependencies: component === 'server', recordPayloadDigests: true, env, signal,
    });
    signal?.throwIfAborted();
    const probeStarted = performance.now();
    await probePreparedSourceRuntimeBundle({ built, component, repoDir, env, signal });
    logSourceRuntimePhase(component, 'probe', probeStarted);
    const record = {...built, sourceInputDigests, payloadDigests, inputIdentity, reuseFingerprint:fingerprint};
    return { component, dispose, async publish() {
      signal?.throwIfAborted();
      const publicationStarted = performance.now();
      const result = await withSourceBundlePublication({ stackBaseDir, repoDir, outputDir, record, retainedRuntime: incumbent, signal,
        dependencySourceDir: built.dependencyRootDir ?? repoDir, dependencyEnv: env }, async () => {
        await publishSourceBundleCandidate({ bundleRoot, outputDir, record, candidateKey: sourceRuntimeCaptureCandidateKey(captureFingerprint) });
        return built;
      });
      published = true;
      logSourceRuntimePhase(component, 'publication', publicationStarted);
      return result;
    } };
  } catch (error) {
    dispose();
    throw error;
  }
}

/** Publish this prepared archive through the existing bundle owner. Its exact
 * revision can be reused by other selections, and its normal dependency root
 * record keeps the shared install until the last such bundle is retired. */
export async function retainPlacedStackControl({ stackBaseDir, stackControl, pending }) {
  const { root: preparedRoot, revision, dependencyRootDir } = stackControl;
  const bundleRoot = join(dirname(stackBaseDir), 'source-bundles');
  const root = join(bundleRoot, `runtime-tooling-${revision}-${basename(dependencyRootDir)}`);
  const marker = join(root, 'source-bundle.json');
  await pending.retainPreparation(root);
  const custody = { bundleRoot, signal: pending.signal, operation: 'tooling' };
  if (existsSync(marker) && await withSourceBundlePublicationCustody(custody, () => readOptionalJson(marker))) return { root };
  // The worker still uses preparedRoot. Link into the private clone directly,
  // keeping comparison and directory creation outside publication custody.
  return await withSourceRuntimeStaging(resolveStackSourceRuntimeDir(stackBaseDir), async allocate => {
    const started = performance.now();
    const staging = await allocate('revision-');
    const sealedBase = await newestPublishedRevisionDir(sourceRevisionTreesRoot(stackBaseDir));
    await cloneTree(preparedRoot, staging, { base: preparedRoot, clone: root, signal: pending.signal, sealedBase });
    await writeJsonAtomic(join(staging, 'source-bundle.json'), { component: 'stack-control', revision, dependencyRootDir });
    logSourceRuntimePhase('shared', 'tooling-clone', started);
    return await withSourceBundlePublicationCustody(custody, async () => {
      if (!await readOptionalJson(marker)) {
        await rm(root, { recursive: true, force: true });
        renameSync(staging, root);
      }
      return { root };
    });
  });
}

/** The source selection owner admits a complete replacement, without claiming
 * that its processes have loaded it. Preparation never writes these pointers.
 * A null UI selection clears the previous export on activation. Omit it to keep that selection.
 */
export async function admitSourceRuntimeReload({ stackBaseDir, components, ui, pending, signal = pending?.signal, stackControl, env = process.env, logger = console }) {
  signal?.throwIfAborted();
  if (components.daemon) {
    const started = performance.now();
    try {
      const incumbent = await readSelectedSourceRuntimeRecord({ stackBaseDir, component: 'daemon', required: false });
      await assertSourceReloadBundledPluginFailures({ replacementCliDir: components.daemon.runtimeDir, incumbentCliDir: incumbent?.runtimeDir });
      await assertSourceRuntimeDependenciesCurrent({ entrypoint: components.daemon.entrypoint, env, signal });
      await probeCliDistRuntimeImport(components.daemon.entrypoint,
        { cwd: components.daemon.cliDir, env, signal, timeoutMs: null });
    } catch (error) {
      await diagnoseSourceReloadFailure(error, { component: 'daemon', repoDir: env.HAPPIER_STACK_REPO_DIR, env, signal });
      throw error;
    } finally {
      logSourceRuntimePhase('daemon', 'replacement-loader', started, undefined, logger);
    }
  }
  if (components.server || ui) {
    const started = performance.now();
    try {
      // Replacement health smoke is service lifecycle; finite builders own admission.
      const treeDir = components.server?.sourceTree?.dir;
      const repoDir = treeDir ?? env.HAPPIER_STACK_REPO_DIR;
      // A revision is validated by its own smoke and source preloads.
      const scriptPath = treeDir ? join(treeDir, 'apps/stack/scripts/runtime/launch/smokeSourceRuntimeReload.mjs')
        : fileURLToPath(new URL('../runtime/launch/smokeSourceRuntimeReload.mjs', import.meta.url));
      if (treeDir && !existsSync(scriptPath)) {
        throw Object.assign(new Error('[source-bundle] selected source tree has no replacement smoke script'),
          { code: 'source_bundle_unavailable', component: 'server', entryGraph: 'server', phase: 'replacement-smoke',
            reason: 'source_tree_smoke_missing', retryable: false });
      }
      // A receipt for an earlier clone cannot warm this clone's loader cache.
      const smokeStackBaseDir = components.server?.env?.HAPPIER_SOURCE_RUNTIME_TRANSFORM_DIR ? null : stackBaseDir;
      await run(process.execPath, sourceBuildNodeArgs({ repoDir,
        scriptPath,
        args: [JSON.stringify({ stackBaseDir: smokeStackBaseDir, components, ui })] }),
      { cwd: repoDir, env, signal, ownedProcessGroup: true, captureFailureDiagnostic: true });
    } catch (error) {
      await diagnoseSourceReloadFailure(error, { component: 'server', repoDir: env.HAPPIER_STACK_REPO_DIR, env, signal });
      throw error;
    } finally {
      logSourceRuntimePhase('server', 'replacement-smoke', started, undefined, logger);
    }
  }
  return { activate: () => activatePreparedSourceRuntimeSelection({ stackBaseDir, components, ui, pending, signal, stackControl }) };
}

export async function activatePreparedSourceRuntimeSelection({ stackBaseDir, components, ui, pending, signal = pending?.signal, stackControl }) {
  const sourceRoot = resolveStackSourceRuntimeDir(stackBaseDir);
  const publish = () => withSourceBundlePublicationCustody({
    bundleRoot: join(dirname(stackBaseDir), 'source-bundles'), signal, operation: 'activation',
  }, async () => {
    const previous = new Map();
    try {
      for (const [component, built] of Object.entries(components)) {
        const record = await readOptionalJson(join(resolve(built.runtimeDir, '../..'), 'source-bundle.json'));
        if (record?.identity !== built.identity || record?.entrypoint !== built.entrypoint || !existsSync(built.entrypoint)) {
          throw Object.assign(new Error(`[source-bundle] cannot select an incomplete ${component} reload graph`),
            { code: 'source_bundle_unavailable', component, entryGraph: component, phase: 'activation', retryable: false });
        }
      }
      const selections = { ...Object.fromEntries(Object.entries(components).map(([component, built]) => [component,
        { ...sourceRuntimeSelection(built), ...(stackControl ? { stackControl } : {}) }])),
        ...(ui === undefined ? {} : { ui }) };
      for (const [component, selection] of Object.entries(selections)) {
        const path = join(sourceRoot, `selected-${component}.json`);
        previous.set(path, await readOptionalJson(path));
        if (selection === null) await rm(path, { force: true });
        else await writeJsonAtomic(path, selection);
      }
    } catch (error) {
      for (const [path, selection] of previous) {
        if (selection) await writeJsonAtomic(path, selection);
        else await rm(path, { force: true });
      }
      throw error;
    }
  });
  return await (pending ? pending.publishSelection(publish) : publish());
}

async function buildSourceRuntimeBundleInProcess({ repoDir, outputDir, component, serverComponent, dbProvider, retainedPluginUiInventoryPath, retainedRuntime, sharedSourceInputs, pinCheckout, captureServerDependencies = false, recordPayloadDigests = false, env = process.env, signal }) {
  if (component === 'server' && !sharedSourceInputs) {
    const { ensureServerGeneratedProviderOutputs } = await import('../utils/proc/pm.mjs');
    // A queued standalone build checks readiness at its actual capture point.
    // A shared capture already owns matching provider outputs for both roles.
    await ensureServerGeneratedProviderOutputs(join(repoDir, 'apps/server'), repoDir, { env, quiet: true, signal });
  }
  const dependencyRootDir = (await readSharedSourceInputManifest(sharedSourceInputs))?.dependencyRootDir ?? repoDir;
  let ownsOutput = false;
  try {
    return await withBuildInputDependencies({ sourceDir: dependencyRootDir, env, signal }, async (env, publication) => ({
      ...await consumeSourceRuntimeBuildInputs({ repoDir, outputDir, component, serverComponent, dbProvider,
        retainedPluginUiInventoryPath, retainedRuntime, sharedSourceInputs, pinCheckout, captureServerDependencies, recordPayloadDigests,
        env, signal, onOutputReady: () => { ownsOutput = true; } }),
      dependencyPublication: { ...publication.state,
        markerPath: resolveDependencyRefreshMarkerPath(resolveDependencyInstallRoot(dependencyRootDir)),
        generationPath: `${resolveDependencyRefreshLockPath(resolveDependencyInstallRoot(dependencyRootDir), env)}.generation`,
      },
    }));
  } catch (error) {
    if (ownsOutput && error.code === 'BUILD_INPUTS_CHANGED') removeOwnedDirectorySync(resolve(outputDir));
    throw error;
  }
}

function sourceRuntimeCargoTarget(outputDir, irohInputDigest) {
  return join(dirname(outputDir), 'iroh-cargo-target', 'source-runtime', irohInputDigest);
}

async function consumeSourceRuntimeBuildInputs({ repoDir, outputDir, component, serverComponent, dbProvider, retainedPluginUiInventoryPath, retainedRuntime, sharedSourceInputs, pinCheckout, captureServerDependencies, recordPayloadDigests, env, signal, onOutputReady }) {
  if (component !== 'daemon' && component !== 'server') throw new Error(`Unsupported source runtime component: ${component}`);
  repoDir = resolve(repoDir);
  outputDir = resolve(outputDir);
  await mkdir(outputDir, { recursive: true });
  if ((await readdir(outputDir)).length > 0) throw new Error(`Source runtime output directory must be empty: ${outputDir}`);
  onOutputReady();
  const sourceRepoDir = repoDir;
  const exportGuestPayload = env.HAPPIER_DEV_GUEST_CLI_EXPORT === '1';
  const guestPayloadTargets = component === 'daemon' || component === 'server' && exportGuestPayload ? readSourceGuestPayloadTargets(env) : null;
  const captured = await captureSourceWebBuildInputs({ repoDir, component, outputDir: join(outputDir, 'workspace'), signal, sharedSourceInputs,
    includeGuestPayload: exportGuestPayload });
  const sourceCapture = { inputIdentity: captured.inputIdentity, capturedAt: captured.capturedAt,
    ...(captured.revision ? { revision: captured.revision.revision, overlayDigest: captured.revision.overlayDigest } : {}) };
  repoDir = captured.repoDir;
  // Installed packages come from here; sourceRepoDir stays the checkout identity.
  const dependencyRootDir = captured.dependencyRootDir ?? sourceRepoDir;
  const projectDir = join(repoDir, 'apps', component === 'daemon' ? 'cli' : 'server');
  const runtimeDir = join(outputDir, 'apps', component === 'daemon' ? 'cli' : 'server');
  await mkdir(runtimeDir, { recursive: true });
  const manifest = JSON.parse(await readFile(join(projectDir, 'package.json'), 'utf8'));
  const requireFromProject = createRequire(pathToFileURL(join(projectDir, 'package.json')));
  const esbuild = requireFromProject('esbuild');
  // Each admitted worker owns exactly one build. Retire its native service
  // before returning the result to the long-lived caller.
  const interrupt = () => { esbuild.stop(); process.exit(130); };
  process.once('SIGINT', interrupt);
  process.once('SIGTERM', interrupt);
  try {
    const built = await emitSourceRuntimeBundle({ repoDir, sourceRepoDir, dependencyRootDir, capturedFiles: captured.files, guestPayloadTargets,
      captureDependencies: pinCheckout || Boolean(captured.revision) || env.HAPPIER_STACK_RUNTIME_MODE === 'source-snapshot',
      outputDir, component, serverComponent, dbProvider, retainedPluginUiInventoryPath, retainedRuntime, captureServerDependencies,
      recordPayloadDigests, projectDir, runtimeDir, manifest, requireFromProject, esbuild, env, signal });
    if (guestPayloadTargets) {
      const guestStarted = performance.now();
      console.error(`[source-bundle] phase=guest-payload component=${component} status=building`);
      built.guestPayload = await buildSourceGuestPayload({ repoDir, sourceRepoDir, outputDir,
        cargoTargetDir: built.irohInputDigest && sourceRuntimeCargoTarget(outputDir, built.irohInputDigest),
        ...(captured.dependencyRootDir ? { dependencyRootDir } : {}),
        targets: guestPayloadTargets, sourceCapture, env, signal,
        onTiming: ({ phase, target, elapsedMs }) => {
          console.error(`[source-bundle] phase=${phase} component=${component} target=${target} elapsedMs=${elapsedMs}`);
        } });
      logSourceRuntimePhase(component, 'guest-payload-return', guestStarted);
      built.env = { ...built.env, ...sourceGuestPayloadEnvironment(built.guestPayload) };
    }
    const identityStarted = performance.now();
    const inputIdentity = await sourceBundleFingerprint({ repoDir, identityRepoDir: sourceRepoDir,
      component, serverComponent, dbProvider, consumedPaths: Object.keys(built.sourceInputDigests), sharedSourceInputs, env });
    const captureFingerprint = await sourceBundleFingerprint({ repoDir, identityRepoDir: sourceRepoDir,
      component, serverComponent, dbProvider, sharedSourceInputs, env });
    logSourceRuntimePhase(component, 'input-identity', identityStarted);
    const sourceRunnerPublicKey = component === 'server' ? await readSourceRunnerPublicKey(env) : null;
    return { ...built, inputIdentity, captureFingerprint, ...(sourceRunnerPublicKey ? { sourceRunnerPublicKey } : {}),
      // Retains a revision's own installation while this graph links into it.
      ...(captured.dependencyRootDir ? { dependencyRootDir } : {}),
      sourceCapture, ...(component === 'server'
      ? { serverComponent, dbProvider: dbProvider ?? (serverComponent === 'happier-server-light' ? 'sqlite' : 'postgres') } : {}) };
  } catch (error) {
    throw rememberSourceCaptureFailure(error, captured);
  } finally {
    removeOwnedDirectorySync(repoDir);
    esbuild.stop();
    process.removeListener('SIGINT', interrupt);
    process.removeListener('SIGTERM', interrupt);
  }
}

// Private finite worker: callers use the public function above so every source
// build goes through the existing host admission owner before graph construction.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log = (...values) => console.error(...values);
  let options;
  try {
    options = JSON.parse(process.argv[2]);
    let result;
    if (options.stackBaseDir) {
      // Preserve cancellation during fingerprint observation/publication;
      // graph construction also retires its own native esbuild service.
      const cancellation = new AbortController();
      const interrupt = () => cancellation.abort();
      process.once('SIGINT', interrupt);
      process.once('SIGTERM', interrupt);
      try {
        const signal = cancellation.signal;
        const prepare = env => prepareSourceRuntimeProducerInProcess({ ...options, env, signal });
        // The source capture owns authored bytes. Keep its installed workspace
        // links stable through compilation and publication, then release them.
        result = options.pinCheckout ? await withDependencyConsumption({ installDir: resolveDependencyInstallRoot(options.repoDir),
          env: process.env, signal, stableCheckout: true }, prepare) : await prepare(process.env);
      } finally {
        process.removeListener('SIGINT', interrupt);
        process.removeListener('SIGTERM', interrupt);
      }
    } else result = await withSourceCaptureRetry({ ...options, env: process.env,
      beforeRetry: () => removeOwnedDirectorySync(resolve(options.outputDir)) },
      async () => {
        await assertSourceBundleWriteBudget(resolve(options.outputDir), process.env);
        return await buildSourceRuntimeBundleInProcess(options);
      });
    if (options.resultPath) await writeFile(options.resultPath, JSON.stringify(result));
    else process.stdout.write(JSON.stringify(result)); // Already queued pre-cutover workers.
  } catch (error) {
    await diagnoseSourceReloadFailure(error, { ...options, env: process.env });
    if (options?.producerComponents) Object.assign(error, { sourceStack: process.env.HAPPIER_STACK_STACK,
      phase: error.phase ?? 'source-producer', retryable: error.retryable ?? true,
      code: error.code ?? 'source_runtime_producer_failed' });
    const failure = serializeTerminalBuildFailure(error, { includeRetryableDrift: true });
    // A retryable worker result is not a terminal reload refusal. The shared
    // convergence owner settles its trailing pass before the caller reports it.
    if (!failure || isTerminalBuildFailure(error)) emitSourceReloadRefusal(error);
    if (failure) {
      if (options?.resultPath) await writeFile(options.resultPath, JSON.stringify(failure));
      else process.stdout.write(JSON.stringify(failure));
    }
    else if (error?.name === 'AbortError') process.exitCode = 130;
    else {
      console.error(error);
      process.exitCode = 1;
    }
  }
}

async function emitSourceRuntimeBundle({ repoDir, sourceRepoDir, dependencyRootDir = sourceRepoDir, capturedFiles, guestPayloadTargets, captureDependencies, captureServerDependencies, outputDir, component, serverComponent, dbProvider, retainedPluginUiInventoryPath, retainedRuntime, recordPayloadDigests,
  projectDir, runtimeDir, manifest, requireFromProject, esbuild, env, signal }) {
  let phaseStarted = performance.now();
  let activePhase = 'input-digests';
  const phase = (name, next) => {
    logSourceRuntimePhase(component, name, phaseStarted);
    phaseStarted = performance.now();
    activePhase = next;
  };
  try {
  const { transform } = esbuild;
  const sourceInputDigests = {};
  // Include separately compiled Plugin UI/collection migrations, compiler
  // tooling and copied resources from this same view. Main-code neighbours
  // participate only when the real loader consumes them; membership still
  // invalidates additions/deletions that can alter resolution.
  // The full guest payload owns additional code beyond the daemon entry graph.
  for (const path of capturedFiles.filter(path => guestPayloadTargets || !isCompilerTracedSource(path))) {
    const absolute = join(repoDir, path);
    if ((await lstat(absolute)).isFile()) sourceInputDigests[path] = createHash('sha256').update(await readFile(absolute)).digest('hex');
  }
  const rendererOutputs = new Set();
  const readSourceInput = async path => {
    const contents = await readFile(path);
    if (rendererOutputs.has(path)) return contents;
    const capturedKey = relative(repoDir, path);
    const key = (capturedKey.startsWith('..' + sep) ? relative(sourceRepoDir, path) : capturedKey).split(sep).join('/');
    const digest = createHash('sha256').update(contents).digest('hex');
    const previous = sourceInputDigests[key];
    sourceInputDigests[key] = previous === undefined || previous === digest ? digest : null;
    return contents;
  };
  const captureInputs = {name:'source-runtime-consumed-inputs', setup(builder) {
    builder.onLoad({filter:/.*/, namespace:'file'}, async ({path}) => ({
      contents:await readSourceInput(path), loader:'default', resolveDir:dirname(path),
    }));
  }};
  // Capture the bytes actually returned to esbuild, including sidecar graphs.
  // Its metafile inventories paths/byte counts, not the consumed content digest.
  // Linked external maps retain the captured TypeScript in sourcesContent.
  // Metafile outputs include them in the same retained code/identity inventory.
  // Native preparation helpers consume the same captured source exports as
  // the main graph; captured workspaces need no installed dist products.
  const build = options => esbuild.build({...options, conditions:[SOURCE_CONDITION], sourcemap:'linked', sourcesContent:true,
    plugins:[...(options.plugins ?? []), captureInputs]});
  const workspacePackages = await readWorkspacePackages(repoDir);
  const rendererPrep = join(projectDir, 'scripts/preparePublicRendererAssets.mjs');
  if (component === 'server' && existsSync(rendererPrep)) {
    const { preparePublicRendererAssets, PUBLIC_RENDERER_ASSET_PATHS } = await import(pathToFileURL(rendererPrep).href);
    for (const output of Object.values(PUBLIC_RENDERER_ASSET_PATHS)) rendererOutputs.add(join(projectDir, output));
    for (const input of new Set(await preparePublicRendererAssets({ projectDir, traceInputs: true }))) {
      await readSourceInput(input);
    }
  }
  phase('input-digests', 'entry-preparation');
  const entries = {};
  let migrationSource;
  let sqliteMigration = false;
  const pluginMetadata = [];
  const daemonProjectionRoot = join(repoDir, '.source-daemon-projections');
  let derivesDaemonProjections = false;
  const outputPrefix = component === 'daemon' ? 'apps/cli' : 'apps/server';
  const chunkDir = `${outputPrefix}/src/chunks`;
  let privatePluginEntryResolver;
  let lazySourceEntryResolver;
  if (component === 'daemon') {
    const generatorPath = join(projectDir, 'scripts/build-owned/generateBundledPluginEntries.ts');
    derivesDaemonProjections = existsSync(generatorPath) || existsSync(join(repoDir, 'packages/plugins'));
    if (derivesDaemonProjections) {
      // Derive the locator/declaration closure from these captured inputs.
      // Committed projections remain the package/CI checker's responsibility.
      await run(process.execPath, sourceBuildNodeArgs({ repoDir, scriptPath: generatorPath,
        args: ['--daemon-projections', '--daemon-output-root', daemonProjectionRoot] }), {
        cwd: repoDir, env, signal, stdio: ['ignore', 'ignore', 'inherit'], captureFailureDiagnostic: true,
        terminateGroupOnExit: true,
      });
      await lstat(join(daemonProjectionRoot, 'apps/cli/src/plugins/projection/registry/sources/generatedBundledPluginManifests.ts'));
    }
    const cli = await readCliSourceEntries({repoDir, manifest, transform, chunkDir,
      projectionRoot: derivesDaemonProjections ? daemonProjectionRoot : repoDir});
    ({ privatePluginEntryResolver, lazySourceEntryResolver } = cli);
    Object.assign(entries, cli.entries);
    pluginMetadata.push(...cli.pluginMetadata.map(item => ({...item, dir:join(outputDir,item.prefix)})));
  } else {
    if (serverComponent !== 'happier-server-light' && serverComponent !== 'happier-server') throw new Error(`Unsupported server component: ${serverComponent}`);
    entries[`${outputPrefix}/sources/main`] = join(projectDir, 'sources', serverComponent === 'happier-server-light' ? 'main.light.ts' : 'main.ts');
    const provider = dbProvider ?? (serverComponent === 'happier-server-light' ? 'sqlite' : 'postgres');
    const migrationScript = { postgres: 'full', mysql: 'mysql', pglite: 'light' }[provider];
    if (migrationScript) {
      migrationSource = join(projectDir, 'scripts', `migrate.${migrationScript}.deploy.ts`);
      entries[`${outputPrefix}/scripts/migrate`] = migrationSource;
    } else if (provider === 'sqlite') {
      sqliteMigration = true;
      entries[`${outputPrefix}/scripts/migrate`] = 'source-runtime:sqlite-migration';
    } else if (provider !== 'sqlite') throw new Error(`Unsupported source database provider: ${provider}`);
  }
  phase('entry-preparation', 'esbuild-main');
  let irohPackageRoot;
  let irohInputDigest;
  const plugin = {
    name: 'source-runtime-boundaries',
    setup(builder) {
      if (component === 'server') builder.onLoad({ filter: /publicProfileFonts\.ts$/ }, async args => {
        if (args.path !== join(projectDir, 'sources/app/account/profile/render/publicProfileFonts.ts')) return;
        // This physical asset reader belongs to the retained server package,
        // regardless of the main/shared chunk esbuild places its code in.
        return { contents: (await readSourceInput(args.path)).toString('utf8').replaceAll('import.meta.url',
          JSON.stringify(pathToFileURL(join(runtimeDir, 'package.json')).href)), loader: 'ts', resolveDir: dirname(args.path) };
      });
      if (sqliteMigration) {
        builder.onResolve({ filter: /^source-runtime:sqlite-migration$/ }, () => ({ path: 'sqlite-migration', namespace: 'source-runtime' }));
        builder.onLoad({ filter: /.*/, namespace: 'source-runtime' }, () => ({
          contents: `import {runSqliteMigrationDeploy} from ${JSON.stringify(join(projectDir, 'scripts/migrate.sqlite.deploy.ts'))};\nawait runSqliteMigrationDeploy({serverRoot:${JSON.stringify(runtimeDir)},runSchemaSync:async()=>{}});\n`,
          loader: 'js', resolveDir: projectDir,
        }));
      }
      if (migrationSource) builder.onLoad({ filter: /migrate\.(?:full|mysql|light)\.deploy\.ts$/ }, async (args) => {
        if (args.path !== migrationSource) return;
        return {
          contents: (await readSourceInput(args.path)).toString('utf8').replaceAll('import.meta.url', JSON.stringify(pathToFileURL(join(runtimeDir, 'scripts/migrate.mjs')).href)),
          loader: 'ts', resolveDir: dirname(args.path),
        };
      });
      builder.onResolve({ filter: /generated\/(?:sqlite|mysql)-client/ }, (args) => {
        const capturedPath = resolve(args.resolveDir, args.path);
        const generatedPath = relative(join(projectDir, 'generated'), capturedPath);
        if (component === 'server' && !isAbsolute(generatedPath) && generatedPath !== '..'
          && !generatedPath.startsWith(`..${sep}`)) {
          // Static and dynamic imports share the retained server's generated
          // support root, never the finite input view or its original locator.
          return { path: join(runtimeDir, 'generated', generatedPath), external: true };
        }
        const inputPath = relative(repoDir, capturedPath);
        return { path: !isAbsolute(inputPath) && inputPath !== '..' && !inputPath.startsWith(`..${sep}`)
          ? join(sourceRepoDir, inputPath) : capturedPath, external: true };
      });
      builder.onLoad({ filter: /iroh-native[\\/]src[\\/]nodeNative\.ts$/ }, async (args) => {
        irohPackageRoot = join(runtimeDir, 'iroh-native');
        return {
          contents: (await readSourceInput(args.path)).toString('utf8').replaceAll('import.meta.url',
            JSON.stringify(pathToFileURL(join(irohPackageRoot, 'src/nodeNative.ts')).href)),
          loader: 'ts', resolveDir: dirname(args.path),
        };
      });
    },
  };
  const result = await build({
    absWorkingDir: repoDir, entryPoints: entries, outdir: outputDir,
    bundle: true, splitting: true, format: 'esm', platform: 'node', target: 'node20',
    ...SOURCE_RUNTIME_OUTPUT_OPTIONS,
    tsconfig: join(projectDir, 'tsconfig.json'),
    chunkNames: `${chunkDir}/[name]-[hash]`,
    banner: { js: SOURCE_RUNTIME_COMMONJS_BANNER },
    define: { ...SOURCE_RUNTIME_COMMONJS_DEFINE,
      ...(component === 'server' ? { __HAPPIER_GUEST_CLI_SOURCE__: JSON.stringify(env.HAPPIER_BUILD_GUEST_CLI_SOURCE ?? 'home-payload'),
        __HAPPIER_GUEST_CLI_CHANNEL__: JSON.stringify(env.HAPPIER_BUILD_GUEST_CLI_CHANNEL ?? 'publicdev'),
        __HAPPIER_DEV_GUEST_CLI_EXPORT_AVAILABLE__: JSON.stringify((env.HAPPIER_BUILD_GUEST_CLI_SOURCE ?? 'home-payload') === 'home-payload'),
        // Source-only Runner trust root; the release builder (buildRuntime.ts) never sets it.
        ...await resolveSourceRunnerServerDefine({ env, repoDir: sourceRepoDir }) } : {}) },
    metafile: true, logLevel: 'silent', plugins: [
      ...(derivesDaemonProjections ? [createCliSourceProjectionResolver({projectionRoot: daemonProjectionRoot})] : []),
      ...(privatePluginEntryResolver ? [privatePluginEntryResolver] : []),
      ...(lazySourceEntryResolver ? [lazySourceEntryResolver] : []),
      plugin, createWorkspaceSourceResolver({workspacePackages, requireFromProject}),
    ],
  });
  const emittedFiles = Object.keys(result.metafile.outputs).map(file => resolve(repoDir, file));
  await stripUnusedSourceRuntimeBanners(emittedFiles);
  await dropRedundantSourceRuntimeChunkImports(emittedFiles);
  phase('esbuild-main', 'plugin-resources');
  const runtimeManifest = component === 'daemon' ? {
    ...manifest, type: 'module', main: './src/index.mjs', module: './src/index.mjs',
    exports: Object.fromEntries(Object.keys(manifest.exports ?? {}).map((key) => [
      key, `./package-dist/${key === '.' ? 'index' : key.slice(2)}.mjs`,
    ])),
    imports: Object.fromEntries(Object.entries(manifest.imports ?? {}).map(([key, value]) => [
      key, `./package-dist/${sourceExport(value, key).slice('./src/'.length).replace(/\.[^.]+$/, '')}.mjs`,
    ])),
  } : { ...manifest, type: 'module' };
  await writeFile(join(runtimeDir, 'package.json'), JSON.stringify(runtimeManifest));
  const retainedCodeFiles = Object.keys(result.metafile.outputs).map((file) => resolve(repoDir, file));
  for (const item of pluginMetadata) {
    await mkdir(join(item.dir, '.happier-plugin'), { recursive: true });
    await writeFile(join(item.dir, 'package.json'), JSON.stringify({ ...item.package,
      exports: runtimePackageExports(item.package.exports), imports: runtimePackageExports(item.package.imports) }));
    await writeFile(join(item.dir, '.happier-plugin/plugin.json'), JSON.stringify(item.manifest));
    // Use the same manifest-path owner as packaged workspaces. Resources are
    // retained code inputs, not links back to the moving checkout.
    for (const relativePath of readBundledPluginPackageResourceRelativePaths(item.dir)) {
      const destination = join(item.dir, relativePath);
      await mkdir(dirname(destination), { recursive: true });
      await writeFile(destination, await readSourceInput(join(item.sourceDir, relativePath)));
      retainedCodeFiles.push(destination);
    }
  }
  phase('plugin-resources', 'plugin-ui');
  if (pluginMetadata.some(item => item.manifest.contributes !== undefined)) {
    const preparationDir = await mkdtemp(join(runtimeDir, '.source-plugin-ui-'));
    const inventoryPath = join(runtimeDir, 'plugin-ui-inventory.js');
    try {
      // The same source compiler used by native CLI construction owns these
      // graphs. Checkout dist can be republished while this daemon is serving.
      await run(process.execPath, ['--conditions=happier-source', '--import',
        pathToFileURL(join(repoDir, 'packages/cli-common/registerSourceRuntime.mjs')).href,
        join(repoDir, 'apps/ui/scripts/prepareSourcePluginUiArtifacts.mjs')], {
        cwd: repoDir, env, signal, stdio: ['ignore', 'ignore', 'inherit'], captureFailureDiagnostic: true,
        input: JSON.stringify({
          repoRoot: repoDir, outputDir: preparationDir, outputPath: inventoryPath,
          retainedInventoryPath: retainedPluginUiInventoryPath ?? inventoryPath,
          plugins: pluginMetadata.map(item => ({
            directory: item.package.name.slice('@happier-dev/plugins-'.length), manifest: item.manifest,
          })),
          artifactOutputDirs: Object.fromEntries(pluginMetadata.map(item => [
            item.package.name.slice('@happier-dev/plugins-'.length), join(item.dir, 'dist/happier-plugin-ui'),
          ])),
        }),
      });
      retainedCodeFiles.push(inventoryPath);
      const collect = async directory => {
        for (const entry of await readdir(directory, { withFileTypes: true })) {
          const path = join(directory, entry.name);
          if (entry.isDirectory()) await collect(path);
          else retainedCodeFiles.push(path);
        }
      };
      for (const item of pluginMetadata) await collect(join(item.dir, 'dist/happier-plugin-ui'));
    } finally {
      removeOwnedDirectorySync(preparationDir);
    }
  }
  phase('plugin-ui', component === 'daemon' ? 'runtime-dependencies' : 'runtime-resources');
  for (const key of Object.keys(entries).filter((key) => key.startsWith(`${outputPrefix}/`))) {
    const target = join(outputDir, `${key}.mjs`);
    await writeFile(target, `export * from './${key.split('/').at(-1)}.js';\n`);
    retainedCodeFiles.push(target);
  }
  const installedProjectDir = join(dependencyRootDir, 'apps', component === 'daemon' ? 'cli' : 'server');
  if (component === 'server') {
    const retainGeneratedFile = async (source, target) => {
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, await readSourceInput(source));
      await chmod(target, (await lstat(source)).mode & 0o777);
      retainedCodeFiles.push(target);
    };
    // Keep the generated clients and the @prisma/client wrapper that loads the
    // default one with this graph after the temporary input capture is retired.
    // They sit where the server's install layout has them (apps/server).
    // A capture-owned Prisma layout (older revisions) adds its client package and
    // clients, which sit where that layout put them (the root node_modules).
    const clientRoots = readRevisionServerClientRoots(repoDir);
    for (const path of capturedFiles.filter(path => isSourceServerGeneratedInput(path)
      || clientRoots.some(root => path.startsWith(`${root}/`)))) {
      if (captureServerDependencies && clientRoots.some(root => root.endsWith('/@prisma/client')
        && path.startsWith(`${root}/`))) continue; // The package closure retains the wrapper.
      await retainGeneratedFile(join(repoDir, path), join(outputDir, path));
    }
    if (captureServerDependencies) {
      // The captured wrapper resolves its generated sibling through the bundle's
      // root. Keep the provider output in its original captured location.
      const defaultLink = join(outputDir, 'node_modules/.prisma/client');
      const defaultClient = [
        join(runtimeDir, 'generated/default-client'),
        ...clientRoots.filter(root => root.endsWith('/.prisma/client')).map(root => join(outputDir, root)),
        join(runtimeDir, 'node_modules/.prisma/client'),
      ]
        .find(path => existsSync(path));
      if (defaultClient && !existsSync(defaultLink)) {
        await mkdir(dirname(defaultLink), { recursive: true });
        await symlink(process.platform === 'win32' ? defaultClient : relative(dirname(defaultLink), defaultClient),
          defaultLink, process.platform === 'win32' ? 'junction' : 'dir');
      } else if (!defaultClient && !existsSync(defaultLink) && manifest.dependencies?.['@prisma/client']) {
        // A checkout-owned installation can generate the default client inside
        // its dependency generation. Capture it under the same reader and
        // match its stamp against the schema from the captured Server.
        const [client] = resolveServerGeneratedClients({ repoDir: sourceRepoDir, sourceDir: dependencyRootDir });
        const generated = join(sourceRepoDir, client.client);
        const readIfPresent = path => existsSync(path) ? readFileSync(path) : null;
        if (readStaleServerGeneratedClients({ clients: [client],
          readSchema: path => path === client.schema ? readIfPresent(join(repoDir, path)) : null,
          readStamp: path => readIfPresent(join(sourceRepoDir, path)),
        }).length) throw new BuildInputDriftError('[source-bundle] installed default Prisma client does not match the captured Server schema');
        for (const path of readWorkspaceBuildInputs(generated, { sourceRoots: [], additionalInputPaths: ['.'], stat: statSync })) {
          await retainGeneratedFile(join(generated, path), join(defaultLink, path));
        }
      }
    } else {
      await mountInstalledNodeModules({ sourceModules: join(dependencyRootDir, 'node_modules'), targetModules: join(outputDir, 'node_modules') });
      // The captured clients stay physical; the mount fills the rest of each scope.
      await mountInstalledNodeModules({ sourceModules: join(installedProjectDir, 'node_modules'),
        targetModules: join(runtimeDir, 'node_modules') });
    }
  } else if (!captureDependencies) {
    await linkInstalledDirectory(join(dependencyRootDir, 'node_modules'), join(outputDir, 'node_modules'));
    await linkInstalledDirectory(join(installedProjectDir, 'node_modules'), join(runtimeDir, 'node_modules'));
    // Plugin entries live outside apps/cli, but externalize against that same
    // host. Preserve its Node lookup chain before the checkout-root fallback.
    await linkInstalledDirectory(join(installedProjectDir, 'node_modules'), join(outputDir, 'packages/node_modules'));
  }
  if (irohPackageRoot) {
    const started = performance.now();
    const packagePath = 'packages/iroh-native';
    const nativeInputs = Object.entries(sourceInputDigests).filter(([path]) =>
      path.startsWith(`${packagePath}/rust/`) || path === `${packagePath}/rust-toolchain.toml`
        || path === `${packagePath}/scripts/build-node-addon.mjs`
        || path === `${packagePath}/scripts/ensure-rust-toolchain.mjs`).sort(([a], [b]) => a.localeCompare(b));
    irohInputDigest = createHash('sha256').update(JSON.stringify([process.platform, process.arch, nativeInputs])).digest('hex');
    const { buildNodeAddon } = await import(pathToFileURL(join(repoDir, packagePath, 'scripts/build-node-addon.mjs')).href);
    // A cold nl3 Rust build measured 76 s. Share intermediates beside the
    // external runtime outputs, never inside the checkout Metro watches or a
    // completed read-only bundle. Runtimes only load their private addon copy.
    const cargoTargetDir = sourceRuntimeCargoTarget(outputDir, irohInputDigest);
    const addonPath = await buildNodeAddon({ packageDir: join(repoDir, packagePath),
      artifactDir: join(irohPackageRoot, 'native'), cargoTargetDir, env,
      runCommand: (command, args, options) => runCapture(command, args, { ...options, signal }) });
    const packageJson = join(irohPackageRoot, 'package.json');
    await writeFile(packageJson, await readSourceInput(join(repoDir, packagePath, 'package.json')));
    retainedCodeFiles.push(addonPath, packageJson);
    logSourceRuntimePhase(component, 'iroh-native', started);
  }
  let authorPackageInputIdentities;
  let authorRuntimeImports = [];
  if (component === 'daemon') {
    phase('runtime-dependencies', 'author-packages');
    // Only hosts declaring public author packages need a physical author
    // closure; tiny source runtime fixtures have no such package inventory.
    if ((manifest.bundledDependencies ?? []).some(name => workspacePackages.get(name)?.manifest.happier?.publicSdkRelease)) {
      const author = await emitSourceAuthorPackages({repoDir,sourceRepoDir,projectDir,runtimeDir,workspacePackages,
        build,sourceInputDigests,readSourceInput,retainedRuntime,env,signal,
        // Author externals come from the installation this runtime's dependencies
        // come from, captured or linked: a linked runtime's node_modules name that
        // installation (its dependency generation), never a physical tree inside
        // this runtime (2026-11-18: every repo-dev start refused diff as outside
        // the runtime root).
        authorDependencies: {
          resolveFromPackageJsonPath: bundle => join(dependencyRootDir, relative(repoDir, bundle.srcDir), 'package.json'),
          toolRootDir: dependencyRootDir,
          dereferenceRootDir: dependencyRootDir }});
      // Author closures can exceed the engine's function-argument limit.
      for (const path of author.codeFiles) retainedCodeFiles.push(path);
      authorPackageInputIdentities = author.inputIdentities;
      authorRuntimeImports = author.runtimeImports;
    }
    phase('author-packages', 'runtime-resources');
    const sidecars = await bundleCliSourceSidecars({repoDir,outputDir:join(runtimeDir,'scripts'),build,workspacePackages,requireFromProject});
    for (const path of sidecars.codeFiles) retainedCodeFiles.push(path);
    Object.assign(result.metafile.inputs,sidecars.metafile.inputs);
    Object.assign(result.metafile.outputs,sidecars.metafile.outputs);
    // Server graphs join once the generated public-profile renderer is regenerated
    // from its escaped protocol regex (its checked-in output still carries one).
    await assertSourceRuntimeCode(Object.keys(result.metafile.outputs).map(file => resolve(repoDir, file)));
    if (existsSync(join(projectDir, 'assets'))) await cp(join(projectDir, 'assets'), join(runtimeDir, 'assets'), { recursive: true });
    const projectedCli = join(daemonProjectionRoot, 'apps/cli');
    const failuresPath = join(runtimeDir, BUNDLED_PLUGIN_PUBLICATION_FAILURES_RELATIVE_PATH);
    await mkdir(dirname(failuresPath), { recursive: true });
    if (derivesDaemonProjections) {
      if (existsSync(join(projectedCli, 'assets'))) await cp(join(projectedCli, 'assets'), join(runtimeDir, 'assets'), { recursive: true });
      await cp(join(projectedCli, BUNDLED_PLUGIN_PUBLICATION_FAILURES_RELATIVE_PATH), failuresPath);
    } else {
      await writeFile(failuresPath, '[]');
    }
    const nativeSource = join(projectDir, 'native/processcustody');
    const buildsProcessCustody = existsSync(join(nativeSource, 'go.mod'));
    const buildsCliProxyApi = pluginMetadata.some(item => item.package.name === '@happier-dev/plugins-cliproxyapi');
    if (buildsProcessCustody || buildsCliProxyApi) {
      // Vendor tools retain their installed lifecycle. First-party native code
      // must match this source graph, and staging must not write through a link
      // into the checkout's installed tools.
      const sourceTools = join(installedProjectDir, 'tools');
      for (const entry of existsSync(sourceTools) ? await readdir(sourceTools, { withFileTypes: true }) : []) {
        if (entry.name !== 'unpacked') {
          if (entry.isDirectory()) await linkInstalledDirectory(join(sourceTools, entry.name), join(runtimeDir, 'tools', entry.name));
          else { await mkdir(join(runtimeDir, 'tools'), { recursive: true }); await cp(join(sourceTools, entry.name), join(runtimeDir, 'tools', entry.name)); }
          continue;
        }
        const destination = join(runtimeDir, 'tools/unpacked');
        await mkdir(destination, { recursive: true });
        for (const tool of await readdir(join(sourceTools, 'unpacked'), { withFileTypes: true })) {
          if ((buildsProcessCustody && (/^happier-process-custody(?:\.exe)?$/.test(tool.name) || tool.name === 'targets'))
            || (buildsCliProxyApi && /^happier-cliproxyapi-managed(?:\.exe)?$/.test(tool.name))) continue;
          if (tool.isDirectory()) await linkInstalledDirectory(join(sourceTools, 'unpacked', tool.name), join(destination, tool.name));
          else await cp(join(sourceTools, 'unpacked', tool.name), join(destination, tool.name));
        }
      }
      const preparationDir = await mkdtemp(join(runtimeDir, '.source-native-'));
      try {
        const targetPath = join(preparationDir, 'target.mjs');
        await build({ entryPoints: [join(repoDir, 'packages/cli-common/src/componentArtifacts/targets.ts')],
          outfile: targetPath, bundle: true, platform: 'node', format: 'esm', logLevel: 'silent' });
        const { CLI_BINARY_TARGETS, resolveCurrentBinaryTarget } = await import(pathToFileURL(targetPath).href);
        const target = resolveCurrentBinaryTarget({ availableTargets: CLI_BINARY_TARGETS });
        const runCommand = (command, args, options) => runCapture(command, args,
          { ...options, env: { ...env, ...options?.env }, signal });
        if (buildsProcessCustody) {
          const capture = await captureBuildInputFiles({ sourceDir: repoDir, captureDir: preparationDir,
            readPaths: () => readWorkspaceBuildInputs(projectDir, {
              sourceRoots: [], includeRootInputs: false, additionalInputPaths: ['native/processcustody'],
            })
              .filter(path => path.startsWith('native/')).map(path => relative(repoDir, join(projectDir, path))) });
          for (const path of capture.files) sourceInputDigests[path] = createHash('sha256')
            .update(await readFile(join(preparationDir, path))).digest('hex');
          const ownerPath = join(preparationDir, 'custody.mjs');
          await build({ entryPoints: [join(repoDir, 'packages/cli-common/src/componentArtifacts/stageProcessCustodyRuntime.ts')],
            outfile: ownerPath, bundle: true, platform: 'node', format: 'esm', logLevel: 'silent' });
          const { stageProcessCustodyRuntime, stageProcessCustodyTargetRuntimes } = await import(pathToFileURL(ownerPath).href);
          const { executablePath } = await stageProcessCustodyRuntime({ repoRoot: preparationDir, payloadDir: runtimeDir, target, runCommand });
          retainedCodeFiles.push(executablePath);
          // Container-target helpers (static Linux, both architectures) ship with every runtime.
          retainedCodeFiles.push(...Object.values(await stageProcessCustodyTargetRuntimes({ repoRoot: preparationDir, payloadDir: runtimeDir, runCommand })));
        }
        if (buildsCliProxyApi) {
          const ownerPath = join(preparationDir, 'cliproxyapi.mjs');
          const commandsPath = join(preparationDir, 'commands.mjs');
          await build({ entryPoints: [join(repoDir, 'packages/cli-common/src/componentArtifacts/stageCliProxyApiManagedRuntime.ts')],
            outfile: ownerPath, bundle: true, platform: 'node', format: 'esm', logLevel: 'silent' });
          await build({ entryPoints: [join(repoDir, 'packages/cli-common/src/componentArtifacts/commands.ts')],
            outfile: commandsPath, bundle: true, platform: 'node', format: 'esm', logLevel: 'silent' });
          const { stageCliProxyApiManagedRuntime } = await import(pathToFileURL(ownerPath).href);
          const { resolvePnpmCommand } = await import(pathToFileURL(commandsPath).href);
          const staged = await stageCliProxyApiManagedRuntime({ repoRoot: repoDir, payloadDir: runtimeDir,
            target, pnpm: resolvePnpmCommand(), runCommand });
          retainedCodeFiles.push(staged.executablePath, staged.licensePath, staged.thirdPartyNoticesPath);
        }
      } finally { removeOwnedDirectorySync(preparationDir); }
    } else await linkInstalledDirectory(join(installedProjectDir, 'tools'), join(runtimeDir, 'tools'));
    const assets = join(projectDir, 'src/plugins/projection/registry/static-assets');
    if (existsSync(assets)) await cp(assets, join(runtimeDir, 'package-dist/plugins/projection/registry/static-assets'), { recursive: true });
  } else {
    if (existsSync(join(projectDir, 'sources/app/account/profile/render/publicProfileFonts.ts'))) {
      const { stagePublicProfileAssets } = await import('../../../server/scripts/buildPublicProfileRenderer.mjs');
      for (const path of await stagePublicProfileAssets({ projectDir, outDir: runtimeDir })) retainedCodeFiles.push(path);
    } else await linkInstalledDirectory(join(installedProjectDir, 'assets'), join(runtimeDir, 'assets'));
    const copyPrismaInputs = async (source, destination) => {
      await mkdir(destination, { recursive: true });
      for (const name of await readdir(source)) {
        const path = join(source, name);
        const target = join(destination, name);
        if ((await lstat(path)).isDirectory()) await copyPrismaInputs(path, target);
        else if (/\.(?:prisma|sql)$/.test(name) || name === 'migration_lock.toml') {
          // Record exactly the bytes emitted, just like the source-code loader.
          await writeFile(target, await readSourceInput(path));
        }
      }
    };
    if (existsSync(join(projectDir, 'prisma'))) await copyPrismaInputs(join(projectDir, 'prisma'), join(runtimeDir, 'prisma'));
  }
  phase('runtime-resources', 'output-identity');
  const distInputs = Object.keys(result.metafile.inputs).filter(file => isFirstPartyBuiltInput(file, workspacePackages));
  if (distInputs.length) throw new Error(`Source runtime consumed first-party built code: ${distInputs.join(', ')}`);
  const externalFirstParty = Object.values(result.metafile.outputs).flatMap((out) => out.imports)
    .filter((item) => item.external && (item.path.startsWith('@happier-dev/') || workspacePackages.has(packageNameOfSpecifier(item.path))));
  if (externalFirstParty.length) throw new Error(`Source runtime left first-party code external: ${externalFirstParty.map((item) => item.path).join(', ')}`);
  await writeFile(join(runtimeDir, 'metafile.json'), JSON.stringify(result.metafile));
  // Only installed external imports remain mutable after source emission. Keep
  // the full installation publication for finite build/reload admission, while
  // launch demand compares the closure this retained CLI actually imports.
  // Unbundled sidecars keep relative imports to their retained siblings; those
  // files already participate in the bundle identity above, not the install.
  const runtimeImports = component === 'daemon' || captureServerDependencies ? [...new Map([...Object.values(result.metafile.outputs)
    .flatMap(output => output.imports).filter(item => item.external && !item.path.startsWith('.')
      && (!captureServerDependencies || !isAbsolute(item.path)))
    .map(item => {
      const entry = { path: item.path, resolveFrom: join(installedProjectDir, 'package.json') };
      return entry;
    }), ...authorRuntimeImports].map(entry => [JSON.stringify(entry), entry])).values()] : null;
  const runtimeDependencyClosure = runtimeImports ? (captureDependencies || captureServerDependencies
    ? await captureRuntimeDependencies({ imports: runtimeImports, outputDir, sourceRepoDir: dependencyRootDir,
      manifestPath: join(projectDir, 'package.json'), retainedRuntime, server: captureServerDependencies, signal })
    : { imports: runtimeImports, identity: readSourceRuntimeDependencyIdentity({ imports: runtimeImports, signal }) }) : null;
  const defaultClientManifest = 'node_modules/.prisma/client/package.json';
  if (captureServerDependencies && existsSync(join(outputDir, defaultClientManifest))) {
    runtimeDependencyClosure.packageFiles.push(defaultClientManifest);
  }
  const hash = createHash('sha256');
  // Sharing uses these same final emitted bytes from the sealed bundle record.
  const payloadDigests = recordPayloadDigests && process.platform !== 'win32' ? new Map() : null;
  for (const absolute of retainedCodeFiles.sort()) {
    const contents = await readFile(absolute);
    hash.update(relative(runtimeDir, absolute));
    hash.update(contents);
    if (payloadDigests) {
      payloadDigests.set(relative(outputDir, absolute), createHash('sha256').update(contents).digest('hex'));
    }
  }
  // Native source changes select a new identity even when the compiler emits
  // identical bytes (for example after an input-only Rust edit).
  if (irohInputDigest) hash.update(irohInputDigest);
  if (runtimeDependencyClosure?.captured) hash.update(runtimeDependencyClosure.identity);
  const identity = hash.digest('hex').slice(0, 16);
  const entrypoint = join(runtimeDir, component === 'daemon' ? 'src/index.mjs' : 'sources/main.mjs');
  phase('output-identity');
  return {
    identity, entrypoint, runtimeCommand: entrypoint, args: [], runtimeDir, sourceInputDigests,
    ...(payloadDigests ? { payloadDigests: [...payloadDigests] } : {}),
    ...(irohInputDigest ? { irohInputDigest } : {}),
    ...(runtimeDependencyClosure ? { runtimeDependencyClosure } : {}),
    ...(authorPackageInputIdentities ? { authorPackageInputIdentities } : {}),
    ...(component === 'daemon' ? {
      nodeEntrypoint: entrypoint, cliDir: runtimeDir,
      env: {
        HAPPIER_STACK_CLI_ROOT_DIR: runtimeDir,
        HAPPIER_CLI_SUBPROCESS_ENTRYPOINT: entrypoint,
        HAPPIER_CLI_SUBPROCESS_PREFER_TSX: '0',
        HAPPIER_CLI_SUBPROCESS_ALLOW_TSX_FALLBACK: '0',
      },
    } : {
      serverDir: runtimeDir, env: {
        ...(dbProvider ? { HAPPIER_DB_PROVIDER: dbProvider } : {}),
        ...((dbProvider ?? (serverComponent === 'happier-server-light' ? 'sqlite' : 'postgres')) === 'sqlite'
          ? { HAPPIER_SQLITE_MIGRATIONS_DIR: join(runtimeDir, 'prisma/sqlite/migrations') } : {}),
      },
      migration: migrationSource || sqliteMigration
        ? { mode: 'external', command: join(runtimeDir, 'scripts/migrate.mjs'), args: [], cwd: runtimeDir }
        : { mode: 'in-process' },
    }),
  };
  } catch (error) {
    logSourceRuntimePhase(component, activePhase, phaseStarted, 'failed');
    if (isTerminalBuildFailure(error)) console.error(redactFailureDiagnostic(error.message, env));
    throw error;
  }
}
