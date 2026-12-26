import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import v8 from 'node:v8';
import vm from 'node:vm';

import * as esbuild from 'esbuild';
import { afterEach, describe, expect, it, vi } from 'vitest';

const REPO_ROOT = resolve(__dirname, '../../../..');
const CLI_TSCONFIG = join(REPO_ROOT, 'apps/cli/tsconfig.json');

async function triggerGc(): Promise<void> {
  // Per ECMA-262 ClearKeptObjects, objects passed to `new WeakRef()` stay in V8's
  // KeepDuringJob set until the current turn finishes; yield a macrotask first.
  v8.setFlagsFromString('--expose_gc');
  const gc = vm.runInNewContext('gc') as () => void;
  for (let i = 0; i < 3; i += 1) {
    await new Promise<void>((resolveImmediate) => setImmediate(resolveImmediate));
    gc();
  }
}

async function analyzeStaticGraph(entryRelPath: string): Promise<Readonly<{
  staticModules: ReadonlySet<string>;
  staticBytes: number;
  directStaticImports: (sourceRelPath: string) => readonly string[];
}>> {
  const result = await esbuild.build({
    entryPoints: [join(REPO_ROOT, entryRelPath)],
    absWorkingDir: REPO_ROOT,
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
    metafile: true,
    conditions: ['happier-source'],
    tsconfig: CLI_TSCONFIG,
    packages: 'external',
    logLevel: 'silent',
  });
  const inputs = result.metafile!.inputs;
  const entryKey = Object.keys(inputs).find((key) => key.endsWith(entryRelPath));
  if (!entryKey) throw new Error(`Entry not found in metafile: ${entryRelPath}`);
  const adj = new Map<string, string[]>();
  for (const [key, info] of Object.entries(inputs)) {
    adj.set(
      key,
      (info.imports ?? [])
        .filter((imp) => imp.kind !== 'dynamic-import' && Object.hasOwn(inputs, imp.path))
        .map((imp) => imp.path),
    );
  }
  const visited = new Set<string>([entryKey]);
  const queue = [entryKey];
  let staticBytes = 0;
  while (queue.length > 0) {
    const current = queue.shift()!;
    staticBytes += inputs[current]?.bytes ?? 0;
    for (const next of adj.get(current) ?? []) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  return {
    staticModules: visited,
    staticBytes,
    directStaticImports: (sourceRelPath: string) => adj.get(sourceRelPath) ?? [],
  };
}

describe('W27-I daemon & sandbox lightness cost contracts', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    vi.restoreAllMocks();
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('severs heavy on-demand trees from daemon controlServer.ts static boot graph', async () => {
    const graph = await analyzeStaticGraph('apps/cli/src/daemon/controlServer.ts');
    const forbiddenStaticModules = [
      'apps/cli/src/session/replay/continueWithReplay.ts',
      'apps/cli/src/plugins/daemon/currentCatalog.ts',
      'apps/cli/src/session/services/sessionTeamCredentialLaunch.ts',
      'apps/cli/src/agent/runtime/registry/engineRegistry.ts',
      'apps/cli/src/agent/executionRuns/profiles/intentRegistry.ts',
    ];
    for (const mod of forbiddenStaticModules) {
      expect(graph.staticModules.has(mod), `controlServer.ts must not statically import ${mod}`).toBe(false);
    }
    const controlServerDirect = graph.directStaticImports('apps/cli/src/daemon/controlServer.ts');
    expect(
      controlServerDirect.some((p) => p.includes('actionSpecs')),
      'controlServer.ts must not statically import @happier-dev/protocol/actions/actionSpecs',
    ).toBe(false);
    // Baseline on HEAD: 1,422 static modules (13,993 KB).
    expect(graph.staticModules.size).toBeLessThan(1_150);
  }, 30_000);

  it('severs heavy on-demand subtrees from startDaemon.ts clean hubs', async () => {
    const graph = await analyzeStaticGraph('apps/cli/src/daemon/startDaemon.ts');
    const forbiddenStaticModules = [
      // Severed via resolveTrackedSessionTerminalPresentation.ts
      'apps/cli/src/agent/runtime/registry/engineRegistry.ts',
      // Severed via sessionLifecycleActions.ts + controlServer.ts
      'apps/cli/src/session/actions/lifecycle/createContinueWithReplayLifecycleActionHandler.ts',
      'apps/cli/src/session/actions/lifecycle/createForkSessionLifecycleActionHandler.ts',
      'apps/cli/src/session/replay/continueWithReplay.ts',
      // Severed via updateReviewPolicy.ts -> projectConnectedAccountPurpose.ts
      'apps/cli/src/plugins/runtime/invocation/services/factory.ts',
      // The provider connection transport only needs the pool's typed refusal.
      'apps/cli/src/daemon/connectedServices/resolveConnectedServiceAuthForSpawn.ts',
      // Severed via createDaemonUsageLimitRecoveryMutationCustody.ts
      'apps/cli/src/api/session/client/transport/mutations/createDaemonSessionClientDurableMutationOutbox.ts',
      // Severed via rpc/handlers/storage.ts
      'apps/cli/src/daemon/actionOperations/createHostActionOperationRuntime.ts',
      // Severed via ensureDaemonStartupOwnership.ts
      'apps/cli/src/daemon/service/cli.ts',
      // Severed via pathChangePreparer.ts + developmentCandidateMaterializer.ts
      'apps/cli/src/plugins/authoring/toolchain.ts',
    ];
    for (const mod of forbiddenStaticModules) {
      expect(graph.staticModules.has(mod), `startDaemon.ts must not statically reach ${mod}`).toBe(false);
    }
    // Baseline on HEAD: 2,284 static modules (22,583 KB).
    expect(graph.staticModules.size).toBeLessThan(2_000);
  }, 30_000);

  it('keeps locators.ts free of packagedRuntime/resolvePackagedRuntimeEntrypoint eager barrel', async () => {
    const source = readFileSync(
      join(REPO_ROOT, 'apps/cli/src/plugins/projection/registry/builtIn/locators.ts'),
      'utf8',
    );
    expect(source).not.toContain("@/packagedRuntime/resolvePackagedRuntimeEntrypoint'");
    expect(source).toContain("@/packagedRuntime/firstPartySourceRuntime'");
  });

  it('avoids repeated package.json disk reads and retires superseded narrow bundled-plugin selections on full load', async () => {
    vi.resetModules();
    let packageJsonReads = 0;
    vi.doMock('node:fs', async () => {
      const actual = await vi.importActual<typeof import('node:fs')>('node:fs');
      return {
        ...actual,
        readFileSync: ((...args: Parameters<typeof actual.readFileSync>) => {
          if (String(args[0]).endsWith('/package.json')) {
            packageJsonReads += 1;
          }
          return actual.readFileSync(...args);
        }) as typeof actual.readFileSync,
      };
    });

    const { loadCurrentBundledPluginLocatorResult } = await import(
      '@/plugins/projection/registry/builtIn/locators'
    );

    // Isolate subset locals inside a separate frame so the async test frame retains no strong refs.
    const loadSubsetWeakRefs = (): WeakRef<object>[] => {
      const pluginIdsList = ['claude', 'codex', 'gemini', 'cursor', 'triage'];
      return pluginIdsList.map((pluginId) => {
        const subset = loadCurrentBundledPluginLocatorResult({ pluginIds: [pluginId] });
        return new WeakRef(subset.loadedPlugins);
      });
    };
    const weakRefs = loadSubsetWeakRefs();

    // BEFORE: 5 synchronous readFileSync + JSON.parse calls (one per subset).
    // AFTER: 1 cached read for the immutable runtime package.json.
    expect(packageJsonReads).toBe(1);

    // Trigger full bundled admission; superseded narrow selections must be released for GC.
    const full = loadCurrentBundledPluginLocatorResult();
    expect(full.loadedPlugins.length).toBeGreaterThan(0);

    await triggerGc();
    const stillPinned = weakRefs.filter((ref) => ref.deref() !== undefined).length;
    // BEFORE: all 5 narrow selections remain pinned forever in dead admittedBundledSelections.
    expect(stillPinned).toBe(0);
    vi.doUnmock('node:fs');
  }, 30_000);

  it('does not permanently pin multi-MB session-holder native binaries in daemon RAM after GC', async () => {
    vi.resetModules();
    const dir = mkdtempSync(join(tmpdir(), 'happier-w27i-holder-'));
    tempDirs.push(dir);
    const holderPath = join(dir, 'happier-session-holder');
    const helperPath = join(dir, 'happier-process-custody');
    writeFileSync(holderPath, Buffer.alloc(512 * 1024, 0x41));
    writeFileSync(helperPath, Buffer.alloc(256 * 1024, 0x42));

    vi.doMock('@happier-dev/iroh-native/node', () => ({
      resolveSessionTargetHolderExecutablePath: () => holderPath,
    }));
    vi.doMock('@/subprocess/supervision/processCustody', () => ({
      resolveProcessCustodyTargetExecutable: () => helperPath,
    }));

    const { readSessionTargetHolderArtifacts } = await import(
      '@/subprocess/supervision/sessionHolderTargetArtifacts'
    );

    const loadOnceAndRelease = async () => {
      const artifacts = await readSessionTargetHolderArtifacts({
        os: 'linux',
        arch: 'x64',
        home: '/home/sandbox',
      });
      expect(artifacts.holder.bytes.byteLength).toBe(512 * 1024);
      expect(artifacts.helper.bytes.byteLength).toBe(256 * 1024);
      return {
        expectedSha256: artifacts.holder.sha256,
        holderBytesRef: new WeakRef(artifacts.holder.bytes),
        helperBytesRef: new WeakRef(artifacts.helper.bytes),
      };
    };

    const { expectedSha256, holderBytesRef, helperBytesRef } = await loadOnceAndRelease();

    await triggerGc();
    // BEFORE: statArtifactCache holds strong Buffer references forever.
    // AFTER: WeakRef allows GC to reclaim native binary buffers at idle.
    expect(holderBytesRef.deref()).toBeUndefined();
    expect(helperBytesRef.deref()).toBeUndefined();

    // Subsequent call still produces exact matching bytes and sha256.
    const reloaded = await readSessionTargetHolderArtifacts({
      os: 'linux',
      arch: 'x64',
      home: '/home/sandbox',
    });
    expect(reloaded.holder.sha256).toBe(expectedSha256);
    expect(reloaded.holder.bytes.byteLength).toBe(512 * 1024);
  });

  it('skips loading daemon/service/cli during background-service startup ownership checks', async () => {
    vi.resetModules();
    let serviceCliImported = 0;
    vi.doMock('@/daemon/ownership/evaluateCurrentDaemonOwner', () => ({
      evaluateCurrentDaemonOwner: vi.fn(async () => ({ kind: 'none' })),
    }));
    vi.doMock('@/daemon/ownership/resolveDaemonTakeoverDecision', () => ({
      buildDaemonTakeoverNotice: vi.fn(),
      readStartingServiceTargetModeFromEnv: vi.fn(() => 'default-following'),
      resolveDaemonTakeoverDecision: vi.fn(() => ({ kind: 'proceed' })),
    }));
    vi.doMock('@/daemon/service/cli', () => {
      serviceCliImported += 1;
      return {
        resolveDaemonServiceCliRuntimeFromEnv: vi.fn(() => {
          throw new Error('service cli should not load for background-service startup');
        }),
      };
    });

    const { ensureDaemonStartupOwnership } = await import(
      '@/daemon/startup/ensureDaemonStartupOwnership'
    );
    const outcome = await ensureDaemonStartupOwnership({
      takeoverRequested: false,
      startupSource: 'background-service',
      runtimeId: 'rt-test',
    });
    expect(outcome).toEqual({ action: 'continue' });
    expect(serviceCliImported).toBe(0);
  });

  it('bounds Logger.debugLargeJson array traversal to maxArrayLength and avoids redundant flushSync prune storms', async () => {
    vi.resetModules();
    const dir = mkdtempSync(join(tmpdir(), 'happier-w27i-logger-'));
    tempDirs.push(dir);
    const prevDebug = process.env.DEBUG;
    process.env.DEBUG = '1';

    let pruneCalls = 0;
    vi.doMock('@/utils/logs/pruneLogs', () => ({
      pruneLogs: vi.fn(async () => {
        pruneCalls += 1;
        return { pruned: 0, freedBytes: 0, oldestRemainingAtMs: null, failures: [] };
      }),
    }));

    try {
      const { Logger } = await import('@/ui/logger');
      const logPath = join(dir, 'test.log');
      const logger = new Logger({ logFilePath: logPath, pruneCurrentProcessLogs: true });

      // 1. debugLargeJson must slice BEFORE recursively mapping array items.
      let elementReads = 0;
      const hugeArray = Array.from({ length: 5_000 }, (_, i) => i);
      const trackedArray = new Proxy(hugeArray, {
        get(target, prop, receiver) {
          if (typeof prop === 'string' && /^\d+$/.test(prop)) {
            elementReads += 1;
          }
          return Reflect.get(target, prop, receiver);
        },
      });
      logger.debugLargeJson('huge payload', trackedArray, 50, 10);
      // BEFORE: 5,000 element reads (.map().slice(0, 10)).
      // AFTER: <= 10 element reads (.slice(0, 10).map()).
      expect(elementReads).toBeLessThanOrEqual(10);

      // 2. Calling flushSync() 10 times must not launch 10 redundant prune sweeps.
      await new Promise((r) => setTimeout(r, 20));
      const pruneCallsBeforeBurst = pruneCalls;
      logger.flushSync();
      for (let i = 0; i < 9; i += 1) {
        logger.flushSync();
      }
      await new Promise((r) => setTimeout(r, 20));
      // BEFORE: 10 additional pruneLogs calls (1 per flushSync).
      // AFTER: at most 1 post-write prune for the newly flushed log file, 0 for no-op flushSyncs.
      expect(pruneCalls - pruneCallsBeforeBurst).toBeLessThanOrEqual(1);
    } finally {
      if (prevDebug === undefined) delete process.env.DEBUG;
      else process.env.DEBUG = prevDebug;
    }
  });
});
