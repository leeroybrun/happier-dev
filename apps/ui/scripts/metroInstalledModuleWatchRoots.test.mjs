// @happier-test-preparation source
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, symlinkSync, rmSync, realpathSync, writeFileSync, unlinkSync, promises as fsPromises } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import test from 'node:test';
const require = createRequire(import.meta.url);
const uiRoot = path.resolve(import.meta.dirname, '..');
const { resolveInstalledModuleWatchRoots } = require('./metroInstalledModuleWatchRoots.cjs');
const { waitForMetroFileMap } = await import('./ensureWorkspacePackagesBuilt.mjs');

test('installed watch roots retain the selected generation without crawling retained generations', async () => {
  const fixture = realpathSync(mkdtempSync(path.join(tmpdir(), 'metro-generation-')));
  try {
    const generationStore = path.join(fixture, '.happier/deps/node_modules');
    const selected = path.join(generationStore, 'selected/node_modules');
    const retained = path.join(generationStore, 'retained/node_modules');
    const appModules = path.join(fixture, 'apps/ui/node_modules');
    const authored = path.join(fixture, 'packages/authored');
    for (const dir of [selected, retained, appModules, authored]) mkdirSync(dir, { recursive: true });
    for (const pkg of ['react', '@scope/dependency']) {
      const target = path.join(selected, pkg);
      const link = path.join(appModules, pkg);
      mkdirSync(target, { recursive: true });
      mkdirSync(path.dirname(link), { recursive: true });
      symlinkSync(target, link, 'junction');
    }
    symlinkSync(authored, path.join(appModules, 'authored'), 'junction');
    assert.deepEqual([...resolveInstalledModuleWatchRoots([appModules])], [selected]);
    const entry = path.join(selected, 'react/index.js');
    writeFileSync(entry, 'module.exports = {};');
    const config = await require('metro-config').getDefaultConfig(path.dirname(appModules));
    config.watchFolders = [...resolveInstalledModuleWatchRoots([appModules])];
    config.resolver.useWatchman = false;
    config.maxWorkers = 1;
    config.resetCache = true;
    config.fileMapCacheDirectory = path.join(fixture, 'cache');
    mkdirSync(config.fileMapCacheDirectory);
    config.reporter = { update() {} };
    const Graph = require('metro/private/node-haste/DependencyGraph').default;
    const graph = new Graph(config, { watch: true });
    try {
      await graph.ready();
      assert.equal(graph.doesFileExist(entry), true);
    } finally { await graph.end(); }
    // An ordinary, unlinked tree stays with the existing watch policy.
    assert.deepEqual([...resolveInstalledModuleWatchRoots([selected])], []);
  } finally { rmSync(fixture, { recursive: true, force: true }); }
});


test('Metro admits a newly generated locale bundle before its index is published', async () => {
  const fixture = realpathSync(mkdtempSync(path.join(tmpdir(), 'metro-locale-admission-')));
  try {
    const locales = path.join(fixture, 'apps/ui/.expo/hstack/locales');
    mkdirSync(locales, { recursive: true });
    const asset = path.join(locales, `${'b'.repeat(64)}.locale.bundle`);
    const config = await require('metro-config').getDefaultConfig(path.join(fixture, 'apps/ui'));
    config.projectRoot = path.join(fixture, 'apps/ui');
    config.watchFolders = [config.projectRoot];
    config.resolver.assetExts = [...config.resolver.assetExts, 'bundle'];
    config.resolver.useWatchman = false;
    config.watcher = { ...(config.watcher ?? {}), useWatchman: false };
    config.maxWorkers = 1;
    config.resetCache = true;
    config.fileMapCacheDirectory = path.join(fixture, 'cache');
    mkdirSync(config.fileMapCacheDirectory, { recursive: true });
    config.reporter = { update() {} };
    const Graph = require('metro/private/node-haste/DependencyGraph').default;
    const graph = new Graph(config, { watch: true });
    try {
      await graph.ready();
      const admission = waitForMetroFileMap({ graph, watcher: graph.getWatcher(), paths: [asset] });
      await fsPromises.writeFile(asset, 'module.exports = {};');
      await admission;
      assert.equal(graph.doesFileExist(asset), true);
    } finally { await graph.end(); }
  } finally { rmSync(fixture, { recursive: true, force: true }); }
});


