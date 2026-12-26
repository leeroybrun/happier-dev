import { ConnectedServiceAuthGroupPolicyV2Schema } from '@happier-dev/protocol';
import { accountSettingsParse } from '@happier-dev/protocol/account/settings/accountSettings';
import { QualifiedConnectedAccountProfileV4Schema } from '@happier-dev/protocol/connect/qualified-connected-account-projections';
import { FeaturesResponseSchema } from '@happier-dev/protocol/features/payload/featuresResponseSchema';
import { resetServerFeaturesClientForTests } from '@/features/serverFeaturesClient';
import { createProviderAccountUsageStore } from '../connectedServices/accountUsage/store';
import { ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore } from '../connectedServices/accountGroups/quotas/ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore';
import { InMemoryConnectedServiceAuthGroupSwitchLeaseRegistry } from '../connectedServices/accountGroups/switching/ConnectedServiceAuthGroupSwitchCoordinator';
import { startDaemonConnectedServiceRuntime } from './startDaemonRuntimeBootstrap';
import axios, { AxiosError } from 'axios';
import { afterEach, expect, it, onTestFinished, vi } from 'vitest';
import { ApiClient } from '@/api/api';
import { fetchAccountEncryptionCurrentness } from '@/api/client/accountEncryptionCurrentness';
import { listQualifiedConnectedAccountsV4 } from '@/api/client/qualifiedConnectedAccountApi';
import { createBuiltInQualifiedRefreshHarness } from '../connectedServices/refresh/ConnectedServiceRefreshCoordinator.qualifiedRefresh.testkit';
import { ConnectedServiceRefreshCoordinator } from '../connectedServices/refresh/ConnectedServiceRefreshCoordinator';
import { ConnectedServiceQuotasCoordinator, type QualifiedConnectedAccountQuotaRuntime } from '../connectedServices/quotas/ConnectedServiceQuotasCoordinator';
import { startConnectedServiceRefreshLoop } from '../connectedServices/refresh/startConnectedServiceRefreshLoop';
import { startConnectedServiceQuotasLoop } from '../connectedServices/quotas/startConnectedServiceQuotasLoop';
import { ConnectedServiceRuntimeRegistry } from '../connectedServices/runtimeRegistry/registry';
import { createConnectedServiceQuotaLoopCoordinator, createConnectedServiceRefreshLoopCoordinator } from './connectedServiceLoopCoordinators';

async function createDueQuotaRuntime(): Promise<QualifiedConnectedAccountQuotaRuntime> {
  const runtime = await createBuiltInQualifiedRefreshHarness();
  onTestFinished(() => runtime.dispose());
  const profile = QualifiedConnectedAccountProfileV4Schema.parse({ ref: runtime.account,
    status: 'needs_reauth', authenticationModeId: 'oauth', revisionSemantics: 'revisioned',
    credentialRevision: runtime.firstRevision, configurationReady: true, configurationRevision: null });
  return { establishedRuntimeOwner: runtime.establishedRuntimeOwner, resolvePeerClass: () => 'advertised_v4',
    // The test Home has one unscheduled retained quota row to inspect on the first pass.
    listScheduledAccounts: async () => [profile], readQuota: async () => null };
}

afterEach(() => vi.restoreAllMocks());

