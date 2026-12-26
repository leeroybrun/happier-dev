import { getRepoDir, getRootDir, getStackName, resolveStackBaseDir } from '../../utils/paths/paths.mjs';
import { join } from 'node:path';
import { pathExists } from '../../utils/fs/fs.mjs';
import { readActiveStackRuntimeStateFile, readStackRuntimeStateFile, recordStackRuntimeUpdate } from '../../utils/stack/runtime_state.mjs';
import { resolveCliRuntimeLaunchSpec } from './resolveCliRuntimeLaunchSpec.mjs';
import { hasExplicitStackRuntimeModeArg, resolveStackRuntimeMode } from '../shared/runtime_mode.mjs';
import { resolveActiveRuntimeSnapshot } from './resolveActiveRuntimeSnapshot.mjs';
import { resolveRuntimeBuildAuthority } from '../shared/runtime_build_authority.mjs';
import { inspectLatestPublishedRuntimeSnapshot, selectActiveProducerRuntimeSnapshot, validatePublishedRuntimeSnapshot } from '../../build/activate_runtime_snapshot.mjs';
import { inspectActiveRuntimeSnapshot, inspectDaemonDistClosure } from './inspectActiveRuntimeSnapshot.mjs';
import { resolveRuntimeBuildTargetGroups } from '../../build/build_targets.mjs';
import { resolveControlledRuntimePlacement } from '../../utils/dev_targets/service_placement.mjs';
import { loadDevTargetsConfig, resolveDevTargetExecutionPolicy } from '../../utils/dev_targets/config.mjs';
import { isDevServerRequested } from '../../utils/dev/resolveDevServerConnection.mjs';
import { parseArgs } from '../../utils/cli/args.mjs';
import { resolveStackDaemonStartRequested } from '../../utils/auth/daemon_gate.mjs';
import { validateRuntimeTarget } from '../shared/runtime_manifest.mjs';
import { readSelectedSourceRuntimeRecord } from '../shared/source_bundle_record.mjs';
import { resolveDirectSourceRuntimeLaunch } from './directSourceRuntime.mjs';

