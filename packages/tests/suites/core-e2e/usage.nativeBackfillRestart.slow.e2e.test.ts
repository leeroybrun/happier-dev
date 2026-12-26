import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { SESSION_MANAGER_NOTICE_HTTP_PATH_V1 } from '@happier-dev/protocol/sessions/follow/sessionManagerV1';
import { UsageAnalyticsQueryResponseSchema, UsageEventIngestRequestSchema, USAGE_NATIVE_EVENT_INGEST_BATCH_PATH, UsageNativeEventIngestBatchRequestSchema } from '@happier-dev/protocol/usage/usageAnalyticsContracts';
import { UsageSourcesActionListV1Schema, UsageSourceResultV1Schema } from '@happier-dev/protocol/usage/usageSources';
import {
  USAGE_SOURCE_CONSENT_SET_ACTION_ID, USAGE_SOURCE_DISCOVER_ACTION_ID, USAGE_SOURCE_GET_ACTION_ID, USAGE_SOURCE_HISTORY_DELETE_ACTION_ID,
} from '@happier-dev/protocol/usage/usageSourcesActionIdsV1';
import { expect, it } from 'vitest';

import { CODEX_NATIVE_ACCOUNTING_SOURCE } from '../../../plugins/codex/src/agent/usage/nativeAccounting';
import { startProjectDaemonFixture } from '../../src/testkit/daemon/projectDaemon';
import { fetchJson } from '../../src/testkit/http';
import { createRunDirs } from '../../src/testkit/runDir';
import { waitFor } from '../../src/testkit/timing';
import { runCliJson } from '../../src/testkit/uiE2e/cliJson';

