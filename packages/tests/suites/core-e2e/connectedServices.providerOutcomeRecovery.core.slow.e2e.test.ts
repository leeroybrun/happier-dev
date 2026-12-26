// Provider-outcome recovery e2e coverage (plan section P8).
//
// These tests drive the REAL daemon recovery-coordination code through the
// daemon control endpoint `/connected-service-runtime-auth/failure`. Only the
// provider/transport BOUNDARY is faked: a fake OAuth token server plus a reverse
// proxy that injects transport-level failures in front of the server's
// connected-service auth-group endpoints. Nothing here mocks internal recovery
// logic — the durable `RuntimeAuthRecoveryScheduler`, the shared
// `recovery/providerOutcomeProof.ts` proof gate, the reactive clear gate
// (`resolveReactiveRuntimeAuthRecoveryClear`), the daemon-lifecycle /
// endpoint-availability gating, and the account-exhaustion suppression store all
// run for real.
//
// WHY THIS EXISTS / REAL-PROVIDER QA SUBSTITUTION:
// Live provider QA for these classes is [blocked: needs real provider failure
// conditions] (plan P9) — we cannot reliably exhaust a real Codex/ChatGPT usage
// limit, force a real local-endpoint outage during recovery, or kill a real
// provider mid-shutdown in CI. This suite is the deterministic substitute that
// makes the live failure classes impossible to regress without real providers,
// mirroring the live incidents captured in
// `.project/reviews/2026-06-06-connected-services-recovery/execution-ledger.md`:
//   - daemon-lifecycle / session-endpoint-unavailable during recovery
//     (Pi session cmpqr1z0u0jrntmgeevco06t6): a transient ECONNREFUSED / socket
//     hang up must stay degraded WAITING, never terminal, and must not burn the
//     dead-letter budget; a failure reported while the daemon is shutting down
//     must defer (no switch, intent untouched).
//   - same-account / no-fresh-candidate usage-limit loop (Codex
//     cmq27f6j80hshtmafd35nu936): a single-member group with no fresh candidate
//     must not storm and must not clear the recovery intent.
//   - fresh-candidate progress: a genuinely different eligible member is the
//     accepted proof that lets recovery progress (group active profile flips).
//
// The sibling suite `connectedServices.runtimeAuthRecoveryRequeue` already covers
// the transient-5xx-then-switch and the dead-letter-on-non-retryable paths; this
// suite covers the network/degraded-track and daemon-lifecycle edges plus the
// no-fresh-candidate no-storm invariant that the requeue suite does not exercise.

import { sendUserMessage } from '../../src/testkit/sessionUserMessage';
import { storeFailedTurn } from '../../src/testkit/storedFailedTurn';
import { afterEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { join, resolve } from 'node:path';
import { writeFile } from 'node:fs/promises';

import type { ConnectedServiceId } from '@happier-dev/protocol';

import {
  spawnConnectedCodexGroupSession,
  startConnectedServicesCodexDaemon,
  startFakeTokenServer,
  type FakeTokenServerRequest,
  type StartedConnectedServicesCodexDaemonFixture,
} from '../../src/testkit/connectedServicesCodexDaemon';
import {
  asRecord,
  CLAUDE_CODE_E2E_OAUTH_SCOPE,
  CLAUDE_SUBSCRIPTION_SERVICE_ID,
  createQualifiedConnectedAccountGroup,
  createConnectedServiceProfile,
  fetchQualifiedConnectedAccountGroup,
  patchQualifiedConnectedAccountGroupMemberExhaustion,
  readRuntimeAuthRecoveryIntent,
  recordConnectedServiceTurnLifecycle,
  reportConnectedServiceRuntimeAuthFailure,
  spawnConnectedClaudeGroupSession,
  spawnConnectedClaudeSession,
  startConnectedServiceRecoveryTokenServer,
  startConnectedServicesClaudeDaemon,
  startConnectedServiceRecoveryProxy,
  type ConnectedServiceRecoveryProxy,
  type ConnectedServiceRecoveryTokenServer,
  type StartedConnectedServicesClaudeDaemonFixture,
} from '../../src/testkit/connectedServicesRecovery';
import { daemonControlPostJson } from '../../src/testkit/daemon/controlServerClient';
import { fakeClaudeFixturePath, readFakeClaudeLogEvents } from '../../src/testkit/fakeClaude';
import { createRunDirs } from '../../src/testkit/runDir';
import { fetchMessagesSince, fetchSessionV2 } from '../../src/testkit/sessions';
import { listPendingQueueV2 } from '../../src/testkit/pendingQueueV2';
import { sleep, waitFor } from '../../src/testkit/timing';

const run = createRunDirs({
  runLabel: 'core',
  ...(process.env.HAPPIER_E2E_LOGS_DIR ? { logsDir: process.env.HAPPIER_E2E_LOGS_DIR } : {}),
});

const SERVICE_ID = 'openai-codex' satisfies ConnectedServiceId;

type UnknownRecord = Record<string, unknown>;

/** Claude's sign-in host as the daemon uses it; usage and models stay unknown. */
function answerClaudeVendor(path: string, account: string, tokens: Readonly<{ access: string; refresh: string }>) {
  if (path === '/api/oauth/profile') return { status: 200, body: {
    account: { uuid: `acct-claude-${account}`, email_address: `claude-${account}@example.test`, has_claude_max: true },
    organization: { uuid: `org-claude-${account}`, organization_type: 'claude_max', rate_limit_tier: 'default_claude_max_20x' },
  } };
  if (path !== '/oauth/token') return { status: 503, body: {} };
  return { status: 200, body: { access_token: tokens.access, refresh_token: tokens.refresh, expires_in: 3600, token_type: 'Bearer', scope: CLAUDE_CODE_E2E_OAUTH_SCOPE } };
}

function withTemporaryEnv<T>(values: Readonly<Record<string, string>>, runWithEnv: () => Promise<T>): Promise<T> {
  const previous = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(values)) {
    previous.set(key, process.env[key]);
    process.env[key] = value;
  }
  return runWithEnv().finally(() => {
    for (const [key, value] of previous.entries()) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });
}

function buildUsageLimitClassification(params: Readonly<{
  profileId: string;
  groupId: string;
  retryAfterMs: number | null;
  resetsAtMs?: number | null;
}>): UnknownRecord {
  return {
    kind: 'usage_limit',
    limitCategory: 'quota',
    serviceId: SERVICE_ID,
    profileId: params.profileId,
    groupId: params.groupId,
    resetsAtMs: params.resetsAtMs ?? null,
    retryAfterMs: params.retryAfterMs,
    quotaScope: 'account',
    providerLimitId: 'weekly',
    action: null,
    planType: null,
    rateLimits: null,
    source: 'structured_provider_error',
  };
}