test('CI Metro bundles a generated locale as an opaque asset', () => {
  const fixture = realpathSync(mkdtempSync(path.join(tmpdir(), 'metro-locale-bundle-')));
  const previousCi = process.env.CI;
  try {
    process.env.CI = '1';
    const origin = path.join(fixture, 'sources/text/localeAssets.generated.js');
    const moduleName = `../../.expo/hstack/locales/${'b'.repeat(64)}.locale.bundle`;
    const locale = path.resolve(path.dirname(origin), moduleName);
    mkdirSync(path.dirname(locale), { recursive: true });
    writeFileSync(locale, 'export default {};');
    const { resolver } = require(path.join(uiRoot, 'metro.config.js'));
    const { resolve } = require('metro-resolver');
    const resolved = resolver.resolveRequest({
      originModulePath: origin,
      assetExts: new Set(resolver.assetExts),
      sourceExts: resolver.sourceExts,
      resolveRequest: resolve,
      getPackageForModule: () => null,
      fileSystemLookup: file => existsSync(file) ? { exists: true, type: 'f', realPath: file } : { exists: false },
      resolveAsset: (dir, name, ext) => [path.join(dir, name + ext)].filter(existsSync),
    }, moduleName, 'web');
    assert.deepEqual(resolved, { type: 'assetFiles', filePaths: [locale] });
  } finally {
    if (previousCi === undefined) delete process.env.CI;
    else process.env.CI = previousCi;
    rmSync(fixture, { recursive: true, force: true });
  }
});