it('publishes the next native Usage event after daemon restart while unrelated recovery awaits Home', async () => {
  const { runDir: testDir } = createRunDirs({ runLabel: 'usage-native-backfill-restart' });
  const unrelatedRecovery = Promise.withResolvers<void>();
  let restarting = false;
  let observedRecovery = false;
  const fixture = await startProjectDaemonFixture({
    testDir,
    dbProvider: 'sqlite',
    daemonAuthentication: 'existing-terminal',
    serverEnv: {
      HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional',
      HAPPIER_FEATURE_ENCRYPTION__DEFAULT_ACCOUNT_MODE: 'plain',
    },
    advertiseRequestObservationEndpoint: true,
    async beforeHttpRequest(request) {
      if (restarting && request.method === 'GET'
        && new URL(request.path, 'http://localhost').pathname === SESSION_MANAGER_NOTICE_HTTP_PATH_V1) {
        observedRecovery = true;
        await unrelatedRecovery.promise;
      }
    },
  });
  try {
    const account = await fixture.createAccount('native-usage-owner', { encryptionMode: 'plain' });
    const codexHome = join(testDir, 'codex');
    const sessions = join(codexHome, 'sessions');
    await mkdir(sessions, { recursive: true });
    const nativeLog = join(sessions, 'rollout-native-usage.jsonl');
    const observedAt = Date.now();
    const vendorRecord = (responseId: string, tokens: number, time: number) => JSON.stringify({
      type: 'token_usage_record', timestamp: new Date(time).toISOString(),
      payload: {
        thread_id: 'usage-native-restart', response_id: responseId, model: 'gpt-5.4',
        usage: { input_tokens: tokens - 1, output_tokens: 1, total_tokens: tokens },
      },
    }) + '\n';
    const session = JSON.stringify({
      type: 'session_meta', timestamp: new Date(observedAt).toISOString(), payload: { id: 'usage-native-restart' },
    });
    await writeFile(nativeLog, session + '\n' + vendorRecord('before-restart', 64, observedAt));
    const machine = await fixture.enrollDaemon(account, { env: { CODEX_HOME: codexHome } });
    const { execute } = await account.actionsFromEnrolledCli(machine);
    const target = machine.target;
    const discovery = await execute(USAGE_SOURCE_DISCOVER_ACTION_ID, target);
    if (!discovery.ok) throw new Error(`Source discovery refused: ${discovery.errorCode}`);
    const codex = UsageSourcesActionListV1Schema.parse(discovery.result).sources.find(source => source.accountingSources?.includes(CODEX_NATIVE_ACCOUNTING_SOURCE));
    if (!codex) throw new Error('Daemon did not discover the fixture Codex source');
    const selection = { ...target, sourceId: codex.sourceId };
    const source = async () => {
      const result = await execute(USAGE_SOURCE_GET_ACTION_ID, selection);
      if (!result.ok) throw new Error(`Source Get refused: ${result.errorCode}`);
      return UsageSourcesActionListV1Schema.parse(result.result).sources.find(row => row.sourceId === codex.sourceId);
    };
    const totals = async () => {
      const response = await fetchJson(`${fixture.server.baseUrl}/v2/usage/query`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${account.auth.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ dateRange: { startMs: observedAt - 1000, endMs: Date.now() + 1000 } }),
      });
      expect(response.status).toBe(200);
      const { totals } = UsageAnalyticsQueryResponseSchema.parse(response.data);
      return { eventCount: totals.eventCount, tokens: totals.tokens.total };
    };

    const consent = await runCliJson({
      testDir,
      cliHomeDir: machine.homeDir,
      serverUrl: fixture.actionServerApiUrl,
      webappUrl: fixture.server.baseUrl,
      env: process.env,
      label: 'native-usage-consent',
      args: ['actions', 'invoke', USAGE_SOURCE_CONSENT_SET_ACTION_ID, '--machine-id', target.machineId,
        '--yes', '--json', '--input-json', JSON.stringify({ ...selection, enabled: true })],
      launchOptions: { preferSourceEntrypoint: true, skipSharedDepsBuild: true },
    });
    expect(consent.ok).toBe(true);
    expect(UsageSourceResultV1Schema.parse(consent.data).source.consent).toBe('enabled');
    await waitFor(async () => (await totals()).tokens === 64, { context: 'first signed native import' });
    expect(await totals()).toEqual({ eventCount: 1, tokens: 64 });

    const first = machine.daemon;
    await first.stop();
    await appendFile(nativeLog, vendorRecord('after-restart', 3, Date.now()));
    expect(await totals()).toEqual({ eventCount: 1, tokens: 64 });
    restarting = true;
    await machine.restart();
    expect(machine.daemon.state.pid).not.toBe(first.state.pid);
    await waitFor(() => observedRecovery, { context: 'real manager notice recovery request after restart' });
    expect((await source())?.consent).toBe('enabled');
    await waitFor(async () => (await source())?.pendingCount === 1,
      { context: 'new native record retained behind delayed recovery' });
    expect(await totals()).toEqual({ eventCount: 1, tokens: 64 });

    unrelatedRecovery.resolve();
    await expect.poll(async () => {
      const current = await source();
      return {
        status: current?.status, pendingCount: current?.pendingCount, errorCode: current?.errorCode,
        totals: await totals(),
      };
    }, { timeout: 15_000 }).toEqual({
      status: 'ready', pendingCount: 0, errorCode: undefined, totals: { eventCount: 2, tokens: 67 },
    });
  } finally {
    unrelatedRecovery.resolve();
    await fixture.stop();
  }
});

