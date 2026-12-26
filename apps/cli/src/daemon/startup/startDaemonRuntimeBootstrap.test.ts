import { HOST_CONNECTED_ACCOUNT_SERVICE_REF_V1 } from '@happier-dev/protocol/connect/qualified-connected-account-persistence';
import * as tailscaleCommands from '@happier-dev/cli-common/tailscale';
import { InMemoryConnectedServiceAuthGroupSwitchLeaseRegistry } from "@/daemon/connectedServices/accountGroups/switching/ConnectedServiceAuthGroupSwitchCoordinator";
import { randomBytes } from 'node:crypto';
import { AxiosError } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { startDaemonRuntimeBootstrap } from './startDaemonRuntimeBootstrap';
import { ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore } from '../connectedServices/accountGroups/quotas/ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore';
import { createProviderAccountUsageStore } from '../connectedServices/accountUsage/store';
import { ConnectedServiceRuntimeRegistry } from '../connectedServices/runtimeRegistry/registry';
import { startConnectedServiceQuotasLoop } from '../connectedServices/quotas/startConnectedServiceQuotasLoop';
import { startConnectedServiceRefreshLoop } from '../connectedServices/refresh/startConnectedServiceRefreshLoop';
import {
  QualifiedConnectedAccountCredentialSnapshotV4Schema,
  sealQualifiedConnectedAccountContentEnvelope,
  type QualifiedConnectedAccountProfileV4,
  type QualifiedConnectedAccountServiceRef,
} from '@happier-dev/protocol';
import { createSessionNotificationContextFixture } from '@/testkit/backends/sessionFixtures';
import { HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY } from '../connectedServices/connectedServiceChildEnvironment';
import {
  buildConnectedServiceAuthGroupCommittedGenerationFact,
  type ConnectedServiceCommittedGenerationApplyResult,
} from '../connectedServices/sessionAuthSwitch/connectedServiceAuthSwitchOutcome';
import { resetServerFeaturesClientForTests } from '@/features/serverFeaturesClient';
import { FeaturesResponseSchema } from '@happier-dev/protocol/features/payload/featuresResponseSchema';
import { createManagedActivityInventory } from '../lifecycle/managedActivity';
import { reserveEphemeralPort } from '@/testkit/http/portUtils';
import { RpcHandlerManager } from '@/api/rpc/RpcHandlerManager';
import { registerMachinePreparedTransferRpcHandlers } from '@/api/machine/rpcHandlers.preparedTransfers';
import { createFiniteTransferRecipient, openFiniteTransfer } from '@happier-dev/transfers/node';
import { PreparedTransferRpcResponseV1Schema } from '@happier-dev/protocol/machines/transfer/preparedTransferRpcV1';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';
// The daemon owner verifies the running closure; these fixtures run from source.
const UNVERIFIED_RUNTIME = { entrypoint: null, tree: null, builtAt: null, manifestVerified: false } as const;

const healthSwitchContext = { credentialHealthSwitchLeases: new InMemoryConnectedServiceAuthGroupSwitchLeaseRegistry<import("@happier-dev/protocol").QualifiedConnectedAccountServiceRef>(), };

const sessionsHttp = vi.hoisted(() => ({
  fetchSessionByIdCompat: vi.fn(),
}));
const composerMediaStageMaintenance = vi.hoisted(() => ({
  runActiveDaemonComposerMediaStageStartupMaintenance: vi.fn(async () => undefined),
}));
const qualifiedConnectedAccountApi = vi.hoisted(() => ({
  listAccounts: vi.fn(async ({ service }: { service: QualifiedConnectedAccountServiceRef }) => ({
    service,
    accounts: [] as QualifiedConnectedAccountProfileV4[],
  })),
  listGroups: vi.fn(async () => ({ groups: [] })),
  resolveUsageSource: vi.fn(async () => null),
  readUsageRecord: vi.fn(async () => null),
  readCredential: vi.fn<typeof import('@/api/client/qualifiedConnectedAccountApi')['readQualifiedConnectedAccountCredentialV4']>(),
}));

vi.mock('@/session/transport/http/sessionsHttp', () => sessionsHttp);
vi.mock('@/transfers/staging/composerMediaStageStore', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/transfers/staging/composerMediaStageStore')>(),
  runActiveDaemonComposerMediaStageStartupMaintenance:
    composerMediaStageMaintenance.runActiveDaemonComposerMediaStageStartupMaintenance,
}));
vi.mock('@/api/client/qualifiedConnectedAccountApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/client/qualifiedConnectedAccountApi')>()),
  listQualifiedConnectedAccountsV4: qualifiedConnectedAccountApi.listAccounts,
  listQualifiedConnectedAccountGroupsV4: qualifiedConnectedAccountApi.listGroups,
  resolveQualifiedProviderAccountUsageSourceV4: qualifiedConnectedAccountApi.resolveUsageSource,
  readQualifiedProviderAccountUsageRecordV4: qualifiedConnectedAccountApi.readUsageRecord,
  readQualifiedConnectedAccountCredentialV4: qualifiedConnectedAccountApi.readCredential,
}));

vi.mock('../connectedServices/quotas/startConnectedServiceQuotasLoop', () => ({
  startConnectedServiceQuotasLoop: vi.fn(() => ({ stop: vi.fn(), pause: vi.fn(), resume: vi.fn(), wake: vi.fn() })),
}));

vi.mock('../connectedServices/refresh/ConnectedServiceRefreshCoordinator', () => ({
  ConnectedServiceRefreshCoordinator: class {
    constructor(public readonly params: unknown) {}
  },
}));
vi.mock('../connectedServices/refresh/startConnectedServiceRefreshLoop', () => ({
  startConnectedServiceRefreshLoop: vi.fn(() => ({ stop: vi.fn(), pause: vi.fn(), resume: vi.fn() })),
}));

const codexQuotaProfile: QualifiedConnectedAccountProfileV4 = {
  ref: { service: { pluginId: 'happier.agent.codex', localId: 'openai-codex' }, accountId: 'work' },
  status: 'connected',
  authenticationModeId: 'oauth',
  revisionSemantics: 'revisioned',
  credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS',
  configurationReady: true,
  configurationRevision: null,
  providerIdentity: { accountId: 'acct-work' },
  scopes: [],
};

