import { AsyncLocalStorage } from 'node:async_hooks';
import type { HeapProfiler } from 'node:inspector';
import { Session } from 'node:inspector/promises';
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest';
import { db } from '../../../server/sources/storage/db';
import { createGeneratedPrismaClient, onDbClientQuery } from '../../../server/sources/storage/prismaClientConstruction';
import { createAccountTokenForTests, createLightSqliteHarness, type LightSqliteHarness } from '../../../server/sources/testkit/lightSqliteHarness';
import { createAuthenticatedTestApp } from '../../../server/sources/app/api/testkit/sqliteFastify';
import { accountUsageRoutePaths } from '../../../server/sources/app/api/routes/account/accountUsageRoutePaths';
import { registerAccountUsageRoutes } from '../../../server/sources/app/api/routes/account/registerAccountUsageRoutes';
import { registerAccountEncryptionRoutes } from '../../../server/sources/app/api/routes/account/registerAccountEncryptionRoutes';
import { kvRoutes } from '../../../server/sources/app/api/routes/kv/kvRoutes';
import { registerSessionSystemRecordRoutes } from '../../../server/sources/app/api/routes/session/registerSessionSystemRecordRoutes';
import { captureUsageAnalyticsBatchInTx, getUsageAnalyticsPopulationKey, getUsageAnalyticsProjectionKey } from '../../../server/sources/app/usage/query/readUsageAnalyticsBatch';
import { readDatabaseTransactionConfigFromEnv } from '../../../server/sources/config/databaseTransactions';
import { databaseQueryDurationHistogram } from '../../../server/sources/app/monitoring/metrics/databaseDriverMetrics';
import { initializeSessionSystemRecordsProtocolV1Activation, resetSessionSystemRecordsProtocolV1ActivationForTests } from '../../../server/sources/app/session/systemRecords/sessionSystemRecordProtocolContract';
import { readRecord, readRecordListProperty } from '@happier-dev/protocol/inputs/inputRecords';
import { getUsageQueryKey, resolveUsageQueryPeriod, usageQueryNeedsContributionRows, type UsageQuery } from '@happier-dev/protocol/inputs/usageQuery';
import { readUsageContributionProjection, resolveEffectiveUsageCostUsd } from '@happier-dev/protocol/usage/usageCost';
import { getUsageAnalyticsQueryRequestKey, UsageAnalyticsQueryBatchRequestSchema, UsageAnalyticsQueryBatchResponseSchema,
    type UsageAnalyticsQueryBatchRequest, type UsageAnalyticsQueryBatchResponse, type UsageAnalyticsQueryResponse } from '@happier-dev/protocol/usage/usageAnalyticsContracts';
import { resolveUsageBucketBounds } from '@happier-dev/protocol/usage/usageCalendar';
import { summarizeUsageWork } from '../components/settings/usage/widgets/usageWorkPresentation';
import { buildUsageAnalyticsViewModel } from '../sync/api/account/usageAnalytics';
import type { UsageQueryAccountContext } from '../sync/api/account/usageQueryResource';
import type { UsagePeriod } from '../sync/api/account/usagePeriods';
import { upsertServerProfile } from '../sync/domains/server/serverProfiles';
import { TokenStorage } from '../auth/storage/tokenStorage';
import { installLocalStorageMock, installWebLockManagerMock } from '../auth/storage/tokenStorage.web.testHelpers';
import { seedUsageRigAccountingRows, USAGE_RIG_NOW } from './testkit/fixtures/usageRigAccounting';
import { buildUsageRigPresetPlans } from './testkit/fixtures/usageRigPresets';

type GroupedWireFieldObservation = {
    frameBytes: number;
    overheadBytes: number;
    resultValueFields: Array<Record<string, number>>;
};

type RequestObservation = {
    status: number;
    bytes: number;
    chunks: number;
    headersMs: number;
    bodyAwaitMs: number;
    decodeAndAdmitMs: number;
    coalescing?: { bytes: number; bufferingMs: number; memoryBefore: NodeJS.MemoryUsage; memoryAfter: NodeJS.MemoryUsage };
    framing?: {
        lines: number;
        maxChunkBytes: number;
        maxLineBytes: number;
        carriedPrefixBytes: number;
        unreadSuffixBytes: number;
        censusMs: number;
    };
    server: Record<string, number>;
    driver?: { statements: number; durationMs: number };
    delivery?: { catalogBytes: number; groupedBytes: number; detailBytes: number; groupedResults: number; exactInputs: number;
        censusMs: number; groupedWireFields?: GroupedWireFieldObservation[] };
    demand: { queries: number; populations: number; coordinates: number; detail: number; sessions: number; compact: boolean; projection: string | null };
};

const periods = ['year', '7days', '30days'] as const satisfies readonly UsagePeriod[];
const costBases = ['auto', 'estimated'] as const satisfies readonly UsageQuery['costBasis'][];
const tokenFields = ['input', 'output', 'reasoning', 'cacheRead', 'cacheWrite', 'total'] as const;

