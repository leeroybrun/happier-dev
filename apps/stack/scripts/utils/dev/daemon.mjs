import { dirname, join } from 'node:path';
import { existsSync } from 'node:fs';

import { readRunningStackIdentityDaemons, restartStackIdentityDaemons } from '../../stack/identity_daemon_reload.mjs';
import { resolveCliHomeDirForIdentity } from '../stack/cli_identities.mjs';
import { syncSharedDepsForSourceDev } from '../proc/pm.mjs';
import { getAccountCountForServerComponent, prepareDaemonAuthSeedIfNeeded } from '../stack/startup.mjs';
import { startLocalDaemonWithAuth } from '../../daemon.mjs';
import {
  readDevReloadWatchChangeSignature,
  readDevReloadWatchChangeSignatureAsync,
} from './devReloadCoordinator.mjs';
import {
  isDaemonControlRestartUnavailableError,
  pingDaemon,
} from '../stack/daemonControlClient.mjs';
import {
  normalizeDaemonPid,
  normalizeDaemonPidList,
} from '../stack/runtime_daemon_state.mjs';
import { isPidAlive, readStackRuntimeStateFile } from '../stack/runtime_state.mjs';
import { resolveHappyCliRuntimeInputGroups } from '../proc/cli_runtime_inputs.mjs';
import { daemonNativeWatchPaths } from '../../build/sourceRuntimeNativeInputs.mjs';
import { readSelectedSourceRuntimeRecord } from '../../runtime/shared/source_bundle_record.mjs';
import { directSourceEditsReach, isDirectSourceRuntimeMode, prepareDirectSourceDaemonLaunch } from '../../runtime/launch/directSourceRuntime.mjs';

const inFlightDevDaemonStarts = new Map();

async function withDevDaemonLaunchRetention({ sourceRuntimeOptions, env }, launch) {
  try {
    return await launch();
  } finally {
    const { stackBaseDir, repoDir } = sourceRuntimeOptions ?? {};
    // Direct mode publishes no source generation, so there is none to clean up after.
    if (stackBaseDir && !isDirectSourceRuntimeMode(env)) {
      const { retainAfterSourcePublication } = await import('../../build/build_source_runtime.mjs');
      await retainAfterSourcePublication({ stackBaseDir, repoDir });
    }
  }
}

/**
 * The dev daemon runs the same moving-source bundle the Stack source runtime uses
 * (`buildSourceRuntimeBundle`, esbuild, no whole-package typecheck, no CLI dist
 * publication). Committed dev prepares a pinned source tree. Both hand off
 * through the `sourceRuntimeLaunchUpdate` seam of `startLocalDaemonWithAuth`.
 */
export async function prepareDevDaemonSourceRuntime({
  sourceRuntimeOptions,
  env = process.env,
  reuseSelected = false,
  preparedSourceIdentity,
}, {
  buildSourceRuntimeBundleImpl = async (options) => (
    await import('../../build/build_source_runtime.mjs')
  ).buildSourceRuntimeBundle(options),
  logger = console,
} = {}) {
  if (isDirectSourceRuntimeMode(env)) {
    logger.log('[local] daemon: running checkout source directly (no bundle)');
    return await prepareDirectSourceDaemonLaunch({ ...sourceRuntimeOptions, env });
  }
  if (!preparedSourceIdentity) logger.log(`[local] daemon: preparing ${reuseSelected ? 'retained' : 'current'} source generation`);
  const { committed, stackBaseDir, signal, requireRetainedRecovery } = sourceRuntimeOptions ?? {};
  let built;
  let activate;
  if (preparedSourceIdentity || (committed && reuseSelected === 'recovery')) {
    built = await readSelectedSourceRuntimeRecord({ stackBaseDir, component: 'daemon', expectedIdentity: preparedSourceIdentity,
      required: Boolean(preparedSourceIdentity || requireRetainedRecovery) });
  }
  if (!built && committed) {
    const { prepareCommittedSourceRuntimeComponents } = await import('../../build/source_revision_tree.mjs');
    const { activatePreparedSourceRuntimeSelection, probePreparedSourceRuntimeBundle } = await import('../../build/build_source_runtime.mjs');
    const components = await prepareCommittedSourceRuntimeComponents({ ...sourceRuntimeOptions, env, components: [{ component: 'daemon' }] });
    built = components.daemon;
    await probePreparedSourceRuntimeBundle({ built, component: 'daemon', repoDir: sourceRuntimeOptions.repoDir, env, signal });
    activate = () => activatePreparedSourceRuntimeSelection({ stackBaseDir, components, signal });
  }
  built ??= await buildSourceRuntimeBundleImpl({ ...sourceRuntimeOptions, component: 'daemon', env,
    devStartup: true, reuseSelected });
  logger.log(`[local] daemon: ${built.lastGreen ? 'retained' : 'captured'} source generation ${built.identity} ready`);
  return {
    launch: { entrypoint: built.entrypoint, cliDir: built.cliDir, env: built.env ?? {} },
    identity: built.identity,
    ...(activate ? { activate } : {}),
  };
}

