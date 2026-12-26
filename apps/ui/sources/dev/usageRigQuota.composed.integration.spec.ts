import 'fake-indexeddb/auto';
import { act } from 'react-test-renderer';
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline, Readable, Transform, type Duplex } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';
import type { Fastify } from '../../../server/sources/app/api/types';
import { AccountProfileSchema } from '@happier-dev/protocol/account/profile';
import { CHANGES_AFTER_CURSOR_HTTP_HEADER, ChangesResponseSchema, CurrentCursorResponseSchema } from '@happier-dev/protocol/changes';
import { readProviderAccountUsageChangedRecordIdsV1 } from '@happier-dev/protocol/changes/providerAccountUsage';
import { CONNECTED_ACKNOWLEDGEMENTS_ROWS_ROUTE_V1, CONNECTED_PRESENTATION_ROWS_ROUTE_V1 } from '@happier-dev/protocol/connect/connectedAccountPresentationRowsV1';
import { ConnectedAccountUiProjectionEntryV1Schema } from '@happier-dev/protocol/connect/connectedAccountUiProjectionV1';
import { computeProviderAccountUsageDaySummaryBasisDigest, openProviderAccountUsageDaySummaryV1, PROVIDER_ACCOUNT_USAGE_DAY_MS, PROVIDER_ACCOUNT_USAGE_DAY_SUMMARY_ENCODING, ProviderAccountUsageDaySummaryBatchReadV1Schema, ProviderAccountUsageDaySummaryResponseV1Schema, type ProviderAccountUsageDaySummaryBatchFrameV1 } from '@happier-dev/protocol/connect/providerAccountUsageDaySummary';
import { resolveProviderAccountUsageRecentHistoryRangesV1 } from '@happier-dev/protocol/connect/deriveProviderAccountUsagePace';
import type { QualifiedProviderAccountUsageHistoryResponseV4Schema } from '@happier-dev/protocol/connect/providerAccountUsageHistorySchemasV1';
import { PROVIDER_ACCOUNT_USAGE_DAY_SUMMARY_BATCH_PATH, QualifiedConnectedServiceUsageSourceResolutionV4Schema } from '@happier-dev/protocol/connect/qualifiedConnectedAccountsV4';
import { PENDING_RESET_STARTS_READ_BATCH_PATH } from '@happier-dev/protocol/sessions/pending/pendingRequestedActionV1';
import { getUsageQueryKey, normalizeUsageQuery } from '@happier-dev/protocol/inputs/usageQuery';
import { createActionExecutor } from '@happier-dev/protocol/actions/actionExecutor';
import { UsageQueryBatchResultSchema } from '@happier-dev/protocol/usage/resolveUsagePageAggregation';
import { USAGE_QUERY_ACTION_ID_V1 } from '@happier-dev/protocol/usage/usageActionIdsV1';
import { USAGE_NATIVE_EVENT_INGEST_BATCH_PATH, UsageEventIngestRequestSchema } from '@happier-dev/protocol/usage/usageAnalyticsContracts';
import { MACHINE_PLAIN_DATA_KEY_MARKER, encodePlainMachineStoredContent } from '@happier-dev/protocol';
import { projectNativeJsonValueForTransport } from '@happier-dev/protocol/json/strictJsonValue';
import { SERVER_HTTP_REQUEST_MAX_BODY_UTF8_BYTES_V1 } from '@happier-dev/protocol/server/http/requestBodyBoundsV1';
import { WidgetInstanceV1Schema, type WidgetSurfaceRefV1 } from '@happier-dev/protocol/widgets';
import { registerQualifiedConnectedAccountCredentialRoutesV4 } from '../../../server/sources/app/api/routes/connect/qualifiedConnectedAccounts/registerQualifiedConnectedAccountCredentialRoutesV4';
import { createUsageSnapshot } from '../../../server/sources/app/api/routes/connect/providerAccountUsageTestkit';
import { accountRoutes } from '../../../server/sources/app/api/routes/account/accountRoutes';
import { artifactsRoutes } from '../../../server/sources/app/api/routes/artifacts/artifactsRoutes';
import { registerAuthPingRoute } from '../../../server/sources/app/api/routes/auth/registerAuthPingRoute';
import { changesRoutes } from '../../../server/sources/app/api/routes/changes/changesRoutes';
import { featuresRoutes } from '../../../server/sources/app/api/routes/features/featuresRoutes';
import { sessionPendingRoutes } from '../../../server/sources/app/api/routes/session/pendingRoutes';
import { registerSessionListingRoutes } from '../../../server/sources/app/api/routes/session/registerSessionListingRoutes';
import { registerSessionOrganizationRoutes } from '../../../server/sources/app/api/routes/session/registerSessionOrganizationRoutes';
import { registerSessionReadBatchRoute } from '../../../server/sources/app/api/routes/session/registerSessionReadBatchRoute';
import { kvRoutes } from '../../../server/sources/app/api/routes/kv/kvRoutes';
import { machinesRoutes } from '../../../server/sources/app/api/routes/machines/machinesRoutes';
import { markAccountProjectionChanges, markSessionAccountsChanged } from '../../../server/sources/app/changes/markAccountChanged';
import { createAuthenticatedTestApp } from '../../../server/sources/app/api/testkit/sqliteFastify';
import { enableMonitoring } from '../../../server/sources/app/api/utils/enableMonitoring';
import { db } from '../../../server/sources/storage/db';
import { inTx } from '../../../server/sources/storage/inTx';
import { createAccountTokenForTests, createLightSqliteHarness, type LightSqliteHarness } from '../../../server/sources/testkit/lightSqliteHarness';
import { seedSqliteUsageHistory } from '../../../server/sources/testkit/seedSqliteUsageHistory';
import { installLocalStorageMock, installWebLockManagerMock } from '../auth/storage/tokenStorage.web.testHelpers';
import {
    projectUsagePlans, resolveUsageResetStartBinding, selectUsagePacedWindows, summarizeUsagePlanFit,
} from '../components/settings/usage/widgets/plans/usagePlansModel';
import { projectUsageDailyQuotaHistory } from '../components/settings/usage/widgets/plans/usageDailyQuotaHistoryModel';
import { resolveUsageWidgetQuery } from '../components/settings/usage/widgets/usageWidgetBatch';
import { captureUiUsageQueryAccountContext, decodeUsageQueryResource, getUsageQueryResourceStore } from '../sync/api/account/usageQueryResource';
import { getServerFeaturesSnapshot } from '../sync/api/capabilities/serverFeaturesClient';
import { installConnectedAccountDescriptorProjection, retireConnectedAccountDescriptorProjection } from '../sync/domains/connectedServices/connectedServiceRegistry';
import { readRegisteredStorageState } from '../sync/domains/state/storageStateReaderBridge';
import { publishHomeAccountChange, subscribeHomeAccountChange, type HomeAccountChangeEvent } from '../sync/runtime/orchestration/homeAccountChange';
import { loadSyncTuning } from '../sync/runtime/syncTuning';
import { restoreServerAccountForTest } from './testkit/harness/serverAccountConnectionHarness';
import { createDeferred } from './testkit/hooks/createDeferred';

vi.mock('react-native', async () => (await import('./testkit/mocks/reactNative')).createReactNativeWebMock());

const DAY = PROVIDER_ACCOUNT_USAGE_DAY_MS;
const WEEK = DAY * 7;
const HOUR = 3_600_000;
const RIG_TIMEOUT_MS = 300_000;
const WAKE_COUNT = 3;

// Retained QA shape. Claude's 25,611 accepted samples cover 8,537 distinct
// reset seconds, with three provider timestamp variants within each second.
const PROVIDERS = [
    { id: 'claude', accountId: 'claude-pro', days: 13, count: 25_611 },
    { id: 'codex', accountId: 'codex-pro', days: 22, count: 9_500, splitRecentRange: true },
    { id: 'codex', accountId: 'codex-work', days: 19, count: 3_088, splitRecentRange: true },
    { id: 'gemini', accountId: 'gemini-work', days: 20, count: 2_000 },
    { id: 'copilot', accountId: 'copilot-work', days: 17, count: 2_000, splitRecentRange: true },
    { id: 'cursor', accountId: 'cursor-work', days: 16, count: 1_500 },
    { id: 'codex', accountId: 'codex-reauth', days: 15, count: 1_001, needsReauth: true },
    { id: 'muse', accountId: 'muse-no-summary', days: 14, count: 300, missingSummary: true },
] as const;

type Provider = typeof PROVIDERS[number];
type ProviderIdentity = { id: Provider['id']; accountId: string };
type SummaryResponse = ReturnType<typeof ProviderAccountUsageDaySummaryResponseV1Schema.parse>;
type HistoryResponse = ReturnType<typeof QualifiedProviderAccountUsageHistoryResponseV4Schema.parse>;
type HistoryTransmission = { observations: number; outsideRange: number; terminalFrames: number };
const RESET_START_READ_PATH = '/v2/pending/reset-starts/read';
const isResetStartRead = (path: string) => path === RESET_START_READ_PATH || path === PENDING_RESET_STARTS_READ_BATCH_PATH;
type SummaryTransmission = Readonly<{
    recordId?: string;
    bytes: number;
    frameOverhead?: number;
    days?: readonly { dayStartAtMs: number; packed: boolean; windows: number }[];
    missingDays?: SummaryResponse['missingDays'];
}>;
type Traffic = Readonly<{
    method: string; path: string; recordId?: string; range?: { startAtMs: number; endAtMs: number };
    afterAtMs?: number; purpose?: string;
    status: number; bytes: number; elapsedMs: number; kind: 'summary' | 'projection' | 'exact' | 'other';
    error?: string;
    days?: readonly { dayStartAtMs: number; packed: boolean; windows: number }[];
    missingDays?: SummaryResponse['missingDays'];
    history?: HistoryTransmission;
    coverageBatch?: { resolutions: string[]; records: string[]; summaries: SummaryTransmission[] };
}>;

function makeSource(provider: ProviderIdentity) {
    return { ref: { service: { pluginId: `happier.agent.${provider.id}`, localId: provider.id }, accountId: provider.accountId },
        bindingKind: 'account' as const };
}

function quotaSnapshot(provider: ProviderIdentity, observedAtMs: number, resetAt: number, used: number) {
    const base = createUsageSnapshot({ fetchedAt: observedAtMs, recordKey: {
        providerId: provider.id, accountSubjectId: provider.accountId, subjectKind: 'account', quotaScope: 'account',
    }, accountLabel: provider.accountId, planLabel: 'Pro', diagnostics: [{ kind: 'provider_http', observedAtMs,
        status: 200, headers: { 'x-request-id': `fixture-${observedAtMs}` } }] });
    return { ...base, state: 'loaded_data' as const, meters: base.meters.map(meter => ({ ...meter, used,
        remaining: 100 - used, utilizationPct: used, usedPct: used, remainingPct: 100 - used, resetsAt: resetAt, windowDurationMs: WEEK })),
    };
}

function retainedHistory(provider: Provider, accountId: string, today: number) {
    return Array.from({ length: provider.count }, (_, index) => {
        const groupSize = provider.id === 'claude' ? 3 : 'missingSummary' in provider ? 15 : 30;
        const ordinal = Math.floor(index / groupSize);
        const groupCount = Math.ceil(provider.count / groupSize);
        const day = today - (provider.days - Math.floor(ordinal * provider.days / groupCount)) * DAY;
        const observedAtMs = day + 12 * HOUR + (index % 2_400) * 15_000;
        const resetAt = provider.id === 'claude' ? day + DAY + ordinal * 1_000 + index % 3 : day + DAY + ordinal * 1_000;
        const accepted = quotaSnapshot(provider, observedAtMs, resetAt, 10 + index % 79);
        // A skewed provider clock can make an older accepted day part of the
        // recent demand, giving this record two disjoint history requests.
        const snapshot = index === 0 && 'splitRecentRange' in provider ? { ...accepted, observedAtMs: today - DAY } : accepted;
        return { accountId, recordId: snapshot.recordId, observedAt: new Date(observedAtMs),
            payload: { accountId, recordId: snapshot.recordId, recordKey: snapshot.recordKey, payloadMode: 'plain_json_v1',
                status: 'ok', fetchedAt: observedAtMs, staleAfterMs: snapshot.staleAfterMs, snapshot } };
    });
}

function summarizeTraffic(traffic: readonly Traffic[]) {
    const reads = traffic.filter(row => row.method === 'GET');
    const summarize = (matching: readonly Traffic[]) => {
        return { requests: matching.length, bodies: matching.filter(row => row.bytes > 0).length,
            bytes: matching.reduce((total, row) => total + row.bytes, 0) };
    };
    const byKind = (kind: Traffic['kind']) => summarize(reads.filter(row => row.kind === kind));
    return { httpReads: reads.length + traffic.filter(row => row.coverageBatch || isResetStartRead(row.path)).length,
        summary: byKind('summary'), coverageBatch: summarize(traffic.filter(row => row.coverageBatch)), projection: byKind('projection'),
        exact: { ...byKind('exact'), observations: reads.reduce((total, row) => total + (row.history?.observations ?? 0), 0) },
        resetStarts: traffic.filter(row => row.method === 'POST' && isResetStartRead(row.path)).length,
        sourceResolution: summarize(reads.filter(row => row.path.endsWith('/sources/resolve'))),
        currentRecords: summarize(reads.filter(row => row.path.endsWith('/record'))),
        other: byKind('other') };
}

function countSettledQuotaReads(traffic: readonly Traffic[]) {
    return {
        history: traffic.filter(row => row.method === 'GET' && row.path.endsWith('/provider-account-usage/history')).length,
        resetStarts: traffic.filter(row => row.method === 'POST' && isResetStartRead(row.path)).length,
    };
}

