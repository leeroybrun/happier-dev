import { createRequire } from 'node:module';
import { resolve } from 'node:path';

/** Prepare a headless build with the installed Expo SDK's platform resolver and file map. */
export async function prepareExpoMetro(uiDir, { isExporting } = { isExporting: true }) {
  const projectRequire = createRequire(resolve(uiDir, 'package.json'));
  const sdkRequire = createRequire(projectRequire.resolve('expo/package.json'));
  const { getConfig } = sdkRequire('@expo/config');
  const { loadMetroConfigAsync } = sdkRequire('@expo/cli/build/src/start/server/metro/instantiateMetro.js');
  const { replaceMetroFileMap } = sdkRequire('@expo/cli/build/src/start/server/metro/createFileMap-fork.js');
  const { runMetro } = projectRequire('metro');
  const { exp } = getConfig(uiDir, { skipSDKVersionRequirement: true });
  let metro;
  const { config } = await loadMetroConfigAsync(uiDir, {}, {
    exp, isExporting, getMetroBundler: () => metro.getBundler().getBundler(),
  });
  return {
    config,
    async start() {
      await replaceMetroFileMap(async () => {
        metro = await runMetro(config, { watch: false, waitForBundler: true });
        return { metro };
      });
      return metro;
    },
  };
}
