import { appendFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import { encodePlainMachineStoredContent, MACHINE_PLAIN_DATA_KEY_MARKER } from '@happier-dev/protocol';
import { createUsageSourceActionPort } from '@happier-dev/protocol/actions/executor/usageSourceActions';
import {
  buildAccountStoredContentCompatibilityHttpHeadersV1,
  CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION,
} from '@happier-dev/protocol/clientCompatibility/accountStoredContentCompatibilityV1';
import {
  USAGE_NATIVE_EVENT_INGEST_BATCH_PATH,
  UsageAnalyticsQueryResponseSchema,
  UsageEventIngestRequestSchema,
  UsageNativeEventIngestBatchRequestSchema,
  UsageNativeEventIngestBatchResponseSchema,
} from '@happier-dev/protocol/usage/usageAnalyticsContracts';
import {
  USAGE_SOURCE_CONSENT_SET_ACTION_ID, USAGE_SOURCE_DISCOVER_ACTION_ID, USAGE_SOURCE_GET_ACTION_ID, USAGE_SOURCE_STOP_ACTION_ID,
} from '@happier-dev/protocol/usage/usageSourcesActionIdsV1';
import { expect, it, vi } from 'vitest';

import { registerMachineUsageSourceRpcHandlers } from '../../../../apps/cli/src/api/machine/rpcHandlers.usageSources';
import type { RpcHandlerMap } from '../../../../apps/cli/src/api/rpc/types';
import { readAccountIdFromToken } from '../../../../apps/cli/src/cloud/decodeJwtPayload';
import { readOrCreateDeviceLocalSecretStorage } from '../../../../apps/cli/src/daemon/deviceLocalSecretStorage';
import { ExecutionBudgetRegistry } from '../../../../apps/cli/src/daemon/executionBudget/ExecutionBudgetRegistry';
import { createExternalSessionsInvocationFixture } from '../../../../apps/cli/src/testkit/backends/externalSessionFixtures';
import { createNativeUsageCaptureStoreFixture } from '../../../../apps/cli/src/usage/collector/nativeUsageCaptureStore.testkit';
import { createNativeUsageCollector, type NativeUsageSourceDescriptor } from '../../../../apps/cli/src/usage/collector/nativeUsageCollector';
import { createUsageObservationPublisher } from '../../../../apps/cli/src/usage/createUsageObservationPublisher';
import { CODEX_NATIVE_ACCOUNTING_SOURCE, readCodexNativeAccounting } from '../../../plugins/codex/src/agent/usage/nativeAccounting';
import { createTestAuth } from '../../src/testkit/auth';
import { fetchJson } from '../../src/testkit/http';
import { createMachineInstallationIdentityFixture, registerMachineIdentity } from '../../src/testkit/machineIdentity';
import { createUserScopedSocketCollector } from '../../src/testkit/socketClient';
import { startServerLight } from '../../src/testkit/process/serverLight';

it('keeps refused records waiting through a failed checkpoint and settles Home coverage after reconnect and mixed HTTP 413 fallback', async () => {
  const testDir = await mkdtemp(join(tmpdir(), 'happier-native-coverage-'));
  let server: Awaited<ReturnType<typeof startServerLight>> | undefined;
  let collector: ReturnType<typeof createNativeUsageCollector> | undefined;
  let page: ReturnType<typeof createUserScopedSocketCollector> | undefined;
  try {
    server = await startServerLight({ testDir, dbProvider: 'sqlite', extraEnv: {
      HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional',
      HAPPIER_FEATURE_ENCRYPTION__DEFAULT_ACCOUNT_MODE: 'plain',
    } });
    const { baseUrl } = server;
    const { token } = await createTestAuth(baseUrl, { allowPlain: true });
    const accountId = readAccountIdFromToken(token);
    if (!accountId) throw new Error('Disposable Account was missing from its bearer');
    const installation = createMachineInstallationIdentityFixture();
    const compatibilityHeaders = buildAccountStoredContentCompatibilityHttpHeadersV1(CURRENT_ACCOUNT_STORED_CONTENT_COMPATIBILITY_DECLARATION);
    const machine = await registerMachineIdentity({ baseUrl, token, installation, compatibilityHeaders,
      metadata: encodePlainMachineStoredContent({ host: 'coverage-fixture' }), dataEncryptionKey: MACHINE_PLAIN_DATA_KEY_MARKER });
    expect(machine.status).toBe(200);
    const authority = { accountId, machineId: machine.machineId, serverId: 'native-coverage-e2e' };
    const request = (path: string, body: unknown) => fetchJson<unknown>(baseUrl + path, { method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...compatibilityHeaders },
      body: JSON.stringify(body), timeoutMs: 15_000 });

    const root = join(testDir, 'codex');
    const sessions = join(root, 'sessions');
    await mkdir(sessions, { recursive: true });
    const first = Date.now() - 3_600_000;
    const records = [12, 13, 14, 15, 16].map((total, index) => ({
      type: 'token_usage_record', timestamp: new Date(first + index * 1000).toISOString(),
      payload: { thread_id: 'checkpoint-thread', response_id: `paid-${index}`, model: 'gpt-5.4',
        usage: { input_tokens: total - 1, output_tokens: 1, total_tokens: total } },
    }));
    const nativePath = join(sessions, 'rollout-checkpoint.jsonl');
    await writeFile(nativePath, records.map(record => JSON.stringify(record) + '\n').join(''));

    const descriptor = { sourceKey: root, agent: { pluginId: 'happier.agent.codex', localId: 'codex' },
      source: { kind: 'codexHome', home: 'user', homePath: root } as const, root, supported: true,
      accountingSources: [CODEX_NATIVE_ACCOUNTING_SOURCE] } satisfies NativeUsageSourceDescriptor;
    const storage = await readOrCreateDeviceLocalSecretStorage({ path: join(root, 'device.key') });
    const openStore = () => createNativeUsageCaptureStoreFixture({ path: join(root, 'capture.sealed'), authority, storage });
    const store = openStore();
    const acceptedRows: Array<{ requestSize: number; accepted: number; reason?: number }> = [];
    const completionAttempts: number[] = [];
    const reportedSequences: number[] = [];
    const singletonRows: string[] = [];
    let mixedBodyLimit: number | undefined;
    let mixedFallbackSequence: number | undefined;
    let testMixed413 = false;
    let rejectedMixedRequests = 0;
    let admitSuffix = false;
    let loseCompletion = true;
    let failedWrites = 0;
    let writes = 0;
    let requests = 0;
    let crashBeforeSavingReadPosition = false;
    let wake: (() => void) | undefined;
    let readPageAfterWrite: (() => Promise<void>) | undefined;
    const publisher = createUsageObservationPublisher({ token, apiServerUrl: baseUrl, emitUsageEvent: () => null,
      async postJson({ path, body }) {
        requests++;
        if (path === '/v2/usage-events') {
          const row = UsageEventIngestRequestSchema.parse(body);
          if (mixedBodyLimit !== undefined) expect(Buffer.byteLength(JSON.stringify(body))).toBeLessThanOrEqual(mixedBodyLimit);
          const response = await request(path, body);
          expect(response.status).toBe(200);
          singletonRows.push(row.externalKey!);
          return { ok: true, data: response.data };
        }
        expect(path).toBe(USAGE_NATIVE_EVENT_INGEST_BATCH_PATH);
        const { events, sourceCoverage } = UsageNativeEventIngestBatchRequestSchema.parse(body);
        if (testMixed413 && mixedBodyLimit === undefined) {
          const large = events.find(row => (UsageEventIngestRequestSchema.parse(row).modelId?.length ?? 0) > 4000);
          if (large) {
            mixedBodyLimit = Buffer.byteLength(JSON.stringify(large));
            mixedFallbackSequence = sourceCoverage?.sequence;
          }
        }
        if (mixedBodyLimit !== undefined && Buffer.byteLength(JSON.stringify(body)) > mixedBodyLimit) {
          rejectedMixedRequests++;
          throw Object.assign(new Error('Fixture HTTP request body limit'), { response: { status: 413 } });
        }
        if (sourceCoverage?.status === 'complete' && !events.length) {
          completionAttempts.push(sourceCoverage.sequence);
          if (loseCompletion) throw new Error('Fixture lost the completion request before dispatch');
        }
        if (admitSuffix && loseCompletion && events.length) {
          throw Object.assign(new Error('Fixture batch route temporarily unavailable'), { response: { status: 404 } });
        }
        // The real route accepts the first two rows and refuses the third. The
        // connection then fails before any more rows can arrive at the Home.
        if (!admitSuffix && acceptedRows.length && events.length) throw new Error('Fixture connection is offline');
        const outgoing = !admitSuffix && events.length
          ? { sourceCoverage, events: events.map((row, i) => i === 2
            ? { ...UsageEventIngestRequestSchema.parse(row), scope: 'invalid_fixture_scope' } : row) }
          : body;
        const response = await request(path, outgoing);
        expect(response.status).toBe(200);
        const receipt = UsageNativeEventIngestBatchResponseSchema.parse(response.data);
        if (events.length) acceptedRows.push({ requestSize: events.length, accepted: receipt.acknowledgedCount, reason: receipt.failure?.status });
        if (sourceCoverage && !receipt.failure) reportedSequences.push(sourceCoverage.sequence);
        await readPageAfterWrite?.();
        return { ok: true, data: receipt };
      },
    });
    const startCapture = (stateStore: typeof store) => createNativeUsageCollector({ authority, storage,
      budgetRegistry: new ExecutionBudgetRegistry(),
      store: {
        ...stateStore,
        async save(state, changes) {
          writes++;
          if (!admitSuffix && acceptedRows.length) {
            failedWrites++;
            throw Object.assign(new Error('Fixture disk is full'), { code: 'ENOSPC' });
          }
          await stateStore.save(state, changes);
        },
        async saveReadPositions(atOnce) {
          // A killed daemon cannot run the final read-position flush.
          if (!atOnce || !crashBeforeSavingReadPosition) await stateStore.saveReadPositions(atOnce);
        },
      },
      discoverSources: async () => [descriptor],
      resolveRoot: async () => { throw new Error('Fixture has no root override'); },
      readAccounting: (source, signal) =>
        readCodexNativeAccounting({ source: descriptor.source, ...createExternalSessionsInvocationFixture(signal), cursor: source.cursor, deadlineAtMs: Date.now() + 60_000 },
          descriptor.source, { NODE_ENV: 'test', HOME: root, CODEX_HOME: root }),
      subscribeSource: async (_source, onChange) => { wake = onChange; return { dispose() {} }; },
      publishNativeBatch: publisher.publishNativeBatch,
      deleteHistory: async () => { throw new Error('Fixture Home owns Account teardown'); },
    });

    const handlers: RpcHandlerMap = new Map();
    const { installationId } = installation;
    const registerHandlers = (service: ReturnType<typeof startCapture>) => registerMachineUsageSourceRpcHandlers({
      ...authority, custodianAccountId: accountId, installationId, service,
      rpcHandlerManager: { registerHandler(id, handler) { handlers.set(id, handler); } } });
    let capture = collector = startCapture(store);
    registerHandlers(capture);
    const target = { serverId: authority.serverId, machineId: authority.machineId };
    // This fixture enters at the admitted Machine transport; Action validation and Machine RPC both run.
    const action = createUsageSourceActionPort({ serverId: authority.serverId, assertCurrent() {},
      async rpc({ actionId, input }) {
        const handler = handlers.get(actionId);
        if (!handler) throw new Error('Fixture Action had no Machine handler');
        return await handler(input, {
          signal: new AbortController().signal,
          machineAdmission: { actorAccountId: accountId, custodianAccountId: accountId,
            machineId: authority.machineId, installationId, role: 'manage', encryptionMode: 'plain' },
          verifyMachineAdmissionCurrent: async () => true,
        });
      },
    });
    const ctx = { surface: 'cli' } as const;
    const discovery = await action({ actionId: USAGE_SOURCE_DISCOVER_ACTION_ID, input: target }, ctx);
    if (!('sources' in discovery)) throw new Error('Sources discovery failed');
    const { sourceId } = discovery.sources[0];
    const selection = { ...target, sourceId };
    const readSource = async () => {
      const result = await action({ actionId: USAGE_SOURCE_GET_ACTION_ID, input: selection }, ctx);
      if (!('sources' in result)) throw new Error('Sources read failed');
      return result.sources[0];
    };
    const home = async () => {
      const response = await request('/v2/usage/query', { dateRange: { startMs: first - 1, endMs: first + 10_000 },
        filters: { machineIds: [authority.machineId] } });
      expect(response.status).toBe(200);
      const data = UsageAnalyticsQueryResponseSchema.parse(response.data);
      return { accepted: data.totals.eventCount, tokens: data.totals.tokens.total,
        partial: data.coverage?.reasons.includes('incomplete_history') };
    };

    expect(await action({ actionId: USAGE_SOURCE_CONSENT_SET_ACTION_ID, input: { ...selection, enabled: true } }, ctx))
      .toMatchObject({ source: { consent: 'enabled' } });
    await capture.flushPending();
    expect(await readSource()).toMatchObject({ pendingCount: 3, errorCode: 'native_ingest_checkpoint_failed' });
    expect(failedWrites).toBe(1);
    const retained = (await store.read()).sources[0];
    expect(retained.coverage).toMatchObject({ complete: true });
    expect(retained.pending).toHaveLength(5);
    expect(await home()).toEqual({ accepted: 2, tokens: 25, partial: true });
    expect(completionAttempts).toHaveLength(0);

    admitSuffix = true;
    await capture.retryPendingPublication();
    expect(await readSource()).toMatchObject({ status: 'ready', pendingCount: 0 });
    expect(acceptedRows).toEqual([{ requestSize: 5, accepted: 2, reason: 400 }]);
    expect(new Set(singletonRows).size).toBe(3);
    expect(await home()).toEqual({ accepted: 5, tokens: 70, partial: true });
    expect(completionAttempts).toHaveLength(1);

    loseCompletion = false;
    const settledWrites = writes;
    await capture.retryPendingPublication();
    expect(completionAttempts).toEqual([completionAttempts[0], completionAttempts[0]]);
    expect(writes).toBe(settledWrites);
    expect(await home()).toEqual({ accepted: 5, tokens: 70, partial: false });
    if (!wake) throw new Error('The collector fixture did not subscribe');
    const settledRequests = requests;
    wake();
    await capture.flushPending();
    expect({ requests, writes }).toEqual({ requests: settledRequests, writes: settledWrites });

    // The browser's authenticated subscription gets the same Usage wake as this
    // user-scoped socket. Read the Home after every commit to catch transient Partial.
    const committedViews: Array<Awaited<ReturnType<typeof home>>> = [];
    readPageAfterWrite = async () => { committedViews.push(await home()); };
    page = createUserScopedSocketCollector(baseUrl, token, { declareCurrentAccountStoredContentCompatibility: true });
    const usageWakes = () => page!.getEvents().filter(event => event.kind === 'ephemeral' && event.payload.type === 'usage');
    page.connect();
    await vi.waitFor(() => expect(page?.isConnected()).toBe(true), { timeout: 15_000 });
    const ordinary = { ...records[0], timestamp: new Date(first + 5_000).toISOString(),
      payload: { ...records[0].payload, response_id: 'ordinary-turn' } };
    await appendFile(nativePath, JSON.stringify(ordinary) + '\n');
    wake();
    await capture.flushPending();
    await vi.waitFor(() => expect(usageWakes().length).toBeGreaterThan(0), { timeout: 15_000 });
    await delay(200);
    expect(requests - settledRequests, 'ordinary turn requests').toBe(1);
    expect(usageWakes()).toHaveLength(1);
    expect(committedViews).toEqual([{ accepted: 6, tokens: 82, partial: false }]);
    readPageAfterWrite = undefined;
    testMixed413 = true;
    const mixed = ['gpt-5.4', 'fixture-large-' + 'x'.repeat(4096), 'gpt-5.4'].map((model, index) => ({
      ...ordinary, timestamp: new Date(first + (6 + index) * 1000).toISOString(),
      payload: { ...ordinary.payload, model, response_id: `mixed-413-${index}` },
    }));
    const singletonCount = singletonRows.length;
    const attemptsBeforeMixed = completionAttempts.length;
    await appendFile(nativePath, mixed.map(record => JSON.stringify(record) + '\n').join(''));
    wake();
    await capture.flushPending();
    expect(rejectedMixedRequests).toBeGreaterThan(1);
    expect(singletonRows).toHaveLength(singletonCount + 1);
    expect(await readSource()).toMatchObject({ status: 'ready', pendingCount: 0 });
    const afterMixed = await home();
    expect(afterMixed).toMatchObject({ accepted: 9, tokens: 118 });
    expect(afterMixed.partial, 'a successful mixed HTTP 413 drain must settle completeness').toBe(false);
    expect(completionAttempts.slice(attemptsBeforeMixed)).toEqual([expect.any(Number)]);
    expect(completionAttempts.at(-1)).toBeGreaterThan(mixedFallbackSequence!);
    const afterMixedRequests = requests;
    const afterMixedWrites = writes;
    wake();
    await capture.flushPending();
    expect({ requests, writes }).toEqual({ requests: afterMixedRequests, writes: afterMixedWrites });
    const lastHomeSequence = reportedSequences.at(-1)!;
    const reportsBeforeReplay = reportedSequences.length;
    await capture.retryPendingPublication();
    expect(reportedSequences.slice(reportsBeforeReplay)).toEqual([lastHomeSequence]);
    expect(await home()).toEqual({ accepted: 9, tokens: 118, partial: false });

    crashBeforeSavingReadPosition = true;
    await capture.dispose();
    crashBeforeSavingReadPosition = false;
    mixedBodyLimit = undefined;
    testMixed413 = false;
    const reopenedStore = openStore();
    const [checkpoint] = (await reopenedStore.load()).sources;
    expect(checkpoint.coverageSequence).toBeLessThan(lastHomeSequence);
    expect(checkpoint.pendingCount).toBe(0);
    const reportsBeforeRestart = reportedSequences.length;
    capture = collector = startCapture(reopenedStore);
    registerHandlers(capture);
    await capture.flushPending();
    expect(reportedSequences[reportsBeforeRestart]).toBeGreaterThan(lastHomeSequence);
    expect(await home()).toEqual({ accepted: 9, tokens: 118, partial: false });
    await capture.retryPendingPublication();
    expect(await home()).toEqual({ accepted: 9, tokens: 118, partial: false });

    const beforeStopRows = [acceptedRows.length, singletonRows.length];
    expect(await action({ actionId: USAGE_SOURCE_STOP_ACTION_ID, input: selection }, ctx))
      .toMatchObject({ source: { consent: 'disabled', pendingCount: 0 } });
    expect([acceptedRows.length, singletonRows.length]).toEqual(beforeStopRows);
    expect(await home()).toEqual({ accepted: 9, tokens: 118, partial: false });
  } finally {
    page?.close();
    try { await collector?.dispose(); } finally {
      try { await server?.stop(); } finally {
        // The database belongs to this test's server. Disposing it erases the entire fixture Account.
        await rm(testDir, { recursive: true, force: true });
      }
    }
  }
});
