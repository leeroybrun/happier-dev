import * as nodeModule from 'node:module';
import { once } from 'node:events';
import { existsSync, mkdirSync, openSync, realpathSync, rmSync, writeSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as workers from 'node:worker_threads';
import { SOURCE_REVISION_TREE_MARKER } from './sourceRuntimeDependencies.mjs';

function registerTsxWorkerTransforms(overrides) {
  // Repository source runtimes select synchronous Node hooks. Keep the
  // existing registration path on Node versions without those hooks.
  if (!nodeModule.registerHooks || !workers.postMessageToThread) return;
  const sourceRequire = nodeModule.createRequire(import.meta.url);
  const tsxEntry = pathToFileURL(sourceRequire.resolve('tsx/esm/api'));
  const tsxDist = new URL('../../', tsxEntry).href;
  // A capture can register again using the same installed tsx. Resolve its
  // native dependency from outside dist, where the existing hook redirects.
  const tsxRequire = nodeModule.createRequire(new URL('../package.json', tsxDist));
  const esbuildPath = tsxRequire.resolve('esbuild');
  const service = `happier.source-runtime.transform:${esbuildPath}`;
  const transformKey = Symbol.for(service);
  if (globalThis[transformKey]) return;
  if (!workers.isMainThread && !workers.getEnvironmentData(service)) {
    // A Worker can explicitly preload this loader under a non-Happier parent.
    // esbuild's one-shot synchronous path waits for its subprocess itself.
    overrides.set('ESBUILD_WORKER_THREADS', '0');
    return;
  }

  const esbuild = tsxRequire(esbuildPath);
  if (workers.isMainThread) {
    workers.setEnvironmentData(service, true);
    process.on('workerMessage', (message) => {
      if (message?.service !== service || !(message.port instanceof workers.MessagePort)) return;
      const port = message.port;
      port.on('message', async ({ source, options, reply, completion }) => {
        try {
          const result = await esbuild.transform(source, options);
          reply.postMessage({ result });
        } catch (error) {
          reply.postMessage({ error, errors: error?.errors, warnings: error?.warnings });
        } finally {
          if (completion) {
            Atomics.store(completion, 0, 1);
            Atomics.notify(completion, 0);
          }
          reply.close();
        }
      });
      port.unref();
    });
    globalThis[transformKey] = {
      version: esbuild.version,
      transform: esbuild.transform,
      transformSync(source, options) {
        const nodeOptions = process.env.NODE_OPTIONS;
        if (!nodeOptions) return esbuild.transformSync(source, options);
        // esbuild starts its private Worker synchronously with execArgv: [].
        // Exclude application preloads inherited through the environment too:
        // they can request another transform while this thread is blocked.
        delete process.env.NODE_OPTIONS;
        try {
          return esbuild.transformSync(source, options);
        } finally {
          process.env.NODE_OPTIONS = nodeOptions;
        }
      },
    };
  } else {
    // The parent owns the native transform service beyond any one Worker.
    globalThis[transformKey] = createWorkerTsxTransforms(service, esbuild.version);
  }

  // Only tsx consumes this process's source transform adapter.
  sourceRequire('./tsx-esbuild-proxy.cjs')(globalThis[transformKey]);
  const shim = new URL('./tsx-esbuild-proxy.cjs', import.meta.url).href;
  nodeModule.registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === 'esbuild' && context.parentURL?.startsWith(tsxDist)) {
        return { url: shim, format: 'commonjs', shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
  });
}