export function createHappyCliReloadDescriptors({ cliDir, existsSyncImpl = existsSync } = {}) {
  // Native sources are no input of the built CLI: the start of a direct daemon makes their programs.
  const native = daemonNativeWatchPaths.map(path => join(cliDir, '../..', path)).filter(existsSyncImpl);
  return [...resolveHappyCliRuntimeInputGroups({ cliDir, existsSyncImpl }),
    ...(native.length ? [{ id: 'daemon:native', target: 'daemon', paths: native }] : []),
  ].map((group) => ({
    ...group,
    readSignature: () => readHappyCliWatchChangeSignature(group.paths),
    readSignatureAsync: (_descriptor, options) => readHappyCliWatchChangeSignatureAsync(group.paths, options),
  }));
}

export function createHappyCliWorkspacePreparationExecutor({
  repoRoot,
  cliDir,
  env = process.env,
}, {
  syncSharedDepsForSourceDevImpl = syncSharedDepsForSourceDev,
} = {}) {
  let inFlightBuild = null;
  let latestBuild = null;
  const buildWaiters = new Set();
  return {
    target: 'daemon',
    prepare() {
      return latestBuild ?? this.build();
    },
    waitForBuild({ signal } = {}) {
      signal?.throwIfAborted();
      return new Promise((resolve, reject) => {
        const cleanup = () => {
          buildWaiters.delete(onBuild);
          signal?.removeEventListener('abort', onAbort);
        };
        const onAbort = () => { cleanup(); reject(signal.reason); };
        const onBuild = build => {
          buildWaiters.delete(onBuild);
          build.then(value => { cleanup(); resolve(value); }, error => { cleanup(); reject(error); });
        };
        signal?.addEventListener('abort', onAbort, { once: true });
        if (inFlightBuild) onBuild(inFlightBuild);
        else buildWaiters.add(onBuild);
      });
    },
    build() {
      if (inFlightBuild) return inFlightBuild;
      const build = Promise.resolve().then(async () => (
        await syncSharedDepsForSourceDevImpl(repoRoot, {
          cliDir,
          env,
          quiet: true,
        })
      ));
      const settledBuild = build.finally(() => {
        if (inFlightBuild === settledBuild) inFlightBuild = null;
      });
      inFlightBuild = settledBuild;
      latestBuild = settledBuild;
      for (const onBuild of buildWaiters) onBuild(settledBuild);
      return settledBuild;
    },
    async restart() {
      return { skipped: true, reason: 'preparation-only' };
    },
  };
}

function readHappyCliWatchChangeSignature(paths) {
  return readDevReloadWatchChangeSignature(paths);
}

function readHappyCliWatchChangeSignatureAsync(paths, options) {
  return readDevReloadWatchChangeSignatureAsync(paths, options);
}

function collectRuntimeDaemonPids(runtimeState) {
  const pids = [];
  const add = (value) => {
    const pid = normalizeDaemonPid(value);
    if (pid && !pids.includes(pid)) pids.push(pid);
  };
  add(runtimeState?.processes?.daemonPid);
  for (const value of normalizeDaemonPidList(runtimeState?.processes?.daemonPids)) {
    add(value);
  }
  return pids;
}

