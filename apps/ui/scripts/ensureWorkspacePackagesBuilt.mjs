import { dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdir, mkdtemp, readFile, realpath, rm, stat } from 'node:fs/promises';
import { WORKSPACE_BUILD_MODE_ENV, resolveWorkspaceBuildMode } from '../../../scripts/workspaces/workspaceChildBuildEnv.mjs';
import { prepareUiBrowserBundles } from './prepareUiBrowserBundles.mjs';
import { readMetroFileChanges } from './metroFileChanges.mjs';
import localeAssetPaths from './localeAssetPaths.cjs';

import { waitForDependencyRefresh } from '../../stack/scripts/utils/proc/dependency_refresh.mjs';
import { withJsonOwnerFileLock } from '../../stack/scripts/utils/proc/jsonOwnerFileLock.mjs';
import { assertExpoDevPluginUiInventoryProject } from '../../stack/scripts/utils/expo/expo.mjs';
import { PLUGIN_UI_PUBLISHED_LINE } from '../../stack/scripts/utils/dev/expo_dev_supervision.mjs';
import { fileDigestMetadataIdentity } from '../../stack/scripts/utils/fs/cached_file_digest.mjs';
import { verifyUiPatchedDependencies } from '../tools/postinstall/verifyReactNativeEnrichedMarkdownWebStreamingPatch.mjs';
import { prepareSourceUiAssets, publishSourceUiAssets, readSourceUiAssetsRecord,
  resolveSourceUiAssetsRecordPath } from './prepareSourceUiAssets.mjs';
export { verifyUiPatchedDependencies } from '../tools/postinstall/verifyReactNativeEnrichedMarkdownWebStreamingPatch.mjs';
export { retainBundledPluginUiArtifactsInventory } from './generateBundledPluginUiArtifacts.mjs';
import {
  generateBundledPluginUiArtifacts as generateBundledPluginUiArtifactsDefault,
  resolveBundledPluginUiArtifactsOutputPath,
  resolveBundledPluginUiArtifactsInputPaths,
  retainBundledPluginUiArtifactsInventory,
  reapBundledPluginUiArtifactStore,
} from './generateBundledPluginUiArtifacts.mjs';

const uiDir = dirname(dirname(fileURLToPath(import.meta.url)));

function isWithin(root, path) {
  const suffix = relative(root, path);
  return suffix !== '..' && !suffix.startsWith(`..${sep}`) && !isAbsolute(suffix);
}

export async function waitForMetroFileMap({ graph, watcher, paths, signal }) {
  const missing = () => paths.find(path => !graph.doesFileExist(path));
  if (!missing()) return;
  if (!watcher?.on) throw new Error('Metro watcher is unavailable while admitting generated UI assets');
  await new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      watcher.off?.('change', onChange);
      signal?.removeEventListener('abort', onAbort);
    };
    const finish = (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) reject(error); else resolve();
    };
    const onChange = () => {
      if (!missing()) finish();
    };
    const onAbort = () => finish(signal.reason ?? new Error('Metro asset admission aborted'));
    watcher.on('change', onChange);
    signal?.addEventListener('abort', onAbort, { once: true });
    onChange();
  });
}