function createWorkerTsxTransforms(service, version) {
  let connection;
  function connect() {
    if (!connection) {
      const { port1: port, port2: owner } = new workers.MessageChannel();
      // Messages sent before the parent attaches are queued.
      const registered = workers.postMessageToThread(0, { service, port: owner }, [owner]);
      port.unref();
      connection = { port, registered };
    }
    return connection;
  }
  function unwrapTransform({ result, error, errors, warnings }) {
    if (error) throw Object.assign(error, { errors, warnings });
    return result;
  }
  return {
    version,
    transformSync(source, options) {
      const { port } = connect();
      const { port1: result, port2: reply } = new workers.MessageChannel();
      try {
        const completion = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT));
        port.postMessage({ source, options, reply, completion }, [reply]);
        // The source runtime starts and joins application Workers asynchronously,
        // so its main thread can serve this synchronous loader hook.
        Atomics.wait(completion, 0, 0);
        return unwrapTransform(workers.receiveMessageOnPort(result).message);
      } finally {
        result.close();
      }
    },
    async transform(source, options) {
      const { port, registered } = connect();
      await registered;
      const { port1: result, port2: reply } = new workers.MessageChannel();
      try {
        const response = once(result, 'message');
        port.postMessage({ source, options, reply }, [reply]);
        return unwrapTransform((await response)[0]);
      } finally {
        result.close();
      }
    },
  };
}

const repoDir = realpathSync(fileURLToPath(new URL('../../', import.meta.url)));
// Install the existing tooling pin before any workspace graph or TypeScript
// loader. This registration can be an inherited preload that runs before the
// Stack bootstrap; a later pin cannot replace syntax tsx already rejected.
let toolingPin;
const toolingPinOwner = new URL('../../apps/stack/bin/localToolingPackagePin.mjs', import.meta.url);
if (existsSync(toolingPinOwner)) {
  const { registerStackToolingPackagePin } = await import(toolingPinOwner.href);
  toolingPin = registerStackToolingPackagePin({ repoDir });
}
const { initialize, resolve } = await import('./sourceRuntimeEntries.mjs');
const entrypoint = process.argv[1] && existsSync(process.argv[1]) ? realpathSync(process.argv[1]) : null;
const cliDir = join(repoDir, 'apps', 'cli');
const isCliEntrypoint = ['src/index.ts', 'src/index.mjs', 'bin/happier.mjs', 'bin/happier-dev.mjs']
  .some(entry => entrypoint === join(cliDir, entry));
const isRevisionCli = isCliEntrypoint && existsSync(join(repoDir, SOURCE_REVISION_TREE_MARKER));
const isDaemonHostedCli = isCliEntrypoint && !isRevisionCli && (await import(
  new URL('../../apps/cli/src/cli/readStartedByArg.mjs', import.meta.url)
)).isDaemonHostedCliInvocation(process.argv.slice(2));
const isSessionHostCli = isCliEntrypoint && !isRevisionCli && process.argv[2] === 'session-host';
// Scope the index for long-lived hosts. Revision trees already own their
// cache directory and retirement, and mutable checkouts use ignored state.
const oneShot = process.env.HAPPIER_SOURCE_RUNTIME_ONE_SHOT === '1';
const useScopedCache = !oneShot && (isRevisionCli || isDaemonHostedCli);
// Plugin publication starts many isolated inspectors in one disposable tree.
// Only its owner supplies a directory retired with that publication.
let scopedCacheRoot = oneShot ? process.env.HAPPIER_SOURCE_RUNTIME_TRANSFORM_DIR || undefined : undefined;
if (useScopedCache) {
  const cacheRoot = isRevisionCli ? join(repoDir, '.happier-tsx-cache') : join(repoDir, '.happier', 'tsx-cache');
  try {
    mkdirSync(cacheRoot, { mode: 0o700, recursive: true });
    scopedCacheRoot = cacheRoot;
  } catch (error) {
    console.error(`[source-runtime] scoped tsx cache unavailable (${error?.code ?? 'mkdir_failed'})`);
  }
}
const cacheTransforms = scopedCacheRoot || (!oneShot && !useScopedCache && isCliEntrypoint);
if (cacheTransforms) delete process.env.TSX_DISABLE_CACHE;
else process.env.TSX_DISABLE_CACHE = '1';
let tsconfig = process.env.TSX_TSCONFIG_PATH || undefined;
if (!tsconfig && process.argv[1] && existsSync(process.argv[1])) {
  // Source entries belong to their package even when Stack or a test prebuild
  // launches them from another cwd. tsx remains the sole paths resolver.
  let directory = dirname(realpathSync(process.argv[1]));
  while (directory === repoDir || directory.startsWith(repoDir + sep)) {
    tsconfig = ['tsconfig.runtime.json', 'tsconfig.json'].map(name => join(directory, name)).find(existsSync);
    if (tsconfig) break;
    directory = dirname(directory);
  }
}
// tsx snapshots its config and os.tmpdir() when the hooks load. Limit the
// temporary directory override to that registration, keeping app temp IO local.
const overrides = new Map();
if (tsconfig) overrides.set('TSX_TSCONFIG_PATH', tsconfig);
// Even without a disk cache, tsx probes a parent socket in its cache directory.
// The tsx CLI and its child must agree on the parent socket directory.
// The ESM CLI reuses the temp path captured by the preloaded tsx API.
const tsxIpc = /[/\\]tsx[/\\]dist[/\\]cli\.[cm]js$/u.test(entrypoint)
  || process.execArgv.some(arg => arg.endsWith('/tsx/dist/loader.mjs'));