/** Compose admitted component snapshots in memory; the consumer pointer remains the primary snapshot. */
export async function resolveStackRuntimeComponentSnapshots({ stackName, stackBaseDir, env = process.env,
  placement, hostTarget = { platform: process.platform, arch: process.arch },
  components = [...(env.HAPPIER_STACK_SHARED_DB_SOURCE_STACK ? ['server'] : ['web', 'server']),
    ...(resolveStackDaemonStartRequested({ env }) ? ['daemon'] : [])],
  snapshotId = '', select = false, serverRequested,
}) {
  const authority = resolveRuntimeBuildAuthority({
    rootDir: getRootDir(new URL('../../runtime_select.mjs', import.meta.url)),
    consumerStackName: stackName, env, createRepoIdentityIfMissing: false,
  });
  placement ??= await resolveControlledRuntimePlacement({ stackName, stackBaseDir, sourceDir: authority.repoDir, env, serverRequested });
  const config = { ...placement.config, runtimePlacement: { ...placement.config.runtimePlacement,
    server: placement.policy.server, daemon: placement.policy.daemons,
  } };
  const observedTargets = [
    ...(placement.target ? [{ name: placement.target.name, ok: true, runtimeTarget: placement.runtimeTarget }] : []),
    ...(placement.daemonTarget ? [{ name: placement.daemonTarget.name, ok: true, runtimeTarget: placement.daemonRuntimeTarget }] : []),
  ];
  const targets = resolveRuntimeBuildTargetGroups({ config, hostTarget, observedTargets,
    selection: { components: Object.fromEntries(['web', 'server', 'daemon', 'tauri'].map(component => [component, components.includes(component)])) },
  });
  const primaryComponent = components.includes('server') ? 'server' : components.includes('daemon') ? 'daemon' : 'web';
  const primaryTarget = targets.componentTargets[primaryComponent][0];
  const primaryRequiredComponents = components.filter(component => component !== 'daemon' || primaryComponent === 'daemon'
    || (!env.HAPPIER_STACK_SHARED_DB_SOURCE_STACK
      && targets.componentTargets.daemon.some(target => target.platform === primaryTarget.platform && target.arch === primaryTarget.arch)));
  let inspection;
  if (snapshotId) {
    const published = await validatePublishedRuntimeSnapshot({ producerStackBaseDir: authority.producerStackBaseDir,
      snapshotId, target: primaryTarget, requiredComponents: primaryRequiredComponents });
    const daemonClosure = published.manifest.components.daemon
      ? await inspectDaemonDistClosure({ snapshotPath: published.producerPaths.snapshotDir }) : { fingerprint: null, errors: [] };
    inspection = { valid: true, missing: false, errors: [], activeSnapshotId: snapshotId, manifest: published.manifest,
      snapshot: { snapshotId, snapshotPath: published.producerPaths.snapshotDir, manifest: published.manifest,
        daemonDistClosureFingerprint: daemonClosure.fingerprint,
        producerStackBaseDir: authority.producerStackBaseDir, producerStackName: authority.producerStackName } };
  } else {
    inspection = select
      ? await inspectLatestPublishedRuntimeSnapshot({ stackBaseDir: authority.producerStackBaseDir,
        target: primaryTarget, requiredComponents: primaryRequiredComponents })
      : await inspectActiveRuntimeSnapshot({ stackBaseDir, env, target: primaryTarget, requiredComponents: primaryRequiredComponents });
  }
  const errors = [...inspection.errors];
  if (!inspection.snapshot && errors.length === 0) errors.push(`[runtime] missing ${primaryComponent} snapshot for ${primaryTarget.platform}/${primaryTarget.arch}.`);
  const componentSnapshots = {};
  const daemonSnapshots = [];
  if (inspection.snapshot) {
    for (const component of components.filter(component => component !== 'daemon')) componentSnapshots[component] = inspection.snapshot;
  }
  for (const daemonTarget of targets.componentTargets.daemon ?? []) {
    const primaryContainsDaemon = inspection.snapshot?.manifest.components.daemon
      && validateRuntimeTarget(inspection.snapshot.manifest, daemonTarget).ok;
    const daemonInspection = primaryContainsDaemon ? inspection : await inspectLatestPublishedRuntimeSnapshot({
      stackBaseDir: authority.producerStackBaseDir, target: daemonTarget, requiredComponents: ['daemon'],
    });
    if (daemonInspection.snapshot) {
      const snapshot = { ...daemonInspection.snapshot, producerStackName: daemonInspection.snapshot.producerStackName ?? authority.producerStackName };
      daemonSnapshots.push({ target: daemonTarget, snapshot });
      componentSnapshots.daemon ??= snapshot;
    } else {
      errors.push(...daemonInspection.errors,
        ...(!daemonInspection.errors.length ? [`[runtime] producer ${authority.producerStackName} has no daemon snapshot for its placement host ${daemonTarget.platform}/${daemonTarget.arch}.`] : []));
    }
  }
  const valid = Boolean(inspection.snapshot) && errors.length === 0;
  let selectedRuntime = null;
  if (select && valid) selectedRuntime = await selectActiveProducerRuntimeSnapshot({
    ...authority, snapshotId: inspection.snapshot.snapshotId, target: primaryTarget, requiredComponents: primaryRequiredComponents,
  });
  return { ...inspection, valid, errors, snapshot: valid ? inspection.snapshot : null,
    componentSnapshots, daemonSnapshots, componentTargets: targets.componentTargets, groups: targets.groups,
    placement, selectedRuntime };
}

export async function resolveNativeDaemonRuntimeSnapshot({ stackName, env = process.env, mode = 'require',
  target = { platform: process.platform, arch: process.arch } }) {
  if (mode === 'source') return null;
  const authority = resolveRuntimeBuildAuthority({
    rootDir: getRootDir(new URL('../../runtime_select.mjs', import.meta.url)),
    consumerStackName: stackName, env, createRepoIdentityIfMissing: false,
  });
  const inspection = await inspectLatestPublishedRuntimeSnapshot({
    stackBaseDir: authority.producerStackBaseDir, requiredComponents: ['daemon'], target,
  });
  if (inspection.snapshot) return { ...inspection.snapshot, producerStackName: authority.producerStackName };
  if (mode === 'prefer') return null;
  throw new Error(inspection.errors[0] ?? `[runtime] producer ${authority.producerStackName} has no native daemon runtime snapshot for ${target.platform}/${target.arch}. Build it through the repository producer with --daemon.`);
}

