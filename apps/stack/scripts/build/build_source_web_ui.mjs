import { readGreenSourceRuntimeCandidateGroups, sourceRuntimeCaptureUnavailable } from './source_runtime_last_green.mjs';
import { existsSync } from 'node:fs';
import { reapHistoricalTempRoots } from '../utils/dev_targets/historical_temp_roots.mjs';
import { allocateRegisteredScratch, reclaimScratchBeforeAllocation, removeRegisteredScratch } from '../utils/dev_targets/registered_scratch.mjs';
import { removeOwnedDirectorySync, setBundleReadOnly } from '../utils/fs/fs.mjs';
import { cp, lstat, mkdir, mkdtemp, readFile, readdir, realpath, statfs, symlink, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { readWorkspacePackages } from '../../../../packages/cli-common/sourceRuntimeEntries.mjs';
import { applyExpoNodeHeapEnv } from '../utils/expo/expoNodeHeapEnv.mjs';
import { run } from '../utils/proc/proc.mjs';
import { runSourceBuildCommand } from '../utils/proc/runSourceBuildCommand.mjs';
import { buildStackWebExportEnv } from '../utils/ui/ui_export_env.mjs';
import { SOURCE_RUNNER_PUBLIC_KEY_EXPO_ENV, readSourceRunnerPublicKey } from '../../../../scripts/pipeline/release/lib/source-runner-trust-root.mjs';
import { assertWebArtifactPayload } from '../runtime/shared/web_payload.mjs';
import { precompressUiWebAssets } from './precompress_ui_web_assets.mjs';
import { listBundledPluginUiArtifactExports } from '../../../ui/scripts/generateBundledPluginUiArtifacts.mjs';
import { buildIntoTempThenReplace } from '../utils/fs/atomic_dir_swap.mjs';
import { readSourceComponentBuildInputs } from '../utils/fs/workspaceBuildInputs.mjs';
import { assertBuildInputDependencies, buildInputDependencyIdentityMatches, readBuildInputDependencies, readBuildInputIdentity, readTerminalBuildFailure, serializeTerminalBuildFailure, withBuildInputDependencies, withSingleTrailingBuildPass } from '../../../../scripts/workspaces/buildInputConvergence.mjs';
import { runWorkspaceBuildAdmission } from '../utils/proc/workspace_build_admission.mjs';
import { retainPendingSourcePreparation, updatePendingSourcePreparationPhase } from '../runtime/shared/pending_source_start.mjs';
import { readCachedFileDigest } from '../utils/fs/cached_file_digest.mjs';
import { sourceWebExportArgs } from './sourceWebExportArgs.mjs';
import { withJsonOwnerFileLock } from '../utils/proc/jsonOwnerFileLock.mjs';
import { withWorkspaceBundleLock } from '../../../../packages/cli-common/workspaceBundleLock.mjs';
import { readSourceRevisionDescriptor, resolveSourceRevisionIdentity, sourceRevisionKey, writeSourceRevisionDescriptor } from './source_revision.mjs';
import { resolveRevisionDependencyRoot, sourceRevisionTreesRoot, releaseRevisionInstallPins, withSourcePluginUiInputCache } from './source_revision_install.mjs';
import { readJsonIfExists } from '../utils/fs/json.mjs';

const SOURCE_WEB_EXPO_STATE_KIND = 'source-web-export';
const sourceWebCaptureLockPath = baseDir => resolve(baseDir, 'source-web.lock');

/** The operator names obsolete, reproducible Expo cache keys. Prove custody
 * with the same lock as the exporter, then run the worker's reference census. */
export async function retireSourceWebExpoCacheKeys({ baseDir, keys, dryRun = true, signal }) {
  if (typeof baseDir !== 'string' || !baseDir || !Array.isArray(keys) || !keys.length
    || keys.some(key => typeof key !== 'string' || !/^[a-f0-9]{12}$/u.test(key))) {
    throw new Error('Expo cache retirement requires its source-runtime directory and exact cache keys');
  }
  if (process.platform !== 'linux') {
    throw new Error('Source-web Expo cache retirement requires Linux process reference observation');
  }
  const { getExpoStateRoot } = await import('../utils/expo/expo.mjs');
  const cacheRoot = getExpoStateRoot({ baseDir: resolve(baseDir), kind: SOURCE_WEB_EXPO_STATE_KIND });
  return await withJsonOwnerFileLock(async () => {
    const info = await lstat(cacheRoot).catch(error => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (!info) return { reclaimableRoots: 0, reclaimedRoots: 0, reclaimedNames: [] };
    if (!info.isDirectory()) throw new Error('Source-web Expo cache root must be a directory');
    return await reapHistoricalTempRoots(cacheRoot, '/proc', {
      candidateNames: [...new Set(keys)], minimumAgeMs: null, singleDevice: true, dryRun,
    });
  }, { lockPath: sourceWebCaptureLockPath(baseDir), wait: false, staleAfterMs: Infinity,
    signal, errorLabel: 'source-web capture lock' });
}

/** Default QA adopts a matching publication; only explicit export requests
 * admit producer work. Consumers keep the selected result through publication. */
export async function prepareSourceQaWebUi({ mode, retainsSelection = false, ...options }) {
  if (mode === 'disabled' || mode === 'borrowed') return { mode, built: null };
  const built = await exportSourceWebUi({ ...options, reuseOnly: mode === 'auto' });
  if (built) return { mode: 'export', built };
  const unmatched = `no completed shared export matches ${options.revision ? `revision ${sourceRevisionKey(options.revision)} and these options` : 'the source inputs, options and capture boundary'}`;
  // A reload that requested an export keeps the Stack's selected export (its
  // selection is not replaced); every other caller serves live Expo. Say which.
  const retained = retainsSelection && mode === 'export' ? await readJsonIfExists(join(options.baseDir, 'selected-ui.json')) : null;
  if (retained?.uiDir) {
    console.error(`[source-ui] ${unmatched}; keeping the selected export rev=${retained.sourceCapture?.revision ?? 'checkout'} capturedAt=${retained.sourceCapture?.capturedAt ?? 'unknown'} (${retained.uiDir})`);
    return { mode: 'export', built: null };
  }
  const reason = 'source_web_publication_missing';
  console.error(`[source-ui] ${unmatched}; serving live (borrowed) Expo reason=${reason}`);
  return { mode: 'borrowed', built: null, reason };
}

/** Stack starts reuse completed account-free exports through source publication.
 * Explicit outputDir callers keep their private finite producer boundary. */
export async function exportSourceWebUi({ repoDir, baseDir, outputDir, stackBaseDir, pending,
  replaceUiDir = null, env = process.env, signal = pending?.signal, runImpl, sourceCapturedAfter, requireLastGreen = false, reuseOnly = false,
  sourceRevision, revision, functionalQa = false }) {
  if (stackBaseDir && !pending?.requestId) throw new Error('[source-ui] shared export requires its pending Stack start');
  if (stackBaseDir) {
    let built = await exportSharedSourceWebUi({ repoDir, stackBaseDir, requestId: pending.requestId,
      env, signal, sourceCapturedAfter, requireLastGreen, reuseOnly, sourceRevision, revision, functionalQa });
    if (!built) return null;
    if (replaceUiDir) built = await pending.publishPreparation(() =>
      replaceSourceWebUi({ built, replaceUiDir, repoDir, env, signal }));
    await pending.setPhase({ phase: 'prepared', component: 'ui' });
    return built;
  }
  let createdOutput = false;
  // This caller asked for one build. It gets the build's error; only inputs that moved meanwhile start it once more.
  const built = await withSingleTrailingBuildPass({ run: async () => {
    // This call's private partial export is never selected or served. A retry
    // must rerun preparation in an empty directory, preserving EEXIST for a
    // directory that predated this call.
    if (createdOutput) removeOwnedDirectorySync(outputDir);
    await mkdir(dirname(outputDir), { recursive: true });
    await mkdir(outputDir);
    createdOutput = true;
    await pending?.setPhase({ phase: 'queued', component: 'ui' });
    const built = await exportSourceWebUiOnce({ repoDir, baseDir, outputDir, env, signal, runImpl }).catch(async error => {
      if (error.code === 'BUILD_INPUTS_CHANGED') removeOwnedDirectorySync(outputDir);
      throw error;
    });
    if (!replaceUiDir) return built;
    return await replaceSourceWebUi({ built, replaceUiDir, repoDir, env, signal });
  } });
  await pending?.setPhase({ phase: 'prepared', component: 'ui' });
  return built;
}

async function replaceSourceWebUi({ built, replaceUiDir, repoDir, env, signal }) {
  signal?.throwIfAborted();
  // Older loaded servers retain a private directory. Copy the completed
  // producer output through the existing atomic directory publication owner.
  await buildIntoTempThenReplace(replaceUiDir, async stagedDir => {
    await cp(built.uiDir, stagedDir, { recursive: true });
    // A revision-tree export consumed a pinned installation, not the checkout's.
    if (built.dependencyPublication) await assertBuildInputDependencies({ sourceDir: built.dependencyRootDir ?? repoDir, env, state: built.dependencyPublication });
  });
  return { ...built, uiDir: replaceUiDir };
}

/** A running server retains one Stack-owned path. Change its link, never the
 * immutable shared export (which another Stack may still serve). */
export async function publishSourceWebUi({ built, uiDir, pending }) {
  const exportDir = await realpath(built.exportDir ?? built.uiDir);
  await assertWebArtifactPayload({ payloadDir: exportDir, entrypoint: built.entrypoint ?? 'index.html' });
  await pending.retainPreparation(exportDir);
  return await pending.publishPreparation(async () => {
    await mkdir(dirname(uiDir), { recursive: true });
    await buildIntoTempThenReplace(uiDir, async stagedDir => {
      removeOwnedDirectorySync(stagedDir, { force: false });
      await symlink(exportDir, stagedDir, process.platform === 'win32' ? 'junction' : 'dir');
    });
    return { ...built, uiDir, exportDir };
  });
}

async function sourceWebExportEnv(env) {
  // The one UI builder that may compile in a source Runner key: only from the
  // public-key file its explicit option names, never inherited from `env`.
  const sourceRunnerPublicKey = await readSourceRunnerPublicKey(env);
  return { ...buildStackWebExportEnv({ baseEnv: env,
    enableDebugRoutes: env.EXPO_PUBLIC_DEBUG === undefined || env.EXPO_PUBLIC_DEBUG === '1' }), CI: '1',
    ...(sourceRunnerPublicKey ? { [SOURCE_RUNNER_PUBLIC_KEY_EXPO_ENV]: sourceRunnerPublicKey } : {}) };
}

async function sourceWebBuildOptions({ repoDir, env }) {
  const effective = await sourceWebExportEnv(env);
  const options = Object.entries(effective).filter(([key]) =>
    /^(?:EXPO_|HAPPIER_UI_|HAPPIER_APP_|HAPPIER_EXPO_|HAPPIER_TERMINAL_NATIVE_|HAPPIER_ANDROID_|HAPPY_STACKS_|EAS_)/.test(key)
    || ['APP_ENV', 'NODE_ENV', 'BABEL_ENV', 'CI', 'EX_UPDATES_NATIVE_DEBUG', 'HAPPIER_ENABLE_TERMINAL_NATIVE', 'HAPPIER_SYNC_TUNING_JSON'].includes(key))
    // Source-map content is represented by sourceWebExportArgs below.
    .filter(([key]) => key !== 'HAPPIER_UI_PLUGIN_ARTIFACT_INVENTORY' && key !== 'HAPPIER_UI_EXPORT_SOURCE_MAPS')
    .sort(([left], [right]) => left.localeCompare(right));
  return createHash('sha256').update(JSON.stringify([process.version, process.platform, process.arch, options,
    // Worker fanout is execution policy, not bundle content. Lookup happens
    // before admission and must not need or hash a job's transient CPU budget.
    sourceWebExportArgs({ ...effective, HAPPIER_STACK_EXPO_EXPORT_MAX_WORKERS: '0' })]))
    .digest('hex');
}

async function sourceWebInputIdentity({ repoDir }) {
  const { files } = await readSourceComponentBuildInputs({ repoDir, component: 'expo' });
  return await readBuildInputIdentity({ sourceDir: repoDir, files });
}

function sourceWebBuildFingerprint({ inputIdentity, buildOptions }) {
  return createHash('sha256').update(inputIdentity).update(buildOptions).digest('hex');
}

function sourceWebRevisionBuildFingerprint({ revision, buildOptions }) {
  return createHash('sha256').update(sourceRevisionKey(revision)).update(buildOptions).digest('hex');
}

function sourceWebCandidateKey({ repoDir, buildOptions }) {
  return `web-${createHash('sha256').update(JSON.stringify([repoDir, buildOptions])).digest('hex')}`;
}

/** The export of one revision (+overlay) is independent of each Stack's UI options.
 * Only functional QA readers can select the publication without sidecars. */
export function sourceWebRevisionCandidateKey({ repoDir, revisionKey, functionalQa = false }) {
  const prefix = functionalQa ? 'web-rev-functional' : 'web-rev';
  return `${prefix}-${createHash('sha256').update(JSON.stringify([repoDir, revisionKey])).digest('hex')}`;
}

/** The export of one UI-input digest: later revisions with identical UI inputs reuse it. */
function sourceWebUiInputCandidateKey({ repoDir, uiInputDigest }) {
  return `web-ui-${createHash('sha256').update(JSON.stringify([repoDir, uiInputDigest])).digest('hex')}`;
}

async function webOutputDigests(directory, prefix = '') {
  const digests = {};
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    const key = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) Object.assign(digests, await webOutputDigests(path, key));
    else if (entry.isFile()) {
      const digest = await readCachedFileDigest(path, await lstat(path, { bigint: true }));
      if (!/^[a-f0-9]{64}$/.test(digest)) throw new Error(`[source-ui] exported asset is unreadable: ${key}`);
      digests[key] = digest;
    }
    else throw new Error('[source-ui] web output must contain only exported files and directories');
  }
  return Object.fromEntries(Object.entries(digests).sort(([left], [right]) => left.localeCompare(right)));
}

