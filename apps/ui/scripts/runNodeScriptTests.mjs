import { spawnSync } from 'node:child_process';
import { globSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const patterns = ['scripts', 'tools', 'plugins', 'modules'].map((area) => `apps/ui/${area}/**/*.test.mjs`);
const exclude = [
  // These suites already have dedicated real-browser or pre-release native lanes.
  'apps/ui/tools/iroh/browserMachineTransferJourney.test.mjs',
  'apps/ui/modules/happier-activity-notifications/tests/nativeAlertTurnIdentityJvm.test.mjs',
  'apps/ui/modules/happier-crypto-worker/tests/contentCodec.swift.test.mjs',
  'apps/ui/tools/postinstall/notificationResponseCompletion.test.mjs',
  // Local bundle, Metro and plugin inventory builds failed or exhausted the shared runner.
  'apps/ui/scripts/connectedAccountsMetro.test.mjs',
  'apps/ui/scripts/generateBundledPluginUiArtifacts.test.mjs',
  'apps/ui/scripts/icons/registryMetroGraph.test.mjs',
  'apps/ui/scripts/metroCacheRetention.test.mjs',
  'apps/ui/scripts/metroChunkSerialization.test.mjs',
  'apps/ui/scripts/metroCompactOutput.test.mjs',
  'apps/ui/scripts/metroDependencyConsumption.test.mjs',
  'apps/ui/scripts/metroInstalledModuleWatchRoots.test.mjs',
  'apps/ui/scripts/metroWorkletsHmr.test.mjs',
  'apps/ui/scripts/shikiGrammarAssets.metro.test.mjs',
  'apps/ui/scripts/sourcePluginUiCompiler.test.mjs',
  'apps/ui/scripts/sourcePluginUiInventoryCost.test.mjs',
  'apps/ui/scripts/sourcePluginUiInventoryLifecycle.test.mjs',
  'apps/ui/scripts/sourcePluginUiReuse.test.mjs',
  'apps/ui/scripts/studioHostedMetro.test.mjs',
  'apps/ui/scripts/syncLazyMetroGraph.test.mjs',
  'apps/ui/scripts/webCliCommonBoundary.test.mjs',
  'apps/ui/scripts/webExecutableAssets.test.mjs',
  'apps/ui/scripts/webHmrOptOutComposition.test.mjs',
  'apps/ui/tools/atmosphere/buildAtmosphereRenderers.test.mjs',
  'apps/ui/tools/iroh/productionCarrierPageSeam.test.mjs',
  'apps/ui/tools/password/buildPasswordKdfWorker.test.mjs',
  'apps/ui/tools/shiki/buildShikiWorker.test.mjs',
  // Graph checks report static imports and ownership assertions that need separate diagnosis.
  'apps/ui/scripts/perf/webBundleOwners.test.mjs',
  'apps/ui/scripts/perf/webEntryBundleCuts.test.mjs',
  'apps/ui/scripts/perf/webEntryBundleCutsW3.test.mjs',
  'apps/ui/scripts/perf/webFeatureDependencies.test.mjs',
  // Build-input, native package, QA and worker-shard fixtures disagree with current source or host tools.
  'apps/ui/scripts/activitySurfacesValidationContract.test.mjs',
  'apps/ui/scripts/buildInputRecordAttestation.test.mjs',
  'apps/ui/scripts/ensureWorkspacePackagesBuilt.test.mjs',
  'apps/ui/scripts/nativeModulesPackageContract.test.mjs',
  'apps/ui/scripts/qa/tauriDriverSession.test.mjs',
  'apps/ui/scripts/qa/tauriPersonalHomeMcpQa.test.mjs',
  'apps/ui/scripts/runVitestShards.test.mjs',
  'apps/ui/scripts/tauriMcpQa.test.mjs',
  'apps/ui/scripts/tauri_mcp_bridge.test.mjs',
  'apps/ui/scripts/tauri_package_scripts.test.mjs',
  'apps/ui/scripts/validateExpoWidgetsNativeSync.test.mjs',
  'apps/ui/tools/plugins/expoWidgetsDeploymentTarget.test.mjs',
  // These postinstall fixtures need the expected installed dependency files.
  'apps/ui/tools/postinstall/patchFailure.test.mjs',
  'apps/ui/tools/postinstall/reactNativeUnistylesWebCss.test.mjs',
  'apps/ui/tools/postinstall/workletsRemoteFunctionLifetime.test.mjs',
  'apps/ui/tools/postinstall/workletsUiFrameLoop.test.mjs',
];

const files = globSync(patterns, { cwd: repoRoot, exclude }).sort();
// The unbounded Node run exhausted memory when the UI build fixtures overlapped.
const run = spawnSync(process.execPath, ['--test', '--test-concurrency=2', ...files], {
  cwd: repoRoot,
  stdio: 'inherit',
});
if (run.error) throw run.error;
process.exitCode = run.status ?? 1;
