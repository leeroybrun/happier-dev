import * as filesystem from 'node:fs/promises';
import * as childProcess from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { HappierStorageSummaryV1Schema } from '@happier-dev/protocol/storage/storageV1';
import { createProcessCustodyFixture } from '@/testkit/processCustodyFixture';
import { createDarwinVolumeCapacityReader } from '@/daemon/vitals/readers/darwinPurgeable';
import { createStoragePolicyFixture } from './storagePolicy.testkit';
import { createStorageService, type StorageServiceDeps } from './storageService';

// Hold and count only OS boundaries; catalog, measurement and publication stay real.
vi.mock('node:fs/promises', async importOriginal => {
    const actual = await importOriginal<typeof filesystem>();
    return { ...actual, readdir: vi.fn(actual.readdir), lstat: vi.fn(actual.lstat) };
});
vi.mock('node:child_process', async importOriginal => {
    const actual = await importOriginal<typeof childProcess>();
    return { ...actual, spawn: vi.fn(actual.spawn) };
});

let scratch: string;
let disposeNative: () => Promise<void>;
beforeAll(async () => {
    scratch = await realpath(await mkdtemp(join(tmpdir(), 'storage-summary-')));
    disposeNative = await createProcessCustodyFixture({ repoRoot: resolve(__dirname, '../../../..') });
});
afterAll(async () => { await disposeNative?.(); if (scratch) await rm(scratch, { recursive: true, force: true }); });

function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>(done => { resolve = done; });
    return { promise, resolve };
}
async function fixture(name: string, storageOptions?: Partial<Pick<StorageServiceDeps, 'readVolumes' | 'readDisplayVolumes' | 'readCompletedStorageScan'>>) {
    const home = join(scratch, name); const cache = join(home, 'cache');
    await mkdir(cache, { recursive: true });
    await writeFile(join(cache, 'bytes'), Buffer.alloc(8192, 1));
    const policy = await createStoragePolicyFixture();
    const service = createStorageService({ resourcesPolicy: policy,
        catalog: { happyHomeDir: home, activeServerDir: home, tempRoot: join(home, 'tmp'),
            readProjects: () => ({ status: 'ready', projects: [] }), readInUsePaths: () => ({ reliable: true, paths: [] }) },
        readVolumes: () => [{ id: 'main', label: 'Main', mount: home, totalBytes: 1_000_000, availableBytes: 500_000 }],
        ...storageOptions });
    return { service, home, cache, policy };
}
async function holdDirectory(path: string, fail?: () => boolean) {
    const actual = await vi.importActual<typeof filesystem>('node:fs/promises');
    const entered = deferred(); const release = deferred();
    const read = vi.mocked(filesystem.readdir);
    read.mockImplementation(async (...args: Parameters<typeof filesystem.readdir>) => {
        if (String(args[0]) === path) {
            entered.resolve(); await release.promise;
            if (fail?.()) throw Object.assign(new Error(`EIO: private path ${path}`), { code: 'EIO' });
        }
        return actual.readdir(...args);
    });
    return { entered, release, restore: () => read.mockImplementation(actual.readdir) };
}
const measurements = () => vi.mocked(childProcess.spawn).mock.calls.filter(([, args]) => args?.[0] === 'disk-measure').length;

it('answers other requests while it reads a computer with many temporary folders', async () => {
    const { service, home } = await fixture('many-temporary-folders');
    const folders = new Set(Array.from({ length: 1_000 }, (_, index) => join(home, 'tmp', `happier-folder-${index}`)));
    await Promise.all([...folders].map(path => mkdir(path, { recursive: true })));
    const actual = await vi.importActual<typeof filesystem>('node:fs/promises');
    let startedThisTurn = 0;
    let mostInOneTurn = 0;
    vi.mocked(filesystem.lstat).mockImplementation((async (...args: Parameters<typeof filesystem.lstat>) => {
        if (folders.has(String(args[0]))) mostInOneTurn = Math.max(mostInOneTurn, ++startedThisTurn);
        return actual.lstat(...args);
    }) as typeof filesystem.lstat);
    let reading = true;
    // Each pass is a moment in which the daemon can answer something else.
    const otherRequests = (async () => { while (reading) { startedThisTurn = 0; await nextTurn(); } })();
    try {
        await service.refresh();
        const summary = await service.summary();
        expect(summary.categories.find(category => category.categoryId === 'temporary')?.count).toBe(folders.size);
        expect(mostInOneTurn).toBeGreaterThan(0);
        expect(mostInOneTurn).toBeLessThan(folders.size / 2);
    } finally {
        reading = false; await otherRequests;
        vi.mocked(filesystem.lstat).mockImplementation(actual.lstat);
        service.dispose();
    }
});