export async function readReusableSourceWebUi({ repoDir, outputDir, record, buildOptions, env, inputIdentity, requireCurrentSource, sourceCapturedAfter, revision,
  candidate, uiInputDigest, functionalQa = false }) {
  if (record.functionalQa === true && !functionalQa) return null;
  // The producer's revision export serves every Stack on that revision with the
  // producer's options; checkout-keyed exports still match the caller's options.
  if (record.component !== 'web' || (!revision && !uiInputDigest && record.buildOptions !== buildOptions)
    || (inputIdentity && record.inputIdentity !== inputIdentity)
    || !record.outputDigests) return null;
  if (sourceCapturedAfter !== undefined && !(Date.parse(record.sourceCapture?.capturedAt) >= sourceCapturedAfter)) return null;
  // A revision export matches by revision, never by the moving checkout, or by
  // the producer's alias for a later revision whose UI inputs are identical.
  const aliased = revision && !revision.overlayDigest && !record.sourceCapture?.overlayDigest && record.uiInputDigest
    && candidate?.alias?.revision === revision.revision && candidate.alias.uiInputDigest === record.uiInputDigest;
  if (revision && !aliased && (record.sourceCapture?.revision !== revision.revision
    || (record.sourceCapture.overlayDigest ?? null) !== (revision.overlayDigest ?? null))) return null;
  if (uiInputDigest && (record.uiInputDigest !== uiInputDigest || record.sourceCapture?.overlayDigest)) return null;
  // Only the repository producer's refresh compares authored inputs. QA
  // consumers adopt completed captures while the shared checkout keeps moving.
  if (!revision && requireCurrentSource && !inputIdentity && record.inputIdentity !== await sourceWebInputIdentity({ repoDir })) return null;
  // A completed revision export carries its installation inputs with its revision.
  const capture = record.sourceCapture;
  let dependencyPublication;
  if (capture?.revision) {
    if (capture.inputIdentity !== record.inputIdentity || typeof record.buildOptions !== 'string'
      || record.reuseFingerprint !== sourceWebRevisionBuildFingerprint({ revision: capture, buildOptions: record.buildOptions })) return null;
  } else {
    dependencyPublication = await readBuildInputDependencies({ sourceDir: repoDir, env });
    if (!buildInputDependencyIdentityMatches(record.dependencyPublication, dependencyPublication)) return null;
  }
  const uiDir = join(outputDir, 'web');
  try {
    if (!(await lstat(uiDir)).isDirectory()) return null;
    await assertWebArtifactPayload({ payloadDir: uiDir, entrypoint: 'index.html' });
    if (JSON.stringify(await webOutputDigests(uiDir)) !== JSON.stringify(record.outputDigests)) return null;
  } catch (error) {
    if (error.code && !['ENOENT', 'ENOTDIR'].includes(error.code)) throw error;
    return null;
  }
  return { outputDir, built: { uiDir, entrypoint: 'index.html', runtimeMode: 'source',
    ...(dependencyPublication ? { dependencyPublication } : {}),
    ...(record.sourceCapture ? { sourceCapture: record.sourceCapture } : {}),
    ...(record.uiInputDigest ? { uiInputDigest: record.uiInputDigest } : {}), buildOptions: record.buildOptions } };
}