function summarizeAccountingAllocations(head: HeapProfiler.SamplingHeapProfileNode) {
    const owners = new Map<string, { selfSizeBytes: number; sites: Map<string, number> }>();
    const protocolByCallerSelfSizeBytes = { ui: 0, server: 0, other: 0, unattributed: 0 };
    type Caller = keyof typeof protocolByCallerSelfSizeBytes;
    const remaining: Array<{ node: HeapProfiler.SamplingHeapProfileNode; caller: Caller }> = [{ node: head, caller: 'unattributed' }];
    while (remaining.length) {
        const { node, caller } = remaining.pop()!;
        const { url, functionName, lineNumber } = node.callFrame;
        const normalizedUrl = url.replaceAll('\\', '/');
        const source = normalizedUrl.match(/(?:^|\/)(apps\/(ui|server)\/sources|packages\/(protocol)\/(?:src|dist))\/([^?#]+)/);
        const observer = normalizedUrl.match(/(?:^|\/)((?:@vitest\/spy|vitest)\/[^?#]+)/);
        const owner = observer || source?.[4] === 'dev/usageRigAccountingProfile.composed.integration.spec.ts' ? 'rig'
            : source ? (source[2] ?? source[3]!) : url.startsWith('node:') ? 'node' : 'unattributed';
        // Use the nearest recognized UI, server, or rig caller on the sampled stack.
        // VM and library frames leave that ancestry intact. Async callers may be missing.
        const childCaller = owner === 'ui' || owner === 'server' ? owner : owner === 'rig' ? 'other' : caller;
        for (const child of node.children) remaining.push({ node: child, caller: childCaller });
        if (node.selfSize === 0) continue;
        if (owner === 'protocol') protocolByCallerSelfSizeBytes[caller] += node.selfSize;
        const sourceFile = source ? `${source[1]}/${source[4]}` : observer?.[1] ?? (owner === 'node' ? url : null);
        const site = sourceFile ? `${sourceFile}:${lineNumber + 1} ${functionName || '(anonymous)'}` : '(unknown source)';
        const entry = owners.get(owner) ?? { selfSizeBytes: 0, sites: new Map<string, number>() };
        entry.selfSizeBytes += node.selfSize;
        entry.sites.set(site, (entry.sites.get(site) ?? 0) + node.selfSize);
        owners.set(owner, entry);
    }
    const leafOwners = Object.fromEntries([...owners].map(([owner, { selfSizeBytes, sites }]) => [owner, { selfSizeBytes,
        topSites: Array.from(sites, ([site, bytes]) => ({ site, selfSizeBytes: bytes }))
            .sort((a, b) => b.selfSizeBytes - a.selfSizeBytes).slice(0, 10) }]));
    return { owners: leafOwners, protocolByCallerSelfSizeBytes };
}

type AccountingAllocationSample =
    | { status: 'unavailable'; phase: 'start' | 'stop' }
    | ({ status: 'sampled'; nodeVersion: string; includeCollectedRequested: true;
        memoryBefore: NodeJS.MemoryUsage; memoryAfter: NodeJS.MemoryUsage } & ReturnType<typeof summarizeAccountingAllocations>);

async function sampleAccountingColdRead<T>(read: () => Promise<T>, report: (sample: AccountingAllocationSample) => void): Promise<T> {
    const inspector = new Session();
    try {
        inspector.connect();
        // Use the inspector protocol's default interval. Its bundled type omits the GC flags.
        const options = { samplingInterval: 32_768, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true };
        await inspector.post('HeapProfiler.startSampling', options);
    } catch {
        inspector.disconnect();
        report({ status: 'unavailable', phase: 'start' });
        return await read();
    }
    // The sampled isolate includes the UI, Fastify/SQLite, and the rig observers.
    const memoryBefore = process.memoryUsage();
    try {
        return await read();
    } finally {
        const memoryAfter = process.memoryUsage();
        try {
            const { profile } = await inspector.post('HeapProfiler.stopSampling');
            report({ status: 'sampled', nodeVersion: process.version, includeCollectedRequested: true, memoryBefore, memoryAfter,
                ...summarizeAccountingAllocations(profile.head) });
        } catch {
            report({ status: 'unavailable', phase: 'stop' });
        } finally {
            inspector.disconnect();
        }
    }
}

/** Count disjoint JSON field values, with their surrounding keys and syntax left as overhead. */
function observeGroupedWireFields(wire: unknown, frameBytes: number): GroupedWireFieldObservation {
    let valueBytes = 0;
    const resultValueFields = readRecordListProperty(wire, 'results').map(result => {
        const fields: Array<[string, number]> = [];
        function measureFields(record: Readonly<Record<string, unknown>>, parent = '') {
            for (const [field, value] of Object.entries(record)) {
                const path = parent ? `${parent}.${field}` : field;
                // Admission closes these objects. Pricing maps, IDs, and all other values stay opaque.
                if (path === 'summary' || path === 'summary.accountingCalendar') {
                    measureFields(readRecord(value), path);
                } else {
                    const bytes = Buffer.byteLength(JSON.stringify(value));
                    valueBytes += bytes;
                    fields.push([path, bytes]);
                }
            }
        }
        measureFields(readRecord(result.value));
        return Object.fromEntries(fields);
    });
    return { frameBytes, overheadBytes: frameBytes - valueBytes, resultValueFields };
}

/** Inspect the admitted NDJSON without reopening the stream or retaining row bodies. */
function observeAccountingDelivery(input: UsageAnalyticsQueryBatchRequest, eventTimes: ReadonlyMap<string, number>, profileAllocations: boolean) {
    const queries = new Set(input.queries.map(getUsageAnalyticsQueryRequestKey));
    const detail = new Set((input.contributionQueries ?? []).map(getUsageAnalyticsQueryRequestKey));
    const delivered = new Set<string>();
    const exactInputs = new Map([...detail].map(key => [key, new Set<string>()]));
    const counts: NonNullable<RequestObservation['delivery']> = { catalogBytes: 0, groupedBytes: 0, detailBytes: 0,
        groupedResults: 0, exactInputs: 0, censusMs: 0, ...(profileAllocations ? { groupedWireFields: [] } : {}) };
    const errors = new Set<string>();
    let opened = false;
    return { counts, errors, record: (wire: unknown, batch: UsageAnalyticsQueryBatchResponse) => {
        const started = performance.now();
        // Fastify writes one minified JSON record plus a newline. Count only records
        // that carry authorized units. The network byte counter observes the full body independently.
        const bytes = Buffer.byteLength(JSON.stringify(wire)) + 1;
        if (batch.results.length) {
            counts.groupedWireFields?.push(observeGroupedWireFields(wire, bytes));
            let allowed = opened && !batch.priceCatalog && !batch.contributionPages;
            for (const result of batch.results) {
                const key = getUsageAnalyticsQueryRequestKey(result.query);
                if (!queries.has(key) || delivered.has(key)) allowed = false;
                delivered.add(key);
                if ('value' in result) {
                    const { query, value } = result;
                    if (value.contributions !== undefined || Object.values(value.breakdowns ?? {})
                        .some(groups => groups && groups.length > query.topLimit + 1)) allowed = false;
                    for (const buckets of [value.series, value.modelTimeline, value.engineTimeline]) {
                        if (!buckets) continue;
                        if (new Set(buckets.map(bucket => bucket.bucketStartMs)).size !== buckets.length || buckets.some(bucket => {
                            const canonical = resolveUsageBucketBounds(query.granularity, bucket.bucketStartMs, query.timeZoneOffsetMinutes);
                            return bucket.bucketStartMs !== canonical.bucketStartMs || bucket.bucketEndMs !== canonical.bucketEndMs
                                || bucket.bucketEndMs <= (query.dateRange?.startMs ?? -Infinity)
                                || bucket.bucketStartMs >= (query.dateRange?.endMs ?? Infinity);
                        })) allowed = false;
                    }
                }
            }
            if (allowed) counts.groupedBytes += bytes;
            else errors.add('unexpected grouped result, raw rows, calendar buckets or named/Other ranks');
        } else if (batch.contributionPages) {
            let allowed = opened && !batch.priceCatalog;
            for (const page of batch.contributionPages) {
                const key = getUsageAnalyticsQueryRequestKey(page.query);
                const pageInputs = exactInputs.get(key);
                if (!pageInputs) { allowed = false; continue; }
                for (const row of page.rows) {
                    const observedAt = eventTimes.get(row.id);
                    if (observedAt !== row.observedAtMs || pageInputs.has(row.id)
                        || observedAt < (page.query.dateRange?.startMs ?? -Infinity)
                        || observedAt >= (page.query.dateRange?.endMs ?? Infinity)) { allowed = false; continue; }
                    pageInputs.add(row.id);
                    counts.exactInputs++;
                }
            }
            if (allowed) counts.detailBytes += bytes;
            else errors.add('unexpected or duplicated exact contribution input');
        } else if (!opened && Boolean(batch.priceCatalog) === input.queries.some(query => query.includePriceCatalog === true)) {
            opened = true;
            counts.catalogBytes = bytes;
        } else {
            errors.add('unexpected repeated accounting catalog or empty record');
        }
        counts.groupedResults = delivered.size;
        counts.censusMs += performance.now() - started;
    } };
}

const deliveryScope = new AsyncLocalStorage<ReturnType<typeof observeAccountingDelivery>>();

function observeAccountingBoundary() {
    const safeParse = UsageAnalyticsQueryBatchResponseSchema.safeParse;
    return vi.spyOn(UsageAnalyticsQueryBatchResponseSchema, 'safeParse').mockImplementation((wire, options) => {
        const admitted = safeParse(wire, options);
        if (admitted.success) deliveryScope.getStore()?.record(wire, admitted.data);
        return admitted;
    });
}

function observeAccountingDriverStatements(app: ReturnType<typeof createAuthenticatedTestApp>): () => void {
    const requestTiming = new AsyncLocalStorage<NonNullable<RequestObservation['driver']>>();
    const observe = databaseQueryDurationHistogram.observe;
    const observation = vi.spyOn(databaseQueryDurationHistogram, 'observe').mockImplementation((...args: unknown[]) => {
        const timing = requestTiming.getStore();
        const durationMs = args.at(-1);
        if (timing && typeof durationMs === 'number') {
            timing.statements++;
            timing.durationMs += durationMs;
        }
        // Observe the real adapter timings without replacing the metrics sink.
        Reflect.apply(observe, databaseQueryDurationHistogram, args);
    });
    app.addHook('onRequest', (request, _reply, done) => {
        if (request.routeOptions.url !== accountUsageRoutePaths.analyticsQueryBatch) return done();
        requestTiming.run({ statements: 0, durationMs: 0 }, done);
    });
    app.addHook('onSend', (_request, reply, payload, done) => {
        const timing = requestTiming.getStore();
        if (timing) {
            reply.header('x-usage-rig-driver-statements', String(timing.statements));
            reply.header('x-usage-rig-driver-ms', String(timing.durationMs));
        }
        done(null, payload);
    });
    return () => observation.mockRestore();
}

function verifyAccountingGroups(accounting: UsageAnalyticsQueryResponse, query: UsageQuery): string[] {
    const failures: string[] = [];
    for (const dimension of query.breakdown) {
        if (!accounting.coverage?.ranked.some(rank => rank.dimension === dimension && rank.complete)) continue;
        const groups = accounting.breakdowns?.[dimension] ?? [];
        if (groups.reduce((total, group) => total + group.eventCount, 0) !== accounting.totals.eventCount) {
            failures.push(`${dimension} groups did not partition accounted events`);
        }
        for (const field of tokenFields) {
            if (groups.reduce((total, group) => total + (group.tokens[field] ?? 0), 0) !== (accounting.totals.tokens[field] ?? 0)) {
                failures.push(`${dimension} groups did not conserve ${field} tokens`);
            }
        }
    }
    if (query.metric === 'tokens' && accounting.modelTimeline?.length && accounting.coverage?.ranked.some(rank => rank.dimension === 'model' && rank.complete)) {
        const { modelMix } = buildUsageAnalyticsViewModel(accounting, { period: 'all', metric: 'tokens', focus: null, costMode: query.costBasis }, query.timeZoneOffsetMinutes);
        if (modelMix.keys.reduce((total, key) => total + (key.totalTokens ?? 0), 0) !== accounting.totals.tokens.total
            || modelMix.buckets.some(bucket => bucket.tokens.reduce<number>((total, tokens) => total + (tokens ?? 0), 0) !== (bucket.total ?? 0))) {
            failures.push('model timeline groups and Other did not conserve tokens');
        }
    }
    return failures;
}

function observeAccountingResponse(response: Response, observation: RequestObservation): Response {
    const body = response.body;
    if (!body) return response;
    const framing = response.headers.get('content-type')?.includes('application/x-ndjson')
        ? { lines: 0, maxChunkBytes: 0, maxLineBytes: 0, carriedPrefixBytes: 0, unreadSuffixBytes: 0, censusMs: 0 }
        : undefined;
    observation.framing = framing;
    const acquire = body.getReader.bind(body);
    Object.defineProperty(body, 'getReader', { value: () => {
        const reader = acquire();
        const read = reader.read.bind(reader);
        let partialLineBytes = 0;
        reader.read = async () => {
            const started = performance.now();
            const result = await read();
            const receivedAt = performance.now();
            observation.bodyAwaitMs += receivedAt - started;
            const chunk = result.value;
            if (chunk) {
                observation.bytes += chunk.byteLength;
                observation.chunks++;
            }
            if (framing) {
                if (chunk?.byteLength) {
                    framing.maxChunkBytes = Math.max(framing.maxChunkBytes, chunk.byteLength);
                    // These volumes describe operands the current parser can revisit or slice.
                    // They describe the decoded body shape, independent of engine string allocation.
                    framing.carriedPrefixBytes += partialLineBytes;
                    let start = 0;
                    for (let newline = chunk.indexOf(0x0a); newline !== -1; newline = chunk.indexOf(0x0a, start)) {
                        framing.lines++;
                        framing.maxLineBytes = Math.max(framing.maxLineBytes, partialLineBytes + newline - start);
                        framing.unreadSuffixBytes += chunk.byteLength - newline - 1;
                        partialLineBytes = 0;
                        start = newline + 1;
                    }
                    partialLineBytes += chunk.byteLength - start;
                }
                if (result.done && partialLineBytes > 0) {
                    framing.lines++;
                    framing.maxLineBytes = Math.max(framing.maxLineBytes, partialLineBytes);
                    partialLineBytes = 0;
                }
                framing.censusMs += performance.now() - receivedAt;
            }
            return result;
        };
        return reader;
    } });
    return response;
}

async function coalesceAccountingResponse(response: Response, observation: RequestObservation): Promise<Response> {
    if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('application/x-ndjson')) return response;
    const memoryBefore = process.memoryUsage();
    const started = performance.now();
    const bytes = new Uint8Array(await response.arrayBuffer());
    const body = new ReadableStream<Uint8Array>({ start(controller) {
        if (bytes.byteLength) controller.enqueue(bytes);
        controller.close();
    } });
    const replay = new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
    observation.coalescing = { bytes: bytes.byteLength, bufferingMs: performance.now() - started, memoryBefore, memoryAfter: process.memoryUsage() };
    return replay;
}

function makeContext(origin: string, credentials: UsageQueryAccountContext['credentials'],
    scope: UsageQueryAccountContext['accountLifetime']['scope'], observations: RequestObservation[], eventTimes?: ReadonlyMap<string, number>,
    diagnostics?: Readonly<{ coalesceBody: boolean; profileAllocations: boolean }>) {
    let current = true;
    const settlements: Promise<void>[] = [];
    let batch: UsageAnalyticsQueryBatchRequest | undefined;
    const deliveryErrors = new Set<string>();
    const retireListeners = new Set<() => void>();
    const accountLifetime: UsageQueryAccountContext['accountLifetime'] = {
        scope, isCurrent: () => current,
        onRetire(cancel) {
            retireListeners.add(cancel);
            return { dispose() { retireListeners.delete(cancel); } };
        },
    };
    const request: UsageQueryAccountContext['request'] = async (path, init) => {
        const headers = new Headers(init?.headers);
        headers.set('Authorization', `Bearer ${credentials.token}`);
        return fetch(new URL(path, origin), { ...init, headers });
    };
    const context: UsageQueryAccountContext = { credentials, accountLifetime, request,
        readTransport: { scope: {}, serverId: scope.serverId, key: `usage-rig-profile:${scope.accountId}`,
            async read(path, init, options, consume) {
                const started = performance.now();
                options?.onIssued?.();
                const response = await request(path, init);
                if (path !== accountUsageRoutePaths.analyticsQueryBatch) return consume(response);
                const input = batch = UsageAnalyticsQueryBatchRequestSchema.parse(JSON.parse(String(init?.body)));
                const driverStatements = response.headers.get('x-usage-rig-driver-statements');
                const driverMs = response.headers.get('x-usage-rig-driver-ms');
                const observation: RequestObservation = {
                    status: response.status, bytes: 0, chunks: 0, headersMs: performance.now() - started,
                    bodyAwaitMs: 0, decodeAndAdmitMs: 0,
                    server: Object.fromEntries((response.headers.get('server-timing') ?? '').split(',').flatMap(header => {
                        const [name, duration] = header.trim().split(';dur=');
                        return name && duration ? [[name, Number(duration)]] : [];
                    })),
                    ...(driverStatements !== null && driverMs !== null
                        ? { driver: { statements: Number(driverStatements), durationMs: Number(driverMs) } } : {}),
                    demand: { queries: input.queries.length,
                        populations: new Set(input.queries.map(getUsageAnalyticsPopulationKey)).size,
                        coordinates: new Set(input.queries.map(getUsageAnalyticsProjectionKey)).size,
                        detail: input.contributionQueries?.length ?? (input.includeContributions ? input.queries.length : 0),
                        sessions: input.sessionQueries?.length ?? 0, compact: input.contributionQueries !== undefined,
                        projection: readUsageContributionProjection(new Headers(init?.headers).get('Accept')) ?? null },
                };
                observations.push(observation);
                const delivered = diagnostics?.coalesceBody ? await coalesceAccountingResponse(response, observation) : response;
                const consumeStarted = performance.now();
                const delivery = eventTimes && input.contributionQueries !== undefined
                    ? observeAccountingDelivery(input, eventTimes, diagnostics?.profileAllocations ?? false) : undefined;
                const observed = observeAccountingResponse(delivered, observation);
                const pending = delivery ? deliveryScope.run(delivery, () => consume(observed)) : consume(observed);
                const observeSettlement = () => {
                    observation.decodeAndAdmitMs = performance.now() - consumeStarted - observation.bodyAwaitMs
                        - (delivery?.counts.censusMs ?? 0) - (observation.framing?.censusMs ?? 0);
                    if (!delivery) return;
                    observation.delivery = delivery.counts;
                    for (const error of delivery.errors) deliveryErrors.add(error);
                };
                settlements.push(pending.then(observeSettlement, observeSettlement));
                return pending;
            },
        },
    };
    return { context, deliveryErrors, readBatch: () => batch, settleTransport: () => Promise.all(settlements), retire() {
        current = false;
        for (const cancel of retireListeners) cancel();
        retireListeners.clear();
    } };
}

async function openAccount(origin: string, accountId: string) {
    const locks = installWebLockManagerMock();
    const webStorage = installLocalStorageMock();
    onTestFinished(() => { webStorage.restore(); locks.restore(); });
    const profile = await upsertServerProfile({ serverUrl: origin, name: 'Usage accounting profile', source: 'manual' });
    const scope = { serverId: profile.id, accountId };
    const credentials = { token: await createAccountTokenForTests(accountId, { kind: 'account', authority: 'present_user' }) };
    expect(await TokenStorage.setCredentialsForServerUrl(origin, { serverId: scope.serverId }, credentials)).toBe(true);
    return { scope, credentials };
}

/** Capture the canonical SQLite read on an observed connection outside the timed HTTP measurement. */
async function observeSqliteRead(accountId: string, batch: UsageAnalyticsQueryBatchRequest) {
    const driverStatementMs: number[] = [];
    const { client: sqlite } = await createGeneratedPrismaClient('sqlite', undefined, {
        log: [{ emit: 'event', level: 'query' }], observeStatementDurationMs: duration => { driverStatementMs.push(duration); },
    });
    const statements: Array<{ query: string; params: string }> = [];
    onDbClientQuery(sqlite, event => {
        if (event.query.startsWith('SELECT') && event.query.includes('UsageEvent')) statements.push(event);
    });
    try {
        // This observation owns the seeded test database's idle connection. An
        // isolated observation doesn't add Prisma query logging to timed reads.
        const { timeoutMs } = readDatabaseTransactionConfigFromEnv(process.env, 'sqlite');
        const captureStarted = performance.now();
        const captured = await sqlite.$transaction(tx => captureUsageAnalyticsBatchInTx(tx, accountId, batch.queries),
            { timeout: timeoutMs });
        const captureMs = performance.now() - captureStarted;
        const driver = { statements: driverStatementMs.length, durationMs: driverStatementMs.reduce((total, duration) => total + duration, 0) };
        const bodyRows = new Set([...captured.snapshots.values()].flatMap(snapshot => snapshot.rows.map(row => row.id))).size;
        const evidenceRows = Math.max(...[...captured.snapshots.values()].map(snapshot => snapshot.evidenceRows?.length ?? 0));
        const plans = await Promise.all(statements.map(async statement => {
            const params: unknown = JSON.parse(statement.params);
            if (!Array.isArray(params)) throw new Error('Expected SQLite statement bind array');
            // Prisma query events serialize DateTime binds as ISO strings. The
            // SQLite adapter executes those binds as integer milliseconds.
            const dates = params.flatMap(value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/u.test(value) ? [value] : []);
            const binds = params.map(value => dates.includes(value) ? BigInt(Date.parse(value)) : value);
            const where = statement.query.split(' WHERE ')[1] ?? '';
            const kind = /\bid["\x60]\s+IN\s*\(/u.test(where) ? 'body-by-id'
                : statement.query.includes('inputTokens') ? 'body-range'
                : /\bsource["\x60]\s*=/u.test(where) ? 'legacy-bridges'
                : /\bscope["\x60]\s*=/u.test(where) ? 'retention-boundaries'
                : /\bsessionId["\x60]\s+IN\s*\(/u.test(where) ? 'session-predecessors'
                : 'evidence-range';
            const plan = await sqlite.$queryRawUnsafe<Array<{ detail: string }>>(`EXPLAIN QUERY PLAN ${statement.query}`, ...binds);
            const [{ rows }] = await sqlite.$queryRawUnsafe<Array<{ rows: bigint }>>(`SELECT COUNT(*) AS rows FROM (${statement.query})`, ...binds);
            return { kind, rows: Number(rows), dates, detail: plan.map(step => step.detail) };
        }));
        console.info(JSON.stringify({ kind: 'usage-accounting-sqlite-plan', view: 'sources', bodyRows, evidenceRows, captureMs, driver, plans }));
        expect(bodyRows).toBe(45_000);
        expect(evidenceRows).toBe(45_000);
        // The compatibility and predecessor probes are separate from the page's body selection.
        // None repeats a population read for these 45,000 ordinary in-period events.
        expect(plans.map(({ kind, rows }) => ({ kind, rows })).sort((left, right) => left.kind.localeCompare(right.kind))).toEqual([
            { kind: 'body-range', rows: 45_000 }, { kind: 'legacy-bridges', rows: 0 },
            { kind: 'retention-boundaries', rows: 0 }, { kind: 'session-predecessors', rows: 0 },
        ]);
    } finally { await sqlite.$disconnect(); }
}

describe('Usage RIG accounting phase census', () => {
    let harness: LightSqliteHarness;
    let accountId: string;
    let app: ReturnType<typeof createAuthenticatedTestApp>;
    let origin: string;
    let stopObservingDriver: (() => void) | undefined;
    let deliveryObserver: ReturnType<typeof observeAccountingBoundary> | undefined;
    const seededTotals = new Map<UsagePeriod, { eventCount: number; tokens: number }>();
    const eventTimes = new Map<string, number>();
    beforeAll(async () => {
        harness = await createLightSqliteHarness({ tempDirPrefix: 'happier-usage-rig-profile-', initAuth: true, env: { METRICS_ENABLED: 'true' } });
        await expect(initializeSessionSystemRecordsProtocolV1Activation(db)).resolves.toBe(true);
        const account = await db.account.create({ data: { publicKey: null, encryptionMode: 'plain' }, select: { id: true } });
        accountId = account.id;
        const sessions = await Promise.all(['claude', 'codex'].map(agent => db.session.create({
            data: { accountId, tag: `usage-rig-profile-${agent}`, encryptionMode: 'plain', metadata: '{}' }, select: { id: true },
        })));
        const rows = seedUsageRigAccountingRows(accountId, sessions[0]!.id, sessions[1]!.id);
        for (const period of periods) {
            const { startMs, endMs } = resolveUsageQueryPeriod({ period: { relative: period }, timeZoneOffsetMinutes: 0 }, USAGE_RIG_NOW + 1);
            let eventCount = 0;
            let tokens = 0;
            for (const row of rows) {
                const at = row.observedAt.getTime();
                if (at < (startMs ?? -Infinity) || at >= (endMs ?? Infinity)) continue;
                eventCount++;
                tokens += row.totalTokens;
            }
            seededTotals.set(period, { eventCount, tokens });
        }
        for (let offset = 0; offset < rows.length; offset += 1_000) await db.usageEvent.createMany({ data: rows.slice(offset, offset + 1_000) });
        for (const row of await db.usageEvent.findMany({ where: { accountId }, select: { id: true, observedAt: true } })) {
            eventTimes.set(row.id, row.observedAt.getTime());
        }
        app = createAuthenticatedTestApp({ authentication: 'real' });
        stopObservingDriver = observeAccountingDriverStatements(app);
        deliveryObserver = observeAccountingBoundary();
        registerAccountUsageRoutes(app);
        registerAccountEncryptionRoutes(app);
        kvRoutes(app);
        registerSessionSystemRecordRoutes(app);
        origin = await app.listen({ port: 0, host: '127.0.0.1' });
    }, 120_000);
    afterAll(async () => {
        try {
            if (app) await app.close();
        } finally {
            deliveryObserver?.mockRestore();
            stopObservingDriver?.();
            resetSessionSystemRecordsProtocolV1ActivationForTests();
            if (harness) await harness.close();
        }
    });

    const cases = periods.flatMap(period => costBases.map(costBasis => ({ period, costBasis })));
    it.each(cases)('profiles canonical $period/$costBasis presets over loopback', async ({ period, costBasis }) => {
        const readUiUsageQueryBatch = (await import('../sync/api/account/usageQueryResource')).readUiUsageQueryBatch;
        const clock = vi.spyOn(Date, 'now').mockReturnValue(USAGE_RIG_NOW + 1);
        const failures: Array<{ view: string; error: string }> = [];
        let sqliteProbe: UsageAnalyticsQueryBatchRequest | undefined;
        const inspectSqlite = period === 'year' && costBasis === 'auto';
        try {
            const { scope, credentials } = await openAccount(origin, accountId);
            const selectedViews = process.env.HAPPIER_USAGE_RIG_PROFILE_VIEWS?.split(',');
            const profileAllocations = process.env.HAPPIER_USAGE_RIG_PROFILE_ALLOCATIONS === '1';
            const coalesceBody = process.env.HAPPIER_USAGE_RIG_COALESCE_BODY === '1';
            const bodyMode = coalesceBody ? 'coalesced' : 'network';
            const plans = buildUsageRigPresetPlans(scope, period, costBasis).filter(plan => !selectedViews || selectedViews.includes(plan.id));
            if (selectedViews) expect(plans.map(plan => plan.id).sort()).toEqual([...selectedViews].sort());
            const presentationPlans = (['tokens', 'cost'] as const).map(metric => ({ metric,
                plans: new Map(buildUsageRigPresetPlans(scope, period, costBasis, metric).map(view => [view.id, view.plan])) }));
            for (const { id: view, plan, inventory } of plans) {
                const observations: RequestObservation[] = [];
                const { context, deliveryErrors, readBatch, settleTransport, retire } = makeContext(origin, credentials, scope, observations, eventTimes,
                    { coalesceBody, profileAllocations });
                const input = plan.input!;
                let projectMs = 0;
                let projects = 0;
                let pendingProjection: Promise<void> | undefined;
                let latestProjection: (() => void) | undefined;
                const metrics = [...new Set(input.queries.map(query => `${query.metric}/${query.costBasis}`))];
                const needsContributionRows = input.queries.some(query => query.includeAccounting && usageQueryNeedsContributionRows(query));
                let slices: unknown;
                let observedCold = false;
                let allocations: AccountingAllocationSample | undefined;
                let started = performance.now();
                try {
                    const readCold = async () => {
                        started = performance.now();
                        try {
                            const result = await readUiUsageQueryBatch(context, input, undefined, undefined, { onProgress(reproject) {
                                // Queue the latest progress projection and time its actual call.
                                latestProjection = () => {
                                    const projectionStarted = performance.now();
                                    reproject(undefined);
                                    projectMs += performance.now() - projectionStarted;
                                    projects++;
                                };
                                return pendingProjection ??= Promise.resolve().then(() => {
                                    pendingProjection = undefined;
                                    latestProjection?.();
                                    latestProjection = undefined;
                                });
                            } });
                            return { result, elapsedMs: performance.now() - started };
                        } finally {
                            await settleTransport();
                            // Counts already live in deliveryScope; drop the spy's raw call and result references.
                            if (profileAllocations) deliveryObserver?.mockClear();
                        }
                    };
                    if (profileAllocations) deliveryObserver?.mockClear();
                    const { result, elapsedMs } = profileAllocations
                        ? await sampleAccountingColdRead(readCold, sample => { allocations = sample; }) : await readCold();
                    const byKey = new Map(result.results.map(slice => [slice.key, slice]));
                    const inventoryAccounting = byKey.get(getUsageQueryKey(inventory))?.accounting;
                    const expected = seededTotals.get(period)!;
                    if (inventoryAccounting?.totals.eventCount !== expected.eventCount
                        || inventoryAccounting.totals.tokens.total !== expected.tokens) {
                        failures.push({ view, error: `period inventory did not conserve ${expected.eventCount} events and ${expected.tokens} tokens` });
                    }
                    const shapeCensusStarted = performance.now();
                    const namedProjects = new Set<string>();
                    let workPresentationMs: number | undefined;
                    slices = input.queries.map(query => {
                        const slice = byKey.get(getUsageQueryKey(query));
                        const accountingStatus = slice?.sources.find(source => source.source === 'accounting');
                        if (!slice || query.includeAccounting && (!slice.accounting || accountingStatus?.status !== 'available')) {
                            failures.push({ view, error: accountingStatus?.errorCode ?? 'accounting slice did not settle' });
                        } else if (!query.includeAccounting && slice.accounting) {
                            failures.push({ view, error: 'non-accounting widget received accounting' });
                        }
                        const accounting = slice?.accounting;
                        // These fixtures have no named Projects. Other tabs use their own Work presenters.
                        let work: ReturnType<typeof summarizeUsageWork> | undefined;
                        if (view === 'work' && slice?.work) {
                            const workStarted = performance.now();
                            work = summarizeUsageWork(slice.work, slice.accounting!.contributions!, query, namedProjects);
                            workPresentationMs = (workPresentationMs ?? 0) + (performance.now() - workStarted);
                        }
                        const coachFindings = slice?.coach?.findings.map(finding => ({
                            detector: finding.detectorId,
                            observations: finding.evidence.length,
                            seriesPoints: finding.evidenceSeries?.map(series => series.points.length) ?? [],
                        }));
                        if (query.includeCoach) {
                            // The fixture has complete measured input categories for every event.
                            // Each reading is available to Why/Diagnostics and to the wide row's trend.
                            const cache = coachFindings?.find(finding => finding.detector === 'cache_economics');
                            if (cache?.observations !== expected.eventCount || cache.seriesPoints.length !== 3
                                || cache.seriesPoints.some(points => points !== expected.eventCount)) {
                                failures.push({ view, error: 'Coach lost exact accounting observations or trend points' });
                            }
                        }
                        return { metric: query.metric, costBasis: query.costBasis, events: accounting?.totals.eventCount,
                            series: accounting?.series?.length,
                            modelBuckets: accounting?.modelTimeline?.length,
                            calendarDays: accounting?.activity?.calendarDays?.length,
                            weekdayHourBuckets: accounting?.activity?.weekdayHourBuckets?.length,
                            sourceCoverageRows: accounting?.coverage?.sources.length,
                            breakdownRows: Object.values(accounting?.breakdowns ?? {}).reduce((count, entries) => count + (entries?.length ?? 0), 0),
                            coachFindings,
                            contributions: accounting?.contributions?.length, sourceErrors: slice?.sources.filter(source => source.status === 'error'),
                            accountingStatus: accountingStatus?.status, omissions: slice?.incomplete?.omittedSections,
                            ...(work ? { work: { projects: work.projects.length, sessions: work.sessions.length,
                                branches: work.branches.length, outcomes: work.outcomes.length } } : {}),
                        };
                    });
                    const shapeCensusMs = performance.now() - shapeCensusStarted;
                    for (const query of input.queries) {
                        const accounting = byKey.get(getUsageQueryKey(query))?.accounting;
                        if (accounting) for (const error of verifyAccountingGroups(accounting, query)) failures.push({ view, error });
                    }
                    if (observations.length !== 1 || !observations[0]?.demand.compact) failures.push({ view,
                        error: `unexpected accounting acquisitions ${observations.length}` });
                    if (observations.some(observation => !observation.driver || observation.driver.statements <= 0
                        || !(observation.driver.durationMs > 0))) failures.push({ view,
                        error: 'real accounting response had no request-scoped driver timing' });
                    if (observations.some(observation => (observation.demand.detail > 0) !== needsContributionRows)) {
                        failures.push({ view, error: 'accounting transport raw-row demand differs from rendered queries' });
                    }
                    for (const error of deliveryErrors) failures.push({ view, error });
                    for (const observation of observations) {
                        const delivery = observation.delivery;
                        const expectedInputs = needsContributionRows ? expected.eventCount : 0;
                        if (!delivery || delivery.groupedResults !== observation.demand.queries || delivery.exactInputs !== expectedInputs
                            || observation.bytes > delivery.catalogBytes + delivery.groupedBytes + delivery.detailBytes) {
                            failures.push({ view, error: 'accounting wire exceeded the admitted grouped and exact-input byte envelope' });
                        }
                    }
                    const wireShape = needsContributionRows ? 'exact detail' : 'grouped summary';
                    console.info(JSON.stringify({ kind: 'usage-accounting-phases', view, period, costBasis, compact: observations[0]?.demand.compact, metrics, bodyMode, allocations,
                        elapsedMs, projectMs, projects, workPresentationMs, shapeCensusMs, observations, slices, wireShape }));
                    observedCold = true;
                    let previous = result;
                    let previousBatchKey = plan.batchKey;
                    for (const { metric, plans: configured } of presentationPlans) {
                        const presentation = configured.get(view);
                        if (!presentation?.input) throw new Error(`Usage ${view} ${metric} presentation has no query plan`);
                        // Keep the same Account Resource and cost basis through the toolbar rebinds.
                        const before = observations.length;
                        const presentationStarted = performance.now();
                        if (presentation.batchKey !== previousBatchKey) {
                            previous = await readUiUsageQueryBatch(context, presentation.input, undefined, previous);
                            previousBatchKey = presentation.batchKey;
                        }
                        await settleTransport();
                        const accountingRequests = observations.length - before;
                        const delivered = new Map(previous.results.map(slice => [slice.key, slice]));
                        const keys = new Set([...presentation.widgets.values()].flatMap(row =>
                            row.key && row.query?.metric === metric && row.query.includeAccounting ? [row.key] : []));
                        const projectedAmounts = [...keys].map(key => {
                            const slice = delivered.get(key);
                            if (!slice?.accounting || slice.requestedQuery.metric !== metric
                                || slice.sources.find(source => source.source === 'accounting')?.status !== 'available') {
                                failures.push({ view, error: `${metric} widget accounting slice did not settle` });
                                return null;
                            }
                            return metric === 'cost' ? resolveEffectiveUsageCostUsd(slice.accounting.totals.cost, costBasis)
                                : slice.accounting.totals.tokens.total;
                        });
                        console.info(JSON.stringify({ kind: 'usage-accounting-metric-switch', view, period, costBasis, metric, bodyMode,
                            elapsedMs: performance.now() - presentationStarted, accountingRequests, projectedAmounts,
                            observations: observations.slice(before) }));
                        const expectedAmount = metric === 'cost' && inventoryAccounting
                            ? resolveEffectiveUsageCostUsd(inventoryAccounting.totals.cost, costBasis) : expected.tokens;
                        // The Cost sky colours each day by its leading agent; the Tokens sky does not.
                        // The new daily engine timeline is the only acquisition on that switch.
                        const reads = observations.slice(before);
                        const needsSkyTimeline = view === 'how-you-work' && metric === 'cost';
                        const reusesAccounting = needsSkyTimeline
                            ? reads.length === 1 && reads[0]?.demand.queries === 1 && reads[0].demand.detail === 0
                            : reads.length === 0;
                        if (!reusesAccounting || view === 'overview' && !projectedAmounts.length
                            || projectedAmounts.some(amount => expectedAmount == null || expectedAmount <= 0 || amount !== expectedAmount)) {
                            failures.push({ view, error: `${metric} presentation failed exact accounting reuse or amount` });
                        }
                    }
                } catch (error) {
                    const reason = error instanceof Error ? error.message : String(error);
                    const elapsedMs = performance.now() - started;
                    await settleTransport();
                    failures.push({ view, error: reason });
                    if (!observedCold) console.info(JSON.stringify({ kind: 'usage-accounting-phases', view, period, costBasis, compact: observations[0]?.demand.compact, metrics, bodyMode, allocations,
                        elapsedMs, projectMs, projects, observations, slices, error: reason }));
                } finally {
                    if (view === 'sources') sqliteProbe = readBatch();
                    retire();
                }
            }
            if (inspectSqlite && plans.some(plan => plan.id === 'sources')) {
                expect(sqliteProbe).toBeDefined();
                await observeSqliteRead(accountId, sqliteProbe!);
            }
        } finally {
            clock.mockRestore();
        }
        console.info(JSON.stringify({ kind: 'usage-accounting-contract-failures', period, costBasis, failures }));
        expect(failures).toEqual([]);
    }, 600_000);

    it('preserves private Work turn identities and selects a covering provider total only once', async () => {
        const { readUiUsageQueryBatch } = await import('../sync/api/account/usageQueryResource');
        const account = await db.account.create({ data: { encryptionMode: 'plain' }, select: { id: true } });
        const at = USAGE_RIG_NOW - 10_000;
        const session = await db.session.create({ data: { accountId: account.id, tag: 'usage-rig-covered-turns',
            encryptionMode: 'plain', metadata: '{}', createdAt: new Date(at), updatedAt: new Date(at + 5_000) }, select: { id: true } });
        const turns = [{ turnId: 'first', tokens: 20, observedAtMs: at + 1_000 }, { turnId: 'second', tokens: 40, observedAtMs: at + 3_000 }];
        await db.sessionTurn.createMany({ data: turns.map(turn => ({ turnId: turn.turnId, sessionId: session.id,
            status: 'completed', agentId: 'codex', startedAt: BigInt(turn.observedAtMs - 500),
            terminalAt: BigInt(turn.observedAtMs + 500), updatedAt: BigInt(turn.observedAtMs + 500) })) });
        const base = { accountId: account.id, sessionId: session.id, agentId: 'codex', modelId: 'gpt-5-mini',
            projectKey: 'covered-turns-project', source: 'codex_app_server', currency: 'USD',
            outputTokens: 0, reasoningTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0,
            metadata: { usageAccounting: { path: 'runtime', status: 'available', historyComplete: true } } };
        await db.usageEvent.createMany({ data: [...turns.map(turn => ({ ...base, observedAt: new Date(turn.observedAtMs),
            turnId: turn.turnId, scope: 'turn_delta', inputTokens: turn.tokens, totalTokens: turn.tokens,
            estimatedCostUsd: turn.tokens / 100, costSource: 'pricing_estimate' })),
        { ...base, observedAt: new Date(at + 5_000), scope: 'session_final', isCumulative: true,
            inputTokens: 60, totalTokens: 60, reportedCostUsd: 30, costSource: 'provider_reported' }] });

        const clock = vi.spyOn(Date, 'now').mockReturnValue(USAGE_RIG_NOW + 1);
        try {
            const { scope, credentials } = await openAccount(origin, account.id);
            const input = buildUsageRigPresetPlans(scope, '7days').find(candidate => candidate.id === 'work')?.plan.input;
            if (!input) throw new Error('Work preset has no Usage query plan');
            const observations: RequestObservation[] = [];
            const { context, retire } = makeContext(origin, credentials, scope, observations);
            try {
                const result = await readUiUsageQueryBatch(context, input);
                const slice = result.results.find(candidate => candidate.requestedQuery.includeWorkEvidence && candidate.work);
                expect(slice?.pending).toBe(false);
                expect(slice?.accounting?.totals.tokens.total).toBe(60);
                const cost = slice?.accounting?.totals.cost;
                expect(cost && resolveEffectiveUsageCostUsd(cost, 'auto')).toBe(30);
                const work = slice?.work;
                const contributions = slice?.accounting?.contributions ?? [];
                expect(work?.allocations.flatMap((row, index) => {
                    const contribution = contributions[index]!;
                    return contribution.turnId === null ? [] : [{ turn: contribution.turnId, tokens: contribution.tokens.total, reason: row.reason }];
                }))
                    .toEqual(turns.map(turn => ({ turn: turn.turnId, tokens: turn.tokens, reason: 'missing_evidence' })));
                expect(work?.outcomes).toEqual([]);
                expect(observations).toHaveLength(1);
            } finally { retire(); }
        } finally {
            clock.mockRestore();
        }
    }, 60_000);
});
