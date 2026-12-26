#!/usr/bin/env node
// Every tracked file that a script writes, with the script that writes it.
//   node scripts/landed/generated.mjs           write them all
//   node scripts/landed/generated.mjs --check   write them all, fail and name the files that were out of date
// Needs an installed checkout. The writers in one group run side by side; a later group reads what earlier ones wrote.
import { spawn, spawnSync } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const git = (...args) => spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 2 ** 30 }).stdout;
const website = 'apps/website/src/i18n/generated/';
const slices = () => git('ls-files', website + 'slices').split('\n')
  .filter(path => path.endsWith('.json') && !path.endsWith('/_routes.json')).map(path => path.slice((website + 'slices/').length));

const autoApproved = `import { writeFileSync } from 'node:fs';
import { projectCatalogMetadata } from './packages/plugin-sdk/scripts/projectCatalogMetadata.mjs';
for (const [file, text] of (await projectCatalogMetadata({ repoRoot: process.cwd() })).outputs) writeFileSync(file, text);`;

export const generators = [
  [
    { run: ['packages/protocol/scripts/generate-embedded-feature-policies.mjs'], writes: [] }, // ignored by Git, read by the others
  ],
  [
    { run: ['packages/protocol/scripts/generate-exports.mjs', '--write'],
      writes: ['packages/protocol/package.json', 'packages/protocol/src/plugins/ui/hostProvidedProtocol'] },
    { run: ['packages/protocol/scripts/generateActionSpecFamilies.mjs'],
      writes: ['packages/protocol/src/actions/actionSpecFamilies', 'packages/protocol/src/actions/actionRpcRegistrations.generated.ts'] },
    { run: ['packages/protocol/scripts/generate-artifact-html-guest.mjs'], writes: ['packages/protocol/src/artifacts/artifactHtmlGuest.generated.json'] },
    { run: ['apps/server/scripts/schemaSync.ts', '--quiet'],
      writes: ['apps/server/prisma/sqlite/schema.prisma', 'apps/server/prisma/mysql/schema.prisma', 'apps/server/sources/storage/enums.generated.ts'] },
    { run: ['packages/plugins/pi/scripts/generateNativeProviderAuthEnv.mjs'], writes: ['packages/plugins/pi/src/agent/auth/nativeProviderAuthEnv.generated.ts'] },
    { run: ['packages/embed/scripts/generateThemeTokenIds.mjs', '--write'], writes: ['packages/embed/src/themeTokenIds.ts'] },
    { run: ['apps/ui/tools/pdfjs/buildPdfjsWebViewBundle.mjs'], writes: ['apps/ui/sources/components/ui/media/pdf/pdfjsWebViewBundle.generated.ts'] },
    { run: ['apps/server/scripts/generatePublicProfileFontCoverage.mjs'],
      writes: ['apps/server/sources/app/account/profile/render/publicProfileFontCoverage.generated.ts'] },
  ],
  [
    { run: ['apps/cli/scripts/build-owned/generateBundledPluginEntries.ts', '--root', '.', '--mode', 'write'],
      env: { HAPPIER_WORKSPACE_BUNDLE_PUBLICATION_MODE: 'artifact', HAPPIER_BUNDLED_PLUGIN_INSPECTORS: String(Math.min(4, Math.ceil(availableParallelism() / 4))) },
      writes: ['apps/cli/assets/bundled-plugin-manifests/', 'apps/cli/src/plugins/projection/registry/sources/generatedBundled',
        'apps/ui/sources/agents/registry/generated', 'apps/ui/sources/voice/registry/generated', 'apps/ui/sources/text/bundledPluginTranslation',
        'packages/agents/src/generated/', 'packages/protocol/src/agents/generated/', 'packages/protocol/src/agents/codex/nativeHomePolicy.ts',
        'packages/protocol/src/connect/generatedBuiltInLegacyConnectedAccountCompatibility.ts', 'packages/protocol/src/generated/',
        'packages/protocol/src/voice/settings/generatedBundledVoiceSelectionOptions.ts'] },
  ],
  [
    { run: ['--input-type=module', '--eval', autoApproved], name: 'autoApprovedNames', writes: ['packages/protocol/src/tools/autoApprovedNames.generated.ts'] },
    { run: ['packages/plugin-sdk/scripts/generateActionTypeMap.mjs', '--write'],
      writes: ['packages/protocol/src/actions/clientRoutedActionIds.generated.ts', 'packages/plugin-sdk/src/actions/actionTypeMap.generated.ts', 'packages/plugin-sdk/src/actions/dtos/'] },
    { run: ['packages/plugin-sdk/scripts/apiSurfaceCli.mjs', '--write-source-projections'],
      writes: ['packages/plugin-sdk/API.md', 'packages/plugin-sdk/src/index.browser.ts'] },
    { run: ['packages/plugin-sdk/scripts/generatePublicToolchainCompatibility.mjs', '--write-source-output'],
      writes: ['packages/plugin-sdk/src/ui/build/publicToolchainCompatibility.generated.ts'] },
    { run: ['packages/sdk/scripts/generateActions.ts', '--write'], writes: ['packages/sdk/src/actions/generated.ts'] },
    { run: ['apps/ui/scripts/generateEmbedPlaceholderTheme.mjs', '--write'], writes: ['packages/embed/src/placeholderTheme.ts'] },
    { run: ['apps/ui/scripts/generateSettingsDiscoveryEnglish.ts', '--write'],
      writes: ['packages/protocol/src/actions/settings/settingsDiscoveryEnglish.generated.ts'] },
    { run: ['apps/ui/scripts/generateArtifactReadOnlyViewerLoaders.mjs'], writes: ['apps/ui/sources/components/artifacts/artifactReadOnlyViewer'] },
    { run: ['apps/website/scripts/generate-plugin-manifest-schema.mjs'], writes: ['apps/website/public/schemas/plugin-manifest-v2.json'] },
    { run: ['apps/website/scripts/i18n-dump-route-meta.mjs', '--write-locales'], writes: [website + 'routeMeta.en.json', 'apps/website/src/data/routeMetaI18n.ts'] },
    { run: () => ['apps/website/scripts/i18n-slice-overlays.mjs', '--refresh-content', ...slices()], writes: [website + 'slices/'] },
    { run: ['apps/website/scripts/generate-workflow-starters.mjs'], writes: ['apps/website/src/r11/generated/workflow-starter'] },
  ],
  [
    { run: ['apps/website/scripts/i18n-extract.mjs'], writes: [website + 'en.json', website + 'dnt.json'] },
    { run: ['apps/website/scripts/generate-actions-catalog.mjs'],
      writes: ['apps/website/src/r11/generated/actions-catalog', 'apps/website/src/r11/generated/bundled-plugins.ts'] },
  ],
];

