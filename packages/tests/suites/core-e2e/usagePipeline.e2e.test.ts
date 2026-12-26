import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type {
  AgentSessionRuntimeEventV1,
  UsageAnalyticsBreakdownEntry,
  UsageAnalyticsQueryResponse,
  UsageEventIngestRequest,
  UsageObservationContext,
} from '@happier-dev/protocol';
import { UsageEventIngestRequestSchema } from '@happier-dev/protocol';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createNativeAgentSessionUsageObserver, type NativeAgentSessionUsagePublisher } from '../../../../apps/cli/src/agent/runtime/registry/engineRegistry/nativeAgentSession';
import { createUsageObservationPublisher, type UsageObservationPublishResult } from '../../../../apps/cli/src/usage/createUsageObservationPublisher';

import { createTestAuth } from '../../src/testkit/auth';
import { fetchJson } from '../../src/testkit/http';
import { startServerLight, type StartedServer } from '../../src/testkit/process/serverLight';
import { createSession } from '../../src/testkit/sessions';
import { createUserScopedSocketCollector } from '../../src/testkit/socketClient';
import { waitFor } from '../../src/testkit/timing';
import { writeUsageEvent } from '../../src/testkit/usageAnalytics';

type UsageQueryWithContext = UsageAnalyticsQueryResponse & {
  totals: UsageAnalyticsQueryResponse['totals'] & { context?: UsageObservationContext };
  breakdowns?: UsageAnalyticsQueryResponse['breakdowns'] & {
    provider?: Array<UsageAnalyticsBreakdownEntry & { context?: UsageObservationContext }>;
    model?: Array<UsageAnalyticsBreakdownEntry & { context?: UsageObservationContext }>;
    session?: Array<UsageAnalyticsBreakdownEntry & {
      latestContextUsedTokens?: number;
      latestContextWindowTokens?: number;
    }>;
  };
};

function event(params: Readonly<{
  sessionId: string;
  observedAt: number;
  agentId: string;
  source: string;
  scope: UsageEventIngestRequest['scope'];
  externalKey: string;
  total: number;
  context?: UsageObservationContext;
}>): UsageEventIngestRequest {
  return {
    sessionId: params.sessionId,
    observedAt: params.observedAt,
    agentId: params.agentId,
    backendMode: `${params.agentId}:test`,
    modelId: `${params.agentId}-model`,
    projectKey: 'usage-pipeline',
    workspaceId: 'usage-pipeline',
    machineId: null,
    source: params.source,
    scope: params.scope,
    externalKey: params.externalKey,
    turnId: params.externalKey,
    isCumulative: params.scope !== 'turn_delta',
    tokens: {
      input: params.total,
      output: 0,
      reasoning: 0,
      cacheRead: 0,
      cacheWrite: 0,
      total: params.total,
    },
    cost: {
      reportedUsd: params.total / 100,
      estimatedUsd: params.total / 200,
      currency: 'USD',
      costSource: 'provider_reported',
      billingContext: 'api_usage',
    },
    ...(params.context ? { context: params.context } : {}),
  };
}

async function queryUsage(params: Readonly<{
  server: StartedServer;
  token: string;
  sessionId: string;
  timeZoneOffsetMinutes: number;
  agentIds?: string[];
  modelIds?: string[];
}>): Promise<UsageQueryWithContext> {
  const response = await fetchJson<UsageQueryWithContext>(`${params.server.baseUrl}/v2/usage/query`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      granularity: 'day',
      timeZoneOffsetMinutes: params.timeZoneOffsetMinutes,
      costMode: 'reported',
      includeSeries: true,
      filters: {
        sessionIds: [params.sessionId],
        ...(params.agentIds ? { agentIds: params.agentIds } : {}),
        ...(params.modelIds ? { modelIds: params.modelIds } : {}),
      },
      breakdowns: ['agent', 'model', 'session'],
    }),
    timeoutMs: 15_000,
  });
  expect(response.status).toBe(200);
  return response.data;
}