it('reads reclaimable APFS capacity on Storage demand alone and preserves the free-now figure', async () => {
    const execFile = vi.fn(async () => ({ stdout: '650000', stderr: '' }));
    const readCapacity = createDarwinVolumeCapacityReader({ execFile });
    const volume = { id: 'main', label: 'Main', mount: join(scratch, 'purgeable'),
        apfsContainerId: 'container', totalBytes: 1_000_000, availableBytes: 500_000 };
    const { service } = await fixture('purgeable', {
        readVolumes: () => [volume],
        readDisplayVolumes: () => readCapacity({ volumes: [volume], monotonicMs: 100 }),
    });
    try {
        await service.refresh();
        expect(execFile).not.toHaveBeenCalled(); // Sizing and watch setup do not disclose the capacity figure.
        const actor = { accountId: 'owner', custodianAccountId: 'owner', kind: 'person' as const,
            assertCurrent: async () => {}, assertCurrentAuthority: async () => {} };
        const [first, second] = await Promise.all([service.summary({ actor }), service.summary({ actor })]);
        for (const summary of [first, second]) {
            expect(summary.volumes[0]).toMatchObject({ freeBytes: 500_000, availableIncludingPurgeableBytes: 650_000 });
        }
        expect(execFile).toHaveBeenCalledTimes(1); // One platform read for simultaneous demand within the same minute.
    } finally { service.dispose(); }
});

it('walks a completed scan once while publishing measured catalog and outside suggestions', async () => {
    const emptyFolder = join(scratch, 'outside-empty-folder');
    let walked = 0;
    const { service, cache } = await fixture('summary-suggestions', {
        readVolumes: () => [{ id: 'main', label: 'Main', mount: scratch, totalBytes: 1_000_000, availableBytes: 500_000 }],
        readCompletedStorageScan: async () => ({ status: 'complete', scope: 'whole-disk', candidates: {
            *[Symbol.iterator]() {
                walked++;
                yield { nodeId: 'indexed-empty-folder', path: emptyFolder, kind: 'folder',
                    size: { allocatedBytes: 4096, freesBytes: 4096, sharedBytes: 0, sharedExtentsUnmeasured: false, atLeast: false } };
            },
        } }),
    });
    try {
        await mkdir(emptyFolder);
        const summary = await service.refresh();
        expect(summary.suggestionsTop.find(item => item.path === join(cache, 'bytes'))?.size.allocatedBytes).toBeGreaterThan(0);
        expect(summary.suggestionsTop.find(item => item.path === emptyFolder)?.evidence).toContain('recognizer:empty-folder');
        expect(walked).toBe(1);
    } finally { service.dispose(); }
});

it('keeps the measured figures across policy recovery and sizes once when the policy changes', async () => {
    const { service, cache, policy } = await fixture('dirty');
    const before = await service.refresh();
    try {
        const start = measurements();
        await policy.setAvailability('locked');
        await expect(service.summary()).rejects.toMatchObject({ code: 'policy_unavailable' });
        await policy.setAvailability('ready');
        expect(await service.waitForWatchMeasurement(true, false)).toBe(false);
        expect(await service.summary()).toMatchObject({ sizedAt: before.sizedAt, measurement: { status: 'ready' } });
        expect(measurements()).toBe(start);
        await writeFile(join(cache, 'bytes'), Buffer.alloc(65536, 2));
        await policy.setStorage({ logRetentionDays: 31 });
    } catch (error) {
        service.dispose();
        throw error;
    }
    const hold = await holdDirectory(cache);
    let publications = 0;
    const published = deferred();
    const off = service.subscribe(() => { publications++; published.resolve(); });
    let reads: Promise<unknown>[] = [];
    const sizing = service.waitForWatchMeasurement(true, false);
    try {
        const completed: unknown[] = [];
        const start = measurements();
        await hold.entered.promise;
        reads = Array.from({ length: 3 }, () => service.summary().then(value => { completed.push(value); return value; }));
        await nextTurn();
        expect(completed, 'all reads settle before the held filesystem measurement').toHaveLength(3);
        for (const summary of completed) expect(HappierStorageSummaryV1Schema.parse(summary)).toMatchObject({
            sizedAt: before.sizedAt, categories: before.categories, measurement: { status: 'measuring', hasMeasured: true },
        });
        expect(publications).toBe(0);
        hold.release.resolve(); await published.promise; await nextTurn();
        const fresh = HappierStorageSummaryV1Schema.parse(await service.summary());
        expect(fresh.measurement).toEqual({ status: 'ready' });
        expect(fresh.revision).toBeGreaterThan(HappierStorageSummaryV1Schema.parse(completed[0]).revision);
        expect(fresh.volumes[0]!.happierBytes).toBeGreaterThan(before.volumes[0]!.happierBytes);
        expect(measurements() - start).toBe(1);
        for (let index = 0; index < 3; index++) await service.summary();
        expect(measurements() - start).toBe(1);
        expect(publications).toBe(1);
    } finally {
        hold.release.resolve(); await Promise.allSettled([sizing, ...reads]);
        hold.restore(); off(); service.dispose();
    }
});