async function pinSourceWebUi({ stackBaseDir, requestId, outputDir, signal }) {
  await retainPendingSourcePreparation({ stackBaseDir, requestId, preparationDir: outputDir, signal });
}

async function adoptReusableSourceWebUi({ repoDir, bundleRoot, stackBaseDir, requestId, inputIdentity, buildOptions, env, signal,
  sourceCapturedAfter, requireCurrentSource = false, requireLastGreen = false, revision, uiInputDigest, aliasRevision,
  functionalQa = false, select }) {
  const { adoptReusableSourceBundle, publishSourceBundleCandidate } = await import('./build_source_runtime.mjs');
  const key = uiInputDigest ? sourceWebUiInputCandidateKey({ repoDir, uiInputDigest })
    : revision ? sourceWebRevisionCandidateKey({ repoDir, revisionKey: sourceRevisionKey(revision) })
    : inputIdentity ? sourceWebBuildFingerprint({ inputIdentity, buildOptions }) : sourceWebCandidateKey({ repoDir, buildOptions });
  const adopt = (candidateKey, publishedCandidate, functional = false) => adoptReusableSourceBundle({ bundleRoot, component: 'web', env, signal, publishedCandidate,
    candidateKey,
    verify: async ({ record, outputDir, candidate }) => {
      const reusable = await readReusableSourceWebUi({ repoDir, record, outputDir, buildOptions, env,
        inputIdentity, requireCurrentSource, sourceCapturedAfter, revision, candidate, uiInputDigest, functionalQa: functional });
      if (!reusable) return null;
      if (reusable.built.dependencyPublication) {
        await assertBuildInputDependencies({ sourceDir: repoDir, env, state: reusable.built.dependencyPublication });
      }
      return { ...reusable, candidate };
    },
    publish: async ({ built, outputDir, record, candidate }) => {
      if (select) return await select({ built, outputDir, record, candidate });
      if (inputIdentity && !revision) await publishSourceBundleCandidate({ bundleRoot, outputDir, record,
        candidateKey: sourceWebCandidateKey({ repoDir, buildOptions }) });
      if (aliasRevision) await publishSourceBundleCandidate({ bundleRoot, outputDir, record,
        candidateKey: sourceWebRevisionCandidateKey({ repoDir, revisionKey: sourceRevisionKey(aliasRevision) }),
        alias: { revision: aliasRevision.revision, uiInputDigest: record.uiInputDigest } });
      if (requestId) await pinSourceWebUi({ stackBaseDir, requestId, outputDir, signal });
      return built;
    },
  });
  if (revision && functionalQa) return await adopt(key) ?? await adopt(
    sourceWebRevisionCandidateKey({ repoDir, revisionKey: sourceRevisionKey(revision), functionalQa: true }), undefined, true);
  if (!requireLastGreen || revision || uiInputDigest) return await adopt(key);
  const greenKey = sourceWebCandidateKey({ repoDir, buildOptions });
  const groups = await readGreenSourceRuntimeCandidateGroups({ bundleRoot });
  for (const group of groups) {
    const candidate = group.candidates.get(greenKey);
    if (!candidate) continue;
    const reusable = await adopt(greenKey, candidate);
    if (reusable) return reusable;
  }
  return null;
}

/** Relay and serving use the same validated revision lookup. */
export async function selectSourceWebRevisionPublication({ repoDir, stackBaseDir, revision, functionalQa, env = process.env, signal }, select) {
  return await adoptReusableSourceWebUi({ repoDir, bundleRoot: join(dirname(stackBaseDir), 'source-bundles'),
    revision, functionalQa, env, signal, select });
}

