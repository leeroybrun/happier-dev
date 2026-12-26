import { createHash } from 'node:crypto';
import { join } from 'node:path';

export const IROH_NATIVE_ROOT = 'packages/iroh-native';
export const PROCESS_CUSTODY_ROOT = 'apps/cli/native/processcustody';

const irohBuildInputs = [
  'rust-toolchain.toml',
  'scripts/build-node-addon.mjs',
  'scripts/ensure-rust-toolchain.mjs',
];

export function isIrohNativeBuildInput(path) {
  return path.startsWith(`${IROH_NATIVE_ROOT}/rust/`)
    || irohBuildInputs.some(input => path === `${IROH_NATIVE_ROOT}/${input}`);
}

export const daemonNativeWatchPaths = [
  PROCESS_CUSTODY_ROOT,
  `${IROH_NATIVE_ROOT}/rust`,
  ...irohBuildInputs.map(path => `${IROH_NATIVE_ROOT}/${path}`),
  'apps/cli/scripts/prepareNativeCustody.ts',
  'apps/stack/scripts/runtime/launch/directSourceRuntime.mjs',
  'packages/cli-common/src/componentArtifacts/prepareProcessCustodyRuntime.ts',
  'packages/cli-common/src/componentArtifacts/stageProcessCustodyRuntime.ts',
];

export function isDaemonNativeBuildInput(path) {
  return daemonNativeWatchPaths.some(input => path === input || path.startsWith(`${input}/`));
}

export function sourceRuntimeIrohInputDigest(inputDigests) {
  const inputs = Object.entries(inputDigests).filter(([path]) => isIrohNativeBuildInput(path))
    .sort(([a], [b]) => a.localeCompare(b));
  return createHash('sha256').update(JSON.stringify([process.platform, process.arch, inputs])).digest('hex');
}

export function sourceRuntimeCargoTarget(bundleRoot, irohInputDigest) {
  return join(bundleRoot, 'iroh-cargo-target', 'source-runtime', irohInputDigest);
}