it.each(['refresh', 'quota', 'quota-currentness'] as const)('cancels the startup %s adapter while its Home read is pending', async mode => {
  const credentials = { token: 'startup-loop-cancellation-fixture', encryption: null };
  const api = await ApiClient.create(credentials);
  let entered!: () => void;
  const requestEntered = new Promise<void>(resolve => { entered = resolve; });
  const releaseReads = new Set<() => void>();
  let requestSignal: AbortSignal | undefined;
  let reads = 0;
  let activeReads = 0;
  // Home HTTP is substituted; the startup adapter, interval loop, coordinator
  // and HTTP client below it all execute their real implementations.
  vi.spyOn(axios, 'get').mockImplementation(async (url, config) => {
    const path = new URL(String(url)).pathname;
    if (path === '/v1/account/encryption/currentness' || path === '/v1/account/encryption') {
      const block = mode === 'refresh' ? !path.endsWith('/currentness') : path.endsWith('/currentness');
      if (block) {
        reads++; activeReads++;
        requestSignal = config?.signal instanceof AbortSignal ? config.signal : undefined;
        entered();
        try {
          await new Promise<void>((resolve, reject) => {
            const abort = () => reject(requestSignal?.reason);
            releaseReads.add(() => { requestSignal?.removeEventListener('abort', abort); resolve(); });
            requestSignal?.addEventListener('abort', abort, { once: true });
            if (requestSignal?.aborted) abort();
          });
        } finally { activeReads--; }
      }
      return { status: 200, data: path.endsWith('/currentness')
        ? { mode: 'plain', version: 1, signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 0 }
        : { mode: 'plain', updatedAt: 0 } };
    }
    return { status: 404, data: null };
  });
  const refresh = new ConnectedServiceRefreshCoordinator({ api, credentials, machineIdProvider: () => 'machine',
    activeServerDir: '/fixture/active', baseDir: '/fixture/base', refreshWindowMs: 60_000, refreshLeaseMs: 30_000, now: Date.now });
  refresh.registerSpawnTarget({ pid: 100, agentId: 'codex', materializationKey: 'startup-cancellation',
    connectedServicesBindingsRaw: { v: 1, bindingsByServiceId: {
      'openai-codex': { source: 'connected', profileId: 'work' },
    } } });
  const quota = new ConnectedServiceQuotasCoordinator({ api, credentials,
    ...(mode !== 'refresh' ? { qualifiedConnectedAccountRuntime: await createDueQuotaRuntime() } : {}),
    now: Date.now, randomBytes: length => new Uint8Array(length) });
  const common = { enabled: true, tickMs: 60_000, runImmediately: true, onTickError() {} };
  const loop = mode === 'refresh'
    ? startConnectedServiceRefreshLoop({ ...common,
      coordinator: createConnectedServiceRefreshLoopCoordinator({ coordinator: refresh, skipQualified: false }) })
    : startConnectedServiceQuotasLoop({ ...common,
      coordinator: createConnectedServiceQuotaLoopCoordinator({ coordinator: quota,
        ...(mode === 'quota-currentness' ? { isAccountRuntimeCurrent: async (signal?: AbortSignal) => {
          await fetchAccountEncryptionCurrentness({ token: credentials.token, signal });
          return true;
        } } : {}),
      }) });
  if (!loop) throw new Error('Missing startup loop');
  try {
    await requestEntered;
    const stopping = loop.stop();
    expect(requestSignal?.aborted, 'The startup adapter must carry Stop cancellation to Home I/O').toBe(true);
    await stopping;
    expect(activeReads).toBe(0);
    expect(reads).toBe(1);
  } finally {
    for (const release of releaseReads) release();
    await loop.stop();
  }
});