if (scopedCacheRoot || (!cacheTransforms && !tsxIpc)) {
  for (const key of ['TMPDIR', 'TMP', 'TEMP']) overrides.set(key, scopedCacheRoot || repoDir);
}
if (scopedCacheRoot) {
  // Reuse disk transforms without retaining completed payloads in the host.
  overrides.set('HAPPIER_TSX_FILE_CACHE_RELEASE_TRANSFORMS', '1');
}
registerTsxWorkerTransforms(overrides);
const inheritedEnvironment = new Map();
try {
  for (const [key, value] of overrides) {
    inheritedEnvironment.set(key, process.env[key]);
    process.env[key] = value;
  }
  // A capture can share its installed tsx with an inherited checkout preload.
  // Register explicitly: a cached side-effect import would leave this tree's
  // newly installed content pin above tsx, replacing transformed JS with TS.
  const { register: registerEsm } = await import('tsx/esm/api');
  registerEsm({ tsconfig });
  const { register: registerCjs } = await import('tsx/cjs/api');
  registerCjs();
} finally {
  for (const [key, value] of inheritedEnvironment) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

// Synchronous hooks run before asynchronous loaders. Register after tsx so
// workspace exports also win over its tsconfig paths and require(esm) graphs.
if (typeof nodeModule.registerHooks === 'function') {
  await initialize(repoDir);
  nodeModule.registerHooks({ resolve });
} else {
  nodeModule.register('./sourceRuntimeEntries.mjs', import.meta.url, { data: repoDir });
}
toolingPin?.registerResolution();

// Stack direct mode restarts its Home or daemon only for edits to files that process runs, and
// only the loader knows them. Workers do not see this process's entrypoint, so it hands them the
// list. Its Session host contributes to the same list. Agent commands that inherit it do not.
const loadedFilesKey = 'happier.source-runtime.loaded-files';
const loadedFiles = workers.isMainThread
  ? ((isDaemonHostedCli || isSessionHostCli || entrypoint?.startsWith(join(repoDir, 'apps', 'server', 'sources') + sep))
    && process.env.HAPPIER_SOURCE_RUNTIME_LOADED_FILES) || null
  : workers.getEnvironmentData(loadedFilesKey);
if (loadedFiles && nodeModule.registerHooks) {
  workers.setEnvironmentData(loadedFilesKey, loadedFiles);
  let list;
  nodeModule.registerHooks({
    load(url, context, nextLoad) {
      if (url.startsWith('file:') && !url.includes('/node_modules/')) {
        // No list makes the reload owner restart for every edit; an incomplete one would hide edits.
        try { writeSync(list ??= openSync(loadedFiles, 'a'), `${fileURLToPath(new URL(url))}\n`); }
        catch { rmSync(loadedFiles, { force: true }); }
      }
      return nextLoad(url, context);
    },
  });
}