function assertQuotaViewAcquisition(plans: ReturnType<typeof projectUsagePlans>, traffic: readonly Traffic[], nowMs: number, history: boolean) {
    const reads = traffic.filter(row => row.method === 'GET');
    const current = plans.accounts.flatMap(account => account.read?.current ? [account.read] : []);
    const expectedRecordIds = current.map(read => read.current!.recordId).sort();
    const acquired = (rows: readonly Pick<Traffic, 'recordId'>[]) => rows.map(row => row.recordId).sort();
    const batches = traffic.flatMap(row => row.coverageBatch ? [row.coverageBatch] : []);
    const resolved = [...acquired(reads.filter(row => row.path.endsWith('/sources/resolve'))), ...batches.flatMap(batch => batch.resolutions)].sort();
    expect(resolved).toEqual(expectedRecordIds);
    expect([...acquired(reads.filter(row => row.path.endsWith('/record'))), ...batches.flatMap(batch => batch.records)].sort())
        .toEqual(expectedRecordIds);
    expect(reads.filter(row => row.kind === 'projection')).toEqual([]);
    expect(batches).toHaveLength(1);
    const summaries: readonly SummaryTransmission[] = [...reads.filter(row => row.kind === 'summary'), ...batches.flatMap(batch => batch.summaries)];
    const recent = reads.filter(row => row.kind === 'exact');
    expect(acquired(summaries)).toEqual(history ? expectedRecordIds : []);
    const series = history ? projectUsageDailyQuotaHistory(plans.accounts) : [];
    const expectedRecent: { recordId: string; range: NonNullable<Traffic['range']> }[] = [];
    for (const summary of summaries) {
        const read = current.find(candidate => candidate.current?.recordId === summary.recordId)!;
        const facts = read.pageFacts?.dayQuotaHistory ?? [];
        const windows = new Map<number, number>();
        for (const row of series) if (row.account.read?.current?.recordId === summary.recordId) {
            for (const day of row.days) windows.set(day.dayStartAtMs, (windows.get(day.dayStartAtMs) ?? 0) + day.windows.length);
        }
        expect(summary.days?.toSorted((left, right) => left.dayStartAtMs - right.dayStartAtMs), `${summary.recordId} transferred days and windows`).toEqual([...windows].sort(([left], [right]) => left - right)
            .map(([dayStartAtMs, windows]) => ({ dayStartAtMs, packed: true, windows })));
        const expandedBytes = Buffer.byteLength(JSON.stringify({ summaries: facts, missingDays: summary.missingDays ?? [] }));
        expect(summary.bytes - (summary.frameOverhead ?? 0),
            `${summary.recordId} projected bytes versus rendered day facts`).toBeLessThanOrEqual(expandedBytes);
        const selection = resolveProviderAccountUsageRecentHistoryRangesV1({ current: read.current, daySummaries: facts,
            missingDays: summary.missingDays, nowMs });
        if (selection.status === 'available') for (const range of selection.ranges) expectedRecent.push({ recordId: summary.recordId!, range });
    }
    const rangeKey = (row: Pick<Traffic, 'recordId' | 'range'>) => JSON.stringify([row.recordId, row.range?.startAtMs, row.range?.endAtMs]);
    expect(recent.map(rangeKey).sort()).toEqual(expectedRecent.map(rangeKey).sort());
    for (const row of recent) expect(row.history).toMatchObject({ outsideRange: 0, terminalFrames: 1 });
    return series;
}

function measureHistoryFrame(payload: string, range: NonNullable<Traffic['range']>, transmission: HistoryTransmission) {
    const { entries, nextCursor }: HistoryResponse = JSON.parse(payload);
    transmission.observations += entries.length;
    transmission.outsideRange += entries.filter(({ observedAtMs }) => observedAtMs < range.startAtMs || observedAtMs >= range.endAtMs).length;
    if (nextCursor === null) transmission.terminalFrames++;
}

function makeRigHttp(origin: string, token: string) {
    const request = (path: string, { method = 'GET', body }: { method?: string; body?: unknown } = {}) =>
        fetch(origin + path, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
            ...(body ? { body: JSON.stringify(body) } : {}) });
    return { request, async send<T>(path: string, method: string, body: unknown): Promise<T> {
        const response = await request(path, { method, body });
        const text = await response.text();
        expect(response.ok, `${method} ${path} returned ${response.status}: ${text.slice(0, 400)}`).toBe(true);
        return JSON.parse(text);
    } };
}

function installUsageDescriptors(lifetime: Parameters<typeof installConnectedAccountDescriptorProjection>[1], providers: readonly ProviderIdentity[]) {
    const descriptors = [...new Map(providers.map(provider => [provider.id, makeSource(provider).ref.service])).values()]
        .map(service => ConnectedAccountUiProjectionEntryV1Schema.parse({ id: service.localId, serviceId: service.localId,
            pluginId: service.pluginId, title: service.localId, provenance: 'external', sourceKind: 'installed', diagnostics: [],
            authentication: { defaultModeId: 'api-key', modes: [{ id: 'api-key', kind: 'manual', outcomeReconciliation: 'none', fields: [] }] },
            capabilities: ['usage'], availability: { state: 'available', reason: 'resolved' } }));
    installConnectedAccountDescriptorProjection({ scopeKey: 'usage-rig-quota', status: 'ready', conflicts: [], errorReason: null, descriptors }, lifetime);
}

async function restoreRigAccount(origin: string, accountId: string, credentials: { token: string },
    request: NonNullable<Parameters<typeof restoreServerAccountForTest>[0]['request']> = (input, init) => fetch(input, init)) {
    const home = await restoreServerAccountForTest({ serverUrl: origin, credentials, requestOwnsReachabilityProbes: true,
        request });
    onTestFinished(home.dispose);
    await expect.poll(() => captureUiUsageQueryAccountContext(credentials)?.accountLifetime.scope.accountId,
        { timeout: 20_000 }).toBe(accountId);
    // Scope is admitted before Sync applies the real Home Profile.
    if (readRegisteredStorageState()?.profile.id !== accountId) {
        const { sync } = await import('../sync/sync');
        await sync.refreshProfile();
    }
    expect(readRegisteredStorageState()?.profile.id).toBe(accountId);
    return captureUiUsageQueryAccountContext(credentials)!;
}