test('running and replacement Metro each serve the dependency generation they watch', async () => {
  const fixture = realpathSync(mkdtempSync(path.join(tmpdir(), 'metro-generation-replacement-')));
  const generationStore = path.join(fixture, '.happier/deps/node_modules');
  const generationA = path.join(generationStore, 'gA');
  const generationB = path.join(generationStore, 'gB');
  const rootModules = path.join(fixture, 'node_modules');
  const ui = path.join(fixture, 'apps/ui');
  const entry = path.join(ui, 'entry.js');
  const mathEntry = path.join(ui, 'math.js');
  const listsEntry = path.join(ui, 'lists.js');
  const configPath = path.resolve(uiRoot, 'metro.config.js');
  const runtimeRoot = path.dirname(require.resolve('metro-runtime/package.json'));
  const previousEnvironment = Object.fromEntries([
    'HAPPIER_UI_METRO_GENERATION_ROOT', 'HAPPIER_UI_METRO_NARROW_WATCH_FOLDERS', 'EXPO_NO_METRO_WORKSPACE_ROOT',
  ].map(name => [name, process.env[name]]));
  try {
    for (const generation of [generationA, generationB]) {
      mkdirSync(path.join(generation, 'node_modules/dep'), { recursive: true });
      mkdirSync(path.join(generation, 'apps/ui/node_modules'), { recursive: true });
      writeFileSync(path.join(generation, 'node_modules/dep/package.json'), '{"name":"dep","main":"index.js"}');
      writeFileSync(path.join(generation, 'node_modules/dep/index.js'), `module.exports = ${JSON.stringify(path.basename(generation))};\n`);
      const katex = path.join(generation, 'node_modules/katex');
      mkdirSync(path.join(katex, 'dist'), { recursive: true });
      writeFileSync(path.join(katex, 'package.json'), JSON.stringify({
        name: 'katex',
        main: './dist/katex.js',
        exports: {
          '.': { require: './dist/katex.js', import: './dist/katex.mjs' },
          './*': './*',
        },
      }));
      writeFileSync(path.join(katex, 'dist/katex.js'), 'module.exports = "katex-cjs";\n');
      writeFileSync(path.join(katex, 'dist/katex.mjs'), `export default "katex-${path.basename(generation)}";\n`);
      const reactNative = path.join(generation, 'node_modules/react-native');
      const lists = path.join(reactNative, 'node_modules/@react-native/virtualized-lists');
      mkdirSync(lists, { recursive: true });
      writeFileSync(path.join(reactNative, 'package.json'), '{"name":"react-native","main":"index.js"}');
      writeFileSync(path.join(reactNative, 'index.js'), 'module.exports = require("@react-native/virtualized-lists");');
      writeFileSync(path.join(lists, 'package.json'), '{"name":"@react-native/virtualized-lists","main":"index.js"}');
      writeFileSync(path.join(lists, 'index.js'), `module.exports = "lists-${path.basename(generation)}";`);
      const expo = path.join(generation, 'node_modules/expo');
      mkdirSync(path.join(expo, 'internal'), { recursive: true });
      writeFileSync(path.join(expo, 'package.json'), '{"name":"expo"}');
      writeFileSync(path.join(expo, 'internal/async-require-module.js'), `module.exports = "async-${path.basename(generation)}";\n`);
    }
    mkdirSync(rootModules, { recursive: true });
    mkdirSync(ui, { recursive: true });
    writeFileSync(entry, 'module.exports = require("dep");\n');
    writeFileSync(listsEntry, 'module.exports = require("react-native");');
    writeFileSync(mathEntry, 'import "katex";\nmodule.exports = require("katex");\n');
    const selectGeneration = generation => {
      for (const pkg of ['dep', 'katex', 'expo', 'react-native']) {
        const link = path.join(rootModules, pkg);
        rmSync(link, { force: true });
        symlinkSync(path.join(generation, 'node_modules', pkg), link, 'junction');
      }
    };
    const loadConfig = generation => {
      process.env.HAPPIER_UI_METRO_GENERATION_ROOT = generation;
      process.env.HAPPIER_UI_METRO_NARROW_WATCH_FOLDERS = '1';
      process.env.EXPO_NO_METRO_WORKSPACE_ROOT = '1';
      delete require.cache[require.resolve(configPath)];
      const configured = require(configPath);
      configured.projectRoot = ui;
      configured.watchFolders = [ui, runtimeRoot,
        ...configured.watchFolders.filter(folder => folder.startsWith(generation + path.sep))];
      configured.resolver.useWatchman = false;
      configured.watcher = { ...(configured.watcher ?? {}), useWatchman: false };
      configured.fileMapCacheDirectory = path.join(fixture, 'filemap');
      mkdirSync(configured.fileMapCacheDirectory, { recursive: true });
      configured.cacheStores = [];
      configured.maxWorkers = 1;
      configured.reporter = { update() {} };
      configured.serializer = { ...configured.serializer,
        getModulesRunBeforeMainModule: () => [], getPolyfills: () => [] };
      return configured;
    };
    const withMetro = async (generation, run) => {
      selectGeneration(generation);
      const configured = loadConfig(generation);
      const { default: Server } = require('metro/private/Server');
      const server = new Server(configured, { watch: true });
      try {
        return await run((entryFile, platform = 'web') => server.build({ ...Server.DEFAULT_BUNDLE_OPTIONS,
          entryFile, platform, dev: true, minify: false, lazy: false, runModule: false }), configured);
      } finally { await server.end(); }
    };
    // Expo resolves the async loader through Node from projectRoot, outside Metro's package resolver.
    const resolveAsyncLoader = config => createRequire(entry).resolve(config.transformer.asyncRequireModulePath);
    await withMetro(generationA, async (build, config) => {
      const before = await build(entry);
      assert.match(before.code, /gA/);
      assert.doesNotMatch(before.code, /gB/);

      // The original watcher is still serving while the checkout links advance.
      // Node's ambient checkout import is also outside these fixture watch roots.
      selectGeneration(generationB);
      assert.equal(resolveAsyncLoader(config), path.join(generationA, 'node_modules/expo/internal/async-require-module.js'));
      const lists = await build(listsEntry, 'ios');
      assert.match(lists.code, /lists-gA/);
      assert.doesNotMatch(lists.code, /lists-gB/);
      const pendingReplacement = await build(mathEntry);
      assert.match(pendingReplacement.code, /katex-gA/);
      assert.doesNotMatch(pendingReplacement.code, /katex-(gB|cjs)/);
    });
    await withMetro(generationB, async (build, config) => {
      assert.equal(resolveAsyncLoader(config), path.join(generationB, 'node_modules/expo/internal/async-require-module.js'));
      const after = await build(entry);
      assert.match(after.code, /gB/);
      assert.doesNotMatch(after.code, /gA/);
      const lists = await build(listsEntry, 'android');
      assert.match(lists.code, /lists-gB/);
      assert.doesNotMatch(lists.code, /lists-gA/);
      const math = await build(mathEntry);
      assert.match(math.code, /katex-gB/);
      assert.doesNotMatch(math.code, /katex-(gA|cjs)/);
    });
  } finally {
    for (const [name, value] of Object.entries(previousEnvironment)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    delete require.cache[require.resolve(configPath)];
    rmSync(fixture, { recursive: true, force: true });
  }
});


for (const race of [false, true]) test(`Metro excludes mutable package-manager state beside generation links (${race ? 'link replaced by file' : 'regular file'})`, async () => {
  const fixture = realpathSync(mkdtempSync(path.join(tmpdir(), 'metro-package-state-')));
  try {
    const modules = path.join(fixture, 'node_modules');
    const installed = path.join(fixture, '.happier/deps/node_modules/selected/node_modules');
    mkdirSync(path.join(installed, 'dependency'), { recursive: true });
    mkdirSync(modules);
    symlinkSync(path.join(installed, 'dependency'), path.join(modules, 'dependency'), 'junction');
    const source = path.join(installed, 'dependency/index.js');
    writeFileSync(source, 'module.exports = {};');
    const state = path.join(modules, '.pnpm-workspace-state-v1.json');
    writeFileSync(state, '{}');
    const readlink = fsPromises.readlink;
    if (race) {
      unlinkSync(state);
      symlinkSync(source, state);
      // Filesystem boundary: reproduce pnpm replacing its discovered link
      // with a regular state file before Metro's deferred readlink syscall.
      fsPromises.readlink = async (candidate, ...args) => {
        if (candidate === state) { unlinkSync(state); writeFileSync(state, '{}'); }
        return readlink(candidate, ...args);
      };
    }
    try {
      const config = await require('metro-config').getDefaultConfig(fixture);
      config.resolver.blockList = require('../metro.config.js').resolver.blockList;
      config.watchFolders = [fixture, ...resolveInstalledModuleWatchRoots([modules])];
      config.resolver.useWatchman = false;
      config.maxWorkers = 1;
      config.resetCache = true;
      config.fileMapCacheDirectory = path.join(fixture, 'cache');
      mkdirSync(config.fileMapCacheDirectory);
      config.reporter = { update() {} };
      const Graph = require('metro/private/node-haste/DependencyGraph').default;
      const graph = new Graph(config, { watch: false });
      try {
        await graph.ready();
        assert.equal(graph.doesFileExist(source), true);
        assert.equal(graph.doesFileExist(state), false,
          'mutable package-manager state must never enter Metro symlink/file processing');
      } finally { await graph.end(); }
    } finally { fsPromises.readlink = readlink; }
  } finally { rmSync(fixture, { recursive: true, force: true }); }
});

for (const source of ['checkout generation', 'pinned revision tree']) test(`a captured production bundle resolves import-only packages (${source})`, { skip: process.platform === 'win32' }, async () => {
  const fixture = realpathSync(mkdtempSync(path.join(tmpdir(), 'metro-captured-export-')));
  try {
    const sourceDir = path.join(fixture, 'source');
    const captureDir = path.join(fixture, 'capture');
    const { flipDependencyGeneration, resolveDependencyGenerationContainer } =
      await import('../../stack/scripts/utils/proc/dependency_generations.mjs');
    const { mountCapturedWorkspaceDependencies } =
      await import('../../../scripts/workspaces/buildInputConvergence.mjs');
    const genRoot = path.join(resolveDependencyGenerationContainer(sourceDir), 'g000000001-12345678');
    const packages = ['capture-import-only', '@fixture/scoped-import-only'];
    for (const name of packages) {
      const dependency = path.join(genRoot, 'node_modules', name);
      const packageDir = name.startsWith('@') ? path.join(genRoot, 'apps/server/node_modules', name) : dependency;
      mkdirSync(packageDir, { recursive: true });
      if (packageDir !== dependency) {
        const scope = path.dirname(dependency);
        mkdirSync(scope, { recursive: true });
        symlinkSync(path.relative(scope, packageDir), dependency, 'dir');
      }
      writeFileSync(path.join(packageDir, 'package.json'), JSON.stringify({
        name,
        type: 'module',
        exports: { '.': { import: './implementation.js' } },
      }));
      writeFileSync(path.join(packageDir, 'implementation.js'), `export default "captured-esm:${name}";\n`);
    }
    await flipDependencyGeneration(sourceDir, { genRoot, projects: [] });
    const captureSource = source === 'pinned revision tree' ? path.join(fixture, 'revision-tree') : sourceDir;
    if (captureSource !== sourceDir) {
      await mountCapturedWorkspaceDependencies({ sourceDir, captureDir: captureSource, workspaceDirs: [] });
    }
    await mountCapturedWorkspaceDependencies({ sourceDir: captureSource, captureDir, workspaceDirs: [] });

    const entry = path.join(captureDir, 'entry.js');
    writeFileSync(entry, packages.map(name => `import "${name}";\n`).join(''));
    const { default: Server } = require('metro/private/Server');
    const config = await require('metro-config').getDefaultConfig(captureDir);
    const installedRoots = resolveInstalledModuleWatchRoots([path.join(captureDir, 'node_modules')]);
    const runtimeRoot = path.dirname(require.resolve('metro-runtime/package.json'));
    config.watchFolders = [captureDir, ...installedRoots, runtimeRoot];
    config.transformer.asyncRequireModulePath = path.join(runtimeRoot, 'src/modules/asyncRequire.js');
    config.resolver.useWatchman = false;
    config.resolver.unstable_enablePackageExports = true;
    config.maxWorkers = 1;
    config.cacheStores = [];
    config.fileMapCacheDirectory = path.join(fixture, 'filemap');
    mkdirSync(config.fileMapCacheDirectory);
    config.reporter = { update() {} };
    config.serializer.getModulesRunBeforeMainModule = () => [];
    config.serializer.getPolyfills = () => [];
    const server = new Server(config, { watch: false });
    try {
      const bundle = await server.build({ ...Server.DEFAULT_BUNDLE_OPTIONS,
        entryFile: entry, platform: 'web', dev: false, minify: false, lazy: false });
      for (const name of packages) assert.ok(bundle.code.includes(`captured-esm:${name}`));
    } finally { await server.end(); }
  } finally { rmSync(fixture, { recursive: true, force: true }); }
});

test('non-watching Metro bundles the current locale map after its initial crawl and cached transform', async () => {
  const fixture = realpathSync(mkdtempSync(path.join(tmpdir(), 'metro-locale-late-')));
  const configPath = path.join(uiRoot, 'metro.config.js');
  const previousCi = process.env.CI;
  let server;
  try {
    process.env.CI = '1';
    const ui = path.join(fixture, 'apps/ui');
    const locales = path.join(ui, '.expo/hstack/locales');
    const text = path.join(ui, 'sources/text');
    mkdirSync(locales, { recursive: true });
    mkdirSync(text, { recursive: true });
    const before = path.join(locales, `${'a'.repeat(64)}.web.locale.bundle`);
    const after = path.join(locales, `${'b'.repeat(64)}.web.locale.bundle`);
    const intermediate = path.join(locales, `${'c'.repeat(64)}.web.locale.bundle`);
    writeFileSync(before, 'module.exports = { greeting: "before" };');
    const map = path.join(text, 'localeAssets.generated.web.js');
    const mapSource = asset => `module.exports = require(${JSON.stringify(path.relative(text, asset).replaceAll('\\', '/'))});`;
    writeFileSync(map, mapSource(before));
    const control = path.join(ui, 'control.js');
    writeFileSync(control, 'module.exports = require("./sources/text/localeAssets.generated.web.js");');
    const entry = path.join(ui, 'entry.js');
    writeFileSync(entry, 'module.exports = require("./sources/text/localeAssets.generated.web.js");');
    const registry = path.join(ui, 'registry.js');
    writeFileSync(registry, 'exports.registerAsset = asset => asset;');
    delete require.cache[require.resolve(configPath)];
    const config = await require('metro').loadConfig({ cwd: uiRoot, config: configPath });
    // The app middleware closes over the source config before Metro merges its defaults.
    require(configPath).projectRoot = ui;
    config.projectRoot = ui;
    config.watchFolders = [ui, path.dirname(require.resolve('metro-runtime/package.json'))];
    config.resolver.useWatchman = false;
    config.cacheStores = [new (require('metro-cache').FileStore)({ root: path.join(fixture, 'transforms') })];
    config.fileMapCacheDirectory = path.join(fixture, 'filemap');
    mkdirSync(config.fileMapCacheDirectory);
    config.maxWorkers = 1;
    config.reporter = { update() {} };
    config.transformer = { ...config.transformer, assetRegistryPath: registry, assetPlugins: [] };
    config.serializer = { ...config.serializer, getModulesRunBeforeMainModule: () => [], getPolyfills: () => [] };
    const { default: Server } = require('metro/private/Server');
    server = new Server(config, { watch: false });
    config.server.enhanceMiddleware(server.processRequest, server);
    const build = entryFile => server.build({ ...Server.DEFAULT_BUNDLE_OPTIONS,
      entryFile, platform: 'web', dev: false, minify: false, lazy: false });
    const initial = await build(control);
    assert.match(initial.code, new RegExp(path.basename(before).replaceAll('.', '\\.')));
    // Two real publications retire the cached map's generation under the
    // existing current + previous reader contract while CI has no watcher.
    const { publishLocaleMap } = await import('./prepareLocaleAssets.mjs');
    writeFileSync(intermediate, 'module.exports = { greeting: "intermediate" };');
    await publishLocaleMap({ uiPackageDir: ui, outputPath: map, contents: mapSource(intermediate) });
    writeFileSync(after, 'module.exports = { greeting: "after" };');
    await publishLocaleMap({ uiPackageDir: ui, outputPath: map, contents: mapSource(after) });
    assert.equal(existsSync(before), false, 'the owner retires the older cached generation');
    const graph = await server.getBundler().getBundler().getDependencyGraph();
    assert.equal(graph.doesFileExist(after), false, 'the CI crawl does not contain the new bundle');
    const result = await build(entry);
    assert.match(result.code, new RegExp(path.basename(after).replaceAll('.', '\\.')));
    assert.doesNotMatch(result.code, new RegExp(path.basename(before).replaceAll('.', '\\.')));
  } finally {
    await server?.end();
    if (previousCi === undefined) delete process.env.CI;
    else process.env.CI = previousCi;
    delete require.cache[require.resolve(configPath)];
    rmSync(fixture, { recursive: true, force: true });
  }
});