function createQualifiedV4RuntimeFixture() {
  return {
    qualifiedConnectedAccountEstablishedRuntimeOwner: {
      admitCredentialSeal: vi.fn(),
      invokeWithReceipt: vi.fn(),
      invokeScheduledWithReceipts: vi.fn(),
      readQuotaSourceSnapshot: vi.fn(async () => null),
    },
    resolveQualifiedConnectedAccountPeerClass: () => 'advertised_v4' as const,
    listScheduledQualifiedConnectedAccounts: async () => [],
  };
}

function stubQuotaFeatureHttp(enabled: boolean) {
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (input) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.pathname !== '/v1/features') throw new Error(`Unexpected HTTP request: ${url.pathname}`);
    return new Response(JSON.stringify(FeaturesResponseSchema.parse({
      features: { connectedServices: { enabled: true, quotas: { enabled } } },
      capabilities: {},
    })), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
}

describe('startDaemonRuntimeBootstrap', () => {
  beforeEach(() => {
    stubQuotaFeatureHttp(false);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    resetServerFeaturesClientForTests();
    vi.clearAllMocks();
    sessionsHttp.fetchSessionByIdCompat.mockReset();
    qualifiedConnectedAccountApi.listAccounts.mockReset().mockImplementation(
      async ({ service }: { service: QualifiedConnectedAccountServiceRef }) => ({ service, accounts: [] }),
    );
    qualifiedConnectedAccountApi.listGroups.mockReset().mockResolvedValue({ groups: [] });
    qualifiedConnectedAccountApi.resolveUsageSource.mockReset().mockResolvedValue(null);
    qualifiedConnectedAccountApi.readUsageRecord.mockReset().mockResolvedValue(null);
    qualifiedConnectedAccountApi.readCredential.mockReset();
    vi.useRealTimers();
  });

  it.each(['HAPPIER_MACHINE_TRANSFER_DIRECT_PEER_SERVER_ENABLED', 'HAPPIER_FEATURE_MACHINES_TRANSFER_DIRECT_PEER__ENABLED'])(
    'retains the prepared Home transfer owner when %s disables the direct fast path', async flag => {
    vi.stubEnv(flag, 'false');
    vi.stubEnv('HAPPIER_MACHINE_TRANSFER_DIRECT_PEER_BIND_PORT', String(await reserveEphemeralPort()));
    vi.stubEnv('HAPPIER_MACHINE_TRANSFER_TAILSCALE_SERVE_ENABLED', 'true');
    vi.stubEnv('HAPPIER_CONNECTED_SERVICES_REFRESH_ENABLED', 'false');
    const probe = vi.spyOn(tailscaleCommands, 'runTailscaleStatusJson')
      .mockResolvedValue(tailscaleCommands.parseTailscaleStatusJson('{"BackendState":"Stopped"}'));
    const encodeClaim = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const capturedToken = `${encodeClaim({ alg: 'none' })}.${encodeClaim({ sub: 'alice' })}.signature`;
    let published: unknown;
    let recoveryActivated = false;
    const result = await startDaemonRuntimeBootstrap({
      api: {} as never,
      credentials: { token: capturedToken, encryption: { type: 'legacy', secret: new Uint8Array(32).fill(7) } },
      nativeAccountSettingsReady: Promise.resolve(true),
      logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn() },
      processEnv: { HAPPIER_CONNECTED_SERVICES_REFRESH_ENABLED: 'false' },
      controlPort: 41233, machineId: 'machine-1', machineIdProvider: () => 'machine-1',
      runtimeId: 'runtime-1', cliVersion: '0.0.0-test', runningRuntime: UNVERIFIED_RUNTIME, startupSource: 'manual', serviceLabel: undefined,
      daemonLogPath: '/tmp/happier-daemon.log', controlToken: 'control-token',
      // Persisting the daemon publication is an OS boundary. Its assembly and
      // Account projection run through the actual bootstrap owner.
      publishDaemonState: state => { published = state; return true; },
      onDaemonStatePublished: () => { expect(published).toBeDefined(); recoveryActivated = true; },
      happyHomeDir: '/tmp/happy-home', activeServerDir: '/tmp/happy-active-server',
      filesystemAccessPolicy: { kind: 'osUser' }, publicReleaseChannel: 'dev',
      connectedServicesRestartRequestedSessions: new Set(), trackedSessionsByKey: new Map(),
      connectedServiceAuthGroupPreTurnSwitchCoordinator: {
        ...healthSwitchContext,
        switchBeforeTurn: vi.fn(async () => ({ status: 'session_not_found' as const })),
        applyCommittedGeneration: vi.fn(async () => ({ reconciliationDisposition: 'failed' as const, errorCode: 'session_not_found' })),
        applyCredentialUpdate: vi.fn(async () => ({ status: 'failed' as const, errorCode: 'session_not_found' })),
      },
      connectedServiceRuntimeQuotaSnapshots: new ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore(),
      providerAccountUsageStore: createProviderAccountUsageStore(),
    });
    try {
      expect(probe).not.toHaveBeenCalled();
      let publishedTransferState = result.initialDaemonState;
      await result.transferRuntimeStatePublisher.attachApiMachine({
        async updateDaemonState(update) { publishedTransferState = update(publishedTransferState); },
      });
      await result.observeInitialTailscaleTransferState();
      expect(probe).toHaveBeenCalledOnce();
      expect(publishedTransferState.transfer?.listenerClasses.tailscale_serve_https)
        .toMatchObject({ enabled: false, active: false, available: true });
    } finally { probe.mockRestore(); }
    expect(published).toMatchObject({ machineId: 'machine-1', runtimeId: 'runtime-1', accountId: 'alice' });
    expect(recoveryActivated).toBe(true);
    expect(JSON.stringify(published)).not.toContain(capturedToken);
    const source = result.transferLiveWorkProducer;
    expect(result.initialDaemonState.transfer?.supported).toEqual({ import: true, export: true });
    expect(result.initialDaemonState.transfer?.listenerClasses).toMatchObject({
      loopback_http: { enabled: false, active: false }, tailscale_serve_https: { enabled: false, active: false },
    });
    const lifecycle = result.directPeerServerLifecycle;
    expect(lifecycle).not.toBeNull();
    if (!lifecycle) throw new Error('Prepared Home transfer owner is unavailable');
    expect(source).toBeDefined();
    if (!source) throw new Error('Bootstrap transfer activity is unavailable');
    const inventory = createManagedActivityInventory({ producers: [source], now: () => 100 });
    try {
      expect(await inventory.readDecision()).toEqual({ kind: 'idle', since: 100 });
      const payload = Buffer.from([0, 255, 128, 10]);
      const published = await lifecycle.publishTransferWhenReady({ transferId: 'home-only', payload });
      expect(published.endpointCandidates.every(endpoint => endpoint.kind === 'http')).toBe(true);
      const manager = new RpcHandlerManager({ scopePrefix: 'machine-1', encryptionMode: 'plain', logger() {} });
      // The admission the Home gives a routed request; rpcHandlers.preparedTransfers.integration.test.ts covers where it comes from.
      const admission = { homeId: 'home', accountId: 'alice', grantId: published.transferId };
      registerMachinePreparedTransferRpcHandlers({ rpcHandlerManager: manager, request: input => lifecycle.requestPreparedTransfer(input, admission) });
      const recipient = await createFiniteTransferRecipient();
      const request = { t: 'prepared_machine_transfer_v1', authorizationToken: published.transferToken,
        recipientPublicKeyBase64: recipient.recipientPublicKeyBase64 };
      const basePath = new URL(published.endpointCandidates[0]!.url).pathname;
      const open = PreparedTransferRpcResponseV1Schema.parse(await manager.invokeLocal(RPC_METHODS.DAEMON_TRANSFER_DOWNLOAD_INIT,
        { ...request, path: `${basePath}/open`, httpMethod: 'POST' }));
      expect(open.status).toBe(200);
      const response = PreparedTransferRpcResponseV1Schema.parse(await manager.invokeLocal(RPC_METHODS.DAEMON_TRANSFER_DOWNLOAD_CHUNK,
        { ...request, path: `${basePath}/chunks/0`, httpMethod: 'GET' }));
      expect(response.status).toBe(200);
      const receiver = await openFiniteTransfer({ context: { ...admission, transferId: published.transferId, direction: 'download' },
        manifest: JSON.parse(open.body), recipient });
      expect(Buffer.from(await receiver.openChunk(0, JSON.parse(response.body).payloadBase64))).toEqual(payload);
      lifecycle.clearPublishedTransfer(published.transferId);
      await result.stopDirectPeerServer();
      expect(await inventory.readDecision()).toEqual({ kind: 'idle', since: 100 });
    } finally { await result.stopDirectPeerServer(); await result.stopTailscaleTransferServeLifecycle(); inventory.dispose(); }
  });

  it.each(['settings', 'Home inventory', 'mixed stored inventory', 'quota loop startup', 'Home timeout then reconnect'] as const)('settles quota startup for %s and keeps manual recovery available', async boundary => {
    stubQuotaFeatureHttp(true);
    if (boundary === 'Home inventory') {
      qualifiedConnectedAccountApi.listAccounts.mockRejectedValueOnce(new Error('inventory unavailable'));
    }
    const reconnect = boundary === 'Home timeout then reconnect';
    const startup = new AbortController();
    if (reconnect) {
      qualifiedConnectedAccountApi.listAccounts.mockRejectedValueOnce(
        new AxiosError('timeout of 30000ms exceeded', AxiosError.ECONNABORTED),
      );
    }
    const loopFailed = boundary === 'quota loop startup';
    if (loopFailed) {
      vi.mocked(startConnectedServiceQuotasLoop).mockImplementationOnce(() => { throw new Error('quota loop unavailable'); });
    }
    const hostProfile = { ...codexQuotaProfile, ref: { service: HOST_CONNECTED_ACCOUNT_SERVICE_REF_V1, accountId: 'oauth-server' } };
    const mixed = boundary === 'mixed stored inventory';
    const unprojectableProfile = { ...codexQuotaProfile, ref: { ...codexQuotaProfile.ref, accountId: 'legacy account label' } };
    const listScheduledAccounts = vi.fn(async () => mixed ? [hostProfile, unprojectableProfile, codexQuotaProfile] : [codexQuotaProfile]);
    if (mixed) {
      qualifiedConnectedAccountApi.listAccounts.mockImplementation(async ({ service }) => ({
        service,
        accounts: service.pluginId === HOST_CONNECTED_ACCOUNT_SERVICE_REF_V1.pluginId
          ? [hostProfile] : [unprojectableProfile, codexQuotaProfile],
      }));
    }
    vi.stubEnv('HAPPIER_MACHINE_TRANSFER_DIRECT_PEER_SERVER_ENABLED', 'false');
    vi.stubEnv('HAPPIER_CONNECTED_SERVICES_REFRESH_ENABLED', 'false');
    const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn() };
    const result = await startDaemonRuntimeBootstrap({
      api: {} as never,
      credentials: { token: 'token', encryption: { type: 'legacy', secret: new Uint8Array(32).fill(7) } },
      nativeAccountSettingsReady: Promise.resolve(boundary !== 'settings'),
      quotaStartupSignal: mixed || loopFailed || reconnect ? startup.signal : undefined,
      logger,
      processEnv: { HAPPIER_CONNECTED_SERVICES_REFRESH_ENABLED: 'false' },
      controlPort: 41233,
      machineId: 'machine-1',
      machineIdProvider: () => 'machine-1',
      runtimeId: 'runtime-1',
      cliVersion: '0.0.0-test', runningRuntime: UNVERIFIED_RUNTIME,
      startupSource: 'manual',
      serviceLabel: undefined,
      daemonLogPath: '/tmp/happier-daemon.log',
      controlToken: 'control-token',
      publishDaemonState: vi.fn(() => true),
      happyHomeDir: '/tmp/happy-home',
      activeServerDir: '/tmp/happy-active-server',
      filesystemAccessPolicy: { kind: 'osUser' },
      publicReleaseChannel: 'dev',
      connectedServicesRestartRequestedSessions: new Set(),
      trackedSessionsByKey: new Map(),
      connectedServiceAuthGroupPreTurnSwitchCoordinator: {
        ...healthSwitchContext,
        switchBeforeTurn: vi.fn(async () => ({ status: 'session_not_found' as const })),
        applyCommittedGeneration: vi.fn(async () => ({ reconciliationDisposition: 'failed' as const, errorCode: 'session_not_found' })),
        applyCredentialUpdate: vi.fn(async () => ({ status: 'failed' as const, errorCode: 'session_not_found' })),
      },
      connectedServiceRuntimeQuotaSnapshots: new ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore(),
      providerAccountUsageStore: createProviderAccountUsageStore(),
      ...createQualifiedV4RuntimeFixture(),
      listScheduledQualifiedConnectedAccounts: listScheduledAccounts,
    });
    try {
      if (reconnect) {
        result.setDaemonServerWorkOnline(false);
        await vi.waitFor(() => expect(logger.warn).toHaveBeenCalledOnce());
        expect(result.connectedServiceQuotasCoordinator).toBeNull();
        expect(qualifiedConnectedAccountApi.listAccounts).toHaveBeenCalledOnce();
        result.setDaemonServerWorkOnline(true);
        expect(await result.quotaAutomationStatus).toBeNull();
        expect(result.connectedServiceQuotasCoordinator).toBe(result.connectedServiceQuotaRuntime);
        expect(listScheduledAccounts).toHaveBeenCalledTimes(2);
        expect(startConnectedServiceQuotasLoop).toHaveBeenCalledOnce();
        return;
      }
      if (mixed) {
        expect(await result.quotaAutomationStatus).toEqual({ status: 'partial', reason: 'invalid_local_usage_source' });
        expect(result.connectedServiceQuotasCoordinator).toBeTruthy();
        expect(qualifiedConnectedAccountApi.resolveUsageSource).toHaveBeenCalledWith(
          expect.objectContaining({ source: { ref: hostProfile.ref, bindingKind: 'account' } }),
        );
        expect(qualifiedConnectedAccountApi.resolveUsageSource).toHaveBeenCalledWith(
          expect.objectContaining({ source: { ref: codexQuotaProfile.ref, bindingKind: 'account' } }),
        );
        expect(startConnectedServiceQuotasLoop).toHaveBeenCalledOnce();
        return;
      }
    } finally {
      startup.abort();
      result.connectedServiceQuotasLoopHandle?.stop();
      result.connectedServiceQuotasCoordinator?.disposeInBandQuotaPersistence();
    }
    expect(result.connectedServiceQuotasCoordinator).toBeNull();
    if (loopFailed) {
      expect(await result.quotaAutomationStatus).toEqual({ status: 'unavailable', reason: 'quota_start_failed' });
      expect(result.connectedServiceQuotasLoopHandle).toBeNull();
      return;
    }
    expect(await result.quotaAutomationStatus).toEqual({
      status: 'unavailable',
      reason: boundary === 'settings' ? 'account_settings_unavailable' : 'usage_hydration_failed',
    });
    if (boundary === 'Home inventory') {
      expect(qualifiedConnectedAccountApi.listAccounts).toHaveBeenCalledWith(
        expect.objectContaining({ service: codexQuotaProfile.ref.service }),
      );
    }
    qualifiedConnectedAccountApi.listAccounts.mockRejectedValueOnce(new Error('selected account lookup unavailable'));
    expect(await result.connectedServiceQuotaRuntime?.consumeRecoveryCreditForProfile({
      serviceId: 'claude-subscription', profileId: 'work', providerCreditId: 'launch-fable', idempotencyKey: 'manual-reset',
    })).toMatchObject({ ok: false, error: 'selected account lookup unavailable' });

    expect(startConnectedServiceRefreshLoop).not.toHaveBeenCalled();
    expect(startConnectedServiceQuotasLoop).not.toHaveBeenCalled();
    expect(
      composerMediaStageMaintenance.runActiveDaemonComposerMediaStageStartupMaintenance,
    ).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('quota automation disabled'),
      expect.objectContaining({ name: 'Error', message: expect.any(String) }),
    );
  });

  it('delegates scheduler enablement to the canonical gates instead of inferring a server-wide legacy mode', async () => {
    const codexService = { pluginId: 'happier.agent.codex', localId: 'openai-codex' };
    stubQuotaFeatureHttp(true);
    vi.stubEnv('HAPPIER_MACHINE_TRANSFER_DIRECT_PEER_SERVER_ENABLED', 'false');
    const getServerFeaturesSnapshot = vi.fn(async () => ({
      status: 'ready' as const,
      features: {
        features: {
          sharing: {
            pendingQueueV2: { enabled: true },
          },
        },
        capabilities: {},
      },
    }));
    const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn() };
    const result = await startDaemonRuntimeBootstrap({
      nativeAccountSettingsReady: Promise.resolve(true),
      api: {
        getServerFeaturesSnapshot,
        push: () => ({}),
      } as never,
      credentials: {
        token: 'token',
        encryption: {
          type: 'legacy',
          secret: new Uint8Array(32).fill(7),
        },
      },
      logger,
      processEnv: {
        HAPPIER_CONNECTED_SERVICES_REFRESH_ENABLED: 'true',
      },
      controlPort: 41234,
      machineId: 'machine-1',
      machineIdProvider: () => 'machine-1',
      runtimeId: 'runtime-1',
      cliVersion: '0.0.0-test', runningRuntime: UNVERIFIED_RUNTIME,
      startupSource: 'manual',
      serviceLabel: undefined,
      daemonLogPath: '/tmp/happier-daemon.log',
      controlToken: 'control-token',
      publishDaemonState: vi.fn(() => true),
      happyHomeDir: '/tmp/happy-home',
      activeServerDir: '/tmp/happy-active-server',
      filesystemAccessPolicy: { kind: 'osUser' },
      publicReleaseChannel: 'dev',
      connectedServicesRestartRequestedSessions: new Set(),
      trackedSessionsByKey: new Map(),
      ...createQualifiedV4RuntimeFixture(),
      listScheduledQualifiedConnectedAccounts: async () => [codexQuotaProfile],
      connectedServiceAuthGroupPreTurnSwitchCoordinator: {
        ...healthSwitchContext,
        switchBeforeTurn: vi.fn(async () => ({
          status: 'session_not_found' as const,
        })),
        applyCommittedGeneration: vi.fn(async () => ({ reconciliationDisposition: 'failed' as const, errorCode: 'session_not_found' })),
        applyCredentialUpdate: vi.fn(async () => ({ status: 'failed' as const, errorCode: 'session_not_found' })),
      },
      connectedServiceRuntimeQuotaSnapshots:
        new ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore(),
      providerAccountUsageStore: createProviderAccountUsageStore(),
    });

    expect(result.connectedServiceRefreshCoordinator).not.toBeNull();
    expect(result.connectedServiceQuotasCoordinator).not.toBeNull();
    expect(getServerFeaturesSnapshot).not.toHaveBeenCalled();
    expect(startConnectedServiceRefreshLoop).toHaveBeenCalledOnce();
    expect(startConnectedServiceQuotasLoop).toHaveBeenCalledOnce();
    expect(qualifiedConnectedAccountApi.listAccounts).toHaveBeenCalledWith(expect.objectContaining({ service: codexService }));

    const tickError = Object.assign(new Error('request failed token=private-refresh-token at /private/account/auth.json'), {
      code: 'ECONNRESET',
      response: { credential: 'private-response-secret' },
    });
    const leaseError = Object.assign(new Error('refresh lease not acquired'), {
      code: 'connected_account_refresh_lease_not_acquired',
    });
    const onTickError = vi.mocked(startConnectedServiceRefreshLoop).mock.calls[0]![0].onTickError;
    onTickError(new AggregateError([tickError, leaseError], 'Connected services refresh tick failed'));
    expect(logger.debug).toHaveBeenLastCalledWith(
      '[DAEMON RUN] Connected services refresh tick failed (non-fatal)',
      {
        error: 'AggregateError: Connected services refresh tick failed',
        causes: [expect.stringContaining('ECONNRESET'), expect.stringContaining('connected_account_refresh_lease_not_acquired')],
      },
    );
    const logged = JSON.stringify(logger.debug.mock.calls);
    expect(logged).not.toContain('private-refresh-token');
    expect(logged).not.toContain('private-response-secret');
    expect(logged).not.toContain('/private/account');
    expect(logged).not.toContain('startDaemonRuntimeBootstrap.test.ts');
  });

  it('creates daemon server-work with a connection gate and logger', async () => {
    vi.stubEnv('HAPPIER_MACHINE_TRANSFER_DIRECT_PEER_SERVER_ENABLED', 'false');
    vi.stubEnv('HAPPIER_CONNECTED_SERVICES_REFRESH_ENABLED', 'false');
    const logger = {
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
    };

    const result = await startDaemonRuntimeBootstrap({
      nativeAccountSettingsReady: Promise.resolve(true),
      api: {
        listConnectedServiceProfiles: async ({ serviceId }: { serviceId: 'github' }) => ({ serviceId, profiles: [] }),
      } as never,
      credentials: {
        token: 'token',
        encryption: { type: 'legacy', secret: new Uint8Array(32).fill(7) },
      },
      logger,
      processEnv: {
        HAPPIER_CONNECTED_SERVICES_REFRESH_ENABLED: 'false',
      },
      controlPort: 41234,
      machineId: 'machine-1',
      machineIdProvider: () => 'machine-1',
      runtimeId: 'runtime-1',
      cliVersion: '0.0.0-test', runningRuntime: UNVERIFIED_RUNTIME,
      startupSource: 'manual',
      serviceLabel: undefined,
      daemonLogPath: '/tmp/happier-daemon.log',
      controlToken: 'control-token',
      publishDaemonState: vi.fn(() => true),
      happyHomeDir: '/tmp/happy-home',
      activeServerDir: '/tmp/happy-active-server',
      filesystemAccessPolicy: { kind: 'osUser' },
      publicReleaseChannel: 'dev',
      connectedServicesRestartRequestedSessions: new Set(),
      trackedSessionsByKey: new Map(),
      connectedServiceAuthGroupPreTurnSwitchCoordinator: {
        ...healthSwitchContext,
        switchBeforeTurn: vi.fn(async () => ({ status: 'session_not_found' as const })),
        applyCommittedGeneration: vi.fn(async () => ({ reconciliationDisposition: 'failed' as const, errorCode: 'session_not_found' })),
        applyCredentialUpdate: vi.fn(async () => ({ status: 'failed' as const, errorCode: 'session_not_found' })),
      },
      connectedServiceRuntimeQuotaSnapshots: new ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore(),
      providerAccountUsageStore: createProviderAccountUsageStore(),
    });
    const gateHandle = result as typeof result & {
      setDaemonServerWorkOnline?: (online: boolean) => void;
    };

    expect(gateHandle.setDaemonServerWorkOnline).toEqual(expect.any(Function));
    gateHandle.setDaemonServerWorkOnline?.(false);
    const offlineRun = vi.fn(async () => {});
    await expect(result.daemonServerWorkScheduler.enqueue({
      key: 'quota-key',
      purpose: 'connectedServiceQuotaPersistence',
      kind: 'latestStateWrite',
      payload: {},
      payloadBytes: 0,
      run: offlineRun,
    })).resolves.toEqual({ status: 'deferred', reason: 'offline' });
    expect(offlineRun).not.toHaveBeenCalled();

    gateHandle.setDaemonServerWorkOnline?.(true);
    const failure = new Error('write failed');
    await expect(result.daemonServerWorkScheduler.enqueue({
      key: 'quota-key-2',
      purpose: 'connectedServiceQuotaPersistence',
      kind: 'latestStateWrite',
      payload: {},
      payloadBytes: 0,
      run: async () => {
        throw failure;
      },
    })).resolves.toMatchObject({
      status: 'failed',
      classification: { retryable: false },
    });
    expect(logger.warn).toHaveBeenCalledWith(
      '[DAEMON SERVER WORK] Background server work failed',
      expect.objectContaining({
        purpose: 'connectedServiceQuotaPersistence',
        kind: 'latestStateWrite',
        key: 'quota-key-2',
      }),
    );
  });

  it('publishes the runtime identity its daemon owner verified instead of re-verifying the closure', async () => {
    vi.stubEnv('HAPPIER_MACHINE_TRANSFER_DIRECT_PEER_SERVER_ENABLED', 'false');
    vi.stubEnv('HAPPIER_CONNECTED_SERVICES_REFRESH_ENABLED', 'false');
    // startDaemon verifies the running closure once (a full read + hash of every bundled file);
    // the daemon state must carry that identity, not a second verification of its own.
    const runningRuntime = { entrypoint: '/opt/happier/cli/versions/v1/package-dist/index.mjs', tree: 'package-dist' as const,
      builtAt: '2026-11-14T02:13:36.653Z', manifestVerified: true };
    let published: Record<string, unknown> | undefined;
    const result = await startDaemonRuntimeBootstrap({
      api: {} as never,
      credentials: { token: 'token', encryption: { type: 'legacy', secret: new Uint8Array(32).fill(7) } },
      nativeAccountSettingsReady: Promise.resolve(true),
      logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn() },
      processEnv: { HAPPIER_CONNECTED_SERVICES_REFRESH_ENABLED: 'false' },
      controlPort: 41235, machineId: 'machine-1', machineIdProvider: () => 'machine-1',
      runtimeId: 'runtime-1', cliVersion: '0.0.0-test', startupSource: 'manual', serviceLabel: undefined,
      daemonLogPath: '/tmp/happier-daemon.log', controlToken: 'control-token', runningRuntime,
      publishDaemonState: state => { published = state as unknown as Record<string, unknown>; return true; },
      happyHomeDir: '/tmp/happy-home', activeServerDir: '/tmp/happy-active-server',
      filesystemAccessPolicy: { kind: 'osUser' }, publicReleaseChannel: 'dev',
      connectedServicesRestartRequestedSessions: new Set(), trackedSessionsByKey: new Map(),
      connectedServiceAuthGroupPreTurnSwitchCoordinator: {
        ...healthSwitchContext,
        switchBeforeTurn: vi.fn(async () => ({ status: 'session_not_found' as const })),
        applyCommittedGeneration: vi.fn(async () => ({ reconciliationDisposition: 'failed' as const, errorCode: 'session_not_found' })),
        applyCredentialUpdate: vi.fn(async () => ({ status: 'failed' as const, errorCode: 'session_not_found' })),
      },
      connectedServiceRuntimeQuotaSnapshots: new ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore(),
      providerAccountUsageStore: createProviderAccountUsageStore(),
    });
    try {
      expect(published).toMatchObject({
        startedWithRuntimeEntrypoint: runningRuntime.entrypoint,
        startedWithRuntimeBuiltAt: runningRuntime.builtAt,
      });
    } finally { await result.stopDirectPeerServer(); await result.stopTailscaleTransferServeLifecycle(); }
  });

  it.each(['refresh_triggered_restart', 'reconnect_propagation'] as const)(
    'reports an update of the selected credential as a renewal (%s)', async (trigger) => {
    vi.stubEnv('HAPPIER_MACHINE_TRANSFER_DIRECT_PEER_SERVER_ENABLED', 'false');
    const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn() };
    const applyCredentialUpdate = vi.fn(async () => ({ status: 'hot_applied' as const }));
    const authGroupCoordinator = Object.assign({
      ...healthSwitchContext,
      switchBeforeTurn: vi.fn(async () => ({ status: 'session_not_found' as const })),
      applyCommittedGeneration: vi.fn(async (): Promise<ConnectedServiceCommittedGenerationApplyResult> => ({
        reconciliationDisposition: 'failed',
        errorCode: 'session_not_found',
      })),
    }, { applyCredentialUpdate });
    const runtimeRegistry = new ConnectedServiceRuntimeRegistry();
    runtimeRegistry.registerTarget({
      pid: 42,
      agentId: 'codex',
      sessionId: 'session-42',
      materializationKey: 'materialization-42',
      connectedServicesBindingsRaw: {
        v: 1,
        bindingsByServiceId: {
          'acme.accounts/session-auth': { source: 'connected', selection: 'profile', profileId: 'work' },
        },
      },
    });

    const result = await startDaemonRuntimeBootstrap({
      nativeAccountSettingsReady: Promise.resolve(true),
      api: { push: () => ({}), listConnectedServiceProfiles: () => ({}) } as never,
      credentials: {
        token: 'token',
        encryption: { type: 'legacy', secret: new Uint8Array(32).fill(7) },
      },
      logger,
      processEnv: {
        // Refresh enabled so the coordinator's canonical application callback is wired.
        HAPPIER_CONNECTED_SERVICES_REFRESH_ENABLED: 'true',
      },
      controlPort: 41235,
      machineId: 'machine-1',
      machineIdProvider: () => 'machine-1',
      runtimeId: 'runtime-1',
      cliVersion: '0.0.0-test', runningRuntime: UNVERIFIED_RUNTIME,
      startupSource: 'manual',
      serviceLabel: undefined,
      daemonLogPath: '/tmp/happier-daemon.log',
      controlToken: 'control-token',
      publishDaemonState: vi.fn(() => true),
      happyHomeDir: '/tmp/happy-home',
      activeServerDir: '/tmp/happy-active-server',
      filesystemAccessPolicy: { kind: 'osUser' },
      publicReleaseChannel: 'dev',
      connectedServicesRestartRequestedSessions: new Set(),
      trackedSessionsByKey: new Map(),
      connectedServiceAuthGroupPreTurnSwitchCoordinator: authGroupCoordinator,
      connectedServiceRuntimeRegistry: runtimeRegistry,
      connectedServiceRuntimeQuotaSnapshots: new ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore(),
      providerAccountUsageStore: createProviderAccountUsageStore(),
    });

    const refreshCoordinator = result.connectedServiceRefreshCoordinator as unknown as Readonly<{
      params: Readonly<{
        onAuthUpdated(event: unknown): Promise<void>;
      }>;
    }>;
    await refreshCoordinator.params.onAuthUpdated({
      binding: { serviceId: 'openai-codex', profileId: 'work' },
      affectedTargets: runtimeRegistry.listRefreshTargets(),
      trigger,
      executionAuthority: 'runtime_recovery',
    });

    expect(applyCredentialUpdate).toHaveBeenCalledWith({
      sessionId: 'session-42',
      serviceId: 'openai-codex',
      profileId: 'work',
      reason: 'account_changed',
      signal: undefined,
      executionAuthority: 'runtime_recovery',
    });
  });

  it.each(['exact', 'legacy_unfenced', 'delayed_session', 'delayed_credential', 'failed_session'] as const)('admits only exact persisted fanout proof without a guessed local cutoff (%s)', async (scenario) => {
    stubQuotaFeatureHttp(true);
    vi.stubEnv('HAPPIER_MACHINE_TRANSFER_DIRECT_PEER_SERVER_ENABLED', 'false');
    vi.stubEnv('HAPPIER_CONNECTED_SERVICES_REFRESH_ENABLED', 'false');
    const service = { pluginId: 'happier.agent.codex', localId: 'openai-codex' };
    const snapshot = QualifiedConnectedAccountCredentialSnapshotV4Schema.parse({
      ref: { service, accountId: 'work' },
      authenticationModeId: 'oauth',
      revisionSemantics: scenario === 'legacy_unfenced' ? 'legacy_unfenced' : 'revisioned',
      credentialRevision: scenario === 'legacy_unfenced' ? null : 'csr_0123456789ABCDEFGHJKMNPQRS',
      configurationRevision: null,
      content: sealQualifiedConnectedAccountContentEnvelope({
        kind: 'credential', accountMode: 'plain',
        payload: { v: 1, values: { accessToken: 'access', refreshToken: 'refresh', providerAccountId: 'provider-account' } },
        randomBytes,
      }),
      metadata: { scopes: [], providerIdentity: { accountId: 'provider-account' } },
    });
    sessionsHttp.fetchSessionByIdCompat.mockImplementation(async () => {
      if (scenario === 'failed_session') throw new Error('session HTTP unavailable');
      if (scenario === 'delayed_session') await new Promise((resolve) => setTimeout(resolve, 3_000));
      return createSessionNotificationContextFixture('session-1');
    });
    qualifiedConnectedAccountApi.readCredential.mockImplementation(async () => {
      if (scenario === 'delayed_credential') await new Promise((resolve) => setTimeout(resolve, 3_000));
      return snapshot;
    });
    const result = await startDaemonRuntimeBootstrap({
      nativeAccountSettingsReady: Promise.resolve(true),
      api: {
        push: () => ({}),
        listConnectedServiceProfiles: async ({ serviceId }: { serviceId: 'openai-codex' }) => ({
          serviceId,
          profiles: [],
        }),
        getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
      } as never,
      credentials: { token: 'token', encryption: null },
      logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn() },
      processEnv: {
        HAPPIER_CONNECTED_SERVICES_REFRESH_ENABLED: 'false',
      },
      controlPort: 41237,
      machineId: 'machine-1',
      machineIdProvider: () => 'machine-1',
      runtimeId: 'runtime-1',
      cliVersion: '0.0.0-test', runningRuntime: UNVERIFIED_RUNTIME,
      startupSource: 'manual',
      serviceLabel: undefined,
      daemonLogPath: '/tmp/happier-daemon.log',
      controlToken: 'control-token',
      publishDaemonState: vi.fn(() => true),
      happyHomeDir: '/tmp/happy-home',
      activeServerDir: '/tmp/happy-active-server',
      filesystemAccessPolicy: { kind: 'osUser' },
      publicReleaseChannel: 'dev',
      connectedServicesRestartRequestedSessions: new Set(),
      trackedSessionsByKey: new Map(),
      ...createQualifiedV4RuntimeFixture(),
      connectedServiceAuthGroupPreTurnSwitchCoordinator: {
        ...healthSwitchContext,
        switchBeforeTurn: vi.fn(async () => ({
          status: 'session_not_found' as const,
        })),
        applyCommittedGeneration: vi.fn(async () => ({ reconciliationDisposition: 'failed' as const, errorCode: 'session_not_found' })),
        applyCredentialUpdate: vi.fn(async () => ({ status: 'failed' as const, errorCode: 'session_not_found' })),
      },
      connectedServiceRuntimeQuotaSnapshots:
        new ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore(),
      providerAccountUsageStore: createProviderAccountUsageStore(),
    });
    const coordinator = result.connectedServiceQuotasCoordinator;
    if (!coordinator) throw new Error('Expected activated quota coordinator');
    coordinator.registerSpawnTarget({
      pid: 123, sessionId: 'session-1', agentId: 'codex',
      connectedServicesBindingsRaw: { v: 1, bindingsByServiceId: {
        'openai-codex': { source: 'connected', selection: 'group', groupId: 'team' },
      } },
      connectedServiceSelectionsEnv: { [HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]: JSON.stringify([{
        kind: 'group', serviceId: 'openai-codex', groupId: 'team', activeProfileId: 'work',
        fallbackProfileId: 'backup', generation: 1,
      }]) },
    });
    // Account HTTP currentness is unavailable at the live transport boundary; internal
    // identity matching and the persisted credential resolver remain real.
    const currentnessRead = vi.spyOn(await import('@/api/client/connectedServiceCredentialApi'), 'fetchAccountEncryptionCurrentness')
      .mockRejectedValue(new Error('live session transport unavailable'));
    vi.useFakeTimers();
    try {
      const serviceId = 'happier.agent.codex/openai-codex';
      const fanout = coordinator.recordAccountExhaustionAndFanout({
        sourceSessionId: 'source', serviceId, groupId: 'team', exhaustedProfileId: 'work',
        providerAccountId: 'provider-account', resetAtMs: null, reason: 'usage_limit',
        resolvedFanoutStrategy: 'provider_account_id', sourceRequiresConvergence: false,
        committedGeneration: buildConnectedServiceAuthGroupCommittedGenerationFact({
          decisionId: 'persisted-proof-test', provenance: 'hard_limit',
          decisionCommittedTarget: { serviceId, groupId: 'team', profileId: 'backup', generation: 2 },
        }),
      });
      await vi.advanceTimersByTimeAsync(3_000);
      await expect(fanout).resolves.toMatchObject({
        status: 'recorded', fanoutCandidates: scenario === 'exact' || scenario.startsWith('delayed_') ? 1 : 0,
      });
    } finally {
      currentnessRead.mockRestore();
      coordinator.disposeInBandQuotaPersistence();
    }
  });

  it('wires exact live runtime identity reader into connected-service quota fanout', async () => {
    stubQuotaFeatureHttp(true);
    vi.stubEnv('HAPPIER_MACHINE_TRANSFER_DIRECT_PEER_SERVER_ENABLED', 'false');
    vi.stubEnv('HAPPIER_CONNECTED_SERVICES_REFRESH_ENABLED', 'false');
    const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn() };
    const providerAccountUsageStore = createProviderAccountUsageStore();

    const input = {
      nativeAccountSettingsReady: Promise.resolve(true),
      api: {
        listConnectedServiceProfiles: async ({ serviceId }: { serviceId: 'github' }) => ({ serviceId, profiles: [] }),
      } as never,
      credentials: {
        token: 'token',
        encryption: { type: 'legacy', secret: new Uint8Array(32).fill(7) },
      },
      logger,
      processEnv: {
        HAPPIER_CONNECTED_SERVICES_REFRESH_ENABLED: 'false',
      },
      controlPort: 41236,
      machineId: 'machine-1',
      machineIdProvider: () => 'machine-1',
      runtimeId: 'runtime-1',
      cliVersion: '0.0.0-test', runningRuntime: UNVERIFIED_RUNTIME,
      startupSource: 'manual',
      serviceLabel: undefined,
      daemonLogPath: '/tmp/happier-daemon.log',
      controlToken: 'control-token',
      publishDaemonState: vi.fn(() => true),
      happyHomeDir: '/tmp/happy-home',
      activeServerDir: '/tmp/happy-active-server',
      filesystemAccessPolicy: { kind: 'osUser' },
      publicReleaseChannel: 'dev',
      connectedServicesRestartRequestedSessions: new Set(),
      trackedSessionsByKey: new Map(),
      ...createQualifiedV4RuntimeFixture(),
      connectedServiceAuthGroupPreTurnSwitchCoordinator: {
        ...healthSwitchContext,
        switchBeforeTurn: vi.fn(async () => ({ status: 'session_not_found' as const })),
        applyCommittedGeneration: vi.fn(async () => ({ reconciliationDisposition: 'failed' as const, errorCode: 'session_not_found' })),
        applyCredentialUpdate: vi.fn(async () => ({ status: 'failed' as const, errorCode: 'session_not_found' })),
      },
      connectedServiceRuntimeQuotaSnapshots: new ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore(),
      providerAccountUsageStore,
    } satisfies Parameters<typeof startDaemonRuntimeBootstrap>[0] & {
      providerAccountUsageStore: ReturnType<typeof createProviderAccountUsageStore>;
    };

    const result = await startDaemonRuntimeBootstrap(input);

    expect(logger.warn.mock.calls).toEqual([]);
    expect(result.connectedServiceQuotasCoordinator).not.toBeNull();
    expect((result.connectedServiceQuotasCoordinator as unknown as {
      readRuntimeAccountIdentityForFanout?: unknown;
    }).readRuntimeAccountIdentityForFanout).toEqual(expect.any(Function));
    expect((result.connectedServiceQuotasCoordinator as unknown as {
      accountUsageStore?: unknown;
    }).accountUsageStore).toBe(providerAccountUsageStore);
  });

  it('publishes machineControlReady: false in daemon state before machine-control registration completes', async () => {
    vi.stubEnv('HAPPIER_MACHINE_TRANSFER_DIRECT_PEER_SERVER_ENABLED', 'false');
    vi.stubEnv('HAPPIER_CONNECTED_SERVICES_REFRESH_ENABLED', 'false');
    stubQuotaFeatureHttp(false);
    let published: unknown;
    const result = await startDaemonRuntimeBootstrap({
      api: {} as never,
      credentials: { token: 'token', encryption: { type: 'legacy', secret: new Uint8Array(32).fill(7) } },
      nativeAccountSettingsReady: Promise.resolve(true),
      logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn() },
      processEnv: { HAPPIER_CONNECTED_SERVICES_REFRESH_ENABLED: 'false' },
      controlPort: 41237,
      machineId: 'machine-1',
      machineIdProvider: () => 'machine-1',
      runtimeId: 'runtime-1',
      cliVersion: '0.0.0-test',
      runningRuntime: UNVERIFIED_RUNTIME,
      startupSource: 'background-service',
      serviceLabel: 'happier-daemon',
      daemonLogPath: '/tmp/happier-daemon.log',
      controlToken: 'control-token',
      publishDaemonState: state => { published = state; return true; },
      happyHomeDir: '/tmp/happy-home',
      activeServerDir: '/tmp/happy-active-server',
      filesystemAccessPolicy: { kind: 'osUser' },
      publicReleaseChannel: 'dev',
      connectedServicesRestartRequestedSessions: new Set(),
      trackedSessionsByKey: new Map(),
      connectedServiceAuthGroupPreTurnSwitchCoordinator: {
        ...healthSwitchContext,
        switchBeforeTurn: vi.fn(async () => ({ status: 'session_not_found' as const })),
        applyCommittedGeneration: vi.fn(async () => ({ reconciliationDisposition: 'failed' as const, errorCode: 'session_not_found' })),
        applyCredentialUpdate: vi.fn(async () => ({ status: 'failed' as const, errorCode: 'session_not_found' })),
      },
      connectedServiceRuntimeQuotaSnapshots: new ConnectedServiceAuthGroupRuntimeQuotaSnapshotStore(),
      providerAccountUsageStore: createProviderAccountUsageStore(),
    });
    try {
      expect(published).toMatchObject({
        httpPort: 41237,
        controlToken: 'control-token',
        machineControlReady: false,
      });
      expect(result.fileState.machineControlReady).toBe(false);
    } finally {
      await result.stopDirectPeerServer();
      await result.stopTailscaleTransferServeLifecycle();
    }
  });
});