async function exportSharedSourceWebUi({ repoDir, stackBaseDir, requestId, env, signal, sourceCapturedAfter, requireLastGreen, reuseOnly,
  sourceRevision, revision, functionalQa }) {
  repoDir = resolve(repoDir);
  stackBaseDir = resolve(stackBaseDir);
  const bundleRoot = join(dirname(stackBaseDir), 'source-bundles');
  const { normalizeSourceCapturedAfter, resolveSourceRuntimeProducerContext, sourceRuntimeProducerUnavailable } = await import('./build_source_runtime.mjs');
  sourceCapturedAfter = normalizeSourceCapturedAfter(sourceCapturedAfter);
  const context = resolveSourceRuntimeProducerContext({ repoDir, stackBaseDir, env });
  const buildOptions = await sourceWebBuildOptions({ repoDir, env: context.env });
  const requireCurrentSource = reuseOnly || context.consumerStackName === context.producerStackName;
  const adopt = async () => {
    const built = await adoptReusableSourceWebUi({ repoDir, bundleRoot, stackBaseDir, requestId, buildOptions,
      env: context.env, signal, sourceCapturedAfter, requireCurrentSource, requireLastGreen, revision, functionalQa });
    if (built) console.error(`[source-ui] adopted producer=${context.producerStackName} rev=${built.sourceCapture?.revision ?? 'checkout'}${revision && built.sourceCapture?.revision !== revision.revision ? ` for requested rev ${revision.revision} (identical UI inputs)` : ''} capturedAt=${built.sourceCapture?.capturedAt} inputIdentity=${built.sourceCapture?.inputIdentity}${built.buildOptions && built.buildOptions !== buildOptions ? ' (built with the producer\'s UI options; this Stack\'s differ)' : ''}`);
    return built;
  };
  await updatePendingSourcePreparationPhase({ stackBaseDir, requestId, phase: 'queued', component: 'ui', signal });
  const cached = await adopt();
  if (cached) return cached;
  // A default reload ends its export lookup at this host's publication store.
  if (reuseOnly) return null;
  // An explicit revision export may ask the repository producer to build.
  if (context.consumerStackName !== context.producerStackName && !revision) return null;
  if (requireLastGreen && !revision) throw sourceRuntimeProducerUnavailable(sourceRuntimeCaptureUnavailable(), context);
  const built = await runSharedSourceWebExport({ repoDir, context, signal, inputs: { repoDir,
    baseDir: join(context.producerStackBaseDir, 'source-runtime'), stackBaseDir: context.producerStackBaseDir,
    consumerStackBaseDir: stackBaseDir, requestId, buildOptions, sourceCapturedAfter, requireCurrentSource, sourceRevision, revision, functionalQa } });
  // The admitted producer has validated and pinned this result in our
  // pending request before releasing custody. Consume that owner result.
  console.error(`[source-ui] adopted producer=${context.producerStackName} capturedAt=${built.sourceCapture?.capturedAt} inputIdentity=${built.sourceCapture?.inputIdentity}`);
  return built;
}

const execFileAsync = promisify(execFile);

/** Controller side (needs Git): digest of the revision's tracked UI inputs, from
 * the canonical expo input set. Equal digests mean an equal UI export input. */
export async function readSourceWebRevisionInputDigest({ repoDir, revision }) {
  const inputs = new Set((await readSourceComponentBuildInputs({ repoDir, component: 'expo' })).files);
  const { stdout } = await execFileAsync('git', ['-C', repoDir, 'ls-tree', '-r', '-z', '--full-tree', '--end-of-options', revision],
    { encoding: 'buffer', maxBuffer: 256 * 1024 * 1024 });
  const hash = createHash('sha256');
  for (const entry of stdout.toString('utf8').split('\0')) {
    const tab = entry.indexOf('\t');
    if (tab >= 0 && inputs.has(entry.slice(tab + 1))) hash.update(`${entry}\n`);
  }
  return hash.digest('hex');
}

/** The repository producer publishes one shared web export per revision (rolling
 * producer, on HEAD advance). A revision whose UI-input digest equals an earlier
 * export's is an alias of it (no export); otherwise it exports once. */
export async function publishProducerSourceWebUi({ repoDir, stackBaseDir, revision, uiInputDigest, sourceRevision,
  functionalQa = false, env = process.env, signal, logger = console }) {
  const { resolveSourceRuntimeProducerContext } = await import('./build_source_runtime.mjs');
  repoDir = resolve(repoDir);
  stackBaseDir = resolve(stackBaseDir);
  const context = resolveSourceRuntimeProducerContext({ repoDir, stackBaseDir, env });
  if (context.consumerStackName !== context.producerStackName) throw new Error('[source-ui] only the repository producer publishes the shared web export');
  if (!/^[a-f0-9]{64}$/.test(uiInputDigest ?? '')) throw new Error('[source-ui] producer publication requires the revision UI-input digest');
  revision = { revision: revision.revision, overlayDigest: null };
  const lookup = { repoDir, bundleRoot: join(dirname(stackBaseDir), 'source-bundles'), stackBaseDir,
    buildOptions: await sourceWebBuildOptions({ repoDir, env: context.env }), env: context.env, signal };
  const exact = await adoptReusableSourceWebUi({ ...lookup, revision, functionalQa });
  if (exact) {
    logger.error(`[source-ui] producer rev=${revision.revision}: shared export already published (rev=${exact.sourceCapture?.revision})`);
    return { exported: false, built: exact };
  }
  const same = await adoptReusableSourceWebUi({ ...lookup, uiInputDigest, aliasRevision: revision });
  if (same) {
    logger.error(`[source-ui] producer rev=${revision.revision}: UI inputs unchanged; shared export of rev=${same.sourceCapture?.revision} serves it (no export)`);
    return { exported: false, built: same };
  }
  logger.error(`[source-ui] producer rev=${revision.revision}: UI inputs changed; exporting once`);
  const built = await runSharedSourceWebExport({ repoDir, context, signal, inputs: { repoDir,
    baseDir: join(context.producerStackBaseDir, 'source-runtime'), stackBaseDir: context.producerStackBaseDir,
    consumerStackBaseDir: stackBaseDir, buildOptions: lookup.buildOptions, requireCurrentSource: false,
    sourceRevision, revision, uiInputDigest, functionalQa } });
  logger.error(`[source-ui] producer rev=${revision.revision}: published shared export ${built.uiDir}`);
  return { exported: true, built };
}

/** Run the repository producer's one shared web export (about 8 GB), under the producer lock; returns the published product. */
async function runSharedSourceWebExport({ repoDir, context, signal, inputs }) {
  const { sourceRuntimeProducerBuildLockPath, sourceRuntimeProducerUnavailable } = await import('./build_source_runtime.mjs');
  try {
    const result = await runWorkspaceBuildAdmission({ command: process.execPath, args: [fileURLToPath(import.meta.url), JSON.stringify({ ...inputs, shared: true })],
      locks: [{ path: sourceRuntimeProducerBuildLockPath(context.producerStackBaseDir), kind: 'workspace', timeoutMs: null,
        errorLabel: 'source runtime producer lock' }],
      env: context.env, signal, cwd: repoDir, startsAtOnce: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      onStderr: chunk => process.stderr.write(chunk) });
    if (result.error) throw result.error;
    if (result.status !== 0) {
      const { parseSourceReloadRefusalLine } = await import('../runtime/shared/source_reload_refusal.mjs');
      const refusal = String(result.stderr).split('\n').map(line => parseSourceReloadRefusalLine(line, context.env))
        .find(refusal => refusal?.code);
      const error = new Error(`Source web preparation failed (${result.signal ? `signal ${result.signal}` : `exit ${result.status}`})\n${result.stderr}`);
      throw Object.assign(error, { code: 'source_runtime_producer_failed', signal: result.signal, ...refusal, producerFailed: true });
    }
    signal?.throwIfAborted();
    const built = JSON.parse(result.stdout);
    const failure = readTerminalBuildFailure(built);
    if (failure) throw failure;
    return built;
  } catch (cause) {
    if (signal?.aborted) throw cause;
    throw sourceRuntimeProducerUnavailable(cause, context);
  }
}