async function waitForMetroPluginUiInventory({ metroServer, metroConfig, inventoryPath, artifactStoreDir, sourceAssetsRecordPath = resolveSourceUiAssetsRecordPath(inventoryPath), signal }) {
  const pluginPaths = resolveBundledPluginUiArtifactsInputPaths(inventoryPath)?.slice(1);
  if (!pluginPaths) throw new Error(`Invalid source Plugin UI inventory: ${inventoryPath}`);
  const pluginAssets = new Set(pluginPaths);
  const sourceAssets = readSourceUiAssetsRecord(sourceAssetsRecordPath)?.assetPaths ?? [];
  // Locale assets resolve and transform from disk even without a Metro watcher.
  const paths = [...pluginPaths, ...sourceAssets.filter(path =>
    !localeAssetPaths.isLocaleBundlePath(metroConfig.projectRoot, path))];
  const roots = [metroConfig.projectRoot, ...metroServer.getWatchFolders()];
  const realRoots = (await Promise.all(roots.map(async root => {
    try { return await realpath(root); }
    catch (error) {
      // Metro retains startup roots when a workspace package is retired.
      // Each consumed asset still has to exist beneath a surviving real root.
      if (['ENOENT', 'ENOTDIR'].includes(error.code)) return null;
      throw error;
    }
  }))).filter(root => root !== null);
  const blockList = [metroConfig.resolver.blacklistRE || metroConfig.resolver.blockList].flat().filter(Boolean);
  const extensions = new Set([...metroConfig.resolver.sourceExts, ...metroConfig.resolver.assetExts,
    ...metroConfig.watcher.additionalExts]);
  for (const path of paths) {
    let reason;
    if (artifactStoreDir && pluginAssets.has(path) && !isWithin(artifactStoreDir, path)) reason = 'outside the consumer artifact store';
    else if (!roots.some(root => isWithin(root, path))) reason = 'outside Metro projectRoot/watchFolders';
    else if (blockList.some(pattern => pattern.test(path))) reason = 'excluded by Metro resolver.blockList';
    else if (!extensions.has(extname(path).slice(1))) reason = 'extension is not indexed by Metro';
    if (!reason) {
      try {
        const target = await realpath(path);
        if (!(await stat(target)).isFile()) reason = 'asset is not a regular file';
        else if (!realRoots.some(root => isWithin(root, target))) reason = `real path is outside Metro projectRoot/watchFolders: ${target}`;
        else if (blockList.some(pattern => pattern.test(target))) reason = `real path is excluded by Metro resolver.blockList: ${target}`;
        else if (!extensions.has(extname(target).slice(1))) reason = `real path extension is not indexed by Metro: ${target}`;
      } catch (error) {
        if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error;
        reason = 'asset does not exist';
      }
    }
    if (reason) throw Object.assign(new Error(`Source Plugin UI inventory ${inventoryPath} cannot index ${path}: ${reason}`),
      { code: 'plugin_ui_inventory_unindexable' });
  }
  const bundler = metroServer.getBundler().getBundler();
  const graph = await bundler.getDependencyGraph();
  signal?.throwIfAborted();
  // A generated asset is written before its index, but Metro admits new files
  // asynchronously. Subscribe to the existing file-map change feed and publish
  // only after the graph has indexed every referenced path.
  const missing = paths.find(path => !graph.doesFileExist(path));
  if (missing) await waitForMetroFileMap({ graph, watcher: bundler.getWatcher(), paths, signal });
  return paths;
}

function withPluginUiPublication(artifactStoreDir, signal, action) {
  // Warm startup and Metro refresh can publish from separate processes.
  // Serialize retirement with selection through publication for this store.
  return withJsonOwnerFileLock(action, {
    lockPath: resolve(artifactStoreDir, '../.plugin-ui-publication.lock'),
    errorLabel: 'source Plugin UI publication',
    timeoutMs: Infinity,
    signal,
  });
}

export async function reapPublishedPluginUiArtifactStore({ inventoryPath, dryRun, signal }) {
  const artifactStoreDir = resolve(dirname(inventoryPath), 'artifacts');
  return await withPluginUiPublication(artifactStoreDir, signal, () => reapBundledPluginUiArtifactStore({
    artifactStoreDir, inventoryPaths: [inventoryPath], dryRun, retainCandidate: () => false,
  }));
}

function readRequestedPluginUiInventoryPath(uiPackageDir, env) {
  const requested = String(env.HAPPIER_UI_PLUGIN_ARTIFACT_INVENTORY ?? '').trim();
  if (!requested) return '';
  if (!isAbsolute(requested)) {
    throw new Error('HAPPIER_UI_PLUGIN_ARTIFACT_INVENTORY must be an absolute path');
  }
  const inventoryPath = resolve(requested);
  assertExpoDevPluginUiInventoryProject(inventoryPath, uiPackageDir);
  return inventoryPath;
}