it('coalesces startup quota wakes until the failed Home admission is due again', async () => {
  const qualifiedConnectedAccountRuntime = await createDueQuotaRuntime();
  vi.useFakeTimers();
  const beganAt = Date.now();
  const tickMs = 60_000;
  const credentials = { token: 'startup-quota-wake-fixture', encryption: null };
  const registry = new ConnectedServiceRuntimeRegistry();
  const attempts: number[] = [];
  const failures: Array<{ error: unknown; wakeReason: unknown }> = [];
  let rejectFirstAdmission!: (reason: unknown) => void;
  const firstAdmission = new Promise<never>((_, reject) => { rejectFirstAdmission = reject; });
  const api = await ApiClient.create(credentials);
  vi.spyOn(axios, 'get').mockImplementation(async url => {
    const path = new URL(String(url)).pathname;
    if (path === '/v1/account/encryption/currentness') {
      attempts.push(Date.now() - beganAt);
      if (attempts.length === 1) return await firstAdmission;
      return { status: 200, data: { mode: 'plain', version: 1, signingKeyFingerprint: null,
        contentKeyFingerprint: null, updatedAt: 0 } };
    }
    if (path === '/v1/account/encryption') return { status: 200, data: { mode: 'plain', updatedAt: 0 } };
    throw new Error(`Unexpected startup quota read: ${path}`);
  });
  const quota = new ConnectedServiceQuotasCoordinator({ api, credentials, qualifiedConnectedAccountRuntime,
    now: Date.now, randomBytes: length => new Uint8Array(length) });
  const loop = startConnectedServiceQuotasLoop({
    enabled: true, tickMs, runImmediately: true, startupWakeReason: 'requester-startup',
    onTickError: (error, wakeReason) => { failures.push({ error, wakeReason }); },
    subscribeWake: listener => registry.subscribeTargetRegistrations(() => listener(undefined, 'registration')),
    coordinator: createConnectedServiceQuotaLoopCoordinator({ coordinator: quota }),
  })!;
  const registerTarget = (pid: number) => registry.registerTarget({ pid, agentId: null,
    materializationKey: `startup-quota-wake-${pid}`, connectedServicesBindingsRaw: { v: 1, bindingsByServiceId: {} } });
  try {
    await vi.advanceTimersByTimeAsync(0);
    expect(attempts).toEqual([0]);
    for (let pid = 100; pid < 120; pid++) registerTarget(pid);
    rejectFirstAdmission(new DOMException('Home admission aborted', 'AbortError'));
    await vi.advanceTimersByTimeAsync(100);
    for (let pid = 120; pid < 140; pid++) registerTarget(pid);
    await vi.advanceTimersByTimeAsync(900);
    expect(failures).toEqual([{
      error: expect.objectContaining({ code: 'account_encryption_currentness_unavailable' }),
      wakeReason: 'requester-startup',
    }]);
    expect(attempts, 'one startup attempt in the first second despite forty wakes').toEqual([0]);
    loop.pause();
    registerTarget(140);
    loop.resume();
    await vi.advanceTimersByTimeAsync(tickMs - 1_001);
    expect(attempts, 'the forced rerun also respects the failure deadline after resume').toEqual([0]);
    await vi.advanceTimersByTimeAsync(1);
    expect(attempts, 'the due automatic and forced work share one admission').toEqual([0, tickMs]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(attempts).toEqual([0, tickMs]);
    registerTarget(141);
    await vi.advanceTimersByTimeAsync(0);
    expect(attempts, 'an ordinary wake after recovery does not read storage for a parked row').toEqual([0, tickMs]);
  } finally {
    await loop.stop();
    vi.useRealTimers();
  }
});

it('does not start quota reads for thirteen requester recoveries without a live quota target', async () => {
  const qualified = await createBuiltInQualifiedRefreshHarness();
  vi.useFakeTimers();
  const listScheduledAccounts = vi.fn(async (_service?: unknown, _signal?: AbortSignal) => []);
  const credentials = { token: 'startup-requester-recovery-fixture', encryption: null };
  const api = await ApiClient.create(credentials);
  const registry = new ConnectedServiceRuntimeRegistry();
  const observedErrors: unknown[] = [];
  const active: NonNullable<Awaited<ReturnType<typeof startDaemonConnectedServiceRuntime>>['connectedServiceQuotasLoopHandle']>[] = [];
  const release = new AbortController();
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () => new Response(JSON.stringify(FeaturesResponseSchema.parse({
    features: { connectedServices: { enabled: true, quotas: { enabled: true } } }, capabilities: {},
  })))));
  resetServerFeaturesClientForTests();
  vi.spyOn(axios, 'get').mockImplementation(async url => {
    const path = new URL(String(url)).pathname;
    if (path !== '/v1/account/encryption/currentness') throw new Error(`Unexpected requester quota read: ${path}`);
    return { status: 200, data: { mode: 'plain', version: 1, updatedAt: 1,
      signingKeyFingerprint: null, contentKeyFingerprint: null,
      recipientEnvelopeReadiness: { status: 'unavailable', reason: 'plain_account' } } };
  });
  const input = {
    api, credentials, machineId: 'machine', machineIdProvider: () => 'machine',
    runtimeId: 'startup-requester-recovery', activeServerDir: '/fixture/active', happyHomeDir: '/fixture/home',
    processEnv: { HAPPIER_CONNECTED_SERVICES_REFRESH_ENABLED: 'false' },
    trackedSessionsByKey: new Map(), connectedServiceRuntimeRegistry: registry,
    providerAccountUsageStore: createProviderAccountUsageStore(),
    connectedServiceRuntimeQuotaSnapshots: new ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore(),
    connectedServiceAuthGroupPreTurnSwitchCoordinator: {
      credentialHealthSwitchLeases: new InMemoryConnectedServiceAuthGroupSwitchLeaseRegistry(),
      switchBeforeTurn: vi.fn(async () => ({ status: 'session_not_found' as const })),
      applyCommittedGeneration: vi.fn(async () => ({ reconciliationDisposition: 'failed' as const, errorCode: 'session_not_found' })),
      applyCredentialUpdate: vi.fn(async () => ({ status: 'failed' as const, errorCode: 'session_not_found' })),
    },
    logger: { debug: (_message: string, detail?: unknown) => observedErrors.push(detail), info() {}, warn() {} },
    qualifiedConnectedAccountEstablishedRuntimeOwner: qualified.establishedRuntimeOwner,
    resolveQualifiedConnectedAccountPeerClass: () => 'advertised_v4',
    listScheduledQualifiedConnectedAccounts: listScheduledAccounts,
    quotaStartupSignal: release.signal,
    accountSettingsSnapshot: () => ({ source: 'network' as const, settings: accountSettingsParse({}),
      settingsVersion: 1, loadedAtMs: Date.now(), settingsSecretsReadKeys: [] }),
  } satisfies Parameters<typeof startDaemonConnectedServiceRuntime>[0];
  const registerTarget = (sessionId: string, pid: number) => registry.registerTarget({
    pid, sessionId, agentId: 'codex', materializationKey: sessionId,
    connectedServicesBindingsRaw: { v: 1, bindingsByServiceId: { 'openai-codex': { source: 'connected', profileId: 'work' } } },
  });
  const createRequesterLoop = async (readRequesterQuotaStartupSessionId: () => string | null) => {
    // The production requester registry can also see other Sessions on this Account.
    const scopedRegistry = registry.scopeToRequester(() => true);
    const runtime = await startDaemonConnectedServiceRuntime({ ...input, readRequesterQuotaStartupSessionId, connectedServiceRuntimeRegistry: scopedRegistry });
    const handle = runtime.connectedServiceQuotasLoopHandle;
    if (!handle) throw new Error('Requester quota loop did not start');
    active.push(handle);
    return handle;
  };
  const startupReads = () => listScheduledAccounts.mock.calls.filter(([, signal]) => signal === release.signal);
  const quotaPasses = () => listScheduledAccounts.mock.calls.filter(([, signal]) => signal !== release.signal);
  try {
    registerTarget('other-session-on-the-same-account', 99);
    const recovered = await Promise.all(Array.from({ length: 13 }, (_, index) => createRequesterLoop(() => `archived-${index}`)));
    await vi.advanceTimersByTimeAsync(10);
    await Promise.all(recovered.map(handle => handle.stop()));
    expect(listScheduledAccounts, 'cold requester contexts must not hydrate another Session’s quota inventory').not.toHaveBeenCalled();
    expect(observedErrors.filter(error => typeof error === 'object' && error !== null && 'wakeReason' in error)).toEqual([]);

    let boundSessionId: string | null = null;
    await createRequesterLoop(() => boundSessionId);
    boundSessionId = 'live';
    registerTarget(boundSessionId, 100);
    await vi.advanceTimersByTimeAsync(0);
    expect(startupReads(), 'own Session registration admits startup hydration').toHaveLength(1);
    expect(quotaPasses(), 'an actual requester registration immediately admits its quota pass').toHaveLength(1);

    await createRequesterLoop(() => 'other-session-on-the-same-account');
    await vi.advanceTimersByTimeAsync(0);
    expect(startupReads()).toHaveLength(2);
    expect(quotaPasses(), 'a requester with an already registered target reads immediately').toHaveLength(2);
  } finally {
    release.abort();
    await Promise.all(active.map(handle => handle.stop()));
    vi.unstubAllGlobals();
    resetServerFeaturesClientForTests();
    vi.useRealTimers();
    await qualified.dispose();
  }
});


