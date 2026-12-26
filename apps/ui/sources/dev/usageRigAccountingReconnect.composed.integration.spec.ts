import 'fake-indexeddb/auto';
import { it, expect, onTestFinished, vi } from 'vitest';
import type { Duplex } from 'node:stream';
import { setImmediate as nextTask } from 'node:timers/promises';
import type { Server as SocketIoServer } from 'socket.io';
import { getUsageQueryKey, normalizeUsageQuery } from '@happier-dev/protocol/inputs/usageQuery';
import { projectNativeJsonValueForTransport } from '@happier-dev/protocol/json/strictJsonValue';
import { UsageAnalyticsQueryBatchRequestSchema, UsageAnalyticsQueryBatchResponseSchema, UsageEventIngestRequestSchema } from '@happier-dev/protocol/usage/usageAnalyticsContracts';
import { accountRoutes } from '../../../server/sources/app/api/routes/account/accountRoutes';
import { registerAuthPingRoute } from '../../../server/sources/app/api/routes/auth/registerAuthPingRoute';
import { changesRoutes } from '../../../server/sources/app/api/routes/changes/changesRoutes';
import { featuresRoutes } from '../../../server/sources/app/api/routes/features/featuresRoutes';
import { kvRoutes } from '../../../server/sources/app/api/routes/kv/kvRoutes';
import { sessionPendingRoutes } from '../../../server/sources/app/api/routes/session/pendingRoutes';
import { registerSessionListingRoutes } from '../../../server/sources/app/api/routes/session/registerSessionListingRoutes';
import { registerSessionOrganizationRoutes } from '../../../server/sources/app/api/routes/session/registerSessionOrganizationRoutes';
import { createAuthenticatedTestApp } from '../../../server/sources/app/api/testkit/sqliteFastify';
import { enableMonitoring } from '../../../server/sources/app/api/utils/enableMonitoring';
import { db } from '../../../server/sources/storage/db';
import { createAccountTokenForTests, createLightSqliteHarness } from '../../../server/sources/testkit/lightSqliteHarness';
import { installLocalStorageMock } from '../auth/storage/tokenStorage.web.testHelpers';
import { buildUsageWidgetQueryPlan, resolveUsageWidgetQuery } from '../components/settings/usage/widgets/usageWidgetBatch';
import { buildUsageAnalyticsViewModel, USAGE_MODEL_MIX_OTHER_KEY } from '../sync/api/account/usageAnalytics';
import { captureUiUsageQueryAccountContext, decodeUsageQueryResource, getUsageQueryResourceStore, readUiUsageQueryBatch } from '../sync/api/account/usageQueryResource';
import { getServerFeaturesSnapshot } from '../sync/api/capabilities/serverFeaturesClient';
import { subscribeHomeAccountChange } from '../sync/runtime/orchestration/homeAccountChange';
import { buildUsageRigPresetPlans } from './testkit/fixtures/usageRigPresets';
import { USAGE_RIG_DAY } from './testkit/fixtures/usageRigAccounting';
import { allowRealServerSocketBoundary, restoreServerAccountForTest } from './testkit/harness/serverAccountConnectionHarness';
import { createDeferred } from './testkit/hooks/createDeferred';

vi.mock('react-native', async () => (await import('./testkit/mocks/reactNative')).createReactNativeWebMock());