export async function prepareUiSourcePluginInventory({ uiPackageDir = uiDir, env = process.env, signal, metroServer, metroConfig, preparePlugins = true } = {}) {
  const requestedInventory = readRequestedPluginUiInventoryPath(uiPackageDir, env);
  const repoRoot = resolve(uiPackageDir, '../..');
  // The compiler import itself reads installed modules, before its subprocess
  // can apply dependency admission. Wait at this owning entry point first.
  await waitForDependencyRefresh({ installDir: repoRoot, env, signal });
  const parent = requestedInventory ? dirname(requestedInventory) : resolve(uiPackageDir, '.expo/hstack/plugin-ui-inputs');
  await mkdir(parent, { recursive: true });
  const outputPath = requestedInventory || resolve(parent, 'inventory.js');
  const artifactStoreDir = resolve(parent, 'artifacts');
  return await withPluginUiPublication(artifactStoreDir, signal, () => prepareUiSourcePluginInventoryInStore({
    repoRoot, outputPath, artifactStoreDir, env, signal, metroServer, metroConfig, preparePlugins,
  }));
}

async function prepareUiSourcePluginInventoryInStore({ repoRoot, outputPath, artifactStoreDir, env, signal, metroServer, metroConfig, preparePlugins }) {
  const { prepareSourcePluginUiInventory } = await import('../../stack/scripts/build/build_source_web_ui.mjs');
  // The artifact owner already knows excluded compiler scratch and its age,
  // process custody and inventory references. Reuse it before allocating again.
  await reapBundledPluginUiArtifactStore({ artifactStoreDir, inventoryPaths: [outputPath], stagingOnly: true });
  // Compiler scratch has no serving consumer. Only verified content-addressed
  // assets outlive this call; the Stack retires them once no inventory names them.
  // Metro already excludes this canonical staging prefix at its crawl boundary;
  // otherwise deleting finished scratch races the fallback watcher's descent.
  const outputDir = await mkdtemp(resolve(dirname(outputPath), `.happier-plugin-ui-stage-${process.pid}-`));
  const candidatePath = resolve(outputDir, 'inputs/inventory.js');
  const sourceAssetsRecordPath = resolveSourceUiAssetsRecordPath(candidatePath);
  try {
    // The fallback watcher's initial enumeration registers existing files but
    // does not emit additions. Do not publish between Metro's crawl and watch.
    if (metroServer) await metroServer.getBundler().getBundler().getDependencyGraph();
    signal?.throwIfAborted();
    const buildMode = resolveWorkspaceBuildMode({ env, buildMode: env[WORKSPACE_BUILD_MODE_ENV] ?? 'source-dev' });
    await prepareSourcePluginUiInventory({ repoDir: repoRoot, outputDir, inventoryPath: candidatePath,
      retainedInventoryPath: outputPath, artifactStoreDir, deferSourceAssetsPublication: true, preparePlugins, env, signal,
      devStartup: true, retainLastGreenWorkers: buildMode !== 'strict' });
    if (metroServer) await waitForMetroPluginUiInventory({ metroServer, metroConfig,
      inventoryPath: candidatePath, artifactStoreDir, sourceAssetsRecordPath, signal });
    signal?.throwIfAborted();
    const candidate = await readFile(candidatePath, 'utf8');
    const current = await readFile(outputPath, 'utf8').catch(error => { if (error.code !== 'ENOENT') throw error; return null; });
    if (candidate !== current && !await retainBundledPluginUiArtifactsInventory({ inventoryPath: candidatePath, outputPath })) {
      throw new Error('Source Plugin UI preparation produced an invalid inventory');
    }
    await publishSourceUiAssets({ recordPath: sourceAssetsRecordPath,
      outputPath: resolveSourceUiAssetsRecordPath(outputPath) });
    return { ok: true, built: [], skipped: [], outputPath, published: candidate !== current };
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
}

/** Consume Metro's already-batched changes; do not create another file watcher
 * or debounce clock. The canonical compiler reuses unchanged plugin entries. */
export function watchUiSourcePluginInventory({ metroServer, metroConfig, uiPackageDir = uiDir, env = process.env, logger = console }) {
  env = { ...env };
  const inventoryPath = String(env.HAPPIER_UI_PLUGIN_ARTIFACT_INVENTORY ?? '').trim();
  const repoRoot = resolve(uiPackageDir, '../..');
  const watcher = metroServer.getBundler().getBundler().getWatcher();
  const cancellation = new AbortController();
  let closed = false;
  let queued = false;
  let pluginsQueued = false;
  let pending = Promise.resolve();
  let inputsPromise;
  let admission;
  // Identity of the observed inputs the last successful preparation consumed.
  let preparedIdentity;
  const sourceAssetsRecordPath = resolveSourceUiAssetsRecordPath(inventoryPath);
  const publicationIdentity = async () => (await Promise.all([inventoryPath, sourceAssetsRecordPath].map(async path => {
    try { return fileDigestMetadataIdentity(await stat(path, { bigint: true })); }
    catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  }))).join('\n');
  const report = error => { if (!closed) logger.error('[plugin-ui] source inventory refresh failed:', error); };
  const inputs = () => inputsPromise ??= (async () => {
    await waitForDependencyRefresh({ installDir: repoRoot, env, signal: cancellation.signal });
    const { readWorkspacePackages } = await import('../../../packages/cli-common/sourceRuntimeEntries.mjs');
    const { readSourcePluginUiBuildInputs } = await import('../../stack/scripts/utils/fs/workspaceBuildInputs.mjs');
    const packages = await readWorkspacePackages(repoRoot);
    const cli = JSON.parse(await readFile(resolve(repoRoot, 'apps/cli/package.json'), 'utf8'));
    const packageInputs = new Map();
    // Discovery shares Expo's esbuild service; retain only one graph in flight.
    const groups = [await readSourcePluginUiBuildInputs({ repoDir: repoRoot,
      compiler: true, inventory: true, packages, includeDirectories: true, packageInputs })];
    for (const name of (cli.bundledDependencies ?? []).filter(name => name.startsWith('@happier-dev/plugins-'))) {
      groups.push(await readSourcePluginUiBuildInputs({ repoDir: repoRoot,
        pluginDirectory: name.slice('@happier-dev/plugins-'.length), inventory: true, packages, includeDirectories: true, packageInputs }));
    }
    const sourceInputs = readSourceUiAssetsRecord(resolveSourceUiAssetsRecordPath(inventoryPath))?.inputPaths ?? [];
    const pluginPaths = new Set([...groups.flat(), 'apps/cli/package.json', 'apps/ui/package.json'].map(path => resolve(repoRoot, path)));
    const paths = new Set([...pluginPaths, ...sourceInputs, ...sourceInputs.map(path => dirname(path))].map(path => resolve(repoRoot, path)));
    return { paths, pluginPaths };
  })().catch(error => { inputsPromise = null; throw error; });
  const onChange = event => {
    const changedFiles = readMetroFileChanges(event);
    if (changedFiles.length === 0) return;
    // Publication changes and removal/repair of admitted files invalidate at
    // the existing watcher boundary, before asynchronous compiler discovery.
    if (changedFiles.some(({ filePath, type }) =>
      filePath === inventoryPath || filePath === sourceAssetsRecordPath
        || (type !== 'change' && admission?.paths.has(filePath)))) admission = undefined;
    const previous = pending;
    const refresh = inputs().then(async ({ paths, pluginPaths }) => {
      const { isWorkspaceBuildInputIgnoredPath } = await import('../../stack/scripts/utils/fs/workspaceBuildInputs.mjs');
      const changed = changedFiles.find(({ filePath, type }) => {
        let path = filePath;
        if (paths.has(path)) return true;
        if (isWorkspaceBuildInputIgnoredPath(relative(repoRoot, path))) return false;
        // Directory membership matters for additions/removals and repairing
        // missing imports. An edit to an unrelated sibling is not a UI input.
        if (type === 'change') return false;
        while (dirname(path) !== path) {
          path = dirname(path);
          if (paths.has(path)) return true;
        }
        return false;
      });
      if (closed || !changed) return;
      pluginsQueued ||= changedFiles.some(({ filePath, type }) =>
        pluginPaths.has(filePath) || (type !== 'change' && pluginPaths.has(dirname(filePath))
          && !isWorkspaceBuildInputIgnoredPath(relative(repoRoot, filePath))));
      if (queued) return;
      queued = true;
      await previous;
      // Arrivals during an install share one refresh. Edits during the actual
      // compiler still request the existing trailing preparation.
      try {
        await waitForDependencyRefresh({ installDir: repoRoot, env, signal: cancellation.signal });
      } finally { queued = false; }
      if (closed) return;
      // An event is not a change: generated locale bundles, files added beneath
      // an input directory's subtree and same-bytes rewrites leave every observed
      // input (content, and member names of input directories) as the last
      // successful preparation read it. Read after the install wait and before
      // compiling, so an edit made while compiling still differs next time.
      const { readBuildInputIdentity } = await import('../../../scripts/workspaces/buildInputConvergence.mjs');
      const identity = await readBuildInputIdentity({ sourceDir: repoRoot,
        files: [...paths].map(path => relative(repoRoot, path)), directoryEntries: true });
      const preparePlugins = pluginsQueued;
      pluginsQueued = false;
      if (closed || identity === preparedIdentity) return;
      logger.info?.(`[source-ui] phase=${preparePlugins ? 'plugin-ui-refresh' : 'source-assets-refresh'} input=${relative(repoRoot, changed.filePath)}`);
      try {
        const { published } = await prepareUiSourcePluginInventory({ uiPackageDir, env, signal: cancellation.signal, metroServer, metroConfig, preparePlugins });
        preparedIdentity = identity;
        // The Stack supervisor retires superseded graphs after this line.
        if (published) logger.info?.(PLUGIN_UI_PUBLISHED_LINE);
      } finally { inputsPromise = null; }
    });
    // Retain discovery and preparation for trailing refreshes and shutdown;
    // serving requests consume the published inventory independently.
    pending = Promise.all([previous, refresh.catch(report)]).then(() => {});
  };
  watcher.on('change', onChange);
  void inputs().catch(report);
  return { async ready() {
    cancellation.signal.throwIfAborted();
    // Background preparation publishes only after Metro admits its assets.
    // Requests keep consuming the last-green publication while it is in flight.
    // A one-shot child/warm-start parent can publish without this process's
    // callback. Two metadata reads detect that atomic publication; immutable
    // asset files and Metro's file map are admitted once per publication.
    const identity = await publicationIdentity();
    if (!admission || admission.identity !== identity) {
      const candidate = { identity, paths: new Set(), promise: undefined };
      candidate.promise = waitForMetroPluginUiInventory({ metroServer, metroConfig,
        inventoryPath, signal: cancellation.signal }).then(paths => {
        candidate.paths = new Set(paths);
      }).catch(error => {
        if (admission === candidate) admission = undefined;
        throw error;
      });
      admission = candidate;
    }
    await admission.promise;
  }, async close() {
    closed = true;
    watcher.off('change', onChange);
    cancellation.abort();
    await pending;
  } };
}

export async function publishBundledPluginProjectionWithFailures({ repoRoot, env, pluginFailures, publicationMode = 'live' }) {
  const { runCanonicalBundledPluginArtifactPublisher } = await import('../../cli/scripts/buildSharedDeps.mjs');
  await runCanonicalBundledPluginArtifactPublisher({
    repoRoot,
    env,
    mode: 'write',
    publicationMode,
    pluginFailures,
    // Failure admission updates the existing scoped inventory; it cannot replace
    // the complete shared Agent projection with an incomplete package set.
    ...(publicationMode === 'live' && pluginFailures.length > 0 ? {
      workspaceNames: pluginFailures.map((failure) => failure.packageName.replace(/^@happier-dev\//, '')),
      targetOwnedOnly: String(env?.HAPPIER_DEV_TARGET_EXECUTION ?? '').trim() === '1',
    } : {}),
  });
}

export function resolveUiWorkspaceStartupOutputs({
  uiPackageDir = uiDir,
  env = process.env,
} = {}) {
  const repoRoot = resolve(uiPackageDir, '../..');
  const inventoryPath = readRequestedPluginUiInventoryPath(uiPackageDir, env) || resolveBundledPluginUiArtifactsOutputPath(repoRoot);
  const recordPath = resolveSourceUiAssetsRecordPath(inventoryPath);
  const prepared = readSourceUiAssetsRecord(recordPath);
  return [...(resolveBundledPluginUiArtifactsInputPaths(inventoryPath) ?? []), recordPath,
    ...(prepared?.outputPaths ?? []), ...(prepared?.assetPaths ?? [])];
}

function readRebuiltBundledPluginWorkspaceNames(result) {
  const out = [];
  const seen = new Set();
  for (const rawPackageName of Array.isArray(result?.built) ? result.built : []) {
    if (typeof rawPackageName !== 'string') continue;
    const workspaceName = rawPackageName.trim().replace(/^@happier-dev\//, '');
    if (!workspaceName.startsWith('plugins-') || seen.has(workspaceName)) continue;
    seen.add(workspaceName);
    out.push(workspaceName);
  }
  return out;
}

export async function ensureUiWorkspacePackagesBuilt({
  env = process.env,
  publicationMode = 'live',
  uiPackageDir = uiDir,
  source = false,
  ensureWorkspacePackagesBuiltForComponent,
  syncSharedDepsForSourceDev,
  generateBundledPluginUiArtifacts = generateBundledPluginUiArtifactsDefault,
  publishBundledPluginProjectionWithFailuresImpl = publishBundledPluginProjectionWithFailures,
  verifyPatchedDependencies = verifyUiPatchedDependencies,
} = {}) {
  const repoRoot = resolve(uiPackageDir, '../..');
  if (publicationMode !== 'live' && publicationMode !== 'artifact') {
    throw new Error(`Unknown UI workspace publication mode: ${publicationMode}`);
  }
  env = { ...env, [WORKSPACE_BUILD_MODE_ENV]: resolveWorkspaceBuildMode({
    env,
    buildMode: publicationMode === 'artifact' ? 'strict' : env[WORKSPACE_BUILD_MODE_ENV] ?? 'source-dev',
  }) };
  verifyPatchedDependencies({ uiPackageDir });
  await prepareUiBrowserBundles({ uiPackageDir, env });
  if (source) {
    if (publicationMode !== 'live') throw new Error('Source Expo preparation cannot publish package artifacts');
    // Source worker bundles and the atmosphere worklet are prepared with the
    // locale/Shiki assets (prepareSourceUiAssets), keyed by their source inputs.
    const { resolveUiPostinstallTasks } = await import('../tools/resolveUiPostinstallTasks.mjs');
    const tasks = resolveUiPostinstallTasks({ env });
    const retainLastGreen = env[WORKSPACE_BUILD_MODE_ENV] !== 'strict';
    const { buildUiSourceAsset } = await import('../tools/sourceAsset.mjs');
    if (tasks.includes('vendor-tiptap-webview-bundle')) {
      const { buildTiptapWebViewBundle } = await import('../tools/tiptap/buildTiptapWebViewBundle.mjs');
      await buildUiSourceAsset({ retainLastGreen,
        outputs: [resolve(uiPackageDir, 'sources/components/ui/markdown/editor/bridge/tiptapWebViewBundle.generated.ts')],
        build: () => buildTiptapWebViewBundle({ expoAppDir: uiPackageDir, repoRootDir: repoRoot }) });
    }
    if (tasks.includes('vendor-mermaid-webview-bundle')) {
      const { buildMermaidWebViewBundle, MERMAID_WEBVIEW_BUNDLE_OUTPUT_RELATIVE_PATHS } = await import('../tools/mermaid/buildMermaidWebViewBundle.mjs');
      await buildUiSourceAsset({ retainLastGreen,
        outputs: MERMAID_WEBVIEW_BUNDLE_OUTPUT_RELATIVE_PATHS.map(output => resolve(uiPackageDir, output)),
        build: () => buildMermaidWebViewBundle({ expoAppDir: uiPackageDir }) });
    }
    if (tasks.includes('vendor-pdfjs-webview-bundle')) {
      const { buildPdfjsWebViewBundle } = await import('../tools/pdfjs/buildPdfjsWebViewBundle.mjs');
      await buildUiSourceAsset({ retainLastGreen,
        outputs: [resolve(uiPackageDir, 'sources/components/ui/media/pdf/pdfjsWebViewBundle.generated.ts')],
        build: () => buildPdfjsWebViewBundle({ expoAppDir: uiPackageDir }) });
    }
    return await prepareUiSourcePluginInventory({ uiPackageDir, env });
  }
  const buildWorkspacePackages = ensureWorkspacePackagesBuiltForComponent
    ?? (await import('../../stack/scripts/utils/proc/pm.mjs')).ensureWorkspacePackagesBuiltForComponent;
  const result = await buildWorkspacePackages(uiPackageDir, {
    quiet: false,
    env,
    publicationMode,
    isolatePluginFailures: publicationMode === 'live',
  });
  const skipped = Array.isArray(result?.skipped) ? result.skipped : [];
  if (skipped.includes('not-monorepo')) {
    throw new Error('[ui] ensure:workspace:built failed (not-monorepo): apps/ui must be run from inside the Happier monorepo checkout.');
  }
  const rebuiltPluginWorkspaceNames = readRebuiltBundledPluginWorkspaceNames(result);
  if (publicationMode === 'artifact' && result.pluginFailures?.length > 0) {
    throw new Error(`UI artifact publication failed for ${result.pluginFailures.map((failure) => failure.packageName).join(', ')}`);
  }
  if (rebuiltPluginWorkspaceNames.length > 0 || result.pluginFailures?.length > 0) {
    // Expo adoption happens after this preflight returns. Feed the canonical
    // publisher only E2's actual rebuilt plugin set so it validates and
    // publishes one matching registry/artifact pair before Expo can resolve
    // those new package bytes.
    if (publicationMode === 'artifact') {
      await publishBundledPluginProjectionWithFailuresImpl({ repoRoot, env, pluginFailures: [], publicationMode });
    } else {
      const syncSharedDeps = syncSharedDepsForSourceDev
        ?? (await import('../../stack/scripts/utils/proc/pm.mjs')).syncSharedDepsForSourceDev;
      await syncSharedDeps(repoRoot, {
        env,
        includeRuntimeDependencies: true,
        quiet: false,
        workspaceNames: rebuiltPluginWorkspaceNames,
        ...(result.pluginFailures?.length ? { pluginFailures: result.pluginFailures } : {}),
      });
    }
  }
  const uiArtifacts = await generateBundledPluginUiArtifacts({
    repoRoot,
    mode: 'write',
    publicationMode,
    ...(result.pluginFailures?.length ? { pluginFailures: result.pluginFailures } : {}),
  });
  const inheritedFailures = result.pluginFailures ?? [];
  if (publicationMode === 'artifact' && (uiArtifacts?.pluginFailures?.length ?? 0) > 0) {
    throw new Error(`UI artifact publication failed for ${uiArtifacts.pluginFailures.map((failure) => failure.packageName).join(', ')}`);
  }
  const newlyFailedUiPlugins = (uiArtifacts?.pluginFailures ?? []).filter((failure) => (
    !inheritedFailures.some((inherited) => inherited.packageName === failure.packageName)
  ));
  if (newlyFailedUiPlugins.length > 0) {
    // The artifact reader runs after installed package publication. Reproject
    // every generated consumer, not only the manifest-only aggregate, before
    // the UI bundle can load static plugin imports.
    await publishBundledPluginProjectionWithFailuresImpl({
      repoRoot,
      env,
      pluginFailures: [...inheritedFailures, ...newlyFailedUiPlugins],
    });
  }
  const inventoryPath = readRequestedPluginUiInventoryPath(uiPackageDir, env) || resolveBundledPluginUiArtifactsOutputPath(repoRoot);
  await prepareSourceUiAssets({ uiPackageDir, outputDir: resolve(uiPackageDir, '.expo/hstack/source-assets'),
    recordPath: resolveSourceUiAssetsRecordPath(inventoryPath) });
  return result;
}

async function run() {
  const expoIndex = process.argv.indexOf('--expo');
  if (expoIndex !== -1) {
    const { expoExec } = await import('../../stack/scripts/utils/expo/command.mjs');
    await expoExec({ dir: uiDir, args: process.argv.slice(expoIndex + 1), env: process.env });
    return;
  }
  await ensureUiWorkspacePackagesBuilt({
    publicationMode: process.argv.includes('--artifact') ? 'artifact' : 'live',
    source: !process.argv.includes('--artifact'),
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  run().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