const owned = generators.flat().flatMap(({ writes }) => writes);

/** Whether only a script writes this file. People also edit the package list and the website's texts by hand. */
export const madeByScript = path => owned.some(start => path.startsWith(start))
  && !/\/package\.json$|^apps\/website\/src\/(?:i18n|data)\//u.test(path);

const nameOf = ({ name, run }) => name ?? (typeof run === 'function' ? run() : run)[0].split('/').at(-1);

/** Runs the writers, or only the first groups. Returns the generated files that changed and the writers that failed. */
export async function writeGenerated({ log = () => {}, groups = generators.length } = {}) {
  const failed = [];
  const write = generator => new Promise(done => {
    const started = Date.now();
    const name = nameOf(generator);
    const run = typeof generator.run === 'function' ? generator.run() : generator.run;
    const child = spawn(process.execPath, ['--conditions=happier-source',
      '--import', resolve(root, 'packages/cli-common/registerSourceRuntime.mjs'), ...run],
    // Through the environment, because a writer's own child processes need the memory too.
    { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=8192', ...generator.env } });
    let output = '';
    for (const stream of [child.stderr, child.stdout]) stream.setEncoding('utf8').on('data', text => { output += text; });
    child.on('error', error => { output += error; });
    child.on('close', (code, signal) => {
      const lines = output.split('\n').map(line => line.trim()).filter(Boolean);
      if (code !== 0) failed.push({ name, writes: generator.writes, reason: (signal ?? lines.find(line => /Error\b|stale|failed|"failures":\[\{/u.test(line)) ?? lines.at(-1) ?? `exit ${code}`).slice(-400) });
      log(`${code === 0 ? 'ok    ' : 'FAILED'} ${((Date.now() - started) / 1000).toFixed(1)} s  ${name}`);
      done();
    });
  });
  for (const group of generators.slice(0, groups)) await Promise.all(group.map(write));
  const changed = git('status', '--porcelain', '--untracked-files=all', '--no-renames', '-z').split('\0').filter(Boolean).map(row => row.slice(3));
  return { failed, changed: changed.filter(path => owned.some(start => path.startsWith(start))) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { failed, changed } = await writeGenerated({ log: line => console.error(line) });
  for (const path of changed) console.log(`changed: ${path}`);
  for (const { name, reason } of failed) console.error(`${name}: ${reason}`);
  if (failed.length || (process.argv.includes('--check') && changed.length)) process.exitCode = 1;
}
