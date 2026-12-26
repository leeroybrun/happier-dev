import { projectActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import * as filesystemBoundary from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { isPidAlive, waitForProcessExit } from '@/testkit/process/spawn';

import type {
    ExecService,
    PluginProcessHandle,
    PluginProcessResult,
} from '@happier-dev/plugin-sdk/exec';
import type { ManagedServiceNativeObservationV1 } from '@happier-dev/plugin-sdk/managed-services';
import { PluginError } from '@happier-dev/plugin-sdk';
import { LocalServiceEstablishmentFailureV1Schema } from '@happier-dev/protocol/local/services/launcher/v1';

import {
    createManagedServiceProcessSupervisorHost as createProductionManagedServiceProcessSupervisorHost,
} from './managedProcessSupervisor';
import { retainManagedServiceDiagnostic } from './managedProcessSupervisor';
import { normalizeManagedServiceSpec } from './managedServiceSpecNormalization';
import type {
    ManagedServiceDiagnosticRetention,
    ManagedServiceProcessHealthCheck,
    ManagedServiceProcessHandle,
    ManagedServiceProcessSnapshot,
    ManagedServiceProcessSpec,
} from './managedProcessSupervisor';
import type { ManagedServiceProcessDurabilityOwner } from './managedServiceDurability';
import { createManagedServiceDurabilityOwner } from './managedServiceDurability';
import { associateSupervisedPluginProcessHandleForHost } from '../../exec/processSupervisor';
import * as processTree from '@/processes/terminate/terminateProcessTree';
import * as localServiceScan from '@/daemon/local/services/inventory/platform/scan';
import { withTempDir } from '@/testkit/fs/tempDir';
import { createManagedServicesOwner } from './managedServicesOwner';
import { createLocalServiceActionRoutes } from '@/daemon/local/services/actions/routes';
import { createLocalServiceInventoryRegistry } from '@/daemon/local/services/inventory/registry';
import { createLocalServiceActionConfirmationNonceV1, isLocalServiceActionConfirmationNonceV1, LocalServiceActionRequestV1Schema } from '@happier-dev/protocol/local/services/actions/v1';
import { createWindowsJobCustodyName } from '@/subprocess/supervision/processCustody';
import { createStablePluginExecService } from './exec';
import { readProcessCensus } from '@/processes/census/processCensus';

// The native helper's marker is an OS boundary; retain real filesystem behavior outside that marker.
vi.mock('node:fs/promises', async (importOriginal) => {
    const actual = await importOriginal<typeof import('node:fs/promises')>();
    return { ...actual, readFile: vi.fn(actual.readFile) };
});

const CLEAN_EXIT: PluginProcessResult = Object.freeze({
    termination: Object.freeze({
        observed: Object.freeze({ kind: 'exit', exitCode: 0 }),
        requestedBy: Object.freeze({ kind: 'none' }),
    }),
    stdout: new Uint8Array(),
    stderr: new Uint8Array(),
    stdoutTruncated: false,
    stderrTruncated: false,
});

type TestFetchBoundary = (
    input: Parameters<typeof fetch>[0],
    init?: RequestInit,
) => Promise<Response>;

function createManagedServiceProcessSupervisorHost(
    params: Parameters<typeof createProductionManagedServiceProcessSupervisorHost>[0] = {},
) {
    return createProductionManagedServiceProcessSupervisorHost({
        reservePort: async (host, preferredPort) => Object.freeze({
            host,
            port: preferredPort ?? 49_152,
            release: async () => undefined,
        }),
        ...params,
    });
}

function deferred<T>(): Readonly<{ promise: Promise<T>; resolve(value: T): void; reject(error: unknown): void }> {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((resolver, rejecter) => {
        resolve = resolver;
        reject = rejecter;
    });
    return { promise, resolve, reject };
}

function createProcess(
    pid = 42,
    result = deferred<PluginProcessResult>(),
): PluginProcessHandle & { dispose: ReturnType<typeof vi.fn> } {
    const dispose = vi.fn(async () => result.resolve(CLEAN_EXIT));
    const process = Object.freeze({
        write: vi.fn(async () => undefined),
        closeStdin: vi.fn(async () => undefined),
        async waitForExit() { return (await this.wait()).termination; },
        wait: vi.fn(async () => await result.promise),
        onOutput: vi.fn(() => Object.freeze({ dispose: () => undefined })),
        dispose,
    });
    associateSupervisedPluginProcessHandleForHost(process, { pid });
    return process;
}

function createExec(processes: PluginProcessHandle[] = []): Pick<ExecService, 'spawn' | 'run'> & {
    spawn: ReturnType<typeof vi.fn>;
} {
    return {
        spawn: vi.fn(async () => processes.shift() ?? createProcess()),
        run: vi.fn(async () => CLEAN_EXIT),
    };
}

function managedSpec(id: string, overrides: Partial<ManagedServiceProcessSpec> = {}): ManagedServiceProcessSpec {
    return {
        id,
        startupTimeoutMs: 30_000,
        watchdog: { intervalMs: 5_000, missedIntervals: 2 },
        mode: { kind: 'managedSpawn', host: '127.0.0.1', port: 49152 },
        launch: { executable: { kind: 'systemTool', id: 'fixture.server' }, args: ['serve'] },
        ...overrides,
    } as ManagedServiceProcessSpec;
}

function externalSpec(id: string, port = 49152): ManagedServiceProcessSpec {
    return {
        id,
        startupTimeoutMs: 30_000,
        watchdog: { intervalMs: 5_000, missedIntervals: 2 },
        mode: { kind: 'externalAttach', baseUrl: `http://127.0.0.1:${port}` },
    };
}

function createHarness(processes: PluginProcessHandle[] = []) {
    const exec = createExec(processes);
    let nextId = 0;
    const host = createManagedServiceProcessSupervisorHost({
        createInstanceId: () => `opaque-${++nextId}`,
        fetch: vi.fn(async () => new Response('', { status: 200 })),
    });
    const servers = host.bind({
        occurrenceId: 'occurrenceId-7',
        sourceCustody: {
            kind: 'development',
            registeredRootId: 'fixture-plugin-root',
        },
        pluginId: 'fixture.plugin',
        contributionId: 'fixture.agent',
        isOccurrenceCurrent: () => true,
        exec,
    });
    return { exec, host, servers };
}

function createDurability(): ManagedServiceProcessDurabilityOwner & {
    publishEndpointProjection: ReturnType<typeof vi.fn>;
    releaseEndpointProjection: ReturnType<typeof vi.fn>;
    openLog: ReturnType<typeof vi.fn>;
    writes: string[];
} {
    const writes: string[] = [];
    return {
        publishEndpointProjection: vi.fn(async () => 'c'.repeat(64)),
        releaseEndpointProjection: vi.fn(async () => true),
        openLog: vi.fn(async () => ({
            path: '/host/logs/redacted.log',
            write: (_source: 'stdout' | 'stderr', chunk: Uint8Array | string) => {
                writes.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
            },
            close: vi.fn(async () => {}),
        })),
        writes,
    };
}

describe('createManagedServiceProcessSupervisorHost', () => {
    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('runs authored health values beyond the former policy ranges through the real supervisor', async () => {
        const fetch = vi.fn<TestFetchBoundary>(async () => new Response('{}'));
        const servers = createManagedServiceProcessSupervisorHost({
            fetch: (input, init) => fetch(input, init),
        }).bind({
            occurrenceId: 'authored-health', pluginId: 'fixture.plugin', contributionId: 'fixture.agent',
            isOccurrenceCurrent: () => true, exec: createExec(),
        });
        const handle = await servers.supervise(managedSpec('authored-health', {
            watchdog: { intervalMs: 100, missedIntervals: 30 },
            healthCheck: { kind: 'http', timeoutMs: 120_000 },
        }));
        try {
            expect((await handle.waitUntilHealthy()).state).toBe('healthy');
        } finally {
            await handle.dispose();
        }
    });

    it('honors an authored 1 MiB output buffer and retains the daemon default when omitted', async () => {
        const { exec, servers } = createHarness();
        const requestedBytes = 1024 * 1024;
        const authored = await servers.supervise(managedSpec('authored-buffer', {
            launch: {
                executable: { kind: 'systemTool', id: 'fixture.server' },
                maxStdoutBytes: requestedBytes,
                maxStderrBytes: requestedBytes,
            },
        }));
        const defaults = await servers.supervise(managedSpec('default-buffer'));
        try {
            expect(exec.spawn.mock.calls[0]?.[0]).toMatchObject({
                maxStdoutBytes: requestedBytes,
                maxStderrBytes: requestedBytes,
            });
            expect(exec.spawn.mock.calls[1]?.[0]).toMatchObject({
                maxStdoutBytes: 64 * 1024,
                maxStderrBytes: 64 * 1024,
            });
        } finally {
            await Promise.all([authored.dispose(), defaults.dispose()]);
        }
    });

    it.runIf(process.platform !== 'win32')('captures real child output beyond 64 KiB under an authored 1 MiB buffer and keeps the default bounded', async () => {
        const emittedBytes = 128 * 1024;
        const executable = { kind: 'systemTool', id: 'fixture.node' } as const;
        for (const authored of [true, false]) {
            const lifetime = new AbortController();
            const captured: PluginProcessHandle[] = [];
            const realExec = createStablePluginExecService({
                processOwner: { kind: 'service', serviceId: `real-buffer-${authored}` },
                signal: lifetime.signal,
                isOccurrenceCurrent: () => true,
                resolveExecutable: async () => ({ command: process.execPath }),
                resolvePath: async () => process.cwd(),
            });
            // Observe the real public handle without replacing Exec admission,
            // process launch, buffering, result settlement or cleanup.
            const observedExec: ExecService = { ...realExec,
                async spawn(request, options) {
                    const process = await realExec.spawn(request, options);
                    captured.push(process);
                    return process;
                },
            };
            const supervisor = createProductionManagedServiceProcessSupervisorHost({
                custodyOwner: 'daemon', createInstanceId: () => `real-buffer-${authored}`,
            }).bind({ occurrenceId: 'real-buffer', pluginId: 'fixture.plugin', contributionId: 'fixture.agent',
                isOccurrenceCurrent: () => true, exec: observedExec });
            let handle: ManagedServiceProcessHandle | undefined;
            try {
                handle = await supervisor.supervise(managedSpec(`real-buffer-${authored}`, {
                    mode: { kind: 'managedSpawn', endpointNone: true },
                    launch: { executable, args: ['-e',
                        `process.stdin.once('data',()=>process.stdout.write(Buffer.alloc(${emittedBytes},120),()=>process.exit(0)));`,
                    ], ...(authored ? { maxStdoutBytes: 1024 * 1024 } : {}) },
                }));
                const process = captured[0];
                if (!process) throw new Error('Expected the real supervised child handle');
                await process.write(new Uint8Array([1]));
                const result = await process.wait();
                expect(result.stdout.byteLength).toBe(authored ? emittedBytes : 64 * 1024);
                expect(result.stdout.every(value => value === 120)).toBe(true);
                expect(result.stdoutTruncated).toBe(!authored);
            } finally {
                await handle?.dispose();
                for (const process of captured) await process.dispose();
                lifetime.abort();
            }
        }
    });

    it.runIf(process.platform !== 'win32')('ends every program of a plugin service on Stop, also one whose shell has ended', async () => {
        const lifetime = new AbortController();
        let left = 0;
        const directory = await filesystemBoundary.mkdtemp(join(tmpdir(), 'service-left-program-'));
        const pidPath = join(directory, 'pid');
        const exec = createStablePluginExecService({ processOwner: { kind: 'service', serviceId: 'left-program' },
            signal: lifetime.signal, isOccurrenceCurrent: () => true,
            resolveExecutable: async () => ({ command: '/bin/sh' }), resolvePath: async () => process.cwd() });
        const handle = await createProductionManagedServiceProcessSupervisorHost({ custodyOwner: 'daemon' })
            .bind({ occurrenceId: 'left-program', pluginId: 'fixture.plugin', contributionId: 'fixture.agent',
                isOccurrenceCurrent: () => true, exec })
            .supervise(managedSpec('left-program', { mode: { kind: 'managedSpawn', endpointNone: true },
                launch: { executable: { kind: 'systemTool', id: 'fixture.sh' },
                    args: ['-c', '( sleep 300 & echo "$!" > "$1" ); exec sleep 300', 'service', pidPath] } }));
        try {
            await vi.waitFor(async () => {
                left = Number(await readFile(pidPath, 'utf8'));
                expect(left).toBeGreaterThan(1);
            });
            await handle.stop();
            expect(isPidAlive(left)).toBe(false);
        } finally {
            await handle.dispose();
            if (left > 1 && isPidAlive(left)) { process.kill(left, 'SIGKILL'); await waitForProcessExit(left); }
            await filesystemBoundary.rm(directory, { recursive: true, force: true });
            lifetime.abort();
        }
    });

    it('retains diagnostics by the total byte budget without independent entry or count ceilings', () => {
        const largeDiagnostic = {
            code: `large_detail_${'x'.repeat(256)}`,
            severity: 'warning' as const,
            message: 'x'.repeat(4_096),
            details: 'x'.repeat(16_384),
        };
        let retained = retainManagedServiceDiagnostic({ diagnostics: [], diagnosticsTruncated: false }, largeDiagnostic);
        for (let index = 0; index < 40; index += 1) {
            retained = retainManagedServiceDiagnostic(retained, { code: `detail_${index}`, severity: 'info' });
        }
        expect(retained.diagnostics).toHaveLength(41);
        expect(retained.diagnostics[0]).toEqual(largeDiagnostic);
        expect(retained.diagnosticsTruncated).toBe(false);
        retained = retainManagedServiceDiagnostic(retained, {
            code: 'beyond_total_budget', severity: 'warning', details: 'y'.repeat(65_536),
        });
        expect(retained.diagnosticsTruncated).toBe(true);
        expect(new TextEncoder().encode(JSON.stringify(retained.diagnostics)).byteLength).toBeLessThanOrEqual(65_536);
    });

    it.each(['ready', 'not_reported'] as const)('publishes only changed native lifecycle facts (%s)', async (readiness) => {
        vi.useFakeTimers();
        let observation: ManagedServiceNativeObservationV1 = { phase: 'running', readiness, endpoint: null };
        let inspections = 0;
        let failed = false;
        const { servers } = createHarness();
        const handle = await servers.supervise(managedSpec('native-facts', {
            mode: { kind: 'native', instance: { adapter: { pluginId: 'fixture.plugin', localId: 'native' }, nativeResourceId: 'resource' },
                lifecycle: {
                    async inspect() {
                        inspections += 1;
                        if (failed) throw new Error('native inspection failed');
                        return { ...observation };
                    },
                    async stop() { observation = { ...observation, phase: 'stopped' }; return { status: 'stopped' }; },
                } },
        }));
        const changes = vi.fn<(value: ManagedServiceProcessSnapshot) => void>();
        const subscription = handle.observe!(changes);
        changes.mockClear();
        try {
            const before = inspections;
            await vi.advanceTimersByTimeAsync(15_000);
            expect(inspections - before).toBe(3);
            expect(changes).toHaveBeenCalledTimes(0);
            if (readiness === 'ready') {
                // Direct diagnostics retain the most recent successful liveness sample.
                expect(handle.snapshot().lastHealthyAtMs).toBe(Date.now());
                await handle.waitUntilHealthy();
                expect(changes).toHaveBeenCalledTimes(0);
            } else {
                await expect(handle.waitUntilHealthy()).rejects.toMatchObject({ code: 'plugin_managed_service_unavailable' });
            }
            for (const next of [
                { phase: 'running', readiness: 'not_ready', endpoint: null },
                { phase: 'running', readiness: 'ready', endpoint: null },
                { phase: 'running', readiness: 'ready', endpoint: 'http://127.0.0.1:4312' },
            ] as const) {
                observation = next;
                await vi.advanceTimersByTimeAsync(5_000);
                expect(changes).toHaveBeenCalledTimes(1);
                changes.mockClear();
                await vi.advanceTimersByTimeAsync(5_000);
                expect(changes).toHaveBeenCalledTimes(0);
            }
            failed = true;
            await vi.advanceTimersByTimeAsync(5_000);
            expect(handle.snapshot()).toMatchObject({ state: 'unhealthy', nativePhase: 'unknown', baseUrl: null });
            expect(changes).toHaveBeenCalledTimes(1);
            changes.mockClear();
            await vi.advanceTimersByTimeAsync(10_000);
            expect(changes).toHaveBeenCalledTimes(0);
            failed = false;
            await vi.advanceTimersByTimeAsync(5_000);
            expect(changes).toHaveBeenCalledTimes(1);
            expect(handle.snapshot()).toMatchObject({ state: 'healthy', baseUrl: 'http://127.0.0.1:4312' });
            changes.mockClear();
            expect(await handle.stop()).toEqual({ status: 'stopped' });
            // Resource termination precedes proof that the owned starter tree settled.
            expect(changes.mock.calls.map(([value]) => value.state)).toEqual(['unhealthy', 'stopped']);
            changes.mockClear();
            expect(await handle.stop()).toEqual({ status: 'stopped' });
            expect(changes).toHaveBeenCalledTimes(0);
            const stoppedInspections = inspections;
            await vi.advanceTimersByTimeAsync(10_000);
            expect(inspections).toBe(stoppedInspections);
            expect(changes).toHaveBeenCalledTimes(0);
        } finally {
            subscription.dispose();
            await handle.dispose();
        }
    });

    it.each(['managedSpawn', 'externalAttach'] as const)('publishes only changed non-native lifecycle facts (%s)', async (mode) => {
        vi.useFakeTimers();
        let healthy = true;
        const fetch = vi.fn(async () => new Response('', { status: healthy ? 200 : 503 }));
        const host = createManagedServiceProcessSupervisorHost({ fetch });
        const servers = host.bind({
            occurrenceId: 'occurrenceId-non-native-facts',
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent',
            isOccurrenceCurrent: () => true,
            exec: createExec(),
        });
        const spec = mode === 'managedSpawn' ? managedSpec('non-native-facts') : externalSpec('non-native-facts');
        const handle = await servers.supervise({
            ...spec,
            healthCheck: { kind: 'http', target: { kind: 'serverPath', path: '/health' }, timeoutMs: 5_000 },
        });
        const changes = vi.fn<(value: ManagedServiceProcessSnapshot) => void>();
        const subscription = handle.observe!(changes);
        try {
            await handle.waitUntilHealthy();
            changes.mockClear();
            const before = fetch.mock.calls.length;
            await vi.advanceTimersByTimeAsync(15_000);
            expect(fetch.mock.calls.length - before).toBe(3);
            expect(changes).toHaveBeenCalledTimes(0);
            expect(handle.snapshot().lastHealthyAtMs).toBe(Date.now());
            await handle.waitUntilHealthy();
            expect(changes).toHaveBeenCalledTimes(0);

            healthy = false;
            await vi.advanceTimersByTimeAsync(5_000);
            expect(handle.snapshot().state).toBe('healthy');
            expect(changes).toHaveBeenCalledTimes(0);
            await vi.advanceTimersByTimeAsync(5_000);
            expect(handle.snapshot().state).toBe('unhealthy');
            expect(changes).toHaveBeenCalledTimes(1);
            changes.mockClear();

            healthy = true;
            await vi.advanceTimersByTimeAsync(5_000);
            expect(handle.snapshot().state).toBe('healthy');
            expect(changes).toHaveBeenCalledTimes(1);
            expect(handle.snapshot().lastHealthyAtMs).toBe(Date.now());
            changes.mockClear();
            await vi.advanceTimersByTimeAsync(15_000);
            expect(changes).toHaveBeenCalledTimes(0);
        } finally {
            subscription.dispose();
            await handle.dispose();
        }
    });

    it('settles a built-in native log failure without republishing the same diagnostic', async () => {
        vi.useFakeTimers();
        const terminal = deferred<PluginProcessResult>();
        terminal.resolve(CLEAN_EXIT);
        const { servers } = createHarness([createProcess(42, terminal)]);
        let inspections = 0;
        let failed = false;
        const handle = await servers.supervise(managedSpec('native-log-failure', {
            mode: { kind: 'native', builtinLifecycle: {
                async inspect() { inspections += 1; if (failed) throw new Error('native inspection failed'); return { phase: 'running', readiness: 'ready', endpoint: null }; },
                async logs() { throw new Error('native logs unavailable'); },
                async stop() { return { status: 'stopped' }; },
            } },
        }));
        const changes = vi.fn<(value: ManagedServiceProcessSnapshot) => void>();
        const subscription = handle.observe!(changes);
        changes.mockClear();
        try {
            failed = true;
            await vi.advanceTimersByTimeAsync(5_000);
            expect(handle.snapshot().diagnostics.filter(value => value.code === 'native_service_logs_unavailable')).toHaveLength(1);
            changes.mockClear();
            const before = inspections;
            await vi.advanceTimersByTimeAsync(15_000);
            expect(inspections - before).toBe(3);
            expect(changes).toHaveBeenCalledTimes(0);
            expect(handle.snapshot().diagnostics.filter(value => value.code === 'native_service_logs_unavailable')).toHaveLength(1);
            expect(await handle.stop()).toEqual({ status: 'stopped' });
            expect(changes).toHaveBeenCalledTimes(1);
        } finally {
            subscription.dispose();
            await handle.dispose();
        }
    });

    it('owns bounded native log follow cancellation and suppresses bytes after retirement', async () => {
        const { servers } = createHarness([]);
        let reads = 0;
        let watches = 0;
        let disposed = 0;
        let emit: ((result: import('@happier-dev/protocol').ManagedServiceNativeLogResultV1) => void) | undefined;
        let nativeSignal: AbortSignal | undefined;
        const handle = await servers.supervise(managedSpec('native-follow', {
            mode: { kind: 'native', observationOnly: true, builtinLifecycle: {
                async inspect() { return { phase: 'running', readiness: 'not_reported', endpoint: null }; },
                async stop() { return { status: 'stopped' }; },
                async logs(request) {
                    if (request.kind === 'read') { reads++; return { kind: 'page', page: {
                        sourceRevision: 'native-source', text: 'bounded output', nextCursor: null, truncated: false } }; }
                    watches++;
                    nativeSignal = request.signal;
                    emit = request.emit;
                    return { dispose() { disposed++; } };
                },
                redactedValues: ['native-log-secret'],
            } },
        }));
        const results: import('@happier-dev/protocol').ManagedServiceNativeLogResultV1[] = [];
        const controller = new AbortController();
        try {
            expect(reads).toBe(0);
            expect(watches).toBe(0);
            const follow = await handle.watchNativeLogs!({ signal: controller.signal, emit: value => results.push(value) });
            expect(watches).toBe(1);
            expect(reads).toBe(0);
            emit!({ kind: 'page', page: { sourceRevision: 'native-source', text: 'native-log-secret ' + 'é'.repeat(8_192),
                nextCursor: { sourceRevision: 'native-source', token: 'next' }, truncated: false } });
            expect(results).toHaveLength(1);
            const page = results[0];
            expect(page?.kind).toBe('page');
            if (page?.kind !== 'page') throw new Error('Expected bounded native page');
            expect(Buffer.byteLength(page.page.text, 'utf8')).toBeLessThanOrEqual(8_192);
            expect(page.page.text).not.toContain('native-log-secret');
            expect(page.page.truncated).toBe(true);
            controller.abort();
            await follow.dispose();
            expect(nativeSignal?.aborted).toBe(true);
            expect(disposed).toBe(1);
            emit!({ kind: 'page', page: { sourceRevision: 'native-source', text: 'late private bytes', nextCursor: null, truncated: false } });
            expect(results).toHaveLength(1);
            expect(await handle.readNativeLogs!({ cursor: { sourceRevision: 'retired-source', token: 'resume' } }))
                .toEqual({ kind: 'source-changed', sourceRevision: 'native-source' });
            const resumed = await handle.watchNativeLogs!({ cursor: page.page.nextCursor!, emit: value => results.push(value) });
            expect(watches).toBe(2);
            emit!({ kind: 'page', page: { sourceRevision: 'replacement', text: 'replacement bytes need fresh admission', nextCursor: null, truncated: false } });
            expect(results[1]).toEqual({ kind: 'source-changed', sourceRevision: 'replacement' });
            emit!({ kind: 'page', page: { sourceRevision: 'native-source', text: 'old source after replacement', nextCursor: null, truncated: false } });
            expect(results).toHaveLength(2);
            await resumed.dispose();
            expect(disposed).toBe(2);
            const cancelledBeforeInstall = new AbortController();
            const cancelledWatch = handle.watchNativeLogs!({ signal: cancelledBeforeInstall.signal, emit: value => results.push(value) });
            cancelledBeforeInstall.abort();
            await expect(cancelledWatch).rejects.toMatchObject({ name: 'AbortError' });
            expect(watches).toBe(2);
            const final = await handle.watchNativeLogs!({ emit: value => results.push(value) });
            expect(watches).toBe(3);
            await handle.dispose();
            await final.dispose();
            expect(nativeSignal?.aborted).toBe(true);
            expect(disposed).toBe(3);
            emit!({ kind: 'source-changed', sourceRevision: 'replacement' });
            expect(results).toHaveLength(2);
        } finally { await handle.dispose(); }
    });

    it.each(['builtin', 'external', 'without-output'] as const)('reads bounded native output only for failure diagnostics (%s)', async (adapter) => {
        vi.useFakeTimers();
        let failed = false;
        let unknown = false;
        let inspections = 0;
        const inspect = async (): Promise<ManagedServiceNativeObservationV1> => {
            inspections += 1;
            if (failed) throw new Error('native inspection failed');
            return { phase: unknown ? 'unknown' : 'running', readiness: 'ready', endpoint: null };
        };
        const stop = async () => ({ status: 'stopped' as const });
        const reads: number[] = [];
        const output = async (options: Readonly<{ maxBytes: number }>) => {
            reads.push(options.maxBytes);
            return { kind: 'page' as const, page: { sourceRevision: 'native-generation', text: 'native failure detail native-output-fixture-secret', nextCursor: null, truncated: false } };
        };
        type NativeInstance = import('@happier-dev/plugin-sdk/managed-services').ManagedServiceNativeInstanceV1;
        type NativeRead = import('@happier-dev/plugin-sdk/managed-services').ManagedServiceNativeLogReadV1;
        type NativeWatch = import('@happier-dev/plugin-sdk/managed-services').ManagedServiceNativeLogWatchV1;
        function logs(instance: NativeInstance, request: NativeRead): Promise<import('@happier-dev/protocol').ManagedServiceNativeLogResultV1>;
        function logs(instance: NativeInstance, request: NativeWatch): Promise<import('@happier-dev/plugin-sdk').Disposable>;
        async function logs(_instance: NativeInstance, request: NativeRead | NativeWatch): Promise<import('@happier-dev/protocol').ManagedServiceNativeLogResultV1 | import('@happier-dev/plugin-sdk').Disposable> {
            if (request.kind === 'read') return output(request);
            request.emit({ kind: 'unavailable', reason: 'unsupported' });
            return { dispose() {} };
        }
        const terminal = deferred<PluginProcessResult>();
        terminal.resolve(CLEAN_EXIT);
        const { servers } = createHarness([createProcess(42, terminal)]);
        const handle = await servers.supervise(managedSpec(`native-output-${adapter}`, {
            launch: { executable: { kind: 'systemTool', id: 'fixture.server' }, env: { FIXTURE_SECRET: 'native-output-fixture-secret' } },
            mode: adapter === 'builtin' ? { kind: 'native', builtinLifecycle: { inspect, stop, logs: output } }
                : { kind: 'native', instance: { adapter: { pluginId: 'fixture.plugin', localId: 'native' }, nativeResourceId: 'resource' },
                    lifecycle: { inspect, stop, ...(adapter === 'external' ? { logs } : {}) } },
        }));
        try {
            const before = inspections;
            await vi.advanceTimersByTimeAsync(50_000);
            expect(inspections - before).toBe(10);
            expect(reads).toEqual([]);
            failed = true;
            await vi.advanceTimersByTimeAsync(5_000);
            expect(handle.snapshot()).toMatchObject({ state: 'unhealthy', nativePhase: 'unknown',
                diagnostics: expect.arrayContaining([expect.objectContaining({ code: 'plugin_managed_service_native_observation_failed' })]) });
            expect(reads).toEqual(adapter === 'without-output' ? [] : [8_192]);
            if (adapter !== 'without-output') expect(handle.snapshot().diagnostics).toContainEqual(
                expect.objectContaining({ code: 'native_service_output', message: expect.stringContaining('native failure detail') }));
            expect(JSON.stringify(handle.snapshot().diagnostics)).not.toContain('native-output-fixture-secret');
            if (adapter === 'without-output') expect(handle.snapshot().diagnostics.some(value =>
                value.code === 'native_service_output' || value.code === 'native_service_logs_unavailable')).toBe(false);
            await vi.advanceTimersByTimeAsync(50_000);
            expect(reads).toHaveLength(adapter === 'without-output' ? 0 : 1);
            failed = false;
            await vi.advanceTimersByTimeAsync(5_000);
            expect(handle.snapshot().state).toBe('healthy');
            unknown = true;
            await vi.advanceTimersByTimeAsync(5_000);
            expect(handle.snapshot().state).toBe('unhealthy');
            expect(reads).toHaveLength(adapter === 'without-output' ? 0 : 2);
            await vi.advanceTimersByTimeAsync(10_000);
            expect(reads).toHaveLength(adapter === 'without-output' ? 0 : 2);
            const explicitInspection = handle.waitUntilHealthy({ timeoutMs: 100 }).catch((error: unknown) => error);
            await vi.advanceTimersByTimeAsync(100);
            expect(await explicitInspection).toMatchObject({ code: 'plugin_managed_server_health_timeout' });
            expect(reads).toHaveLength(adapter === 'without-output' ? 0 : 3);
            await handle.stop();
            expect(reads).toHaveLength(adapter === 'without-output' ? 0 : 3);
        } finally { await handle.dispose(); }
    });

    it.each([
        ['Node Windows CRLF', 'Error: fixture failed\r\n    at start (C:\\work\\server.js:8:2)\r\n\r\nNode.js v24.21.0\r\n', 'Error: fixture failed'],
        ['Node macOS frames after a retained error', 'TypeError: fixture failed\n    at start (/Users/fixture/server.js:8:2)\n', 'TypeError: fixture failed'],
        ['Python traceback frames after a retained error', 'RuntimeError: fixture failed\nTraceback (most recent call last):\n  File "C:\\work\\server.py", line 8, in start\n    fail()\n    ^^^^^^\n', 'RuntimeError: fixture failed'],
        // Ruby 3.4 Exception#full_message, adapted from https://ruby-doc.org/3.4/Exception.html.
        ['Ruby exception before frames', "t.rb:3:in 'Integer#/': divided by 0 (ZeroDivisionError)\n\tfrom t.rb:10:in 'Object#bar'\n\tfrom t.rb:12:in '<main>'\n", "t.rb:3:in 'Integer#/': divided by 0 (ZeroDivisionError)"],
        ['latest error before trailing metadata', 'Error: first failure\nError: final failure\n  code: \'FIXTURE\',\n  port: 49152\n}\n', 'Error: final failure'],
        ['unstructured output', 'initializing\nconfiguration unavailable\n\n', 'configuration unavailable'],
        ['known structural output only', '\n    at start (/work/server.js:8:2)\nNode.js v24.21.0\n', undefined],
        ['Python frames and source only', 'Traceback (most recent call last):\n  File "server.py", line 8, in start\n    fail()\n    ^^^^^^\n', undefined],
        ['Go frames and footer only', 'goroutine 1 [running]:\nmain.main()\n\t/work/server.go:2 +0x25\nexit status 2\n', undefined],
        ['indented unstructured output', '  configuration unavailable\n', 'configuration unavailable'],
        ['empty output', '', undefined],
        ['bounded redacted exception', `Error: fixture-private-value ${'界'.repeat(1500)}\n    at start (/work/server.js:8:2)\nNode.js v24.21.0`, 'Error: [REDACTED]'],
    ] as const)('selects meaningful retained establishment stderr (%s)', async (_shape, stderr, expected) => {
        // Supplied terminal bytes replace only the OS output boundary; supervision stays real.
        const terminal = deferred<PluginProcessResult>();
        terminal.resolve({ ...CLEAN_EXIT, termination: { observed: { kind: 'exit', exitCode: 23 }, requestedBy: { kind: 'none' } },
            stderr: Buffer.from(stderr) });
        const { servers } = createHarness([createProcess(42, terminal)]);
        const failure: unknown = await servers.supervise(managedSpec('diagnostic', {
            mode: { kind: 'managedSpawn', endpointDetection: { kind: 'detectAfterLaunch', minimumConfidence: 'high' } },
            launch: { executable: { kind: 'systemTool', id: 'fixture.server' }, env: { PRIVATE_TOKEN: 'fixture-private-value' } },
        })).catch((error: unknown) => error);
        expect(failure).toBeInstanceOf(PluginError);
        if (!(failure instanceof PluginError)) throw failure;
        const details = failure.details;
        const evidence = LocalServiceEstablishmentFailureV1Schema.parse(details && typeof details === 'object' && !Array.isArray(details) && 'establishmentFailure' in details
            ? details.establishmentFailure : undefined);
        expect(evidence).toMatchObject({ cause: 'process_exited', exitCode: 23 });
        if (_shape === 'bounded redacted exception') {
            expect(evidence.lastStderrLine).toMatch(/^Error: /u);
            expect(evidence.lastStderrLine).not.toContain('fixture-private-value');
            expect(Buffer.byteLength(evidence.lastStderrLine!)).toBeLessThanOrEqual(2_048);
        } else expect(evidence.lastStderrLine).toBe(expected);
    });

    it.each([
        ['macOS Node', 'Error: listen EADDRINUSE: address already in use :::49152\nerrno: -48\nport: 49152', 'port_in_use'],
        ['Windows Winsock', 'bind: Only one usage of each socket address (protocol/network address/port) is normally permitted. (10048)', 'port_in_use'],
        ['Unix socket', "Error: listen EADDRINUSE: address already in use /tmp/service.sock\naddress: '/tmp/service.sock',\nport: -1", 'process_exited'],
        ['Unix socket without metadata', 'Error: listen EADDRINUSE: address already in use /tmp/service.sock', 'process_exited'],
        ['Windows named pipe', "Error: listen EADDRINUSE: address already in use \\\\.\\pipe\\service\nport: -1", 'process_exited'],
        ['negative bind port without a path', 'Error: listen EADDRINUSE\nport: -1', 'process_exited'],
        ['Unix address metadata without a bind path', "Error: listen EADDRINUSE\naddress: '/tmp/service.sock'", 'process_exited'],
        ['Windows pipe without metadata', String.raw`Error: listen EADDRINUSE: address already in use \\.\pipe\service`, 'process_exited'],
        ['TCP collision with a source path in its stack', 'Error: listen EADDRINUSE: address already in use :::49152\n    at bind (/tmp/service.js:18:3)', 'port_in_use'],
        ['unrelated exit on an occupied port', 'Configuration failed: fixture-private-value', 'process_exited'],
    ] as const)('retains exit evidence without inventing collision causality (%s)', async (_shape, stderr, cause) => {
        // Only OS terminal output and the platform listener census are simulated.
        const terminal = deferred<PluginProcessResult>();
        terminal.resolve({ ...CLEAN_EXIT, termination: { observed: { kind: 'exit', exitCode: 23 }, requestedBy: { kind: 'none' } },
            stderr: Buffer.from(stderr) });
        vi.spyOn(localServiceScan, 'scanPlatformLocalServices').mockResolvedValue({
            listeners: [{ address: '127.0.0.1', port: 49152, protocol: 'tcp', pid: 43 }],
            processes: new Map([[43, { pid: 43, cwd: '/other-project', command: 'server' }]]), workspaces: [], diagnostics: [],
        });
        const { servers } = createHarness([createProcess(42, terminal)]);
        const failure = await servers.supervise(managedSpec('diagnostic', {
            mode: { kind: 'managedSpawn', port: 49152, endpointDetection: { kind: 'detectAfterLaunch', minimumConfidence: 'high' } },
            launch: { executable: { kind: 'systemTool', id: 'fixture.server' }, env: { PRIVATE_TOKEN: 'fixture-private-value' } },
        })).catch(error => error);
        expect(failure).toMatchObject({ code: 'plugin_managed_server_process_exited', details: {
            establishmentFailure: { cause, exitCode: 23, lastStderrLine: expect.any(String),
                ...(cause === 'port_in_use' ? { port: 49152 } : {}) },
        } });
        if (cause === 'process_exited') {
            expect(failure.details.establishmentFailure).not.toHaveProperty('port');
            expect(failure.details.establishmentFailure).not.toHaveProperty('sameProject');
            expect(failure.details.establishmentFailure.lastStderrLine).not.toContain('fixture-private-value');
        }
        expect(LocalServiceEstablishmentFailureV1Schema.parse(failure.details.establishmentFailure).cause).toBe(cause);
    });

    it.each(['0.0.0.0', '::'])('discovers an owned wildcard listener at %s through its loopback endpoint', async address => {
        vi.useFakeTimers();
        vi.spyOn(localServiceScan, 'scanPlatformLocalServices').mockResolvedValue({
            listeners: [{ address, port: 5173, protocol: 'tcp', pid: 42 }],
            processes: new Map([[42, { pid: 42, command: 'python3 -m http.server 5173', processOwnership: 'self' }]]),
            workspaces: [], diagnostics: [],
        });
        const { servers } = createHarness();
        const pending = servers.supervise(managedSpec('wildcard-listener', {
            startupTimeoutMs: 100,
            mode: { kind: 'managedSpawn', port: 5173, endpointDetection: { kind: 'detectAfterLaunch', minimumConfidence: 'high' } },
        })).then(handle => ({ handle }), (error: unknown) => ({ error }));
        await vi.advanceTimersByTimeAsync(100);
        const result = await pending;
        expect(result).toHaveProperty('handle');
        if (!('handle' in result)) throw result.error;
        try {
            expect(result.handle.snapshot()).toMatchObject({ state: 'healthy', port: 5173,
                baseUrl: address === '::' ? 'http://[::1]:5173' : 'http://127.0.0.1:5173' });
        } finally { await result.handle.dispose(); }
    });

    it.skipIf(process.platform === 'win32').each([4312, 5173])('projects the actual owned port source when assigned PORT is 4312 and listener is %s', async servingPort => {
        await withTempDir('project-port-provenance-', async directory => {
            const pidPath = join(directory, 'pid');
            vi.spyOn(localServiceScan, 'scanPlatformLocalServices').mockImplementation(async () => {
                const pid = Number(await readFile(pidPath, 'utf8').catch(() => '0'));
                const census = pid ? await readProcessCensus({ freshness: 'fresh', pids: [pid], includeAncestors: true, fields: [] }) : undefined;
                if (census?.status === 'unavailable') throw new Error(`Fixture process census unavailable: ${census.reason}`);
                return { listeners: pid ? [{ address: '127.0.0.1', port: servingPort, protocol: 'tcp', pid }] : [],
                    processes: new Map((census?.rows ?? []).map(row => [row.pid, { pid: row.pid, command: 'fixture server', censusRow: row }] as const)),
                    workspaces: [], diagnostics: [] };
            });
            const supervisor = createManagedServiceProcessSupervisorHost().bind({ kind: 'project', projectRoot: directory,
                isOccurrenceCurrent: () => true });
            const lifetime = new AbortController();
            let handle: ManagedServiceProcessHandle | undefined;
            try {
                handle = await supervisor.supervise({ id: 'project-port-provenance',
                    watchdog: { intervalMs: 5_000, missedIntervals: 2 },
                    // Keep the real carrier ancestry and principal under the TCP boundary fixture.
                    mode: { kind: 'managedSpawn', port: 4312, endpointDetection: { kind: 'detectAfterLaunch', minimumConfidence: 'high' } },
                    authorizeLaunch: async () => ({ command: process.execPath,
                        args: ['-e', "require('node:fs').writeFileSync(process.argv[1],String(process.pid));setInterval(()=>{},1000)", pidPath],
                        env: { PORT: '4312' }, portSource: 'assigned', release: async () => {} }),
                }, { signal: lifetime.signal });
                expect(handle.snapshot()).toMatchObject({ port: servingPort });
                expect(handle.portSource).toBe(servingPort === 4312 ? 'assigned' : 'fixed');
            } finally { lifetime.abort(); await handle?.dispose(); }
        });
    });

    it('discovers an owned endpoint after the former startup cutoff without an authored deadline', async () => {
        vi.useFakeTimers();
        const firstScan = deferred<localServiceScan.LocalServicesScanResult>();
        const emptyScan: localServiceScan.LocalServicesScanResult = { listeners: [], processes: new Map(), workspaces: [], diagnostics: [] };
        const scan = vi.spyOn(localServiceScan, 'scanPlatformLocalServices')
            .mockImplementationOnce(async () => await firstScan.promise)
            .mockResolvedValue({
                ...emptyScan,
                listeners: [{ address: '127.0.0.1', port: 4312, protocol: 'tcp', pid: 42 }],
                processes: new Map([[42, { pid: 42, command: 'fixture server', processOwnership: 'self' }]]),
            });
        const { servers } = createHarness();
        const normalized = normalizeManagedServiceSpec({
            id: 'late-endpoint',
            mode: { kind: 'spawn', launch: { executable: { kind: 'systemTool', id: 'fixture.server' } }, endpoint: { kind: 'detectAfterLaunch' } },
        });
        const pending = servers.supervise(managedSpec('late-endpoint', {
            startupTimeoutMs: normalized.startupTimeoutMs,
            mode: { kind: 'managedSpawn', endpointDetection: { kind: 'detectAfterLaunch', minimumConfidence: 'medium' } },
        }));
        const outcome = pending.then((handle) => ({ handle }), (error: unknown) => ({ error }));
        await vi.advanceTimersByTimeAsync(0);
        expect(scan).toHaveBeenCalledOnce();
        await vi.advanceTimersByTimeAsync(30_001);
        firstScan.resolve(emptyScan);
        await vi.advanceTimersByTimeAsync(25);
        const result = await outcome;
        expect(result).toHaveProperty('handle');
        if (!('handle' in result)) throw result.error;
        expect(result.handle.snapshot()).toMatchObject({ state: 'healthy', baseUrl: 'http://127.0.0.1:4312' });
        await result.handle.dispose();
    });

    it.each(['cancel', 'exit', 'failure', 'authored deadline'] as const)('ends endpoint discovery on real %s and fences its late scan from the successor', async (cause) => {
        vi.useFakeTimers();
        const stalledScan = deferred<localServiceScan.LocalServicesScanResult>();
        const successorScan: localServiceScan.LocalServicesScanResult = {
            listeners: [{ address: '127.0.0.1', port: 4312, protocol: 'tcp', pid: 43 }],
            processes: new Map([[43, { pid: 43, command: 'fixture server', processOwnership: 'self' }]]), workspaces: [], diagnostics: [],
        };
        const scan = vi.spyOn(localServiceScan, 'scanPlatformLocalServices')
            .mockImplementationOnce(async () => await stalledScan.promise)
            .mockResolvedValue(successorScan);
        const terminal = deferred<PluginProcessResult>();
        const firstProcess = createProcess(42, terminal);
        const { servers } = createHarness([firstProcess, createProcess(43)]);
        const spec = managedSpec('same-service', {
            mode: { kind: 'managedSpawn', endpointDetection: { kind: 'detectAfterLaunch', minimumConfidence: 'medium' } },
        });
        const cancellation = new AbortController();
        const first = servers.supervise(spec, { signal: cancellation.signal }).then((handle) => ({ handle }), (error: unknown) => ({ error }));
        await vi.advanceTimersByTimeAsync(0);
        expect(scan).toHaveBeenCalledOnce();
        if (cause === 'cancel') cancellation.abort();
        else if (cause === 'failure') terminal.reject(new Error('Process observation failed'));
        else if (cause === 'authored deadline') await vi.advanceTimersByTimeAsync(30_001);
        else terminal.resolve(CLEAN_EXIT);
        await vi.advanceTimersByTimeAsync(0);
        let result: Awaited<typeof first> | undefined;
        void first.then((value) => { result = value; });
        await vi.advanceTimersByTimeAsync(0);
        const codes = {
            cancel: 'plugin_managed_server_aborted',
            exit: 'plugin_managed_server_process_exited',
            failure: 'plugin_managed_server_process_failed',
            'authored deadline': 'plugin_managed_server_endpoint_unavailable',
        };
        if (cause === 'failure') {
            // A failed process observer cannot prove physical settlement; preserve the cleanup aggregate.
            expect(result).toMatchObject({ error: { code: 'plugin_managed_server_cleanup_failed',
                errors: expect.arrayContaining([expect.objectContaining({ details: expect.objectContaining({
                    phase: 'establishment',
                }) })]),
            } });
        } else {
            expect(result).toMatchObject({ error: { code: codes[cause] } });
        }
        const successor = await servers.supervise(spec);
        stalledScan.resolve({ ...successorScan, listeners: [{ address: '127.0.0.1', port: 9999, protocol: 'tcp', pid: 42 }] });
        await vi.advanceTimersByTimeAsync(0);
        expect(successor.snapshot()).toMatchObject({ state: 'healthy', baseUrl: 'http://127.0.0.1:4312', pid: 43 });
        await successor.dispose();
    });

    it.skipIf(process.platform === 'win32').each(['managedSpawn', 'native'] as const)(
        'retains the Project %s launch capture through root exit and unconfirmed tree Stop until physical settlement', async (mode) => {
            await withTempDir('project-service-launch-capture-', async (directory) => {
                const release = vi.fn();
                let nativeStopped = false;
                const host = createManagedServiceProcessSupervisorHost();
                const owner = createManagedServicesOwner({ processSupervisorHost: host,
                    dependencies: () => { throw new Error('Project final tuples do not resolve managed dependencies'); },
                    resolveScope: () => null });
                const workspace = { id: 'workspace-one', serverId: 'server-one', machineId: 'machine-one',
                    rootPath: directory, createdAtMs: 1 };
                const pidsPath = join(directory, 'owned-pids');
                const handle = await owner.superviseProject({
                    kind: 'workspace',
                    workspace, declaration: { workspaceRefId: workspace.id, selection: { kind: 'manifest', name: 'worker' } },
                    cwd: directory, requester: { serverId: workspace.serverId, accountId: 'requester-one',
                        machineId: workspace.machineId, installationId: 'installation-one' },
                    serviceId: `project-capture-${mode}`, specIdentity: 'reviewed-service-effect', isCurrent: () => true,
                    processSpec: { startupTimeoutMs: 30_000,
                    mode: mode === 'managedSpawn' ? { kind: 'managedSpawn', endpointNone: true } : {
                        kind: 'native',
                        instance: { adapter: { pluginId: 'fixture.plugin', localId: 'compose' }, nativeResourceId: 'owned-project-resource' },
                        lifecycle: {
                            inspect: async () => ({ phase: nativeStopped ? 'stopped' : 'running', readiness: 'not_reported', endpoint: null }),
                            stop: async () => { nativeStopped = true; return { status: 'stopped' }; },
                        },
                    } },
                    authorizeLaunch: async () => ({ command: process.execPath,
                        args: ['-e', "const child=require('node:child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});require('node:fs').writeFileSync(process.argv[1],process.pid+','+child.pid);setInterval(()=>{},1000)", pidsPath],
                        env: {}, release }),
                });
                let rootPid = 0;
                const target = { kind: 'managed_service' as const, machineId: workspace.machineId,
                    managedServiceId: handle.instanceId, workspaceId: workspace.id, cwd: handle.cwd, declaration: handle.declaration };
                const control = { requestId: `stop-${mode}`, action: 'stop_managed' as const, force: false, target };
                const request = LocalServiceActionRequestV1Schema.parse({ ...control,
                    confirmationNonce: createLocalServiceActionConfirmationNonceV1(control) });
                const routes = createLocalServiceActionRoutes({ machineId: workspace.machineId,
                    inventoryRegistry: createLocalServiceInventoryRegistry(), projectManagedServices: owner,
                    verifyConfirmationNonce: isLocalServiceActionConfirmationNonceV1 });
                const terminateTree = processTree.terminateProcessTree;
                let capturedTree: Extract<Awaited<ReturnType<typeof processTree.captureProcessTree>>, { status: 'ok' }> | undefined;
                let restoreTerminationBoundary = () => {};
                let cleanupComplete = false;
                try {
                    let childPid = 0;
                    await vi.waitFor(async () => {
                        [rootPid, childPid] = (await readFile(pidsPath, 'utf8')).split(',').map(Number);
                        expect(rootPid).toBeGreaterThan(0);
                        expect(childPid).toBeGreaterThan(0);
                    });
                    // Preserve the fixture's exact generations before root death;
                    // a departed numeric group cannot authorize survivor discovery.
                    const captured = await processTree.captureProcessTree({ pid: rootPid });
                    expect(captured).toMatchObject({ status: 'ok', capturedTargets: expect.arrayContaining([
                        expect.objectContaining({ pid: childPid }),
                    ]) });
                    if (captured.status !== 'ok') throw new Error('Expected observed fixture tree before root exit');
                    capturedTree = captured;
                    // Automatic root-exit cleanup and explicit Stop share the real owner; only OS termination refuses.
                    const terminationBoundary = vi.spyOn(processTree, 'terminateProcessTree').mockRejectedValue(new PluginError({
                        code: 'plugin_exec_termination_incomplete', message: 'Owned process tree remains live',
                    }));
                    restoreTerminationBoundary = () => terminationBoundary.mockRestore();
                    process.kill(rootPid, 'SIGTERM');
                    await vi.waitFor(() => expect(() => process.kill(rootPid, 0)).toThrow());
                    expect(() => process.kill(childPid, 0)).not.toThrow();
                    expect(release).not.toHaveBeenCalled();
                    await expect(routes.execute(request)).resolves.toMatchObject({ status: 'failed',
                        reasonCode: 'plugin_managed_server_termination_incomplete' });
                    if (mode === 'managedSpawn') expect(handle.snapshot().state).not.toBe('stopped');
                    else expect(handle.snapshot().nativePhase).toBe('stopped');
                    expect(release).not.toHaveBeenCalled();
                    expect(owner.resolveProjectService(target)).toMatchObject({ status: 'found', handle });
                    expect(() => process.kill(childPid, 0)).not.toThrow();
                    restoreTerminationBoundary();
                    const retry = { ...request, requestId: `retry-${mode}` };
                    // A Service owns its whole group: the next Stop ends what its root left there.
                    if (mode === 'native') {
                        const unconfirmed = await routes.execute({ ...retry, confirmationNonce: createLocalServiceActionConfirmationNonceV1(retry) });
                        expect(unconfirmed).toMatchObject({ status: 'failed', reasonCode: 'plugin_managed_server_termination_incomplete' });
                        expect(release).not.toHaveBeenCalled();
                        expect(owner.resolveProjectService(target)).toMatchObject({ status: 'found', handle });
                        expect(() => process.kill(childPid, 0)).not.toThrow();
                        // Restoring the OS adapter is not physical settlement. Only
                        // explicit test cleanup of those observed identities is.
                        expect(await terminateTree({ targets: capturedTree.capturedTargets, tree: false }))
                            .toMatchObject({ status: 'complete' });
                    }
                    const retried = await routes.execute({ ...retry, confirmationNonce: createLocalServiceActionConfirmationNonceV1(retry) });
                    expect(retried.reasonCode ?? retried.status).toBe('succeeded');
                    expect(() => process.kill(childPid, 0)).toThrow();
                    await handle.dispose();
                    expect(release).toHaveBeenCalledOnce();
                    cleanupComplete = true;
                } finally {
                    restoreTerminationBoundary();
                    // Successful Stop already proved physical settlement. Repeat
                    // emergency cleanup only when an earlier assertion failed.
                    if (!cleanupComplete) {
                        if (capturedTree) await terminateTree({ targets: capturedTree.capturedTargets, tree: false });
                        await handle.dispose().catch(() => undefined);
                        if (rootPid > 0) await terminateTree({ pid: rootPid }, { ownedProcessGroup: true });
                    }
                }
            });
        },
    );

    it.skipIf(process.platform === 'win32')('preserves observed failure facts when a URL-less managed service target cannot start', async () => {
        const supervisor = createProductionManagedServiceProcessSupervisorHost({}).bind({ kind: 'project', isOccurrenceCurrent: () => true });
        const outcome = await supervisor.supervise({ id: 'missing-managed-executable',
            watchdog: { intervalMs: 5_000, missedIntervals: 2 }, mode: { kind: 'managedSpawn', endpointNone: true },
            authorizeLaunch: async () => ({ command: '/happier-nonexistent/managed-executable', args: [], env: {}, release: async () => undefined }),
        }).then(handle => ({ handle }), (error: unknown) => ({ error }));
        if ('handle' in outcome) {
            try {
                // A Linux scope helper can start successfully and then fail its
                // target exec. Its exit is observed, but supplies no target errno.
                await vi.waitFor(() => expect(outcome.handle.snapshot()).toMatchObject({ state: 'unhealthy',
                    diagnostics: expect.arrayContaining([expect.objectContaining({ code: 'plugin_managed_server_process_exited',
                        details: { spawnFailure: { reason: 'other' },
                            establishmentFailure: { cause: 'process_exited', exitCode: expect.any(Number) } } })]) }));
            } finally { await outcome.handle.dispose().catch(() => undefined); }
        } else {
            expect(outcome).toMatchObject({ error: { code: 'plugin_managed_server_process_exited',
                details: { spawnFailure: { reason: 'other', errno: 'ENOENT' } } } });
        }
    });

    it('retains process output without adding a synthetic exit line to the failure log', async () => {
        const terminal = deferred<PluginProcessResult>();
        const { servers } = createHarness([createProcess(42, terminal)]);
        const handle = await servers.supervise(managedSpec('output-only'));
        try {
            terminal.resolve({ ...CLEAN_EXIT,
                termination: { observed: { kind: 'exit', exitCode: 1 }, requestedBy: { kind: 'none' } },
                stdout: Buffer.from('Starting application\n'), stderr: Buffer.from('Configuration unavailable\n') });
            await vi.waitFor(() => expect(handle.snapshot().state).toBe('unhealthy'));
            expect(handle.snapshot().diagnostics.find(diagnostic => diagnostic.code === 'plugin_managed_server_process_exited')?.message)
                .toBe('Starting application\n\nConfiguration unavailable');
        } finally { await handle.dispose(); }
    });

    it('reports that Project launch authorization is unavailable', async () => {
        const supervisor = createManagedServiceProcessSupervisorHost().bind({ kind: 'project', isOccurrenceCurrent: () => true });
        const failure = await supervisor.supervise({
            id: 'project-no-launch', startupTimeoutMs: 30_000,
            watchdog: { intervalMs: 5_000, missedIntervals: 2 },
            mode: { kind: 'managedSpawn', endpointNone: true as const },
            launch: { executable: { kind: 'systemTool', id: 'fixture.server' } },
        }).catch((error: unknown) => error);
        expect(projectActionFailureCauseV1(failure)).toMatchObject({
            errorCode: 'plugin_managed_service_unavailable', nativeErrorReason: 'project_launch_authorization_unavailable',
        });
    });

    it('releases the Project launch capture when cancellation prevents process acquisition', async () => {
        const cancellation = new AbortController();
        const release = vi.fn();
        const supervisor = createManagedServiceProcessSupervisorHost().bind({ kind: 'project', isOccurrenceCurrent: () => true });
        await expect(supervisor.supervise({
            id: 'project-no-launch', startupTimeoutMs: 30_000,
            watchdog: { intervalMs: 5_000, missedIntervals: 2 },
            mode: { kind: 'managedSpawn', endpointNone: true },
            authorizeLaunch: async () => {
                cancellation.abort();
                return { command: process.execPath, args: ['-e', 'process.exit(0)'], env: {}, release };
            },
        }, { signal: cancellation.signal })).rejects.toMatchObject({ code: 'plugin_generation_stale' });
        expect(release).toHaveBeenCalledOnce();
    });

    it('retains the startup refusal and retryable cleanup when releasing an unstarted Project launch fails', async () => {
        const cancellation = new AbortController();
        const release = vi.fn()
            .mockRejectedValueOnce(new Error('/private/launch-capture'))
            .mockResolvedValueOnce(undefined);
        const supervisor = createManagedServiceProcessSupervisorHost().bind({ kind: 'project', isOccurrenceCurrent: () => true });
        let retryCleanup: (() => Promise<void>) | undefined;
        const failure = await supervisor.supervise({
            id: 'project-cancel-before-spawn', startupTimeoutMs: 30_000,
            watchdog: { intervalMs: 5_000, missedIntervals: 2 },
            mode: { kind: 'managedSpawn', endpointNone: true },
            authorizeLaunch: async () => {
                cancellation.abort();
                return { command: process.execPath, args: [], env: {}, release };
            },
        }, {
            signal: cancellation.signal,
            registerEstablishmentCleanup(cleanup) {
                retryCleanup = cleanup;
                return { release: () => { retryCleanup = undefined; } };
            },
        }).catch((error: unknown) => error);

        expect(failure).toMatchObject({
            code: 'plugin_managed_server_cleanup_failed',
            failureCause: { phase: 'managed_service.establishment', errorCode: 'plugin_generation_stale' },
        });
        expect(JSON.stringify(failure)).not.toContain('/private/');
        expect(release).toHaveBeenCalledOnce();
        expect(retryCleanup).toBeDefined();
        await expect(retryCleanup?.()).resolves.toBeUndefined();
        expect(release).toHaveBeenCalledTimes(2);
    });

    it('owns a URL-less process without assigning a port or inventing readiness', async () => {
        const process = createProcess();
        const { servers } = createHarness([process]);
        const handle = await servers.supervise(managedSpec('worker', {
            mode: { kind: 'managedSpawn', endpointNone: true },
        }));
        expect(handle.snapshot()).toMatchObject({ state: 'running', baseUrl: null, port: null });
        await expect(handle.waitUntilHealthy({ timeoutMs: 100 })).rejects.toMatchObject({
            code: 'plugin_managed_service_unavailable',
        });
        expect(await handle.stop()).toEqual({ status: 'stopped' });
        expect(handle.snapshot().state).toBe('stopped');

        const commandReady = await servers.supervise(managedSpec('worker-command', {
            mode: { kind: 'managedSpawn', endpointNone: true },
            healthCheck: {
                kind: 'command',
                executable: { kind: 'systemTool', id: 'fixture.health' },
                timeoutMs: 100,
            },
        }));
        await expect(commandReady.waitUntilHealthy({ timeoutMs: 100 })).resolves.toMatchObject({
            state: 'healthy', baseUrl: null, port: null,
        });
        await commandReady.stop();
    });

    it('observes optional owned-tree endpoints without blocking URL-less lifetime or inventing readiness', async () => {
        vi.useFakeTimers();
        const listeners: Array<localServiceScan.LocalServicesScanResult['listeners'][number]> = [];
        const scanResult: localServiceScan.LocalServicesScanResult = {
            listeners, processes: new Map([[42, { pid: 42, command: 'fixture server', processOwnership: 'self' }]]),
            workspaces: [], diagnostics: [],
        };
        vi.spyOn(localServiceScan, 'scanPlatformLocalServices').mockImplementation(async () => scanResult);
        const { servers } = createHarness();
        const cancellation = new AbortController();
        let handle: Awaited<ReturnType<typeof servers.supervise>> | undefined;
        const pending = servers.supervise(managedSpec('optional-address', {
            mode: { kind: 'managedSpawn', endpointNone: true,
                endpointDetection: { kind: 'detectAfterLaunch', minimumConfidence: 'high' } },
        }), { signal: cancellation.signal }).then(value => { handle = value; });
        try {
            await vi.advanceTimersByTimeAsync(0);
            expect(handle?.snapshot()).toMatchObject({ state: 'running', baseUrl: null, port: null, lastHealthyAtMs: null });
            listeners.push({ address: '127.0.0.1', port: 4312, protocol: 'tcp', pid: 42 });
            await vi.advanceTimersByTimeAsync(5_000);
            expect(handle?.snapshot()).toMatchObject({ state: 'running', baseUrl: 'http://127.0.0.1:4312', port: 4312, lastHealthyAtMs: null });
            await expect(handle!.waitUntilHealthy()).rejects.toMatchObject({ code: 'plugin_managed_service_unavailable' });
            listeners.push({ address: '127.0.0.1', port: 4313, protocol: 'tcp', pid: 42 });
            await vi.advanceTimersByTimeAsync(5_000);
            expect(handle?.snapshot()).toMatchObject({ state: 'running', baseUrl: null, port: null });
        } finally {
            cancellation.abort();
            await pending.catch(() => undefined);
            await handle?.stop();
        }
    });

    it('re-confirms a found optional endpoint from its owner sockets, walking every process only to discover it', async () => {
        vi.useFakeTimers();
        const listeners: Array<localServiceScan.LocalServicesScanResult['listeners'][number]> = [];
        const processes = new Map([[42, { pid: 42, command: 'fixture server', processOwnership: 'self' as const }]]);
        // The OS boundary: a restricted scan reads only the named PIDs' sockets.
        const scan = vi.spyOn(localServiceScan, 'scanPlatformLocalServices').mockImplementation(async (options = {}) => ({
            listeners: options.listenerOwnerPids
                ? listeners.filter(listener => listener.pid !== undefined && options.listenerOwnerPids!.includes(listener.pid))
                : listeners,
            processes, workspaces: [], diagnostics: [],
            ...(options.listenerOwnerPids ? { listenerOwnersRestricted: true as const } : {}),
        }));
        const machineWalks = () => scan.mock.calls.filter(([options]) => options?.listenerOwnerPids === undefined).length;
        const { servers } = createHarness();
        const cancellation = new AbortController();
        let handle: Awaited<ReturnType<typeof servers.supervise>> | undefined;
        const pending = servers.supervise(managedSpec('optional-address', {
            mode: { kind: 'managedSpawn', endpointNone: true,
                endpointDetection: { kind: 'detectAfterLaunch', minimumConfidence: 'high' } },
        }), { signal: cancellation.signal }).then(value => { handle = value; });
        try {
            await vi.advanceTimersByTimeAsync(0);
            listeners.push({ address: '127.0.0.1', port: 4312, protocol: 'tcp', pid: 42 });
            await vi.advanceTimersByTimeAsync(5_000);
            expect(handle?.snapshot()).toMatchObject({ baseUrl: 'http://127.0.0.1:4312', port: 4312 });
            const walksWhenFound = machineWalks();

            await vi.advanceTimersByTimeAsync(10 * 5_000);
            expect(handle?.snapshot()).toMatchObject({ baseUrl: 'http://127.0.0.1:4312', port: 4312 });
            expect(machineWalks() - walksWhenFound).toBe(0);

            // A closed owner listener falls back to discovery and withdraws the address.
            listeners.splice(0);
            await vi.advanceTimersByTimeAsync(5_000);
            expect(handle?.snapshot()).toMatchObject({ baseUrl: null, port: null });
            expect(machineWalks() - walksWhenFound).toBe(1);
        } finally {
            cancellation.abort();
            await pending.catch(() => undefined);
            await handle?.stop();
        }
    });

    it('withdraws stale native running evidence when the current inspect fails without releasing custody', async () => {
        vi.useFakeTimers();
        const { servers } = createHarness();
        let observationFails = false;
        const handle = await servers.supervise(managedSpec('native-observation', {
            mode: { kind: 'native',
                instance: { adapter: { pluginId: 'fixture.plugin', localId: 'web' }, nativeResourceId: 'exact-web' },
                lifecycle: {
                    inspect: async () => {
                        if (observationFails) throw new Error('Native runtime is unavailable');
                        return { phase: 'running', readiness: 'ready', endpoint: 'http://127.0.0.1:4312' };
                    },
                    stop: async () => ({ status: 'stopped' }),
                },
            },
        }));
        try {
            expect(handle.snapshot()).toMatchObject({ state: 'healthy', nativePhase: 'running', baseUrl: 'http://127.0.0.1:4312' });
            observationFails = true;
            await vi.advanceTimersByTimeAsync(5_000);
            expect(handle.snapshot()).toMatchObject({ state: 'unhealthy', nativePhase: 'unknown', readiness: 'not_reported', baseUrl: null, port: null });
            await expect(handle.waitUntilHealthy()).rejects.toMatchObject({ code: 'plugin_managed_service_unavailable' });
            expect(await handle.stop()).toEqual({ status: 'stopped' });
        } finally {
            await handle.stop();
        }
    });

    it('retains a native instance after starter exit and trusts a definitive stop witness', async () => {
        const terminal = deferred<PluginProcessResult>();
        const { servers } = createHarness([createProcess(42, terminal)]);
        const instance = { adapter: { pluginId: 'fixture.plugin', localId: 'compose' }, nativeResourceId: 'exact-project' };
        const inspect = vi.fn(async () => ({ phase: 'running' as const, readiness: 'not_reported' as const, endpoint: null }));
        const handle = await servers.supervise(managedSpec('compose', {
            mode: { kind: 'native', instance, lifecycle: { inspect, stop: async () => ({ status: 'stopped' as const }) } },
        }));
        terminal.resolve(CLEAN_EXIT);
        await Promise.resolve();
        await Promise.resolve();
        expect(handle.snapshot()).toMatchObject({ state: 'running', baseUrl: null });
        expect(await handle.stop()).toEqual({ status: 'stopped' });
        expect(handle.snapshot().state).toBe('stopped');
    });

    it('clears desired stop when the native service is observed running again outside managed control', async () => {
        const { servers } = createHarness([]);
        let phase: ManagedServiceNativeObservationV1['phase'] = 'running';
        const handle = await servers.supervise(managedSpec('external-native-start', {
            mode: { kind: 'native', observationOnly: true, builtinLifecycle: {
                async inspect() { return { phase, readiness: 'not_reported', endpoint: null }; },
                async stop() { phase = 'stopped'; return { status: 'stopped' }; },
            } },
        }));
        const facts: import('./managedProcessSupervisor').ManagedServiceProcessHealthSnapshot[] = [];
        const subscription = handle.observeHealth!(value => facts.push(value));
        try {
            expect(await handle.controlNative!('stop')).toEqual({ kind: 'observed', state: 'stopped' });
            expect(facts.at(-1)).toMatchObject({ state: 'stopped', expectedDown: 'stop' });
            phase = 'running';
            await handle.inspectCurrentOccurrence!();
            expect(facts.at(-1)).toMatchObject({ state: 'running', nativePhase: 'running' });
            expect(facts.at(-1)).not.toHaveProperty('expectedDown');
            phase = 'stopped';
            await handle.inspectCurrentOccurrence!();
            expect(facts.at(-1)).not.toHaveProperty('expectedDown');
        } finally { subscription.dispose(); await handle.dispose(); }
    });

    it('retains admitted desired stop in health facts until start changes it', async () => {
        const { servers } = createHarness([]);
        let phase: ManagedServiceNativeObservationV1['phase'] = 'running';
        let refuseStart = false;
        const stopReply = deferred<{ status: 'stopped' }>();
        const handle = await servers.supervise(managedSpec('desired-native-stop', {
            mode: { kind: 'native', observationOnly: true, builtinLifecycle: {
                async inspect() { return { phase, readiness: 'not_reported', endpoint: null }; },
                async stop() { phase = 'stopped'; return stopReply.promise; },
                async start() {
                    if (refuseStart) throw new Error('Native start refused');
                    phase = 'running'; return { phase, readiness: 'not_reported', endpoint: null };
                },
                async restart() { phase = 'running'; return { phase, readiness: 'not_reported', endpoint: null }; },
            } },
        }));
        const facts: import('./managedProcessSupervisor').ManagedServiceProcessHealthSnapshot[] = [];
        const subscription = handle.observeHealth!(value => facts.push(value));
        try {
            // A native stop with no admitted control remains an unexpected outage.
            phase = 'stopped';
            await handle.inspectCurrentOccurrence!();
            expect(facts.at(-1)).toMatchObject({ state: 'stopped' });
            expect(facts.at(-1)).not.toHaveProperty('expectedDown');
            phase = 'running';
            await handle.inspectCurrentOccurrence!();
            const stopping = handle.controlNative!('stop');
            // Native push/read may arrive before its control reply.
            await handle.inspectCurrentOccurrence!();
            expect(facts.at(-1)).toMatchObject({ state: 'stopped', expectedDown: 'stop' });
            stopReply.resolve({ status: 'stopped' });
            expect(await stopping).toEqual({ kind: 'observed', state: 'stopped' });
            const beforeEqual = facts.length;
            await handle.inspectCurrentOccurrence!();
            await handle.inspectCurrentOccurrence!();
            expect(facts).toHaveLength(beforeEqual);
            refuseStart = true;
            const beforeRefusedStart = facts.length;
            await expect(handle.controlNative!('start')).rejects.toThrow('Native start refused');
            expect(facts.at(-1)).toMatchObject({ state: 'stopped', expectedDown: 'stop' });
            expect(facts).toHaveLength(beforeRefusedStart);
            refuseStart = false;
            const beforeStart = facts.length;
            expect(await handle.controlNative!('start')).toEqual({ kind: 'observed', state: 'running' });
            expect(facts.at(-1)).not.toHaveProperty('expectedDown');
            expect(facts.slice(beforeStart)).toEqual([{ state: 'running', readiness: 'not_reported', nativePhase: 'running' }]);
            phase = 'stopped';
            await handle.inspectCurrentOccurrence!();
            expect(facts.at(-1)).not.toHaveProperty('expectedDown');
            await handle.controlNative!('stop');
            expect(facts.at(-1)).toMatchObject({ expectedDown: 'stop' });
            expect(await handle.controlNative!('restart')).toEqual({ kind: 'observed', state: 'running' });
            expect(facts.at(-1)).not.toHaveProperty('expectedDown');
        } finally { stopReply.resolve({ status: 'stopped' }); subscription.dispose(); await handle.dispose(); }
    });

    it.each(['unsupported', 'throw'] as const)('does not retain desired stop after a refused native control (%s)', async refusal => {
        const { servers } = createHarness([]);
        let allowStop = false;
        const handle = await servers.supervise(managedSpec('refused-native-stop', {
            mode: { kind: 'native', observationOnly: true, builtinLifecycle: {
                async inspect() { return { phase: 'stopped', readiness: 'not_reported', endpoint: null }; },
                async stop() {
                    if (allowStop) return { status: 'stopped' };
                    if (refusal === 'throw') throw new Error('Native stop refused');
                    return { kind: 'unsupported', code: 'fixture_stop_unsupported' };
                },
            } },
        }));
        const facts: import('./managedProcessSupervisor').ManagedServiceProcessHealthSnapshot[] = [];
        const subscription = handle.observeHealth!(value => facts.push(value));
        try {
            if (refusal === 'throw') await expect(handle.controlNative!('stop')).rejects.toThrow('Native stop refused');
            else await expect(handle.controlNative!('stop')).rejects.toMatchObject({ code: 'fixture_stop_unsupported' });
            expect(facts.at(-1)).not.toHaveProperty('expectedDown');
            await handle.inspectCurrentOccurrence!();
            expect(facts.at(-1)).not.toHaveProperty('expectedDown');
            allowStop = true;
            expect(await handle.controlNative!('stop')).toEqual({ kind: 'observed', state: 'stopped' });
            expect(facts.at(-1)).toMatchObject({ expectedDown: 'stop' });
            allowStop = false;
            const beforeRefusedStop = facts.length;
            if (refusal === 'throw') await expect(handle.controlNative!('stop')).rejects.toThrow('Native stop refused');
            else await expect(handle.controlNative!('stop')).rejects.toMatchObject({ code: 'fixture_stop_unsupported' });
            expect(facts.at(-1)).toMatchObject({ expectedDown: 'stop' });
            expect(facts).toHaveLength(beforeRefusedStop);
        } finally { subscription.dispose(); await handle.dispose(); }
    });

    it.each([
        ['accepted', 'running', 'termination_incomplete'],
        ['accepted', 'stopped', 'stopped'],
        ['termination_incomplete', 'running', 'termination_incomplete'],
        ['stopped', 'stopped', 'stopped'],
    ] as const)('preserves confirmed Stop semantics for observation-only native %s with %s evidence', async (status, phase, expected) => {
        const { servers } = createHarness([]);
        let stopped = false;
        let stops = 0;
        const handle = await servers.supervise(managedSpec('observed-native-stop', {
            mode: { kind: 'native', observationOnly: true, builtinLifecycle: {
                async inspect() { return { phase: stopped ? phase : 'running', readiness: 'not_reported', endpoint: null }; },
                async stop() { stops++; stopped = true; return { status }; },
            } },
        }));
        try {
            expect(await handle.stop()).toEqual({ status: expected });
            expect(handle.snapshot().state === 'stopped').toBe(phase === 'stopped');
        } finally { await handle.dispose(); }
        expect(stops).toBe(1);
    });

    it.each(['accepted', 'unsupported', 'termination_incomplete'] as const)(
        'keeps native custody when %s stop has no stopped observation', async (status) => {
            const { servers } = createHarness([createProcess()]);
            const handle = await servers.supervise(managedSpec('compose', {
                mode: { kind: 'native',
                    instance: { adapter: { pluginId: 'fixture.plugin', localId: 'compose' }, nativeResourceId: 'exact-project' },
                    lifecycle: {
                        inspect: async () => ({ phase: 'unknown' as const, readiness: 'not_reported' as const, endpoint: null }),
                        stop: async () => status === 'unsupported' ? { kind: 'unsupported', code: 'fixture_stop_unsupported' } : { status },
                    },
                },
            }));
            if (status === 'unsupported') await expect(handle.stop()).rejects.toMatchObject({ code: 'fixture_stop_unsupported' });
            else expect(await handle.stop()).toEqual({ status: 'termination_incomplete' });
            expect(handle.snapshot().state).not.toBe('stopped');
        },
    );

    it('settles an accepted native stop only after inspection proves the exact instance stopped', async () => {
        const { servers } = createHarness([createProcess()]);
        let stopped = false;
        const instance = { adapter: { pluginId: 'fixture.plugin', localId: 'compose' }, nativeResourceId: 'exact-project' };
        const handle = await servers.supervise(managedSpec('compose', {
            mode: { kind: 'native', instance, lifecycle: {
                inspect: async (selected) => {
                    expect(selected).toBe(instance);
                    return { phase: stopped ? 'stopped' : 'running', readiness: 'not_reported', endpoint: null };
                },
                stop: async (selected) => {
                    expect(selected).toBe(instance);
                    stopped = true;
                    return { status: 'accepted' };
                },
            } },
        }));
        const changes = vi.fn<(value: ManagedServiceProcessSnapshot) => void>();
        const subscription = handle.observe!(changes);
        changes.mockClear();
        expect(await handle.stop()).toEqual({ status: 'stopped' });
        expect(handle.snapshot()).toMatchObject({ state: 'stopped', nativePhase: 'stopped' });
        expect(changes.mock.calls.map(([value]) => value.state)).toEqual(['unhealthy', 'stopped']);
        subscription.dispose();
    });

    it('consumes native readiness and endpoint from one observation after the starter exits', async () => {
        const terminal = deferred<PluginProcessResult>();
        const { servers } = createHarness([createProcess(42, terminal)]);
        const handle = await servers.supervise(managedSpec('compose', {
            mode: { kind: 'native',
                instance: { adapter: { pluginId: 'fixture.plugin', localId: 'compose' }, nativeResourceId: 'exact-project' },
                lifecycle: {
                    inspect: async () => ({ phase: 'running', readiness: 'ready', endpoint: 'http://127.0.0.1:4312' }),
                    stop: async () => ({ status: 'stopped' }),
                },
            },
        }));
        terminal.resolve(CLEAN_EXIT);
        await Promise.resolve();
        expect(await handle.waitUntilHealthy({ timeoutMs: 100 })).toMatchObject({
            state: 'healthy', nativePhase: 'running', readiness: 'ready', baseUrl: 'http://127.0.0.1:4312',
        });
        await handle.stop();
    });

    it.each(['cancel', 'authored deadline'] as const)('retires a stalled native healthy wait on %s without publishing its late observation', async (cause) => {
        vi.useFakeTimers();
        const pendingObservation = deferred<{ phase: 'running'; readiness: 'ready'; endpoint: string }>();
        let observing = false;
        const { servers } = createHarness();
        // Native inspection is the external resource adapter boundary, not a mocked host owner.
        const handle = await servers.supervise(managedSpec('compose', {
            startupTimeoutMs: undefined,
            mode: { kind: 'native',
                instance: { adapter: { pluginId: 'fixture.plugin', localId: 'compose' }, nativeResourceId: 'exact-project' },
                lifecycle: {
                    inspect: async () => observing ? pendingObservation.promise : { phase: 'running', readiness: 'not_ready', endpoint: null },
                    stop: async () => ({ status: 'stopped' }),
                },
            },
        }));
        observing = true;
        const caller = new AbortController();
        let result: unknown;
        const pending = handle.waitUntilHealthy({ signal: caller.signal,
            ...(cause === 'authored deadline' ? { timeoutMs: 1_000 } : {}) }).catch((error: unknown) => { result = error; });
        await vi.advanceTimersByTimeAsync(0);
        if (cause === 'cancel') caller.abort();
        else await vi.advanceTimersByTimeAsync(1_001);
        await vi.advanceTimersByTimeAsync(0);
        expect(result).toMatchObject({ code: cause === 'cancel' ? 'plugin_managed_server_aborted' : 'plugin_managed_server_health_timeout' });
        const terminalSnapshot = handle.snapshot();
        pendingObservation.resolve({ phase: 'running', readiness: 'ready', endpoint: 'http://127.0.0.1:9999' });
        await vi.advanceTimersByTimeAsync(0);
        await pending;
        expect(handle.snapshot()).toBe(terminalSnapshot);
        await handle.dispose();
    });

    it('continues native observation after an unconfirmed stop and ignores a read completed after definitive stop', async () => {
        vi.useFakeTimers();
        const { servers } = createHarness([createProcess()]);
        const pendingObservation = deferred<{ phase: 'running'; readiness: 'ready'; endpoint: null }>();
        let observing = false;
        let definitive = false;
        const handle = await servers.supervise(managedSpec('compose', {
            mode: { kind: 'native',
                instance: { adapter: { pluginId: 'fixture.plugin', localId: 'compose' }, nativeResourceId: 'exact-project' },
                lifecycle: {
                    inspect: async () => observing ? pendingObservation.promise : { phase: 'running', readiness: 'not_reported', endpoint: null },
                    stop: async () => ({ status: definitive ? 'stopped' : 'accepted' }),
                },
            },
        }));
        expect(await handle.stop()).toEqual({ status: 'termination_incomplete' });
        observing = true;
        await vi.advanceTimersByTimeAsync(5_000);
        definitive = true;
        expect(await handle.stop()).toEqual({ status: 'stopped' });
        pendingObservation.resolve({ phase: 'running', readiness: 'ready', endpoint: null });
        await Promise.resolve();
        await Promise.resolve();
        expect(handle.snapshot().state).toBe('stopped');
    });

    it('retains managed-service diagnostics in chronological insertion order', () => {
        let retained: ManagedServiceDiagnosticRetention = {
            diagnostics: Object.freeze([]),
            diagnosticsTruncated: false,
        };

        for (const code of ['first_failure', 'second_failure', 'third_failure']) {
            retained = retainManagedServiceDiagnostic(retained, {
                code,
                severity: 'error',
            });
        }

        expect(retained).toEqual({
            diagnostics: [
                { code: 'first_failure', severity: 'error' },
                { code: 'second_failure', severity: 'error' },
                { code: 'third_failure', severity: 'error' },
            ],
            diagnosticsTruncated: false,
        });
    });

    it('evicts diagnostics only when their combined encoded size exceeds the daemon budget', () => {
        let byteBounded: ManagedServiceDiagnosticRetention = {
            diagnostics: Object.freeze([]),
            diagnosticsTruncated: false,
        };
        for (let index = 0; index < 9; index += 1) {
            byteBounded = retainManagedServiceDiagnostic(byteBounded, {
                code: `byte_${index}`,
                severity: 'error',
                details: { output: 'x'.repeat(7_900) },
            });
        }
        expect(byteBounded.diagnostics.map(({ code }) => code))
            .not.toContain('byte_0');
        expect(
            new TextEncoder().encode(JSON.stringify(byteBounded.diagnostics))
                .byteLength,
        ).toBeLessThanOrEqual(65_536);
        expect(byteBounded.diagnosticsTruncated).toBe(true);

        const overlarge = retainManagedServiceDiagnostic({
            diagnostics: Object.freeze([]),
            diagnosticsTruncated: false,
        }, {
            code: 'private_process_output_rejected',
            severity: 'error',
            details: { output: 'secret'.repeat(12_000) },
        });
        expect(overlarge).toEqual({
            diagnostics: [],
            diagnosticsTruncated: true,
        });
        expect(JSON.stringify(overlarge)).not.toContain('secret');
    });

    it('replaces non-canonical diagnostics without reading unsafe values', () => {
        const cyclicDetails: Record<string, unknown> = {};
        cyclicDetails.self = cyclicDetails;

        let accessorReads = 0;
        const accessorDiagnostic = Object.defineProperty({
            code: 'accessor_diagnostic',
            severity: 'warning',
        }, 'details', {
            enumerable: true,
            get() {
                accessorReads += 1;
                throw new Error('private accessor diagnostic');
            },
        });

        class DiagnosticWithPrototype {
            readonly code = 'prototype_diagnostic';
            readonly severity = 'warning';
        }

        const invalidDiagnostics: readonly unknown[] = [
            {
                code: 'nan_diagnostic',
                severity: 'warning',
                details: { value: Number.NaN },
            },
            {
                code: 'infinite_diagnostic',
                severity: 'warning',
                details: { value: Number.POSITIVE_INFINITY },
            },
            {
                code: 'cyclic_diagnostic',
                severity: 'warning',
                details: cyclicDetails,
            },
            accessorDiagnostic,
            new DiagnosticWithPrototype(),
            {
                code: 'invalid_severity',
                severity: 'fatal',
            },
            {
                code: 'invalid_remediation',
                severity: 'warning',
                remediation: { kind: 'openSettings', path: ' ' },
            },
            {
                code: 'invalid_message',
                severity: 'warning',
                message: ' ',
            },
        ];

        for (const diagnostic of invalidDiagnostics) {
            const retained = retainManagedServiceDiagnostic({
                diagnostics: Object.freeze([]),
                diagnosticsTruncated: false,
            }, diagnostic);

            expect(retained).toEqual({
                diagnostics: [{
                    code: 'plugin_managed_service_diagnostic_rejected',
                    severity: 'warning',
                    message: 'Managed-service diagnostic is invalid and was omitted',
                }],
                diagnosticsTruncated: true,
            });
        }
        expect(accessorReads).toBe(0);
    });

    it('retains a deep host-owned immutable diagnostic snapshot', () => {
        const details = {
            nested: { value: 'before' },
            entries: [{ value: 'first' }],
        };
        const remediation = {
            kind: 'selectAccount' as const,
            service: { pluginId: 'accounts.plugin', localId: 'account' },
        };
        const retained = retainManagedServiceDiagnostic({
            diagnostics: Object.freeze([]),
            diagnosticsTruncated: false,
        }, {
            code: 'immutable_diagnostic',
            severity: 'warning',
            details,
            remediation,
        });

        details.nested.value = 'after';
        details.entries[0]!.value = 'changed';
        remediation.service.localId = 'changed';

        expect(retained.diagnostics[0]).toEqual({
            code: 'immutable_diagnostic',
            severity: 'warning',
            details: {
                nested: { value: 'before' },
                entries: [{ value: 'first' }],
            },
            remediation: {
                kind: 'selectAccount',
                service: {
                    pluginId: 'accounts.plugin',
                    localId: 'account',
                },
            },
        });
        expect(Object.isFrozen(retained.diagnostics[0])).toBe(true);
        expect(Object.isFrozen(retained.diagnostics[0]?.details)).toBe(true);
        expect(Object.isFrozen(
            (retained.diagnostics[0]?.details as { nested: object }).nested,
        )).toBe(true);
        expect(Object.isFrozen(retained.diagnostics[0]?.remediation)).toBe(true);
    });

    it('isolates and diagnoses immediate and transition observer failures without redelivery', async () => {
        const { servers } = createHarness();
        const handle = await servers.supervise(externalSpec('observer-failure'));
        const healthyObserver = vi.fn();
        const immediateFailure = vi.fn(() => {
            throw new Error('private immediate observer failure');
        });
        const transitionFailure = vi.fn((snapshot: ManagedServiceProcessSnapshot) => {
            if (snapshot.state === 'stopped') {
                throw new Error('private transition observer failure');
            }
        });

        handle.observe!(healthyObserver);
        handle.observe!(immediateFailure);
        handle.observe!(transitionFailure);
        await handle.stop();

        expect(immediateFailure).toHaveBeenCalledOnce();
        expect(transitionFailure).toHaveBeenCalledTimes(2);
        expect(handle.snapshot().diagnostics).toEqual([
            {
                code: 'plugin_managed_service_observer_failed',
                severity: 'warning',
            },
            {
                code: 'plugin_managed_service_observer_failed',
                severity: 'warning',
            },
        ]);
        expect(JSON.stringify(handle.snapshot())).not.toMatch(
            /private (?:immediate|transition) observer failure/u,
        );
        expect(healthyObserver).toHaveBeenLastCalledWith(handle.snapshot());
    });

    it('publishes durable-log truncation through the existing service diagnostics', async () => {
        await withTempDir('managed-log-diagnostic-', async (rootDir) => {
            const process = createProcess();
            let emit: Parameters<PluginProcessHandle['onOutput']>[0] | undefined;
            vi.mocked(process.onOutput).mockImplementation((listener) => {
                emit = listener;
                return { dispose() {} };
            });
            const host = createManagedServiceProcessSupervisorHost({
                durability: createManagedServiceDurabilityOwner({ rootDir, maxLogBytes: 512 }),
                captureProcessStartIdentity: async (pid) => `${pid}:1000`,
            });
            const services = host.bind({ occurrenceId: 'logs', pluginId: 'fixture.plugin', contributionId: 'fixture.agent',
                sessionId: 'session-logs', sourceCustody: { kind: 'development', registeredRootId: 'fixture-root' },
                isOccurrenceCurrent: () => true, exec: createExec([process]) });
            const handle = await services.supervise(managedSpec('logged', { durableLog: { enabled: true, keepCount: 1 } }));
            try {
                expect(handle.snapshot().diagnostics).toEqual([]);
                emit?.({ sequence: 1, stream: 'stdout', data: new TextEncoder().encode('a'.repeat(1_024)) });
                expect(handle.snapshot().diagnostics).toContainEqual(expect.objectContaining({
                    code: 'plugin_managed_service_log_truncated', severity: 'warning',
                }));
                emit?.({ sequence: 2, stream: 'stderr', data: new TextEncoder().encode('b'.repeat(1_024)) });
                expect(handle.snapshot().diagnostics.filter(item => item.code === 'plugin_managed_service_log_truncated')).toHaveLength(1);
                expect(handle.snapshot().state).toBe('healthy');
            } finally {
                await handle.dispose();
            }
        });
    });

    it('launches with authored durable-log retention beyond the former fifty-log ceiling', async () => {
        await withTempDir('managed-authored-log-retention-', async rootDir => {
            const spec = normalizeManagedServiceSpec({
                id: 'logged',
                mode: { kind: 'spawn', launch: { executable: { kind: 'systemTool', id: 'fixture.server' } }, endpoint: { kind: 'none' } },
                durableLog: { enabled: true, keepCount: 51 },
            });
            const host = createManagedServiceProcessSupervisorHost({
                durability: createManagedServiceDurabilityOwner({ rootDir }),
                captureProcessStartIdentity: async pid => `${pid}:1000`,
            });
            const services = host.bind({ occurrenceId: 'authored-logs', pluginId: 'fixture.plugin', contributionId: 'fixture.agent',
                sessionId: 'session-logs', sourceCustody: { kind: 'development', registeredRootId: 'fixture-root' },
                isOccurrenceCurrent: () => true, exec: createExec() });
            const handle = await services.supervise(managedSpec(spec.id, { durableLog: spec.durableLog }));
            try {
                expect(handle.snapshot().state).toBe('healthy');
                const logs = await filesystemBoundary.readdir(join(rootDir, 'logs'));
                expect(logs.filter(name => name.endsWith('.log'))).toHaveLength(1);
            } finally { await handle.dispose(); }
        });
    });

    it('exposes its immutable custody owner', () => {
        const daemon = createManagedServiceProcessSupervisorHost({});
        const sessionRunner = createManagedServiceProcessSupervisorHost({
            custodyOwner: 'sessionRunner',
        });

        expect(daemon.custodyOwner).toBe('daemon');
        expect(sessionRunner.custodyOwner).toBe('sessionRunner');
        expect(Object.isFrozen(daemon)).toBe(true);
        expect(Object.isFrozen(sessionRunner)).toBe(true);
    });

    it('fails closed before spawning a Windows managed service when atomic tree containment is unavailable', async () => {
        const exec = createExec();
        const host = createManagedServiceProcessSupervisorHost({ platform: 'win32' });
        const servers = host.bind({
            occurrenceId: 'occurrenceId-windows-custody',
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent',
            isOccurrenceCurrent: () => true,
            exec,
        });

        await expect(servers.supervise(managedSpec('windows-managed'))).rejects.toMatchObject({
            code: 'plugin_managed_server_custody_failed',
        });
        expect(exec.spawn).not.toHaveBeenCalled();
    });

    it.each(['complete', 'cancel'] as const)('lets the native Windows custody owner settle a slow handshake: %s', async (outcome) => {
        vi.useFakeTimers();
        const startedAt = Date.now();
        const originalReadFile = (await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')).readFile;
        let observedHandshake = false;
        vi.spyOn(filesystemBoundary, 'readFile').mockImplementation(async (path, options) => {
            if (String(path).includes('.happier-svc09-custody-')) {
                observedHandshake = true;
                if (outcome === 'complete' && Date.now() >= startedAt + 6_000) {
                    return JSON.stringify({ v: 1, pid: 42, job: createWindowsJobCustodyName('slow-windows') });
                }
                throw Object.assign(new Error('Handshake not published'), { code: 'ENOENT' });
            }
            return await originalReadFile(path, options);
        });
        const process = createProcess();
        const host = createManagedServiceProcessSupervisorHost({ platform: 'win32',
            createInstanceId: () => 'slow-windows', resolveProcessCustodyRuntimeExecutable: () => 'C:\\fixture\\custody.exe' });
        const servers = host.bind({ occurrenceId: 'windows-custody', pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent', isOccurrenceCurrent: () => true, exec: createExec([process]) });
        const caller = new AbortController();
        const pending = servers.supervise(managedSpec('windows-managed'), { signal: caller.signal })
            .then(handle => ({ handle }), error => ({ error }));
        await vi.advanceTimersByTimeAsync(6_000);
        expect(observedHandshake).toBe(true);
        if (outcome === 'cancel') {
            caller.abort('caller cancelled');
            await vi.advanceTimersByTimeAsync(20);
            expect(await pending).toMatchObject({ error: { code: 'plugin_managed_server_aborted' } });
            expect(process.dispose).toHaveBeenCalledOnce();
        } else {
            const result = await pending;
            expect(result).toMatchObject({ handle: { snapshot: expect.any(Function) } });
            if ('handle' in result) await result.handle.dispose();
        }
    });

    it('immediately publishes the current snapshot to a new observer', async () => {
        const { servers } = createHarness();
        const handle = await servers.supervise(externalSpec('attached'));
        const observe = vi.fn();

        handle.observe!(observe);

        expect(observe).toHaveBeenCalledOnce();
        expect(observe).toHaveBeenCalledWith(handle.snapshot());
    });

    it('does not dispatch a health probe after its host-private header lease becomes stale', async () => {
        const fetch = vi.fn(async () =>
            new Response('', { status: 200 }));
        const host = createManagedServiceProcessSupervisorHost({ fetch });
        const servers = host.bind({
            occurrenceId: 'occurrenceId-stale-health-lease',
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent',
            isOccurrenceCurrent: () => true,
            exec: createExec(),
        });
        const isCurrent = vi.fn(async () => false);
        const handle = await servers.supervise({
            ...externalSpec('attached-stale-health-lease'),
            healthCheck: {
                kind: 'http',
                target: { kind: 'serverPath', path: '/health' },
                timeoutMs: 5_000,
                resolveHeaders: async () => Object.freeze({
                    headers: Object.freeze({ authorization: 'Basic stale' }),
                    isCurrent,
                }),
            },
        });

        await expect(handle.waitUntilHealthy({ timeoutMs: 1 })).rejects
            .toMatchObject({ code: 'plugin_managed_server_health_timeout' });
        expect(isCurrent).toHaveBeenCalled();
        expect(fetch).not.toHaveBeenCalled();
        await handle.dispose();
    });

    it.each([
        {
            label: 'released V2 server info',
            responses: [new Response(JSON.stringify({
                version: '2.0.15',
                pid: 42,
                urls: [],
                paths: { data: '/tmp/opencode' },
            }), { status: 200, headers: { 'content-type': 'application/json' } })],
            expectedPaths: ['/api/info'],
        },
        {
            label: 'retained V1 health marker',
            responses: [
                new Response(JSON.stringify({ error: 'not found' }), { status: 404 }),
                new Response(JSON.stringify({ healthy: true }), {
                    status: 200,
                    headers: { 'content-type': 'application/json' },
                }),
            ],
            expectedPaths: ['/api/info', '/global/health'],
        },
    ])('admits $label through one authenticated ordered health attempt', async ({ responses, expectedPaths }) => {
        const paths: string[] = [];
        const authorizationValues: string[] = [];
        const isCurrent = vi.fn(async () => true);
        const fetch = vi.fn(async (input: Parameters<typeof globalThis.fetch>[0], init?: RequestInit) => {
            paths.push(new URL(String(input)).pathname);
            authorizationValues.push(new Headers(init?.headers).get('authorization') ?? '');
            return responses.shift() ?? new Response('', { status: 500 });
        });
        const host = createManagedServiceProcessSupervisorHost({ fetch });
        const servers = host.bind({
            occurrenceId: 'occurrenceId-ordered-health',
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent',
            isOccurrenceCurrent: () => true,
            exec: createExec(),
        });
        const healthCheck: ManagedServiceProcessHealthCheck = {
            kind: 'http',
            alternatives: [
                {
                    target: { kind: 'serverPath', path: '/api/info' },
                    response: {
                        kind: 'jsonObject',
                        required: {
                            version: 'nonEmptyString',
                            pid: 'nonNegativeInteger',
                            urls: 'array',
                            paths: 'object',
                        },
                    },
                },
                {
                    target: { kind: 'serverPath', path: '/global/health' },
                    response: { kind: 'jsonObject', required: { healthy: 'true' } },
                },
            ],
            resolveHeaders: async () => ({
                headers: { authorization: 'Basic exact-credential' },
                isCurrent,
            }),
            timeoutMs: 5_000,
        };
        const handle = await servers.supervise({
            ...externalSpec('attached-ordered-health'),
            healthCheck,
        });

        await expect(handle.waitUntilHealthy({ timeoutMs: 30_000 }))
            .resolves.toMatchObject({ state: 'healthy' });
        expect(paths).toEqual(expectedPaths);
        expect(authorizationValues).toEqual(expectedPaths.map(() => 'Basic exact-credential'));
        expect(isCurrent).toHaveBeenCalledTimes(expectedPaths.length);
        await handle.dispose();
    });

    it('resolves a fresh credential lease for each ordered health alternative', async () => {
        const firstLeaseCurrent = vi.fn()
            .mockResolvedValueOnce(true)
            .mockResolvedValueOnce(false);
        let leaseResolution = 0;
        const resolveHeaders = vi.fn(async () => {
            leaseResolution += 1;
            return leaseResolution === 1 ? {
                headers: { authorization: 'Basic first-lease' },
                isCurrent: firstLeaseCurrent,
            } : {
                headers: { authorization: 'Basic rotated-lease' },
                isCurrent: async () => true,
            };
        });
        const requests: Array<{ path: string; authorization: string | null }> = [];
        const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
            requests.push({
                path: new URL(String(input)).pathname,
                authorization: new Headers(init?.headers).get('authorization'),
            });
            return requests.length === 1
                ? new Response('', { status: 404 })
                : new Response(JSON.stringify({ healthy: true }), {
                    status: 200,
                    headers: { 'content-type': 'application/json' },
                });
        });
        const services = createManagedServiceProcessSupervisorHost({ fetch }).bind({
            occurrenceId: 'occurrenceId-rotated-health-lease',
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent',
            isOccurrenceCurrent: () => true,
            exec: createExec(),
        });
        const healthCheck: ManagedServiceProcessHealthCheck = {
            kind: 'http',
            alternatives: [{
                target: { kind: 'serverPath', path: '/api/info' },
                response: {
                    kind: 'jsonObject',
                    required: { version: 'nonEmptyString' },
                },
            }, {
                target: { kind: 'serverPath', path: '/global/health' },
                response: {
                    kind: 'jsonObject',
                    required: { healthy: 'true' },
                },
            }],
            resolveHeaders,
            timeoutMs: 5_000,
        };
        const handle = await services.supervise({
            ...externalSpec('attached-rotated-health-lease'),
            healthCheck,
        });

        await expect(handle.waitUntilHealthy({ timeoutMs: 30_000 }))
            .resolves.toMatchObject({ state: 'healthy' });
        expect(resolveHeaders).toHaveBeenCalledTimes(2);
        expect(firstLeaseCurrent).toHaveBeenCalledOnce();
        expect(requests).toEqual([
            { path: '/api/info', authorization: 'Basic first-lease' },
            { path: '/global/health', authorization: 'Basic rotated-lease' },
        ]);
        await handle.dispose();
    });

    it.each([
        ['unrelated HTML', new Response('<html>ok</html>', { status: 200, headers: { 'content-type': 'text/html' } })],
        ['wrong JSON shape', new Response(JSON.stringify({ version: '2.0.15' }), { status: 200, headers: { 'content-type': 'application/json' } })],
        ['authentication rejection', new Response('', { status: 401 })],
    ])('does not admit an ordered health alternative from %s', async (_label, firstResponse) => {
        let fetchCalls = 0;
        const fetch = vi.fn<TestFetchBoundary>(async () => {
            fetchCalls += 1;
            return fetchCalls === 1
                ? firstResponse
                : new Response(JSON.stringify({ healthy: false }), {
                    status: 200,
                    headers: { 'content-type': 'application/json' },
                });
        });
        const host = createManagedServiceProcessSupervisorHost({
            fetch: (input, init) => fetch(input, init),
        });
        const servers = host.bind({
            occurrenceId: 'occurrenceId-invalid-ordered-health',
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent',
            isOccurrenceCurrent: () => true,
            exec: createExec(),
        });
        const healthCheck: ManagedServiceProcessHealthCheck = {
            kind: 'http',
            alternatives: [
                {
                    target: { kind: 'serverPath', path: '/api/info' },
                    response: {
                        kind: 'jsonObject',
                        required: {
                            version: 'nonEmptyString',
                            pid: 'nonNegativeInteger',
                            urls: 'array',
                            paths: 'object',
                        },
                    },
                },
                {
                    target: { kind: 'serverPath', path: '/global/health' },
                    response: { kind: 'jsonObject', required: { healthy: 'true' } },
                },
            ],
            timeoutMs: 5_000,
        };
        const handle = await servers.supervise({
            ...externalSpec('attached-invalid-ordered-health'),
            healthCheck,
        });

        await expect(handle.waitUntilHealthy({ timeoutMs: 100 }))
            .rejects.toMatchObject({ code: 'plugin_managed_server_health_timeout' });
        expect(fetch.mock.calls.length).toBeGreaterThanOrEqual(2);
        expect(fetch.mock.calls.slice(0, 2).map(([input]) => (
            new URL(String(input)).pathname
        ))).toEqual(['/api/info', '/global/health']);
        await handle.dispose();
    });

    it('joins a concurrent endpoint publication before disposal releases its projection', async () => {
        const publication = deferred<string>();
        const durability = createDurability();
        durability.publishEndpointProjection.mockImplementationOnce(
            async () => await publication.promise,
        );
        const host = createManagedServiceProcessSupervisorHost({
            createInstanceId: () => 'opaque-publication-race',
            durability,
            fetch: vi.fn(async () => new Response('', { status: 200 })),
        });
        const servers = host.bind({
            occurrenceId: 'occurrenceId-publication-race',
            sourceCustody: { kind: 'development', registeredRootId: 'fixture-plugin-root' },
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent',
            sessionId: 'session-publication-race',
            isOccurrenceCurrent: () => true,
            exec: createExec(),
        });
        const handle = await servers.supervise({
            ...externalSpec('attached-publication-race'),
            healthCheck: {
                kind: 'http',
                target: { kind: 'serverPath', path: '/health' },
                timeoutMs: 5_000,
            },
        });

        const healthy = handle.waitUntilHealthy({ timeoutMs: 30_000 });
        await vi.waitFor(() => {
            expect(durability.publishEndpointProjection).toHaveBeenCalledOnce();
        });
        const disposal = handle.dispose();
        const earlyDisposal = await Promise.race([
            disposal.then(() => 'settled' as const),
            new Promise<'pending'>((resolve) => {
                setTimeout(() => resolve('pending'), 0);
            }),
        ]);

        expect(earlyDisposal).toBe('pending');
        expect(durability.releaseEndpointProjection).not.toHaveBeenCalled();

        publication.resolve('d'.repeat(64));
        await expect(disposal).resolves.toBeUndefined();
        await expect(healthy).rejects.toMatchObject({
            code: 'plugin_managed_server_stopped',
        });
        expect(durability.releaseEndpointProjection).toHaveBeenCalledOnce();
        expect(durability.releaseEndpointProjection).toHaveBeenCalledWith({
            instanceId: 'opaque-publication-race',
            projectionToken: 'd'.repeat(64),
            sessionId: 'session-publication-race',
            pluginId: 'fixture.plugin',
        });
        expect(handle.snapshot().state).toBe('stopped');
    });

    it('never joins equal managed-service ids across distinct Session custody scopes', async () => {
        const firstProcess = createProcess(4101);
        const secondProcess = createProcess(4102);
        const exec = createExec([firstProcess, secondProcess]);
        const host = createManagedServiceProcessSupervisorHost({
            createInstanceId: (() => {
                let next = 0;
                return () => `opaque-session-${++next}`;
            })(),
        });
        const bindSession = (sessionId: string) => host.bind({
            occurrenceId: 'occurrenceId-session-scope',
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.plugin/providers/gateway',
            sessionId,
            isOccurrenceCurrent: () => true,
            exec,
        });

        const first = await bindSession('session-one').supervise(
            managedSpec('gateway'),
        );
        const second = await bindSession('session-two').supervise(
            managedSpec('gateway'),
        );

        expect(second).not.toBe(first);
        expect(first.snapshot().instanceId).toBe('opaque-session-1');
        expect(second.snapshot().instanceId).toBe('opaque-session-2');
        expect(exec.spawn).toHaveBeenCalledTimes(2);

        await Promise.all([first.dispose(), second.dispose()]);
    });


    it('authorizes a pre-turn runner-owned launch before spawn and publishes only the exact runner process', async () => {
        const durability = createDurability();
        const process = createProcess(5151);
        const exec = createExec([process]);
        const authorizeManagedSpawn = vi.fn(async () => Object.freeze({
            mode: 'managedSpawn' as const,
            launch: Object.freeze({
                kind: 'daemonResolved' as const,
                value: Object.freeze({
                    command: '/managed/fixture-server',
                }),
            }),
        }));
        const placeholder =
            'happier_runner_placeholder_AAAAAAAAAAAAAAAAAAAAAAAAAAA';
        const credential = 'runner-owned-secret';
        const transformRunnerManagedSpawnEnvironment = vi.fn(
            (environment: Readonly<Record<string, string>>) =>
                Object.freeze({
                    ...environment,
                    PROVIDER_KEY:
                        environment.PROVIDER_KEY === placeholder
                            ? credential
                            : environment.PROVIDER_KEY,
                }),
        );
        const host = createManagedServiceProcessSupervisorHost({
            createInstanceId: () => 'opaque-runner',
            durability,
            custodyOwner: 'sessionRunner',
            authorizeRunnerSupervision: authorizeManagedSpawn,
            transformRunnerManagedSpawnEnvironment,
            installPreauthorizedSpawn: () =>
                Object.freeze({ dispose() {} }),
            captureProcessStartIdentity: async () => 'runner-process-start',
        });
        const servers = host.bind({
            occurrenceId: 'runner-occurrenceId',
            sourceCustody: { kind: 'development', registeredRootId: 'fixture-plugin-root' },
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.plugin/agents/fixture',
            sessionId: 'session-1',
            isOccurrenceCurrent: () => true,
            exec,
        });

        const handle = await servers.supervise(managedSpec(
            'runner-server',
            {
                launch: {
                    executable: {
                        kind: 'systemTool',
                        id: 'fixture.server',
                    },
                    args: ['serve'],
                    env: { PROVIDER_KEY: placeholder },
                },
            },
        ));

        expect(authorizeManagedSpawn).toHaveBeenCalledBefore(exec.spawn);
        expect(authorizeManagedSpawn).toHaveBeenCalledWith(expect.objectContaining({
            sessionId: 'session-1',
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.plugin/agents/fixture',
            serverId: 'runner-server',
            occurrenceId: 'runner-occurrenceId',
            executable: { kind: 'systemTool', id: 'fixture.server' },
            environmentKeys: ['PROVIDER_KEY'],
        }));
        expect(JSON.stringify(authorizeManagedSpawn.mock.calls))
            .not.toContain(credential);
        expect(transformRunnerManagedSpawnEnvironment)
            .toHaveBeenCalledOnce();
        expect(exec.spawn).toHaveBeenCalledWith(
            expect.objectContaining({
                env: { PROVIDER_KEY: credential },
            }),
            expect.anything(),
        );
        expect(durability.publishEndpointProjection).toHaveBeenCalledWith(
            expect.objectContaining({
                custodyOwner: 'sessionRunner',
                process: {
                    pid: 5151,
                    startIdentity: 'runner-process-start',
                },
            }),
        );

        await handle.dispose();
        expect(durability.releaseEndpointProjection).toHaveBeenCalledTimes(1);
    });

    it('keeps a no-health managed spawn unhealthy and unpublished after terminal settlement during establishment', async () => {
        const processResult = deferred<PluginProcessResult>();
        const process = createProcess(4242, processResult);
        const exec = createExec([process]);
        const identityGate = deferred<void>();
        const durability = createDurability();
        const host = createManagedServiceProcessSupervisorHost({
            createInstanceId: () => 'opaque-terminal-no-health',
            durability,
            // Suspending exact-process identity capture keeps establishment
            // open while the supervised process settles, so the readiness
            // decision at the end of establishment races a terminal fact.
            captureProcessStartIdentity: async () => {
                await identityGate.promise;
                return 'start-4242';
            },
        });
        const servers = host.bind({
            occurrenceId: 'occurrenceId-terminal',
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent',
            sessionId: 'session-terminal',
            isOccurrenceCurrent: () => true,
            exec,
        });

        const supervision = servers.supervise(managedSpec('terminal-server'));
        await new Promise((resolve) => setTimeout(resolve, 25));
        processResult.resolve(CLEAN_EXIT);
        await new Promise((resolve) => setTimeout(resolve, 25));
        identityGate.resolve();

        const handle = await supervision;
        expect(handle.snapshot().state).toBe('unhealthy');
        expect(handle.snapshot().diagnostics.map(({ code }) => code))
            .toContain('plugin_managed_server_process_exited');
        expect(durability.publishEndpointProjection).not.toHaveBeenCalled();
        await expect(handle.waitUntilHealthy({ timeoutMs: 30_000 })).rejects
            .toMatchObject({ code: 'plugin_managed_server_process_exited' });
    });

    it('resolves an authorized packaged runtime from the surviving runner snapshot after daemon authorization', async () => {
        const process = createProcess(5252);
        const exec = createExec([process]);
        const executable = Object.freeze({
            kind: 'packaged-runtime-binary' as const,
            directorySegments: Object.freeze(['providers', 'gateway']),
            executableBaseName: 'gateway',
        });
        const authorizeManagedSpawn = vi.fn(async () => Object.freeze({
            mode: 'managedSpawn' as const,
            launch: Object.freeze({
                kind: 'runnerPackagedRuntime' as const,
            }),
        }));
        const resolveRunnerPackagedRuntimeExecutable = vi.fn(
            async () => '/runner-p/assets/providers/gateway/gateway',
        );
        const installPreauthorizedSpawn = vi.fn((
            _exec,
            _request,
            launch,
        ) => {
            expect(launch.command).toBe(
                '/runner-p/assets/providers/gateway/gateway',
            );
            expect(JSON.stringify(launch)).not.toContain('/daemon-q/');
            return Object.freeze({ dispose() {} });
        });
        const host = createManagedServiceProcessSupervisorHost({
            createInstanceId: () => 'opaque-runner-p',
            custodyOwner: 'sessionRunner',
            authorizeRunnerSupervision: authorizeManagedSpawn,
            resolveRunnerPackagedRuntimeExecutable,
            installPreauthorizedSpawn,
            captureProcessStartIdentity: async () => 'runner-p-start',
        });
        const servers = host.bind({
            occurrenceId: 'runner-occurrenceId-p',
            pluginId: 'happier.provider.cliproxyapi',
            contributionId:
                'happier.provider.cliproxyapi/providers/cliproxyapi',
            operationId: 'provider-operation-p',
            sessionId: 'session-p',
            isOccurrenceCurrent: () => true,
            exec,
        });

        const handle = await servers.supervise(managedSpec(
            'cliproxyapi',
            {
                launch: {
                    executable,
                    args: ['serve'],
                },
            },
        ));

        expect(authorizeManagedSpawn).toHaveBeenCalledBefore(
            resolveRunnerPackagedRuntimeExecutable,
        );
        expect(authorizeManagedSpawn).toHaveBeenCalledWith(
            expect.objectContaining({ executable }),
        );
        expect(resolveRunnerPackagedRuntimeExecutable)
            .toHaveBeenCalledWith(executable);
        expect(installPreauthorizedSpawn).toHaveBeenCalledOnce();
        expect(exec.spawn).toHaveBeenCalledOnce();
        await handle.dispose();
    });

    it('terminates a runner-owned child exactly once when endpoint publication fails without retrying', async () => {
        const durability = createDurability();
        durability.publishEndpointProjection.mockRejectedValueOnce(
            new Error('daemon changed before publication'),
        );
        const process = createProcess(6161);
        const exec = createExec([process]);
        const authorizeManagedSpawn = vi.fn(async () => Object.freeze({
            mode: 'managedSpawn' as const,
            launch: Object.freeze({
                kind: 'daemonResolved' as const,
                value: Object.freeze({
                    command: '/managed/fixture-server',
                }),
            }),
        }));
        const host = createManagedServiceProcessSupervisorHost({
            createInstanceId: () => 'opaque-runner-publication-failure',
            durability,
            custodyOwner: 'sessionRunner',
            authorizeRunnerSupervision: authorizeManagedSpawn,
            installPreauthorizedSpawn: () =>
                Object.freeze({ dispose() {} }),
            captureProcessStartIdentity: async () => 'runner-process-start',
        });
        const servers = host.bind({
            occurrenceId: 'runner-occurrenceId',
            sourceCustody: { kind: 'development', registeredRootId: 'fixture-plugin-root' },
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.plugin/agents/fixture',
            sessionId: 'session-1',
            isOccurrenceCurrent: () => true,
            exec,
        });

        await expect(servers.supervise(managedSpec('runner-server')))
            .rejects.toThrow('daemon changed before publication');

        expect(authorizeManagedSpawn).toHaveBeenCalledTimes(1);
        expect(exec.spawn).toHaveBeenCalledTimes(1);
        expect(durability.publishEndpointProjection).toHaveBeenCalledTimes(1);
        expect(process.dispose).toHaveBeenCalledTimes(1);
    });

    it('terminates the spawned process when durable log setup fails', async () => {
        const durability = createDurability();
        durability.openLog.mockRejectedValueOnce(new Error('log unavailable'));
        const process = createProcess(4242);
        const host = createManagedServiceProcessSupervisorHost({
            createInstanceId: () => 'opaque-log-failure',
            durability,
            captureProcessStartIdentity: async () => 'os-start-token',
        });
        const servers = host.bind({
            occurrenceId: 'occurrenceId-7',
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent',
            isOccurrenceCurrent: () => true,
            exec: createExec([process]),
        });

        await expect(servers.supervise(managedSpec('server', {
            durableLog: { enabled: true, keepCount: 50 },
        }))).rejects.toMatchObject({ code: 'plugin_managed_server_custody_failed' });
        expect(process.dispose).toHaveBeenCalledTimes(1);
    });

    it('registers every host-Basic representation with durable-log redaction without treating the username as secret', async () => {
        const durability = createDurability();
        const process = createProcess(4_243);
        const password = 'host-private-password';
        const usernameAndPassword = `opencode:${password}`;
        const basicPayload = Buffer.from(usernameAndPassword).toString(
            'base64',
        );
        const authorization = `Basic ${basicPayload}`;
        const host = createManagedServiceProcessSupervisorHost({
            createInstanceId: () => 'opaque-basic-redaction',
            durability,
            captureProcessStartIdentity: async () => 'os-start-token',
        });
        const servers = host.bind({
            occurrenceId: 'occurrenceId-basic-redaction',
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent',
            isOccurrenceCurrent: () => true,
            exec: createExec([process]),
        });

        const handle = await servers.supervise(managedSpec('server', {
            mode: {
                kind: 'managedSpawn',
                host: '127.0.0.1',
                port: 49_152,
                credential: {
                    environment: {
                        name: 'OPENCODE_SERVER_PASSWORD',
                        value: password,
                    },
                    httpHeader: {
                        name: 'authorization',
                        value: authorization,
                    },
                },
            },
            durableLog: { enabled: true, keepCount: 50 },
        }));

        const secretValues = durability.openLog.mock.calls[0]?.[0]
            ?.secretValues;
        expect(secretValues).toEqual(expect.arrayContaining([
            password,
            usernameAndPassword,
            basicPayload,
            authorization,
        ]));
        expect(secretValues).not.toContain('opencode');
        await handle.dispose();
    });

    it('aggregates bounded sibling failures and retries only incomplete cleanup phases', async () => {
        const durability = createDurability();
        const closeLog = vi.fn(async () => undefined);
        durability.openLog.mockResolvedValueOnce({
            path: '/private/log/path',
            write: () => undefined,
            close: closeLog,
        });
        const processResult = deferred<PluginProcessResult>();
        const process = createProcess(4242, processResult);
        process.dispose
            .mockRejectedValueOnce(new Error('/private/process/path'))
            .mockImplementationOnce(async () => {
                processResult.resolve(CLEAN_EXIT);
            });
        const disposeOutput = vi.fn()
            .mockImplementationOnce(() => { throw new Error('/private/output/path'); })
            .mockImplementation(() => undefined);
        vi.mocked(process.onOutput).mockReturnValue({ dispose: disposeOutput });
        const host = createManagedServiceProcessSupervisorHost({
            createInstanceId: () => 'opaque-cleanup-retry',
            durability,
            captureProcessStartIdentity: async () => 'os-start-token',
        });
        const servers = host.bind({
            occurrenceId: 'occurrenceId-cleanup-retry',
            sourceCustody: { kind: 'development', registeredRootId: 'fixture-plugin-root' },
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent',
            sessionId: 'session-cleanup-retry',
            isOccurrenceCurrent: () => true,
            exec: createExec([process]),
        });
        const handle = await servers.supervise(managedSpec('server', {
            durableLog: { enabled: true, keepCount: 50 },
        }));

        const first = await handle.dispose().then(
            () => null,
            (error: unknown) => error,
        );
        expect(first).toMatchObject({
            code: 'plugin_managed_server_termination_incomplete',
            retryable: true,
        });
        expect(String(first)).not.toMatch(/private|path/u);
        // Without a terminal process fact the supervisor retains every sibling
        // phase that could erase its exact retry/custody record.
        expect(disposeOutput).not.toHaveBeenCalled();
        expect(process.dispose).toHaveBeenCalledTimes(1);
        expect(closeLog).not.toHaveBeenCalled();
        expect(durability.releaseEndpointProjection).not.toHaveBeenCalled();

        const second = await handle.dispose().then(
            () => null,
            (error: unknown) => error,
        );
        expect(second).toBeInstanceOf(AggregateError);
        expect(second).toMatchObject({
            code: 'plugin_managed_server_cleanup_failed',
        });
        expect((second as AggregateError).errors).toMatchObject([{
            details: { phase: 'outputSubscription' },
        }]);
        await expect(handle.dispose()).resolves.toBeUndefined();
        expect(disposeOutput).toHaveBeenCalledTimes(2);
        expect(process.dispose).toHaveBeenCalledTimes(2);
        expect(closeLog).toHaveBeenCalledTimes(1);
        expect(durability.releaseEndpointProjection).toHaveBeenCalledTimes(1);
    });

    it('registers post-acquisition cleanup before failure and retries only failed sibling phases', async () => {
        const durability = createDurability();
        const closeLog = vi.fn()
            .mockRejectedValueOnce(new Error('/private/log-secret'))
            .mockResolvedValueOnce(undefined);
        durability.openLog.mockResolvedValueOnce({
            path: '/private/log/path',
            write: () => undefined,
            close: closeLog,
        });
        durability.publishEndpointProjection.mockRejectedValueOnce(
            Object.assign(new Error('/private/projection-secret'), { code: 'EACCES' }),
        );
        const processResult = deferred<PluginProcessResult>();
        const process = createProcess(4_243, processResult);
        process.dispose
            .mockRejectedValueOnce(new Error('/private/process-secret'))
            .mockImplementationOnce(async () => {
                processResult.resolve(CLEAN_EXIT);
            });
        const disposeOutput = vi.fn()
            .mockImplementationOnce(() => {
                throw new Error('/private/output-secret');
            })
            .mockImplementation(() => undefined);
        vi.mocked(process.onOutput).mockReturnValue({
            dispose: disposeOutput,
        });
        const host = createManagedServiceProcessSupervisorHost({
            createInstanceId: () => 'post-acquisition-cleanup',
            durability,
            captureProcessStartIdentity: async () => 'os-start-token',
        });
        const servers = host.bind({
            occurrenceId: 'occurrenceId-post-acquisition-cleanup',
            sourceCustody: { kind: 'development', registeredRootId: 'fixture-plugin-root' },
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent',
            sessionId: 'session-post-acquisition-cleanup',
            isOccurrenceCurrent: () => true,
            exec: createExec([process]),
        });
        let retainedCleanup: (() => Promise<void>) | null = null;
        const options = {
            registerEstablishmentCleanup(cleanup: () => Promise<void>) {
                retainedCleanup = cleanup;
                return Object.freeze({ release() {
                    retainedCleanup = null;
                } });
            },
        };

        const error = await servers.supervise(managedSpec('server', {
            durableLog: { enabled: true, keepCount: 50 },
        }), options).then(
            () => null,
            (failure: unknown) => failure,
        );

        expect(error).toBeInstanceOf(AggregateError);
        expect(error).toMatchObject({
            code: 'plugin_managed_server_cleanup_failed',
            failureCause: { phase: 'managed_service.establishment', errorCode: 'EACCES' },
        });
        expect(JSON.stringify(error)).not.toContain('/private/');
        expect((error as AggregateError).errors).toMatchObject([
            {
                details: { phase: 'establishment' },
            },
            {
                details: { phase: 'establishment' },
            },
        ]);
        expect(String(error)).not.toMatch(/private|secret|path/u);
        expect(
            (error as AggregateError).errors.map(String).join('\n'),
        ).not.toMatch(/private|secret|path/u);
        expect(retainedCleanup).not.toBeNull();
        expect(disposeOutput).not.toHaveBeenCalled();
        expect(process.dispose).toHaveBeenCalledOnce();
        expect(closeLog).not.toHaveBeenCalled();

        await expect(retainedCleanup!()).rejects.toMatchObject({
            code: 'plugin_managed_server_cleanup_failed',
        });
        await expect(retainedCleanup!()).resolves.toBeUndefined();
        expect(disposeOutput).toHaveBeenCalledTimes(2);
        expect(process.dispose).toHaveBeenCalledTimes(2);
        expect(closeLog).toHaveBeenCalledTimes(2);
    });


    it('uses the invocation-scoped exec authority instead of one ambient host exec owner', async () => {
        const firstExec = createExec([createProcess(101)]);
        const secondExec = createExec([createProcess(202)]);
        const host = createManagedServiceProcessSupervisorHost({
            createInstanceId: (() => {
                let next = 0;
                return () => `opaque-scoped-${++next}`;
            })(),
        });
        const first = host.bind({
            occurrenceId: 'occurrenceId-scoped',
            pluginId: 'fixture.plugin',
            contributionId: 'first',
            isOccurrenceCurrent: () => true,
            exec: firstExec,
        });
        const second = host.bind({
            occurrenceId: 'occurrenceId-scoped',
            pluginId: 'fixture.plugin',
            contributionId: 'second',
            isOccurrenceCurrent: () => true,
            exec: secondExec,
        });

        const firstHandle = await first.supervise(managedSpec('server'));
        const secondHandle = await second.supervise(managedSpec('server', {
            mode: { kind: 'managedSpawn', host: '127.0.0.1', port: 49153 },
        }));

        expect(firstExec.spawn).toHaveBeenCalledTimes(1);
        expect(secondExec.spawn).toHaveBeenCalledTimes(1);
        expect(firstHandle.snapshot().pid).toBe(101);
        expect(secondHandle.snapshot().pid).toBe(202);
        await Promise.all([
            firstHandle.dispose(),
            secondHandle.dispose(),
        ]);
    });

    it('issues a new opaque id for managed replacement even when PID and endpoint are reused', async () => {
        const firstProcess = createProcess(73);
        const secondProcess = createProcess(73);
        const { servers } = createHarness([firstProcess, secondProcess]);

        const first = await servers.supervise(managedSpec('server'));
        expect(first.snapshot().instanceId).toBe('opaque-1');
        await first.dispose();

        const replacement = await servers.supervise(managedSpec('server'));
        expect(replacement.snapshot()).toMatchObject({
            instanceId: 'opaque-2',
            pid: 73,
            port: 49152,
        });
        await replacement.dispose();
    });

    it('rejects a whitespace-only host-issued instance id before launching', async () => {
        const exec = createExec();
        const host = createManagedServiceProcessSupervisorHost({ createInstanceId: () => '   ' });
        const servers = host.bind({
            occurrenceId: 'occurrenceId-invalid-instance',
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent',
            isOccurrenceCurrent: () => true,
            exec,
        });

        await expect(servers.supervise(managedSpec('server'))).rejects.toMatchObject({
            code: 'plugin_managed_server_identity_failed',
        });
        expect(exec.spawn).not.toHaveBeenCalled();
    });


    it('joins managed stop with SVC08 disposal and makes disposal idempotent', async () => {
        const process = createProcess();
        const { servers } = createHarness([process]);
        const handle = await servers.supervise(managedSpec('server'));

        const [stop, disposeA, disposeB] = await Promise.all([
            handle.stop(),
            handle.dispose(),
            handle.dispose(),
        ]);

        expect(stop).toEqual({ status: 'stopped' });
        expect(process.dispose).toHaveBeenCalledTimes(1);
        expect(disposeA).toBeUndefined();
        expect(disposeB).toBeUndefined();
        expect(handle.snapshot().state).toBe('stopped');
    });

    it('retains managed process custody when disposal cannot prove termination', async () => {
        const terminal = deferred<PluginProcessResult>();
        let processIsTerminal = false;
        const process: PluginProcessHandle = Object.freeze({
            write: vi.fn(async () => undefined),
            closeStdin: vi.fn(async () => undefined),
            async waitForExit() { return (await this.wait()).termination; },
            wait: vi.fn(async () => await terminal.promise),
            onOutput: vi.fn(() => Object.freeze({ dispose: () => undefined })),
            dispose: vi.fn(async () => {
                if (!processIsTerminal) {
                    throw new PluginError({
                        code: 'plugin_exec_termination_incomplete',
                        message: 'Process tree remained live',
                    });
                }
            }),
        });
        associateSupervisedPluginProcessHandleForHost(process, { pid: 42 });
        const durability = createDurability();
        const host = createManagedServiceProcessSupervisorHost({
            createInstanceId: () => 'opaque-incomplete-termination',
            durability,
            captureProcessStartIdentity: async () => 'start-42',
        });
        const servers = host.bind({
            occurrenceId: 'occurrenceId-incomplete-termination',
            sourceCustody: { kind: 'development', registeredRootId: 'fixture-plugin-root' },
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent',
            sessionId: 'session-incomplete-termination',
            isOccurrenceCurrent: () => true,
            exec: createExec([process]),
        });
        const handle = await servers.supervise(managedSpec('server'));

        await expect(handle.stop()).resolves.toEqual({
            status: 'termination_incomplete',
        });
        expect(handle.snapshot().state).not.toBe('stopped');
        expect(durability.releaseEndpointProjection).not.toHaveBeenCalled();
        await expect(handle.dispose()).rejects.toMatchObject({
            code: 'plugin_managed_server_termination_incomplete',
        });

        processIsTerminal = true;
        terminal.resolve(CLEAN_EXIT);
        await terminal.promise;
        expect(durability.releaseEndpointProjection).not.toHaveBeenCalled();
        await expect(handle.dispose()).resolves.toBeUndefined();
        expect(durability.releaseEndpointProjection).toHaveBeenCalledOnce();
        expect(handle.snapshot().state).toBe('stopped');
    });






    it('rejects credential-bearing endpoints and stale occurrenceId lifetime before launch or attach', async () => {
        const { exec, host } = createHarness();
        const stale = host.bind({
            occurrenceId: 'occurrenceId-8',
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent',
            isOccurrenceCurrent: () => false,
            exec,
        });

        await expect(stale.supervise(externalSpec('stale'))).rejects.toMatchObject({ code: 'plugin_generation_stale' });
        const current = host.bind({
            occurrenceId: 'occurrenceId-9',
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent',
            isOccurrenceCurrent: () => true,
            exec,
        });
        await expect(current.supervise({
            id: 'credential-url',
            startupTimeoutMs: 30_000,
            watchdog: { intervalMs: 5_000, missedIntervals: 2 },
            mode: { kind: 'externalAttach', baseUrl: 'https://opencode:secret@example.com' },
        })).rejects.toMatchObject({ code: 'plugin_managed_server_endpoint_denied' });
        await expect(current.supervise({
            id: 'query-secret',
            startupTimeoutMs: 30_000,
            watchdog: { intervalMs: 5_000, missedIntervals: 2 },
            mode: { kind: 'externalAttach', baseUrl: 'http://127.0.0.1:49152?token=must-not-snapshot' },
        })).rejects.toMatchObject({ code: 'plugin_managed_server_endpoint_invalid' });
        await expect(current.supervise({
            id: 'unsupported-scheme',
            startupTimeoutMs: 30_000,
            watchdog: { intervalMs: 5_000, missedIntervals: 2 },
            mode: { kind: 'externalAttach', baseUrl: 'ftp://example.com' },
        })).rejects.toMatchObject({ code: 'plugin_managed_server_endpoint_denied' });
        await expect(current.supervise(managedSpec('wildcard', {
            mode: { kind: 'managedSpawn', host: '0.0.0.0', port: 49152 },
        }))).rejects.toMatchObject({ code: 'plugin_managed_server_endpoint_denied' });
        expect(exec.spawn).not.toHaveBeenCalled();
    });

    /**
     * User-declared plaintext endpoints stay local. Remote endpoints use
     * HTTPS, while a local server may use loopback HTTP.
     */
    it.each([
        ['a loopback host over plain http', 'http://127.0.0.1:4096', 4096],
        ['a remote host over https', 'https://opencode.example.com', 443],
        ['an explicit https port', 'https://opencode.example.com:8443', 8443],
        // A declared base path is routing authority: the endpoint behind a
        // reverse proxy only answers under its prefix, so a health path resolved
        // against the origin probes a route that is not the supervised service.
        ['a reverse-proxy path prefix', 'https://opencode.example.com/reverse/proxy', 443],
        ['a reverse-proxy prefix with a trailing slash', 'https://opencode.example.com/proxy/', 443],
    ])('attaches to a user-declared endpoint on %s', async (_label, baseUrl, port) => {
        const probed: string[] = [];
        const fetch = vi.fn(async (target: string | URL | Request) => {
            probed.push(typeof target === 'string' ? target : target.toString());
            return new Response('', { status: 200 });
        });
        const host = createManagedServiceProcessSupervisorHost({
            createInstanceId: () => 'opaque-attach',
            fetch,
        });
        const servers = host.bind({
            occurrenceId: 'occurrenceId-attach',
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent',
            isOccurrenceCurrent: () => true,
            exec: createExec(),
        });

        const handle = await servers.supervise({
            id: 'user-server',
            startupTimeoutMs: 30_000,
            watchdog: { intervalMs: 5_000, missedIntervals: 2 },
            mode: { kind: 'externalAttach', baseUrl },
            healthCheck: {
                kind: 'http',
                target: { kind: 'serverPath', path: '/global/health' },
                timeoutMs: 5_000,
            },
        });
        const snapshot = await handle.waitUntilHealthy({ timeoutMs: 30_000 });

        const canonicalBaseUrl = baseUrl.replace(/\/+$/, '');
        expect(snapshot.state).toBe('healthy');
        expect(snapshot.baseUrl).toBe(canonicalBaseUrl);
        expect(snapshot.port).toBe(port);
        expect(probed[0]).toBe(`${canonicalBaseUrl}/global/health`);
        await handle.dispose();
    });

    it('refuses a LAN HTTP attachment before a health probe can use it', async () => {
        const fetch = vi.fn(async () => new Response('', { status: 200 }));
        const host = createManagedServiceProcessSupervisorHost({ fetch });
        const servers = host.bind({
            occurrenceId: 'occurrenceId-attach',
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent',
            isOccurrenceCurrent: () => true,
            exec: createExec(),
        });

        await expect(servers.supervise({
            id: 'lan-http-server',
            startupTimeoutMs: 30_000,
            watchdog: { intervalMs: 5_000, missedIntervals: 2 },
            mode: {
                kind: 'externalAttach',
                baseUrl: 'http://192.168.1.50:4096',
            },
            healthCheck: {
                kind: 'http',
                target: { kind: 'serverPath', path: '/global/health' },
                timeoutMs: 5_000,
            },
        })).rejects.toMatchObject({
            code: 'plugin_managed_server_endpoint_denied',
        });
        expect(fetch).not.toHaveBeenCalled();
    });

    /**
     * Proof the relaxation is scoped to attach: a spawned service's endpoint is
     * a port this host allocated on this machine, so a declared non-loopback
     * base URL remains a defect.
     */
    it('keeps a spawned service pinned to a loopback endpoint', async () => {
        const { exec, servers } = createHarness();

        await expect(servers.supervise(managedSpec('lan-spawn', {
            mode: { kind: 'managedSpawn', baseUrl: 'http://192.168.1.50:4096' },
        }))).rejects.toMatchObject({ code: 'plugin_managed_server_endpoint_denied' });
        await expect(servers.supervise(managedSpec('tls-spawn', {
            mode: { kind: 'managedSpawn', baseUrl: 'https://127.0.0.1:4096' },
        }))).rejects.toMatchObject({ code: 'plugin_managed_server_endpoint_denied' });
        expect(exec.spawn).not.toHaveBeenCalled();
    });

    it.each([
        ['startup timeout', { startupTimeoutMs: 0 }, 'plugin_managed_server_timeout_invalid'],
        ['health timeout', {
            healthCheck: { kind: 'http' as const, timeoutMs: 0 },
        }, 'plugin_managed_server_health_timeout_invalid'],
        ['watchdog interval', {
            watchdog: { intervalMs: 0, missedIntervals: 1 },
        }, 'plugin_managed_server_watchdog_invalid'],
        ['watchdog failure count', {
            watchdog: { intervalMs: 250, missedIntervals: 0 },
        }, 'plugin_managed_server_watchdog_invalid'],
        ['durable-log keep count', {
            durableLog: { enabled: true, keepCount: 0 },
        }, 'plugin_managed_server_timeout_invalid'],
    ] as const)('rejects invalid %s bounds before launch', async (_label, overrides, code) => {
        const { exec, servers } = createHarness();

        await expect(servers.supervise(managedSpec('server', {
            ...overrides,
        }))).rejects.toMatchObject({ code });
        expect(exec.spawn).not.toHaveBeenCalled();
    });

    it.each([
        ['watchdog policy', () => {
            const { watchdog: _omitted, ...spec } = managedSpec('missing-watchdog');
            return spec;
        }, 'plugin_managed_server_watchdog_invalid'],
        ['health timeout', () => {
            const valid = managedSpec('missing-health-timeout', {
                healthCheck: { kind: 'http', timeoutMs: 5_000 },
            });
            if (!valid.healthCheck) throw new Error('expected health check');
            const { timeoutMs: _omitted, ...healthCheck } = valid.healthCheck;
            return { ...valid, healthCheck };
        }, 'plugin_managed_server_health_timeout_invalid'],
        ['durable-log keep count', () => {
            const valid = managedSpec('missing-log-keep-count', {
                durableLog: { enabled: true, keepCount: 50 },
            });
            if (!valid.durableLog) throw new Error('expected durable log');
            const { keepCount: _omitted, ...durableLog } = valid.durableLog;
            return { ...valid, durableLog };
        }, 'plugin_managed_server_timeout_invalid'],
    ] as const)(
        'rejects omitted lower %s before launch',
        async (_label, createSpec, code) => {
            const { exec, servers } = createHarness();

            await expect(servers.supervise(
                createSpec() as ManagedServiceProcessSpec,
            )).rejects.toMatchObject({ code });
            expect(exec.spawn).not.toHaveBeenCalled();
        },
    );

    it('keeps an omitted healthy-wait deadline pending until late health succeeds', async () => {
        vi.useFakeTimers();
        let ready = false;
        const host = createManagedServiceProcessSupervisorHost({ fetch: async () => new Response('', { status: ready ? 200 : 503 }) });
        const servers = host.bind({ occurrenceId: 'late-health', pluginId: 'fixture.plugin', contributionId: 'fixture.agent', isOccurrenceCurrent: () => true, exec: createExec() });
        const handle = await servers.supervise({ ...externalSpec('late-health'), healthCheck: { kind: 'http', timeoutMs: 5_000 } });

        const outcome = handle.waitUntilHealthy().then(
            (snapshot) => snapshot,
            (error: unknown) => error,
        );
        await vi.advanceTimersByTimeAsync(30_001);
        expect(handle.snapshot().state).toBe('starting');
        ready = true;
        await vi.advanceTimersByTimeAsync(25);
        expect(await outcome).toMatchObject({ state: 'healthy' });
        await handle.dispose();
    });

    it('honors a pre-aborted stop without beginning process termination', async () => {
        const process = createProcess();
        const { servers } = createHarness([process]);
        const handle = await servers.supervise(managedSpec('server'));
        const controller = new AbortController();
        controller.abort();

        await expect(handle.stop({ signal: controller.signal })).rejects.toMatchObject({
            code: 'plugin_managed_server_aborted',
        });
        expect(process.dispose).not.toHaveBeenCalled();
        await handle.dispose();
    });

    it('does not let a late successful health check overwrite an observed exit', async () => {
        const exit = deferred<PluginProcessResult>();
        const process = createProcess(42, exit);
        const health = deferred<Response>();
        const exec = createExec([process]);
        const host = createManagedServiceProcessSupervisorHost({
            createInstanceId: () => 'opaque-race',
            fetch: vi.fn(async () => await health.promise),
        });
        const servers = host.bind({
            occurrenceId: 'occurrenceId-race',
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent',
            isOccurrenceCurrent: () => true,
            exec,
        });
        const handle = await servers.supervise(managedSpec('server', {
            healthCheck: { kind: 'http', target: { kind: 'serverPath', path: '/health' }, timeoutMs: 5_000 },
        }));
        const waiting = handle.waitUntilHealthy({ timeoutMs: 30_000 });

        exit.resolve(CLEAN_EXIT);
        await Promise.resolve();
        health.resolve(new Response('', { status: 200 }));

        await expect(waiting).rejects.toMatchObject({ code: 'plugin_managed_server_process_exited' });
        expect(handle.snapshot().state).toBe('unhealthy');
        await handle.dispose();
    });

    it('keeps an observed process exit authoritative over a concurrent watchdog miss', async () => {
        vi.useFakeTimers();
        const exit = deferred<PluginProcessResult>();
        const watchdogHealth = deferred<Response>();
        const process = createProcess(42, exit);
        const fetch = vi.fn()
            .mockResolvedValueOnce(new Response('', { status: 200 }))
            .mockImplementationOnce(async () => await watchdogHealth.promise);
        const exec = createExec([process]);
        const host = createManagedServiceProcessSupervisorHost({
            createInstanceId: () => 'opaque-watchdog-race',
            fetch,
        });
        const servers = host.bind({
            occurrenceId: 'occurrenceId-watchdog-race',
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent',
            isOccurrenceCurrent: () => true,
            exec,
        });
        const handle = await servers.supervise(managedSpec('server', {
            healthCheck: { kind: 'http', target: { kind: 'serverPath', path: '/health' }, timeoutMs: 5_000 },
            watchdog: { intervalMs: 250, missedIntervals: 1 },
        }));
        await handle.waitUntilHealthy({ timeoutMs: 30_000 });

        vi.advanceTimersByTime(250);
        await Promise.resolve();
        exit.resolve(CLEAN_EXIT);
        await Promise.resolve();
        watchdogHealth.resolve(new Response('', { status: 503 }));
        await Promise.resolve();
        await Promise.resolve();

        expect(handle.snapshot()).toMatchObject({
            state: 'unhealthy',
            diagnostics: [expect.objectContaining({
                code: 'plugin_managed_server_process_exited',
            })],
        });
        await handle.dispose();
    });

    it('retains a native port reservation failure before managed launch', async () => {
        const host = createManagedServiceProcessSupervisorHost({
            reservePort: async () => { throw Object.assign(new Error('private port failure'), { code: 'EACCES' }); },
        });
        const servers = host.bind({ occurrenceId: 'port-failure', pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent', isOccurrenceCurrent: () => true, exec: createExec() });
        const failure = await servers.supervise(managedSpec('server', { mode: { kind: 'managedSpawn', host: '127.0.0.1' } }))
            .catch((error: unknown) => error);
        expect(projectActionFailureCauseV1(failure)).toMatchObject({ errorCode: 'EACCES', errorClass: 'Error' });
        expect(JSON.stringify(failure)).not.toContain('private');
    });

    it('preserves an explicit base URL port through reservation and launch', async () => {
        const exec = createExec();
        const release = vi.fn(async () => undefined);
        const reservePort = vi.fn(async (
            host: '127.0.0.1' | '::1',
            preferredPort?: number,
        ) => Object.freeze({
            host,
            port: preferredPort ?? 49_999,
            release,
        }));
        const host = createManagedServiceProcessSupervisorHost({
            createInstanceId: () => 'opaque-base-url',
            reservePort,
        });
        const servers = host.bind({
            occurrenceId: 'occurrenceId-base-url',
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent',
            isOccurrenceCurrent: () => true,
            exec,
        });

        const handle = await servers.supervise(managedSpec('server', {
            mode: {
                kind: 'managedSpawn',
                host: '127.0.0.1',
                baseUrl: 'http://127.0.0.1:49321',
            },
        }));

        expect(handle.snapshot()).toMatchObject({
            baseUrl: 'http://127.0.0.1:49321',
            port: 49321,
        });
        expect(reservePort).toHaveBeenCalledWith(
            '127.0.0.1',
            49_321,
            expect.any(AbortSignal),
        );
        expect(release).toHaveBeenCalledOnce();
        expect(exec.spawn).toHaveBeenCalledTimes(1);
        await handle.dispose();
    });

    it('releases an allocated port reservation exactly once when spawn fails', async () => {
        const release = vi.fn(async () => undefined);
        const reservePort = vi.fn(async () => Object.freeze({
            host: '127.0.0.1' as const,
            port: 49_321,
            release,
        }));
        const exec = createExec();
        exec.spawn.mockImplementationOnce(async () => {
            expect(release).toHaveBeenCalledOnce();
            throw new Error('synthetic spawn failure');
        });
        const host = createManagedServiceProcessSupervisorHost({
            createInstanceId: () => 'opaque-reserved-spawn-failure',
            reservePort,
        });
        const servers = host.bind({
            occurrenceId: 'occurrenceId-reserved-spawn-failure',
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent',
            isOccurrenceCurrent: () => true,
            exec,
        });

        await expect(servers.supervise(managedSpec('reserved-server', {
            mode: {
                kind: 'managedSpawn',
                host: '127.0.0.1',
            },
        }))).rejects.toThrow('synthetic spawn failure');

        expect(reservePort).toHaveBeenCalledOnce();
        expect(reservePort).toHaveBeenCalledWith(
            '127.0.0.1',
            undefined,
            expect.any(AbortSignal),
        );
        expect(release).toHaveBeenCalledOnce();
        expect(exec.spawn).toHaveBeenCalledOnce();
    });

    it('releases an allocated port reservation exactly once when abort wins before runner spawn', async () => {
        const release = vi.fn(async () => undefined);
        const reservePort = vi.fn(async () => Object.freeze({
            host: '127.0.0.1' as const,
            port: 49_322,
            release,
        }));
        const authorization = deferred<{
            mode: 'managedSpawn';
            launch: {
                kind: 'daemonResolved';
                value: { command: string };
            };
        }>();
        const exec = createExec();
        const host = createManagedServiceProcessSupervisorHost({
            createInstanceId: () => 'opaque-reserved-abort',
            custodyOwner: 'sessionRunner',
            reservePort,
            authorizeRunnerSupervision: async () =>
                await authorization.promise,
        });
        const servers = host.bind({
            occurrenceId: 'occurrenceId-reserved-abort',
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent',
            sessionId: 'session-reserved-abort',
            isOccurrenceCurrent: () => true,
            exec,
        });
        const controller = new AbortController();
        const outcome = servers.supervise(managedSpec('reserved-server', {
            mode: {
                kind: 'managedSpawn',
                host: '127.0.0.1',
            },
        }), {
            signal: controller.signal,
        }).then(
            () => null,
            (error: unknown) => error,
        );

        await vi.waitFor(() => expect(reservePort).toHaveBeenCalledOnce());
        expect(release).not.toHaveBeenCalled();
        controller.abort();
        authorization.resolve({
            mode: 'managedSpawn',
            launch: {
                kind: 'daemonResolved',
                value: { command: '/managed/fixture-server' },
            },
        });

        await expect(outcome).resolves.toBeInstanceOf(Error);
        expect(release).toHaveBeenCalledOnce();
        expect(exec.spawn).not.toHaveBeenCalled();
    });

    it('rejects a health target outside the supervised endpoint before launching', async () => {
        const { exec, servers } = createHarness();

        await expect(servers.supervise(managedSpec('server', {
            healthCheck: {
                kind: 'http',
                target: { kind: 'url', url: 'http://127.0.0.1:49153/health' },
                timeoutMs: 5_000,
            },
        }))).rejects.toMatchObject({ code: 'plugin_managed_server_endpoint_denied' });
        expect(exec.spawn).not.toHaveBeenCalled();
    });

    it('keeps a rejected process waiter terminal over later healthy probes', async () => {
        const processResult = deferred<PluginProcessResult>();
        const process = createProcess(42, processResult);
        const exec = createExec([process]);
        const fetch = vi.fn(async () => new Response('', { status: 200 }));
        const host = createManagedServiceProcessSupervisorHost({
            fetch,
            createInstanceId: () => 'opaque-process-failure',
        });
        const servers = host.bind({
            occurrenceId: 'occurrenceId-process-failure',
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent',
            isOccurrenceCurrent: () => true,
            exec,
        });
        const handle = await servers.supervise(managedSpec('server', {
            healthCheck: { kind: 'http', target: { kind: 'serverPath', path: '/health' }, timeoutMs: 5_000 },
        }));

        processResult.reject(new Error('waiter failed'));
        await vi.waitFor(() => expect(handle.snapshot()).toMatchObject({
            state: 'unhealthy',
            diagnostics: [expect.objectContaining({
                code: 'plugin_managed_server_process_failed',
            })],
        }));

        await expect(handle.waitUntilHealthy({ timeoutMs: 30_000 })).rejects.toMatchObject({
            code: 'plugin_managed_server_process_failed',
        });
        expect(handle.snapshot()).toMatchObject({
            state: 'unhealthy',
            diagnostics: [expect.objectContaining({
                code: 'plugin_managed_server_process_failed',
            })],
        });
        expect(fetch).not.toHaveBeenCalled();
        await expect(handle.dispose()).rejects.toMatchObject({
            code: 'plugin_managed_server_termination_incomplete',
            retryable: true,
        });
        expect(handle.snapshot().state).not.toBe('stopped');
    });


    it('bounds an unresponsive HTTP probe by the requested startup deadline', async () => {
        const exec = createExec();
        const fetch = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => await new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
        }));
        const host = createManagedServiceProcessSupervisorHost({
            fetch,
            createInstanceId: () => 'opaque-health-timeout',
        });
        const servers = host.bind({
            occurrenceId: 'occurrenceId-health-timeout',
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent',
            isOccurrenceCurrent: () => true,
            exec,
        });
        const handle = await servers.supervise(managedSpec('server', {
            healthCheck: { kind: 'http', target: { kind: 'serverPath', path: '/health' }, timeoutMs: 5_000 },
        }));

        const outcome = await Promise.race([
            handle.waitUntilHealthy({ timeoutMs: 20 }).then(
                () => 'resolved' as const,
                (error: unknown) => error,
            ),
            new Promise<'hung'>((resolve) => setTimeout(() => resolve('hung'), 100)),
        ]);

        expect(outcome).toMatchObject({ code: 'plugin_managed_server_health_timeout' });
        await handle.dispose();
    });

    it('blocks retained health activity as soon as the occurrenceId becomes stale', async () => {
        let current = true;
        const process = createProcess();
        const exec = createExec([process]);
        const fetch = vi.fn(async () => new Response('', { status: 200 }));
        const host = createManagedServiceProcessSupervisorHost({
            fetch,
            createInstanceId: () => 'opaque-stale-health',
        });
        const servers = host.bind({
            occurrenceId: 'occurrenceId-stale-health',
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent',
            isOccurrenceCurrent: () => current,
            exec,
        });
        const handle = await servers.supervise(managedSpec('server', {
            healthCheck: { kind: 'http', target: { kind: 'serverPath', path: '/health' }, timeoutMs: 5_000 },
        }));

        current = false;
        await expect(handle.waitUntilHealthy({ timeoutMs: 30_000 })).rejects.toMatchObject({ code: 'plugin_generation_stale' });
        expect(fetch).not.toHaveBeenCalled();
        await handle.dispose();
    });

    it('interrupts an in-flight unresponsive probe when its caller aborts', async () => {
        const probeStarted = deferred<void>();
        const fetch = vi.fn(async () => {
            probeStarted.resolve();
            return await new Promise<Response>(() => undefined);
        });
        const exec = createExec();
        const host = createManagedServiceProcessSupervisorHost({
            fetch,
            createInstanceId: () => 'opaque-aborted-health',
        });
        const servers = host.bind({
            occurrenceId: 'occurrenceId-aborted-health',
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent',
            isOccurrenceCurrent: () => true,
            exec,
        });
        const handle = await servers.supervise(managedSpec('server', {
            healthCheck: { kind: 'http', target: { kind: 'serverPath', path: '/health' }, timeoutMs: 5_000 },
        }));
        const controller = new AbortController();
        const waiting = handle.waitUntilHealthy({ timeoutMs: 30_000, signal: controller.signal });
        await probeStarted.promise;

        controller.abort();
        const outcome = await Promise.race([
            waiting.then(() => 'resolved' as const, (error: unknown) => error),
            new Promise<'hung'>((resolve) => setTimeout(() => resolve('hung'), 100)),
        ]);

        expect(outcome).toMatchObject({ code: 'plugin_managed_server_aborted' });
        await handle.dispose();
    });

    it('cannot publish a healthy result after its occurrenceId becomes stale mid-probe', async () => {
        let current = true;
        const health = deferred<Response>();
        const fetch = vi.fn(async () => await health.promise);
        const exec = createExec();
        const host = createManagedServiceProcessSupervisorHost({
            fetch,
            createInstanceId: () => 'opaque-mid-probe-stale',
        });
        const servers = host.bind({
            occurrenceId: 'occurrenceId-mid-probe-stale',
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent',
            isOccurrenceCurrent: () => current,
            exec,
        });
        const handle = await servers.supervise(managedSpec('server', {
            healthCheck: { kind: 'http', target: { kind: 'serverPath', path: '/health' }, timeoutMs: 5_000 },
        }));
        const waiting = handle.waitUntilHealthy({ timeoutMs: 30_000 });
        await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));

        current = false;
        health.resolve(new Response('', { status: 200 }));

        await expect(waiting).rejects.toMatchObject({ code: 'plugin_generation_stale' });
        expect(handle.snapshot().state).not.toBe('healthy');
        await handle.dispose();
    });


    it.each([
        '//example.com/health',
        '/\\example.com/health',
    ])('rejects protocol-relative server health path %s before launch', async (path) => {
        const { exec, servers } = createHarness();

        await expect(servers.supervise(managedSpec('server', {
            healthCheck: { kind: 'http', target: { kind: 'serverPath', path }, timeoutMs: 5_000 },
        }))).rejects.toMatchObject({ code: 'plugin_managed_server_endpoint_denied' });
        expect(exec.spawn).not.toHaveBeenCalled();
    });


    it('rejects a fragment-bearing health URL before launch', async () => {
        const { exec, servers } = createHarness();

        await expect(servers.supervise(managedSpec('server', {
            healthCheck: {
                kind: 'http',
                target: { kind: 'url', url: 'http://127.0.0.1:49152/health#credential' },
                timeoutMs: 5_000,
            },
        }))).rejects.toMatchObject({ code: 'plugin_managed_server_endpoint_invalid' });
        expect(exec.spawn).not.toHaveBeenCalled();
    });

    it('does not retain credential-bearing invalid URL input as an error cause', async () => {
        const secret = 'credential-must-not-survive';
        const { servers } = createHarness();

        let caught: unknown;
        try {
            await servers.supervise({
                id: 'external',
                startupTimeoutMs: 30_000,
                watchdog: { intervalMs: 5_000, missedIntervals: 2 },
                mode: { kind: 'externalAttach', baseUrl: `http://%${secret}` },
            });
        } catch (error) {
            caught = error;
        }

        expect(caught).toMatchObject({ code: 'plugin_managed_server_endpoint_invalid' });
        expect(caught).toBeInstanceOf(Error);
        const cause = (caught as Error).cause;
        const input = typeof cause === 'object' && cause !== null && 'input' in cause
            ? String(cause.input)
            : '';
        expect(input).not.toContain(secret);
    });


    it('follows a public health redirect through the shared redirect owner', async () => {
        const fetch = vi.fn(async (url: string | URL | Request) => String(url) === 'https://example.com/escape'
            ? new Response('healthy') : new Response('', {
            status: 302,
            headers: { location: 'https://example.com/escape' },
        }));
        const exec = createExec();
        const host = createManagedServiceProcessSupervisorHost({
            fetch,
            createInstanceId: () => 'opaque-manual-redirect',
        });
        const servers = host.bind({
            occurrenceId: 'occurrenceId-manual-redirect',
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent',
            isOccurrenceCurrent: () => true,
            exec,
        });
        const handle = await servers.supervise(managedSpec('server', {
            healthCheck: { kind: 'http', target: { kind: 'serverPath', path: '/health' }, timeoutMs: 5_000 },
        }));

        await expect(handle.waitUntilHealthy({ timeoutMs: 100 })).resolves.toMatchObject({ state: 'healthy' });
        expect(fetch).toHaveBeenCalledWith(
            'http://127.0.0.1:49152/health',
            expect.objectContaining({ redirect: 'manual' }),
        );
        expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([
            'http://127.0.0.1:49152/health', 'https://example.com/escape',
        ]);
        await handle.dispose();
    });

    it('scopes authenticated health redirects through the real default HTTP transport', async () => {
        let redirectStatus: number | undefined;
        let target = '';
        const paths: string[] = [];
        const forwardedPrivateHeader: boolean[] = [];
        const server = createServer((request, response) => {
            paths.push(request.url!);
            if (request.url?.startsWith('/sink')) {
                forwardedPrivateHeader.push(Boolean(request.headers['x-private-health-key']));
                response.end('healthy');
            } else if (redirectStatus === undefined) response.end('healthy');
            else response.writeHead(redirectStatus, { location: `${target}/sink?private=redirect-secret` }).end();
        });
        let handle: ManagedServiceProcessHandle | undefined;
        try {
            await new Promise<void>(resolve => server.listen(0, '0.0.0.0', resolve));
            const address = server.address();
            if (!address || typeof address === 'string') throw new Error('Missing health fixture endpoint');
            const origin = `http://127.0.0.1:${address.port}`;
            const other = `http://127.0.0.2:${address.port}`;
            const host = createManagedServiceProcessSupervisorHost();
            const services = host.bind({ occurrenceId: 'real-credential-health-redirect', pluginId: 'fixture.plugin',
                contributionId: 'fixture.agent', isOccurrenceCurrent: () => true, exec: createExec() });
            handle = await services.supervise({ ...externalSpec('real-credential-health-redirect', address.port), healthCheck: {
                kind: 'http', target: { kind: 'serverPath', path: '/health' }, timeoutMs: 5_000,
                resolveHeaders: async () => ({ headers: { 'x-private-health-key': 'health-secret' } }),
            } });
            await expect(handle.waitUntilHealthy({ timeoutMs: 100 })).resolves.toMatchObject({ state: 'healthy' });
            for (redirectStatus of [302, 307]) {
                for (target of [origin, other]) {
                    await expect(handle.waitUntilHealthy({ timeoutMs: 100 })).resolves.toMatchObject({ state: 'healthy' });
                }
            }
            expect(forwardedPrivateHeader).toEqual([true, false, true, false]);
            expect(paths).toEqual(['/health', ...Array.from({ length: 4 }, () => ['/health', '/sink?private=redirect-secret']).flat()]);
        } finally {
            await handle?.dispose();
            server.closeAllConnections();
            await new Promise<void>(resolve => server.close(() => resolve()));
        }
    });

    it('settles a credential-bearing redirect loop without trying another alternative or polling again', async () => {
        vi.useFakeTimers();
        const fetch = vi.fn(async () => new Response('', { status: 307, headers: { location: '/next?private=redirect-secret' } }));
        const host = createManagedServiceProcessSupervisorHost({ fetch });
        const servers = host.bind({ occurrenceId: 'credential-health-redirect', pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent', isOccurrenceCurrent: () => true, exec: createExec() });
        const handle = await servers.supervise({ ...externalSpec('credential-health-redirect'), healthCheck: {
            kind: 'http', alternatives: [
                { target: { kind: 'serverPath', path: '/health' }, response: { kind: 'jsonObject', required: { healthy: 'true' } } },
                { target: { kind: 'serverPath', path: '/other' }, response: { kind: 'jsonObject', required: { healthy: 'true' } } },
            ], resolveHeaders: async () => ({ headers: { 'x-private-health-key': 'health-secret' } }), timeoutMs: 5_000,
        } });
        try {
            const pending = handle.waitUntilHealthy({ timeoutMs: 100 }).catch((error: unknown) => error);
            await vi.advanceTimersByTimeAsync(100);
            const error = await pending;
            expect(error).toMatchObject({ code: 'credential_request_redirect_refused', retryable: false, status: 307 });
            expect(`${String(error)} ${JSON.stringify(error)}`).not.toContain('redirect-secret');
            expect(handle.snapshot()).toMatchObject({ state: 'unhealthy', diagnostics: [expect.objectContaining({ code: 'credential_request_redirect_refused' })] });
            await vi.advanceTimersByTimeAsync(30_000);
            // Fetch's20-hop budget allows21 actual requests before refusing the loop.
            expect(fetch).toHaveBeenCalledTimes(21);
        } finally { await handle.dispose(); }
    });

    it('stops the authenticated health watchdog after a typed redirect-loop refusal', async () => {
        vi.useFakeTimers();
        const statuses = [200, 302];
        const fetch = vi.fn(async () => new Response('', { status: statuses.shift() ?? 302,
            headers: { location: '/next' } }));
        const host = createManagedServiceProcessSupervisorHost({ fetch });
        const servers = host.bind({ occurrenceId: 'credential-watchdog-redirect', pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent', isOccurrenceCurrent: () => true, exec: createExec() });
        const handle = await servers.supervise({ ...externalSpec('credential-watchdog-redirect'),
            healthCheck: { kind: 'http', target: { kind: 'serverPath', path: '/health' },
                headers: { authorization: 'Basic health-secret' }, timeoutMs: 5_000 },
            watchdog: { intervalMs: 250, missedIntervals: 2 },
        });
        try {
            await handle.waitUntilHealthy({ timeoutMs: 30_000 });
            await vi.advanceTimersByTimeAsync(250);
            expect(handle.snapshot()).toMatchObject({ state: 'unhealthy', diagnostics: [expect.objectContaining({ code: 'credential_request_redirect_refused' })] });
            await vi.advanceTimersByTimeAsync(30_000);
            expect(fetch).toHaveBeenCalledTimes(22);
        } finally { await handle.dispose(); }
    });

    it('detaches an aborted stop caller while the shared cleanup continues', async () => {
        const processResult = deferred<PluginProcessResult>();
        const releaseDisposal = deferred<void>();
        const process: PluginProcessHandle = Object.freeze({
            write: vi.fn(async () => undefined),
            closeStdin: vi.fn(async () => undefined),
            async waitForExit() { return (await this.wait()).termination; },
            wait: vi.fn(async () => await processResult.promise),
            onOutput: vi.fn(() => Object.freeze({ dispose: () => undefined })),
            dispose: vi.fn(async () => {
                await releaseDisposal.promise;
                processResult.resolve(CLEAN_EXIT);
            }),
        });
        associateSupervisedPluginProcessHandleForHost(process, { pid: 42 });
        const { servers } = createHarness([process]);
        const handle = await servers.supervise(managedSpec('server'));
        const controller = new AbortController();
        const stopping = handle.stop({ signal: controller.signal });
        await vi.waitFor(() => expect(process.dispose).toHaveBeenCalledTimes(1));

        controller.abort();
        await expect(stopping).rejects.toMatchObject({ code: 'plugin_managed_server_aborted' });

        releaseDisposal.resolve();
        await expect(handle.dispose()).resolves.toBeUndefined();
        expect(process.dispose).toHaveBeenCalledTimes(1);
    });

    it('interrupts an unresponsive health probe when its process exits', async () => {
        const processResult = deferred<PluginProcessResult>();
        const probeStarted = deferred<void>();
        const process = createProcess(42, processResult);
        const fetch = vi.fn(async () => {
            probeStarted.resolve();
            return await new Promise<Response>(() => undefined);
        });
        const exec = createExec([process]);
        const host = createManagedServiceProcessSupervisorHost({
            fetch,
            createInstanceId: () => 'opaque-exit-interrupt',
        });
        const servers = host.bind({
            occurrenceId: 'occurrenceId-exit-interrupt',
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent',
            isOccurrenceCurrent: () => true,
            exec,
        });
        const handle = await servers.supervise(managedSpec('server', {
            healthCheck: { kind: 'http', target: { kind: 'serverPath', path: '/health' }, timeoutMs: 5_000 },
        }));
        const waiting = handle.waitUntilHealthy({ timeoutMs: 30_000 });
        await probeStarted.promise;

        processResult.resolve(CLEAN_EXIT);
        const outcome = await Promise.race([
            waiting.then(() => 'resolved' as const, (error: unknown) => error),
            new Promise<'hung'>((resolve) => setTimeout(() => resolve('hung'), 100)),
        ]);

        expect(outcome).toMatchObject({ code: 'plugin_managed_server_process_exited' });
        await handle.dispose();
    });

    it('clears its watchdog interval as soon as the process becomes terminal', async () => {
        vi.useFakeTimers();
        const processResult = deferred<PluginProcessResult>();
        const process = createProcess(42, processResult);
        const exec = createExec([process]);
        const host = createManagedServiceProcessSupervisorHost({
            fetch: vi.fn(async () => new Response('', { status: 200 })),
            createInstanceId: () => 'opaque-watchdog-terminal',
        });
        const servers = host.bind({
            occurrenceId: 'occurrenceId-watchdog-terminal',
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent',
            isOccurrenceCurrent: () => true,
            exec,
        });
        const handle = await servers.supervise(managedSpec('server', {
            healthCheck: { kind: 'http', target: { kind: 'serverPath', path: '/health' }, timeoutMs: 5_000 },
            watchdog: { intervalMs: 250, missedIntervals: 1 },
        }));
        await handle.waitUntilHealthy({ timeoutMs: 30_000 });
        expect(vi.getTimerCount()).toBe(1);

        processResult.resolve(CLEAN_EXIT);
        await vi.waitFor(() => expect(handle.snapshot()).toMatchObject({
            state: 'unhealthy',
            diagnostics: [expect.objectContaining({
                code: 'plugin_managed_server_process_exited',
            })],
        }));

        expect(vi.getTimerCount()).toBe(0);
        await handle.dispose();
    });

    it('rejects an invalid caller health deadline without mutating shared health state', async () => {
        const fetch = vi.fn(async () => new Response('', { status: 200 }));
        const exec = createExec();
        const host = createManagedServiceProcessSupervisorHost({
            fetch,
            createInstanceId: () => 'opaque-invalid-caller-timeout',
        });
        const servers = host.bind({
            occurrenceId: 'occurrenceId-invalid-caller-timeout',
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent',
            isOccurrenceCurrent: () => true,
            exec,
        });
        const handle = await servers.supervise(managedSpec('server', {
            healthCheck: { kind: 'http', target: { kind: 'serverPath', path: '/health' }, timeoutMs: 5_000 },
        }));

        await expect(handle.waitUntilHealthy({ timeoutMs: Number.NaN })).rejects.toMatchObject({
            code: 'plugin_managed_server_timeout_invalid',
        });
        expect(handle.snapshot().state).toBe('starting');
        expect('code' in handle.snapshot()).toBe(false);
        expect(fetch).not.toHaveBeenCalled();
        await handle.dispose();
    });

    it('settles the health response body so a status-only probe retains no socket', async () => {
        const cancelled: string[] = [];
        const healthResponse = (label: string): Response => new Response(
            new ReadableStream<Uint8Array>({
                start(controller) {
                    controller.enqueue(new TextEncoder().encode('{"status":"ok"}'));
                },
                cancel() {
                    cancelled.push(label);
                },
            }),
            { status: 200 },
        );
        const fetch = vi.fn()
            .mockImplementationOnce(async () => healthResponse('startup'))
            .mockImplementationOnce(async () => healthResponse('watchdog'));
        vi.useFakeTimers();
        const exec = createExec();
        const host = createManagedServiceProcessSupervisorHost({
            fetch,
            createInstanceId: () => 'opaque-health-body',
        });
        const servers = host.bind({
            occurrenceId: 'occurrenceId-health-body',
            pluginId: 'fixture.plugin',
            contributionId: 'fixture.agent',
            isOccurrenceCurrent: () => true,
            exec,
        });
        const handle = await servers.supervise(managedSpec('server', {
            healthCheck: { kind: 'http', target: { kind: 'serverPath', path: '/health' }, timeoutMs: 5_000 },
            watchdog: { intervalMs: 250, missedIntervals: 2 },
        }));

        await handle.waitUntilHealthy({ timeoutMs: 30_000 });
        expect(cancelled).toEqual(['startup']);

        await vi.advanceTimersByTimeAsync(250);
        await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
        await vi.waitFor(() => expect(cancelled).toEqual(['startup', 'watchdog']));
        expect(handle.snapshot().state).toBe('healthy');
        await handle.dispose();
    });


});