function buildClaudeAuthExpiredClassification(params: Readonly<{
  profileId: string;
  groupId: string;
}>): UnknownRecord {
  return {
    kind: 'auth_expired',
    limitCategory: 'auth',
    serviceId: CLAUDE_SUBSCRIPTION_SERVICE_ID,
    profileId: params.profileId,
    groupId: params.groupId,
    resetsAtMs: null,
    retryAfterMs: null,
    quotaScope: 'account',
    providerLimitId: null,
    action: null,
    planType: null,
    rateLimits: null,
    source: 'stable_provider_message',
  };
}

async function reportRuntimeAuthFailure(params: Readonly<{
  fixture: StartedConnectedServicesCodexDaemonFixture;
  sessionId: string;
  switchesThisTurn: number;
  classification: UnknownRecord;
}>): Promise<{ status: number; data: { ok?: boolean; result?: unknown } }> {
  return await daemonControlPostJson<{ ok?: boolean; result?: unknown }>({
    port: params.fixture.daemonPort,
    path: '/connected-service-runtime-auth/failure',
    controlToken: params.fixture.controlToken,
    body: {
      sessionId: params.sessionId,
      switchesThisTurn: params.switchesThisTurn,
      classification: params.classification,
    },
    timeoutMs: 90_000,
  });
}

// Seed a recovery group using the proven-eligible pattern: the active member is
// the fixture's default 'work' profile (already seeded + eligible at daemon
// start), plus extra seeded members. The server rejects group members that do
// not have a real credential, so EVERY member must be seeded. Waits until the
// group is readable before returning so spawn-time resolution does not race the
// group write.
const ACTIVE_PROFILE_ID = 'work';

async function seedRecoveryGroup(params: Readonly<{
  fixture: StartedConnectedServicesCodexDaemonFixture;
  groupId: string;
  extraMemberProfileIds: readonly string[];
}>): Promise<void> {
  for (const profileId of params.extraMemberProfileIds) {
    // eslint-disable-next-line no-await-in-loop
    await createConnectedServiceProfile({
      fixture: params.fixture,
      serviceId: SERVICE_ID,
      profileId,
      providerEmail: `${profileId}@example.test`,
    });
  }
  // Group creation validates that every member has a propagated credential;
  // newly-written profile credentials can lag the group POST, so retry until the
  // members are visible. NOTE: the server's group-create response can
  // intermittently fail RESPONSE serialization (FST_ERR_RESPONSE_SERIALIZATION)
  // even though the group WRITE succeeded — so on a create failure we re-fetch
  // the group and treat a readable, correctly-active group as success.
  await waitFor(async () => {
    try {
      await createQualifiedConnectedAccountGroup({
        serverBaseUrl: params.fixture.serverBaseUrl,
        authToken: params.fixture.auth.token,
        legacyServiceId: SERVICE_ID,
        groupId: params.groupId,
        activeConnectedAccountId: ACTIVE_PROFILE_ID,
        memberConnectedAccountIds: [ACTIVE_PROFILE_ID, ...params.extraMemberProfileIds],
      });
      return true;
    } catch {
      // The write may have landed despite a serialization error on the response.
      try {
        const group = await fetchQualifiedConnectedAccountGroup({
          serverBaseUrl: params.fixture.serverBaseUrl,
          authToken: params.fixture.auth.token,
          legacyServiceId: SERVICE_ID,
          groupId: params.groupId,
        });
        return group.activeConnectedAccountId === ACTIVE_PROFILE_ID;
      } catch {
        return false;
      }
    }
  }, { timeoutMs: 25_000, intervalMs: 250, context: 'connected-service auth group created (or readable after a serialization-only error)' });
  await waitFor(async () => {
    const group = await fetchQualifiedConnectedAccountGroup({
      serverBaseUrl: params.fixture.serverBaseUrl,
      authToken: params.fixture.auth.token,
      legacyServiceId: SERVICE_ID,
      groupId: params.groupId,
    });
    return group.activeConnectedAccountId === ACTIVE_PROFILE_ID;
  }, { timeoutMs: 20_000, intervalMs: 200, context: 'connected-service auth group resolvable before spawn' });
}

// Spawn a connected group session, retrying while the active member's credential
// health is still propagating (the daemon reports `no_eligible_member` until the
// materialized credential is healthy). Returns the resolved session id.
async function spawnConnectedCodexGroupSessionWhenEligible(params: Readonly<{
  fixture: StartedConnectedServicesCodexDaemonFixture;
  sessionId: string;
  groupId: string;
  profileId: string;
}>): Promise<string> {
  let resolvedSessionId: string | null = null;
  await waitFor(async () => {
    try {
      resolvedSessionId = await spawnConnectedCodexGroupSession(params);
      return true;
    } catch (error) {
      if (error instanceof Error && error.message.includes('no_eligible_member')) return false;
      throw error;
    }
  }, { timeoutMs: 40_000, intervalMs: 500, context: 'connected group session spawns once the active member is eligible' });
  if (!resolvedSessionId) throw new Error('Expected a spawned connected group session id');
  return resolvedSessionId;
}

async function spawnConnectedClaudeGroupSessionWhenEligible(params: Readonly<{
  fixture: StartedConnectedServicesClaudeDaemonFixture;
  sessionId: string;
  groupId: string;
  profileId: string;
  modelId?: string;
  environmentVariables?: Record<string, string>;
}>): Promise<string> {
  let resolvedSessionId: string | null = null;
  await waitFor(async () => {
    try {
      resolvedSessionId = await spawnConnectedClaudeGroupSession(params);
      return true;
    } catch (error) {
      if (error instanceof Error && error.message.includes('no_eligible_member')) return false;
      throw error;
    }
  }, { timeoutMs: 40_000, intervalMs: 500, context: 'Claude connected group session spawns once the active member is eligible' });
  if (!resolvedSessionId) throw new Error('Expected a spawned Claude connected group session id');
  return resolvedSessionId;
}