async function prepareSharedSourceWebUi({ repoDir, baseDir, stackBaseDir, consumerStackBaseDir = stackBaseDir, requestId,
  buildOptions, sourceCapturedAfter, requireCurrentSource, sourceRevision, revision, uiInputDigest, functionalQa = false, env, signal }) {
  // Functional QA is a property of a selected cut. Moving checkout and release
  // exports continue producing both serving encodings.
  functionalQa = Boolean(revision && functionalQa);
  const bundleRoot = join(dirname(stackBaseDir), 'source-bundles');
  const inputs = { repoDir, bundleRoot, stackBaseDir: consumerStackBaseDir, requestId,
    buildOptions, sourceCapturedAfter, requireCurrentSource, revision, env, signal };
  const current = await adoptReusableSourceWebUi({ ...inputs, functionalQa });
  if (current) return current;
  // A revision export is keyed by its revision; a checkout export by its moving inputs.
  const inputIdentity = revision ? null : await sourceWebInputIdentity({ repoDir });
  if (!revision) {
    const cached = await adoptReusableSourceWebUi({ ...inputs, inputIdentity });
    if (cached) return cached;
  }
  const fingerprint = revision
    ? sourceWebRevisionBuildFingerprint({ revision, buildOptions })
    : sourceWebBuildFingerprint({ inputIdentity, buildOptions });
  const { publishSourceBundleCandidate, sourceBundleBuildLockPath, withSourceBundlePublication } = await import('./build_source_runtime.mjs');
  return await withWorkspaceBundleLock(async () => {
    await mkdir(bundleRoot, { recursive: true });
    // Already-loaded runtime retainers enumerate bundle-* without knowing web
    // serving references. Keep web allocations out of that runtime namespace;
    // the shared publication owner still governs both products' custody.
    const outputDir = await mkdtemp(join(bundleRoot, `web-${fingerprint}-`));
    let descriptorDir;
    const installPins = [];
    // A QA Stack's revision tree (the revision's `git archive` plus its commit diff
    // and declared overlay, mounted on a pinned installation) is immutable: an
    // export read from it cannot drift while it waits for admission, unlike a
    // capture that repairs the moving checkout from a revision description.
    const tree = revision && sourceRevision?.treeDir ? { dir: resolve(sourceRevision.treeDir), revision } : null;
    try {
      const promoted = !functionalQa && revision && await promoteFunctionalQaWebUi({ ...inputs, outputDir });
      const { built, captured } = promoted || await (async () => {
        const descriptorPath = !revision || tree ? undefined : sourceRevision?.descriptorPath ?? await writeSourceRevisionDescriptor({ repoDir,
          identity: await resolveSourceRevisionIdentity({ repoDir, rev: sourceRevision?.rev ?? revision.revision, overlay: sourceRevision?.overlay ?? [] }),
          outputDir: descriptorDir = await mkdtemp(join(await mkdir(baseDir, { recursive: true }).then(() => baseDir), 'revision-')), components: ['expo'] });
        return await consumeSourceWebUiInputs({ repoDir, baseDir, outputDir, env, signal,
          revision: descriptorPath && { descriptorPath }, tree, installPins, functionalQa });
      })();
      if (revision && (captured.revision?.revision !== revision.revision
        || (captured.revision.overlayDigest ?? null) !== (revision.overlayDigest ?? null))) {
        throw new Error(`[source-ui] export capture revision ${captured.revision?.key} differs from the Stack's ${sourceRevisionKey(revision)}`);
      }
      if (sourceCapturedAfter !== undefined && !(Date.parse(captured.capturedAt) >= sourceCapturedAfter)) {
        throw sourceRuntimeCaptureUnavailable({
          message: 'producer capture predates the requested sourceCapturedAfter boundary',
          nextAction: 'Request a fresh capture with a valid --source-after=<ISO timestamp> boundary',
        });
      }
      // The shared product contains only its serving closure. Compiler candidates
      // belong to the export context; captured source has already been retired.
      const outputBuildOptions = promoted ? promoted.buildOptions : buildOptions;
      const record = { ...built, component: 'web', inputIdentity: captured.inputIdentity, buildOptions: outputBuildOptions,
        outputDigests: await webOutputDigests(built.uiDir),
        reuseFingerprint: promoted ? sourceWebRevisionBuildFingerprint({ revision, buildOptions: outputBuildOptions }) : fingerprint,
        ...(functionalQa ? { functionalQa: true } : {}),
        ...(uiInputDigest && revision && !revision.overlayDigest ? { uiInputDigest } : {}) };
      return await withSourceBundlePublication({ stackBaseDir, repoDir, outputDir, record, signal, dependencySourceDir: built.dependencyRootDir ?? repoDir, dependencyEnv: env }, async () => {
        signal.throwIfAborted();
        const producerCompletedAt = new Date().toISOString();
        if (revision) await publishSourceBundleCandidate({ bundleRoot, outputDir, record,
          candidateKey: sourceWebRevisionCandidateKey({ repoDir, revisionKey: sourceRevisionKey(revision), functionalQa }) });
        if (!functionalQa) {
          const producerCandidateKey = sourceWebCandidateKey({ repoDir, buildOptions: outputBuildOptions });
          await publishSourceBundleCandidate({ bundleRoot, outputDir, record, producerCompletedAt, producerCandidateKey,
            candidateKey: sourceWebBuildFingerprint({ inputIdentity: captured.inputIdentity, buildOptions: outputBuildOptions }) });
          if (record.uiInputDigest) await publishSourceBundleCandidate({ bundleRoot, outputDir, record,
            candidateKey: sourceWebUiInputCandidateKey({ repoDir, uiInputDigest }) });
          if (!revision?.overlayDigest) await publishSourceBundleCandidate({ bundleRoot, outputDir, record, producerCompletedAt, producerCandidateKey,
            candidateKey: producerCandidateKey });
        }
        if (requestId) await pinSourceWebUi({ stackBaseDir: consumerStackBaseDir, requestId, outputDir, signal });
        return built;
      });
    } catch (error) {
      const remaining = await lstat(outputDir).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
      if (remaining) {
        removeOwnedDirectorySync(outputDir);
      }
      throw error;
    } finally {
      await releaseRevisionInstallPins(installPins);
      if (descriptorDir) removeOwnedDirectorySync(descriptorDir);
    }
  }, { lockPath: sourceBundleBuildLockPath(bundleRoot, fingerprint), timeoutMs: Infinity,
    staleAfterMs: Infinity, env, signal, errorLabel: 'source-web build lock' });
}