it.each([
    { title: 'preserves accounted model groups and Other across a real Home reconnection without acquiring accounting again', duringGap: false, duringReconnect: false },
    { title: 'includes an accounting write committed before the initial cursor and socket in the first retained read', duringGap: true, duringReconnect: false },
    { title: 'refreshes mounted accounting after ingestion while the Home socket is offline', duringGap: false, duringReconnect: true },
])('$title', async ({ duringGap, duringReconnect }) => {
    const webStorage = installLocalStorageMock();
    onTestFinished(webStorage.restore);
    const harness = await createLightSqliteHarness({ tempDirPrefix: 'happier-usage-rig-reconnect-', initAuth: true, initEncrypt: true,
        env: { AUTH_REQUIRED_LOGIN_PROVIDERS: '', HAPPIER_USAGE_MODEL_PRICE_FETCH_ENABLED: 'false' } });
    const app = createAuthenticatedTestApp({ authentication: 'real' });
    let closeSocket: (() => Promise<void>) | undefined;
    try {
        enableMonitoring(app);
        registerAuthPingRoute(app);
        accountRoutes(app);
        sessionPendingRoutes(app);
        registerSessionListingRoutes(app);
        registerSessionOrganizationRoutes(app);
        changesRoutes(app);
        featuresRoutes(app);
        kvRoutes(app);
        const transports = new Set<Duplex>();
        app.server.on('upgrade', (request, socket) => {
            if (!request.url?.startsWith('/v1/updates/')) return;
            transports.add(socket);
            socket.once('close', () => transports.delete(socket));
        });
        const { startSocket } = await import('../../../server/sources/app/api/socket');
        closeSocket = startSocket(app);
        const socketAdmission = createDeferred<void>();
        let heldSocket = false;
        if (duringGap) {
            // startSocket assigns the real Socket.IO server to the presence port.
            const socketServer = app.machineDaemonPresence as SocketIoServer;
            socketServer.engine.use((_request, _response, next) => {
                heldSocket = true;
                void socketAdmission.promise.then(() => next());
            });
            onTestFinished(() => socketAdmission.resolve());
        }
        const recoverSocket = createDeferred<void>();
        let holdReconnect = false;
        if (duringReconnect) {
            (app.machineDaemonPresence as SocketIoServer).engine.use((_request, _response, next) => {
                if (holdReconnect) void recoverSocket.promise.then(() => next());
                else next();
            });
            onTestFinished(() => recoverSocket.resolve());
        }
        const origin = await app.listen({ host: '127.0.0.1', port: 0 });
        const allowSocket = allowRealServerSocketBoundary(origin);
        try {
            const account = await db.account.create({ data: { publicKey: null, encryptionMode: 'plain' }, select: { id: true } });
            const now = Date.now();
            const session = await db.session.create({ data: { accountId: account.id, tag: 'usage-rig-reconnect',
                encryptionMode: 'plain', metadata: '{}', createdAt: new Date(now - 3 * USAGE_RIG_DAY) }, select: { id: true } });
            await db.usageEvent.createMany({ data: Array.from({ length: duringGap ? 1 : 6 }, (_, index) => {
                const tokens = (index + 1) * 10;
                return { accountId: account.id, sessionId: session.id, observedAt: new Date(now - (1 + index % 2) * USAGE_RIG_DAY),
                    externalKey: `rig-reconnect-${index}`, agentId: 'codex', modelId: `rig-model-${index}`, source: 'codex_app_server',
                    scope: 'turn_delta', inputTokens: tokens, outputTokens: 0, reasoningTokens: 0, cacheReadTokens: 0,
                    cacheWriteTokens: 0, totalTokens: tokens, estimatedCostUsd: tokens / 100, costSource: 'pricing_estimate', currency: 'USD',
                    metadata: { usageAccounting: { path: 'runtime', status: 'available', historyComplete: true } } };
            }) });
            const credentials = { token: await createAccountTokenForTests(account.id, { kind: 'account', authority: 'present_user' }) };
            const coldCursor = createDeferred<void>();
            onTestFinished(() => coldCursor.resolve());
            let heldCursor = false;
            let cursorAnchored = false;
            const accountingRequests: Array<{ issuedAt: number; queries: number; detail: number;
                ranges: Array<{ startMs?: number; endMs?: number }>; sessions: number; cursorAnchored: boolean;
                status?: number; aborted?: boolean; modelTotals?: number[] }> = [];
            const accountingReplies: Promise<void>[] = [];
            const home = await restoreServerAccountForTest({ serverUrl: origin, credentials, requestOwnsReachabilityProbes: true,
                request(input, init) {
                    const path = new URL(String(input)).pathname;
                    if (path === '/v2/cursor' && !heldCursor) {
                        heldCursor = true;
                        return coldCursor.promise.then(async () => {
                            const response = await fetch(input, init);
                            cursorAnchored = response.ok;
                            return response;
                        });
                    }
                    if (path === '/v2/usage/query-batch' && typeof init?.body === 'string') {
                        const body = UsageAnalyticsQueryBatchRequestSchema.parse(JSON.parse(init.body));
                        const observation: typeof accountingRequests[number] = { issuedAt: Date.now(), queries: body.queries.length, detail: body.contributionQueries?.length ?? 0,
                            ranges: body.queries.map(query => query.dateRange ?? {}),
                            sessions: body.queries.reduce((count, query) => count + (query.filters?.sessionIds?.length ?? 0), 0), cursorAnchored };
                        accountingRequests.push(observation);
                        return fetch(input, init).then(response => {
                            observation.status = response.status;
                            if (duringGap && response.ok) {
                                accountingReplies.push(response.clone().text().then(text => {
                                    observation.modelTotals = text.trim().split('\n').flatMap(line =>
                                        UsageAnalyticsQueryBatchResponseSchema.parse(JSON.parse(line)).results.flatMap(result =>
                                            'value' in result && result.value.modelTimeline?.length ? [result.value.totals.tokens.total] : []));
                                }));
                            }
                            return response;
                        }, error => {
                            observation.aborted = init.signal?.aborted;
                            throw error;
                        });
                    }
                    return fetch(input, init);
                } });
            try {
                await expect.poll(() => captureUiUsageQueryAccountContext(credentials)?.accountLifetime.scope.accountId,
                    { timeout: 20_000 }).toBe(account.id);
                const context = captureUiUsageQueryAccountContext(credentials)!;
                const { serverId } = context.accountLifetime.scope;
                await getServerFeaturesSnapshot({ serverId, force: true });
                const preset = buildUsageRigPresetPlans(context.accountLifetime.scope, '7days', 'estimated')
                    .find(row => row.id === (duringGap ? 'overview' : 'usage'))!;
                const modelFlow = resolveUsageWidgetQuery(preset.inventory, { breakdown: ['model'] }, 'usage_flow', false)!;
                const widgets = new Map(preset.plan.widgets).set('rig-model-flow', modelFlow);
                const { input } = buildUsageWidgetQueryPlan(context.accountLifetime.scope, widgets, preset.inventory);
                expect(input).not.toBeNull();
                const entry = getUsageQueryResourceStore(context).getEntry({ hostRead: 'usage.query', input: projectNativeJsonValueForTransport(input!) });
                const beforeCold = accountingRequests.length;
                const coldEvents: Array<{ receivedAt: number; source?: string; changesCatchUp?: true; firstConnect?: true }> = [];
                const stopColdEvents = subscribeHomeAccountChange(({ source, changesCatchUp, firstConnect }) => {
                    coldEvents.push({ receivedAt: Date.now(), source, changesCatchUp, firstConnect });
                }, { serverIds: [serverId], reconnect: { readNotCurrent: () => true } });
                const release = entry.subscribe(() => {}, true);
                try {
                    await expect.poll(() => heldCursor && entry.getSnapshot().pending !== 'idle', { timeout: 20_000 }).toBe(true);
                    await nextTask();
                    expect(accountingRequests).toHaveLength(beforeCold);
                    const beforeAnchor = entry.getSnapshot().value;
                    expect(beforeAnchor && decodeUsageQueryResource(beforeAnchor).results.some(row => row.accounting)).toBeFalsy();
                    const { apiSocket } = await import('../sync/api/session/apiSocket');
                    const settledTokens = () => {
                        const snapshot = entry.getSnapshot();
                        return snapshot.pending === 'idle' && snapshot.value
                            ? decodeUsageQueryResource(snapshot.value).results.find(row => row.key === modelFlow.key)?.accounting?.totals.tokens.total
                            : undefined;
                    };
                    if (duringGap) {
                        await expect.poll(() => heldSocket, { timeout: 20_000 }).toBe(true);
                        expect(apiSocket.getSocketId()).toBeFalsy();
                        const abandoned = new AbortController();
                        const reason = new Error('Withdrawn accounting demand');
                        const withdrawn = expect(readUiUsageQueryBatch(context, input!, abandoned.signal)).rejects.toBe(reason);
                        await nextTask();
                        abandoned.abort(reason);
                        await withdrawn;
                        expect(accountingRequests).toHaveLength(beforeCold);
                        const observedAt = Date.now();
                        const ingest = await fetch(new URL('/v2/usage-events', origin), {
                            method: 'POST', headers: { Authorization: `Bearer ${credentials.token}`, 'Content-Type': 'application/json' },
                            body: JSON.stringify(UsageEventIngestRequestSchema.parse({ sessionId: session.id, observedAt,
                                agentId: 'codex', modelId: 'rig-model-0', source: 'codex_app_server', scope: 'turn_delta', isCumulative: false,
                                externalKey: 'usage-rig-pre-anchor-write', tokens: { input: 5, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0, total: 5 },
                                cost: { reportedUsd: null, estimatedUsd: 0.05, currency: 'USD', costSource: 'pricing_estimate' },
                            })),
                        });
                        expect(ingest.status).toBe(200);
                        await ingest.json();
                        expect(accountingRequests).toHaveLength(beforeCold);
                        coldCursor.resolve();
                        socketAdmission.resolve();
                        await expect.poll(() => apiSocket.getSocketId(), { timeout: 20_000 }).toBeTruthy();
                        await expect.poll(() => typeof settledTokens(), { timeout: 20_000 }).toBe('number');
                        await Promise.all(accountingReplies);
                        const overviewTokens = decodeUsageQueryResource(entry.getSnapshot().value!).results
                            .find(row => row.key === getUsageQueryKey(preset.inventory))?.accounting?.totals.tokens.total;
                        console.info(JSON.stringify({ kind: 'usage-accounting-initial-gap', seeded: 10, committed: 15, shown: settledTokens(), observedAt,
                            overviewTokens, accountingRequests: accountingRequests.slice(beforeCold), coldEvents }));
                        expect(settledTokens()).toBe(15);
                        expect(overviewTokens).toBe(15);
                        expect(accountingRequests.slice(beforeCold)).toEqual([expect.objectContaining({ cursorAnchored: true, status: 200 })]);
                        expect(accountingRequests[beforeCold]?.ranges.some(({ startMs, endMs }) =>
                            startMs !== undefined && endMs !== undefined && startMs <= observedAt && observedAt < endMs)).toBe(true);
                        return;
                    }
                    coldCursor.resolve();
                    await expect.poll(() => ({ pending: entry.getSnapshot().pending, showedValue: !!entry.getSnapshot().value }),
                        { timeout: 20_000 }).toEqual({ pending: 'idle', showedValue: true });
                    stopColdEvents();
                    const retained = entry.getSnapshot().value;
                    expect(retained).toBeDefined();
                    const accounting = decodeUsageQueryResource(retained!).results.find(row => row.key === modelFlow.key)?.accounting;
                    expect(accounting?.totals).toMatchObject({ eventCount: 6, tokens: { total: 210 } });
                    const { modelMix } = buildUsageAnalyticsViewModel(accounting!, { period: 'all', metric: 'tokens', focus: null, costMode: 'estimated' }, 0);
                    expect(modelMix.keys.map(({ key, totalTokens }) => ({ key, totalTokens }))).toEqual([
                        { key: 'rig-model-5', totalTokens: 60 }, { key: 'rig-model-4', totalTokens: 50 }, { key: 'rig-model-3', totalTokens: 40 },
                        { key: 'rig-model-2', totalTokens: 30 }, { key: 'rig-model-1', totalTokens: 20 }, { key: USAGE_MODEL_MIX_OTHER_KEY, totalTokens: 10 },
                    ]);
                    for (const bucket of modelMix.buckets) expect(bucket.tokens.reduce<number>((sum, tokens) => sum + (tokens ?? 0), 0)).toBe(bucket.total);
                    expect(modelMix.total).toBe(210);
                    expect.soft(accountingRequests.slice(beforeCold), 'cold accounting acquisitions').toHaveLength(1);
                    expect(accountingRequests[beforeCold]?.cursorAnchored).toBe(true);
                    const ranges = accountingRequests[beforeCold]!.ranges;
                    const current = ranges.find(range => range.startMs !== undefined && range.endMs !== undefined
                        && ranges.some(candidate => candidate.endMs === range.startMs));
                    const comparison = ranges.find(range => range.endMs === current?.startMs);
                    expect(current).toBeDefined();
                    expect(comparison).toEqual({ startMs: 2 * current!.startMs! - current!.endMs!, endMs: current!.startMs });

                    await expect.poll(() => transports.size).toBeGreaterThan(0);
                    const initialSocketId = apiSocket.getSocketId();
                    expect(initialSocketId).toBeTruthy();
                    let reconnectObserved = false;
                    const observe = subscribeHomeAccountChange(event => {
                        if (event.source === 'connected' && event.changesCatchUp) reconnectObserved = true;
                    }, { serverIds: [serverId], reconnect: 'refresh' });
                    const beforeReconnect = accountingRequests.length;
                    try {
                        holdReconnect = duringReconnect;
                        for (const socket of transports) socket.destroy();
                        if (duringReconnect) {
                            await expect.poll(() => apiSocket.getSocketId()).toBeFalsy();
                            const observedAt = now - USAGE_RIG_DAY + 1_000;
                            const ingest = await fetch(new URL('/v2/usage-events', origin), {
                                method: 'POST', headers: { Authorization: `Bearer ${credentials.token}`, 'Content-Type': 'application/json' },
                                body: JSON.stringify(UsageEventIngestRequestSchema.parse({
                                    sessionId: session.id, observedAt, agentId: 'codex', source: 'codex-native',
                                    scope: 'turn_delta', isCumulative: false, externalKey: 'usage-rig-offline-write',
                                    tokens: { input: 7, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0, total: 7 },
                                    cost: { reportedUsd: 0.01, estimatedUsd: null, invoiceUsd: null, currency: 'USD' },
                                })),
                            });
                            expect(ingest.status).toBe(200);
                            expect(await ingest.json()).toMatchObject({ success: true });
                            expect(settledTokens()).toBe(210);
                            recoverSocket.resolve();
                        }
                        await expect.poll(() => reconnectObserved, { timeout: 20_000 }).toBe(true);
                        expect(apiSocket.getSocketId()).toBeTruthy();
                        expect(apiSocket.getSocketId()).not.toBe(initialSocketId);
                        if (duringReconnect) {
                            await expect.poll(settledTokens, { timeout: 20_000 }).toBe(217);
                            expect(accountingRequests.length - beforeReconnect).toBe(1);
                            return;
                        }
                        await nextTask();
                        expect(entry.getSnapshot().pending).toBe('idle');
                        expect(entry.getSnapshot().value).toBe(retained);
                        expect(accountingRequests.length - beforeReconnect).toBe(0);
                        console.info(JSON.stringify({ kind: 'usage-accounting-reconnect', startupAccountingRequests: accountingRequests.slice(0, beforeCold),
                            coldAccountingRequests: accountingRequests.slice(beforeCold, beforeReconnect), coldEvents,
                            reconnectAccountingRequests: accountingRequests.length - beforeReconnect, events: 6, tokens: modelMix.total,
                            namedSeries: modelMix.keys.length - 1, otherTokens: modelMix.keys.at(-1)?.totalTokens }));
                    } finally { observe(); }

                    const missingQuery = normalizeUsageQuery({ ...preset!.inventory, session: 'missing-usage-rig-session' });
                    const refused = getUsageQueryResourceStore(context).getEntry({ hostRead: 'usage.query',
                        input: projectNativeJsonValueForTransport({ queries: [missingQuery] }) });
                    const releaseRefusal = refused.subscribe(() => {}, false);
                    try {
                        const beforeRefusal = accountingRequests.length;
                        await refused.refresh();
                        const snapshot = refused.getSnapshot();
                        expect(snapshot.pending).toBe('idle');
                        expect(snapshot.value).toBeDefined();
                        const [slice] = decodeUsageQueryResource(snapshot.value!).results;
                        expect(slice?.sources).toContainEqual({ source: 'accounting', status: 'error', errorCode: 'denied' });
                        expect(slice?.accounting).toBeUndefined();
                        expect(accountingRequests.length - beforeRefusal).toBe(1);
                        console.info(JSON.stringify({ kind: 'usage-accounting-refusal', code: 'denied', accountingRequests: accountingRequests.length - beforeRefusal }));
                    } finally { releaseRefusal(); }
                } finally { coldCursor.resolve(); socketAdmission.resolve(); stopColdEvents(); release(); }
            } finally { await home.dispose(); }
        } finally { allowSocket.dispose(); }
    } finally {
        try { await closeSocket?.(); }
        finally { try { await app.close(); } finally { await harness.close(); } }
    }
}, 120_000);