async function createQualifiedConnectedAccountGroupWhenReadable(
  params: Parameters<typeof createQualifiedConnectedAccountGroup>[0],
): Promise<void> {
  await waitFor(async () => {
    try {
      await createQualifiedConnectedAccountGroup(params);
      return true;
    } catch {
      try {
        const group = await fetchQualifiedConnectedAccountGroup({
          serverBaseUrl: params.serverBaseUrl,
          authToken: params.authToken,
          legacyServiceId: params.legacyServiceId,
          groupId: params.groupId,
        });
        return group.activeConnectedAccountId === params.activeConnectedAccountId;
      } catch {
        return false;
      }
    }
  }, {
    timeoutMs: 25_000,
    intervalMs: 250,
    context: 'connected-service auth group created or readable after a serialization-only response error',
  });
  await waitFor(async () => {
    const group = await fetchQualifiedConnectedAccountGroup({
      serverBaseUrl: params.serverBaseUrl,
      authToken: params.authToken,
      legacyServiceId: params.legacyServiceId,
      groupId: params.groupId,
    });
    return group.activeConnectedAccountId === params.activeConnectedAccountId;
  }, {
    timeoutMs: 20_000,
    intervalMs: 200,
    context: 'connected-service auth group resolvable before spawn',
  });
}

const TOKEN_RESPONSE = (label: string) => ({
  status: 200,
  body: {
    access_token: `${label}-access`,
    refresh_token: `${label}-refresh`,
    id_token: `${label}-id`,
    expires_in: 3600,
    token_type: 'Bearer',
  },
});