async function hasLiveRuntimeDaemonPid({
  runtimeStatePath,
}, {
  readStackRuntimeStateFileImpl = readStackRuntimeStateFile,
  isPidAliveImpl = isPidAlive,
} = {}) {
  const statePath = String(runtimeStatePath ?? '').trim();
  if (!statePath) return false;
  let runtimeState = null;
  try {
    runtimeState = await readStackRuntimeStateFileImpl(statePath);
  } catch {
    runtimeState = null;
  }
  return collectRuntimeDaemonPids(runtimeState).some((pid) => isPidAliveImpl(pid));
}

async function shouldColdStartAfterDaemonControlMiss({
  ping,
  runtimeStatePath,
}, {
  readStackRuntimeStateFileImpl = readStackRuntimeStateFile,
  isPidAliveImpl = isPidAlive,
} = {}) {
  if (ping?.ok === true) return false;
  const reason = String(ping?.reason ?? '').trim();
  if (reason === 'daemon_not_running') return true;
  if (normalizeDaemonPid(ping?.pid)) return false;
  if (await hasLiveRuntimeDaemonPid(
    { runtimeStatePath },
    { readStackRuntimeStateFileImpl, isPidAliveImpl },
  )) {
    return false;
  }
  return reason === 'missing_state';
}

export async function prepareDaemonAuthSeed({
  rootDir,
  env,
  stackName,
  cliHomeDir,
  startDaemon,
  isInteractive,
  serverComponentName,
  serverDir,
  serverEnv,
  quiet = false,
}) {
  if (!startDaemon) return { ok: true, skipped: true, reason: 'no_daemon' };
  const acct = await getAccountCountForServerComponent({
    serverComponentName,
    serverDir,
    env: serverEnv,
    // This probe is used only for auth seeding heuristics (and should never block stack startup).
    // For server-light (embedded PGlite), avoid doing anything that could fight for the single-connection DB.
    bestEffort: true,
  });
  return await prepareDaemonAuthSeedIfNeeded({
    rootDir,
    env,
    stackName,
    cliHomeDir,
    startDaemon,
    isInteractive,
    accountCount: typeof acct.accountCount === 'number' ? acct.accountCount : null,
    quiet,
    // IMPORTANT: run auth seeding under the same env used for server probes (includes DATABASE_URL).
    authEnv: serverEnv,
  });
}


export async function startDevDaemon({
  startDaemon,
  cliBin,
  cliHomeDir,
  internalServerUrl,
  publicServerUrl,
  runtimeStatePath = null,
  restart,
  preserveExistingRunning = false,
  isShuttingDown,
  env = process.env,
  stackName = null,
  cliIdentity = 'default',
  sourceRuntimeOptions,
  preparedSourceIdentity,
}, {
  prepareDevDaemonSourceRuntimeImpl = prepareDevDaemonSourceRuntime,
  startLocalDaemonWithAuthImpl = startLocalDaemonWithAuth,
  logger = console,
} = {}) {
  if (!startDaemon) return { started: false, reason: 'daemon-disabled' };

  try {
    const scope = JSON.stringify([cliHomeDir, internalServerUrl, stackName, cliIdentity]);
    for (;;) {
      let active = inFlightDevDaemonStarts.get(scope);
      if (!active) {
        const start = Promise.resolve().then(async () => {
          // Recovery boots the selected generation. Live startup and explicit
          // restart prepare current source, including stale installed dependencies.
          const sourceRuntimeLaunchUpdate = await prepareDevDaemonSourceRuntimeImpl({
            sourceRuntimeOptions,
            env,
            ...(preparedSourceIdentity && { preparedSourceIdentity }),
            reuseSelected: !restart && (preserveExistingRunning ? 'recovery' : true),
          });
          return await withDevDaemonLaunchRetention({ sourceRuntimeOptions, env }, async () => {
            const started = await startLocalDaemonWithAuthImpl({
              cliBin,
              cliHomeDir,
              internalServerUrl,
              publicServerUrl,
              runtimeStatePath,
              isShuttingDown,
              forceRestart: Boolean(restart),
              preserveSessionsOnRestart: Boolean(restart && runtimeStatePath),
              preserveExistingRunning: Boolean(preserveExistingRunning),
              env,
              stackName,
              cliIdentity,
              sourceRuntimeLaunchUpdate,
            });
            if (started?.started !== false) {
              await sourceRuntimeLaunchUpdate.activate?.().catch(error => {
                logger.warn(`[local] daemon started; source selection publication failed (${error.code ?? error.name})`);
              });
            }
            return started;
          });
        }).finally(() => {
          if (inFlightDevDaemonStarts.get(scope)?.start === start) inFlightDevDaemonStarts.delete(scope);
        });
        active = { start, forceRestart: Boolean(restart) };
        inFlightDevDaemonStarts.set(scope, active);
      }
      if (restart && !active.forceRestart) {
        await active.start.catch(() => undefined);
        continue;
      }
      await active.start;
      break;
    }
    return { started: true };
  } catch (error) {
    logger.warn(
      '[local] daemon startup failed; keeping the stack running so daemon recovery or the next source reload can retry. ' +
        `(${error instanceof Error ? error.message : String(error)})`,
    );
    return { started: false, reason: 'daemon-start-failed' };
  }
}