describe('usage pipeline e2e', () => {
  let testDir: string | null = null;
  let server: StartedServer | null = null;

  beforeAll(async () => {
    testDir = await mkdtemp(join(tmpdir(), 'happier-usage-pipeline-'));
    server = await startServerLight({ testDir, dbProvider: 'sqlite' });
  });

  afterAll(async () => {
    await server?.stop().catch(() => undefined);
    if (testDir) await rm(testDir, { recursive: true, force: true });
  });

  it('resolves mixed scopes, timezone buckets, context, provider breakdowns, and Session-socket ingest', async () => {
    const startedServer = server;
    if (!startedServer) throw new Error('missing server');
    const auth = await createTestAuth(startedServer.baseUrl);
    const { sessionId } = await createSession(startedServer.baseUrl, auth.token);
    const now = Date.now();
    const utcBoundary = Date.UTC(2026, 6, 1, 23, 30);

    const providerAEvents = [
      event({ sessionId, observedAt: now - 6_000, agentId: 'provider-a', source: 'provider-a-native', scope: 'turn_delta', externalKey: 'a-delta-1', total: 10 }),
      event({ sessionId, observedAt: now - 5_000, agentId: 'provider-a', source: 'provider-a-native', scope: 'turn_delta', externalKey: 'a-delta-2', total: 20 }),
      event({ sessionId, observedAt: now - 4_000, agentId: 'provider-a', source: 'provider-a-native', scope: 'turn_delta', externalKey: 'a-delta-3', total: 30 }),
      event({ sessionId, observedAt: now - 3_000, agentId: 'provider-a', source: 'provider-a-native', scope: 'session_cumulative', externalKey: 'a-cumulative-1', total: 40 }),
      event({ sessionId, observedAt: now - 2_000, agentId: 'provider-a', source: 'provider-a-native', scope: 'session_cumulative', externalKey: 'a-cumulative-2', total: 70 }),
      event({
        sessionId,
        observedAt: now - 1_000,
        agentId: 'provider-a',
        source: 'provider-a-native',
        scope: 'session_final',
        externalKey: 'a-final-1',
        total: 90,
        context: { usedTokens: 45, windowTokens: 100 },
      }),
    ];
    const providerBEvents = [
      event({ sessionId, observedAt: utcBoundary, agentId: 'provider-b', source: 'provider-b-native', scope: 'turn_delta', externalKey: 'b-delta-1', total: 7 }),
      event({ sessionId, observedAt: utcBoundary + 60 * 60 * 1_000, agentId: 'provider-b', source: 'provider-b-native', scope: 'turn_delta', externalKey: 'b-delta-2', total: 8 }),
    ];
    const [socketEvent, ...httpEvents] = [...providerBEvents].reverse();
    for (const request of [...providerAEvents, ...httpEvents.reverse()]) {
      await writeUsageEvent({ baseUrl: startedServer.baseUrl, token: auth.token, request });
    }

    // The same v2 event also travels as one acknowledged socket emit, through the same ingest owner.
    const socket = createUserScopedSocketCollector(startedServer.baseUrl, auth.token);
    try {
      socket.connect();
      await waitFor(() => socket.isConnected(), { timeoutMs: 20_000 });
      const ack = await socket.emitWithAck<{ success?: boolean }>('usage-event', socketEvent);
      expect(ack.success).toBe(true);
    } finally {
      socket.close();
    }

    const utc = await queryUsage({ server: startedServer, token: auth.token, sessionId, timeZoneOffsetMinutes: 0 });
    const providerAUtc = await queryUsage({
      server: startedServer,
      token: auth.token,
      sessionId,
      timeZoneOffsetMinutes: 0,
      agentIds: ['provider-a'],
    });
    const providerBUtc = await queryUsage({
      server: startedServer,
      token: auth.token,
      sessionId,
      timeZoneOffsetMinutes: 0,
      agentIds: ['provider-b'],
    });
    const providerBPlusTwo = await queryUsage({
      server: startedServer,
      token: auth.token,
      sessionId,
      timeZoneOffsetMinutes: 120,
      agentIds: ['provider-b'],
    });

    // The first checkpoint is smaller than the observed turns. The owner retains those
    // turns with ambiguous coverage, then reconciles later increases from that checkpoint.
    expect(providerAUtc.coverage?.reasons).toContain('ambiguous_overlap');
    const providerATotal = providerAUtc.totals.tokens.total;
    const providerBTotal = providerBUtc.totals.tokens.total;
    expect(providerATotal).not.toBeNull();
    expect(providerBTotal).not.toBeNull();
    const mixedTotal = providerATotal! + providerBTotal!;
    expect(utc.totals.tokens.total).toBe(mixedTotal);
    // The first cumulative checkpoint repeats tokens already counted by the turns.
    expect(providerAUtc.totals.eventCount).toBe(5);
    expect(providerBUtc.totals.eventCount).toBe(2);
    expect(utc.totals.eventCount).toBe(7);
    expect(utc.totals.context).toEqual({ usedTokens: 45, windowTokens: 100 });
    expect(utc.breakdowns?.agent?.map((row) => [row.key, row.tokens.total])).toEqual([
      ['provider-a', providerATotal],
      ['provider-b', providerBTotal],
    ]);
    expect(utc.breakdowns?.agent?.[0]?.context).toEqual({ usedTokens: 45, windowTokens: 100 });
    expect(utc.breakdowns?.session?.[0]).toMatchObject({
      key: sessionId,
      latestContextUsedTokens: 45,
      latestContextWindowTokens: 100,
    });

    expect(providerBUtc.series?.map((bucket) => bucket.tokens.total)).toEqual([7, 8]);
    expect(providerBPlusTwo.series?.map((bucket) => bucket.tokens.total)).toEqual([15]);
    const sumSeriesTokens = (series: typeof utc.series) => series?.reduce((sum, bucket) => {
      assert(bucket.tokens.total !== null, 'Expected a token total for each bucket');
      return sum + bucket.tokens.total;
    }, 0);
    expect(sumSeriesTokens(utc.series)).toBe(mixedTotal);
    expect(sumSeriesTokens(providerBUtc.series)).toBe(15);
    expect(sumSeriesTokens(providerBPlusTwo.series)).toBe(15);
    expect(providerBUtc.series?.map((bucket) => bucket.bucketStartMs)).not.toEqual(
      providerBPlusTwo.series?.map((bucket) => bucket.bucketStartMs),
    );
  }, 180_000);

  it('preserves rich native Agent usage through canonical ingest, precedence, and replay dedupe', async () => {
    const startedServer = server;
    if (!startedServer) throw new Error('missing server');
    const auth = await createTestAuth(startedServer.baseUrl);
    const { sessionId } = await createSession(startedServer.baseUrl, auth.token);
    const now = Date.now();
    const capturedRequests: UsageEventIngestRequest[] = [];
    const pendingPublishes: Array<Promise<UsageObservationPublishResult>> = [];
    const mappedObservations: Array<Parameters<NativeAgentSessionUsagePublisher['publish']>[0]> = [];

    const publisher = createUsageObservationPublisher({
      token: auth.token,
      apiServerUrl: startedServer.baseUrl,
      // No Session socket in this harness: the publisher uses the v2 HTTP ingest route.
      emitUsageEvent: () => null,
      postJson: async ({ serverUrl, token, path, body }) => {
        const request = UsageEventIngestRequestSchema.parse(body);
        capturedRequests.push(request);
        const response = await fetchJson(`${serverUrl}${path}`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(request),
          timeoutMs: 15_000,
        });
        expect(response.status).toBe(200);
        return { ok: true } as const;
      },
    });

    const attachUsageObserver = () => createNativeAgentSessionUsageObserver({
      provider: 'native-agent',
      publish(input) {
        mappedObservations.push(input);
        const pending = publisher.publish({ ...input, sessionId });
        pendingPublishes.push(pending);
        return pending;
      },
    }, () => true);

    const richFinal = {
      sequence: 8,
      sessionId,
      emittedAtMs: now - 2_000,
      kind: 'usage-observed',
      observationId: 'native-final-1',
      turnId: 'turn-final',
      source: 'native-rich',
      scope: 'session_final',
      modelId: 'model-a',
      tokens: {
        input: 30,
        output: 20,
        reasoning: 10,
        cacheRead: 5,
        cacheWrite: 5,
        total: 70,
      },
      cost: {
        reportedUsd: 7,
        estimatedUsd: 8,
        invoiceUsd: 9,
        effectiveUsd: 7,
        currency: 'USD',
        costSource: 'provider_reported',
        billingContext: 'api_usage',
        breakdown: { inputUsd: 3, outputUsd: 4 },
      },
      context: {
        v: 1,
        modelId: 'model-a',
        usedTokens: 60,
        windowTokens: 100,
        totalProcessedTokens: 70,
        baselineTokens: 10,
        isAutoCompactEnabled: true,
        categories: [{ key: 'prompt', label: 'Prompt', tokens: 60 }],
        observedAtMs: now - 2_000,
        source: 'provider_turn',
      },
    } as const satisfies AgentSessionRuntimeEventV1;

    const observeUsage = attachUsageObserver();
    for (const nativeEvent of [
      {
        sequence: 2,
        sessionId,
        emittedAtMs: now - 4_000,
        kind: 'usage-observed',
        observationId: 'native-delta-1',
        turnId: 'turn-delta',
        source: 'native-rich',
        scope: 'turn_delta',
        modelId: 'model-a',
        tokens: { input: 4, output: 3, reasoning: 1, cacheRead: 1, cacheWrite: 1, total: 10 },
        cost: {
          reportedUsd: 0,
          estimatedUsd: 0,
          currency: 'USD',
          costSource: 'provider_reported',
          billingContext: 'api_usage',
        },
      },
      {
        sequence: 5,
        sessionId,
        emittedAtMs: now - 3_000,
        kind: 'usage-observed',
        observationId: 'native-cumulative-1',
        turnId: 'turn-cumulative',
        source: 'native-rich',
        scope: 'session_cumulative',
        modelId: 'model-a',
        tokens: { input: 20, output: 15, reasoning: 5, cacheRead: 5, cacheWrite: 5, total: 50 },
        cost: {
          reportedUsd: 0,
          estimatedUsd: 0,
          currency: 'USD',
          costSource: 'provider_reported',
          billingContext: 'api_usage',
        },
      },
      richFinal,
      {
        sequence: 11,
        sessionId,
        emittedAtMs: now - 500,
        kind: 'usage-observed',
        observationId: 'native-model-b-delta-1',
        turnId: 'turn-b',
        source: 'native-rich',
        scope: 'turn_delta',
        modelId: 'model-b',
        tokens: { input: 3, output: 2, reasoning: 1, cacheRead: 1, cacheWrite: 0, total: 7 },
        cost: {
          reportedUsd: 0,
          estimatedUsd: 0,
          currency: 'USD',
          costSource: 'provider_reported',
          billingContext: 'api_usage',
        },
      },
    ] as const satisfies readonly AgentSessionRuntimeEventV1[]) {
      observeUsage(nativeEvent);
    }

    const observeReplay = attachUsageObserver();
    observeReplay({ ...richFinal, sequence: 2 });

    await waitFor(() => mappedObservations.length === 5, { timeoutMs: 20_000 });
    await expect(Promise.all(pendingPublishes)).resolves.toEqual(Array(5).fill({ status: 'sent', transport: 'http' }));
    await waitFor(() => capturedRequests.length === 5, { timeoutMs: 20_000 });
    const mappedFinal = mappedObservations.find((entry) => entry.externalKey === 'native-final-1');
    expect(mappedFinal).toMatchObject({
      observedAt: now - 2_000,
      turnId: 'turn-final',
      externalKey: 'native-final-1',
      observation: {
        provider: 'native-agent',
        source: 'native-rich',
        scope: 'session_final',
        key: null,
        modelId: 'model-a',
        tokens: richFinal.tokens,
        cost: richFinal.cost,
        contextUsedTokens: 60,
        contextWindowTokens: 100,
        contextSnapshot: richFinal.context,
      },
    });
    expect(capturedRequests.filter((request) => request.externalKey === 'native-final-1')).toHaveLength(2);
    expect(capturedRequests.find((request) => request.externalKey === 'native-final-1')).toMatchObject({
      turnId: 'turn-final',
      modelId: 'model-a',
      tokens: richFinal.tokens,
      cost: richFinal.cost,
      context: { usedTokens: 60, windowTokens: 100 },
    });

    const query = await queryUsage({
      server: startedServer,
      token: auth.token,
      sessionId,
      timeZoneOffsetMinutes: 0,
      agentIds: ['native-agent'],
    });
    const modelBQuery = await queryUsage({
      server: startedServer,
      token: auth.token,
      sessionId,
      timeZoneOffsetMinutes: 0,
      agentIds: ['native-agent'],
      modelIds: ['model-b'],
    });
    expect(query.totals.eventCount).toBe(4);
    // The final covers earlier usage. The subsequent model-b turn adds its own tokens.
    expect(query.totals.tokens).toEqual({
      input: 33,
      output: 22,
      reasoning: 11,
      cacheRead: 6,
      cacheWrite: 5,
      total: 77,
    });
    expect(query.totals.cost).toMatchObject({
      reportedUsd: 7,
      estimatedUsd: 8,
      invoiceUsd: 9,
      effectiveUsd: 7,
      currency: 'USD',
      breakdown: { inputUsd: 3, outputUsd: 4 },
    });
    expect(query.totals.context).toEqual({ usedTokens: 60, windowTokens: 100 });
    expect(query.breakdowns?.model?.map((row) => [row.key, row.tokens.total] as const)
      .sort(([left], [right]) => left.localeCompare(right))).toEqual([
      ['model-a', 10],
      ['model-b', 7],
      ['unknown', 60],
    ]);
    expect(modelBQuery.totals.tokens.total).toBe(7);
  }, 180_000);
});