export async function resolveStackRuntimeLaunchContext({ argv = [], env = process.env, activeRuntimeState, target,
  requiredComponents, purpose = 'cli', placement, hostTarget = { platform: process.platform, arch: process.arch },
  rootDir = getRootDir(new URL('../../runtime_select.mjs', import.meta.url)), sourceCapturedAfter } = {}) {
  const stackName = (env.HAPPIER_STACK_STACK ?? '').toString().trim() || getStackName(env);
  const { baseDir: stackBaseDir } = resolveStackBaseDir(stackName, env);
  const statePath = join(stackBaseDir, 'stack.runtime.json');
  if (activeRuntimeState === undefined) {
    activeRuntimeState = purpose === 'cli' || purpose === 'sign-in'
      ? await readActiveStackRuntimeStateFile(statePath, { stackName }) : null;
  }
  const runtimeMode = resolveStackRuntimeMode({ argv, env, activeRuntimeState });
  const context = { stackName, stackBaseDir, runtimeMode, snapshot: null };
  const directSource = runtimeMode.direct === true;
  const liveSource = activeRuntimeState?.script === 'dev.mjs'
    || (runtimeMode.mode === 'source' && (String(env.HAPPIER_STACK_RUNTIME_MODE ?? '').trim().toLowerCase() === 'live'
      || runtimeMode.committed || directSource));
  const usesSourceRuntime = runtimeMode.mode === 'source-snapshot'
    || (runtimeMode.mode === 'source' && (liveSource || activeRuntimeState?.sourceRuntimeLaunch));
  if (usesSourceRuntime && purpose !== 'deployment') {
    const sourceContext = { ...context, sourceRuntime: true };
    const readSelected = () => readSelectedSourceRuntimeRecord({ stackBaseDir, component: 'daemon', required: false });
    const prepareSource = async (reuseSelected) => {
      // A restart keeps the running daemon until its successor is confirmed (CLI self-restart
      // handoff), so a checkout edit that does not load needs no pre-check here.
      if (directSource) return resolveDirectSourceRuntimeLaunch({
        repoDir: getRepoDir(rootDir, env),
        component: 'daemon',
        stackBaseDir: purpose === 'daemon-start' ? stackBaseDir : undefined,
      });
      const { buildSourceRuntimeBundle } = await import('../../build/build_source_runtime.mjs');
      const built = await buildSourceRuntimeBundle({ repoDir: getRepoDir(rootDir, env),
        stackBaseDir, component: 'daemon', env, reuseSelected, sourceCapturedAfter });
      return { launch: { entrypoint: built.entrypoint, cliDir: built.cliDir, env: built.env ?? {} }, identity: built.identity };
    };
    if (purpose === 'daemon-start') {
      const { selectsSourceTreeReload } = await import('../../build/source_revision_tree.mjs');
      const authoredSelectionRequired = !liveSource && selectsSourceTreeReload({ env,
        revisionPinned: runtimeMode.mode === 'source-snapshot',
      });
      // Start and restart consume the Stack's selection. Live and explicitly
      // compiled starts can also ask the producer to satisfy a capture boundary.
      // Direct mode always starts the checkout itself, never a retained selection.
      const selected = sourceCapturedAfter == null && !directSource ? await readSelected() : null;
      if (selected) {
        const launch = { entrypoint: selected.entrypoint, cliDir: selected.cliDir, env: selected.env ?? {} };
        try {
          const cliLaunchSpec = await resolveCliRuntimeLaunchSpec({ sourceRuntimeLaunch: launch, env });
          return { ...sourceContext, sourceRuntimeLaunchUpdate: { launch, identity: selected.identity }, cliLaunchSpec };
        } catch (error) {
          const pinned = !liveSource && (selected.sourceTree || selected.sourceCapture?.revision);
          if (authoredSelectionRequired || pinned || error?.code !== 'SOURCE_RUNTIME_RELOAD_REQUIRED') throw error;
          console.error(`[source-bundle] selected daemon dependencies require reload (${error.subtype}); preparing current source`);
        }
      }
      if (authoredSelectionRequired) {
        throw Object.assign(new Error(`[stack] ${stackName}: use stack reload to select the source revision before starting its daemon`),
          { code: 'source_start_requires_explicit_selection' });
      }
      const sourceRuntimeLaunchUpdate = await prepareSource(false);
      return { ...sourceContext, sourceRuntimeLaunchUpdate,
        cliLaunchSpec: await resolveCliRuntimeLaunchSpec({ sourceRuntimeLaunch: sourceRuntimeLaunchUpdate.launch, env }) };
    }

    // Status and stop observe the retained launch without preparing a replacement.
    // The local selection also covers live dev owners that preserved a daemon
    // across a dev restart before publishing a new runtime state record.
    const recorded = activeRuntimeState ?? await readStackRuntimeStateFile(statePath);
    const remoteDaemon = recorded?.remoteTargets?.[recorded?.placement?.daemon]?.services?.daemon === true;
    const retained = recorded?.sourceRuntimeLaunch;
    let sourceRuntimeLaunch = retained?.entrypoint && await pathExists(retained.entrypoint) ? retained : null;
    if (!sourceRuntimeLaunch && directSource) sourceRuntimeLaunch = (await prepareSource(false)).launch;
    // Signing in runs a CLI on this computer, also when the daemon runs on another one.
    if (!sourceRuntimeLaunch && (!remoteDaemon || purpose === 'sign-in')) {
      try {
        sourceRuntimeLaunch = await readSelected();
      } catch (error) {
        if (!['status', 'stop'].includes(purpose) || error?.code !== 'source_bundle_unavailable') throw error;
        return { ...sourceContext, sourceRuntimeError: error };
      }
    }
    if (!sourceRuntimeLaunch) {
      if (purpose === 'stop' || (purpose === 'status' && !remoteDaemon)) return sourceContext;
      if (remoteDaemon || activeRuntimeState?.sourceRuntimeIdentities?.daemon?.loaded) {
        throw new Error('[happier] loaded source CLI is unavailable; restore the recorded source runtime before using this stack.');
      }
      const { launch } = await prepareSource('if-available');
      sourceRuntimeLaunch = launch;
      await recordStackRuntimeUpdate(statePath, { sourceRuntimeLaunch });
    }
    try {
      const cliLaunchSpec = await resolveCliRuntimeLaunchSpec({
        sourceRuntimeLaunch, env, purpose: purpose === 'status' ? 'status' : 'launch',
      });
      return { ...sourceContext, cliLaunchSpec };
    } catch (error) {
      // Retained process custody must still be usable if its CLI can no longer load.
      if (purpose !== 'stop' || error?.code !== 'SOURCE_RUNTIME_RELOAD_REQUIRED') throw error;
      return { ...sourceContext, sourceRuntimeError: error };
    }
  }
  const serverRequested = purpose === 'deployment' && isDevServerRequested(parseArgs(argv));
  const noDevTargets = argv.includes('--no-dev-targets');
  if (serverRequested && env.HAPPIER_DEV_TARGET_EXECUTION !== '1' && (noDevTargets || runtimeMode.mode === 'source')) {
    const { config } = await loadDevTargetsConfig({ stackName, env });
    resolveDevTargetExecutionPolicy(config, { targetsEnabled: false, serverRequested,
      targetsDisabledBy: noDevTargets ? '--no-dev-targets' : 'local source runtime' });
  }
  if (purpose === 'stop' || runtimeMode.mode === 'source-snapshot') return context;
  if (purpose === 'deployment' && runtimeMode.mode !== 'source' && !noDevTargets) {
    const components = env.HAPPIER_STACK_SHARED_DB_SOURCE_STACK ? ['server'] : requiredComponents ?? ['web', 'server'];
    const inspection = await resolveStackRuntimeComponentSnapshots({ stackName, stackBaseDir, env, placement, hostTarget, serverRequested,
      components: [...components, ...(resolveStackDaemonStartRequested({ env, noDaemon: argv.includes('--no-daemon') }) ? ['daemon'] : [])],
    });
    if (!inspection.valid) {
      if (runtimeMode.mode !== 'prefer') throw new Error(inspection.errors[0]);
      resolveDevTargetExecutionPolicy(inspection.placement.config, { targetsEnabled: false, serverRequested,
        targetsDisabledBy: 'unavailable built runtime' });
    }
    return { stackName, stackBaseDir, runtimeMode, snapshot: inspection.snapshot,
      componentSnapshots: inspection.componentSnapshots, componentTargets: inspection.componentTargets,
      daemonSnapshots: inspection.daemonSnapshots, placement: inspection.placement };
  }
  const components = argv.includes('--no-server') && argv.includes('--no-ui')
    ? ['daemon']
    : requiredComponents ?? (argv.includes('--no-daemon') && argv.includes('--no-ui') ? ['server'] : undefined);
  // Default status may observe a native snapshot, but it does not require one
  // merely because the calling environment requires it for new launches.
  const snapshotMode = purpose === 'status' && runtimeMode.mode === 'require' && !hasExplicitStackRuntimeModeArg(argv)
    ? 'prefer' : runtimeMode.mode;
  const snapshot = env.HAPPIER_STACK_SHARED_DB_SOURCE_STACK && components === undefined
    ? await resolveNativeDaemonRuntimeSnapshot({ stackName, env, mode: snapshotMode, target: hostTarget })
    : await resolveActiveRuntimeSnapshot({ mode: snapshotMode, stackBaseDir, target, env, requiredComponents: components });

  return {
    stackName,
    stackBaseDir,
    runtimeMode,
    snapshot,
  };
}