describe('Usage RIG: mixed Provider quota at retained-history scale', () => {
    let harness: LightSqliteHarness;
    let app: Fastify;
    let origin: string;
    let closeSocket: (() => Promise<void>) | undefined;
    const socketTransports = new Set<Duplex>();
    const traffic: Traffic[] = [];
    const metadataTraffic: { path: string; bytes: number }[] = [];
    const changesPages: Array<{ after: number; count: number; full: boolean | undefined; recordIds?: readonly string[] }> = [];
    let heldChangesRead: Promise<void> | undefined;
    let onChangesRequest: (() => void) | undefined;
    let beforeSummaryWrite: (() => Promise<void>) | undefined;
    let nativeIngressOffline = false;

    beforeAll(async () => {
        harness = await createLightSqliteHarness({ tempDirPrefix: 'happier-usage-rig-quota-', initAuth: true, initEncrypt: true,
            env: { AUTH_REQUIRED_LOGIN_PROVIDERS: '', HAPPIER_FEATURE_CONNECTED_SERVICES__ENABLED: '1',
                HAPPIER_FEATURE_CONNECTED_SERVICES_QUOTAS__ENABLED: '1', HAPPIER_USAGE_MODEL_PRICE_FETCH_ENABLED: 'false' } });
        app = createAuthenticatedTestApp({ authentication: 'real', bodyLimit: SERVER_HTTP_REQUEST_MAX_BODY_UTF8_BYTES_V1 });
        const began = new WeakMap<object, number>();
        app.addHook('onRequest', async request => {
            began.set(request, performance.now());
            if (request.url === '/v2/changes' || request.url.startsWith('/v2/changes?')) {
                onChangesRequest?.();
                await heldChangesRead;
            }
            if (request.method === 'PUT' && request.url === '/v4/connect/qualified/provider-account-usage/day-summaries') {
                await beforeSummaryWrite?.();
            }
        });
        app.addHook('preHandler', async (request, reply) => {
            if (nativeIngressOffline && request.method === 'POST'
                && (request.url === USAGE_NATIVE_EVENT_INGEST_BATCH_PATH || request.url === '/v2/usage-events')) {
                return reply.code(503).send({ error: 'unavailable' });
            }
        });
        app.addHook('onSend', (request, reply, payload, done) => {
            const url = new URL(request.url, 'http://usage-rig.test');
            if (request.method === 'GET' && typeof payload === 'string' && (url.pathname === '/v1/features'
                || url.pathname === '/v1/account/profile' || url.pathname === '/v1/account/encryption'
                || url.pathname === CONNECTED_PRESENTATION_ROWS_ROUTE_V1
                || url.pathname === CONNECTED_ACKNOWLEDGEMENTS_ROWS_ROUTE_V1)) {
                metadataTraffic.push({ path: url.pathname, bytes: Buffer.byteLength(payload) });
            }
            if (url.pathname === '/v2/changes' && reply.statusCode === 200 && typeof payload === 'string') {
                const page = ChangesResponseSchema.parse(JSON.parse(payload));
                changesPages.push({ after: Number(url.searchParams.get('after') ?? request.headers[CHANGES_AFTER_CURSOR_HTTP_HEADER] ?? 0),
                    count: page.changes.length, full: page.full, recordIds: readProviderAccountUsageChangedRecordIdsV1(page.changes) });
            }
            if (url.pathname.startsWith('/v4/connect/qualified/provider-account-usage') || url.pathname.startsWith('/v2/usage/')
                || isResetStartRead(url.pathname)) {
                const raw = url.searchParams.get('query');
                const query = raw ? JSON.parse(raw) : null;
                const kind = url.pathname.endsWith('/day-summaries') ? 'summary'
                    : query?.projection ? 'projection' : query?.history ? 'exact' : 'other';
                const successfulBody = request.method === 'GET' && reply.statusCode === 200 && typeof payload === 'string' ? payload : undefined;
                const body: SummaryResponse | null = kind === 'summary' && successfulBody ? JSON.parse(successfulBody) : null;
                const sourceRecordId = url.pathname.endsWith('/sources/resolve') && successfulBody
                    ? QualifiedConnectedServiceUsageSourceResolutionV4Schema.parse(JSON.parse(successfulBody)).recordId : undefined;
                const history: HistoryTransmission | undefined = kind === 'exact' && reply.statusCode === 200
                    && request.headers['x-happier-request-purpose'] !== 'connected-accounts:usage-persistence'
                    ? { observations: 0, outsideRange: 0, terminalFrames: 0 } : undefined;
                const batchQueries = url.pathname === PROVIDER_ACCOUNT_USAGE_DAY_SUMMARY_BATCH_PATH && reply.statusCode === 200
                    ? ProviderAccountUsageDaySummaryBatchReadV1Schema.parse(request.body).queries : undefined;
                const coverageBatch = batchQueries ? { resolutions: [] as string[], records: [] as string[], summaries: [] as SummaryTransmission[] } : undefined;
                const row = { method: request.method, path: url.pathname, recordId: sourceRecordId ?? query?.recordId ?? url.searchParams.get('recordId') ?? undefined,
                    range: query?.history?.range ?? query?.projection?.range ?? query?.range, status: reply.statusCode,
                    afterAtMs: query?.history?.cursor?.observedAtMs, purpose: request.headers['x-happier-request-purpose']?.toString(),
                    bytes: typeof payload === 'string' ? Buffer.byteLength(payload) : Buffer.isBuffer(payload) ? payload.length : 0,
                    elapsedMs: performance.now() - (began.get(request) ?? performance.now()), kind, history, coverageBatch,
                    ...(body ? { days: body.summaries.map(({ dayStartAtMs, payload }) => ({ dayStartAtMs,
                        packed: payload.encoding === PROVIDER_ACCOUNT_USAGE_DAY_SUMMARY_ENCODING,
                        windows: payload.content.t === 'plain' ? payload.content.v.windows.length : 0 })),
                        ...(request.headers['x-happier-request-purpose'] !== 'connected-accounts:usage-persistence'
                            ? { missingDays: body.missingDays } : {}) } : {}),
                    ...(reply.statusCode >= 400 && typeof payload === 'string' ? { error: payload.slice(0, 160) } : {}) } satisfies Traffic;
                traffic.push(row);
                if (payload instanceof Readable) {
                    const decoder = (history || coverageBatch) && new StringDecoder('utf8');
                    const batchRecordIds = batchQueries?.map(query => 'recordId' in query ? query.recordId : undefined);
                    const measure = (line: string) => {
                        if (history) measureHistoryFrame(line, row.range, history);
                        if (!coverageBatch || !batchRecordIds) return;
                        const frame: ProviderAccountUsageDaySummaryBatchFrameV1 = JSON.parse(line);
                        if (frame.kind === 'source' && frame.value && 'recordId' in frame.value) {
                            coverageBatch.resolutions.push(frame.value.recordId);
                            batchRecordIds[frame.index] = frame.value.recordId;
                        }
                        if (frame.kind === 'record' && frame.value.status === 'resolved' && batchRecordIds[frame.index]) {
                            coverageBatch.records.push(batchRecordIds[frame.index]!);
                        }
                        if (frame.kind === 'summary' && frame.value.status === 'resolved') {
                            const emptyProjection = { summaries: [], missingDays: [] };
                            const emptyFrame = { index: frame.index, kind: frame.kind, value: { status: frame.value.status, ...emptyProjection } };
                            const frameOverhead = Buffer.byteLength(JSON.stringify(emptyFrame)) + 1 - Buffer.byteLength(JSON.stringify(emptyProjection));
                            coverageBatch.summaries.push({ recordId: batchRecordIds[frame.index], bytes: Buffer.byteLength(line) + 1,
                                frameOverhead,
                                days: frame.value.summaries.map(({ dayStartAtMs, content }) => ({ dayStartAtMs,
                                    packed: content.t === 'plain' && 'encoding' in content.v,
                                    windows: content.t === 'plain' ? content.v.windows.length : 0 })),
                                missingDays: frame.value.missingDays });
                        }
                    };
                    let partial = '';
                    const measured = new Transform({
                        transform(chunk, _encoding, callback) {
                            row.bytes += Buffer.byteLength(chunk);
                            if (decoder) {
                                const lines = (partial + decoder.write(chunk)).split('\n');
                                partial = lines.pop()!;
                                for (const line of lines) if (line) measure(line);
                            }
                            callback(null, chunk);
                        },
                        flush(callback) {
                            if (decoder) {
                                const tail = partial + decoder.end();
                                if (tail) measure(tail);
                            }
                            callback();
                        },
                    });
                    pipeline(payload, measured, () => {});
                    done(null, measured);
                    return;
                }
                if (history && successfulBody) measureHistoryFrame(successfulBody, row.range, history);
            }
            done(null, payload);
        });
        enableMonitoring(app);
        registerAuthPingRoute(app);
        registerQualifiedConnectedAccountCredentialRoutesV4(app);
        accountRoutes(app);
        artifactsRoutes(app);
        sessionPendingRoutes(app);
        registerSessionListingRoutes(app);
        registerSessionOrganizationRoutes(app);
        registerSessionReadBatchRoute(app);
        changesRoutes(app);
        featuresRoutes(app);
        kvRoutes(app);
        machinesRoutes(app);
        const { startSocket } = await import('../../../server/sources/app/api/socket');
        // Only disconnect realtime transports owned by this local Fastify app.
        app.server.on('upgrade', (request, socket) => {
            if (!request.url?.startsWith('/v1/updates/')) return;
            socketTransports.add(socket);
            socket.once('close', () => socketTransports.delete(socket));
        });
        closeSocket = startSocket(app);
        origin = await app.listen({ host: '127.0.0.1', port: 0 });
    }, 120_000);
    afterAll(async () => {
        try { await closeSocket?.(); }
        finally { try { await app?.close(); } finally { await harness?.close(); } }
    });

    it('settles Plans, Capacity, Projections, Resets and Plan Fit and reuses settled quota on provider wakes and reconnect', async () => {
        const { runWithServerHttpBaseUrl } = await import('../../../cli/src/api/client/serverHttpBaseUrl');
        const { createProviderAccountUsageDaySummaryAdmission, persistProviderAccountUsageWithDaySummaries } =
            await import('../../../cli/src/daemon/connectedServices/accountUsage/persistence');
        const { maintain: daySummaryMaintenance } = createProviderAccountUsageDaySummaryAdmission();
        const { writeQualifiedProviderAccountUsageV4 } = await import('../../../cli/src/api/client/qualifiedConnectedAccountApi');
        const locks = installWebLockManagerMock();
        const webStorage = installLocalStorageMock();
        const clockAtStart = Date.now();
        const today = Math.floor(clockAtStart / DAY) * DAY;
        let now = today + 13 * HOUR;
        const lastReset = today + 3 * DAY;
        const clock = vi.spyOn(Date, 'now').mockImplementation(() => now);
        onTestFinished(() => { clock.mockRestore(); webStorage.restore(); locks.restore(); });
        const account = await db.account.create({ data: { publicKey: null, encryptionMode: 'plain' }, select: { id: true } });
        const accountingSession = await db.session.create({ data: { accountId: account.id, tag: 'quota-rig-accounting',
            encryptionMode: 'plain', metadata: '{}' }, select: { id: true } });
        const token = await createAccountTokenForTests(account.id, { kind: 'account', authority: 'present_user' });
        const credentials = { token };
        const { request, send } = makeRigHttp(origin, token);
        const ingestAccounting = async (externalKey: string) => {
            const response = await request('/v2/usage-events', {
                method: 'POST',
                body: UsageEventIngestRequestSchema.parse({ sessionId: accountingSession.id,
                    observedAt: now, agentId: 'codex', modelId: 'rig-model-0', source: 'codex_app_server',
                    scope: 'turn_delta', isCumulative: false, externalKey,
                    tokens: { input: 5, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0, total: 5 },
                    cost: { reportedUsd: null, estimatedUsd: 0.05, currency: 'USD', costSource: 'pricing_estimate' },
                }),
            });
            expect(response.status).toBe(200);
            await response.json();
            // The HTTP ingest owns ledger rows. The Session publisher supplies
            // their durable accounting wake, just as it does on a real turn.
            await inTx(tx => markSessionAccountsChanged(tx, new Map([[accountingSession.id, [account.id]]])));
        };
        const initial = performance.now();
        const records = [];
        for (const provider of PROVIDERS) {
            const source = makeSource(provider);
            // Include both a proven live pace and providers with incompatible
            // earlier window clocks inside their current window's read range.
            const resetAt = provider.accountId === 'gemini-work' ? today + WEEK : lastReset;
            const current = quotaSnapshot(provider, now, resetAt, 30);
            const { credentialRevision } = await send<{ credentialRevision: string }>('/v4/connect/qualified/credential', 'POST', {
                ref: source.ref, authenticationModeId: 'api-key', expectedCredentialRevision: null, content: { t: 'plain', v: { token: 'test' } },
                metadata: { scopes: [], providerIdentity: { accountId: current.recordKey.accountSubjectId } },
            });
            const write = { source, expectedCredentialRevision: credentialRevision, expectedConfigurationRevision: null, recordId: current.recordId,
                recordKey: current.recordKey, payloadMode: 'plain_json_v1' as const, status: 'ok' as const, snapshot: current,
                fetchedAt: now, staleAfterMs: current.staleAfterMs };
            await runWithServerHttpBaseUrl(origin, async () => {
                const earlier = quotaSnapshot(provider, now - HOUR, resetAt, 20);
                await writeQualifiedProviderAccountUsageV4({ token, write: { ...write, snapshot: earlier, fetchedAt: earlier.fetchedAtMs } });
                await writeQualifiedProviderAccountUsageV4({ token, write });
            });
            // History belongs to the real current record. Seed only its settled
            // predecessor observations without the newer pending-day metadata.
            expect(await seedSqliteUsageHistory(db, retainedHistory(provider, account.id, today))).toBe(provider.count);
            await db.$executeRaw`UPDATE "ProviderAccountUsageRecord" SET "metadata" = json_remove("metadata", '$.daySummaryPendingDays')
                WHERE "accountId" = ${account.id} AND "recordId" = ${current.recordId}`;
            if (!('missingSummary' in provider)) {
                const result = await runWithServerHttpBaseUrl(origin, () => daySummaryMaintenance({
                    token, recordId: current.recordId, target: write, accountMode: 'plain', nowMs: now,
                }));
                expect(result, `${provider.accountId}: ${JSON.stringify(traffic.slice(-4))}`).toEqual({ status: 'written', days: provider.days + 1 });
            }
            if ('needsReauth' in provider) await send('/v4/connect/qualified/credential/health', 'PATCH', {
                ref: source.ref, expectedCredentialRevision: credentialRevision, expectedConfigurationRevision: null,
                health: { v: 1, status: 'needs_reauth', reconnectRequired: true, providerErrorCode: 'invalid_grant' },
            });
            records.push({ provider, write });
        }
        console.info('quota-rig producer', JSON.stringify({ records: records.length, seeded: 45_000, elapsedMs: performance.now() - initial,
            traffic: summarizeTraffic(traffic) }));
        const profileResponse = await request('/v1/account/profile');
        expect(profileResponse.status).toBe(200);
        const userProfile = AccountProfileSchema.parse(await profileResponse.json());
        expect(userProfile.connectedAccountsV4).toHaveLength(PROVIDERS.length);
        expect(userProfile.connectedAccountsV4.filter(account => account.status === 'needs_reauth')).toHaveLength(1);
        const context = await restoreRigAccount(origin, account.id, credentials);
        const { accountLifetime } = context;
        const serverId = accountLifetime.scope.serverId;
        installUsageDescriptors(accountLifetime, PROVIDERS);
        await getServerFeaturesSnapshot({ serverId, force: true });
        const store = getUsageQueryResourceStore(context);
        const year = { period: { relative: 'year' as const } };
        const capacity = resolveUsageWidgetQuery(year, {}, 'usage_capacity', false)!.query;
        const projections = resolveUsageWidgetQuery(year, {}, 'usage_projections', false)!.query;
        const resets = resolveUsageWidgetQuery(year, {}, 'usage_resets', false)!.query;
        const planFit = resolveUsageWidgetQuery(year, {}, 'usage_plan_fit', false)!.query;
        const subscriptions: Array<() => void> = [];
        const quotaChanges: Array<{ source: HomeAccountChangeEvent['source']; recordIds?: readonly string[]; day?: number;
            through?: number; historyAfter?: number; accounting?: boolean }> = [];
        const observeChanges = subscribeHomeAccountChange(event => {
            if (event.usageQueryAffects !== false) quotaChanges.push({ source: event.source,
                recordIds: event.providerAccountUsageRecordIds, day: event.providerAccountUsageDayChange?.dayStartAtMs,
                through: event.providerAccountUsageDayChange?.throughCursor,
                historyAfter: event.providerAccountUsageDayChange?.history?.afterCursor, accounting: event.usageAccountingAffects });
        }, { serverIds: [serverId], reconnect: 'refresh' });
        const mount = (queries: readonly typeof capacity[]) => {
            const entry = store.getEntry({ hostRead: 'usage.query', input: projectNativeJsonValueForTransport({ queries }) });
            subscriptions.push(entry.subscribe(() => {}, true));
            return entry;
        };
        const failures: string[] = [];
        const cell = async (name: string, run: () => void | Promise<void>) => {
            const begin = performance.now();
            const mark = traffic.length;
            const metadataMark = metadataTraffic.length;
            const initialChange = quotaChanges.length;
            try { await run(); }
            catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
            finally {
                const rows = traffic.slice(mark);
                const isDaemon = (row: Traffic) => row.purpose === 'connected-accounts:usage-persistence';
                console.info('quota-rig cell', JSON.stringify({ name, elapsedMs: performance.now() - begin,
                    client: summarizeTraffic(rows.filter(row => !isDaemon(row))), daemon: summarizeTraffic(rows.filter(isDaemon)),
                    metadata: metadataTraffic.slice(metadataMark),
                    changes: quotaChanges.slice(initialChange),
                    failure: failures.find(failure => failure.startsWith(`${name}:`)) }));
            }
        };
        const read = async (entry: ReturnType<typeof mount>, query: typeof capacity) => {
            await expect.poll(() => entry.getSnapshot().pending, { timeout: 120_000 }).toBe('idle');
            const snapshot = entry.getSnapshot();
            expect(snapshot.pending).toBe('idle');
            expect(snapshot.error, snapshot.error && JSON.stringify({ code: snapshot.error.code, message: snapshot.error.message })).toBeUndefined();
            if (!snapshot.value) throw new Error('Usage Resource emitted no payload');
            const slice = decodeUsageQueryResource(snapshot.value).results.find(row => row.key === getUsageQueryKey(query));
            if (!slice) throw new Error('Usage Resource emitted no matching query slice');
            expect(slice.pending).toBe(false);
            expect(slice.sources.filter(state => state.source.startsWith('quota:')).some(state => state.status === 'pending')).toBe(false);
            return slice;
        };
        try {
            const check = async (name: string, query: typeof capacity, verify: (slice: Awaited<ReturnType<typeof read>>, reads: readonly Traffic[]) => void) =>
                cell(name, async () => {
                    const begin = traffic.length;
                    try {
                        const slice = await read(mount([query]), query);
                        verify(slice, traffic.slice(begin));
                    } finally { subscriptions.pop()?.(); }
                });
            await check('Capacity', capacity, (slice, reads) => {
                const plans = projectUsagePlans(slice.quota, now, slice.pools, slice.sources);
                expect(plans.accounts.filter(row => row.windows.length > 0)).toHaveLength(7);
                assertQuotaViewAcquisition(plans, reads, now, false);
            });
            await check('Projections', projections, (slice, reads) => {
                const plans = projectUsagePlans(slice.quota, now, slice.pools, slice.sources);
                const series = assertQuotaViewAcquisition(plans, reads, now, true);
                expect(series).toHaveLength(6);
                const historyUrls = reads.filter(row => row.kind === 'exact' && row.method === 'GET')
                    .map(({ path, recordId, range }) => JSON.stringify([path, recordId, range]));
                expect(historyUrls).toHaveLength(9);
                expect(new Set(historyUrls).size).toBe(9);
                const missing = plans.accounts.find(row => row.accountId === 'muse-no-summary');
                expect(missing?.read?.pageFacts?.historyStatus).not.toBe('complete');
                const claude = plans.accounts.find(row => row.accountId === 'claude-pro')!;
                expect(claude.read?.history).toBeUndefined();
                expect(claude.read?.pageFacts?.historyStatus).toBe('complete');
                expect(selectUsagePacedWindows(plans.accounts).map(row => row.account.accountId)).toContain('gemini-work');
                const claudeSeries = series.find(row => row.account === claude)!;
                const renderedWindows = claudeSeries.days.reduce((count, day) => count + day.windows.length, 0);
                // The retained reset seconds cluster into 141 windows under the 60-second
                // clock tolerance. Today adds one window, and the packed days must match.
                expect(renderedWindows).toBe(142);
                const claudeBodies = reads.flatMap(row => row.coverageBatch?.summaries ?? [])
                    .filter(row => row.recordId === claude.read?.current?.recordId);
                const transferredDays = claudeBodies.flatMap(row => row.days ?? []);
                expect(transferredDays.every(day => day.packed), 'Claude retained days use the compact transport').toBe(true);
                expect(transferredDays.reduce((count, day) => count + day.windows, 0)).toBe(renderedWindows);
                const expandedBytes = Buffer.byteLength(JSON.stringify(claude.read?.pageFacts?.dayQuotaHistory));
                const packedBytes = claudeBodies.reduce((bytes, row) => bytes + row.bytes, 0);
                expect(packedBytes).toBeLessThan(expandedBytes);
                console.info('quota-rig rendered', JSON.stringify({ renderedWindows, packedBytes, expandedBytes }));
            });
            const assertSettledRecentHistory = (slice: Awaited<ReturnType<typeof read>>, reads: readonly Traffic[]) => {
                expect(slice.quota?.filter(row => row.pageFacts?.historyStatus === 'complete')).toHaveLength(6);
                expect(summarizeTraffic(reads).exact).toEqual({ requests: 0, bodies: 0, bytes: 0, observations: 0 });
            };
            await check('Source switch', { ...projections, sources: ['codex'] }, assertSettledRecentHistory);
            await check('Period switch', { ...projections, period: { relative: 'all' } }, assertSettledRecentHistory);
            await check('Resets', resets, (slice, reads) => {
                const plan = projectUsagePlans(slice.quota, now, slice.pools, slice.sources).accounts.find(row => row.accountId === 'claude-pro')!;
                expect(plan.windows[0]?.resetAtMs).toBe(lastReset);
                expect(resolveUsageResetStartBinding(plan, 'weekly', now).status).toBe('available');
                expect(plan.read?.waitingWork.status).toBe('available');
                expect(summarizeTraffic(reads).resetStarts).toBe(1);
            });
            await check('Plan Fit', planFit, (slice, reads) => {
                const plans = projectUsagePlans(slice.quota, now, slice.pools, slice.sources);
                expect(plans.accounts).not.toHaveLength(0);
                expect(summarizeUsagePlanFit(plans.accounts[0]!, null)).toBeDefined();
                expect(slice.planInsights?.accounts).toHaveLength(7);
                assertSettledRecentHistory(slice, reads);
            });
            let plansEntry: ReturnType<typeof mount> | undefined;
            await cell('Plans', async () => {
                const begin = traffic.length;
                const entry = mount([capacity, projections, resets, planFit]);
                const slice = await read(entry, projections);
                plansEntry = entry;
                expect(slice.quota).toHaveLength(7);
                assertSettledRecentHistory(slice, traffic.slice(begin));
                console.info('quota-rig payload', JSON.stringify({ bytes: plansEntry.getSnapshot().value?.bytes.length,
                    accounts: slice.quota?.map(row => ({ id: row.source.ref.accountId,
                        days: row.pageFacts?.dayQuotaHistory?.length,
                        windows: row.pageFacts?.dayQuotaHistory?.reduce((total, day) => total + day.windows.length, 0) })) }));
            });
            for (let tick = 1; tick <= WAKE_COUNT; tick++) {
                await cell(`Provider wake ${tick}`, async () => {
                    if (!plansEntry) throw new Error('Plans entry is missing');
                    const begin = traffic.length;
                    const metadataBegin = metadataTraffic.length;
                    const changed = records[0]!;
                    const changesBeforeWake = quotaChanges.length;
                    const { sync } = await import('../sync/sync');
                    const pageLimit = loadSyncTuning().changesPageLimit;
                    const changePageStart = changesPages.length;
                    const cursor = async () => CurrentCursorResponseSchema.parse(await (await request('/v2/cursor')).json()).cursor;
                    const before = await cursor();
                    await expect.poll(() => sync.readAppliedAccountChangesCursor(serverId, account.id)).toBe(before);
                    const previousAtMs = now;
                    now += 1_000;
                    const current = quotaSnapshot(changed.provider, now, lastReset, 30 + tick);
                    const persist = () => runWithServerHttpBaseUrl(origin, () => persistProviderAccountUsageWithDaySummaries({ token,
                        write: { ...changed.write, snapshot: current, fetchedAt: now }, nowMs: now, daySummaryMaintenance }));
                    const seen = () => {
                        const snapshot = plansEntry!.getSnapshot();
                        if (snapshot.pending !== 'idle' || !snapshot.value) return undefined;
                        const record = decodeUsageQueryResource(snapshot.value).results.find(row => row.key === getUsageQueryKey(projections))
                            ?.quota?.find(row => row.current?.recordId === changed.write.recordId);
                        return record?.pageFacts?.historyStatus === 'complete' ? {
                            current: record.current?.meters[0]?.used,
                            day: record.pageFacts.dayQuotaHistory?.find(day => day.dayStartAtMs === today)?.lastSnapshot.meters[0]?.used,
                        } : undefined;
                    };
                    const expected = { current: 30 + tick, day: 30 + tick };
                    const result = tick <= 2 ? await (async () => {
                        const allowSummaryWrite = createDeferred<void>();
                        const allowChanges = createDeferred<void>();
                        if (tick === 2) heldChangesRead = allowChanges.promise;
                        let summaryStarted = false;
                        beforeSummaryWrite = () => {
                            summaryStarted = true;
                            return allowSummaryWrite.promise;
                        };
                        const running = persist();
                        let completed: Awaited<typeof running>;
                        try {
                            await expect.poll(() => summaryStarted, { timeout: 20_000 }).toBe(true);
                            if (tick === 2) {
                                await ingestAccounting('mixed-quota-wake');
                                now += 1;
                                heldChangesRead = undefined;
                                allowChanges.resolve();
                                await expect.poll(() => quotaChanges.slice(changesBeforeWake).some(change => change.accounting === true
                                    && change.day === today && change.recordIds?.length === 1 && change.recordIds[0] === changed.write.recordId)).toBe(true);
                            }
                            await expect.poll(seen, { timeout: 60_000 }).toEqual(expected);
                            expect(traffic.slice(begin).filter(row => row.method === 'GET' && row.kind === 'summary'
                                && row.purpose !== 'connected-accounts:usage-persistence')).toEqual([]);
                        } finally {
                            heldChangesRead = undefined;
                            allowChanges.resolve();
                            beforeSummaryWrite = undefined;
                            allowSummaryWrite.resolve();
                            completed = await running;
                        }
                        return completed;
                    })() : tick === WAKE_COUNT ? await (async () => {
                        // Let actual publications coalesce before the mounted
                        // client's socket-triggered HTTP read reaches the feed.
                        const allowChanges = createDeferred<void>();
                        heldChangesRead = allowChanges.promise;
                        try {
                            await inTx(async tx => {
                                await markAccountProjectionChanges(tx, 'machine', new Map(Array.from({ length: pageLimit - 1 },
                                    (_, index) => [`rig-defunct-machine-${index}`, [account.id]])));
                            });
                            return await persist();
                        } finally {
                            heldChangesRead = undefined;
                            allowChanges.resolve();
                        }
                    })() : await persist();
                    expect(result.dailySummary).toEqual({ status: 'written', days: 1 });
                    const through = await cursor();
                    await expect.poll(() => quotaChanges.slice(changesBeforeWake).some(change => change.through === through),
                        { timeout: 20_000 }).toBe(true);
                    await expect.poll(seen, { timeout: 60_000 }).toEqual(expected);
                    await expect.poll(() => ({
                        pending: plansEntry!.isAllowanceReadPending(),
                        currentDayBodies: traffic.slice(begin).filter(row => row.method === 'GET' && row.kind === 'summary'
                            && row.purpose !== 'connected-accounts:usage-persistence' && row.days?.some(day => day.dayStartAtMs === today)).length,
                    }), { timeout: 20_000 }).toEqual({ pending: false, currentDayBodies: 1 });
                    const clientHistoryReads = traffic.slice(begin).filter(row => row.method === 'GET' && row.status === 200
                        && row.purpose !== 'connected-accounts:usage-persistence' && row.kind !== 'other');
                    const siblingReads = clientHistoryReads.filter(row => row.recordId !== changed.write.recordId);
                    const settledReads = clientHistoryReads.filter(row => row.kind === 'summary'
                        ? row.days?.some(day => day.dayStartAtMs < today)
                        : Math.max(row.afterAtMs ?? 0, row.range?.startAtMs ?? 0) < previousAtMs);
                    const reads = (rows: readonly Traffic[]) => rows.map(({ recordId, kind, bytes, range, afterAtMs }) =>
                        ({ recordId, kind, bytes, range, afterAtMs }));
                    console.info('quota-rig settled history', JSON.stringify({ tick, traffic: summarizeTraffic(clientHistoryReads),
                        siblings: reads(siblingReads), settled: reads(settledReads) }));
                    expect({ siblings: reads(siblingReads), settled: reads(settledReads) }).toEqual({ siblings: [], settled: [] });
                    const qualificationReads = traffic.slice(begin).filter(row => row.method === 'GET'
                        && row.purpose !== 'connected-accounts:usage-persistence');
                    expect({
                        currentDayBodies: clientHistoryReads.filter(row => row.kind === 'summary' && row.days?.some(day => day.dayStartAtMs === today)).length,
                        sourceResolutions: qualificationReads.filter(row => row.path.endsWith('/sources/resolve')).length,
                        headRecords: qualificationReads.filter(row => row.path.endsWith('/record')).map(row => row.recordId),
                        encryptionModeReads: metadataTraffic.slice(metadataBegin).filter(row => row.path === '/v1/account/encryption').length,
                        suffixBodies: clientHistoryReads.filter(row => row.kind === 'exact' && row.history?.terminalFrames === 1).length,
                    }).toEqual({ currentDayBodies: 1, sourceResolutions: 0, headRecords: [changed.write.recordId], encryptionModeReads: 0, suffixBodies: 1 });
                    if (tick === WAKE_COUNT) {
                        expect(changesPages.slice(changePageStart)).toEqual(expect.arrayContaining([
                            { after: before, count: pageLimit - 1, full: true, recordIds: undefined },
                            { after: before + pageLimit - 1, count: 2, full: false, recordIds: [changed.write.recordId] },
                        ]));
                    }
                });
            }
            await cell('Accounting-only wake and idle quota traffic', async () => {
                const begin = traffic.length;
                const changesBeforeWake = quotaChanges.length;
                await ingestAccounting('accounting-only-wake');
                await expect.poll(() => quotaChanges.slice(changesBeforeWake).some(change => change.accounting === true
                    && change.recordIds === undefined)).toBe(true);
                expect(plansEntry?.isAllowanceReadPending()).toBe(false);
                expect(summarizeTraffic(traffic.slice(begin).filter(row => row.path.startsWith('/v4/connect/qualified/provider-account-usage'))).httpReads).toBe(0);
            });
            await cell('Daemon repairs missing summaries', async () => {
                if (!plansEntry) throw new Error('Plans entry is missing');
                const recordsWithoutSummaries = records.filter(record => 'missingSummary' in record.provider);
                for (const record of recordsWithoutSummaries) {
                    const retainedDays = new Set(retainedHistory(record.provider, account.id, today)
                        .map(row => Math.floor(row.observedAt.getTime() / DAY) * DAY));
                    const result = await runWithServerHttpBaseUrl(origin, () => daySummaryMaintenance({
                        token, recordId: record.write.recordId, target: record.write, accountMode: 'plain', nowMs: now,
                    }));
                    expect(result, record.provider.accountId).toEqual({ status: 'written', days: retainedDays.size + 1 });
                    await expect.poll(() => {
                        const snapshot = plansEntry!.getSnapshot();
                        if (!snapshot.value || snapshot.pending !== 'idle') return undefined;
                        return decodeUsageQueryResource(snapshot.value).results.find(row => row.key === getUsageQueryKey(projections))
                            ?.quota?.find(row => row.current?.recordId === record.write.recordId)?.pageFacts?.historyStatus;
                    }, { timeout: 60_000 }).toBe('complete');
                }
            });
            await cell('Reconnect', async () => {
                if (!plansEntry) throw new Error('Plans entry is missing');
                const retained = plansEntry.getSnapshot().value;
                const begin = traffic.length;
                const changePageStart = changesPages.length;
                const { apiSocket } = await import('../sync/api/session/apiSocket');
                const { sync } = await import('../sync/sync');
                await expect.poll(() => socketTransports.size).toBeGreaterThan(0);
                const firstSocketId = apiSocket.getSocketId();
                expect(firstSocketId).toBeTruthy();
                const allowCatchUp = createDeferred<void>();
                let catchUpStarted = false;
                heldChangesRead = allowCatchUp.promise;
                onChangesRequest = () => { catchUpStarted = true; };
                // Observe the real socket callback's promise without starting another resume.
                const resumed = vi.spyOn(sync, 'resumeSync');
                let reconnectObserved = false;
                const release = subscribeHomeAccountChange(event => {
                    if (event.source === 'connected' && event.changesCatchUp) reconnectObserved = true;
                }, { serverIds: [serverId], reconnect: 'refresh' });
                try {
                    for (const socket of socketTransports) socket.destroy();
                    await expect.poll(() => reconnectObserved, { timeout: 20_000 }).toBe(true);
                    expect(apiSocket.getSocketId()).toBeTruthy();
                    expect(apiSocket.getSocketId()).not.toBe(firstSocketId);
                    await expect.poll(() => catchUpStarted, { timeout: 20_000 }).toBe(true);
                    expect(changesPages).toHaveLength(changePageStart);
                    const reconnectRun = resumed.mock.calls.findIndex(([reason]) => reason === 'socket-reconnect');
                    expect(reconnectRun).toBeGreaterThanOrEqual(0);
                    allowCatchUp.resolve();
                    await resumed.mock.results[reconnectRun]!.value;
                    expect(changesPages.slice(changePageStart)).toContainEqual(expect.objectContaining({ count: 0, full: false }));
                    await expect.poll(() => plansEntry!.getSnapshot().pending).toBe('idle');
                    expect(plansEntry.getSnapshot().pending).toBe('idle');
                    expect(plansEntry.getSnapshot().value === retained).toBe(true);
                    expect(summarizeTraffic(traffic.slice(begin)).httpReads).toBe(0);
                } finally {
                    heldChangesRead = undefined;
                    onChangesRequest = undefined;
                    allowCatchUp.resolve();
                    resumed.mockRestore();
                    release();
                }
            });
            const week = { period: { relative: '7days' as const } };
            const weekProjections = resolveUsageWidgetQuery(week, {}, 'usage_projections', false)!.query;
            const weekPlanFit = resolveUsageWidgetQuery(week, {}, 'usage_plan_fit', false)!.query;
            const weekCapacity = resolveUsageWidgetQuery(week, {}, 'usage_capacity', false)!.query;
            const noSettledReads = { history: 0, resetStarts: 0 };
            await cell('Seven-day Account feed settled', async () => {
                const { sync } = await import('../sync/sync');
                const { cursor } = CurrentCursorResponseSchema.parse(await (await request('/v2/cursor')).json());
                await expect.poll(() => sync.readAppliedAccountChangesCursor(serverId, account.id)).toBe(cursor);
            });
            await check('Seven-day cold quota view', weekProjections, (slice, reads) => {
                expect(slice.quota?.some(row => row.pageFacts?.historyStatus === 'complete')).toBe(true);
                const counts = countSettledQuotaReads(reads);
                expect(counts.history).toBeGreaterThan(0);
                expect(counts.resetStarts).toBe(0);
            });
            await check('Seven-day warm quota view switch', weekPlanFit, (slice, reads) => {
                expect(slice.quota?.some(row => row.pageFacts?.historyStatus === 'complete')).toBe(true);
                expect(countSettledQuotaReads(reads)).toEqual(noSettledReads);
            });
            await cell('Seven-day second quota consumer', async () => {
                const first = mount([weekProjections]);
                await read(first, weekProjections);
                const mark = traffic.length;
                const second = mount([weekProjections, weekCapacity]);
                const slice = await read(second, weekProjections);
                expect(slice.quota?.some(row => row.pageFacts?.historyStatus === 'complete')).toBe(true);
                expect(countSettledQuotaReads(traffic.slice(mark))).toEqual(noSettledReads);
            });
            await cell('Seven-day mixed accounting and named quota wake', async () => {
                subscriptions.splice(0).reverse().forEach(dispose => dispose());
                const entry = mount([weekProjections, weekCapacity]);
                await read(entry, weekProjections);
                const { sync } = await import('../sync/sync');
                const before = CurrentCursorResponseSchema.parse(await (await request('/v2/cursor')).json()).cursor;
                await expect.poll(() => sync.readAppliedAccountChangesCursor(serverId, account.id)).toBe(before);
                const begin = traffic.length;
                const changesBeforeWake = quotaChanges.length;
                const changed = records.find(({ provider }) => provider.id === 'muse')!;
                now += 1_000;
                const acceptedAt = now;
                const current = quotaSnapshot(changed.provider, acceptedAt, lastReset, 42);
                const allowChanges = createDeferred<void>();
                heldChangesRead = allowChanges.promise;
                try {
                    await ingestAccounting('seven-day-mixed-wake');
                    await runWithServerHttpBaseUrl(origin, () => persistProviderAccountUsageWithDaySummaries({ token,
                        write: { ...changed.write, snapshot: current, fetchedAt: acceptedAt }, nowMs: acceptedAt, daySummaryMaintenance }));
                    now += 1;
                } finally {
                    heldChangesRead = undefined;
                    allowChanges.resolve();
                }
                await expect.poll(() => quotaChanges.slice(changesBeforeWake).some(change => change.accounting === true
                    && change.day === today && change.recordIds?.length === 1 && change.recordIds[0] === changed.write.recordId)).toBe(true);
                await expect.poll(() => {
                    const snapshot = entry.getSnapshot();
                    if (snapshot.pending !== 'idle' || !snapshot.value) return undefined;
                    return decodeUsageQueryResource(snapshot.value).results.find(row => row.key === getUsageQueryKey(weekProjections))
                        ?.quota?.find(row => row.current?.recordId === changed.write.recordId)?.current?.meters[0]?.used;
                }, { timeout: 60_000 }).toBe(42);
                const clientReads = traffic.slice(begin).filter(row => row.path.startsWith('/v4/connect/qualified/provider-account-usage')
                    && row.method === 'GET' && row.purpose !== 'connected-accounts:usage-persistence');
                const namedReads = summarizeTraffic(clientReads.filter(row => row.recordId === changed.write.recordId));
                const otherHistory = clientReads.filter(row => row.recordId !== changed.write.recordId && row.kind !== 'other');
                const precedingHistory = clientReads.filter(row => row.kind === 'summary' ? row.days?.some(day => day.dayStartAtMs < today)
                    : // The retained range can end just before the newly accepted sample. Reopen that
                    // gap inside the named day to cover any accepted rows in between.
                    row.kind === 'exact' && Math.max(row.afterAtMs ?? 0, row.range?.startAtMs ?? 0) < today);
                // At retained-history scale the mixed wake went from 5 GETs / 35,695 decoded bytes
                // to 4 GETs / 4,485 bytes. Scope and admitted observations set the assertions below.
                console.info('quota-rig mixed seven-day traffic', JSON.stringify({ namedReads,
                    unnamed: summarizeTraffic(otherHistory), preceding: summarizeTraffic(precedingHistory) }));
                expect({ projection: namedReads.projection, unnamedReads: otherHistory.length, precedingReads: precedingHistory.length }).toEqual({
                    projection: { requests: 0, bodies: 0, bytes: 0 }, unnamedReads: 0, precedingReads: 0,
                });
                expect(namedReads.exact.requests).toBe(1);
                expect(namedReads.exact.observations).toBe(1);
            });
            await cell('Seven-day clock-only quota publication reads only its named current day', async () => {
                subscriptions.splice(0).reverse().forEach(dispose => dispose());
                const entry = mount([weekProjections, weekCapacity]);
                const changed = records.find(({ provider }) => provider.id === 'gemini')!;
                const recordId = changed.write.recordId;
                const currentRow = (slice: Awaited<ReturnType<typeof read>>) => slice.quota?.find(row => row.current?.recordId === recordId);
                const { sync } = await import('../sync/sync');
                const cursor = async () => CurrentCursorResponseSchema.parse(await (await request('/v2/cursor')).json()).cursor;
                const begin = await cursor();
                await expect.poll(() => sync.readAppliedAccountChangesCursor(serverId, account.id)).toBe(begin);
                const previous = currentRow(await read(entry, weekProjections));
                expect(previous?.pageFacts?.historyStatus).toBe('complete');
                expect(previous?.current).toBeDefined();
                const clientQuotaReads = (mark: number) => traffic.slice(mark).filter(row =>
                    row.method === 'GET' && row.path.startsWith('/v4/connect/qualified/provider-account-usage')
                    && row.purpose !== 'connected-accounts:usage-persistence');
                const seen = async () => {
                    const record = currentRow(await read(entry, weekProjections));
                    return { pending: entry.isAllowanceReadPending(), current: record?.current?.observedAtMs,
                        history: record?.pageFacts?.dayQuotaHistory?.find(day => day.dayStartAtMs === today)?.lastSnapshot.observedAtMs };
                };
                const persistQuota = async (used: number) => {
                    const acceptedAt = now += 1_000;
                    const snapshot = quotaSnapshot(changed.provider, acceptedAt, today + WEEK, used);
                    const written = await runWithServerHttpBaseUrl(origin, () => persistProviderAccountUsageWithDaySummaries({
                        token, write: { ...changed.write, snapshot, fetchedAt: acceptedAt }, nowMs: acceptedAt, daySummaryMaintenance,
                    }));
                    expect(written.dailySummary).toEqual({ status: 'written', days: 1 });
                    return acceptedAt;
                };
                expect(quotaSnapshot(changed.provider, now, today + WEEK, 30).meters).toEqual(previous?.current?.meters);
                const persistClock = () => persistQuota(30);
                const coalesceChanges = async (persist: () => Promise<number>) => {
                    const allowChanges = createDeferred<void>();
                    heldChangesRead = allowChanges.promise;
                    try {
                        return await persist();
                    } finally {
                        heldChangesRead = undefined;
                        allowChanges.resolve();
                    }
                };
                const waitForPage = async (initialChange: number) => {
                    const through = await cursor();
                    await expect.poll(() => quotaChanges.slice(initialChange).some(change => change.through === through
                        && change.day === today && change.recordIds?.length === 1 && change.recordIds[0] === recordId),
                    { timeout: 20_000, message: 'Home delivered the named day' }).toBe(true);
                    await expect.poll(() => sync.readAppliedAccountChangesCursor(serverId, account.id),
                        { timeout: 20_000, message: 'Sync admitted the named change page' }).toBe(through);
                    return quotaChanges.slice(initialChange).filter(change => change.recordIds?.includes(recordId));
                };

                const readCosts = [];
                for (const delivery of ['paired', 'split'] as const) {
                    const mark = traffic.length;
                    const initialChange = quotaChanges.length;
                    let acceptedAt: number;
                    if (delivery === 'paired') {
                        acceptedAt = await coalesceChanges(persistClock);
                    } else {
                        const summaryStarted = createDeferred<void>();
                        const allowSummary = createDeferred<void>();
                        beforeSummaryWrite = () => {
                            summaryStarted.resolve();
                            return allowSummary.promise;
                        };
                        const running = persistClock();
                        try {
                            await Promise.race([summaryStarted.promise, running]);
                            expect(await waitForPage(initialChange)).toHaveLength(1);
                            // The current record can advance before the persisted day summary does.
                            await expect.poll(async () => {
                                const { pending, current } = await seen();
                                return { pending, current };
                            }, { timeout: 20_000, message: 'The observation settles while its summary write is held' })
                                .toEqual({ pending: false, current: now });
                        } finally {
                            beforeSummaryWrite = undefined;
                            allowSummary.resolve();
                            acceptedAt = await running;
                        }
                    }
                    expect(await waitForPage(initialChange)).toHaveLength(delivery === 'paired' ? 1 : 2);
                    await expect.poll(seen, { timeout: 20_000, message: `${delivery} current and history agree` })
                        .toEqual({ pending: false, current: acceptedAt, history: acceptedAt });
                    const reads = clientQuotaReads(mark);
                    const named = summarizeTraffic(reads.filter(row => row.recordId === recordId));
                    const unnamed = summarizeTraffic(reads.filter(row => row.recordId !== recordId));
                    const otherDays = reads.filter(row => {
                        if (row.kind !== 'summary' && row.kind !== 'exact') return false;
                        const start = Math.max(row.afterAtMs ?? 0, row.range?.startAtMs ?? 0);
                        return start < today || (row.range?.endAtMs ?? Infinity) > today + DAY
                            || row.days?.some(day => day.dayStartAtMs !== today)
                            || row.missingDays?.some(day => day.dayStartAtMs !== today);
                    });
                    console.info('quota-rig clock-only traffic', JSON.stringify({
                        delivery, account: changed.provider.accountId, recordId, dayStartAtMs: today, named, unnamed, otherDays,
                    }));
                    readCosts.push({ delivery, named, unnamed, otherDays });
                }

                const beforeGap = await cursor();
                const gapMark = traffic.length;
                const beforeGapChanges = quotaChanges.length;
                let skippedAt = 0;
                let skippedThrough = 0;
                const afterGap = await coalesceChanges(async () => {
                    skippedAt = await persistQuota(31);
                    skippedThrough = await cursor();
                    return persistClock();
                });
                const gapPages = await waitForPage(beforeGapChanges);
                expect(gapPages).toHaveLength(1);
                expect(gapPages[0]?.historyAfter).toBe(skippedThrough);
                expect(skippedThrough).toBeGreaterThan(beforeGap);
                await expect.poll(seen, { timeout: 20_000, message: 'Current and history agree after the missed record update' })
                    .toEqual({ pending: false, current: afterGap, history: afterGap });
                const recoveryReads = clientQuotaReads(gapMark).filter(row => row.recordId === recordId && row.kind === 'exact');
                console.info('quota-rig missed-record recovery', JSON.stringify({ account: changed.provider.accountId,
                    skippedAt, skippedThrough, beforeGap, reads: recoveryReads.map(row => ({ range: row.range, history: row.history })) }));
                expect(recoveryReads.some(row => (row.history?.observations ?? 0) >= 1
                    && Math.max(row.afterAtMs ?? 0, row.range?.startAtMs ?? 0) <= skippedAt
                    && (row.range?.endAtMs ?? Infinity) > skippedAt)).toBe(true);

                subscriptions.splice(0).reverse().forEach(dispose => dispose());
                const unmountedMark = traffic.length;
                const beforeUnmountedChanges = quotaChanges.length;
                await coalesceChanges(persistClock);
                expect(await waitForPage(beforeUnmountedChanges)).toHaveLength(1);
                const unmounted = traffic.slice(unmountedMark).filter(row => row.purpose !== 'connected-accounts:usage-persistence'
                    && (row.method === 'GET' || row.path.startsWith('/v2/usage/') || row.path === RESET_START_READ_PATH));
                const closedCost = { requests: unmounted.length, bytes: unmounted.reduce((total, row) => total + row.bytes, 0) };
                console.info('quota-rig clock-only unmounted traffic', JSON.stringify({
                    account: changed.provider.accountId, dayStartAtMs: today, ...closedCost,
                }));
                for (const { delivery, named, unnamed, otherDays } of readCosts) {
                    expect(named.summary.requests, delivery).toBeLessThanOrEqual(2);
                    // The split observation also sees the pending-day evidence (80 bytes).
                    expect(named.summary.bytes, delivery).toBeLessThanOrEqual(delivery === 'split' ? 3_608 : 3_528);
                    expect(named.exact.requests, delivery).toBeLessThanOrEqual(1);
                    expect(named.exact.bytes, delivery).toBeLessThanOrEqual(delivery === 'split' ? 1_259 : 33);
                    expect(named.projection, delivery).toEqual({ requests: 0, bodies: 0, bytes: 0 });
                    expect(unnamed.httpReads, delivery).toBe(0);
                    expect(otherDays, delivery).toEqual([]);
                }
                expect(closedCost).toEqual({ requests: 0, bytes: 0 });
            });
        } finally {
            observeChanges();
            subscriptions.reverse().forEach(dispose => dispose());
            retireConnectedAccountDescriptorProjection(accountLifetime);
        }
        expect(failures, 'Every quota cell was attempted').toEqual([]);
    }, RIG_TIMEOUT_MS);

    it('reopens the boundary-day reset witness and excludes later fetches from its pace', async () => {
        const { getProviderAccountUsageQuota } = await import('../sync/api/account/apiProviderAccountUsage');
        const { runWithServerHttpBaseUrl } = await import('../../../cli/src/api/client/serverHttpBaseUrl');
        const { createProviderAccountUsageDaySummaryAdmission, persistProviderAccountUsageWithDaySummaries } =
            await import('../../../cli/src/daemon/connectedServices/accountUsage/persistence');
        const { deriveProviderAccountUsagePace } = await import('@happier-dev/protocol/connect/deriveProviderAccountUsagePace');
        const { maintain: daySummaryMaintenance } = createProviderAccountUsageDaySummaryAdmission();
        const account = await db.account.create({ data: { encryptionMode: 'plain' }, select: { id: true } });
        const token = await createAccountTokenForTests(account.id, { kind: 'account', authority: 'present_user' });
        const { send } = makeRigHttp(origin, token);
        const today = Math.floor(Date.now() / DAY) * DAY;
        const boundary = today - DAY;
        const providerClock = today + 2_000;
        const nowMs = providerClock + 3_000;
        const setup = async (provider: ProviderIdentity) => {
            const source = makeSource(provider);
            const { credentialRevision } = await send<{ credentialRevision: string }>('/v4/connect/qualified/credential', 'POST', {
                ref: source.ref, authenticationModeId: 'api-key', expectedCredentialRevision: null,
                content: { t: 'plain', v: { token: 'test' } }, metadata: { scopes: [], providerIdentity: { accountId: provider.accountId } },
            });
            const persist = async (fetchedAtMs: number, observedAtMs: number, used: number) => {
                const snapshot = { ...quotaSnapshot(provider, observedAtMs, today + WEEK, used), fetchedAtMs };
                const result = await runWithServerHttpBaseUrl(origin, () => persistProviderAccountUsageWithDaySummaries({
                    token, nowMs: fetchedAtMs, daySummaryMaintenance,
                    write: { source, expectedCredentialRevision: credentialRevision, expectedConfigurationRevision: null,
                        recordId: snapshot.recordId, recordKey: snapshot.recordKey, payloadMode: 'plain_json_v1', status: 'ok',
                        snapshot, fetchedAt: fetchedAtMs, staleAfterMs: snapshot.staleAfterMs },
                }));
                expect(result.dailySummary?.status).toBe('written');
            };
            const range = { startAtMs: boundary - 1_000, endAtMs: nowMs };
            const options = { accountMode: 'plain' as const, nowMs, includePendingWork: false,
                request: (path: string, init?: RequestInit) => fetch(origin + path, init) };
            const reopen = () => getProviderAccountUsageQuota({ token }, { source, projection: { range, resolution: 'accepted_observations' } },
                { ...options, historyView: 'daily', projectionDocuments: new Map() });
            const history = () => getProviderAccountUsageQuota({ token }, { source, history: { range, pageSize: 10 } }, options);
            return { persist, reopen, history };
        };

        const retained = await setup({ id: 'muse', accountId: 'pace-boundary' });
        await retained.persist(boundary - 1, providerClock - 1_000, 60);
        await retained.persist(boundary, providerClock, 50);
        await retained.persist(providerClock + 1, providerClock, 80);
        const reopened = await retained.reopen();
        expect(reopened.current?.meters[0]?.used).toBe(80);
        expect(reopened.pageFacts?.historyStatus).toBe('complete');
        expect(reopened.pace).toContainEqual({ meterId: 'weekly', value: { status: 'unavailable', reason: 'counter_reset' } });

        const control = await setup({ id: 'muse', accountId: 'pace-future-fetch' });
        await control.persist(boundary - 1, providerClock - 1_000, 60);
        await control.persist(providerClock + 1, providerClock, 80);
        const admitted = (await control.reopen()).current;
        expect(admitted?.meters[0]?.used).toBe(80);
        await control.persist(providerClock + 2, providerClock, 50);
        const reopenedHistory = (await control.history()).history?.entries.map(entry => entry.snapshot);
        expect(reopenedHistory?.map(snapshot => snapshot.meters[0]?.used)).toEqual([60, 80, 50]);
        expect(deriveProviderAccountUsagePace({ snapshot: admitted!, meterId: 'weekly', nowMs, history: reopenedHistory }))
            .toMatchObject({ status: 'available' });
    }, 60_000);

    it('retains a settled recent body on fresh demand and rereads a rewritten day through HTTP', async () => {
        const { getProviderAccountUsageQuota } = await import('../sync/api/account/apiProviderAccountUsage');
        const { runWithServerHttpBaseUrl } = await import('../../../cli/src/api/client/serverHttpBaseUrl');
        const { writeQualifiedProviderAccountUsageV4 } = await import('../../../cli/src/api/client/qualifiedConnectedAccountApi');
        const { createProviderAccountUsageDaySummaryAdmission, persistProviderAccountUsageWithDaySummaries } =
            await import('../../../cli/src/daemon/connectedServices/accountUsage/persistence');
        const { maintain: daySummaryMaintenance } = createProviderAccountUsageDaySummaryAdmission();
        const account = await db.account.create({ data: { encryptionMode: 'plain' }, select: { id: true } });
        const token = await createAccountTokenForTests(account.id, { kind: 'account', authority: 'present_user' });
        const { request, send } = makeRigHttp(origin, token);
        const today = Math.floor(Date.now() / DAY) * DAY;
        const yesterday = today - DAY;
        const now = today + 13 * HOUR;
        const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 1_000);
        onTestFinished(() => clock.mockRestore());
        const provider = PROVIDERS[0];
        const source = makeSource(provider);
        const previous = quotaSnapshot(provider, yesterday + 13 * HOUR, today + 3 * DAY, 20);
        const current = quotaSnapshot(provider, now, today + 3 * DAY, 30);
        const { credentialRevision } = await send<{ credentialRevision: string }>('/v4/connect/qualified/credential', 'POST', {
            ref: source.ref, authenticationModeId: 'api-key', expectedCredentialRevision: null,
            content: { t: 'plain', v: { token: 'test' } }, metadata: { scopes: [], providerIdentity: { accountId: current.recordKey.accountSubjectId } },
        });
        const persist = async (snapshot: typeof current) => {
            const persisted = await runWithServerHttpBaseUrl(origin, () => persistProviderAccountUsageWithDaySummaries({ token, nowMs: snapshot.fetchedAtMs, daySummaryMaintenance,
                write: { source, expectedCredentialRevision: credentialRevision, expectedConfigurationRevision: null, recordId: snapshot.recordId,
                    recordKey: snapshot.recordKey, payloadMode: 'plain_json_v1', status: 'ok', snapshot,
                    fetchedAt: snapshot.fetchedAtMs, staleAfterMs: snapshot.staleAfterMs } }));
            expect(persisted.dailySummary).toEqual({ status: 'written', days: 1 });
        };
        await persist(previous);
        await persist(quotaSnapshot(provider, previous.fetchedAtMs + HOUR, today + 3 * DAY, 25));
        await persist(current);
        const alias = { ...source, ref: { ...source.ref, accountId: `${source.ref.accountId}-alias` } };
        const aliasCredential = await send<{ credentialRevision: string }>('/v4/connect/qualified/credential', 'POST', {
            ref: alias.ref, authenticationModeId: 'api-key', expectedCredentialRevision: null,
            content: { t: 'plain', v: { token: 'alias' } }, metadata: { scopes: [], providerIdentity: { accountId: current.recordKey.accountSubjectId } },
        });
        await runWithServerHttpBaseUrl(origin, () => writeQualifiedProviderAccountUsageV4({ token, write: {
            source: alias, expectedCredentialRevision: aliasCredential.credentialRevision, expectedConfigurationRevision: null,
            recordId: current.recordId, recordKey: current.recordKey, payloadMode: 'plain_json_v1', status: 'ok', snapshot: current,
            fetchedAt: current.fetchedAtMs, staleAfterMs: current.staleAfterMs,
        } }));
        const summaryPath = '/v4/connect/qualified/provider-account-usage/day-summaries';
        const summaryQuery = new URLSearchParams({ query: JSON.stringify({ recordId: current.recordId, range: { startAtMs: yesterday, endAtMs: today } }) });
        const { summaries: [stored] } = ProviderAccountUsageDaySummaryResponseV1Schema.parse(await send(`${summaryPath}?${summaryQuery}`, 'GET', undefined));
        const payload = stored?.payload;
        if (payload?.encoding !== PROVIDER_ACCOUNT_USAGE_DAY_SUMMARY_ENCODING) throw new Error('Expected a packed day');
        const expanded = openProviderAccountUsageDaySummaryV1({ recordId: current.recordId, dayStartAtMs: yesterday,
            accountMode: 'plain', content: payload.content });
        const observedAtRange = expanded.observedAtRange;
        if (!observedAtRange) throw new Error('Expected day clock bounds');
        const legacyPayload = { v: payload.v, coverage: payload.coverage, content: {
            t: 'plain' as const, v: { ...expanded, observedAtRange: { ...observedAtRange, startAtMs: observedAtRange.startAtMs - 1 } },
        } };
        const legacyWrite = { recordId: current.recordId, dayStartAtMs: yesterday, payload: legacyPayload,
            baseSummaryDigest: computeProviderAccountUsageDaySummaryBasisDigest(payload) };
        await send(summaryPath, 'PUT', legacyWrite);
        const documents: import('../sync/api/account/apiProviderAccountUsage').ProviderAccountUsageProjectionDocuments = new Map();
        const read = async (nowMs: number) => {
            const { cursor } = CurrentCursorResponseSchema.parse(await (await request('/v2/cursor')).json());
            const mark = traffic.length;
            const quota = await getProviderAccountUsageQuota({ token }, { source, projection: {
                range: { startAtMs: today - WEEK, endAtMs: nowMs }, resolution: 'accepted_observations',
            } }, { accountMode: 'plain', historyView: 'daily', includePendingWork: false, nowMs, changesCursor: cursor,
                request: (path, init) => fetch(origin + path, init), projectionDocuments: documents });
            expect(quota.pageFacts?.historyStatus).toBe('complete');
            return traffic.slice(mark).filter(row => row.kind === 'exact' && row.method === 'GET');
        };
        const cold = await read(now);
        expect(cold).toHaveLength(1);
        expect(cold[0]?.history).toMatchObject({ observations: 3, terminalFrames: 1 });
        const same = await read(now);
        const later = await read(now + 1_000);
        const { createPresentUserSessionAccessAuthentication } = await import('../../../server/sources/app/session/access/sessionAccessAuthentication.testkit');
        const { createSessionMachineAccessKeyInTx } = await import('../../../server/sources/app/accessKeys/sessionMachineAccessKeyMutations');
        const { enqueuePendingMessage, updatePendingRequestedAction } = await import('../../../server/sources/app/session/pending/pendingMessageService');
        // This case gives the pending machine target a portable Home identity.
        // The composed Account restore cases keep their original anonymous Home.
        vi.stubEnv('HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY', 'optional');
        vi.stubEnv('HAPPIER_SERVER_IDENTITY_ID', 'srv_01234567890123456789012345678901');
        onTestFinished(() => { vi.unstubAllEnvs(); });
        const session = await db.session.create({ data: { accountId: account.id, tag: randomUUID(), metadata: '{}', encryptionMode: 'plain', active: false } });
        const machine = await db.machine.create({ data: { id: randomUUID(), accountId: account.id, installationId: randomUUID(),
            metadata: encodePlainMachineStoredContent({ host: 'host', platform: 'linux', happyCliVersion: 'test', homeDir: '/home/test', happyHomeDir: '/home/test/.happier' }),
            dataEncryptionKey: new Uint8Array(Buffer.from(MACHINE_PLAIN_DATA_KEY_MARKER, 'base64')),
            operationProtocolCapabilities: { sessionInputAdmission: { protocolVersions: [1, 2] }, sessionPendingResetStart: { protocolVersions: [1] } },
            operationProtocolCapabilitiesRevision: 1 } });
        expect(await inTx(tx => createSessionMachineAccessKeyInTx(tx, { accountId: account.id, sessionId: session.id, machineId: machine.id, data: 'key' }))).toMatchObject({ ok: true });
        const pending = { actorUserId: account.id, authentication: createPresentUserSessionAccessAuthentication(), sessionId: session.id, localId: randomUUID() };
        const enqueued = await enqueuePendingMessage({ ...pending, targetMachineId: machine.id, requestedAction: { v: 1, kind: 'enqueue' },
            content: { t: 'plain', v: { role: 'user', content: { type: 'text', text: 'Usage rig input' } } } });
        expect(enqueued.ok, enqueued.ok ? undefined : JSON.stringify(enqueued)).toBe(true);
        const witness = await db.providerAccountUsageHistory.findFirstOrThrow({ where: { accountId: account.id, recordId: current.recordId,
            observedAt: new Date(previous.fetchedAtMs) }, select: { id: true } });
        expect(await updatePendingRequestedAction({ ...pending, requestedAction: { v: 1, kind: 'reset_start', reset: {
            source, recordId: current.recordId, meterId: current.meters[0]!.meterId, witness: { ...witness, observedAtMs: previous.fetchedAtMs },
        } } })).toMatchObject({ ok: true });
        const readExact = async (nowMs: number, qualifiedSource = source) => {
            const { cursor } = CurrentCursorResponseSchema.parse(await (await request('/v2/cursor')).json());
            const mark = traffic.length;
            const quota = await getProviderAccountUsageQuota({ token }, { source: qualifiedSource, projection: {
                range: { startAtMs: today - WEEK, endAtMs: nowMs }, resolution: 'accepted_observations',
            } }, { accountMode: 'plain', nowMs, changesCursor: cursor,
                request: (path, init) => fetch(origin + path, init), projectionDocuments: documents });
            expect(quota.current?.recordId).toBe(current.recordId);
            expect(quota.pageFacts?.historyStatus).toBe('complete');
            if (quota.waitingWork?.status !== 'available') throw new Error('Pending reset-start reads did not settle');
            expect(quota.waitingWork.entries).toHaveLength(qualifiedSource === alias ? 0 : 1);
            return { counts: countSettledQuotaReads(traffic.slice(mark)), readiness: quota.waitingWork.entries[0]?.readiness };
        };
        const coldExact = await readExact(now + 1);
        expect(coldExact.counts.history).toBeGreaterThan(0);
        expect(coldExact.counts.resetStarts).toBe(1);
        expect(coldExact.readiness).toMatchObject({ status: 'waiting', reason: 'before_reset' });
        const coldAlias = await readExact(now + 1, alias);
        const warmExact = await readExact(now + 1_000);
        const warmAlias = await readExact(now + 1_000, alias);

        // Re-sealing an identical day is a no-op. Publishing its packed replacement changes the day.
        await send(summaryPath, 'PUT', legacyWrite);
        expect(await read(now + 1_000)).toEqual([]);
        await send(summaryPath, 'PUT', { recordId: current.recordId, dayStartAtMs: yesterday, payload,
            baseSummaryDigest: computeProviderAccountUsageDaySummaryBasisDigest(legacyPayload) });
        const rewritten = await read(now + 1_000);
        await persist(quotaSnapshot(provider, now + 250, today + 3 * DAY, 33));
        const late = await read(now + 1_000);
        const changedExact = await readExact(now + 1_000);
        const { pruneProviderAccountUsageSummaryDetail } = await import('../../../server/sources/app/api/routes/connect/providerAccountUsage/daySummaryStorage');
        const beforePrune = CurrentCursorResponseSchema.parse(await (await request('/v2/cursor')).json()).cursor;
        const compacted = await inTx(tx => pruneProviderAccountUsageSummaryDetail({ accountId: account.id, recordId: current.recordId,
            dayStartAtMs: yesterday, cutoff: new Date(today), dryRun: false, limit: 2 }, tx));
        expect(compacted.deleted).toBe(1);
        expect(CurrentCursorResponseSchema.parse(await (await request('/v2/cursor')).json()).cursor).toBe(beforePrune);
        const prunedExact = await readExact(now + 1_000);
        console.info('quota-rig seven-day', JSON.stringify({ coldExact, warmExact, coldAlias, warmAlias, changedExact, prunedExact }));
        const summarize = (rows: readonly Traffic[]) => summarizeTraffic(rows).exact;
        console.info('quota-rig fresh demand', JSON.stringify({ cold: summarize(cold), same: summarize(same), later: summarize(later), rewritten: summarize(rewritten), late: summarize(late) }));
        const selected = (rows: readonly Traffic[]) => rows.map(row => ({ recordId: row.recordId, range: row.range, observations: row.history?.observations }));
        expect({ same: summarize(same), later: summarize(later), rewritten: selected(rewritten), late: selected(late), warmExact: warmExact.counts }).toEqual({
            same: summarize([]), later: summarize([]), rewritten: [{ recordId: current.recordId, range: { startAtMs: yesterday, endAtMs: today }, observations: 2 }],
            late: [{ recordId: current.recordId, range: { startAtMs: today, endAtMs: now + 251 }, observations: 2 }],
            warmExact: { history: 0, resetStarts: 0 },
        });
        expect(coldAlias.counts).toEqual({ history: 0, resetStarts: 1 });
        expect(warmAlias.counts).toEqual({ history: 0, resetStarts: 0 });
        expect(warmExact.readiness).toEqual(coldExact.readiness);
        expect(changedExact.counts.history).toBeGreaterThan(0);
        expect(changedExact.counts.resetStarts).toBe(1);
        expect(prunedExact.counts.history).toBeGreaterThan(0);
        expect(prunedExact.readiness).toEqual(coldExact.readiness);
    }, 30_000);

    it.each([1, 3, 12])('batches cold current and day coverage for %i accounts and reads exact history for live pace', async count => {
        const webStorage = installLocalStorageMock();
        onTestFinished(webStorage.restore);
        const { runWithServerHttpBaseUrl } = await import('../../../cli/src/api/client/serverHttpBaseUrl');
        const { createProviderAccountUsageDaySummaryAdmission, persistProviderAccountUsageWithDaySummaries } =
            await import('../../../cli/src/daemon/connectedServices/accountUsage/persistence');
        const { maintain: daySummaryMaintenance } = createProviderAccountUsageDaySummaryAdmission();
        const account = await db.account.create({ data: { encryptionMode: 'plain' }, select: { id: true } });
        const token = await createAccountTokenForTests(account.id, { kind: 'account', authority: 'present_user' });
        const { send } = makeRigHttp(origin, token);
        const now = Date.now();
        const freshCount = Math.min(count, 2);
        const providers = Array.from({ length: count }, (_, index) => ({ id: 'claude' as const, accountId: `quota-${index}` }));
        for (const [index, provider] of providers.entries()) {
            const source = makeSource(provider);
            const observedAt = index < freshCount ? now : now - HOUR;
            const reading = quotaSnapshot(provider, observedAt, now + DAY, 30);
            const snapshot = { ...reading, meters: reading.meters.slice(0, 1),
                staleAfterMs: index < freshCount ? HOUR : HOUR / 2 };
            const { credentialRevision } = await send<{ credentialRevision: string }>('/v4/connect/qualified/credential', 'POST', {
                ref: source.ref, authenticationModeId: 'api-key', expectedCredentialRevision: null, content: { t: 'plain', v: { token: 'test' } },
                metadata: { scopes: [], providerIdentity: { accountId: source.ref.accountId } },
            });
            const persisted = await runWithServerHttpBaseUrl(origin, () => persistProviderAccountUsageWithDaySummaries({
                token, nowMs: now, daySummaryMaintenance,
                write: { source, expectedCredentialRevision: credentialRevision, expectedConfigurationRevision: null,
                    recordId: snapshot.recordId, recordKey: snapshot.recordKey, payloadMode: 'plain_json_v1', status: 'ok', snapshot,
                    fetchedAt: observedAt, staleAfterMs: snapshot.staleAfterMs },
            }));
            expect(persisted.dailySummary).toEqual({ status: 'written', days: 1 });
        }
        const context = await restoreRigAccount(origin, account.id, { token });
        installUsageDescriptors(context.accountLifetime, providers);
        await getServerFeaturesSnapshot({ serverId: context.accountLifetime.scope.serverId, force: true });
        const period = { period: { relative: 'year' as const } };
        const queries = (['usage_capacity', 'usage_projections'] as const).map(widget => resolveUsageWidgetQuery(period, {}, widget, false)!.query);
        const entry = getUsageQueryResourceStore(context).getEntry({
            hostRead: 'usage.query', input: projectNativeJsonValueForTransport({ queries }),
        });
        const begin = traffic.length;
        const release = entry.subscribe(() => {}, true);
        try {
            await expect.poll(() => entry.getSnapshot().value).toBeDefined();
            await expect.poll(() => entry.getSnapshot().pending, { timeout: 20_000 }).toBe('idle');
            expect(entry.getSnapshot().error).toBeUndefined();
            const results = decodeUsageQueryResource(entry.getSnapshot().value!).results;
            const projection = results.find(row => row.key === getUsageQueryKey(queries[1]))!;
            const plans = projectUsagePlans(projection.quota, now, projection.pools, projection.sources);
            expect(plans.accounts.filter(account => account.read?.current)).toHaveLength(count);
            const windows = selectUsagePacedWindows(plans.accounts);
            expect(windows).toHaveLength(freshCount);
            const reads = traffic.slice(begin).filter(row => row.path.startsWith('/v4/connect/qualified/provider-account-usage') || isResetStartRead(row.path));
            const exact = reads.filter(row => row.kind === 'exact');
            expect(exact.map(row => row.recordId).sort()).toEqual(windows.map(({ account }) => account.read?.current?.recordId).sort());
            const shared = reads.filter(row => row.kind !== 'exact');
            expect(shared.map(row => `${row.method} ${row.path}`)).toEqual([`POST ${PROVIDER_ACCOUNT_USAGE_DAY_SUMMARY_BATCH_PATH}`]);
            expect(shared[0]?.coverageBatch?.summaries).toHaveLength(count);
            console.info('quota-rig fanout', { accounts: count, sharedRequests: shared.length, exactRequests: exact.length, pacedWindows: windows.length });
        } finally { release(); retireConnectedAccountDescriptorProjection(context.accountLifetime); }
    }, 60_000);

    it('reuses the cold Projections admission across initial-cursor capture and accounting-only catch-up', async () => {
        const webStorage = installLocalStorageMock();
        const releaseCursor = createDeferred<void>();
        onTestFinished(() => { releaseCursor.resolve(); webStorage.restore(); });
        const { runWithServerHttpBaseUrl } = await import('../../../cli/src/api/client/serverHttpBaseUrl');
        const { createProviderAccountUsageDaySummaryAdmission, persistProviderAccountUsageWithDaySummaries } =
            await import('../../../cli/src/daemon/connectedServices/accountUsage/persistence');
        const { maintain: daySummaryMaintenance } = createProviderAccountUsageDaySummaryAdmission();
        const account = await db.account.create({ data: { encryptionMode: 'plain' }, select: { id: true } });
        const token = await createAccountTokenForTests(account.id, { kind: 'account', authority: 'present_user' });
        const { send } = makeRigHttp(origin, token);
        const now = Date.now();
        const source = makeSource(PROVIDERS[0]);
        const snapshot = quotaSnapshot(PROVIDERS[0], now, now + DAY, 30);
        const { credentialRevision } = await send<{ credentialRevision: string }>('/v4/connect/qualified/credential', 'POST', {
            ref: source.ref, authenticationModeId: 'api-key', expectedCredentialRevision: null, content: { t: 'plain', v: { token: 'test' } },
            metadata: { scopes: [], providerIdentity: { accountId: snapshot.recordKey.accountSubjectId } },
        });
        const persisted = await runWithServerHttpBaseUrl(origin, () => persistProviderAccountUsageWithDaySummaries({ token, nowMs: now, daySummaryMaintenance,
            write: { source, expectedCredentialRevision: credentialRevision, expectedConfigurationRevision: null,
                recordId: snapshot.recordId, recordKey: snapshot.recordKey, payloadMode: 'plain_json_v1', status: 'ok', snapshot,
                fetchedAt: now, staleAfterMs: snapshot.staleAfterMs } }));
        expect(persisted.dailySummary).toEqual({ status: 'written', days: 1 });
        const { sync } = await import('../sync/sync');
        let heldCursorRead: Promise<{ response: Response; cursor: number }> | undefined;
        let heldHistory: { started: boolean; release: ReturnType<typeof createDeferred<void>> } | undefined;
        const context = await restoreRigAccount(origin, account.id, { token }, (input, init) => {
            const path = new URL(String(input)).pathname;
            if (path === '/v2/cursor' && !heldCursorRead) {
                heldCursorRead = releaseCursor.promise.then(async () => {
                    const response = await fetch(input, init);
                    const { cursor } = CurrentCursorResponseSchema.parse(await response.clone().json());
                    return { response, cursor };
                });
                return heldCursorRead.then(({ response }) => response);
            }
            const history = heldHistory;
            if ((path === PROVIDER_ACCOUNT_USAGE_DAY_SUMMARY_BATCH_PATH || path.endsWith('/day-summaries')) && history && !history.started) {
                history.started = true;
                return history.release.promise.then(() => fetch(input, init));
            }
            return fetch(input, init);
        });
        const { accountLifetime } = context;
        const { serverId } = accountLifetime.scope;
        installUsageDescriptors(accountLifetime, [PROVIDERS[0]]);
        await getServerFeaturesSnapshot({ serverId, force: true });
        const homeEvents: Array<Pick<HomeAccountChangeEvent, 'source' | 'entityIds' | 'usageQueryAffects' | 'usageAccountingAffects' | 'feedPageConsumed'>> = [];
        const stopObserving = subscribeHomeAccountChange(({ source, entityIds, usageQueryAffects, usageAccountingAffects, feedPageConsumed }) => {
            homeEvents.push({ source, entityIds, usageQueryAffects, usageAccountingAffects, feedPageConsumed });
        }, { serverIds: [serverId], reconnect: 'refresh' });
        const store = getUsageQueryResourceStore(context);
        try {
            const measure = async (period: 'year' | '30days' | 'all', trigger: () => void | Promise<void>,
                expected?: { usageAccountingAffects?: true; feedPageConsumed?: true }) => {
                const begin = traffic.length;
                const firstEvent = homeEvents.length;
                const hold = { started: false, release: createDeferred<void>() };
                heldHistory = hold;
                const query = resolveUsageWidgetQuery({ period: { relative: period } }, {}, 'usage_projections', false)!.query;
                const entry = store.getEntry({ hostRead: 'usage.query', input: projectNativeJsonValueForTransport({ queries: [query] }) });
                const release = entry.subscribe(() => {}, true);
                try {
                    await expect.poll(() => hold.started, { timeout: 20_000 }).toBe(true);
                    expect(heldCursorRead).toBeDefined();
                    await trigger();
                    const observed = homeEvents.slice(firstEvent).some(event => event.source === undefined
                        && event.entityIds === undefined && event.usageAccountingAffects === expected?.usageAccountingAffects
                        && event.feedPageConsumed === expected?.feedPageConsumed);
                    expect(observed, period).toBe(expected !== undefined);
                    hold.release.resolve();
                    await expect.poll(() => entry.getSnapshot().pending, { timeout: 20_000 }).toBe('idle');
                    const value = decodeUsageQueryResource(entry.getSnapshot().value!);
                    expect(value.results[0]?.quota?.[0]?.pageFacts?.historyStatus).toBe('complete');
                    const reads = traffic.slice(begin).filter(row => row.kind === 'summary' || row.coverageBatch?.summaries.length);
                    console.info('quota-rig cold cursor', JSON.stringify({
                        period,
                        summaryReads: reads.length,
                        requests: reads.map(({ path, range, status, purpose }) => ({ path, range, status, purpose })),
                        events: homeEvents.slice(firstEvent),
                    }));
                    return reads.length;
                } finally { hold.release.resolve(); heldHistory = undefined; release(); }
            };
            expect(await measure('year', async () => {
                expect(sync.readAppliedAccountChangesCursor(serverId, account.id)).toBeUndefined();
                if (!heldCursorRead) throw new Error('Initial Account cursor request was not held');
                releaseCursor.resolve();
                // Account restore can advance the server cursor after fixture setup.
                const { cursor } = await heldCursorRead;
                await expect.poll(() => sync.readAppliedAccountChangesCursor(serverId, account.id)).toBe(cursor);
            })).toBe(1);
            // Recovery with no evidence about what changed must still read again.
            expect(await measure('30days', () => publishHomeAccountChange(serverId), {})).toBe(2);
            expect(await measure('all', () => publishHomeAccountChange(serverId, undefined, {
                usageAccountingAffects: true, feedPageConsumed: true,
            }), { usageAccountingAffects: true, feedPageConsumed: true })).toBe(1);
        } finally { stopObserving(); retireConnectedAccountDescriptorProjection(accountLifetime); }
    }, 90_000);

    it('serves the same machine, Agent, source and period to the Usage Resource and an agent Action', async () => {
        const webStorage = installLocalStorageMock();
        onTestFinished(webStorage.restore);
        const { createAccountServerActionDeps } = await import('../../../cli/src/api/accountServerActionDeps');
        const { createUnavailableActionTransportDeps } = await import('../../../cli/src/testkit/actionTransportDeps');
        const account = await db.account.create({ data: { encryptionMode: 'plain' }, select: { id: true } });
        const machines = await Promise.all(['selected', 'other'].map(async name => db.machine.create({
            data: { id: randomUUID(), accountId: account.id, metadata: JSON.stringify({ name }) }, select: { id: true },
        })));
        const session = await db.session.create({ data: { accountId: account.id, tag: 'usage-filter-parity',
            encryptionMode: 'plain', metadata: '{}' }, select: { id: true } });
        const token = await createAccountTokenForTests(account.id, { kind: 'account', authority: 'present_user' });
        const { send } = makeRigHttp(origin, token);
        const now = Date.now();
        const selected = { machineId: machines[0]!.id, agentId: 'codex', source: 'codex_app_server', observedAt: now - HOUR };
        const controls = [selected, { ...selected, machineId: machines[1]!.id }, { ...selected, agentId: 'claude' },
            { ...selected, source: 'native' }, { ...selected, observedAt: now - 2 * DAY }];
        for (const [index, facts] of controls.entries()) {
            const total = index + 10;
            await send('/v2/usage-events', 'POST', UsageEventIngestRequestSchema.parse({
                ...facts, sessionId: session.id, externalKey: `filter-${index}`, turnId: `turn-${index}`, scope: 'turn_delta',
                isCumulative: false, tokens: { input: total, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0, total },
                cost: { reportedUsd: null, estimatedUsd: null, currency: 'USD' },
            }));
        }
        const context = await restoreRigAccount(origin, account.id, { token });
        const { serverId } = context.accountLifetime.scope;
        const executor = createActionExecutor({
            ...createUnavailableActionTransportDeps(),
            ...createAccountServerActionDeps({ token, credentials: { token, encryption: null }, serverId,
                serverHttpBaseUrl: origin, isCredentialCurrent: () => context.accountLifetime.isCurrent() }),
        });
        const query = normalizeUsageQuery({
            period: { startMs: now - DAY, endMs: now }, agents: [selected.agentId], machines: [selected.machineId],
            sources: [selected.source], includeQuota: false, includeComparison: false, includeSessionEvidence: false,
            includeWorkEvidence: false, includeCoach: false,
        });
        const input = { queries: [query] };
        const entry = getUsageQueryResourceStore(context).getEntry({
            hostRead: 'usage.query', input: projectNativeJsonValueForTransport(input),
        });
        const release = entry.subscribe(() => {}, true);
        try {
            const result = await executor.execute(USAGE_QUERY_ACTION_ID_V1, input, { surface: 'mcp', serverId });
            expect(result).toMatchObject({ ok: true });
            const action = UsageQueryBatchResultSchema.parse(result.ok ? result.result : undefined).results[0]!;
            expect(action).toMatchObject({ key: getUsageQueryKey(query), requestedQuery: query, shownQuery: query,
                accounting: { totals: { eventCount: 1, tokens: { total: 10 } } } });
            await expect.poll(() => entry.getSnapshot().value, { timeout: 20_000 }).toBeDefined();
            await expect.poll(() => entry.getSnapshot().pending, { timeout: 20_000 }).toBe('idle');
            const ui = decodeUsageQueryResource(entry.getSnapshot().value!).results[0]!;
            expect(ui).toMatchObject({ key: action.key, requestedQuery: action.requestedQuery, shownQuery: action.shownQuery,
                accounting: { totals: action.accounting!.totals, coverage: { status: action.accounting!.coverage?.status } } });
        } finally { release(); }
    }, 60_000);

    it('holds consented native observations while Home is unavailable and publishes each recovered revision', async () => {
        const webStorage = installLocalStorageMock();
        onTestFinished(webStorage.restore);
        const { readOrCreateDeviceLocalSecretStorage } = await import('../../../cli/src/daemon/deviceLocalSecretStorage');
        const { ExecutionBudgetRegistry } = await import('../../../cli/src/daemon/executionBudget/ExecutionBudgetRegistry');
        const { createNativeUsageCaptureStore } = await import('../../../cli/src/usage/collector/nativeUsageCaptureState');
        const { createNativeUsageCollector } = await import('../../../cli/src/usage/collector/nativeUsageCollector');
        const { createUsageObservationPublisher } = await import('../../../cli/src/usage/createUsageObservationPublisher');
        const directory = await mkdtemp(join(tmpdir(), 'happier-rig-native-'));
        onTestFinished(() => rm(directory, { recursive: true, force: true }));
        const account = await db.account.create({ data: { encryptionMode: 'plain' }, select: { id: true } });
        const machine = await db.machine.create({ data: { id: randomUUID(), accountId: account.id,
            dataEncryptionKey: Buffer.from(MACHINE_PLAIN_DATA_KEY_MARKER), metadata: encodePlainMachineStoredContent({ name: 'Native fixture' }) },
            select: { id: true } });
        const token = await createAccountTokenForTests(account.id, { kind: 'account', authority: 'present_user' });
        const context = await restoreRigAccount(origin, account.id, { token });
        const authority = { ...context.accountLifetime.scope, machineId: machine.id };
        const storage = await readOrCreateDeviceLocalSecretStorage({ path: join(directory, 'device.key') });
        const store = createNativeUsageCaptureStore({ authority, storage, path: join(directory, 'source.sealed') });
        const publisher = createUsageObservationPublisher({ token, apiServerUrl: origin, emitUsageEvent: () => null });
        const descriptor = { agent: { pluginId: 'happier.agent.claude', localId: 'claude' },
            source: { kind: 'claudeProjects', root: directory }, sourceKey: directory, root: directory, supported: true };
        const now = Date.now();
        let visiblePages = 1;
        let onSourceChange: (() => void) | undefined;
        const collector = createNativeUsageCollector({ authority, storage, store, budgetRegistry: new ExecutionBudgetRegistry(),
            discoverSources: async () => [descriptor], resolveRoot: async () => descriptor,
            async readAccounting(source) {
                // This boundary represents the Agent's external transcript reader.
                const page = Number(source.cursor ?? 0);
                if (page >= visiblePages) return { ok: true, value: { outcome: 'unchanged' } };
                const observationId = `inference-${page}`;
                return { ok: true, value: { outcome: 'advanced', nextCursor: String(page + 1), coverage: { complete: true },
                    observations: [{ nativeSessionId: 'native-thread', inferenceId: observationId, observedAt: now - HOUR + page,
                        observation: { provider: 'claude', source: 'native', scope: 'turn_delta', key: observationId, modelId: 'claude-sonnet-4-6',
                            tokens: { input: 7, output: 5, total: 12, cacheRead: null, cacheWrite: null, reasoning: null },
                            cost: null, contextUsedTokens: null, contextWindowTokens: null } }] } };
            },
            subscribeSource: async (_source, notify) => { onSourceChange = notify; return { dispose() {} }; },
            publishNativeBatch: publisher.publishNativeBatch,
            deleteHistory: async () => { throw new Error('Unexpected native history deletion'); },
        });
        const query = normalizeUsageQuery({ period: { startMs: now - DAY, endMs: now }, sources: ['native'],
            includeComparison: false, includeQuota: false, includeSessionEvidence: false, includeWorkEvidence: false });
        const entry = getUsageQueryResourceStore(context).getEntry({ hostRead: 'usage.query',
            input: projectNativeJsonValueForTransport({ queries: [query] }) });
        const release = entry.subscribe(() => {}, true);
        const expectTotal = async (total: number) => {
            await entry.refresh();
            const { value } = entry.getSnapshot();
            const result = value && decodeUsageQueryResource(value).results[0];
            expect(result?.accounting?.totals.tokens.total).toBe(total);
        };
        try {
            const [source] = await collector.discover();
            expect(source).toMatchObject({ consent: 'disabled', pendingCount: 0, asOfMs: null });
            nativeIngressOffline = true;
            await collector.setConsent(source!.sourceId, true);
            await collector.flushPending();
            expect((await collector.get(source!.sourceId))[0]).toMatchObject({ consent: 'enabled', pendingCount: 1 });

            nativeIngressOffline = false;
            onSourceChange!();
            await collector.flushPending();
            expect((await collector.get(source!.sourceId))[0]).toMatchObject({ status: 'ready', pendingCount: 0 });
            await expectTotal(12);
            visiblePages = 2;
            onSourceChange!();
            await collector.flushPending();
            await expectTotal(24);
        } finally {
            nativeIngressOffline = false;
            release();
            await collector.dispose();
        }
    }, 60_000);

    it('saves Usage widgets through Actions and follows the Project only on Project placement', async () => {
        const webStorage = installLocalStorageMock();
        onTestFinished(webStorage.restore);
        const { createDefaultActionExecutor } = await import('../sync/ops/actions/defaultActionExecutor');
        const account = await db.account.create({ data: { encryptionMode: 'plain' }, select: { id: true } });
        const token = await createAccountTokenForTests(account.id, { kind: 'account', authority: 'present_user' });
        const restored = await restoreRigAccount(origin, account.id, { token });
        const { serverId, accountId } = restored.accountLifetime.scope;
        const executor = createDefaultActionExecutor();
        const actionContext = { surface: 'ui' as const, authority: 'present_user' as const, serverId,
            expectedAccountId: accountId };
        const home = { serverId, accountId, owner: { kind: 'home' } } satisfies WidgetSurfaceRefV1;
        const project = { serverId, accountId, owner: { kind: 'project', projectId: 'usage-project' } } satisfies WidgetSurfaceRefV1;
        const summary = {
            v: 1, definition: { kind: 'builtin', id: 'usage_period_summary' },
            bindings: {
                period: { kind: 'value', value: { relative: 'today' } },
                metric: { kind: 'value', value: 'tokens' },
                costBasis: { kind: 'value', value: 'auto' },
                session: { kind: 'value', value: null },
            },
        };
        const homeInstance = WidgetInstanceV1Schema.parse({ ...summary, id: 'home-summary' });
        const projectInstance = WidgetInstanceV1Schema.parse({ ...summary, id: 'project-summary', bindings: {
            ...summary.bindings, projects: { kind: 'context', slot: 'projects' },
        } });
        for (const [surface, instance] of [[home, homeInstance], [project, projectInstance]] as const) {
            const added = await executor.executeConfirmed('widgets.item.add', { surface, instance }, actionContext);
            expect(added.ok, added.ok ? undefined : `${surface.owner.kind}: ${added.errorCode}`).toBe(true);
            expect(await executor.execute('widgets.item.list', { surface }, actionContext)).toMatchObject({ ok: true,
                result: { instances: expect.arrayContaining([expect.objectContaining({ instance })]) } });
        }
        expect(await executor.execute('widgets.item.inputs.validate', {
            ref: { surface: project, instanceId: projectInstance.id }, bindings: projectInstance.bindings,
        }, actionContext)).toMatchObject({ ok: true, result: { status: 'ready', input: { projects: [project.owner.projectId], metric: 'tokens' } } });
        const homeInputs = await executor.execute('widgets.item.inputs.validate', {
            ref: { surface: home, instanceId: homeInstance.id }, bindings: homeInstance.bindings,
        }, actionContext);
        expect(homeInputs).toMatchObject({ ok: true, result: { status: 'ready', input: { metric: 'tokens' } } });
        expect(homeInputs).not.toHaveProperty('result.input.projects');
    }, 60_000);

    it('settles a connected account that requires reauthentication without requesting history', async () => {
        const webStorage = installLocalStorageMock();
        onTestFinished(webStorage.restore);
        const account = await db.account.create({ data: { encryptionMode: 'plain' }, select: { id: true } });
        const token = await createAccountTokenForTests(account.id, { kind: 'account', authority: 'present_user' });
        const { send } = makeRigHttp(origin, token);
        const ref = makeSource(PROVIDERS[6]).ref;
        const { credentialRevision } = await send<{ credentialRevision: string }>('/v4/connect/qualified/credential', 'POST', {
            ref, authenticationModeId: 'api-key', expectedCredentialRevision: null, content: { t: 'plain', v: { token: 'test' } },
            metadata: { scopes: [], providerIdentity: { accountId: ref.accountId } },
        });
        await send('/v4/connect/qualified/credential/health', 'PATCH', {
            ref, expectedCredentialRevision: credentialRevision, expectedConfigurationRevision: null,
            health: { v: 1, status: 'needs_reauth', reconnectRequired: true, providerErrorCode: 'invalid_grant' },
        });
        const context = await restoreRigAccount(origin, account.id, { token });
        await getServerFeaturesSnapshot({ serverId: context.accountLifetime.scope.serverId, force: true });
        const query = resolveUsageWidgetQuery({ period: { relative: 'year' } }, {}, 'usage_projections', false)!.query;
        const entry = getUsageQueryResourceStore(context).getEntry({ hostRead: 'usage.query', input: projectNativeJsonValueForTransport({ queries: [query] }) });
        const begin = traffic.length;
        const release = entry.subscribe(() => {}, true);
        try {
            await expect.poll(() => entry.getSnapshot().value, { timeout: 20_000 }).toBeDefined();
            await expect.poll(() => entry.getSnapshot().pending, { timeout: 20_000 }).toBe('idle');
            const slice = decodeUsageQueryResource(entry.getSnapshot().value!).results[0]!;
            expect(slice.sources).toContainEqual(expect.objectContaining({
                source: 'quota', status: 'error', errorCode: 'connected_account_needs_reauth',
            }));
            expect(traffic.slice(begin).filter(row => row.path.startsWith('/v4/connect/qualified/provider-account-usage'))).toEqual([]);
        } finally { release(); }
    }, 30_000);
});