it('keeps bound credential refresh runnable while quota hydration waits for reconnect', async () => {
  const qualified = await createBuiltInQualifiedRefreshHarness();
  const credentials = { token: 'startup-quota-timeout-refresh-fixture', encryption: null };
  const api = await ApiClient.create(credentials);
  const registry = new ConnectedServiceRuntimeRegistry();
  const lifetime = new AbortController();
  const listScheduledAccounts = vi.fn(async (_service?: unknown, _signal?: AbortSignal) => []);
  listScheduledAccounts.mockRejectedValueOnce(new AxiosError('timeout of 30000ms exceeded', AxiosError.ECONNABORTED));
  const readBoundCredential = vi.fn();
  const warn = vi.fn();
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () => new Response(JSON.stringify(FeaturesResponseSchema.parse({
    features: { connectedServices: { enabled: true, quotas: { enabled: true } } }, capabilities: {},
  })))));
  resetServerFeaturesClientForTests();
  vi.spyOn(axios, 'get').mockImplementation(async url => {
    const path = new URL(String(url)).pathname;
    if (path === '/v1/account/encryption') return { status: 200, data: { mode: 'plain', updatedAt: 0 } };
    if (path === '/v4/connect/qualified/credential') {
      readBoundCredential();
      return { status: 404, data: { error: 'connect_credential_not_found' } };
    }
    throw new Error(`Unexpected connected account read: ${path}`);
  });
  registry.registerTarget({ pid: 101, sessionId: 'live', agentId: 'codex', materializationKey: 'live',
    connectedServicesBindingsRaw: { v: 1, bindingsByServiceId: { 'openai-codex': { source: 'connected', profileId: 'work' } } } });
  const runtime = await startDaemonConnectedServiceRuntime({
    api, credentials, machineId: 'machine', machineIdProvider: () => 'machine',
    runtimeId: 'startup-quota-timeout-refresh', activeServerDir: '/fixture/active', happyHomeDir: '/fixture/home',
    processEnv: {}, trackedSessionsByKey: new Map(), connectedServiceRuntimeRegistry: registry,
    providerAccountUsageStore: createProviderAccountUsageStore(),
    connectedServiceRuntimeQuotaSnapshots: new ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore(),
    connectedServiceAuthGroupPreTurnSwitchCoordinator: {
      credentialHealthSwitchLeases: new InMemoryConnectedServiceAuthGroupSwitchLeaseRegistry(),
      switchBeforeTurn: vi.fn(async () => ({ status: 'session_not_found' as const })),
      applyCommittedGeneration: vi.fn(async () => ({ reconciliationDisposition: 'failed' as const, errorCode: 'session_not_found' })),
      applyCredentialUpdate: vi.fn(async () => ({ status: 'failed' as const, errorCode: 'session_not_found' })),
    },
    logger: { debug() {}, info() {}, warn },
    qualifiedConnectedAccountEstablishedRuntimeOwner: qualified.establishedRuntimeOwner,
    resolveQualifiedConnectedAccountPeerClass: () => 'advertised_v4',
    // The injected peer supports the credential read but leaves this bound
    // health operation on the independent refresh path.
    resolveQualifiedConnectedAccountPeerOperationTransport: ({ operation }) => operation === 'credential_health'
      ? { kind: 'legacy', peerClass: 'revisioned_v2_v3', serviceId: 'openai-codex' }
      : { kind: 'v4' },
    listScheduledQualifiedConnectedAccounts: listScheduledAccounts,
    quotaStartupSignal: lifetime.signal,
    nativeAccountSettingsReady: Promise.resolve(true),
  });
  try {
    await vi.waitFor(() => expect(warn).toHaveBeenCalledOnce());
    expect(runtime.connectedServiceQuotasCoordinator).toBeNull();
    await vi.waitFor(() => expect(readBoundCredential, 'bound refresh must run while quota waits').toHaveBeenCalledOnce());
    expect(listScheduledAccounts.mock.calls.map(([, signal]) => signal)).toEqual([lifetime.signal]);
    runtime.setDaemonServerWorkOnline(false);
    runtime.setDaemonServerWorkOnline(true);
    expect(await runtime.quotaAutomationStatus).toBeNull();
    expect(runtime.connectedServiceQuotasCoordinator).toBe(runtime.connectedServiceQuotaRuntime);
    expect(listScheduledAccounts.mock.calls.filter(([, signal]) => signal === lifetime.signal)).toHaveLength(2);
  } finally {
    lifetime.abort();
    await runtime.connectedServiceRefreshLoopHandle?.stop();
    await runtime.connectedServiceQuotasLoopHandle?.stop();
    await runtime.connectedServiceQuotaRuntime?.disposeInBandQuotaPersistence();
    vi.unstubAllGlobals();
    resetServerFeaturesClientForTests();
    await qualified.dispose();
  }
});