// A daemon saves how far it read every ten minutes. One that dies before that reads again what the Home already has.
it('counts everything once when the daemon dies between two parts of a history before saving how far it read', async () => {
  const { runDir: testDir } = createRunDirs({ runLabel: 'usage-native-crash' });
  const parts = { hold: false, begun: 0, third: Promise.withResolvers<void>(), late: Promise.withResolvers<void>() };
  const isBatch = ({ method, path }: { method: string; path: string }) =>
    method === 'POST' && new URL(path, 'http://localhost').pathname === USAGE_NATIVE_EVENT_INGEST_BATCH_PATH;
  const fixture = await startProjectDaemonFixture({
    testDir, dbProvider: 'sqlite', daemonAuthentication: 'existing-terminal', advertiseRequestObservationEndpoint: true,
    serverEnv: { HAPPIER_FEATURE_ENCRYPTION__STORAGE_POLICY: 'optional', HAPPIER_FEATURE_ENCRYPTION__DEFAULT_ACCOUNT_MODE: 'plain' },
    requestObservation: { captureRequestBody: isBatch, requestBodyMaxBytes: 32 * 1024 * 1024 },
    async beforeHttpRequest(request) {
      if (!parts.hold || !isBatch(request) || ++parts.begun !== 3) return;
      parts.third.resolve();
      await parts.late.promise;
    },
  });
  try {
    const quarter = 15 * 60_000;
    const startMs = (Math.floor(Date.now() / quarter) - 100) * quarter;
    const codexHome = join(testDir, 'codex'), claudeDir = join(testDir, 'claude');
    const codexLog = join(codexHome, 'sessions', 'rollout-crash.jsonl'), claudeLog = join(claudeDir, 'projects', 'project', 'a.jsonl');
    await mkdir(dirname(codexLog), { recursive: true });
    await mkdir(dirname(claudeLog), { recursive: true });

    let replies = 0;
    const codexUsage = (count: number) => ({ input_tokens: 9 * count, output_tokens: count, total_tokens: 10 * count });
    const codexLine = (type: string, at: number, payload: object) => JSON.stringify({ type, timestamp: new Date(at).toISOString(), payload }) + '\n';
    /** Replies of ten tokens each, with the running total after every fiftieth and, if asked, after the last. */
    const codex = (count: number, fromMs: number, stepMs: number, endsWithTotal: boolean) => Array.from({ length: count }, (_, index) => {
      const at = fromMs + index * stepMs;
      replies++;
      return codexLine('token_usage_record', at, { thread_id: 'crash', response_id: `reply-${replies}`, model: 'gpt-5.4', usage: codexUsage(1) })
        + (replies % 50 === 0 || endsWithTotal && index === count - 1
          ? codexLine('event_msg', at + 1, { type: 'token_count', info: { total_token_usage: codexUsage(replies) } }) : '');
    }).join('');
    const claude = (id: string, atMs: number, output: number) => JSON.stringify({ type: 'assistant', sessionId: 'a', session_id: 'a', uuid: `${id}-${output}`,
      cwd: '/project', timestamp: new Date(atMs).toISOString(), message: { id, model: 'claude-sonnet-4-5', role: 'assistant', content: [],
        usage: { input_tokens: 1_000_000, output_tokens: output, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } }) + '\n';
    await writeFile(codexLog, codexLine('session_meta', startMs, { id: 'crash' }) + codex(3, startMs, 60_000, true));
    await writeFile(claudeLog, claude('one', startMs, 5));

    const start = async (name: string) => {
      const account = await fixture.createAccount(name, { encryptionMode: 'plain' });
      const machine = await fixture.enrollDaemon(account, { env: { CODEX_HOME: codexHome, CLAUDE_CONFIG_DIR: claudeDir, HAPPIER_CLAUDE_CONFIG_DIR: claudeDir } });
      const { execute } = await account.actionsFromEnrolledCli(machine);
      const sources = async (id: typeof USAGE_SOURCE_DISCOVER_ACTION_ID | typeof USAGE_SOURCE_GET_ACTION_ID = USAGE_SOURCE_GET_ACTION_ID) => {
        const result = await execute(id, machine.target);
        if (!result.ok) throw new Error(`Sources refused: ${result.errorCode}`);
        return UsageSourcesActionListV1Schema.parse(result.result).sources.filter(source => source.agent.localId === 'codex' || source.agent.localId === 'claude');
      };
      const found = await sources(USAGE_SOURCE_DISCOVER_ACTION_ID);
      expect(found).toHaveLength(2);
      const query = async () => {
        const response = await fetchJson(`${fixture.server.baseUrl}/v2/usage/query`, { method: 'POST',
          headers: { Authorization: `Bearer ${account.auth.token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ dateRange: { startMs, endMs: startMs + 4 * quarter }, granularity: 'hour', breakdowns: ['agent', 'model'], includeActivity: true }) });
        expect(response.status).toBe(200);
        const { coverage: _coverage, contributions, ...numbers } = UsageAnalyticsQueryResponseSchema.parse(response.data);
        // Each row has an id of its own, and the Project of a folder belongs to its Machine.
        return { ...numbers, contributions: contributions?.map(({ id: _id, machineId: _machineId, projectKey: _projectKey, ...row }) => row) };
      };
      const until = async (tokens: number) => {
        await expect.poll(async () => (await query()).totals.tokens.total, { timeout: 120_000 }).toBe(tokens);
        await expect.poll(async () => (await sources()).map(({ status, pendingCount, errorCode }) => ({ status, pendingCount, errorCode })), { timeout: 60_000 })
          .toEqual(found.map(() => ({ status: 'ready', pendingCount: 0, errorCode: undefined })));
      };
      const onEach = async (id: string, input: object = {}) => {
        for (const { sourceId } of found) {
          const result = await runCliJson({ testDir, cliHomeDir: machine.homeDir, serverUrl: fixture.actionServerApiUrl, webappUrl: fixture.server.baseUrl,
            env: process.env, label: `${id}-${Date.now()}`, args: ['actions', 'invoke', id, '--machine-id', machine.target.machineId,
              '--yes', '--json', '--input-json', JSON.stringify({ ...machine.target, sourceId, ...input })],
            launchOptions: { preferSourceEntrypoint: true, skipSharedDepsBuild: true } });
          expect(result.ok).toBe(true);
        }
      };
      await onEach(USAGE_SOURCE_CONSENT_SET_ACTION_ID, { enabled: true });
      return { machine, query, until, onEach };
    };
    const sentKeys = () => new Set((fixture.requestProxy?.entries() ?? []).filter(entry => isBatch(entry) && entry.statusCode === 200)
      .flatMap(entry => UsageNativeEventIngestBatchRequestSchema.parse(JSON.parse(entry.body!.text)).events.map(event => UsageEventIngestRequestSchema.parse(event).externalKey!)));

    const { machine, query, until } = await start('native-usage-crash');
    await until(1_000_035);

    // Read while the Agents work. The second Claude reply is still being written.
    await appendFile(claudeLog, claude('two', startMs + 60_000, 1));
    await appendFile(codexLog, codex(2, startMs + 200_000, 60_000, false));
    await until(2_000_056);

    // A quarter that is read in five parts. The Home has two of them when the daemon dies, and the reading isn't through.
    parts.hold = true;
    await appendFile(codexLog, codex(5_000, startMs + quarter, 100, false));
    await parts.third.promise;
    await expect.poll(async () => (await query()).totals.tokens.total).toBeGreaterThan(2_020_000);
    const accepted = sentKeys();
    fixture.requestProxy?.clear();
    await machine.restart(async () => {
      // The third part still reaches the Home, but nobody hears its answer. Meanwhile both Agents went on.
      parts.late.resolve();
      await appendFile(claudeLog, claude('two', startMs + 61_000, 7) + claude('three', startMs + 62_000, 2));
      await appendFile(codexLog, codex(60, startMs + quarter + 700_000, 5_000, true) + codex(2, startMs + 3 * quarter, 60_000, false));
    });
    await until(3_000_014 + 10 * replies);
    // Rows the first daemon already had confirmed are sent again: how far it read was not saved.
    expect([...sentKeys()].filter(key => accepted.has(key)).length).toBeGreaterThan(1_000);

    // The same numbers as for a person whose daemon reads the finished logs once.
    const once = await start('native-usage-once');
    await once.until(3_000_014 + 10 * replies);
    const numbers = await query();
    expect(numbers).toEqual(await once.query());

    // Deleting takes all of it away, and allowing the sources again brings it back.
    await once.onEach(USAGE_SOURCE_HISTORY_DELETE_ACTION_ID);
    expect((await once.query()).totals.tokens.total).toBe(0);
    await once.onEach(USAGE_SOURCE_CONSENT_SET_ACTION_ID, { enabled: true });
    await once.until(3_000_014 + 10 * replies);
    expect(await once.query()).toEqual(numbers);
  } finally {
    parts.late.resolve();
    await fixture.stop();
  }
});