/** A protected cut can add sidecars to the same Metro output. The QA server
 * may still be serving the immutable original, so publish through normal custody. */
async function promoteFunctionalQaWebUi({ outputDir, ...inputs }) {
  const promoted = await adoptReusableSourceWebUi({ ...inputs, functionalQa: true, select: async ({ built, record }) => {
    if (record.functionalQa !== true) return null;
    const uiDir = join(outputDir, 'web');
    await cp(built.uiDir, uiDir, { recursive: true });
    return { built: { uiDir, entrypoint: built.entrypoint, runtimeMode: built.runtimeMode, sourceCapture: built.sourceCapture },
      captured: { ...built.sourceCapture, revision: inputs.revision }, buildOptions: record.buildOptions };
  } });
  if (!promoted) return null;
  await setBundleReadOnly(promoted.built.uiDir, false);
  await finishSourceWebPayload(promoted.built.uiDir, false);
  return promoted;
}

async function exportSourceWebUiOnce({ repoDir, baseDir, outputDir, env, signal, runImpl }) {
  if (!runImpl) {
    const stdout = await runSourceBuildCommand({ repoDir, scriptPath: fileURLToPath(import.meta.url),
      args: [JSON.stringify({ repoDir, baseDir, outputDir, privateExport: true })], env, signal,
      captureStderr: true });
    const built = JSON.parse(stdout);
    const failure = readTerminalBuildFailure(built);
    if (failure) throw failure;
    return built;
  }
  const { built } = await consumeSourceWebUiInputs({ repoDir, baseDir, outputDir, env, signal, runImpl });
  return built;
}

async function consumeSourceWebUiInputs({ repoDir, baseDir, outputDir, env, signal, runImpl, revision, tree, installPins: sharedPins, functionalQa }) {
  const installPins = sharedPins ?? [];
  try {
  const dependencyRootDir = tree?.dir ?? (revision ? await resolveRevisionDependencyRoot({ pins: installPins, repoDir,
    descriptor: await readSourceRevisionDescriptor(revision.descriptorPath),
    treesRoot: sourceRevisionTreesRoot(dirname(baseDir)), env, signal }) : repoDir);
  const consume = (env, publication) => withSourceWebUiInputs({ repoDir, baseDir, env, signal, revision, tree, dependencyRootDir }, async ({ captured, inventoryPath, uiProjectDir }) => {
    const built = await exportCapturedSourceWebUiInputs({ repoDir: captured.dependencyRootDir ?? dependencyRootDir, baseDir, outputDir,
      inventoryPath, uiProjectDir, env, signal, runImpl, functionalQa }).catch(error => {
        removeOwnedDirectorySync(resolve(outputDir, 'web'));
        throw error;
      });
    return { built: { ...built, ...(publication ? { dependencyPublication: publication.state } : {}),
      ...(captured.dependencyRootDir ? { dependencyRootDir: captured.dependencyRootDir } : {}),
      sourceCapture: { inputIdentity: captured.inputIdentity, capturedAt: captured.capturedAt,
        ...(captured.revision ? { revision: captured.revision.revision, overlayDigest: captured.revision.overlayDigest } : {}) } }, captured };
  });
  // A revision tree mounts its pinned installation snapshot, which no refresh of
  // the checkout's installation changes: it needs no dependency custody.
  return tree ? await consume(env, null) : await withBuildInputDependencies({ sourceDir: dependencyRootDir, env, signal }, consume);
  } finally {
    if (!sharedPins) await releaseRevisionInstallPins(installPins);
  }
}

// A worker keeps 8.6 GB free, as hstack-exec does. A first export writes up to 2.8 GB at a time: the copied inputs,
// Metro's temporary files and the result (measured 2026-12; a second one with the same state writes 1.6 GB).
const WORKER_FREE_DISK_BYTES = 8_600_000_000;
const WEB_EXPORT_DISK_BYTES = 3_000_000_000;

async function readFreeDisk(dir) {
  const { bavail, bsize } = await statfs(dir);
  return bavail * bsize;
}

/** On a worker an export starts only when the disk still has its floor free after it. */
async function assertDiskForWebExport({ baseDir, env, readFreeDisk }) {
  if (env.HAPPIER_DEV_TARGET_EXECUTION !== '1' && env.HSTACK_RUNNING !== 'worker') return;
  await mkdir(baseDir, { recursive: true });
  const free = await readFreeDisk(baseDir);
  if (free >= WORKER_FREE_DISK_BYTES + WEB_EXPORT_DISK_BYTES) return;
  const gb = bytes => (bytes / 1e9).toFixed(1);
  throw Object.assign(new Error(`The web export was not started: this worker has ${gb(free)} GB of free disk, `
    + `an export needs ${gb(WORKER_FREE_DISK_BYTES + WEB_EXPORT_DISK_BYTES)} GB (${gb(WEB_EXPORT_DISK_BYTES)} GB it writes, `
    + `${gb(WORKER_FREE_DISK_BYTES)} GB that stay free)`), { code: 'WORKER_DISK_FLOOR_NOT_MET', retryable: true });
}

/** Consume a fresh capture at one context-owned Metro root. Dependency custody
 * belongs to the containing finite producer; capture custody lasts until the
 * consumer has finished reading, while validated compiler candidates remain. */
export async function withSourceWebUiInputs({ repoDir, baseDir, env = process.env, signal, revision, tree, dependencyRootDir,
  readFreeDisk: readDisk = readFreeDisk,
  stdoutStream = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url) ? process.stderr : process.stdout }, consume) {
  await assertDiskForWebExport({ baseDir, env, readFreeDisk: readDisk });
  // Router embeds the captured project root in transforms. Keep that root and
  // the existing compiler's retained inventory stable for this export context,
  // while serving products remain private immutable outputs. Only one export
  // may replace this context's captured inputs until Metro has finished reading.
  const { captureSourceWebBuildInputs, setBundleReadOnly } = await import('./build_source_runtime.mjs');
  const { rememberSourceCaptureFailure, withSourceCaptureRetry } = await import('./source_capture_retry.mjs');
  const contextDir = resolve(baseDir, 'source-web');
  const treesRoot = sourceRevisionTreesRoot(dirname(baseDir));
  // A revision tree is the capture's source (bytes and installation); the
  // checkout stays the tooling root only.
  const sourceDir = tree?.dir ?? repoDir;
  return await withJsonOwnerFileLock(() => withSourceCaptureRetry({ repoDir: sourceDir, env, signal }, async () => {
    const workspace = join(contextDir, 'workspace');
    removeOwnedDirectorySync(workspace);
    let captured;
    try {
      captured = await captureSourceWebBuildInputs({ repoDir: sourceDir, outputDir: workspace, signal, revision, env, dependencyRootDir, treesRoot });
      if (tree) {
        // The copies keep the base's read-only modes; Expo rewrites copied public files.
        await setBundleReadOnly(workspace, false);
        captured.revision = { revision: tree.revision.revision, overlayDigest: tree.revision.overlayDigest ?? null,
          key: sourceRevisionKey(tree.revision) };
      }
      const uiPackage = JSON.parse(await readFile(join(captured.uiProjectDir, 'package.json'), 'utf8'));
      if (Object.hasOwn(uiPackage.dependencies ?? {}, '@pierre/diffs')) {
        // Revision captures can reuse the installation without running UI postinstall.
        const { buildPierreWorkerAssets } = await import('../../../ui/tools/diffs/buildPierreWorker.mjs');
        buildPierreWorkerAssets({ repoRootDir: captured.repoDir, expoAppDir: captured.uiProjectDir });
      }
      await prepareSourcePluginUiInventory({ repoDir, inputRepoDir: captured.repoDir,
        prepareBrowserBundles: true,
        outputDir: contextDir, artifactStoreDir: join(contextDir, 'inputs/artifacts'), treesRoot, env, signal, stdoutStream });
      return await consume({ captured, inventoryPath: join(contextDir, 'inputs/inventory.js'), uiProjectDir: captured.uiProjectDir });
    } catch (error) {
      throw rememberSourceCaptureFailure(error, captured);
    } finally {
      removeOwnedDirectorySync(workspace);
    }
  }), { lockPath: sourceWebCaptureLockPath(baseDir), timeoutMs: Infinity, staleAfterMs: Infinity,
    signal, errorLabel: 'source-web capture lock' });
}