it.each([
  { endpoint: 'accounts', failure: 503, recovery: 'reconnect' },
  { endpoint: 'groups', failure: 503, recovery: 'cadence' },
  { endpoint: 'groups', failure: 503, recovery: 'retry-after' },
  { endpoint: 'accounts', failure: 'unreachable', recovery: 'reconnect' },
  { endpoint: 'accounts', failure: 401, recovery: 'terminal' },
  { endpoint: 'groups', failure: 503, recovery: 'reconnect', poolConsent: true },
  { endpoint: 'groups', failure: 'unreadable', recovery: 'terminal', poolConsent: true },
] as const)('settles quota startup after Home $endpoint returns $failure ($recovery)', async (scenario) => {
  const { endpoint, failure, recovery } = scenario;
  const poolConsent = 'poolConsent' in scenario;
  const qualified = await createBuiltInQualifiedRefreshHarness();
  const credentials = { token: 'quota-startup-home-fixture', encryption: null };
  const api = await ApiClient.create(credentials);
  const lifetime = new AbortController();
  const cadenceMs = 60_000;
  const retryAfterSeconds = 120;
  const service = qualified.account.service;
  const profile = QualifiedConnectedAccountProfileV4Schema.parse({
    ref: qualified.account, status: 'connected', authenticationModeId: 'oauth',
    revisionSemantics: 'revisioned', credentialRevision: qualified.firstRevision,
    configurationReady: true, configurationRevision: null,
  });
  const inventory = { service, accounts: [profile] };
  const group = {
    v: 1, ref: { service, groupId: 'work' }, incarnation: 'fixture-group',
    displayName: 'Work', activeConnectedAccountId: qualified.account.accountId,
    generation: 1, runtimeStateRevision: 0, state: {},
    policy: ConnectedServiceAuthGroupPolicyV2Schema.parse({}), createdAt: 1, updatedAt: 1,
    members: [{ v: 1, connectedAccountId: qualified.account.accountId,
      priority: 1, enabled: true, state: {}, createdAt: 1, updatedAt: 1 }],
  };
  const failedPath = `/v4/connect/qualified/${endpoint}`;
  let failedReads = 0;
  let sourceReads = 0;

  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () => new Response(JSON.stringify(FeaturesResponseSchema.parse({
    features: { connectedServices: { enabled: true, quotas: { enabled: true } } }, capabilities: {},
  })))));
  resetServerFeaturesClientForTests();
  vi.spyOn(axios, 'get').mockImplementation(async url => {
    const path = new URL(String(url)).pathname;
    if (path === failedPath && failedReads++ === 0) {
      if (failure === 'unreachable') throw new AxiosError('Home unreachable', 'ECONNREFUSED');
      if (failure === 'unreadable') return { status: 200, data: {} };
      const error = new AxiosError('Home request failed');
      Object.assign(error, { response: { status: failure, data: {},
        headers: recovery === 'retry-after' ? { 'retry-after': String(retryAfterSeconds) } : {},
      } });
      throw error;
    }
    if (path === '/v4/connect/qualified/accounts') return { status: 200, data: inventory };
    if (path === '/v4/connect/qualified/groups') return { status: 200, data: { groups: [group] } };
    if (path === '/v4/connect/qualified/provider-account-usage/sources/resolve') {
      sourceReads++;
      return { status: 404, data: null };
    }
    throw new Error(`Unexpected Home read: ${path}`);
  });
  const runtime = await startDaemonConnectedServiceRuntime({
    api, credentials, machineId: 'machine', machineIdProvider: () => 'machine',
    runtimeId: 'quota-startup-home', activeServerDir: '/fixture/active', happyHomeDir: '/fixture/home',
    processEnv: { HAPPIER_CONNECTED_SERVICES_REFRESH_ENABLED: 'false',
      HAPPIER_CONNECTED_SERVICES_QUOTAS_TICK_MS: String(cadenceMs) },
    trackedSessionsByKey: new Map(),
    providerAccountUsageStore: createProviderAccountUsageStore(),
    connectedServiceRuntimeQuotaSnapshots: new ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore(),
    connectedServiceAuthGroupPreTurnSwitchCoordinator: {
      credentialHealthSwitchLeases: new InMemoryConnectedServiceAuthGroupSwitchLeaseRegistry(),
      switchBeforeTurn: async () => ({ status: 'session_not_found' }),
      applyCommittedGeneration: async () => ({ reconciliationDisposition: 'failed', errorCode: 'session_not_found' }),
      applyCredentialUpdate: async () => ({ status: 'failed', errorCode: 'session_not_found' }),
    },
    logger: { debug() {}, info() {}, warn() {} },
    qualifiedConnectedAccountEstablishedRuntimeOwner: qualified.establishedRuntimeOwner,
    resolveQualifiedConnectedAccountPeerClass: () => 'advertised_v4',
    ...(poolConsent ? {
      resolveConnectedAccountStatusConsent: async () => ({ service, agents: [], consent: { notice: 'Read usage for pool members.' } }),
    } : {}),
    listScheduledQualifiedConnectedAccounts: async (_service, signal) =>
      (await listQualifiedConnectedAccountsV4({ token: credentials.token, service, signal })).accounts,
    quotaStartupSignal: lifetime.signal,
    nativeAccountSettingsReady: Promise.resolve(true),
  });
  try {
    await vi.advanceTimersByTimeAsync(0);
    expect(failedReads).toBe(1);
    expect(runtime.connectedServiceQuotasCoordinator).toBeNull();

    if (recovery === 'cadence') {
      await vi.advanceTimersByTimeAsync(cadenceMs - 1);
      expect(failedReads).toBe(1);
      await vi.advanceTimersByTimeAsync(1);
    } else {
      runtime.setDaemonServerWorkOnline(false);
      runtime.setDaemonServerWorkOnline(true);
      if (recovery === 'retry-after') {
        await vi.advanceTimersByTimeAsync(retryAfterSeconds * 1_000 - 1);
        expect(failedReads).toBe(1);
        await vi.advanceTimersByTimeAsync(1);
      }
    }

    if (recovery === 'terminal') {
      expect(await runtime.quotaAutomationStatus).toEqual({ status: 'unavailable', reason: 'usage_hydration_failed' });
      await vi.advanceTimersByTimeAsync(cadenceMs);
      expect(failedReads).toBe(1);
      return;
    }
    expect(await runtime.quotaAutomationStatus).toBeNull();
    expect(runtime.connectedServiceQuotasCoordinator).toBe(runtime.connectedServiceQuotaRuntime);
    expect(sourceReads).toBeGreaterThan(0);
  } finally {
    lifetime.abort();
    await runtime.connectedServiceQuotasLoopHandle?.stop();
    await runtime.connectedServiceQuotaRuntime?.disposeInBandQuotaPersistence();
    vi.unstubAllGlobals();
    resetServerFeaturesClientForTests();
    vi.useRealTimers();
    await qualified.dispose();
  }
});
