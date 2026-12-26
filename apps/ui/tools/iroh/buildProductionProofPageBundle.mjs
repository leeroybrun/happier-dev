// The Metro-owned build for the loaded browser Iroh proof page (Lane 06 A7.3).
//
// The A7.2 proof page is bundled with esbuild, which is sufficient only because
// it imports two leaf modules. The A7.3 page has to import the PRODUCTION
// owners — the browser Home carrier runtime, `serverFetch`, and the Socket.IO
// transport — and those reach `react-native`, `@/...`, `@happier-dev/*` source
// exports, and the web platform shims. Reproducing that resolution in esbuild
// would be a second bundler config for the app graph, so this delegates to the
// canonical owner instead: Expo's production export config loader, which
// combines `apps/ui/metro.config.js` with the SDK's platform resolver.
//
// Nothing here configures resolution. If a module resolves differently for this
// page than for a production web build, that is a Metro config fact, not a
// proof-local one — which is the entire point.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { prepareExpoMetro } from '../../scripts/prepareExpoMetro.mjs';

const toolsIrohDir = dirname(fileURLToPath(import.meta.url));
const uiDir = resolve(toolsIrohDir, '..', '..');
const require = createRequire(import.meta.url);
export const PRODUCTION_PROOF_PAGE_METRO_CONFIG = resolve(uiDir, 'metro.config.js');

function readSourceMapSources(map) {
  return map.sections ? map.sections.flatMap(({ map: section }) => readSourceMapSources(section)) : map.sources ?? [];
}

/**
 * The proof page is built the way the app's own web release is built.
 *
 * `dev: false` and `minify: true` are the production web configuration, and the
 * point of this page is that the production owners are reached exactly as a
 * production web export reaches them. It is also the difference between a page
 * Chromium can load and one it cannot: unminified, this graph is ~94 MB of
 * script the browser has to parse before a single observation can be made.
 *
 * A caller may still pass `minify: false` — the source-map contract below is
 * decided by the build owner's options, not by how the code was compressed.
 */
export async function buildProductionProofPageBundle({
  entryFile,
  outFile,
  dev = false,
  minify = true,
}) {
  const bundleOutput = require('metro/private/shared/output/bundle');
  const { config, start } = await prepareExpoMetro(uiDir, { isExporting: true });
  const sourceMapFile = `${outFile}.map`;
  const server = await start();
  try {
    const bundle = await bundleOutput.build(server, {
      entryFile, platform: 'web', dev, minify,
      createModuleIdFactory: config.serializer.createModuleIdFactory,
      inlineSourceMap: false,
      sourceMapUrl: `${basename(outFile)}.map`,
    });
    await bundleOutput.save(bundle, { bundleOutput: outFile, sourcemapOutput: sourceMapFile }, () => {});
  } finally {
    await server.end();
  }

  const graphFiles = readSourceMapSources(JSON.parse(readFileSync(sourceMapFile, 'utf8')));
  return {
    bundleFile: outFile,
    sourceMapFile,
    graphFiles: graphFiles.map((file) => resolve(uiDir, file)),
  };
}