it.each([false, true])('settles failed background work without read retries (prior measurement: %s), then recovers on explicit demand', async hasMeasured => {
    const { service, cache } = await fixture(`failure-${hasMeasured}`);
    if (hasMeasured) { await service.refresh(); service.invalidate(); }
    let failing = true;
    const hold = await holdDirectory(cache, () => failing);
    const published = deferred(); let publications = 0;
    const off = service.subscribe(() => { publications++; published.resolve(); });
    const sizing = service.waitForWatchMeasurement(hasMeasured, true);
    try {
        await hold.entered.promise;
        expect((await service.summary()).measurement).toEqual({ status: 'measuring', hasMeasured });
        hold.release.resolve(); await published.promise; await sizing;
        for (let index = 0; index < 3; index++) {
            const failure = (await service.summary()).measurement;
            expect(failure).toEqual({ status: 'failed', hasMeasured, error: expect.any(String) });
            expect(JSON.stringify(failure)).not.toContain(cache);
        }
        expect(publications).toBe(1);
        failing = false;
        expect((await service.refresh()).measurement).toEqual({ status: 'ready' });
        expect(publications).toBe(2);
    } finally { hold.release.resolve(); await sizing; hold.restore(); off(); service.dispose(); }
});

it('retains a cold watch when a concurrent reader cancels', async () => {
    const { service, cache } = await fixture('reader-lifetime');
    const hold = await holdDirectory(cache); const controller = new AbortController();
    const published = deferred(); const off = service.subscribe(published.resolve);
    const watch = service.waitForWatchMeasurement(false, true);
    let anotherWatch: Promise<unknown> | undefined;
    try {
        await hold.entered.promise;
        expect((await service.summary()).measurement).toEqual({ status: 'measuring', hasMeasured: false });
        anotherWatch = service.waitForWatchMeasurement(false, true, controller.signal).catch(error => error);
        controller.abort(); hold.release.resolve();
        expect(await anotherWatch).toMatchObject({ name: 'AbortError' });
        await published.promise;
        expect((await service.summary()).measurement).toEqual({ status: 'ready' });
    } finally { hold.release.resolve(); await watch; await anotherWatch; hold.restore(); off(); service.dispose(); }
});

it('returns typed first-measurement progress without publishing a measured zero', async () => {
    const { service, cache } = await fixture('cold');
    const hold = await holdDirectory(cache); const settled = deferred();
    const off = service.subscribe(settled.resolve);
    const sizing = service.waitForWatchMeasurement(false, true);
    try {
        await hold.entered.promise;
        expect(HappierStorageSummaryV1Schema.parse(await service.summary())).toMatchObject({
            measurement: { status: 'measuring', hasMeasured: false }, categories: [], suggestionsTop: [],
        });
        hold.release.resolve(); await settled.promise; await nextTurn();
        expect(HappierStorageSummaryV1Schema.parse(await service.summary())).toMatchObject({
            measurement: { status: 'ready' }, volumes: [{ happierBytes: expect.any(Number) }],
        });
    } finally { hold.release.resolve(); await sizing; hold.restore(); off(); service.dispose(); }
});

it('retains the measured snapshot cursor when sizing settles during actor disclosure', async () => {
    const { service, cache } = await fixture('disclosure-cursor');
    await service.refresh(); service.invalidate();
    const hold = await holdDirectory(cache); const published = deferred();
    const entered = deferred(); const release = deferred();
    const off = service.subscribe(published.resolve);
    const sizing = service.waitForWatchMeasurement(true, true);
    let read: ReturnType<typeof service.summary> | undefined;
    try {
        await hold.entered.promise;
        read = service.summary({ actor: { accountId: 'owner', custodianAccountId: 'owner', kind: 'person',
            assertCurrent: async () => { entered.resolve(); await release.promise; }, assertCurrentAuthority: async () => {} } });
        await Promise.all([hold.entered.promise, entered.promise]);
        hold.release.resolve(); await published.promise; release.resolve();
        const disclosed = await read;
        expect(disclosed.measurement).toEqual({ status: 'measuring', hasMeasured: true });
        expect(disclosed.revision, 'a watch on this cursor must still see the sizing completion').toBeLessThan(service.revision());
        expect((await service.summary()).measurement).toEqual({ status: 'ready' });
    } finally { release.resolve(); hold.release.resolve(); await sizing; await read; hold.restore(); off(); service.dispose(); }
});