async function finishSourceWebPayload(uiDir, functionalQa) {
  await assertWebArtifactPayload({ payloadDir: uiDir, entrypoint: 'index.html' });
  const started = performance.now();
  if (!functionalQa) await precompressUiWebAssets({ dir: uiDir, sourceBuild: true });
  console.log(`[source-ui] phase=web-precompression status=${functionalQa ? 'skipped' : 'completed'} elapsedMs=${Math.round(performance.now() - started)}`);
}

async function exportCapturedSourceWebUiInputs({ repoDir, baseDir, outputDir, inventoryPath, uiProjectDir, env, signal, runImpl, functionalQa }) {
  const { resolveExpoBin, prepareExpoCommandEnv } = await import('../utils/expo/command.mjs');
  const { env: isolatedEnv } = await prepareExpoCommandEnv({
    baseDir, kind: SOURCE_WEB_EXPO_STATE_KIND, projectDir: join(repoDir, 'apps/ui'),
    baseEnv: await sourceWebExportEnv(env),
  });
  // Keep the transform store for the captured project while retiring each
  // attempt's temporary files. Metro keys individual source edits itself.
  const { resolveMetroConfigFingerprint, resolveExpoMetroCacheRoot, reapExpoMetroCacheGenerations } =
    await import('../utils/dev/expo_dev.mjs');
  const currentFingerprint = await resolveMetroConfigFingerprint({ projectDir: uiProjectDir, env: isolatedEnv });
  const cache = { tmpDir: isolatedEnv.TMPDIR, currentFingerprint };
  const cacheRoot = resolveExpoMetroCacheRoot(cache);
  if (cacheRoot) {
    await mkdir(cacheRoot, { recursive: true });
    await reapExpoMetroCacheGenerations(cache);
    isolatedEnv.HAPPIER_UI_METRO_CACHE_ROOT = cacheRoot;
    isolatedEnv.HAPPIER_UI_METRO_CACHE_IDENTITY = JSON.stringify([currentFingerprint, await sourceWebBuildOptions({ repoDir, env })]);
  }
  await reclaimScratchBeforeAllocation(isolatedEnv.TMPDIR);
  const scratch = allocateRegisteredScratch('export-scratch', isolatedEnv.TMPDIR, 'export-');
  try {
    const exportEnv = applyExpoNodeHeapEnv({
      ...isolatedEnv, TMPDIR: scratch, TMP: scratch, TEMP: scratch, CI: '1', HAPPIER_UI_PLUGIN_ARTIFACT_INVENTORY: inventoryPath,
      // The containing producer holds dependency custody of the real installation
      // (withBuildInputDependencies). Metro's entry check must never install into
      // the capture: its node_modules are the host's, and a revision capture lacks
      // the checkout's untracked workspaces, so pnpm refuses its frozen lockfile.
      HAPPIER_STACK_SKIP_REFRESH_DEPS: '1',
    });
    const uiDir = resolve(outputDir, 'web');
    const exportStartedAt = performance.now();
    const expoCommand = await resolveExpoBin(join(repoDir, 'apps/ui'), { dependencyRootDir: repoDir });
    const expoArgs = sourceWebExportArgs(exportEnv, uiDir);
    // The optional runner substitutes only the external Expo boundary in tests.
    // Real finite exports reuse their containing native envelope and dependency
    // custody; injected runners replace only the external Expo boundary.
    if (runImpl) await runImpl(expoCommand, expoArgs, { cwd: uiProjectDir, env: exportEnv, signal });
    else {
      await runSourceBuildCommand({ repoDir, command: expoCommand, args: expoArgs,
        cwd: uiProjectDir, env: exportEnv, signal, captureStdout: false, captureStderr: true,
        stdoutStream: process.stderr });
      const { default: { stageWebVadAssets } } = await import(pathToFileURL(join(uiProjectDir, 'tools/voice/webVadAssets.cjs')).href);
      await stageWebVadAssets({ outputRoot: uiDir });
    }
    await finishSourceWebPayload(uiDir, functionalQa);
    console.log(`[source-ui] phase=web-export elapsedMs=${Math.round(performance.now() - exportStartedAt)}`);
    return { uiDir, entrypoint: 'index.html', runtimeMode: 'source' };
  } finally {
    removeRegisteredScratch(scratch);
  }
}

/** Live Metro and finite exports share source artifact construction. Only a
 * finite export captures inputs; interactive Expo intentionally reads live source.
 * Metro imports this launcher in plain Node. Load finite export and reload
 * tooling only from their entry points, and let the existing child load source. */
export async function prepareSourcePluginUiInventory({ repoDir, inputRepoDir = repoDir, outputDir, inventoryPath, retainedInventoryPath, artifactStoreDir, deferSourceAssetsPublication = false, preparePlugins = true, env = process.env, signal,
  stdoutStream = process.stdout, devStartup = false, treesRoot, prepareBrowserBundles = false, retainLastGreenWorkers = false }) {
  await runSourceBuildCommand({ repoDir, scriptPath: fileURLToPath(import.meta.url),
    args: [JSON.stringify({ repoDir: inputRepoDir, outputDir, inventoryPath, retainedInventoryPath, artifactStoreDir, deferSourceAssetsPublication, preparePlugins, treesRoot, prepareBrowserBundles, retainLastGreenWorkers })], env, signal, captureStdout: false, captureStderr: true, stdoutStream, startsAtOnce: devStartup });
}