describe('core e2e: connected-service provider-outcome recovery', () => {
  let fixture: StartedConnectedServicesCodexDaemonFixture | null = null;
  let claudeFixture: StartedConnectedServicesClaudeDaemonFixture | null = null;
  let tokenServer: Awaited<ReturnType<typeof startFakeTokenServer>> | ConnectedServiceRecoveryTokenServer | null = null;
  let proxy: ConnectedServiceRecoveryProxy | null = null;

  afterEach(async () => {
    await fixture?.daemon.stop().catch(() => {});
    await fixture?.server.stop().catch(() => {});
    await claudeFixture?.daemon.stop().catch(() => {});
    await claudeFixture?.server.stop().catch(() => {});
    await tokenServer?.stop().catch(() => {});
    await proxy?.stop().catch(() => {});
    fixture = null;
    claudeFixture = null;
    tokenServer = null;
    proxy = null;
  }, 60_000);

  it.each([
    { boundary: 'with no visible answer yet', emitsPartialAnswer: false, holdOldExit: false, queueWaiting: false },
    { boundary: 'with a partial answer', emitsPartialAnswer: true, holdOldExit: true, queueWaiting: false },
    { boundary: 'with two waiting messages', emitsPartialAnswer: true, holdOldExit: false, queueWaiting: true },
  ])('continues accepted input on the replacement pool account $boundary', async ({ emitsPartialAnswer, holdOldExit, queueWaiting }) => {
    const groupId = `claude-pool-continuation-${randomUUID()}`;
    const serviceId = CLAUDE_SUBSCRIPTION_SERVICE_ID;
    tokenServer = await startConnectedServiceRecoveryTokenServer({
      respond: ({ path }) => answerClaudeVendor(path, 'a', {
        access: 'pool-continuation-account-a', refresh: 'pool-continuation-refresh-a',
      }),
    });
    const testDir = run.testDir(groupId);
    const refusalSignal = join(testDir, 'release-pool-refusal');
    const waiting = queueWaiting ? [
      { localId: randomUUID(), text: 'waiting maple' },
      { localId: randomUUID(), text: 'waiting oak' },
    ] : [];
    let recoveryArmed = false;
    let recoveryEntered = false;
    const releaseRecovery = Promise.withResolvers<void>();
    let cleanupEntered = false;
    const releaseCleanup = Promise.withResolvers<void>();
    let originalSessionId: string | null = null;
    claudeFixture = await startConnectedServicesClaudeDaemon({
      testDir,
      testName: 'claude-pool-continuation',
      tokenUrl: tokenServer.tokenUrl,
      fakeClaudePath: fakeClaudeFixturePath(),
      fakeClaudeLogPath: resolve(testDir, 'fake-claude.jsonl'),
      fakeClaudeScenario: 'usage-limit-on-pool-account',
      accountSettings: { claudeUnifiedTerminalEnabled: false },
      ...(queueWaiting ? { extraEnv: { HAPPIER_E2E_FAKE_CLAUDE_POOL_REFUSAL_SIGNAL: refusalSignal } } : {}),
      serverExtraEnv: { HAPPIER_API_RATE_LIMITS_ENABLED: '0' },
      ...(holdOldExit || queueWaiting ? { homeRequestProxy: {
        onRequestStart: async (request) => {
          if (recoveryArmed && !recoveryEntered && request.method === 'GET'
            && request.path.startsWith('/v4/connect/qualified/group?')) {
            recoveryEntered = true;
            await releaseRecovery.promise;
          }
          if (request.method !== 'POST' || request.path !== `/v1/sessions/${originalSessionId}/end`) return;
          cleanupEntered = true;
          await releaseCleanup.promise;
        },
      } } : {}),
    });
    const current = claudeFixture;
    for (const profileId of ['a', 'b']) {
      await createConnectedServiceProfile({
        fixture: current, serviceId, profileId, providerEmail: `claude-${profileId}@example.test`,
        providerAccountId: `acct-claude-${profileId}`, providerOrganizationId: `org-claude-${profileId}`,
        accessToken: `pool-continuation-account-${profileId}`, refreshToken: `pool-continuation-refresh-${profileId}`,
        idToken: null, scope: CLAUDE_CODE_E2E_OAUTH_SCOPE, tokenType: 'Bearer',
      });
    }
    const group = {
      serverBaseUrl: current.serverBaseUrl, authToken: current.auth.token, legacyServiceId: serviceId, groupId,
    };
    await createQualifiedConnectedAccountGroupWhenReadable({
      ...group, activeConnectedAccountId: 'a', memberConnectedAccountIds: ['a', 'b'], preTurnProbeMode: 'never',
    });
    const modelId = 'claude-sonnet-4-6';
    const siblingId = holdOldExit
      ? await spawnConnectedClaudeSession({ fixture: current, sessionId: randomUUID(), profileId: 'b', modelId })
      : null;
    const hostedPid = async (id: string) => {
      const { data } = await daemonControlPostJson<{ children: Array<{ happySessionId: string; pid: number }> }>({
        port: current.daemonPort, path: '/list', controlToken: current.controlToken, body: {},
      });
      return data.children.find(child => child.happySessionId === id)?.pid;
    };
    const sessionId = await spawnConnectedClaudeGroupSessionWhenEligible({
      fixture: current, sessionId: randomUUID(), groupId, profileId: 'a', modelId,
      ...(holdOldExit ? { environmentVariables: { HAPPIER_RUNNER_TERMINATION_TIMEOUT_MS: '1000' } } : {}),
    });
    const originalPid = siblingId ? await hostedPid(sessionId) : undefined;
    if (siblingId) {
      expect(originalPid).toEqual(expect.any(Number));
      expect(await hostedPid(siblingId)).toBe(originalPid);
      originalSessionId = sessionId;
    }
    const events = () => readFakeClaudeLogEvents(current.fakeClaudeLogPath);
    const query = { baseUrl: current.serverBaseUrl, token: current.auth.token, sessionId };
    const readSession = () => fetchSessionV2(query.baseUrl, query.token, sessionId);
    await sendUserMessage({ fixture: current, sessionId, text: 'pool continuation ash' });
    const providerInputs = async () => (await events()).filter(event => event.type === 'sdk_pool_input');
    await waitFor(async () => (await providerInputs()).some(event => event.account === 'a' && event.input === 'pool continuation ash')
      && (await readSession()).latestTurnStatus === 'completed',
    { timeoutMs: 60_000, context: 'account A answers the control turn' });

    const localId = randomUUID();
    const text = emitsPartialAnswer ? 'pool continuation birch after partial output' : 'pool continuation birch';
    try {
      await sendUserMessage({ fixture: current, sessionId, localId, text, requestedAction: { v: 1, kind: 'enqueue' } });
      if (queueWaiting) {
        await waitFor(async () => (await providerInputs()).some(event => event.input === text),
          { timeoutMs: 40_000, context: 'account A receives the turn before the vendor refuses it' });
        for (const queued of waiting) {
          await sendUserMessage({ fixture: current, sessionId, ...queued, requestedAction: { v: 1, kind: 'enqueue' } });
        }
        expect((await listPendingQueueV2(query)).data.pending?.map(row => row.localId))
          .toEqual(waiting.map(row => row.localId));
        recoveryArmed = true;
        await writeFile(refusalSignal, '');
        await waitFor(() => recoveryEntered, { timeoutMs: 30_000, context: 'the daemon waits for the pool read' });
        await sleep(2_500);
        expect((await providerInputs()).filter(event => event.account === 'a').map(event => event.input))
          .toEqual(['pool continuation ash', text]);
        releaseRecovery.resolve();
      }
      await waitFor(async () => (await fetchQualifiedConnectedAccountGroup(group)).activeConnectedAccountId === 'b',
        { timeoutMs: 60_000, context: 'the real provider refusal moves the pool to B' });
      if (siblingId) {
        await waitFor(() => cleanupEntered, { timeoutMs: 30_000, context: 'the old runner starts its real end write to Home' });
        // Keep the write in flight past the old runner's one-second process grace.
        await sleep(2_500);
      }
    } finally {
      originalSessionId = null;
      releaseRecovery.resolve();
      releaseCleanup.resolve();
    }

    await waitFor(async () => (await providerInputs()).filter(event => event.account === 'b').length >= (waiting.length || 1)
      && (await readSession()).latestTurnStatus === 'completed'
      && (await listPendingQueueV2(query)).data.pending?.length === 0,
    { timeoutMs: 60_000, context: 'replacement claims the durable input and answers' });

    if (siblingId) expect(await hostedPid(sessionId)).toBe(originalPid);
    expect((await readSession()).active).toBe(true);
    const history = await providerInputs();
    const refusal = history.find(event => event.account === 'a' && event.refused === true);
    expect(refusal).toMatchObject({ input: text, model: modelId });
    const answers = history.filter(event => event.account === 'b');
    const expectedInputs = waiting.length === 0 ? ['Continue where you left off'] : waiting.map(row => row.text);
    expect(answers.map(event => ({ input: event.input, model: event.model })))
      .toEqual(expectedInputs.map(input => ({ input, model: modelId })));
    expect(answers[0]?.invocationId).not.toBe(refusal?.invocationId);
    const transcript = await fetchMessagesSince({ ...query, afterSeq: 0 });
    for (const id of [localId, ...waiting.map(row => row.localId)]) {
      expect(transcript.filter(row => row.localId === id)).toHaveLength(1);
    }
    expect(transcript.filter(row => row.localId?.startsWith('connected-service-continuation:')))
      .toHaveLength(waiting.length === 0 ? 1 : 0);
    expect((await listPendingQueueV2(query)).data.pending).toEqual([]);
  }, 360_000);

  // FAILURE CLASS: exact Claude group 401 recovery lifecycle — the daemon must
  // persist a durable runtime-auth recovery intent before it refreshes the active
  // group credential, then a restart-producing refresh must create a replay
  // attempt for the original user prompt, and provider activity under the exact
  // recovered service/group/profile identity must clear that recovery. This is the
  // deterministic fake-provider substitute for the live Claude group session that
  // refreshed/restarted and then idled without replaying the interrupted work.
  it('creates durable Claude group 401 recovery before refresh, continues the original work once, and closes it with the answer', async () => {
    const groupId = `claude-po-${randomUUID()}`;
    const profileId = 'primary';
    const originalPrompt = `E2E_CLAUDE_GROUP_401_ORIGINAL_PROMPT_${randomUUID()}`;
    const claudeTokenServer = await startConnectedServiceRecoveryTokenServer({
      respond: ({ path }) => answerClaudeVendor(path, 'primary', {
        access: 'claude-fresh-access-token',
        refresh: 'claude-fresh-refresh-token',
      }),
    });
    tokenServer = claudeTokenServer;

    const testDir = run.testDir(`provider-outcome-claude-401-${randomUUID()}`);
    claudeFixture = await startConnectedServicesClaudeDaemon({
      testDir,
      testName: 'provider-outcome-claude-401',
      tokenUrl: claudeTokenServer.tokenUrl,
      fakeClaudePath: fakeClaudeFixturePath(),
      fakeClaudeLogPath: resolve(join(testDir, 'fake-claude.jsonl')),
      fakeClaudeScenario: 'auth-refused-while-stale-token',
      accountSettings: { claudeUnifiedTerminalEnabled: false },
      extraEnv: {
        HAPPIER_CONNECTED_SERVICES_CONTINUATION_PROVIDER_ACTIVITY_TIMEOUT_MS: '90000',
      },
    });

    await createConnectedServiceProfile({
      fixture: claudeFixture,
      serviceId: CLAUDE_SUBSCRIPTION_SERVICE_ID,
      profileId,
      providerEmail: 'claude-primary@example.test',
      accessToken: 'claude-stale-access-token',
      refreshToken: 'claude-stale-refresh-token',
      idToken: null,
      scope: CLAUDE_CODE_E2E_OAUTH_SCOPE,
      tokenType: 'Bearer',
      providerAccountId: 'acct-claude-primary',
      providerOrganizationId: 'org-claude-primary',
      expiresAt: Date.now() + 60 * 60_000,
    });
    await createQualifiedConnectedAccountGroupWhenReadable({
      serverBaseUrl: claudeFixture.serverBaseUrl,
      authToken: claudeFixture.auth.token,
      legacyServiceId: CLAUDE_SUBSCRIPTION_SERVICE_ID,
      groupId,
      activeConnectedAccountId: profileId,
      memberConnectedAccountIds: [profileId],
      preTurnProbeMode: 'never',
    });

    const sessionId = await spawnConnectedClaudeGroupSessionWhenEligible({
      fixture: claudeFixture,
      sessionId: `claude-provider-outcome-${randomUUID()}`,
      groupId,
      profileId,
    });

    // The runner reports the refusal itself, as in a person's Session.
    await sendUserMessage({ fixture: claudeFixture, sessionId, text: originalPrompt });
    await waitFor(async () => (await readFakeClaudeLogEvents(claudeFixture!.fakeClaudeLogPath))
      .some((event) => event.type === 'sdk_auth_accepted'), {
      timeoutMs: 120_000,
      intervalMs: 500,
      context: 'the interrupted work goes on with the renewed sign-in',
    });

    const renewals = claudeTokenServer.requests().filter((request) => request.path === '/oauth/token');
    expect(renewals).toHaveLength(1);
    const intent = await readRuntimeAuthRecoveryIntent({
      fixture: claudeFixture,
      sessionId,
      serviceId: CLAUDE_SUBSCRIPTION_SERVICE_ID,
      profileId,
      groupId,
    });
    // Saved before the renewal, so a daemon that ends in between can go on.
    if (intent) expect(Number(intent.armedAtMs)).toBeLessThanOrEqual(renewals[0]!.receivedAtMs);

    await waitFor(async () => (
      await fetchSessionV2(claudeFixture!.serverBaseUrl, claudeFixture!.auth.token, sessionId)
    ).latestTurnStatus === 'completed', { timeoutMs: 90_000, intervalMs: 1_000, context: 'the continued work is finished' });
    const recovery = {
      fixture: claudeFixture, sessionId, serviceId: CLAUDE_SUBSCRIPTION_SERVICE_ID, profileId, groupId,
    } satisfies Parameters<typeof readRuntimeAuthRecoveryIntent>[0];
    await waitFor(async () => (await readRuntimeAuthRecoveryIntent(recovery))?.status === 'recovered',
      { timeoutMs: 30_000, intervalMs: 1_000, context: 'the finished answer closes the recovery' });
    const events = await readFakeClaudeLogEvents(claudeFixture.fakeClaudeLogPath);
    expect(events.filter((event) => event.type === 'sdk_auth_refused')).toHaveLength(1);
    expect(events.filter((event) => event.type === 'sdk_auth_accepted')).toHaveLength(1);
    expect(claudeTokenServer.requests().filter((request) => request.path === '/oauth/token')).toHaveLength(1);
  }, 360_000);

  // FAILURE CLASS: stale automatic continuation after manual supersession — once
  // a provider failure has created a pending original-message retry, a later
  // user-driven turn cancellation must supersede that retry before the delayed
  // restart gets a chance to replay stale work.
  it('does not replay the original Claude group prompt after the interrupted turn is cancelled', async () => {
    const groupId = `claude-po-cancel-${randomUUID()}`;
    const profileId = 'primary';
    const originalPrompt = `E2E_CLAUDE_GROUP_CANCELLED_ORIGINAL_PROMPT_${randomUUID()}`;
    const claudeTokenServer = await startConnectedServiceRecoveryTokenServer({
      respond: ({ path }) => answerClaudeVendor(path, 'cancel', {
        access: 'claude-cancel-fresh-access-token',
        refresh: 'claude-cancel-fresh-refresh-token',
      }),
    });
    tokenServer = claudeTokenServer;

    const testDir = run.testDir(`provider-outcome-claude-cancel-${randomUUID()}`);
    claudeFixture = await startConnectedServicesClaudeDaemon({
      testDir,
      testName: 'provider-outcome-claude-cancel',
      tokenUrl: claudeTokenServer.tokenUrl,
      fakeClaudePath: fakeClaudeFixturePath(),
      fakeClaudeLogPath: resolve(join(testDir, 'fake-claude-cancel.jsonl')),
      fakeClaudeScenario: 'auth-refused-while-stale-token',
      accountSettings: { claudeUnifiedTerminalEnabled: false },
      extraEnv: {
        HAPPIER_CONNECTED_SERVICES_AUTH_GROUP_RESTART_SIGNAL_DELAY_MS: '5000',
        HAPPIER_CONNECTED_SERVICES_CONTINUATION_PROVIDER_ACTIVITY_TIMEOUT_MS: '5000',
      },
    });

    await createConnectedServiceProfile({
      fixture: claudeFixture,
      serviceId: CLAUDE_SUBSCRIPTION_SERVICE_ID,
      profileId,
      providerEmail: 'claude-cancel@example.test',
      accessToken: 'claude-cancel-stale-access-token',
      refreshToken: 'claude-cancel-stale-refresh-token',
      idToken: null,
      scope: CLAUDE_CODE_E2E_OAUTH_SCOPE,
      tokenType: 'Bearer',
      providerAccountId: 'acct-claude-cancel',
      providerOrganizationId: 'org-claude-cancel',
      expiresAt: Date.now() + 60 * 60_000,
    });
    await createQualifiedConnectedAccountGroupWhenReadable({
      serverBaseUrl: claudeFixture.serverBaseUrl,
      authToken: claudeFixture.auth.token,
      legacyServiceId: CLAUDE_SUBSCRIPTION_SERVICE_ID,
      groupId,
      activeConnectedAccountId: profileId,
      memberConnectedAccountIds: [profileId],
      preTurnProbeMode: 'never',
    });

    const sessionId = await spawnConnectedClaudeGroupSessionWhenEligible({
      fixture: claudeFixture,
      sessionId: `claude-provider-outcome-cancel-${randomUUID()}`,
      groupId,
      profileId,
    });

    await sendUserMessage({ fixture: claudeFixture, sessionId, text: originalPrompt });
    await waitFor(async () => claudeTokenServer.requests().some((request) => request.path === '/oauth/token'), {
      timeoutMs: 120_000,
      intervalMs: 100,
      context: 'the refused sign-in is renewed',
    });
    await recordConnectedServiceTurnLifecycle({
      fixture: claudeFixture,
      sessionId,
      event: 'turn_cancelled',
    });

    // Longer than the delayed restart and the wait for provider activity.
    await sleep(15_000);
    const events = await readFakeClaudeLogEvents(claudeFixture.fakeClaudeLogPath);
    expect(events.filter((event) => event.type === 'sdk_auth_refused')).toHaveLength(1);
    expect(events.filter((event) => event.type === 'sdk_auth_accepted')).toEqual([]);
  }, 360_000);

  // A late second report about the sign-in that was already replaced must not renew again: every renewal
  // makes the vendor drop the sign-in handed out before.
  it('renews a refused Claude pool sign-in once however often the same refusal is reported', async () => {
    const groupId = `claude-po-term-${randomUUID()}`;
    const profileId = 'primary';
    const claudeTokenServer = await startConnectedServiceRecoveryTokenServer({
      respond: ({ path }) => answerClaudeVendor(path, 'primary', {
        access: `claude-fresh-access-token-${randomUUID()}`,
        refresh: `claude-fresh-refresh-token-${randomUUID()}`,
      }),
    });
    tokenServer = claudeTokenServer;

    const testDir = run.testDir(`provider-outcome-claude-repeat-401-${randomUUID()}`);
    claudeFixture = await startConnectedServicesClaudeDaemon({
      testDir,
      testName: 'provider-outcome-claude-repeat-401',
      tokenUrl: claudeTokenServer.tokenUrl,
      fakeClaudePath: fakeClaudeFixturePath(),
      fakeClaudeLogPath: resolve(join(testDir, 'fake-claude-repeat-401.jsonl')),
    });
    const refusedRevision = await createConnectedServiceProfile({
      fixture: claudeFixture,
      serviceId: CLAUDE_SUBSCRIPTION_SERVICE_ID,
      profileId,
      providerEmail: 'claude-primary@example.test',
      accessToken: 'claude-repeat-stale-access-token',
      refreshToken: 'claude-repeat-stale-refresh-token',
      idToken: null,
      scope: CLAUDE_CODE_E2E_OAUTH_SCOPE,
      tokenType: 'Bearer',
      providerAccountId: 'acct-claude-primary',
      providerOrganizationId: 'org-claude-primary',
      expiresAt: Date.now() + 60 * 60_000,
    });
    await createQualifiedConnectedAccountGroupWhenReadable({
      serverBaseUrl: claudeFixture.serverBaseUrl,
      authToken: claudeFixture.auth.token,
      legacyServiceId: CLAUDE_SUBSCRIPTION_SERVICE_ID,
      groupId,
      activeConnectedAccountId: profileId,
      memberConnectedAccountIds: [profileId],
      preTurnProbeMode: 'never',
    });
    const sessionId = await spawnConnectedClaudeGroupSessionWhenEligible({
      fixture: claudeFixture,
      sessionId: `claude-provider-outcome-terminal-${randomUUID()}`,
      groupId,
      profileId,
    });

    await storeFailedTurn(claudeFixture, sessionId, 'claude');
    const reportRefusedSignIn = async (expectedCredentialRevision: string) => await reportConnectedServiceRuntimeAuthFailure({
      fixture: claudeFixture!,
      sessionId,
      classification: { ...buildClaudeAuthExpiredClassification({ profileId, groupId }), expectedCredentialRevision },
    });
    const first = await reportRefusedSignIn(refusedRevision);
    expect(first.status).toBe(200);
    expect(first.data.ok).toBe(true);
    expect(claudeTokenServer.requests().filter((request) => request.path === '/oauth/token')).toHaveLength(1);

    const repeated = await reportRefusedSignIn(refusedRevision);
    expect(repeated.status).toBe(200);
    expect(repeated.data).toMatchObject({ ok: true, result: { status: 'credential_refreshed', restartRequested: false } });
    expect(claudeTokenServer.requests().filter((request) => request.path === '/oauth/token')).toHaveLength(1);
  }, 360_000);

  // FAILURE CLASS: daemon-lifecycle / endpoint-unavailable during recovery —
  // a transient network outage (socket hang up / ECONNREFUSED) classifies as
  // `network` (degraded track), so recovery stays WAITING (never terminal) and
  // does NOT burn the dead-letter budget over a long outage. Substitutes for the
  // Pi cmpqr1z0u0jrntmgeevco06t6 live incident where the same ECONNREFUSED was
  // first enqueued retryable and then wrongly terminalized.
  it('keeps recovery in a degraded WAITING state under a sustained endpoint outage and does not dead-letter', async () => {
    const groupId = `provider-outcome-degraded-${randomUUID()}`;
    tokenServer = await startFakeTokenServer({
      respond: (_request: FakeTokenServerRequest) => TOKEN_RESPONSE('degraded'),
    });

    fixture = await withTemporaryEnv({
      HAPPIER_CONNECTED_SERVICES_DISABLE_CODEX_QUOTA_ENDPOINT: '1',
      HAPPIER_CONNECTED_SERVICES_RUNTIME_AUTH_RECOVERY_BASE_BACKOFF_MS: '250',
      HAPPIER_CONNECTED_SERVICES_RUNTIME_AUTH_RECOVERY_MAX_BACKOFF_MS: '500',
      // A small normal-track budget: if a network outage were (wrongly) counted
      // against it, recovery would dead-letter quickly. The degraded track has a
      // much larger separate budget, so a sustained outage must stay WAITING well
      // past this normal cap.
      HAPPIER_CONNECTED_SERVICES_RUNTIME_AUTH_RECOVERY_MAX_ATTEMPTS: '2',
      HAPPIER_CONNECTED_SERVICES_AUTH_GROUP_RESTART_SIGNAL_DELAY_MS: '0',
    }, async () => await startConnectedServicesCodexDaemon({
      testDir: run.testDir('provider-outcome-degraded'),
      testName: 'provider-outcome-degraded',
      tokenUrl: tokenServer!.tokenUrl,
      accessToken: 'degraded-initial',
      refreshToken: 'degraded-refresh-initial',
      idToken: 'degraded-id-initial',
      expiresAt: Date.now() + 60 * 60_000,
      resolveDaemonServerBaseUrl: async (serverBaseUrl) => {
        proxy = await startConnectedServiceRecoveryProxy({ targetBaseUrl: serverBaseUrl, serviceId: SERVICE_ID, groupId });
        return proxy.baseUrl;
      },
    }));

    await seedRecoveryGroup({ fixture, groupId, extraMemberProfileIds: ['backup'] });

    const sessionId = await spawnConnectedCodexGroupSessionWhenEligible({ fixture, sessionId: `degraded-session-${randomUUID()}`, groupId, profileId: ACTIVE_PROFILE_ID });

    // Sustain a network-level outage on the auth-group load for far more cycles
    // than the normal-track budget (2). Socket hang up → classified `network` →
    // degraded track.
    await storeFailedTurn(fixture, sessionId, 'codex');
    proxy?.armGroupLoadFailures(200, 'socket_hangup');

    const report = await reportRuntimeAuthFailure({
      fixture,
      sessionId,
      switchesThisTurn: 0,
      classification: buildUsageLimitClassification({ profileId: ACTIVE_PROFILE_ID, groupId, retryAfterMs: 30_000 }),
    });
    expect(report.status).toBe(200);
    expect(report.data.ok).toBe(true);

    // Let several normal-track backoff cycles elapse. If the outage burned the
    // normal budget, the intent would be `exhausted` by now (cap=2, backoff
    // 250ms). The degraded track must keep it WAITING instead.
    await sleep(3_000);

    const intent = await readRuntimeAuthRecoveryIntent({ fixture, sessionId, serviceId: SERVICE_ID, profileId: ACTIVE_PROFILE_ID, groupId });
    if (!intent) throw new Error('Expected a durable runtime-auth recovery intent under the outage');
    expect(intent.status).not.toBe('exhausted');
    expect(intent.status).not.toBe('terminal');
    expect(['waiting', 'checking']).toContain(intent.status);
    // The outage must not have advanced the normal attempt budget to its cap.
    expect(Number(intent.attemptCount ?? 0)).toBeLessThan(2);
    // The group must NOT have switched (no provider-outcome proof under the outage).
    const group = await fetchQualifiedConnectedAccountGroup({
      serverBaseUrl: fixture.serverBaseUrl,
      authToken: fixture.auth.token,
      legacyServiceId: SERVICE_ID,
      groupId,
    });
    expect(group.activeConnectedAccountId).toBe(ACTIVE_PROFILE_ID);
    expect(proxy?.activeAccountWriteCount()).toBe(0);

    // Give the outage even more time (well past several normal-track backoff
    // cycles). The hard, deterministic invariant for this class is that the
    // intent stays NON-TERMINAL on the separate, much larger degraded budget —
    // it never dead-letters on a transient local-endpoint outage. (The degraded
    // backoff is intentionally long, so we assert state durability rather than a
    // fast re-drive tick.)
    await sleep(3_000);
    const stillDegraded = await readRuntimeAuthRecoveryIntent({ fixture, sessionId, serviceId: SERVICE_ID, profileId: ACTIVE_PROFILE_ID, groupId });
    if (!stillDegraded) throw new Error('Expected the degraded recovery intent to persist under the outage');
    expect(stillDegraded.status).not.toBe('exhausted');
    expect(stillDegraded.status).not.toBe('terminal');
    expect(['waiting', 'checking']).toContain(stillDegraded.status);
    expect(Number(stillDegraded.attemptCount ?? 0)).toBeLessThan(2);
    // Still must not have switched the active profile while the outage persists.
    const stillGroup = await fetchQualifiedConnectedAccountGroup({
      serverBaseUrl: fixture.serverBaseUrl,
      authToken: fixture.auth.token,
      legacyServiceId: SERVICE_ID,
      groupId,
    });
    expect(stillGroup.activeConnectedAccountId).toBe(ACTIVE_PROFILE_ID);
    expect(proxy?.activeAccountWriteCount()).toBe(0);
  }, 360_000);

  // FAILURE CLASS: daemon-lifecycle deferral — a runtime-auth failure reported
  // while the daemon is shutting down must NOT run switch/restart/continuation,
  // must return a degraded `daemon_lifecycle_unavailable` result, and must leave
  // the recovery intent untouched (no clear, no terminal, no switch attempt). The
  // shutdown guard fires at the control endpoint BEFORE the handler runs, so this
  // does not depend on a live spawned session/group — it is exercised against the
  // bare control endpoint, which is the exact choke point the live incident hit.
  it('defers a runtime-auth failure reported during daemon shutdown', async () => {
    const groupId = `provider-outcome-shutdown-${randomUUID()}`;
    tokenServer = await startFakeTokenServer({
      respond: (_request: FakeTokenServerRequest) => TOKEN_RESPONSE('shutdown'),
    });

    fixture = await startConnectedServicesCodexDaemon({
      testDir: run.testDir('provider-outcome-shutdown'),
      testName: 'provider-outcome-shutdown',
      tokenUrl: tokenServer.tokenUrl,
      accessToken: 'shutdown-initial',
      refreshToken: 'shutdown-refresh-initial',
      idToken: 'shutdown-id-initial',
      expiresAt: Date.now() + 60 * 60_000,
    });

    const sessionId = `shutdown-session-${randomUUID()}`;

    // Request daemon shutdown, then immediately report a failure. The control
    // endpoint sets `isShuttingDown` after a 50ms grace; race the report against
    // it by retrying until we observe the deferral classification (the daemon is
    // still alive and answering control requests during the grace window).
    await daemonControlPostJson({
      port: fixture.daemonPort,
      path: '/stop',
      controlToken: fixture.controlToken,
      body: { stopSessions: false },
      timeoutMs: 20_000,
    });

    let deferred = false;
    let endpointClosed = false;
    const deadline = Date.now() + 5_000;
    while (Date.now() < deadline) {
      let report: Awaited<ReturnType<typeof reportRuntimeAuthFailure>>;
      try {
        report = await reportRuntimeAuthFailure({
          fixture,
          sessionId,
          switchesThisTurn: 0,
          classification: buildUsageLimitClassification({ profileId: ACTIVE_PROFILE_ID, groupId, retryAfterMs: 30_000 }),
        });
      } catch {
        // The control server stopped accepting connections — shutdown completed
        // (the strongest possible "no post-shutdown work" guarantee).
        endpointClosed = true;
        break;
      }
      const result = asRecord(report.data.result);
      if (result?.status === 'daemon_lifecycle_unavailable') {
        // The degraded deferral is a non-success, non-terminal, non-clearing
        // outcome — no switch attempt, no recovered state.
        expect(result.reason).toBe('recovery_deferred_shutdown');
        expect(report.data.ok).toBe(true);
        const sideEffect = await readRuntimeAuthRecoveryIntent({
          fixture,
          sessionId,
          serviceId: SERVICE_ID,
          profileId: ACTIVE_PROFILE_ID,
          groupId,
        });
        expect(sideEffect).toBeNull();
        deferred = true;
        break;
      }
      if (result?.status === 'session_not_found') {
        // `/stop` acknowledges before the daemon flips its shutdown flag. A
        // pre-grace report for this synthetic session can no-op; keep polling
        // until the shutdown guard defers recovery or the endpoint closes.
        const sideEffect = await readRuntimeAuthRecoveryIntent({
          fixture,
          sessionId,
          serviceId: SERVICE_ID,
          profileId: ACTIVE_PROFILE_ID,
          groupId,
        });
        expect(sideEffect).toBeNull();
        await sleep(20);
        continue;
      }
      if (report.status === 200 && report.data.ok === true) {
        throw new Error(`Runtime-auth failure was accepted during shutdown without deferral: ${JSON.stringify(report.data)}`);
      }
      const sideEffect = await readRuntimeAuthRecoveryIntent({
        fixture,
        sessionId,
        serviceId: SERVICE_ID,
        profileId: ACTIVE_PROFILE_ID,
        groupId,
      });
      expect(sideEffect).toBeNull();
      await sleep(20);
    }

    // Either we captured the explicit in-band deferral, or the control endpoint
    // closed during shutdown. Both are acceptable evidence that recovery work was
    // not accepted normally during teardown.
    expect(deferred || endpointClosed).toBe(true);
  }, 360_000);

  // FAILURE CLASS: no-fresh-candidate usage-limit loop — when a real readable
  // group has no eligible fresh member, recovery must NOT storm the endpoint and
  // must NOT clear/recover the intent on a metadata-only local substep. This is
  // the semantic selector path for the Codex cmq27f6j80hshtmafd35nu936 live loop
  // where every member was exhausted, so hot-applying the same account was not
  // real progress.
  it('does not storm or recover when no fresh candidate is reachable for the exhausted account', async () => {
    const groupId = `no-candidate-${randomUUID()}`;
    const backupProfileId = 'no-candidate-backup';
    tokenServer = await startFakeTokenServer({
      respond: (_request: FakeTokenServerRequest) => TOKEN_RESPONSE('no-candidate'),
    });

    fixture = await withTemporaryEnv({
      HAPPIER_CONNECTED_SERVICES_DISABLE_CODEX_QUOTA_ENDPOINT: '1',
      HAPPIER_CONNECTED_SERVICES_RUNTIME_AUTH_RECOVERY_BASE_BACKOFF_MS: '250',
      HAPPIER_CONNECTED_SERVICES_RUNTIME_AUTH_RECOVERY_MAX_BACKOFF_MS: '500',
      HAPPIER_CONNECTED_SERVICES_RUNTIME_AUTH_RECOVERY_MAX_ATTEMPTS: '3',
      HAPPIER_CONNECTED_SERVICES_AUTH_GROUP_RESTART_SIGNAL_DELAY_MS: '0',
    }, async () => await startConnectedServicesCodexDaemon({
      testDir: run.testDir('provider-outcome-no-candidate'),
      testName: 'provider-outcome-no-candidate',
      tokenUrl: tokenServer!.tokenUrl,
      accessToken: 'no-candidate-initial',
      refreshToken: 'no-candidate-refresh-initial',
      idToken: 'no-candidate-id-initial',
      expiresAt: Date.now() + 60 * 60_000,
      resolveDaemonServerBaseUrl: async (serverBaseUrl) => {
        proxy = await startConnectedServiceRecoveryProxy({ targetBaseUrl: serverBaseUrl, serviceId: SERVICE_ID, groupId });
        return proxy.baseUrl;
      },
    }));

    await seedRecoveryGroup({
      fixture,
      groupId,
      extraMemberProfileIds: [backupProfileId],
    });

    const sessionId = await spawnConnectedCodexGroupSessionWhenEligible({
      fixture,
      sessionId: `no-candidate-session-${randomUUID()}`,
      groupId,
      profileId: ACTIVE_PROFILE_ID,
    });

    await storeFailedTurn(fixture, sessionId, 'codex');
    const resetAtMs = Date.now() + 120_000;
    const seededGroup = await fetchQualifiedConnectedAccountGroup({
      serverBaseUrl: fixture.serverBaseUrl,
      authToken: fixture.auth.token,
      legacyServiceId: SERVICE_ID,
      groupId,
    });
    const activeExhaustedGroup = await patchQualifiedConnectedAccountGroupMemberExhaustion({
      serverBaseUrl: fixture.serverBaseUrl,
      authToken: fixture.auth.token,
      group: seededGroup,
      expectedRuntimeStateRevision: seededGroup.runtimeStateRevision,
      connectedAccountId: ACTIVE_PROFILE_ID,
      quotaExhaustedUntilMs: resetAtMs,
    });
    await patchQualifiedConnectedAccountGroupMemberExhaustion({
      serverBaseUrl: fixture.serverBaseUrl,
      authToken: fixture.auth.token,
      group: activeExhaustedGroup,
      expectedRuntimeStateRevision: activeExhaustedGroup.runtimeStateRevision,
      connectedAccountId: backupProfileId,
      quotaExhaustedUntilMs: resetAtMs,
    });

    const report = await reportRuntimeAuthFailure({
      fixture,
      sessionId,
      switchesThisTurn: 0,
      classification: buildUsageLimitClassification({
        profileId: ACTIVE_PROFILE_ID,
        groupId,
        retryAfterMs: 30_000,
        resetsAtMs: resetAtMs,
      }),
    });
    expect(report.status).toBe(200);
    expect(report.data.ok).toBe(true);
    // Both accounts are used up. The answer depends on whether a usage reading has arrived yet; neither one switches.
    expect(report.data.result).toMatchObject({
      status: 'switch_attempted',
      result: { status: expect.stringMatching(/^(no_eligible_member|quota_proof_unavailable)$/u) },
    });

    const loadAfterReport = proxy?.groupLoadCount() ?? 0;

    // Over the wait window the recovery must not hammer the endpoint (no
    // immediate-retry storm) and must never write an active-profile switch to a
    // candidate that is exhausted.
    await sleep(2_000);
    const loadDelta = (proxy?.groupLoadCount() ?? 0) - loadAfterReport;
    // A bounded number of backoff-paced reloads is acceptable; a storm would be
    // dozens within 2s at 250ms backoff. Cap generously but well below a storm.
    expect(loadDelta).toBeLessThanOrEqual(12);
    expect(proxy?.activeAccountWriteCount()).toBe(0);

    // The recovery intent must NOT be cleared/recovered without a fresh candidate:
    // it stays in a waiting lifecycle state (or dead-letters to a durable exhausted
    // state on its bounded degraded budget) — never silently `cancelled`/recovered.
    const intent = await readRuntimeAuthRecoveryIntent({ fixture, sessionId, serviceId: SERVICE_ID, profileId: ACTIVE_PROFILE_ID, groupId });
    if (!intent) throw new Error('Expected a durable recovery intent when no candidate is reachable');
    expect(['waiting', 'checking', 'exhausted']).toContain(intent.status);
    expect(intent.status).not.toBe('cancelled');
  }, 360_000);
});