export function createHappyCliReloadExecutor({
  startDaemon,
  cliBin,
  cliHomeDir,
  internalServerUrl,
  publicServerUrl,
  runtimeStatePath = null,
  isShuttingDown,
  env = process.env,
  stackName = null,
  cliIdentity = 'default',
  sourceRuntimeOptions,
  workspacePreparation = null,
}, {
  prepareDevDaemonSourceRuntimeImpl = prepareDevDaemonSourceRuntime,
  startLocalDaemonWithAuthImpl = startLocalDaemonWithAuth,
  pingDaemonImpl = pingDaemon,
  readStackRuntimeStateFileImpl = readStackRuntimeStateFile,
  isPidAliveImpl = isPidAlive,
  logger = console,
} = {}) {
  let successor = null;
  // The generation this owner last put into service; a daemon started elsewhere is unknown to it.
  let running = null;
  const readLoadedIdentity = async () => {
    if (!runtimeStatePath) return null;
    try {
      return (await readStackRuntimeStateFileImpl(runtimeStatePath))?.sourceRuntimeIdentities?.daemon?.loaded ?? null;
    } catch {
      return null;
    }
  };
  const launchSuccessor = (overrides) => startLocalDaemonWithAuthImpl({
    cliBin,
    cliHomeDir,
    internalServerUrl,
    publicServerUrl,
    runtimeStatePath,
    isShuttingDown,
    env,
    stackName,
    cliIdentity,
    sourceRuntimeLaunchUpdate: successor,
    ...overrides,
  });
  return {
    target: 'daemon',
    async build({ sourceRevision, forced, readChangedFiles } = {}) {
      if (!startDaemon) return { skipped: true, reason: 'daemon-disabled' };
      successor = null;
      if (running && !forced && !await directSourceEditsReach(running.launch, readChangedFiles, sourceRuntimeOptions?.repoDir)
        && (await pingDaemonImpl({ cliHomeDir, serverUrl: internalServerUrl, internalServerUrl, env, stackName }))?.ok === true) {
        logger.log('[local] watch: the daemon does not run the changed source; skipping restart.');
        return { ok: true, skipped: true, runsCheckout: true, reason: 'daemon-does-not-run-changed-source' };
      }
      await workspacePreparation?.build();
      logger.log('[local] watch: happier-cli changed → preparing the daemon source generation...');
      successor = await prepareDevDaemonSourceRuntimeImpl({
        sourceRuntimeOptions: sourceRevision ? { ...sourceRuntimeOptions, sourceRevision } : sourceRuntimeOptions, env,
      });
      const ping = await pingDaemonImpl({
        cliHomeDir,
        serverUrl: internalServerUrl,
        internalServerUrl,
        env,
        stackName,
      });
      // A recorded loaded identity can outlive its daemon. Use the same absence
      // decision as cold-start activation while the trailing build catches up.
      const canColdStart = await shouldColdStartAfterDaemonControlMiss(
        { ping, runtimeStatePath },
        { readStackRuntimeStateFileImpl, isPidAliveImpl },
      );
      return { ok: true,
        ...(successor.launch?.loadedSource ? { runsCheckout: true } : {}),
        ...(canColdStart ? { allowSupersededActivation: true } : {}) };
    },
    async restart() {
      if (!startDaemon || isShuttingDown?.()) return { skipped: true, reason: 'daemon-disabled' };
      if (!successor) return { skipped: true, reason: 'no-prepared-source' };

      return await withDevDaemonLaunchRetention({ sourceRuntimeOptions, env }, launchPreparedDaemon);
    },
  };

  async function launchPreparedDaemon() {
    const skipped = [];
    const identities = runtimeStatePath && cliIdentity === 'default'
      ? await readRunningStackIdentityDaemons({
        runtimeState: await readStackRuntimeStateFileImpl(runtimeStatePath), cliHomeDir, skipped,
        stackName, serverUrl: internalServerUrl, env,
      }) : [];
    const settleReplacement = async result => {
      if (result.restarted) {
        running = successor;
        await successor.activate?.().catch(error => {
          logger.warn(`[local] daemon replaced; source selection publication failed (${error.code ?? error.name})`);
        });
      }
      await restartStackIdentityDaemons({ stackName, identities, skipped,
        stackBaseDir: runtimeStatePath ? dirname(runtimeStatePath) : null }, {
        startIdentityDaemonImpl: identity => launchSuccessor({
          cliHomeDir: resolveCliHomeDirForIdentity({ cliHomeDir, identity }),
          cliIdentity: identity,
          env: { ...env, HAPPIER_STACK_CLI_IDENTITY: identity },
          forceRestart: true, preserveSessionsOnRestart: true,
          refreshSelectedSource: true,
        }),
      });
      return result;
    };
    const ping = await pingDaemonImpl({
      cliHomeDir,
      serverUrl: internalServerUrl,
      internalServerUrl,
      env,
      stackName,
    });
    if (ping?.ok === true) {
      if (await readLoadedIdentity() === successor.identity) {
        logger.log('[local] watch: the healthy daemon already runs the current source generation; skipping restart.');
        return await settleReplacement({ skipped: true, reason: 'daemon-source-already-active' });
      }
      try {
        const started = await launchSuccessor({
          forceRestart: true,
          // Session runners survive a source reload. The control restart needs the
          // Stack runtime state to select and attest the successor launch.
          preserveSessionsOnRestart: Boolean(runtimeStatePath),
        });
        if (started?.started === false) return { skipped: true, reason: started.reason ?? 'live-daemon' };
      } catch (error) {
        if (!isDaemonControlRestartUnavailableError(error)) throw error;
        logger.warn('[local] watch: daemon control /restart is unavailable; this change is NOT loaded: the daemon keeps running its older source until it is restarted.');
        return { skipped: true, reason: 'daemon-control-restart-unavailable' };
      }
      return await settleReplacement({ restarted: true, mode: 'overlap' });
    }

    const canColdStart = await shouldColdStartAfterDaemonControlMiss(
      { ping, runtimeStatePath },
      { readStackRuntimeStateFileImpl, isPidAliveImpl },
    );
    if (!canColdStart) {
      logger.warn(
        `[local] watch: daemon control is unavailable (${ping?.reason ?? 'unknown'}); this change is NOT loaded: the daemon keeps running its older source until it is restarted.`
      );
      return { skipped: true, reason: `daemon-control-unavailable:${ping?.reason ?? 'unknown'}` };
    }
    const started = await launchSuccessor({ forceRestart: false, preserveExistingRunning: true });
    if (started?.started === false) return { skipped: true, reason: started.reason ?? 'live-daemon' };
    return await settleReplacement({ restarted: true, mode: 'cold-start' });
  }
}