async function prepareSourceWebUiInputs({ repoDir, outputDir, inventoryPath, retainedInventoryPath, artifactStoreDir, deferSourceAssetsPublication, preparePlugins = true, treesRoot, prepareBrowserBundles, retainLastGreenWorkers }) {
  const uiProjectDir = join(repoDir, 'apps/ui');
  // Keep the captured bundle compiler in the finite preparation process.
  // Its esbuild service exits with this process before Metro starts.
  const prepareBundles = join(uiProjectDir, 'scripts/prepareUiBrowserBundles.mjs');
  if (prepareBrowserBundles && existsSync(prepareBundles)) {
    const { prepareUiBrowserBundles } = await import(pathToFileURL(prepareBundles).href);
    await prepareUiBrowserBundles({ uiPackageDir: uiProjectDir, env: process.env });
  }
  const packages = await readWorkspacePackages(repoDir);
  const uiPackage = JSON.parse(await readFile(join(uiProjectDir, 'package.json'), 'utf8'));
  const cliPackage = JSON.parse(await readFile(join(repoDir, 'apps/cli/package.json'), 'utf8'));
  // The canonical membership publisher owns this generated dependency census.
  // Brand-only packages need their manifests, without compiling unrelated UI.
  const bundledPackageNames = new Set(cliPackage.bundledDependencies);
  const plugins = [...packages].filter(([name]) => (
    name.startsWith('@happier-dev/plugins-') && bundledPackageNames.has(name)
  )).sort(([left], [right]) => left.localeCompare(right));
  const inputsDir = join(outputDir, 'inputs');
  await mkdir(inputsDir, { recursive: true });
  const toolsDir = join(outputDir, 'tools');
  await mkdir(toolsDir, { recursive: true });
  // The canonical source loader resolves each manifest on demand inside the
  // compiler's per-plugin failure boundary. A static aggregate import would
  // abort every plugin before that boundary on one malformed declaration.
  const preparationPath = join(toolsDir, 'prepare.mjs');
  const source = [
    ...(preparePlugins ? [`import { prepareSourcePluginUiArtifacts } from ${JSON.stringify(join(uiProjectDir, 'scripts/prepareSourcePluginUiArtifacts.mjs'))};`] : []),
    `import { prepareSourceUiAssets, resolveSourceUiAssetsRecordPath } from ${JSON.stringify(join(uiProjectDir, 'scripts/prepareSourceUiAssets.mjs'))};`,
    `import { readWorkspacePackages, resolveWorkspaceSource } from ${JSON.stringify(join(repoDir, 'packages/cli-common/sourceRuntimeEntries.mjs'))};`,
    `import { pathToFileURL } from 'node:url';`,
    `import { copyFile, mkdir } from 'node:fs/promises';`,
    `import { dirname } from 'node:path';`,
    `const workspaces = await readWorkspacePackages(${JSON.stringify(repoDir)});`,
    ...(preparePlugins ? [`await prepareSourcePluginUiArtifacts({repoRoot:${JSON.stringify(repoDir)},outputDir:${JSON.stringify(inputsDir)},outputPath:${JSON.stringify(inventoryPath)},retainedInventoryPath:${JSON.stringify(retainedInventoryPath)},artifactStoreDir:${JSON.stringify(artifactStoreDir)},inputCacheDir:process.argv[2],plugins:[${plugins.map(([name]) => (
      `{directory:${JSON.stringify(name.slice('@happier-dev/plugins-'.length))},loadManifest:async()=> (await import(pathToFileURL(resolveWorkspaceSource(workspaces,${JSON.stringify(`${name}/manifest`)})).href)).PLUGIN_MANIFEST,uiArtifacts:${Boolean(uiPackage.dependencies?.[name] && listBundledPluginUiArtifactExports(packages.get(name).manifest).length > 0)}}`
    )).join(',')}]});`] : [
      `await mkdir(dirname(${JSON.stringify(inventoryPath)}), {recursive:true});`,
      `await copyFile(${JSON.stringify(retainedInventoryPath)}, ${JSON.stringify(inventoryPath)});`,
    ]),
    `await prepareSourceUiAssets({uiPackageDir:${JSON.stringify(uiProjectDir)},outputDir:${JSON.stringify(inputsDir)},recordPath:resolveSourceUiAssetsRecordPath(${JSON.stringify(inventoryPath ?? join(inputsDir, 'inventory.js'))}),retainedRecordPath:resolveSourceUiAssetsRecordPath(${JSON.stringify(retainedInventoryPath ?? inventoryPath ?? join(inputsDir, 'inventory.js'))}),deferPublication:${Boolean(deferSourceAssetsPublication)},retainLastGreenWorkers:${Boolean(retainLastGreenWorkers)}});`,
  ].join('\n');
  await writeFile(preparationPath, source);
  const preparationStartedAt = performance.now();
  // Match the daemon's managed source compiler, including synchronous
  // require(esm) dependencies that do not pass through ESM loader hooks.
  const prepare = inputCacheDir => run(process.execPath, [
    '--conditions=happier-source', '--import',
    pathToFileURL(join(repoDir, 'packages/cli-common/registerSourceRuntime.mjs')).href, preparationPath,
    ...(inputCacheDir ? [inputCacheDir] : []),
  ], { cwd: uiProjectDir, env: process.env });
  if (treesRoot && preparePlugins) await withSourcePluginUiInputCache(treesRoot, prepare);
  else await prepare();
  console.log(`[source-ui] phase=${preparePlugins ? 'plugin-ui-preparation' : 'source-assets-preparation'} elapsedMs=${Math.round(performance.now() - preparationStartedAt)} plugins=${preparePlugins ? plugins.length : 0}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const options = JSON.parse(process.argv[2]);
  if (options.retireExpoCacheKeys) {
    const result = await retireSourceWebExpoCacheKeys({ baseDir: options.baseDir,
      keys: options.retireExpoCacheKeys, dryRun: options.apply !== true });
    process.stdout.write(JSON.stringify(result) + '\n');
  } else if (options.shared || options.privateExport) {
    const cancellation = new AbortController();
    const interrupt = () => cancellation.abort();
    process.once('SIGINT', interrupt);
    process.once('SIGTERM', interrupt);
    console.log = console.error;
    try {
      const built = options.shared
        ? await withSingleTrailingBuildPass({ run: () => prepareSharedSourceWebUi({ ...options, env: process.env, signal: cancellation.signal }) })
        : (await consumeSourceWebUiInputs({ ...options, env: process.env, signal: cancellation.signal })).built;
      process.stdout.write(JSON.stringify(built));
    } catch (error) {
      if (options.shared) {
        Object.assign(error, { sourceStack: process.env.HAPPIER_STACK_STACK,
          phase: error.phase ?? 'source-producer', retryable: error.retryable ?? true,
          code: error.code ?? 'source_runtime_producer_failed' });
        const { emitSourceReloadRefusal } = await import('../runtime/shared/source_reload_refusal.mjs');
        emitSourceReloadRefusal(error);
      }
      const failure = serializeTerminalBuildFailure(error, { includeRetryableDrift: true });
      if (!failure) throw error;
      process.stdout.write(JSON.stringify(failure));
    } finally {
      process.removeListener('SIGINT', interrupt);
      process.removeListener('SIGTERM', interrupt);
    }
  } else await prepareSourceWebUiInputs(options);
}
