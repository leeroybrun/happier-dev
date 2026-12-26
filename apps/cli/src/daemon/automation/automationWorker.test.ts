import { afterEach, beforeEach, describe, expect, it, onTestFailed, vi } from 'vitest';
import os from 'node:os';
import { performance } from 'node:perf_hooks';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as pauseForHttp } from 'node:timers/promises';
import {
  AccountSettingsSchema,
  DEFAULT_AUTOMATION_V3_MAX_ACTIVE_RUNS_PER_MACHINE,
  createWorkflowAccountRunActionOwner,
  FeaturesResponseSchema,
  materializeWorkflowAcceptedSnapshotV1,
  serializeWorkflowStoredContentEnvelopeV1,
  sealWorkflowAcceptedSnapshotStoredEnvelopeV1,
  deriveWorkflowSessionInputLocalIdV2,
  type AutomationDefinitionDetail,
  type AutomationDefinitionReconcileRequest,
} from '@happier-dev/protocol';
import { DEFAULT_SESSION_AGENT_SPAWN_POLICY_V1 } from '@happier-dev/protocol/account/settings/sessionAgentSpawnPolicyV1';
import { DEFAULT_SESSION_AGENT_START_ALLOW_LISTS_V1 } from '@happier-dev/protocol/account/settings/sessionAgentStartAllowListsV1';
import { encodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { createXWingDraft11Recipient } from '@happier-dev/protocol/crypto/xWingDraft11';
import { sealEncryptedDataKeyEnvelopeV1 } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1';
import { encodeStoredCredentials, type StoredCredentials } from '@/persistence';
import { bindHeldRunKey } from '../workflows/restrictedWorkflowRunClaimPlaintext';
import * as actionExecutorFactory from '@/session/actions/createCliActionExecutorFromCredentials';
import { clearActiveAccountSettingsSnapshot, setActiveAccountSettingsSnapshot } from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import { resolveAccountSettingsScopeKey } from '@/settings/accountSettings/accountSettingsScopeKey';
import { AutomationV3WorkerClaimResponseSchema } from '@happier-dev/protocol/automations/automationApiV3';
import { AUTOMATION_TEMPLATE_V02_PLAIN, AUTOMATION_TEMPLATE_V02_EXISTING_ENCRYPTED } from '../../../../../packages/protocol/src/automations/automationTemplateV02.testFixtures';
import { createProductionWorkflowRunCoordinator } from '@/daemon/workflows/production';
import { createAdmittedWorkflowSessionHost } from '@/daemon/workflows/workflowSessionStartup.testkit';
import { createUnavailableActionTransportDeps } from '@/testkit/actionTransportDeps';
import { createActionExecutor } from '@happier-dev/protocol/actions';
import { ActionIdSchema } from '@happier-dev/protocol/actions/actionIds';
import { actionSpecToActionDefinitionV1, freezeWorkflowActionContractV1 } from '@happier-dev/protocol/actions/actionCatalog';
import { getActionSpec } from '@happier-dev/protocol/actions/actionSpecs';
import { bindApprovalProfileV1 } from '@happier-dev/protocol/actions/approvalProfileArtifactV1';
import { ApprovalProfileV1Schema } from '@happier-dev/protocol/actions/approvalProfiles';
import { createWorkflowRunStorageTestkit, createPlainWorkflowRunKeyCensusFixture } from '@/daemon/workflows/workflowRunStorage.testkit';
import type { Update } from '@/api/types';
import { reloadConfiguration as reloadCapacityConfiguration } from '@/configuration';
import { createSessionRecordFixture } from '@/testkit/backends/sessionFixtures';
import { createDeferred } from '@/testkit/async/deferred';
import { RPC_METHODS, SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { CONNECTED_ACCOUNT_CATALOG_ROWS_ROUTE_V1, ConnectedAccountCatalogRowReadResponseV1Schema,
  emptyConnectedAccountCatalogRecordV1 } from '@happier-dev/protocol/connect/connectedAccountConfigurationRowsV1';
import { startAutomationWorker } from './automationWorker';
import { startConnectedAutomationWorker } from './automationWorker.testkit';
import { listWorkflowRequesterCredentialScopes, reconcileWorkflowRequesterCredentialScope,
  retainWorkflowRequesterCredentials, retireWorkflowRequesterCredentials } from '../workflows/requesterCustody';
import { createMachineAccessReadFixture } from '../workflows/machineAccessRead.testkit';
import { writePrivateOwnerFile } from '../privateBearerFile';
import { requesterSessionCredentialPath } from '../sessionEncryption/requesterSessionCustody';
import { createDaemonAdmissionDrain } from '../lifecycle/admissionDrain';
import { createManagedActivityInventory, type LiveWorkInventoryV1 } from '../lifecycle/managedActivity';
import { projectMachineWorkSummary } from '../machines/machineWorkSummary';
import { logger } from '@/ui/logger';
import { createApiSessionSocketStub, createAvailableSessionSpawnMachineSnapshot,
  respondToExactMachineSessionSpawnRpc, type ApiSessionSocketStub } from '@/testkit/backends/apiSessionSocketHarness';
import { socketRpcCodec } from '@happier-dev/sync-client';
import { SOCKET_RPC_EVENTS } from '@happier-dev/protocol/socketRpc';
import type { SpawnSessionResult } from '@/session/shared/spawnSessionContract';
import { ExecutionRunPublicStateSchema } from '@happier-dev/protocol/execution/runs/responseSchemas';
import { createCapabilitiesService } from '@/capabilities/service';
import { executionRunsCapability } from '@/capabilities/registry/toolExecutionRuns';
import { CHECKLIST_IDS } from '@/capabilities/checklistIds';

const { mockGet, mockPost, mockIsAxiosError, mockCreate, mockLifecycleGet, mockMachineAccessGet, mockExecutionRunRpc, mockWarn, mockDebug } = vi.hoisted(() => ({
  mockGet: vi.fn(),
  mockPost: vi.fn(),
  mockIsAxiosError: vi.fn(() => true),
  mockCreate: vi.fn(),
  mockLifecycleGet: vi.fn(),
  mockMachineAccessGet: vi.fn(),
  mockExecutionRunRpc: vi.fn(),
  mockWarn: vi.fn(),
  mockDebug: vi.fn(),
}));
const migrationBoundary = vi.hoisted(() => ({ credentials: null as StoredCredentials | null,
  list: vi.fn(), get: vi.fn(), reconcile: vi.fn(), readCredentials: vi.fn() }));
const freshSpawnBoundary = vi.hoisted(() => vi.fn());
const socketIoBoundary = vi.hoisted(() => vi.fn());
const heartbeatBoundary = vi.hoisted(() => ({ stalled: false, leaseExpiresAt: 0 }));

function startCapacityAutomationWorker(params: Parameters<typeof startAutomationWorker>[0]) {
  migrationBoundary.credentials = params.credentials;
  return startConnectedAutomationWorker(startAutomationWorker, params);
}

async function confirmGuestTriggerPublication(input: Parameters<typeof reconcileWorkflowRequesterCredentialScope>[0],
  automationId: string) {
  migrationBoundary.get.mockImplementation(async ({ automationId: requestedId }: { automationId: string }) => {
    expect(requestedId).toBe(automationId);
    return {
      enabled: true,
      assignments: [{ machineId: input.machineId, enabled: true }],
      triggers: [{ id: input.scopeId, enabled: true }],
    };
  });
  await reconcileWorkflowRequesterCredentialScope(input);
  migrationBoundary.get.mockResolvedValue(null).mockClear();
}

// The credential store and Automation HTTP adapters are system boundaries;
// the worker, Account Actions and predecessor converter remain real.
vi.mock('@/persistence', async importOriginal => ({ ...await importOriginal<typeof import('@/persistence')>(),
  readStoredCredentials: async () => migrationBoundary.readCredentials() }));
// These scheduler cases have no installation registered on disk. Keep that
// storage result deterministic while fake time controls the request deadlines.
vi.mock('@/daemon/machineIdentity/machineRegistrationStore', async importOriginal => ({
  ...await importOriginal<typeof import('@/daemon/machineIdentity/machineRegistrationStore')>(),
  readActiveMachineId: async () => null,
}));
vi.mock('@/api/automations', async importOriginal => ({ ...await importOriginal<typeof import('@/api/automations')>(),
  listAutomationDefinitions: migrationBoundary.list, listAutomationDefinitionDetails: migrationBoundary.list, getAutomationDefinition: migrationBoundary.get,
  reconcileAutomationDefinition: migrationBoundary.reconcile }));

// Only Home's Socket.IO transport is replaced; exact-Machine admission,
// request/receipt codecs and Session creation remain real.
vi.mock('socket.io-client', () => ({ io: socketIoBoundary }));

vi.mock('axios', async importOriginal => {
  const actual = await importOriginal<typeof import('axios')>();
  const client = {
    ...actual.default,
    get: (url: string, ...args: unknown[]) => {
      if (url.endsWith('/worker/run-lifecycle')) return mockLifecycleGet(url, ...args);
      // Home's Machine access read gates every retained-custody use.
      return /\/v1\/machines\/[^/?]+\/access(?:\?|$)/.test(url) ? mockMachineAccessGet(url, ...args) : mockGet(url, ...args);
    },
    // The real claim executor confirms its lease before admission. Model that
    // HTTP endpoint separately from each test's claim/settlement responses.
    post: (url: string, ...args: unknown[]) => {
      if (url.endsWith('/heartbeat')) {
        const body = args[0];
        if (!body || typeof body !== 'object' || !('leaseDurationMs' in body) || typeof body.leaseDurationMs !== 'number') {
          throw new Error('Missing heartbeat lease duration');
        }
        if (heartbeatBoundary.stalled) return new Promise(() => {});
        heartbeatBoundary.leaseExpiresAt = Date.now() + body.leaseDurationMs;
        return Promise.resolve({ data: { ok: true, leaseExpiresAt: heartbeatBoundary.leaseExpiresAt } });
      }
      return mockPost(url, ...args);
    },
    isAxiosError: mockIsAxiosError,
  };

  mockCreate.mockImplementation(() => client);

  return {
    ...actual,
    default: {
      ...client,
      create: mockCreate,
    },
    isAxiosError: mockIsAxiosError,
  };
});

/**
 * The canonical claim client signs a machine-installation publisher proof before
 * every automation request, so an assignment read or claim only reaches Axios
 * after that asynchronous header work settles. Drain those continuations without
 * moving the clock so timer-boundary assertions stay exact.
 */
async function settleRequestDispatch(): Promise<void> {
  for (let index = 0; index < 20; index += 1) {
    await Promise.resolve();
  }
}

async function waitForCondition(check: () => boolean, timeoutMs = 2_000): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  while (!check()) {
    if (performance.now() >= deadline) {
      throw new Error('Timed out while waiting for automation worker condition');
    }
    await pauseForHttp(10);
  }
}

function createAxios404(url: string) {
  return {
    message: 'Request failed with status code 404',
    response: { status: 404 },
    config: { url },
  };
}

const V3_CLAIM_CURRENTNESS = {
  mode: 'plain' as const,
  version: 7,
  contentKeyFingerprint: null,
};

const V3_START_CURRENTNESS = {
  mode: 'plain' as const,
  version: 8,
  contentKeyFingerprint: null,
};

const DEFAULT_WORKER_SETTINGS = {
  maxActiveRunsPerMachine: DEFAULT_AUTOMATION_V3_MAX_ACTIVE_RUNS_PER_MACHINE,
} as const;

function createAccountCurrentnessResponse(
  witness: typeof V3_CLAIM_CURRENTNESS | typeof V3_START_CURRENTNESS,
  updatedAt: number,
) {
  return {
    ...witness,
    signingKeyFingerprint: null,
    updatedAt,
  };
}

function createV3StartResponse(params: { runId: string; now: number; attempt: number }) {
  return {
    run: {
      id: params.runId,
      automationId: 'automation-1',
      revision: 1,
      triggerId: null,
      triggerRetired: false,
      state: 'running' as const,
      cause: { kind: 'manual' as const, invokedAt: params.now },
      dueAt: params.now,
      claimedAt: params.now,
      startedAt: params.now,
      finishedAt: null,
      claimedByMachineId: 'machine-1',
      leaseExpiresAt: params.now + 30_000,
      attempt: params.attempt,
      errorCode: null,
      producedSessionId: null,
      executionDispatchState: null,
      executionAttempt: 0,
      replyHandoffState: 'none' as const,
      replyHandoffAttempt: 0,
      replyHandoffDueAt: null,
      createdAt: params.now,
      updatedAt: params.now,
    },
    accountCurrentness: V3_START_CURRENTNESS,
  };
}

describe('automationWorker', () => {
  const previousServer = process.env.HAPPIER_SERVER_URL;
  const previousWebapp = process.env.HAPPIER_WEBAPP_URL;
  const previousHomeDir = process.env.HAPPIER_HOME_DIR;

  beforeEach(() => {
    migrationBoundary.credentials = { token: 'token-1', encryption: null };
    migrationBoundary.readCredentials.mockReset().mockImplementation(() => migrationBoundary.credentials);
    freshSpawnBoundary.mockReset();
    mockLifecycleGet.mockReset().mockResolvedValue({ data: { sources: [] } });
    // These fixtures' guests hold Full access to the custodian's Machine.
    mockMachineAccessGet.mockReset().mockImplementation(async (url: string) => ({ status: 200, data: createMachineAccessReadFixture({
      machineId: decodeURIComponent(new URL(url).pathname.split('/')[3] ?? ''), custodianAccountId: 'custodian',
      effectiveAccessClass: 'full' }) }));
    mockExecutionRunRpc.mockReset();
    mockWarn.mockReset();
    mockDebug.mockReset();
    // File logging is an OS boundary; keep the worker's telemetry shaping real.
    vi.spyOn(logger, 'debug').mockImplementation(mockDebug);
    vi.spyOn(logger, 'warn').mockImplementation(mockWarn);
    const resumed = new Map<string, string>();
    socketIoBoundary.mockReset().mockImplementation(() => createApiSessionSocketStub({
      emitWithAck: async (event, payload, socket) => {
        if (event !== SOCKET_RPC_EVENTS.CALL || !payload || typeof payload !== 'object') {
          throw new Error(`Unexpected automation socket event: ${event}`);
        }
        const method = Reflect.get(payload, 'method');
        if (typeof method !== 'string') throw new Error('Missing exact Machine RPC method');
        const decoded = await socketRpcCodec.decodeRequestParams({ mode: 'plain' }, Reflect.get(payload, 'params'), method);
        const request = decoded.params;
        if (!request || typeof request !== 'object') throw new Error('Missing Machine RPC request');
        // Native Agent readiness is observed through the Machine's network
        // boundary; keep the real startup/admission owners beneath it.
        if (method.endsWith(`:${RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE}`)) {
          const result = { protocolVersion: 1, projection: { v: 2, generation: 1, familiesById: {}, agentsById: {
            codex: { id: 'codex', title: 'Codex', capabilities: { sessions: { open: ['create'], delivery: ['newTurn'], cancel: true } } },
          } } };
          return { ok: true, result: await socketRpcCodec.encodeResponse({ mode: 'plain' }, result, decoded.callId) };
        }
        if (method.endsWith(`:${RPC_METHODS.CAPABILITIES_DETECT}`)) {
          const result = { protocolVersion: 1, results: { 'cli.codex': { ok: true, checkedAt: 1, data: {
            installed: true, version: null, latestVersion: null, update: { supported: false, command: null },
            signIn: { status: 'signedIn', loginSupport: 'unsupported' }, platform: { supported: true },
            install: { available: false, mode: 'none', sizeBytes: null, guideUrl: null }, dependencies: [],
          } } } };
          return { ok: true, result: await socketRpcCodec.encodeResponse({ mode: 'plain' }, result, decoded.callId) };
        }
        if (mockExecutionRunRpc.getMockImplementation() && (method.endsWith(`:${RPC_METHODS.CAPABILITIES_DESCRIBE}`)
          || method.endsWith(`:${SESSION_RPC_METHODS.EXECUTION_RUN_WAIT}`))) {
          const result = await mockExecutionRunRpc(method, request);
          return { ok: true, result: await socketRpcCodec.encodeResponse({ mode: 'plain' }, result, decoded.callId) };
        }
        const sessionId = Reflect.get(request, 'sessionId');
        const spawnNonce = Reflect.get(request, 'spawnNonce');
        if ((method.endsWith(`:${RPC_METHODS.SPAWN_HAPPY_SESSION}`)
          || method.endsWith(`:${RPC_METHODS.SPAWN_HAPPY_SESSION_PROVIDER_SAFE}`)) && !sessionId) {
          await freshSpawnBoundary(socket);
        }
        if (typeof sessionId === 'string' && typeof spawnNonce === 'string') resumed.set(spawnNonce, sessionId);
        let acknowledgement: unknown;
        const handled = respondToExactMachineSessionSpawnRpc({ event,
          args: [{ method, params: request }, (value: unknown) => { acknowledgement = value; }],
          machineId: 'machine-1', sessionId: typeof sessionId === 'string' ? sessionId : 'fresh-session' });
        const isSpawn = method.endsWith(`:${RPC_METHODS.SPAWN_HAPPY_SESSION}`)
          || method.endsWith(`:${RPC_METHODS.SPAWN_HAPPY_SESSION_PROVIDER_SAFE}`);
        let result: unknown;
        if (isSpawn && typeof sessionId === 'string') {
          // Resume reads the daemon's SpawnSessionResult, not the fresh public
          // Session-creation acknowledgement modeled by the shared helper.
          result = { type: 'success', sessionId } satisfies SpawnSessionResult;
        } else if (handled && acknowledgement && typeof acknowledgement === 'object') {
          result = Reflect.get(acknowledgement, 'result');
        } else if (method.endsWith(`:${RPC_METHODS.DAEMON_SPAWN_SESSION_RESOLVE}`)
          || method.endsWith(`:${RPC_METHODS.DAEMON_SPAWN_SESSION_RESOLVE_BY_NONCE}`)) {
          const resolved = resumed.get(typeof spawnNonce === 'string' ? spawnNonce : '');
          result = resolved ? { status: 'success', sessionId: resolved } : { status: 'not_found' };
        } else {
          throw new Error(`Unexpected automation Machine RPC: ${method}`);
        }
        return { ok: true, result: await socketRpcCodec.encodeResponse({ mode: 'plain' }, result, decoded.callId) };
      },
    }));
    migrationBoundary.list.mockReset().mockResolvedValue({ automations: [], nextCursor: null });
    migrationBoundary.get.mockReset();
    migrationBoundary.reconcile.mockReset();
    // The canonical Action reads the Home's authenticated feature descriptor
    // through Fetch, independently of its Axios Automation transport.
    vi.stubGlobal('fetch', async (url: string | URL | Request) => {
      const path = new URL(String(url)).pathname;
      if (path === '/v1/account/profile') return new Response(JSON.stringify({ username: 'capacity-account' }), { status: 200 });
      return new Response(JSON.stringify(path.startsWith('/v1/features')
        ? FeaturesResponseSchema.parse({ features: { automations: { enabled: true }, workflows: { enabled: true } }, capabilities: {} })
        : { error: 'unexpected_network_request' }), { status: path.startsWith('/v1/features') ? 200 : 404 });
    });
    vi.useRealTimers();
  });

  it('holds fresh claims during a temporary drain and consumes the same queued wake after reopening', async () => {
    mockPost.mockClear();
    const now = Date.now();
    process.env.HAPPIER_SERVER_URL = 'https://api.example.test';
    process.env.HAPPIER_WEBAPP_URL = 'https://app.example.test';
    process.env.HAPPIER_HOME_DIR = join(os.tmpdir(), `happier-drain-claim-${now}-${Math.random()}`);
    reloadCapacityConfiguration();
    mockGet.mockResolvedValue({ data: { assignments: [], settings: DEFAULT_WORKER_SETTINGS } });
    mockPost.mockResolvedValue({ data: { run: null, automation: null, accountCurrentness: null } });
    const admissionDrain = createDaemonAdmissionDrain();
    const releaseDrain = admissionDrain.beginTemporaryDrain();
    const worker = startCapacityAutomationWorker({ token: 'token',
      credentials: { token: 'token', encryption: null }, machineId: 'machine-1', admissionDrain });
    try {
      await worker.refreshAssignments();
      worker.handleServerUpdate({ id: 'drain-wake', seq: 1, createdAt: now, body: {
        t: 'automation-run-updated', runId: 'drain-run', automationId: null, state: 'queued', scheduledAt: now,
        startedAt: null, finishedAt: null, updatedAt: now, machineId: null, targetMachineId: 'machine-1',
      } } satisfies Update);
      await new Promise((resolve) => setTimeout(resolve, 30));
      await settleRequestDispatch();
      expect(mockPost.mock.calls.filter(([url]) => String(url).endsWith('/runs/claim'))).toHaveLength(0);
      releaseDrain();
      await waitForCondition(() => mockPost.mock.calls.some(([url]) => String(url).endsWith('/runs/claim')));
    } finally { worker.stop(); }
  });

  it.each(['queued', 'succeeded'] as const)('reports missing requester custody without claiming or reading Workflow content with the custodian bearer (%s)', async state => {
    mockPost.mockClear();
    const now = Date.now();
    process.env.HAPPIER_HOME_DIR = join(os.tmpdir(), `happier-missing-requester-${now}-${Math.random()}`);
    reloadCapacityConfiguration();
    const { configuration } = await import('@/configuration');
    mockGet.mockResolvedValue({ data: { assignments: [], settings: DEFAULT_WORKER_SETTINGS } });
    mockPost.mockImplementation(async (url: string) => ({ data: url.endsWith('/requester-custody-unavailable')
      ? { recorded: true } : { run: null, automation: null, accountCurrentness: null } }));
    const worker = startCapacityAutomationWorker({ token: 'custodian-token', credentials: { token: 'custodian-token', encryption: null },
      machineId: 'machine-1', requesterHomeServerIdentityId: 'srv_guest_home', requesterWorkAttributionV1: {
        serverId: configuration.activeServerId, accountId: 'custodian', machineId: 'machine-1', installationId: 'installation' } });
    try {
      await worker.catchUp();
      await waitForCondition(() => mockPost.mock.calls.some(([url]) => String(url).endsWith('/runs/claim')));
      await settleRequestDispatch();
      mockPost.mockClear();
      worker.handleServerUpdate({ id: 'missing-guest-wake', seq: 1, createdAt: now, body: {
        t: 'automation-run-updated', runId: 'guest-run', automationId: 'automation', requesterScope: { kind: 'workflow_trigger', id: 'missing' },
        state, scheduledAt: now, startedAt: null, finishedAt: state === 'succeeded' ? now : null,
        updatedAt: now, machineId: null, targetMachineId: 'machine-1',
      } } satisfies Update);
      await waitForCondition(() => mockPost.mock.calls.some(([url]) => String(url).endsWith('/requester-custody-unavailable')));
      expect(mockPost.mock.calls).toEqual([[
        expect.stringContaining('/runs/guest-run/requester-custody-unavailable'), { machineId: 'machine-1' },
        expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer custodian-token' }) }),
      ]]);
    } finally { await worker.stop(); }
  });

  it.each(['matching', 'different'] as const)('binds pre-retained guest trigger catch-up to the captured Home (%s identity)', async homeIdentity => {
    const now = Date.now();
    process.env.HAPPIER_HOME_DIR = join(os.tmpdir(), `happier-requester-catchup-${now}-${Math.random()}`);
    reloadCapacityConfiguration();
    const { configuration } = await import('@/configuration');
    const attribution = { serverId: configuration.activeServerId, accountId: 'guest', machineId: 'machine-1', installationId: 'installation' };
    await retainWorkflowRequesterCredentials({ happyHomeDir: configuration.happyHomeDir, scopeId: 'offline-trigger',
      automationId: 'offline-deleted-automation', homeServerIdentityId: homeIdentity === 'matching' ? 'srv_captured_home' : 'srv_other_home',
      attribution, credentials: { token: 'guest-token', encryption: null } });
    mockGet.mockImplementation(async (url: string) => ({ status: 200, data: url.endsWith('/profile') ? { id: 'guest' }
      : url.endsWith('/currentness') ? { mode: 'plain', version: 1, updatedAt: 1, signingKeyFingerprint: null, contentKeyFingerprint: null }
      : { assignments: [], settings: DEFAULT_WORKER_SETTINGS } }));
    await confirmGuestTriggerPublication({ ...attribution, happyHomeDir: configuration.happyHomeDir, scopeId: 'offline-trigger',
      homeServerIdentityId: homeIdentity === 'matching' ? 'srv_captured_home' : 'srv_other_home' }, 'offline-deleted-automation');
    mockPost.mockImplementation(async (url: string) => ({ data: url.endsWith('/workflow-storage') ? { runs: [] }
      : { run: null, automation: null, accountCurrentness: null } }));
    const worker = startCapacityAutomationWorker({ token: 'custodian-token', credentials: { token: 'custodian-token', encryption: null },
      machineId: 'machine-1', requesterHomeServerIdentityId: 'srv_captured_home',
      requesterWorkAttributionV1: { ...attribution, accountId: 'custodian' } });
    try {
      await worker.catchUp();
      const scopes = await listWorkflowRequesterCredentialScopes({ ...attribution, happyHomeDir: configuration.happyHomeDir });
      if (homeIdentity === 'matching') {
        expect(scopes).toEqual({ status: 'ready', bindings: [] });
        expect(migrationBoundary.get).toHaveBeenCalledWith(expect.objectContaining({ token: 'guest-token', automationId: 'offline-deleted-automation' }));
      } else {
        expect(scopes).toMatchObject({ status: 'ready', bindings: [{ sessionId: 'offline-trigger' }] });
        expect(migrationBoundary.get).not.toHaveBeenCalled();
      }
    } finally { worker.stop(); }
  });

  it('claims with an old retained sign-in and drops the recovery key stored beside it', async () => {
    const happyHomeDir = join(os.tmpdir(), `happier-requester-skew-${Date.now()}-${Math.random()}`);
    process.env.HAPPIER_HOME_DIR = happyHomeDir;
    reloadCapacityConfiguration();
    const { configuration } = await import('@/configuration');
    const machineId = 'machine-1';
    const homeServerIdentityId = 'srv_guest_home';
    const attribution = { serverId: configuration.activeServerId, accountId: 'guest', machineId, installationId: 'installation' };
    const runId = '00000000-0000-4000-8000-000000000062';
    const legacy = { happyHomeDir, sessionId: runId, attribution, scope: 'workflow_trigger' as const };
    await writePrivateOwnerFile({ path: requesterSessionCredentialPath(legacy), contents: JSON.stringify({
      v: 1, sessionId: legacy.sessionId, scope: legacy.scope, attribution, homeServerIdentityId,
      credentials: encodeStoredCredentials({ token: 'legacy-token', encryption: { type: 'legacy', secret: new Uint8Array(32).fill(5) } }),
    }) });
    await retainWorkflowRequesterCredentials({ happyHomeDir, scopeId: 'fresh-run', attribution, homeServerIdentityId,
      credentials: { token: 'guest-token', encryption: null } });
    mockGet.mockImplementation(async (url: string) => ({ status: 200, data: url.endsWith('/profile') ? { id: 'guest' }
      : url.endsWith('/currentness') ? { mode: 'plain', version: 1, updatedAt: 1, signingKeyFingerprint: null, contentKeyFingerprint: null }
      : { assignments: [], settings: DEFAULT_WORKER_SETTINGS } }));
    let claimed = false;
    mockPost.mockImplementation(async (url: string, _body: unknown, options: { headers: { Authorization: string } }) => {
      if (url.endsWith('/workflow-storage')) return { data: { runs: [] } };
      if (!url.endsWith('/runs/claim') || claimed || options.headers.Authorization !== 'Bearer legacy-token') {
        return { data: { run: null, automation: null, accountCurrentness: null } };
      }
      claimed = true;
      return { data: { run: { id: runId, automationId: null, leaseExpiresAt: Date.now() + 30_000, attempt: 1, revision: 1,
        recipeKind: 'workflow-v2', origin: { kind: 'direct' }, workflowAcceptedSnapshotEnvelope: '{}', triggerId: null, triggerRetired: false },
        automation: null, accountCurrentness: V3_CLAIM_CURRENTNESS } };
    });
    const stepCredentials: StoredCredentials[] = [];
    const worker = startCapacityAutomationWorker({ token: 'custodian-token', credentials: { token: 'custodian-token', encryption: null },
      machineId, requesterHomeServerIdentityId: homeServerIdentityId,
      requesterWorkAttributionV1: { ...attribution, accountId: 'custodian' },
      coordinateWorkflowRun: async (_claim, runCredentials) => {
        stepCredentials.push(runCredentials.credentials);
        throw new Error('step_boundary');
      } });
    try {
      await worker.catchUp();
      await waitForCondition(() => mockPost.mock.calls.some(([url, body, options]) => String(url).endsWith('/runs/claim')
        && body.scope === 'workflow' && options.headers.Authorization === 'Bearer guest-token'));
      const now = Date.now();
      worker.handleServerUpdate({ id: runId, seq: 1, createdAt: now, body: {
        t: 'automation-run-updated', runId, automationId: null, requesterScope: { kind: 'workflow_trigger', id: runId },
        state: 'queued', scheduledAt: now, startedAt: null, finishedAt: null, updatedAt: now, machineId: null, targetMachineId: machineId,
      } } satisfies Update);
      // The sign-in still claims this person's Run; the key beside it never reaches the step.
      await expect.poll(() => stepCredentials.map(({ token, encryption }) => ({ token, encryption })))
        .toEqual([{ token: 'legacy-token', encryption: null }]);
    } finally { worker.stop(); }
  });

  it.each([
    ['Restricted', { status: 200, data: createMachineAccessReadFixture({ machineId: 'machine-1', custodianAccountId: 'custodian',
      effectiveAccessClass: 'restricted' }) }],
    ['no grant', { status: 403, data: { error: 'machine_access_denied' } }],
  ] as const)('reports a %s guest wake without claiming through its retained custody', async (_access, accessResponse) => {
    const now = Date.now();
    process.env.HAPPIER_HOME_DIR = join(os.tmpdir(), `happier-requester-restricted-${now}-${Math.random()}`);
    reloadCapacityConfiguration();
    const { configuration } = await import('@/configuration');
    const attribution = { serverId: configuration.activeServerId, accountId: 'guest', machineId: 'machine-1', installationId: 'installation' };
    await retainWorkflowRequesterCredentials({ happyHomeDir: configuration.happyHomeDir, scopeId: 'guest-trigger', attribution,
      homeServerIdentityId: 'srv_guest_home', credentials: { token: 'guest-token', encryption: null } });
    mockGet.mockImplementation(async (url: string) => ({ status: 200, data: url.endsWith('/profile') ? { id: 'guest' }
      : url.endsWith('/currentness') ? { mode: 'plain', version: 1, updatedAt: 1, signingKeyFingerprint: null, contentKeyFingerprint: null }
      : { assignments: [], settings: DEFAULT_WORKER_SETTINGS } }));
    mockMachineAccessGet.mockResolvedValue(accessResponse);
    mockPost.mockImplementation(async (url: string) => ({ data: url.endsWith('/requester-custody-unavailable') ? { recorded: true }
      : url.endsWith('/workflow-storage') ? { runs: [] } : { run: null, automation: null, accountCurrentness: null } }));
    const worker = startCapacityAutomationWorker({ token: 'custodian-token', credentials: { token: 'custodian-token', encryption: null },
      machineId: 'machine-1', requesterHomeServerIdentityId: 'srv_guest_home', requesterWorkAttributionV1: { ...attribution, accountId: 'custodian' } });
    try {
      await worker.catchUp();
      worker.handleServerUpdate({ id: 'restricted-guest-wake', seq: 1, createdAt: now, body: {
        t: 'automation-run-updated', runId: 'guest-run', automationId: 'automation', requesterScope: { kind: 'workflow_trigger', id: 'guest-trigger' },
        state: 'queued', scheduledAt: now, startedAt: null, finishedAt: null, updatedAt: now, machineId: null, targetMachineId: 'machine-1',
      } } satisfies Update);
      await waitForCondition(() => mockPost.mock.calls.some(([url]) => String(url).endsWith('/runs/guest-run/requester-custody-unavailable')));
      expect(mockMachineAccessGet).toHaveBeenCalledWith(expect.stringContaining('/v1/machines/machine-1/access?includeAccessClass=1'),
        expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer guest-token' }) }));
      expect(mockPost.mock.calls.filter(([url, , options]) => String(url).endsWith('/runs/claim')
        && options.headers.Authorization === 'Bearer guest-token')).toEqual([]);
    } finally { worker.stop(); }
  });

  it('keeps an admitted guest Run pending when the daemon stops during custody lookup', async () => {
    const now = Date.now();
    process.env.HAPPIER_HOME_DIR = join(os.tmpdir(), `happier-requester-lookup-stop-${now}-${Math.random()}`);
    reloadCapacityConfiguration();
    const { configuration } = await import('@/configuration');
    const machineId = 'machine-1';
    const homeId = 'srv_guest_home';
    const runId = 'pending-guest-run';
    const attribution = { serverId: configuration.activeServerId, accountId: 'guest', machineId, installationId: 'installation' };
    const profileRequested = createDeferred<void>();
    const releaseProfile = createDeferred<void>();
    mockGet.mockImplementation(async (url: string) => {
      if (url.endsWith('/profile')) {
        profileRequested.resolve();
        await releaseProfile.promise;
        return { status: 200, data: { id: attribution.accountId } };
      }
      return { data: { assignments: [], settings: DEFAULT_WORKER_SETTINGS } };
    });
    mockPost.mockResolvedValue({ data: { run: null, automation: null, accountCurrentness: null } });
    const worker = startCapacityAutomationWorker({ token: 'custodian-token', credentials: { token: 'custodian-token', encryption: null },
      machineId, requesterHomeServerIdentityId: homeId, requesterWorkAttributionV1: { ...attribution, accountId: 'custodian' } });
    try {
      await worker.refreshAssignments();
      await retainWorkflowRequesterCredentials({ scopeId: runId, happyHomeDir: configuration.happyHomeDir,
        attribution, credentials: { token: 'guest-token', encryption: null }, homeServerIdentityId: homeId });
      worker.handleServerUpdate({ id: runId, seq: 1, createdAt: now, body: {
        t: 'automation-run-updated', runId, automationId: null, requesterScope: { kind: 'workflow_trigger', id: runId },
        state: 'queued', scheduledAt: now, startedAt: null, finishedAt: null, updatedAt: now, machineId: null, targetMachineId: machineId,
      } } satisfies Update);
      await profileRequested.promise;
      worker.stop();
      releaseProfile.resolve();
      await worker.liveWorkProducer.read();
      expect(mockPost.mock.calls.some(([url]) => String(url).endsWith(`/runs/${runId}/requester-custody-unavailable`))).toBe(false);
    } finally { releaseProfile.resolve(); worker.stop(); }
  });

  it('observes newly retained guest trigger custody and retires an offline-deleted schedule at Account reconnect', async () => {
    const now = Date.now();
    process.env.HAPPIER_HOME_DIR = join(os.tmpdir(), `happier-requester-observation-${now}-${Math.random()}`);
    reloadCapacityConfiguration();
    const { configuration } = await import('@/configuration');
    const attribution = { serverId: configuration.activeServerId, accountId: 'guest', machineId: 'machine-1', installationId: 'installation' };
    mockGet.mockImplementation(async (url: string) => ({ status: 200, data: url.endsWith('/profile') ? { id: 'guest' }
      : url.endsWith('/currentness') ? { mode: 'plain', version: 1, updatedAt: 1, signingKeyFingerprint: null, contentKeyFingerprint: null }
      : { assignments: [], settings: DEFAULT_WORKER_SETTINGS } }));
    mockPost.mockImplementation(async (url: string) => ({ data: url.endsWith('/workflow-storage') ? { runs: [] }
      : { run: null, automation: null, accountCurrentness: null } }));
    const worker = startCapacityAutomationWorker({ token: 'custodian-token', credentials: { token: 'custodian-token', encryption: null },
      machineId: 'machine-1', requesterHomeServerIdentityId: 'srv_guest_home',
      requesterWorkAttributionV1: { ...attribution, accountId: 'custodian' } });
    try {
      await worker.refreshAssignments();
      await retainWorkflowRequesterCredentials({ happyHomeDir: configuration.happyHomeDir, scopeId: 'guest-trigger',
        automationId: 'deleted-automation', homeServerIdentityId: 'srv_guest_home',
        attribution, credentials: { token: 'guest-token', encryption: null } });
      await confirmGuestTriggerPublication({ ...attribution, happyHomeDir: configuration.happyHomeDir, scopeId: 'guest-trigger',
        homeServerIdentityId: 'srv_guest_home' }, 'deleted-automation');
      const guestSocketIndex = () => socketIoBoundary.mock.calls.findIndex(([, options]) =>
        options.auth?.clientType === 'user-scoped' && options.auth.token === 'guest-token');
      await waitForCondition(() => guestSocketIndex() !== -1);
      const guestSocket: ApiSessionSocketStub = socketIoBoundary.mock.results[guestSocketIndex()]!.value;
      guestSocket.trigger('connect');
      await expect.poll(async () => {
        const scopes = await listWorkflowRequesterCredentialScopes({ ...attribution, happyHomeDir: configuration.happyHomeDir });
        return scopes.status === 'ready' ? scopes.bindings.map(row => row.sessionId) : scopes.status;
      }).toEqual([]);
      expect(migrationBoundary.get).toHaveBeenCalledWith(expect.objectContaining({ token: 'guest-token', automationId: 'deleted-automation' }));
    } finally { worker.stop(); }
  });

  it.each(['empty', 'retry_after', 'unavailable', 'pushed'] as const)('selects the guest custody bearer and shares claim recovery with the worker (%s)', async failure => {
    mockPost.mockClear();
    const now = Date.now();
    process.env.HAPPIER_SERVER_URL = 'https://api.example.test';
    process.env.HAPPIER_WEBAPP_URL = 'https://app.example.test';
    process.env.HAPPIER_HOME_DIR = join(os.tmpdir(), `happier-requester-claim-${now}-${Math.random()}`);
    reloadCapacityConfiguration();
    const { configuration } = await import('@/configuration');
    const attribution = { serverId: configuration.activeServerId, accountId: 'guest', machineId: 'machine-1', installationId: 'installation' };
    await retainWorkflowRequesterCredentials({ happyHomeDir: configuration.happyHomeDir, scopeId: 'guest-trigger',
      attribution, credentials: { token: 'guest-token', encryption: null }, homeServerIdentityId: 'srv_guest_home' });
    mockGet.mockImplementation(async (url: string) => ({ status: 200, data: url.endsWith('/profile') ? { id: 'guest' }
      : url.endsWith('/currentness') ? { mode: 'plain', version: 1, updatedAt: 1, signingKeyFingerprint: null, contentKeyFingerprint: null }
      : { assignments: [], settings: DEFAULT_WORKER_SETTINGS } }));
    let failClaims = failure !== 'empty';
    mockPost.mockImplementation(async (url: string) => {
      if (url.endsWith('/runs/claim') && failClaims) throw { response: { status: failure === 'retry_after' ? 429 : 503,
        ...(failure === 'retry_after' ? { headers: { 'retry-after': '600' } } : {}) } };
      return { data: { run: null, automation: null, accountCurrentness: null } };
    });
    if (failure !== 'empty') vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    // The phase line's log-file flush has its own timer; only the worker's timers count here.
    vi.spyOn(logger, 'infoFile').mockImplementation(() => {});
    const deadlineTimers = vi.fn(globalThis.setTimeout);
    if (failure !== 'empty') vi.stubGlobal('setTimeout', deadlineTimers);
    const worker = startCapacityAutomationWorker({ token: 'custodian-token', credentials: { token: 'custodian-token', encryption: null },
      machineId: 'machine-1', requesterWorkAttributionV1: { ...attribution, accountId: 'custodian' }, requesterHomeServerIdentityId: 'srv_guest_home' });
    try {
      await worker.refreshAssignments();
      worker.handleServerUpdate({ id: 'guest-wake', seq: 1, createdAt: now, body: {
        t: 'automation-run-updated', runId: 'guest-run', automationId: 'automation', requesterScope: { kind: 'workflow_trigger', id: 'guest-trigger' },
        state: 'queued', scheduledAt: now, startedAt: null, finishedAt: null,
        updatedAt: now, machineId: null, targetMachineId: 'machine-1',
      } } satisfies Update);
      if (failure !== 'empty') await vi.advanceTimersByTimeAsync(0);
      await waitForCondition(() => mockPost.mock.calls.some(([url]) => String(url).endsWith('/runs/claim')));
      const claims = mockPost.mock.calls.filter(([url]) => String(url).endsWith('/runs/claim'));
      expect(claims.some(([, body, options]) => body.scope === 'workflow' && options.headers.Authorization === 'Bearer guest-token')).toBe(true);
      if (failure !== 'empty') {
        await waitForCondition(() => mockWarn.mock.calls.some(([message]) => String(message).endsWith('Automation worker tick failed')));
        await settleRequestDispatch();
        expect(vi.getTimerCount()).toBe(1);
        const retryDelayMs = Number(deadlineTimers.mock.calls.at(-1)?.[1]);
        if (failure === 'retry_after') expect(retryDelayMs).toBe(600_000);
        else {
          expect(retryDelayMs).toBeGreaterThanOrEqual(5_000);
          expect(retryDelayMs).toBeLessThanOrEqual(60_000);
        }
        deadlineTimers.mockClear();
        // A new push claims at once; without one the claim's own next time brings it back.
        await vi.advanceTimersByTimeAsync(failure === 'pushed' ? 1_000 : retryDelayMs - 1);
        expect(mockPost.mock.calls.filter(([url]) => String(url).endsWith('/runs/claim'))).toHaveLength(1);
        expect(deadlineTimers.mock.calls.filter(([, delay]) => delay === 0)).toHaveLength(0);
        failClaims = false;
        if (failure === 'pushed') worker.handleServerUpdate({ id: 'guest-recovery', seq: 2, createdAt: Date.now(), body: {
          t: 'automation-run-updated', runId: 'guest-run', automationId: 'automation', requesterScope: { kind: 'workflow_trigger', id: 'guest-trigger' },
          state: 'queued', scheduledAt: now, startedAt: null, finishedAt: null,
          updatedAt: Date.now(), machineId: null, targetMachineId: 'machine-1',
        } } satisfies Update);
        await vi.advanceTimersByTimeAsync(1);
        await waitForCondition(() => mockPost.mock.calls.filter(([url]) => String(url).endsWith('/runs/claim')).length === 2);
        await settleRequestDispatch();
        expect(mockPost.mock.calls.filter(([url]) => String(url).endsWith('/runs/claim'))
          .every(([, , options]) => options.headers.Authorization === 'Bearer guest-token')).toBe(true);
      }
    } finally { worker.stop(); vi.unstubAllGlobals(); vi.useRealTimers(); }
  });

  it.each(['answers', 'refuses', 'custodian work'] as const)(
    "checks a guest's sign-in again after a failed check without another wake (%s)", async mode => {
      mockPost.mockClear();
      const now = Date.now();
      process.env.HAPPIER_SERVER_URL = 'https://api.example.test';
      process.env.HAPPIER_WEBAPP_URL = 'https://app.example.test';
      process.env.HAPPIER_HOME_DIR = join(os.tmpdir(), `happier-requester-check-${now}-${Math.random()}`);
      reloadCapacityConfiguration();
      const { configuration } = await import('@/configuration');
      const attribution = { serverId: configuration.activeServerId, accountId: 'guest', machineId: 'machine-1', installationId: 'installation' };
      await retainWorkflowRequesterCredentials({ happyHomeDir: configuration.happyHomeDir, scopeId: 'guest-run',
        attribution, credentials: { token: 'guest-token', encryption: null }, homeServerIdentityId: 'srv_guest_home' });
      let profileStatus = 503;
      let profileReads = 0;
      mockGet.mockImplementation(async (url: string) => {
        if (url.endsWith('/profile')) {
          profileReads++;
          if (profileStatus !== 200) throw { response: { status: profileStatus } };
          return { status: 200, data: { id: 'guest' } };
        }
        return { status: 200, data: url.endsWith('/currentness')
          ? { mode: 'plain', version: 1, updatedAt: 1, signingKeyFingerprint: null, contentKeyFingerprint: null }
          : { assignments: [], settings: DEFAULT_WORKER_SETTINGS } };
      });
      mockPost.mockImplementation(async (url: string) => ({ data: url.endsWith('/requester-custody-unavailable')
        ? { recorded: true } : { run: null, automation: null, accountCurrentness: null } }));
      // The worker's own start-up catch-up may claim for the custodian at any time; it says nothing about the guest.
      const claims = (token: string) => mockPost.mock.calls.filter(([url, , options]) => String(url).endsWith('/runs/claim')
        && options.headers.Authorization === `Bearer ${token}`).length;
      const refusals = () => mockPost.mock.calls.filter(([url]) => String(url).endsWith('/guest-run/requester-custody-unavailable'));
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
      const worker = startCapacityAutomationWorker({ token: 'custodian-token', credentials: { token: 'custodian-token', encryption: null },
        machineId: 'machine-1', requesterWorkAttributionV1: { ...attribution, accountId: 'custodian' }, requesterHomeServerIdentityId: 'srv_guest_home' });
      const wake = (runId: string, seq: number, guest = false) => worker.handleServerUpdate({ id: runId, seq, createdAt: now, body: {
        t: 'automation-run-updated', runId, automationId: null,
        ...(guest ? { requesterScope: { kind: 'workflow_trigger', id: 'guest-run' } } : {}),
        state: 'queued', scheduledAt: now, startedAt: null, finishedAt: null,
        updatedAt: now, machineId: null, targetMachineId: 'machine-1',
      } } satisfies Update);
      try {
        await worker.refreshAssignments();
        wake('guest-run', 1, true);
        await vi.advanceTimersByTimeAsync(0);
        await waitForCondition(() => mockWarn.mock.calls.some(([message]) => String(message).endsWith('Automation worker tick failed')));
        await settleRequestDispatch();
        expect(claims('guest-token')).toBe(0);
        // The Run still waits here, so this computer is not known to be idle.
        expect(await worker.liveWorkProducer.read()).toMatchObject({ coverage: 'unknown' });
        if (mode === 'custodian work') {
          wake('custodian-run', 2);
          await vi.advanceTimersByTimeAsync(0);
          await waitForCondition(() => claims('custodian-token') > 0);
          expect(claims('guest-token')).toBe(0);
          return;
        }
        profileStatus = mode === 'answers' ? 200 : 401;
        await vi.advanceTimersByTimeAsync(60_000);
        if (mode === 'answers') {
          await waitForCondition(() => claims('guest-token') > 0);
          expect(refusals()).toEqual([]);
        } else {
          await waitForCondition(() => refusals().length > 0);
          await settleRequestDispatch();
          const settledReads = profileReads;
          await vi.advanceTimersByTimeAsync(600_000);
          expect(profileReads).toBe(settledReads);
          expect(refusals()).toHaveLength(1);
          expect(claims('guest-token')).toBe(0);
        }
      } finally { void worker.stop(); vi.useRealTimers(); }
    },
  );

  it.each(['queued before the guest claim', 'received after failed guest custody release'] as const)(
    'claims custodian work %s', async mode => {
      const now = Date.now();
      const machineId = 'machine-1';
      const scopeId = 'guest-trigger';
      const homeServerIdentityId = 'srv_guest_home';
      process.env.HAPPIER_HOME_DIR = join(os.tmpdir(), `happier-claim-release-${now}-${Math.random()}`);
      reloadCapacityConfiguration();
      const { configuration } = await import('@/configuration');
      const attribution = { serverId: configuration.activeServerId, accountId: 'guest', machineId, installationId: 'installation' };
      const admissionDrain = createDaemonAdmissionDrain();
      let reopen: (() => void) | undefined;
      const finishGuestClaim = createDeferred<void>();
      let retiredCustodyRead = false;
      const claims: { scope: string | undefined; bearer: string }[] = [];
      mockGet.mockImplementation(async (url: string) => ({ status: 200, data: url.endsWith('/profile') ? { id: 'guest' }
        : url.endsWith('/currentness') ? { mode: 'plain', version: 1, updatedAt: 1, signingKeyFingerprint: null, contentKeyFingerprint: null }
        : { assignments: [], settings: DEFAULT_WORKER_SETTINGS } }));
      mockPost.mockImplementation(async (url: string, body: { scope?: string }, options: { headers: { Authorization: string } }) => {
        if (url.endsWith('/workflow-storage')) {
          retiredCustodyRead = true;
          throw new Error('Requester custody inventory unavailable');
        }
        if (url.endsWith('/runs/claim')) {
          const bearer = options.headers.Authorization;
          claims.push({ scope: body.scope, bearer });
          if (bearer === 'Bearer guest-token') {
            await finishGuestClaim.promise;
          }
        }
        return { data: { run: null, automation: null, accountCurrentness: null } };
      });
      const worker = startCapacityAutomationWorker({ machineId, token: 'custodian-token', admissionDrain,
        credentials: { token: 'custodian-token', encryption: null }, requesterHomeServerIdentityId: homeServerIdentityId,
        requesterWorkAttributionV1: { ...attribution, accountId: 'custodian' } });
      const wake = (runId: string, seq: number, guest = false) => worker.handleServerUpdate({ id: runId, seq, createdAt: now, body: {
        t: 'automation-run-updated', runId, automationId: guest ? 'automation' : null,
        ...(guest ? { requesterScope: { kind: 'workflow_trigger', id: scopeId } } : {}),
        state: 'queued', scheduledAt: now, startedAt: null, finishedAt: null,
        updatedAt: now, machineId: null, targetMachineId: machineId,
      } } satisfies Update);
      try {
        await worker.catchUp();
        await expect.poll(() => claims).toContainEqual({ scope: 'execution', bearer: 'Bearer custodian-token' });
        await settleRequestDispatch();
        claims.length = 0;
        reopen = admissionDrain.beginTemporaryDrain();
        await retainWorkflowRequesterCredentials({ happyHomeDir: configuration.happyHomeDir, scopeId, homeServerIdentityId,
          attribution, credentials: { token: 'guest-token', encryption: null } });
        wake('guest-run', 1, true);
        if (mode === 'queued before the guest claim') wake('custodian-run', 2);
        reopen();
        await expect.poll(() => claims).toEqual([{ scope: 'workflow', bearer: 'Bearer guest-token' }]);
        if (mode === 'received after failed guest custody release') {
          await retireWorkflowRequesterCredentials({ ...attribution, happyHomeDir: configuration.happyHomeDir, scopeId });
          finishGuestClaim.resolve();
          await expect.poll(() => retiredCustodyRead).toBe(true);
          await settleRequestDispatch();
          wake('custodian-run', 2);
        } else {
          finishGuestClaim.resolve();
        }
        await expect.poll(() => claims).toEqual([
          { scope: 'workflow', bearer: 'Bearer guest-token' }, { scope: 'execution', bearer: 'Bearer custodian-token' },
        ]);
        if (mode === 'received after failed guest custody release') {
          expect(mockWarn).toHaveBeenCalledWith(expect.stringMatching(/requester.*release failed/i), expect.anything());
        }
      } finally {
        finishGuestClaim.resolve();
        reopen?.();
        // A stuck baseline claim also prevents graceful stop from resolving.
        void worker.stop();
      }
    },
  );

  it('claims the next guest occurrence when its wake arrives during an older empty claim', async () => {
    const now = Date.now();
    const machineId = 'machine-1';
    const triggerId = 'guest-trigger';
    const runId = '00000000-0000-4000-8000-000000000061';
    const automationId = 'automation';
    process.env.HAPPIER_HOME_DIR = join(os.tmpdir(), `happier-requester-next-occurrence-${now}-${Math.random()}`);
    reloadCapacityConfiguration();
    const { configuration } = await import('@/configuration');
    const attribution = { serverId: configuration.activeServerId, accountId: 'guest', machineId, installationId: 'installation' };
    const guestCredentials = { token: 'guest-token', encryption: null };
    const occurrenceAdmission = { actorAccountId: 'guest', custodianAccountId: 'custodian', machineId,
      installationId: 'installation', role: 'use', encryptionMode: 'plain' } as const;
    const homeId = 'srv_guest_home';
    const origin = { kind: 'automation' as const, automationId };
    const materialized = await materializeWorkflowAcceptedSnapshotV1({
      definition: { version: 1, blocks: [{ kind: 'wait', id: 'review', document: { text: 'Review', references: [], attachments: [] } }] },
      context: { source: origin, inputs: {}, machineId, executionTarget: { kind: 'session' },
        workspaceTarget: { project: { machineId, directory: '/repo', checkoutRootPath: '/repo' } },
        authorization: { principal: { kind: 'host' } } },
      admission: { kind: 'user' }, effects: { resolveTargetAvailability: async () => true },
    });
    if (!materialized.ok) throw new Error(materialized.error.code);
    const acceptedEnvelope = serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
      mode: 'plain', binding: { v: 1, purpose: 'accepted_snapshot', accountId: attribution.accountId, runId },
      acceptedSnapshot: materialized.snapshot,
    }));
    const storage = createWorkflowRunStorageTestkit({ runId, machineId, origin, acceptedEnvelope, state: 'claimed',
      keyCensus: { ...createPlainWorkflowRunKeyCensusFixture({ runId, accountId: attribution.accountId }),
        ownerAccountCurrentness: V3_CLAIM_CURRENTNESS } });
    mockGet.mockImplementation(async (url: string) => ({ status: 200, data: url.endsWith('/profile') ? { id: 'guest' }
      : url.endsWith('/currentness') ? createAccountCurrentnessResponse(V3_CLAIM_CURRENTNESS, now)
      : { assignments: [], settings: DEFAULT_WORKER_SETTINGS } }));
    const emptyClaim = { run: null, automation: null, accountCurrentness: null };
    const olderClaimStarted = createDeferred<void>();
    const releaseOlderClaim = createDeferred<void>();
    let guestClaimCount = 0;
    mockPost.mockImplementation(async (url: string, body: { scope?: string }, options: { headers: { Authorization: string } }) => {
      if (url.endsWith('/workflow-storage')) return { data: { runs: [] } };
      if (!url.endsWith('/runs/claim') || body.scope !== 'workflow' || options.headers.Authorization !== 'Bearer guest-token') {
        return { data: emptyClaim };
      }
      ++guestClaimCount;
      if (guestClaimCount === 1) {
        olderClaimStarted.resolve();
        await releaseOlderClaim.promise;
        return { data: emptyClaim };
      }
      if (guestClaimCount !== 2) return { data: emptyClaim };
      return { data: { run: { id: runId, automationId, triggerId, machineAdmission: occurrenceAdmission,
        triggerRetired: false, cause: { kind: 'trigger', triggerId, triggerRevision: 0,
          triggerKind: 'schedule', occurrenceKey: Buffer.alloc(32, 7).toString('base64url'), occurredAt: now,
          evidence: { scheduledFor: now } }, recipeKind: 'workflow-v2', leaseExpiresAt: Date.now() + 30_000,
        attempt: 1, revision: 1, executionInputEnvelope: '{}', automationEvidenceEnvelope: null, workflowAcceptedSnapshotEnvelope: acceptedEnvelope },
        automation: { id: automationId, name: 'Guest schedule', enabled: true }, accountCurrentness: V3_CLAIM_CURRENTNESS } };
    });
    const worker = startCapacityAutomationWorker({ machineId, token: 'custodian-token',
      credentials: { token: 'custodian-token', encryption: null }, requesterHomeServerIdentityId: homeId,
      requesterWorkAttributionV1: { ...attribution, accountId: 'custodian' },
      coordinateWorkflowRun: async (claim, requester) => {
        if (requester.kind !== 'requester') throw new Error('Expected guest requester custody');
        expect(claim.machineAdmission).toEqual(occurrenceAdmission);
        const { credentials, attribution: requesterAttribution } = requester;
        return await createProductionWorkflowRunCoordinator({ token: credentials.token, accountId: requesterAttribution.accountId,
          machineId, storage, requesterWorkAttributionV1: requesterAttribution,
          resolveControllerContext: async () => ({ surface: 'cli', authority: 'account_automation' }),
          resolveAccountEncryption: async () => ({ kind: 'available', witness: V3_CLAIM_CURRENTNESS }),
          isAcceptedAuthorizationCurrent: async () => true,
          workspaceScm: { realizeWorktree: async () => { throw new Error('unexpected_worktree'); },
            inspectLocation: async () => null, verifyRecordedWorkspace: async () => 'available' },
          execution: { credentials, serverId: requesterAttribution.serverId,
            machineAdmissionTransport: async () => { throw new Error('unexpected_message'); },
            resolveExistingSessionConversation: async () => null,
            detachedRun: { actionExecutor: { execute: async () => { throw new Error('unexpected_execution'); } },
              buildActionContext: () => ({ surface: 'cli', authority: 'account_automation' }) } },
        })(claim);
      },
    });
    const wake = (id: string, seq: number) => worker.handleServerUpdate({ id, seq, createdAt: now, body: {
      t: 'automation-run-updated', runId: id, automationId, requesterScope: { kind: 'workflow_trigger', id: triggerId },
      state: 'queued', scheduledAt: now, startedAt: null, finishedAt: null, updatedAt: now, machineId: null, targetMachineId: machineId,
    } } satisfies Update);
    try {
      await worker.refreshAssignments();
      await retainWorkflowRequesterCredentials({ scopeId: triggerId, happyHomeDir: configuration.happyHomeDir,
        attribution, credentials: guestCredentials, homeServerIdentityId: homeId,
        machineAdmission: { ...occurrenceAdmission, role: 'manage' } });
      wake('older-run', 1);
      await olderClaimStarted.promise;
      wake(runId, 2);
      releaseOlderClaim.resolve();
      await expect.poll(() => storage.run().state).toBe('waiting_for_review');
    } finally { releaseOlderClaim.resolve(); worker.stop(); }
  });

  it('recovers an interrupted guest schedule with the retained key for that Run', async () => {
    const now = Date.now();
    const machineId = 'machine-1';
    const triggerId = 'guest-trigger';
    const automationId = 'guest-automation';
    const runId = '00000000-0000-4000-8000-000000000075';
    const homeServerIdentityId = 'srv_guest_home';
    process.env.HAPPIER_HOME_DIR = join(os.tmpdir(), `happier-guest-run-recovery-${now}-${Math.random()}`);
    reloadCapacityConfiguration();
    const { configuration } = await import('@/configuration');
    const attribution = { serverId: configuration.activeServerId, accountId: 'guest', machineId, installationId: 'installation' };
    const binding = { attribution, happyHomeDir: configuration.happyHomeDir, homeServerIdentityId };
    const machineAdmission = { actorAccountId: 'guest', custodianAccountId: 'custodian', machineId,
      installationId: attribution.installationId, role: 'use', encryptionMode: 'e2ee' } as const;
    const { publicKey } = await createXWingDraft11Recipient(new Uint8Array(32).fill(1));
    const guest = { token: 'guest-token', encryption: null, accountXWingPublicKey: publicKey };
    const dataKey = new Uint8Array(32).fill(2);
    const birth = { signIns: { defaultsByAgentTargetKey: {}, accounts: [] },
      launchFacts: { policy: DEFAULT_SESSION_AGENT_SPAWN_POLICY_V1, workDepthLimit: 3, allowLists: DEFAULT_SESSION_AGENT_START_ALLOW_LISTS_V1 },
      runDataKey: encodeBase64(dataKey), dataEncryptionKey: encodeBase64(sealEncryptedDataKeyEnvelopeV1({ suite: 'self',
        purpose: 'workflow-run', contentRoot: new Uint8Array(32).fill(3), dataKey, randomBytes: length => new Uint8Array(length).fill(4) })) };
    await retainWorkflowRequesterCredentials({ ...binding, scopeId: triggerId, credentials: guest, machineAdmission });
    const currentness = { ...V3_CLAIM_CURRENTNESS, mode: 'e2ee' as const, contentKeyFingerprint: 'fixture-guest-content-key' };
    mockGet.mockImplementation(async (url: string) => ({ status: 200, data: url.endsWith('/profile') ? { id: 'guest' }
      : url.endsWith('/currentness') ? { ...currentness, signingKeyFingerprint: null, updatedAt: now }
      : { assignments: [], settings: DEFAULT_WORKER_SETTINGS } }));
    const emptyClaim = { run: null, automation: null, accountCurrentness: null };
    let claimed = false;
    mockPost.mockImplementation(async (url: string, body: { scope?: string }, options: { headers: { Authorization: string } }) => {
      if (url.endsWith('/workflow-storage')) return { data: { runs: [] } };
      if (!url.endsWith('/runs/claim') || body.scope !== 'workflow' || options.headers.Authorization !== 'Bearer guest-token' || claimed) {
        return { data: emptyClaim };
      }
      claimed = true;
      return { data: { run: { id: runId, automationId, triggerId, machineAdmission,
        triggerRetired: false, cause: { kind: 'trigger', triggerId, triggerRevision: 1, triggerKind: 'schedule',
          occurrenceKey: Buffer.alloc(32, 7).toString('base64url'), occurredAt: now, evidence: { scheduledFor: now } },
        recipeKind: 'workflow-v2', leaseExpiresAt: Date.now() + 30_000, attempt: 1, revision: 1,
        executionInputEnvelope: '{}', automationEvidenceEnvelope: null, workflowAcceptedSnapshotEnvelope: '{}' },
        automation: { id: automationId, name: 'Guest schedule', enabled: true }, accountCurrentness: currentness } };
    });
    let recovery: { runId?: string; credentials?: StoredCredentials } | undefined;
    const worker = startCapacityAutomationWorker({ machineId, token: 'custodian-token',
      credentials: { token: 'custodian-token', encryption: null }, requesterHomeServerIdentityId: homeServerIdentityId,
      requesterWorkAttributionV1: { ...attribution, accountId: 'custodian' },
      coordinateWorkflowRun: async (claim, requester) => {
        if (requester.kind !== 'requester') throw new Error('Expected the guest');
        // The scheduled coordinator has opened and retained its Run birth before Session work is interrupted.
        await retainWorkflowRequesterCredentials({ ...binding, scopeId: claim.runId,
          credentials: bindHeldRunKey(requester.credentials, { runId: claim.runId, birth, accountXWingPublicKey: publicKey }), machineAdmission });
        throw new Error('Session start was interrupted after accepting the Run');
      },
      recoverWorkflowRuns: async (id, requester) => { recovery = { runId: id, credentials: requester?.credentials }; },
    });
    try {
      await worker.refreshAssignments();
      worker.handleServerUpdate({ id: runId, seq: 1, createdAt: now, body: {
        t: 'automation-run-updated', runId, automationId, requesterScope: { kind: 'workflow_trigger', id: triggerId },
        state: 'queued', scheduledAt: now, startedAt: null, finishedAt: null,
        updatedAt: now, machineId: null, targetMachineId: machineId,
      } } satisfies Update);
      await expect.poll(() => recovery?.runId).toBe(runId);
      expect(recovery?.credentials).toMatchObject({ token: guest.token, encryption: null });
      expect(recovery?.credentials?.heldWorkflowRun).toEqual({ runId, birth });
    } finally { await worker.stop(); }
  });

  it('refuses a different claimed trigger without its custody before executing with the wake requester', async () => {
    const now = Date.now();
    process.env.HAPPIER_HOME_DIR = join(os.tmpdir(), `happier-requester-other-claim-${now}-${Math.random()}`);
    reloadCapacityConfiguration();
    const { configuration } = await import('@/configuration');
    const attribution = { serverId: configuration.activeServerId, accountId: 'guest', machineId: 'machine-1', installationId: 'installation' };
    mockGet.mockImplementation(async (url: string) => ({ status: 200, data: url.endsWith('/profile') ? { id: 'guest' }
      : url.endsWith('/currentness') ? { mode: 'plain', version: 1, updatedAt: 1, signingKeyFingerprint: null, contentKeyFingerprint: null }
      : { assignments: [], settings: DEFAULT_WORKER_SETTINGS } }));
    const claimedResponse = AutomationV3WorkerClaimResponseSchema.parse({ run: { id: 'claimed-other-run', automationId: 'automation', triggerId: 'missing-trigger',
        triggerRetired: false, cause: { kind: 'trigger', triggerId: 'missing-trigger', triggerRevision: 1,
          triggerKind: 'schedule', occurrenceKey: Buffer.alloc(32, 7).toString('base64url'), occurredAt: now,
          evidence: { scheduledFor: now } }, recipeKind: 'workflow-v2',
        leaseExpiresAt: now + 30_000, attempt: 1, revision: 0, executionInputEnvelope: '{}',
        automationEvidenceEnvelope: null, workflowAcceptedSnapshotEnvelope: '{}' },
        automation: { id: 'automation', name: 'Other trigger', enabled: true }, accountCurrentness: V3_CLAIM_CURRENTNESS });
    let claimedGuest = false;
    mockPost.mockImplementation(async (url: string, _body: unknown, options: { headers: { Authorization: string } }) => {
      if (url.endsWith('/workflow-storage')) return { data: { runs: [] } };
      if (!url.endsWith('/runs/claim')) return { data: { recorded: true } };
      if (options.headers.Authorization !== 'Bearer guest-token' || claimedGuest) {
        return { data: { run: null, automation: null, accountCurrentness: null } };
      }
      claimedGuest = true;
      return { data: claimedResponse };
    });
    const worker = startCapacityAutomationWorker({ token: 'custodian-token', credentials: { token: 'custodian-token', encryption: null },
      machineId: 'machine-1', requesterWorkAttributionV1: { ...attribution, accountId: 'custodian' }, requesterHomeServerIdentityId: 'srv_guest_home' });
    try {
      await worker.refreshAssignments();
      await retainWorkflowRequesterCredentials({ happyHomeDir: configuration.happyHomeDir, scopeId: 'retained-trigger',
        attribution, credentials: { token: 'guest-token', encryption: null }, homeServerIdentityId: 'srv_guest_home' });
      worker.handleServerUpdate({ id: 'other-claim-wake', seq: 1, createdAt: now, body: {
        t: 'automation-run-updated', runId: 'wake-run', automationId: 'automation',
        requesterScope: { kind: 'workflow_trigger', id: 'retained-trigger' },
        state: 'queued', scheduledAt: now, startedAt: null, finishedAt: null,
        updatedAt: now, machineId: null, targetMachineId: 'machine-1',
      } } satisfies Update);
      await expect.poll(() => claimedGuest).toBe(true);
      await expect.poll(() => mockPost.mock.calls.filter(([url]) => String(url).endsWith('/requester-custody-unavailable')))
        .toEqual([[expect.stringContaining('/runs/claimed-other-run/requester-custody-unavailable'), { machineId: 'machine-1' },
          expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer custodian-token' }) })]]);
      expect(mockPost.mock.calls.some(([url]) => /\/runs\/claimed-other-run\/(start|fail|succeed)$/.test(String(url)))).toBe(false);
      const remaining = await listWorkflowRequesterCredentialScopes({ ...attribution, happyHomeDir: configuration.happyHomeDir });
      expect(remaining).toMatchObject({ status: 'ready', bindings: [{ sessionId: 'retained-trigger' }] });
    } finally { worker.stop(); }
  });

  it('keeps an outstanding claim observation pending after stop until Home proves no work was claimed', async () => {
    mockPost.mockClear();
    const now = Date.now();
    process.env.HAPPIER_SERVER_URL = 'https://api.example.test';
    process.env.HAPPIER_WEBAPP_URL = 'https://app.example.test';
    process.env.HAPPIER_HOME_DIR = join(os.tmpdir(), `happier-activity-claim-${now}-${Math.random()}`);
    reloadCapacityConfiguration();
    mockGet.mockResolvedValue({ data: { assignments: [], settings: DEFAULT_WORKER_SETTINGS } });
    let releaseClaim!: () => void;
    mockPost.mockImplementation(async () => {
      await new Promise<void>(resolve => { releaseClaim = resolve; });
      return { data: { run: null, automation: null, accountCurrentness: null } };
    });
    const target = { serverId: 'home', machineId: 'machine-1', installationId: 'installation' };
    const attribution = { ...target, accountId: 'alice' };
    const workerParams = { token: 'token', credentials: { token: 'token', encryption: null }, machineId: 'machine-1',
      requesterWorkAttributionV1: attribution };
    const worker = startCapacityAutomationWorker(workerParams);
    const inventory = createManagedActivityInventory({ producers: [worker.liveWorkProducer] });
    const project = async () => projectMachineWorkSummary({ inventory: await inventory.read(), target,
      custodianAccountId: 'alice', requesterIdentities: new Map() });
    try {
      await worker.refreshAssignments();
      expect(await worker.liveWorkProducer.read()).toEqual({ coverage: 'complete', items: [] });
      worker.handleServerUpdate({ id: 'activity-wake', seq: 1, createdAt: now, body: {
        t: 'automation-run-updated', runId: 'activity-run', automationId: null, state: 'queued', scheduledAt: now,
        startedAt: null, finishedAt: null, updatedAt: now, machineId: null, targetMachineId: 'machine-1',
      } } satisfies Update);
      await waitForCondition(() => mockPost.mock.calls.some(([url]) => String(url).endsWith('/runs/claim')));
      let observed = false;
      const observation = inventory.readDecision().then(result => { observed = true; return result; });
      worker.stop();
      await settleRequestDispatch();
      expect(observed).toBe(false);
      releaseClaim();
      expect(await observation).toMatchObject({ kind: 'idle' });
      expect(await worker.liveWorkProducer.read()).toEqual({ coverage: 'complete', items: [] });
      expect(await project()).toEqual({ kind: 'current', requesters: [] });
    } finally { inventory.dispose(); worker.stop(); releaseClaim?.(); }
  });

  it('skips recovery reads for owned Workflow progress and transfers a parked Run’s slot before assignment refresh returns', async () => {
    const now = Date.now();
    const runId = '00000000-0000-4000-8000-000000000052';
    const replacementId = '00000000-0000-4000-8000-000000000053';
    const machineId = 'machine-1';
    const accountId = 'account-1';
    process.env.HAPPIER_SERVER_URL = 'https://api.example.test';
    process.env.HAPPIER_WEBAPP_URL = 'https://app.example.test';
    process.env.HAPPIER_HOME_DIR = join(os.tmpdir(), `happier-activity-park-${now}-${Math.random()}`);
    reloadCapacityConfiguration();
    const materialized = await materializeWorkflowAcceptedSnapshotV1({
      definition: { version: 1, defaults: {
        agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
      }, blocks: [
        { kind: 'wait', id: 'review', document: { text: 'Review', references: [], attachments: [] } },
        { kind: 'step', id: 'work', document: { text: 'Continue working', references: [], attachments: [] } },
      ] },
      context: { source: { kind: 'automation', automationId: 'automation-park' }, inputs: {}, machineId,
        executionTarget: { kind: 'session' },
        workspaceTarget: { project: { machineId, directory: '/repo', checkoutRootPath: '/repo' } },
        authorization: { principal: { kind: 'host' } } },
      admission: { kind: 'user' }, effects: { resolveTargetAvailability: async () => true },
    });
    if (!materialized.ok) throw new Error(materialized.error.code);
    const acceptedEnvelopeFor = (runId: string) => serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
      mode: 'plain', binding: { v: 1, purpose: 'accepted_snapshot', accountId, runId }, acceptedSnapshot: materialized.snapshot,
    }));
    const storageFor = (runId: string) => createWorkflowRunStorageTestkit({ runId, machineId,
      origin: { kind: 'automation', automationId: 'automation-park' }, acceptedEnvelope: acceptedEnvelopeFor(runId), state: 'claimed',
      keyCensus: { ...createPlainWorkflowRunKeyCensusFixture({ runId, accountId }), ownerAccountCurrentness: V3_CLAIM_CURRENTNESS } });
    const storage = storageFor(runId);
    const replacementStorage = storageFor(replacementId);
    const target = { serverId: 'server-1', machineId, installationId: 'installation' };
    const attribution = { ...target, accountId };
    let reviewInventory: LiveWorkInventoryV1 | undefined;
    let inventory: ReturnType<typeof createManagedActivityInventory> | undefined;
    const releaseReview = createDeferred<void>();
    let holdAssignmentRefresh = false;
    let refreshHeld = false;
    const releaseRefreshes: Array<() => void> = [];
    mockGet.mockImplementation(async (url: string, config?: { params?: { automationId?: string } }) => {
      if (url.endsWith('/v1/account/encryption/currentness')) return {
        status: 200, data: createAccountCurrentnessResponse(V3_CLAIM_CURRENTNESS, now) };
      if (holdAssignmentRefresh && config?.params?.automationId === 'automation-park') {
        refreshHeld = true;
        await new Promise<void>(resolve => releaseRefreshes.push(resolve));
      }
      return { data: { assignments: [{ machineId, automationId: 'automation-park',
        nextClaimAt: now + 60_000, executionRecipeVersion: 2, keepsMachineInUse: false }], settings: { maxActiveRunsPerMachine: 1 } } };
    });
    let availableClaimId: string | undefined = runId;
    mockPost.mockImplementation(async (url: string) => {
      if (!url.endsWith('/v3/automations/runs/claim')) return { data: { ok: true } };
      const id = availableClaimId;
      if (id === undefined) return { data: { run: null, automation: null, accountCurrentness: null } };
      availableClaimId = undefined;
      return { data: { run: { id, automationId: 'automation-park', leaseExpiresAt: now + 30_000, attempt: 1, revision: 0,
        recipeKind: 'workflow-v2', triggerId: null, triggerRetired: false, cause: { kind: 'manual', invokedAt: now },
        executionInputEnvelope: '{}', automationEvidenceEnvelope: null, workflowAcceptedSnapshotEnvelope: acceptedEnvelopeFor(id) },
        automation: { id: 'automation-park', name: 'Park', enabled: true }, accountCurrentness: V3_CLAIM_CURRENTNESS } };
    });
    const coordinatorParams = { token: 'token', accountId, machineId, storage, requesterWorkAttributionV1: attribution,
      resolveControllerContext: async () => ({ surface: 'cli', authority: 'account_automation', callerPermissionMode: 'yolo' }),
      resolveAccountEncryption: async () => ({ kind: 'available', witness: V3_CLAIM_CURRENTNESS }),
      isAcceptedAuthorizationCurrent: async () => true,
      onReviewEntered: async () => {
        reviewInventory = await inventory!.read();
        await releaseReview.promise;
      },
      workspaceScm: { realizeWorktree: async () => { throw new Error('unexpected_worktree'); },
        inspectLocation: async () => null, verifyRecordedWorkspace: async () => 'available' },
      execution: { credentials: { token: 'token', encryption: null }, serverId: 'server-1',
        machineAdmissionTransport: async () => { throw new Error('unexpected_message'); },
        resolveExistingSessionConversation: async () => null,
        detachedRun: { actionExecutor: { execute: async () => { throw new Error('unexpected_execution'); } },
          buildActionContext: () => ({ surface: 'cli', authority: 'account_automation' }) } },
    } satisfies Parameters<typeof createProductionWorkflowRunCoordinator>[0] & { requesterWorkAttributionV1: typeof attribution };
    const coordinateWorkflowRun = createProductionWorkflowRunCoordinator(coordinatorParams);
    const coordinateReplacement = createProductionWorkflowRunCoordinator({ ...coordinatorParams,
      storage: replacementStorage, onReviewEntered: () => {},
    });
    const workerParams = { token: 'token', credentials: { token: 'token', encryption: null },
      machineId, coordinateWorkflowRun: (claim: Parameters<typeof coordinateWorkflowRun>[0]) =>
        claim.runId === replacementId ? coordinateReplacement(claim) : coordinateWorkflowRun(claim),
      requesterWorkAttributionV1: attribution };
    const worker = startCapacityAutomationWorker(workerParams);
    inventory = createManagedActivityInventory({ producers: [worker.liveWorkProducer] });
    const observations: Array<readonly { state: string }[]> = [];
    const unsubscribe = worker.liveWorkProducer.subscribe(() => {
      void Promise.resolve(worker.liveWorkProducer.read()).then(snapshot => observations.push(snapshot.items));
    });
    const wake = (runId: string, seq: number) => worker.handleServerUpdate({ id: `park-wake-${seq}`, seq, createdAt: now, body: {
        t: 'automation-run-updated', runId, automationId: 'automation-park', state: 'queued', scheduledAt: now,
        startedAt: null, finishedAt: null, updatedAt: now, machineId: null, targetMachineId: machineId,
      } } satisfies Update);
    try {
      await worker.refreshAssignments();
      wake(runId, 1);
      await waitForCondition(() => reviewInventory !== undefined);
      const assignmentReads = () => mockGet.mock.calls.filter(([url]) => String(url).endsWith('/worker/assignments')).length;
      const priorReads = assignmentReads();
      await worker.catchUp([runId]);
      await worker.catchUp([runId]);
      expect(assignmentReads() - priorReads).toBe(0);
      await worker.catchUp([runId, 'new-unclaimed-run']);
      expect(assignmentReads() - priorReads).toBe(1);
      availableClaimId = replacementId;
      wake(replacementId, 2);
      await waitForCondition(() => replacementStorage.rows().length > 0);
      expect(replacementStorage.rows()).toHaveLength(1); // Only the root is admitted while the first Run holds the slot.
      holdAssignmentRefresh = true;
      releaseReview.resolve();
      await waitForCondition(() => refreshHeld);
      expect(storage.run().state).toBe('waiting_for_review');
      await waitForCondition(() => replacementStorage.run().state === 'waiting_for_review');
      expect(observations.some(items => items.some(item => item.state === 'active'))).toBe(true);
      expect(reviewInventory).toMatchObject({ coverage: 'complete', items: [
        { category: 'workflow_run', ownerRef: runId, state: 'active', attribution },
      ] });
      expect(projectMachineWorkSummary({ inventory: reviewInventory!, target, custodianAccountId: 'alice',
        requesterIdentities: new Map([[accountId, { accountId, displayName: 'Bob' }]]) })).toEqual({ kind: 'current', requesters: [
          { accountId, displayName: 'Bob', sessions: 0, tasks: 1, terminals: 0 },
        ] });
      // A work reading joins an assignment read under way, so let it finish.
      holdAssignmentRefresh = false;
      for (const release of releaseRefreshes) release();
      expect(await worker.liveWorkProducer.read()).toEqual({ coverage: 'complete', items: [] });
      expect(projectMachineWorkSummary({ inventory: await inventory.read(), target, custodianAccountId: 'alice',
        requesterIdentities: new Map([[accountId, { accountId, displayName: 'Bob' }]]) })).toEqual({ kind: 'current', requesters: [] });
    } finally { releaseReview.resolve(); unsubscribe(); inventory.dispose(); worker.stop(); for (const release of releaseRefreshes) release(); }
  });

  it.each(['ordinary', 'retained encrypted'] as const)('leaves the unread scheduled %s predecessor definition unchanged before the Workflow claim', async (kind) => {
    mockPost.mockClear();
    const now = Date.now();
    process.env.HAPPIER_SERVER_URL = 'https://api.example.test';
    process.env.HAPPIER_WEBAPP_URL = 'https://app.example.test';
    process.env.HAPPIER_HOME_DIR = join(os.tmpdir(), `happier-preclaim-conversion-${now}-${Math.random()}`);
    reloadCapacityConfiguration();
    const credentials: StoredCredentials = { token: 'token', encryption: null };
    migrationBoundary.credentials = credentials;
    let row: AutomationDefinitionDetail = { id: 'automation-unread', name: 'Unread scheduled predecessor', description: null,
      enabled: true, targetType: kind === 'ordinary' ? 'newSession' : 'existingSession',
      existingSessionId: kind === 'ordinary' ? null : 'session-old', templateVersion: 1, lastRunAt: null,
      createdAt: now, updatedAt: now, workflowDefinitionId: null, scopeSessionId: null,
      templateCiphertext: kind === 'ordinary' ? AUTOMATION_TEMPLATE_V02_PLAIN : AUTOMATION_TEMPLATE_V02_EXISTING_ENCRYPTED,
      assignments: [{ machineId: 'machine-1', enabled: true, priority: 0, updatedAt: now }], triggers: [] };
    migrationBoundary.list.mockImplementation(async ({ legacySessionLifecycleSelections }: { legacySessionLifecycleSelections?: true }) =>
      ({ automations: legacySessionLifecycleSelections ? [] : [row], nextCursor: null }));
    migrationBoundary.get.mockImplementation(async () => row);
    migrationBoundary.reconcile.mockImplementation(async ({ input }: { input: AutomationDefinitionReconcileRequest }) => {
      if (input.expectedTemplateVersion !== row.templateVersion) throw Object.assign(new Error('currentness_conflict'), { code: 'currentness_conflict' });
      row = { ...row, templateVersion: row.templateVersion + 1, enabled: input.enabled,
        ...(input.executionRecipe ? { targetType: null, templateCiphertext: undefined, executionRecipe: input.executionRecipe } : {}) };
      return row;
    });
    mockGet.mockImplementation(async (url: string) => {
      if (url.endsWith('/v1/account/encryption/currentness')) return {
        status: 200, data: createAccountCurrentnessResponse(V3_CLAIM_CURRENTNESS, now) };
      if (url.endsWith('/v2/account/settings')) return {
        status: 200, data: { content: { t: 'plain', v: {} }, version: 1 } };
      return { data: { assignments: [{ machineId: 'machine-1', automationId: row.id, nextClaimAt: now + 60_000 }], settings: DEFAULT_WORKER_SETTINGS } };
    });
    let recipeAtClaim: AutomationDefinitionDetail['executionRecipe'];
    let enabledAtClaim: boolean | undefined;
    let scopeAtClaim: unknown;
    mockPost.mockImplementation(async (_url: string, body: { scope?: string }) => {
      recipeAtClaim = row.executionRecipe;
      enabledAtClaim = row.enabled;
      scopeAtClaim = body.scope;
      return { data: { run: null, automation: null, accountCurrentness: null } };
    });
    const worker = startCapacityAutomationWorker({ token: 'token', credentials, machineId: 'machine-1' });
    try {
      await worker.refreshAssignments();
      worker.handleServerUpdate({ id: 'unread-wake', seq: 1, createdAt: now, body: {
        t: 'automation-run-updated', runId: 'unread-run', automationId: row.id, state: 'queued', scheduledAt: now,
        startedAt: null, finishedAt: null, updatedAt: now, machineId: null, targetMachineId: 'machine-1',
      } } satisfies Update);
      await waitForCondition(() => mockPost.mock.calls.length > 0);
      expect(scopeAtClaim).toBe('execution');
      // First-freeze admission freezes legacy input; it does not convert the
      // authoring row. Listing cannot mutate or pause that row either.
      expect(enabledAtClaim).toBe(true);
      expect(recipeAtClaim).toBeUndefined();
      expect(row.executionRecipe).toBeUndefined();
      expect(row.templateCiphertext).toBe(kind === 'ordinary' ? AUTOMATION_TEMPLATE_V02_PLAIN : AUTOMATION_TEMPLATE_V02_EXISTING_ENCRYPTED);
      expect(migrationBoundary.list.mock.calls.filter(([request]) => !request.managedTargetUnindexed && !request.legacySessionLifecycleSelections
        && !request.retainedPreviewEnrollments)).toHaveLength(0);
      expect(migrationBoundary.reconcile).not.toHaveBeenCalled();
      expect(row.id).toBe('automation-unread');
      expect(row.assignments[0]?.machineId).toBe('machine-1');
      expect(row.templateVersion).toBe(1);
    } finally {
      await worker.stop();
    }
  });

  it('only selects migration inventories at startup while the current assignments are Workflow recipes', async () => {
    const now = Date.now();
    process.env.HAPPIER_SERVER_URL = 'https://api.example.test';
    process.env.HAPPIER_WEBAPP_URL = 'https://app.example.test';
    process.env.HAPPIER_HOME_DIR = join(os.tmpdir(), `happier-current-workflow-inventory-${now}-${Math.random()}`);
    reloadCapacityConfiguration();
    mockGet.mockImplementation(async (url: string) => url.endsWith('/v1/account/encryption/currentness')
      ? { status: 200, data: createAccountCurrentnessResponse(V3_CLAIM_CURRENTNESS, now) }
      : { data: { assignments: [{ machineId: 'machine-1', automationId: 'automation-current', nextClaimAt: now,
        executionRecipeVersion: 2 }], settings: DEFAULT_WORKER_SETTINGS } });
    mockPost.mockClear().mockResolvedValue({ data: { run: null, automation: null, accountCurrentness: null } });
    const worker = startCapacityAutomationWorker({ token: 'token-1', credentials: { token: 'token-1', encryption: null }, machineId: 'machine-1' });
    try {
      await worker.refreshAssignments();
      await waitForCondition(() => mockPost.mock.calls.length > 0 && migrationBoundary.list.mock.calls.length >= 3);
      expect(migrationBoundary.list.mock.calls).toEqual([
        [{ token: 'token-1', legacySessionLifecycleSelections: true, signal: expect.any(AbortSignal) }],
        [{ token: 'token-1', retainedPreviewEnrollments: true, signal: expect.any(AbortSignal) }],
        [{ token: 'token-1', managedTargetUnindexed: true, signal: expect.any(AbortSignal) }],
      ]);
      expect(migrationBoundary.get.mock.calls.filter(([input]) => input.token === 'token-1')).toEqual([]);
      expect(migrationBoundary.reconcile.mock.calls.filter(([input]) => input.token === 'token-1')).toEqual([]);
    } finally { await worker.stop(); }
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();

    if (previousServer === undefined) delete process.env.HAPPIER_SERVER_URL;
    else process.env.HAPPIER_SERVER_URL = previousServer;

    if (previousWebapp === undefined) delete process.env.HAPPIER_WEBAPP_URL;
    else process.env.HAPPIER_WEBAPP_URL = previousWebapp;

    if (previousHomeDir === undefined) delete process.env.HAPPIER_HOME_DIR;
    else process.env.HAPPIER_HOME_DIR = previousHomeDir;
  });

  it('keeps current assignment reads available after a missing endpoint response', async () => {
    vi.useFakeTimers();
    process.env.HAPPIER_SERVER_URL = 'https://api.example.test';
    process.env.HAPPIER_WEBAPP_URL = 'https://app.example.test';
    process.env.HAPPIER_HOME_DIR = join(
      os.tmpdir(),
      `happier-automation-worker-${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`,
    );

    mockGet.mockImplementation(async (url: string) => { throw createAxios404(url); });
    mockPost.mockResolvedValue({ data: { run: null, automation: null, accountCurrentness: null } });

    const { reloadConfiguration } = await import('@/configuration');
    reloadConfiguration();

    const { startAutomationWorker } = await import('./automationWorker');
    const worker = startConnectedAutomationWorker(startAutomationWorker, {
      token: 'token-1',
      credentials: { token: 'token-1', encryption: null },
      machineId: 'machine-1',
      env: { NODE_ENV: 'test',
        HAPPIER_AUTOMATION_CLAIM_POLL_MS: '1000',
        HAPPIER_AUTOMATION_ASSIGNMENT_REFRESH_MS: '5000',
      },
    });

    await vi.advanceTimersByTimeAsync(0);
    const previousReads = mockGet.mock.calls.length;
    await worker.refreshAssignments();
    expect(mockGet.mock.calls.length).toBe(previousReads + 1);
    await vi.advanceTimersByTimeAsync(300_000);
    expect(mockGet.mock.calls.length).toBe(previousReads + 1);
    expect(mockGet.mock.calls.map((call) => call[0])).not.toEqual(expect.arrayContaining([
      expect.stringMatching(/\/v2\/automations\//),
    ]));
    worker.stop();
    vi.useRealTimers();
  }, 60_000);

  it('drives exact-row Workflow cancellation recovery from the existing machine update when no live claim owns it', async () => {
    mockGet.mockReset();
    mockPost.mockReset();
    process.env.HAPPIER_SERVER_URL = 'https://api.example.test';
    process.env.HAPPIER_WEBAPP_URL = 'https://app.example.test';
    process.env.HAPPIER_HOME_DIR = join(
      os.tmpdir(),
      `happier-automation-worker-${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`,
    );
    mockGet
      .mockImplementationOnce((url: unknown) => Promise.reject(createAxios404(String(url))))
      .mockImplementationOnce((url: unknown) => Promise.reject(createAxios404(String(url))));
    const recoverWorkflowRuns = vi.fn(async () => {});

    const { reloadConfiguration } = await import('@/configuration');
    reloadConfiguration();
    const { startAutomationWorker } = await import('./automationWorker');
    const worker = startConnectedAutomationWorker(startAutomationWorker, {
      token: 'token-1',
      credentials: { token: 'token-1', encryption: null },
      machineId: 'machine-1',
      recoverWorkflowRuns,
      env: { NODE_ENV: 'test',
        HAPPIER_AUTOMATION_CLAIM_POLL_MS: '1000',
        HAPPIER_AUTOMATION_ASSIGNMENT_REFRESH_MS: '5000',
      },
    });

    try {
      worker.handleServerUpdate({
        id: 'u-workflow-cancel',
        seq: 1,
        createdAt: Date.now(),
        body: {
          t: 'automation-run-updated',
          runId: 'workflow-run-1',
          automationId: null,
          state: 'running',
          scheduledAt: Date.now(),
          startedAt: Date.now(),
          finishedAt: null,
          updatedAt: Date.now(),
          machineId: 'machine-1',
          targetMachineId: 'machine-1',
          workflowControl: 'cancel_requested',
        },
      } satisfies Update);
      await vi.waitFor(() => expect(recoverWorkflowRuns).toHaveBeenCalledOnce());
    } finally {
      worker.stop();
    }
  });

  it('honours claim Retry-After through the worker scheduler and cancels its pending retry on stop', async () => {
    vi.useFakeTimers();
    const deadlineTimers = vi.fn(globalThis.setTimeout);
    vi.stubGlobal('setTimeout', deadlineTimers);
    let worker: ReturnType<typeof startAutomationWorker> | undefined;
    try {
      const now = Date.now();
      process.env.HAPPIER_SERVER_URL = 'https://api.example.test';
      process.env.HAPPIER_WEBAPP_URL = 'https://app.example.test';
      process.env.HAPPIER_HOME_DIR = join(os.tmpdir(), `happier-retry-after-${now}-${Math.random()}`);
      reloadCapacityConfiguration();
      mockGet.mockReset().mockResolvedValue({ data: { assignments: [], settings: DEFAULT_WORKER_SETTINGS } });
      mockPost.mockReset().mockRejectedValue({ response: { status: 429, headers: { 'retry-after': '600' } } });
      worker = startCapacityAutomationWorker({ token: 'token-1', credentials: { token: 'token-1', encryption: null },
        machineId: 'machine-1', env: { NODE_ENV: 'test' } });
      await worker.refreshAssignments();
      worker.handleServerUpdate({ id: 'retry-after-wake', seq: 1, createdAt: now, body: {
        t: 'automation-run-updated', runId: 'retry-after-run', automationId: null, state: 'queued', scheduledAt: now,
        startedAt: null, finishedAt: null, updatedAt: now, machineId: null, targetMachineId: 'machine-1',
      } } satisfies Update);
      await vi.advanceTimersByTimeAsync(0);
      await settleRequestDispatch();
      expect(mockPost).toHaveBeenCalledTimes(1);
      deadlineTimers.mockClear();
      // A successful assignment read must not clear the claim's independent
      // server Retry-After deadline.
      await worker.refreshAssignments();
      worker.handleServerUpdate({ id: 'retry-after-second-wake', seq: 2, createdAt: now, body: {
        t: 'automation-run-updated', runId: 'retry-after-run-2', automationId: null, state: 'queued', scheduledAt: now,
        startedAt: null, finishedAt: null, updatedAt: now, machineId: null, targetMachineId: 'machine-1',
      } } satisfies Update);
      await vi.advanceTimersByTimeAsync(1_000);
      // One real hint may inspect admission once; Retry-After must not become
      // a self-rearming immediate timer while that work stays pending.
      expect(deadlineTimers.mock.calls.filter(([, delay]) => delay === 0)).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(299_000);
      expect(mockPost).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(299_999);
      expect(mockPost).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      await settleRequestDispatch();
      expect(mockPost).toHaveBeenCalledTimes(2);
      worker.stop();
      await vi.advanceTimersByTimeAsync(600_000);
      expect(mockPost).toHaveBeenCalledTimes(2);
    } finally {
      worker?.stop();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it.each([503, 403] as const)('comes back to its own queued Run after claim status %i without another push only when Home was unavailable', async status => {
    vi.useFakeTimers();
    let worker: ReturnType<typeof startAutomationWorker> | undefined;
    try {
      const now = Date.now();
      process.env.HAPPIER_SERVER_URL = 'https://api.example.test';
      process.env.HAPPIER_WEBAPP_URL = 'https://app.example.test';
      process.env.HAPPIER_HOME_DIR = join(os.tmpdir(), `happier-claim-unavailable-${now}-${Math.random()}`);
      reloadCapacityConfiguration();
      mockGet.mockReset().mockResolvedValue({ data: { assignments: [], settings: DEFAULT_WORKER_SETTINGS } });
      mockPost.mockReset().mockResolvedValue({ data: { run: null, automation: null, accountCurrentness: null } });
      worker = startCapacityAutomationWorker({ token: 'token-1', credentials: { token: 'token-1', encryption: null },
        machineId: 'machine-1', env: { NODE_ENV: 'test' } });
      await worker.refreshAssignments();
      await settleRequestDispatch();
      mockPost.mockReset().mockRejectedValue({ response: { status } });
      worker.handleServerUpdate({ id: 'unavailable-wake', seq: 1, createdAt: now, body: {
        t: 'automation-run-updated', runId: 'unavailable-run', automationId: null, state: 'queued', scheduledAt: now,
        startedAt: null, finishedAt: null, updatedAt: now, machineId: null, targetMachineId: 'machine-1',
      } } satisfies Update);
      await vi.advanceTimersByTimeAsync(0);
      await settleRequestDispatch();
      expect(mockPost).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(600_000);
      await settleRequestDispatch();
      const failedClaims = mockPost.mock.calls.length;
      if (status === 403) {
        expect(failedClaims).toBe(1);
        return;
      }
      // Ten minutes at 5 to 60 seconds a try.
      expect(failedClaims).toBeGreaterThanOrEqual(10);
      expect(failedClaims).toBeLessThanOrEqual(121);
      expect(await worker.liveWorkProducer.read()).toMatchObject({ coverage: 'unknown' });
      mockPost.mockResolvedValue({ data: { run: null, automation: null, accountCurrentness: null } });
      await vi.advanceTimersByTimeAsync(60_000);
      await settleRequestDispatch();
      expect(mockPost).toHaveBeenCalledTimes(failedClaims + 1);
      expect(await worker.liveWorkProducer.read()).toMatchObject({ coverage: 'complete' });
      await vi.advanceTimersByTimeAsync(600_000);
      expect(mockPost).toHaveBeenCalledTimes(failedClaims + 1);
    } finally {
      worker?.stop();
      vi.useRealTimers();
    }
  });

  it("ends with one refused guest claim while this Account's own claim waits for Home", async () => {
    mockPost.mockClear();
    const now = Date.now();
    process.env.HAPPIER_SERVER_URL = 'https://api.example.test';
    process.env.HAPPIER_WEBAPP_URL = 'https://app.example.test';
    process.env.HAPPIER_HOME_DIR = join(os.tmpdir(), `happier-refused-guest-claim-${now}-${Math.random()}`);
    reloadCapacityConfiguration();
    const { configuration } = await import('@/configuration');
    const attribution = { serverId: configuration.activeServerId, accountId: 'guest', machineId: 'machine-1', installationId: 'installation' };
    await retainWorkflowRequesterCredentials({ happyHomeDir: configuration.happyHomeDir, scopeId: 'guest-run',
      attribution, credentials: { token: 'guest-token', encryption: null }, homeServerIdentityId: 'srv_guest_home' });
    mockGet.mockImplementation(async (url: string) => ({ status: 200, data: url.endsWith('/profile') ? { id: 'guest' }
      : url.endsWith('/currentness') ? { mode: 'plain', version: 1, updatedAt: 1, signingKeyFingerprint: null, contentKeyFingerprint: null }
      : { assignments: [], settings: DEFAULT_WORKER_SETTINGS } }));
    const claims = { guest: 0, own: 0 };
    let ownClaimFails = false;
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    const worker = startCapacityAutomationWorker({ token: 'custodian-token', credentials: { token: 'custodian-token', encryption: null },
      machineId: 'machine-1', requesterWorkAttributionV1: { ...attribution, accountId: 'custodian' }, requesterHomeServerIdentityId: 'srv_guest_home' });
    mockPost.mockImplementation(async (url: string, _body: unknown, options: { headers: { Authorization: string } }) => {
      if (!url.endsWith('/runs/claim')) return { data: { recorded: true } };
      if (options.headers.Authorization === 'Bearer guest-token') {
        // A claim loop never lets the fake clock move on; end it so the count below can fail.
        if (++claims.guest > 5) void worker.stop();
        throw { response: { status: 403 } };
      }
      claims.own++;
      if (ownClaimFails) throw { response: { status: 503 } };
      return { data: { run: null, automation: null, accountCurrentness: null } };
    });
    const wake = (runId: string, seq: number, guest = false) => worker.handleServerUpdate({ id: runId, seq, createdAt: now, body: {
      t: 'automation-run-updated', runId, automationId: null,
      ...(guest ? { requesterScope: { kind: 'workflow_trigger', id: 'guest-run' } } : {}),
      state: 'queued', scheduledAt: now, startedAt: null, finishedAt: null,
      updatedAt: now, machineId: null, targetMachineId: 'machine-1',
    } } satisfies Update);
    try {
      await worker.refreshAssignments();
      await settleRequestDispatch();
      Object.assign(claims, { guest: 0, own: 0 });
      ownClaimFails = true;
      wake('own-run', 1);
      await vi.advanceTimersByTimeAsync(0);
      await waitForCondition(() => claims.own > 0);
      await settleRequestDispatch();
      wake('guest-run', 2, true);
      await vi.advanceTimersByTimeAsync(0);
      await waitForCondition(() => claims.guest > 0);
      await settleRequestDispatch();
      await vi.advanceTimersByTimeAsync(120_000);
      expect(claims.guest).toBe(1);
      await waitForCondition(() => claims.own > 1);
      expect(claims.own).toBeLessThanOrEqual(26);
    } finally { void worker.stop(); vi.useRealTimers(); }
  });

  it('reads the assignment list again after an unavailable Home without another push, and at once on catch-up', async () => {
    vi.useFakeTimers();
    process.env.HAPPIER_SERVER_URL = 'https://api.example.test';
    process.env.HAPPIER_WEBAPP_URL = 'https://app.example.test';
    process.env.HAPPIER_HOME_DIR = join(os.tmpdir(), `happier-unbounded-recovery-${Date.now()}`);
    reloadCapacityConfiguration();
    mockGet.mockReset().mockRejectedValue({ response: { status: 503 } });
    mockPost.mockReset().mockResolvedValue({ data: { run: null, automation: null, accountCurrentness: null } });
    const worker = startCapacityAutomationWorker({ token: 'token-1', credentials: { token: 'token-1', encryption: null },
      machineId: 'machine-1', env: { NODE_ENV: 'test' } });
    try {
      await settleRequestDispatch();
      expect(mockGet).toHaveBeenCalledTimes(1);
      expect(await worker.liveWorkProducer.read()).toMatchObject({ coverage: 'unknown' });
      await vi.advanceTimersByTimeAsync(180_000);
      await settleRequestDispatch();
      // Three minutes at 5 to 60 seconds a try.
      const reads = mockGet.mock.calls.length;
      expect(reads).toBeGreaterThanOrEqual(4);
      expect(reads).toBeLessThanOrEqual(37);
      await worker.catchUp();
      expect(mockGet).toHaveBeenCalledTimes(reads + 1);
      expect(mockPost).not.toHaveBeenCalled();
      mockGet.mockResolvedValue({ data: { assignments: [], settings: DEFAULT_WORKER_SETTINGS } });
      // The queued work that waited behind the unread list is claimed by the same next read.
      await vi.advanceTimersByTimeAsync(60_000);
      await settleRequestDispatch();
      expect(mockGet).toHaveBeenCalledTimes(reads + 2);
      expect(mockPost).toHaveBeenCalledTimes(1);
      expect(await worker.liveWorkProducer.read()).toMatchObject({ coverage: 'complete' });
      expect(vi.getTimerCount()).toBe(0);
    } finally { worker.stop(); vi.useRealTimers(); }
  });

  it('refreshes a pushed assignment immediately without a debounce timer', async () => {
    vi.useFakeTimers();
    process.env.HAPPIER_SERVER_URL = 'https://api.example.test';
    process.env.HAPPIER_WEBAPP_URL = 'https://app.example.test';
    process.env.HAPPIER_HOME_DIR = join(os.tmpdir(), `happier-assignment-immediate-${Date.now()}`);
    reloadCapacityConfiguration();
    mockGet.mockReset().mockResolvedValue({ data: { assignments: [], settings: DEFAULT_WORKER_SETTINGS } });
    const worker = startCapacityAutomationWorker({ token: 'token-1', credentials: { token: 'token-1', encryption: null },
      machineId: 'machine-1', env: { NODE_ENV: 'test' } });
    try {
      await worker.refreshAssignments();
      await settleRequestDispatch();
      mockGet.mockClear();
      worker.handleServerUpdate({ id: 'immediate-assignment', seq: 1, createdAt: Date.now(), body: {
        t: 'automation-assignment-updated', machineId: 'machine-1', automationId: 'automation-1', enabled: true, updatedAt: Date.now(),
      } } satisfies Update);
      await settleRequestDispatch();
      expect(mockGet).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    } finally { worker.stop(); vi.useRealTimers(); }
  });

  it('makes one authoritative claim when catch-up refresh prepares an empty assignment cache', async () => {
    vi.useFakeTimers();
    process.env.HAPPIER_SERVER_URL = 'https://api.example.test';
    process.env.HAPPIER_WEBAPP_URL = 'https://app.example.test';
    process.env.HAPPIER_HOME_DIR = join(os.tmpdir(), `happier-catch-up-claim-${Date.now()}`);
    mockGet.mockResolvedValue({ data: { assignments: [], settings: DEFAULT_WORKER_SETTINGS } });
    mockPost.mockResolvedValue({ data: { run: null, automation: null, accountCurrentness: null } });
    reloadCapacityConfiguration();
    const credentials = migrationBoundary.credentials;
    if (!credentials) throw new Error('Expected worker credentials');
    const worker = startConnectedAutomationWorker(startAutomationWorker, { token: credentials.token, credentials, machineId: 'machine-1', env: { NODE_ENV: 'test' } });
    try {
      await worker.refreshAssignments();
      await settleRequestDispatch();
      mockPost.mockClear();
      await worker.catchUp();
      await vi.advanceTimersByTimeAsync(10);
      expect(mockPost.mock.calls.filter(([url]) => String(url).endsWith('/automations/runs/claim'))).toHaveLength(1);
    } finally {
      worker.stop();
      vi.useRealTimers();
    }
  });

  it.each(['installed', 'absent', 'different Account'] as const)(
    'checks backup freshness across two wakes with %s Account settings', async (settingsState) => {
      const now = Date.now();
      process.env.HAPPIER_SERVER_URL = 'https://api.example.test';
      process.env.HAPPIER_HOME_DIR = join(os.tmpdir(), `happier-backup-freshness-${now}-${Math.random()}`);
      reloadCapacityConfiguration();
      const credentials: StoredCredentials = { token: 'backup-freshness-account', encryption: null };
      const assignments = Array.from({ length: 12 }, (_, index) => ({ machineId: 'machine-1',
        automationId: `backup-freshness-${index}`, nextClaimAt: null, executionRecipeVersion: 2 as const }));

      if (settingsState !== 'absent') {
        setActiveAccountSettingsSnapshot({
          scopeKey: resolveAccountSettingsScopeKey(settingsState === 'installed' ? credentials : { ...credentials, token: 'another-account' }),
          source: 'network', settings: AccountSettingsSchema.parse({}), settingsVersion: 1,
          loadedAtMs: 1, settingsSecretsReadKeys: [],
        });
      }
      const builds = vi.spyOn(actionExecutorFactory, 'createCliActionExecutorFromCredentials');
      const settingsReads = () => mockGet.mock.calls.filter(([url]) =>
        url.endsWith('/v2/account/settings') || url.endsWith('/v1/account/settings')).length;
      mockGet.mockClear().mockImplementation(async (url: string) => {
        if (url.endsWith('/v2/account/settings')) return { status: 200, data: { content: { t: 'plain', v: {} }, version: 1 } };
        if (url.endsWith('/worker/assignments')) return { data: { assignments, settings: DEFAULT_WORKER_SETTINGS, legacyBackfillPending: false, runLifecycleSources: [] } };
        if (url.endsWith('/v1/account/encryption/currentness')) return { status: 200, data: createAccountCurrentnessResponse(V3_CLAIM_CURRENTNESS, now) };
        throw createAxios404(url);
      });
      migrationBoundary.get.mockImplementation(async ({ automationId }: { automationId: string }) => ({
        id: automationId, name: 'Future schedule', description: null, enabled: true, targetType: null,
        existingSessionId: null, templateVersion: 1, lastRunAt: null, createdAt: now, updatedAt: now,
        workflowDefinitionId: null, scopeSessionId: null, assignments: [], triggers: [], scheduleOccurrences: [],
        executionRecipe: {
          v: 2, templateVersion: 1, triggerEvidence: null,
          workflow: { t: 'plain', v: { workspace: { directory: '/repo' }, executionTarget: { kind: 'session' } } },
        },
      } satisfies AutomationDefinitionDetail));
      const worker = startCapacityAutomationWorker({ token: credentials.token, credentials, machineId: 'machine-1' });
      try {
        await worker.refreshAssignments();
        await waitForCondition(() => migrationBoundary.get.mock.calls.length >= assignments.length);
        const initialDefinitionIds = migrationBoundary.get.mock.calls.map(([input]) => input.automationId);
        expect(initialDefinitionIds.sort()).toEqual(assignments.map(row => row.automationId).sort());

        await worker.catchUp();
        await waitForCondition(() => migrationBoundary.get.mock.calls.length >= 2 * assignments.length);
        expect(migrationBoundary.get.mock.calls.slice(assignments.length).map(([input]) => input.automationId).sort())
          .toEqual(initialDefinitionIds.sort());
        const expected = settingsState === 'installed' ? 0 : 2;
        const wakeCosts = () => ({
          credentialReads: migrationBoundary.readCredentials.mock.calls.length,
          settingsGets: settingsReads(),
          wakeExecutorBuilds: builds.mock.calls.length - 1,
        });
        expect(wakeCosts()).toEqual({ credentialReads: expected, settingsGets: expected, wakeExecutorBuilds: expected });
        if (settingsState === 'installed') {
          // A newer publication from the live settings owner must affect the next wake.
          setActiveAccountSettingsSnapshot({
            scopeKey: resolveAccountSettingsScopeKey(credentials), source: 'network', settingsVersion: 2,
            loadedAtMs: Date.now(), settingsSecretsReadKeys: [],
            settings: AccountSettingsSchema.parse({
              actionsSettingsV1: { v: 1, actions: { 'workflow.trigger.list': { disabledSurfaces: ['cli'] } } },
            }),
          });
          const refusals = () => mockWarn.mock.calls.filter(([message, fields]) =>
            message === '[DAEMON AUTOMATION] Backup freshness notice unavailable' && fields?.errorCode === 'action_disabled');
          await worker.catchUp();
          await waitForCondition(() => refusals().length === assignments.length);
          expect(migrationBoundary.get.mock.calls).toHaveLength(2 * assignments.length);
          expect(wakeCosts()).toEqual({ credentialReads: 0, settingsGets: 0, wakeExecutorBuilds: 0 });
        }
      } finally {
        await worker.stop();
        clearActiveAccountSettingsSnapshot();
      }
    });

  it.each([
    { retainedCount: 0, pastDeadline: 'none' },
    { retainedCount: 11, pastDeadline: 'none' },
    { retainedCount: 12, pastDeadline: 'none' },
    { retainedCount: 12, pastDeadline: 'assignment' },
    { retainedCount: 12, pastDeadline: 'direct-lease' },
  ] as const)('makes no assignment reads or claims during three settled idle minutes with $retainedCount retained assignments after $pastDeadline deadline recovery, then reads once for a real push', async ({ retainedCount, pastDeadline }) => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    let worker: ReturnType<typeof startAutomationWorker> | undefined;
    try {
      process.env.HAPPIER_SERVER_URL = 'https://api.example.test';
      process.env.HAPPIER_WEBAPP_URL = 'https://app.example.test';
      process.env.HAPPIER_HOME_DIR = join(
        os.tmpdir(),
        `happier-automation-worker-${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`,
      );

      const now = Date.now();
      let rows = Array.from({ length: retainedCount }, (_, index) => ({
        machineId: 'machine-1', automationId: `retained-${index}`,
        nextClaimAt: pastDeadline === 'assignment' && index === 0 ? now - 60_000 : null,
        executionRecipeVersion: 2 as const,
      }));
      // Home projects queued dueAt and expired leases as nextClaimAt. Raw Run
      // fields are not part of the worker assignment response.
      let directRunClaimDeadlines = pastDeadline === 'direct-lease'
        ? [{ runId: 'expired-direct-run', nextClaimAt: now - 60_000 }] : [];
      mockGet.mockClear().mockImplementation(async (url: string) => {
        if (url.endsWith('/v2/account/settings')) return { status: 200, data: { content: { t: 'plain', v: {} }, version: 1 } };
        if (url.endsWith('/worker/assignments')) {
          return { data: { assignments: rows, directRunClaimDeadlines, settings: DEFAULT_WORKER_SETTINGS } };
        }
        throw createAxios404(url);
      });
      const assignmentReads = () => mockGet.mock.calls.filter(([url]) => url.endsWith('/worker/assignments'));
      const settingsReads = () => mockGet.mock.calls.filter(([url]) => url.endsWith('/v2/account/settings'));
      mockPost.mockClear().mockImplementation(async () => {
        // Another machine settled the due work. The next authoritative read
        // removes its deadline; success must retire the null-claim cooldown.
        rows = rows.map(row => ({ ...row, nextClaimAt: null }));
        directRunClaimDeadlines = [];
        return { data: { run: null, automation: null, accountCurrentness: null } };
      });

      const { reloadConfiguration } = await import('@/configuration');
      reloadConfiguration();

      const { startAutomationWorker } = await import('./automationWorker');
      worker = startConnectedAutomationWorker(startAutomationWorker, {
        token: 'token-1',
      credentials: { token: 'token-1', encryption: null },
        machineId: 'machine-1',
        env: { NODE_ENV: 'test',
          HAPPIER_AUTOMATION_ASSIGNMENT_REFRESH_MS: '600000',
          HAPPIER_AUTOMATION_CLAIM_POLL_MS: '1000',
        },
      });

      await worker.refreshAssignments();

      const assignmentReadRecords = () => mockDebug.mock.calls
        .filter(([message]) => message === '[DAEMON AUTOMATION] Assignments refreshed').map(([, data]) => data);
      const initialSnapshots = pastDeadline === 'none' ? 1 : 2;
      await vi.advanceTimersByTimeAsync(250);
      await waitForCondition(() => assignmentReads().length >= initialSnapshots
        && migrationBoundary.get.mock.calls.length >= retainedCount);
      // The first connection looks once for waiting work.
      expect(mockPost).toHaveBeenCalledTimes(1);
      expect(assignmentReads()).toHaveLength(initialSnapshots);
      if (pastDeadline === 'assignment') {
        expect(assignmentReads()[1]?.[1]).toMatchObject({ params: { automationId: 'retained-0' } });
      }
      const readsBeforeIdle = mockGet.mock.calls.length;
      const lifecycleReadsBeforeIdle = mockLifecycleGet.mock.calls.length;
      mockPost.mockClear();
      mockDebug.mockClear();
      await vi.advanceTimersByTimeAsync(180_000);
      expect(mockGet).toHaveBeenCalledTimes(readsBeforeIdle);
      expect(mockLifecycleGet).toHaveBeenCalledTimes(lifecycleReadsBeforeIdle);
      expect(mockPost).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);

      const assignmentsBeforePush = assignmentReads().length;
      const settingsBeforePush = settingsReads().length;
      rows = [...rows, { machineId: 'machine-1', automationId: 'pushed-assignment', nextClaimAt: null, executionRecipeVersion: 2 }];
      worker.handleServerUpdate({
        id: 'assignment-push', seq: 1, createdAt: Date.now(),
        body: { t: 'automation-assignment-updated', machineId: 'machine-1', automationId: 'pushed-assignment',
          enabled: true, updatedAt: Date.now() },
      } satisfies Update);
      await vi.advanceTimersByTimeAsync(250);
      await waitForCondition(() => migrationBoundary.get.mock.calls.length >= retainedCount + 1);
      expect(assignmentReads()).toHaveLength(assignmentsBeforePush + 1);
      expect(assignmentReadRecords()).toEqual([expect.objectContaining({ wakeReason: 'socket-assignment-updated' })]);
      expect(mockPost).not.toHaveBeenCalled();
      expect(settingsReads()).toHaveLength(settingsBeforePush + 1);
      const readsAfterPush = mockGet.mock.calls.length;
      await vi.advanceTimersByTimeAsync(180_000);
      expect(mockGet).toHaveBeenCalledTimes(readsAfterPush);
      expect(mockLifecycleGet).toHaveBeenCalledTimes(lifecycleReadsBeforeIdle + 1);
      expect(mockPost).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);

      worker.stop();
    } finally {
      worker?.stop();
      vi.useRealTimers();
    }
  });

  it('suppresses assignment refresh while paused and authoritatively refreshes when it resumes', async () => {
    process.env.HAPPIER_SERVER_URL = 'https://api.example.test';
    process.env.HAPPIER_WEBAPP_URL = 'https://app.example.test';
    process.env.HAPPIER_HOME_DIR = join(
      os.tmpdir(),
      `happier-automation-worker-${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`,
    );

    mockGet.mockResolvedValue({ data: { assignments: [], settings: DEFAULT_WORKER_SETTINGS } });
    mockPost.mockResolvedValue({ data: { run: null, automation: null, accountCurrentness: null } });

    const { reloadConfiguration } = await import('@/configuration');
    reloadConfiguration();

    const { startAutomationWorker } = await import('./automationWorker');
    const worker = startConnectedAutomationWorker(startAutomationWorker, {
      token: 'token-1',
      credentials: { token: 'token-1', encryption: null },
      machineId: 'machine-1',
      env: { NODE_ENV: 'test',
        HAPPIER_AUTOMATION_ASSIGNMENT_REFRESH_MS: '600000',
        HAPPIER_AUTOMATION_CLAIM_POLL_MS: '1000',
      },
    });

    await worker.refreshAssignments();
    // The worker also fires one unawaited startup refresh. Drain it before the
    // baseline, or a slow cold start lets its request land after the clear and
    // masks a missing resume refresh.
    await settleRequestDispatch();
    mockGet.mockClear();

    worker.pause();
    await worker.refreshAssignments();
    expect(mockGet).not.toHaveBeenCalled();

    worker.resume();
    await settleRequestDispatch();
    expect(mockGet).toHaveBeenCalledTimes(1);

    worker.stop();
  });

  it('stays idle after an empty successful read until reconnect catch-up reads once', async () => {
    vi.useFakeTimers();
    try {
      vi.spyOn(Math, 'random').mockReturnValue(1 - Number.EPSILON);
      process.env.HAPPIER_SERVER_URL = 'https://api.example.test';
      process.env.HAPPIER_WEBAPP_URL = 'https://app.example.test';
      process.env.HAPPIER_HOME_DIR = join(
        os.tmpdir(),
        `happier-automation-worker-${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`,
      );

      mockGet.mockResolvedValue({ data: { assignments: [], settings: DEFAULT_WORKER_SETTINGS } });
      mockPost.mockResolvedValue({ data: { run: null, automation: null, accountCurrentness: null } });

      const { reloadConfiguration } = await import('@/configuration');
      reloadConfiguration();

      const { startAutomationWorker } = await import('./automationWorker');
      const worker = startConnectedAutomationWorker(startAutomationWorker, {
        token: 'token-1',
      credentials: { token: 'token-1', encryption: null },
        machineId: 'machine-1',
        env: { NODE_ENV: 'test',
          HAPPIER_AUTOMATION_ASSIGNMENT_REFRESH_MS: '5000',
          HAPPIER_AUTOMATION_CLAIM_POLL_MS: '1000',
        },
      });

      await settleRequestDispatch();
      expect(mockGet).toHaveBeenCalledTimes(1);
      await settleRequestDispatch();
      mockPost.mockClear();

      // Advance the clock synchronously so each assertion measures only the timer
      // boundary, then drain the request dispatch that the tick started.
      vi.advanceTimersByTime(59_999);
      await settleRequestDispatch();
      expect(mockGet).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(1);
      await settleRequestDispatch();
      expect(mockGet).toHaveBeenCalledTimes(1);
      expect(mockPost).not.toHaveBeenCalled();

      await worker.catchUp();
      expect(mockGet).toHaveBeenCalledTimes(2);
      expect(mockPost).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(mockGet).toHaveBeenCalledTimes(2);
      expect(mockPost).toHaveBeenCalledTimes(1);

      worker.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(['initial', 'later'] as const)('recovers a failed %s assignment read at its real catch-up or server deadline', async (phase) => {
    vi.useFakeTimers();
    try {
      vi.spyOn(Math, 'random').mockReturnValue(0);
      process.env.HAPPIER_SERVER_URL = 'https://api.example.test';
      process.env.HAPPIER_WEBAPP_URL = 'https://app.example.test';
      process.env.HAPPIER_HOME_DIR = join(
        os.tmpdir(),
        `happier-automation-worker-${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`,
      );

      mockGet.mockResolvedValue({ data: { assignments: [], settings: DEFAULT_WORKER_SETTINGS } });
      const readFailure = phase === 'initial' ? new Error('initial assignment read failed')
        : { response: { status: 503, headers: { 'retry-after': '4' } } };
      const retryDelayMs = phase === 'initial' ? 1_000 : 4_000;
      if (phase === 'initial') mockGet.mockRejectedValueOnce(readFailure);
      mockPost.mockResolvedValue({ data: { run: null, automation: null, accountCurrentness: null } });

      const { reloadConfiguration } = await import('@/configuration');
      reloadConfiguration();

      const { startAutomationWorker } = await import('./automationWorker');
      const worker = startConnectedAutomationWorker(startAutomationWorker, {
        token: 'token-1',
      credentials: { token: 'token-1', encryption: null },
        machineId: 'machine-1',
        env: { NODE_ENV: 'test',
          HAPPIER_AUTOMATION_ASSIGNMENT_REFRESH_MS: '600000',
          HAPPIER_AUTOMATION_CLAIM_POLL_MS: '1000',
        },
      });

      await vi.advanceTimersByTimeAsync(0);
      expect(mockGet).toHaveBeenCalledTimes(1);
      if (phase === 'initial') {
        await vi.advanceTimersByTimeAsync(180_000);
        expect(mockGet).toHaveBeenCalledTimes(1);
        expect(vi.getTimerCount()).toBe(0);
        await worker.catchUp();
        expect(mockGet).toHaveBeenCalledTimes(2);
        expect(mockPost).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(180_000);
        expect(mockGet).toHaveBeenCalledTimes(2);
        worker.stop();
        return;
      }
      if (phase === 'later') {
        mockPost.mockClear();
        mockGet.mockRejectedValueOnce(readFailure);
        await worker.refreshAssignments();
        // A real reconnect while recovery is waiting retains demand without
        // bypassing Retry-After or creating an immediate timer loop.
        await worker.catchUp();
        worker.pause();
        worker.resume();
        worker.handleServerUpdate({ id: 'read-recovery-push', seq: 1, createdAt: Date.now(), body: {
          t: 'automation-assignment-updated', machineId: 'machine-1', automationId: 'automation-1',
          enabled: true, updatedAt: Date.now(),
        } } satisfies Update);
        await vi.advanceTimersByTimeAsync(250);
      }
      const failedReads = mockGet.mock.calls.length;

      expect(failedReads).toBe(2);
      await vi.advanceTimersByTimeAsync(retryDelayMs - 1 - (phase === 'later' ? 250 : 0));
      expect(mockGet).toHaveBeenCalledTimes(failedReads);
      await vi.advanceTimersByTimeAsync(1);
      expect(mockGet).toHaveBeenCalledTimes(failedReads + 1);
      await vi.advanceTimersByTimeAsync(180_000);
      expect(mockGet).toHaveBeenCalledTimes(failedReads + 1);
      expect(mockPost).toHaveBeenCalledTimes(1);

      worker.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([0, 600_000])('recovers a failed terminal report without restarting another source or bypassing its read wait (%sms)', async (readWaitMs) => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    const now = Date.now();
    process.env.HAPPIER_HOME_DIR = join(os.tmpdir(), `happier-lifecycle-recovery-${now}`);
    reloadCapacityConfiguration();
    const sources = ['source-a', 'source-b'].map(runId => ({ kind: 'execution_run' as const, machineId: 'machine-1', runId }));
    mockLifecycleGet.mockResolvedValue({ data: { sources } });
    let failNextAssignmentRead = false;
    mockGet.mockImplementation(async (url: string) => {
      if (url.endsWith('/worker/assignments') && failNextAssignmentRead) {
        failNextAssignmentRead = false;
        throw { response: { status: 503, headers: { 'retry-after': String(readWaitMs / 1_000) } } };
      }
      if (url.endsWith('/v1/account/encryption/currentness')) return {
        status: 200, data: createAccountCurrentnessResponse(V3_CLAIM_CURRENTNESS, now) };
      if (url.endsWith('/v2/account/settings')) return {
        status: 200, data: { content: { t: 'plain', v: {} }, version: 1 } };
      if (url.endsWith('/v1/machines/machine-1')) return { status: 200,
        data: { machine: { ...createAvailableSessionSpawnMachineSnapshot('machine-1'), storageMode: 'plain' } } };
      return { data: { assignments: [], settings: DEFAULT_WORKER_SETTINGS } };
    });
    const waits: string[] = [];
    const rpcMethods: string[] = [];
    let releaseSourceB!: () => void;
    const sourceB = new Promise<void>(resolve => { releaseSourceB = resolve; });
    const capabilities = createCapabilitiesService({ capabilities: [executionRunsCapability],
      checklists: { [CHECKLIST_IDS.NEW_SESSION]: [], [CHECKLIST_IDS.MACHINE_DETAILS]: [] },
      buildContext: async () => { throw new Error('Unexpected capability detection'); } });
    mockExecutionRunRpc.mockImplementation(async (method: string, request: Record<string, unknown>) => {
      rpcMethods.push(method);
      if (method.endsWith(`:${RPC_METHODS.CAPABILITIES_DESCRIBE}`)) return capabilities.describe();
      const runId = request.runId;
      if (typeof runId !== 'string') throw new Error('Missing execution source at RPC boundary');
      waits.push(runId);
      if (runId === 'source-b') await sourceB;
      return { ok: true, status: 'succeeded', result: { run: ExecutionRunPublicStateSchema.parse({
        runId, callId: runId, sidechainId: runId, intent: 'review',
        backendTarget: { kind: 'builtInAgent', agentId: 'codex' }, permissionMode: 'read-only',
        retentionPolicy: 'ephemeral', runClass: 'bounded', ioMode: 'request_response',
        startedAtMs: now - 10, finishedAtMs: now, status: 'succeeded',
      }) } };
    });
    const reportAttempts: string[] = [];
    const reports: string[] = [];
    mockPost.mockImplementation(async (url: string, body: { occurrence?: { source: { runId: string } } }) => {
      if (!url.endsWith('/worker/run-lifecycle') || !body.occurrence) throw new Error('Unexpected lifecycle HTTP request');
      const runId = body.occurrence.source.runId;
      reportAttempts.push(runId);
      if ((runId === 'source-a' || readWaitMs > 0) && reportAttempts.filter(id => id === runId).length === 1) {
        throw { response: { status: 503, headers: { 'retry-after': '1' } } };
      }
      reports.push(runId);
      return { data: { ok: true, consumed: true } };
    });
    const credentials = migrationBoundary.credentials;
    if (!credentials) throw new Error('Missing fixture Account authentication');
    const worker = startConnectedAutomationWorker(startAutomationWorker, { token: credentials.token, credentials, machineId: 'machine-1', env: { NODE_ENV: 'test' } });
    const assignmentReadCount = () => mockGet.mock.calls.filter(([url]) => String(url).endsWith('/worker/assignments')).length;
    try {
      await waitForCondition(() => reportAttempts.length === 1 && waits.includes('source-b')).catch(error => {
        throw new Error(JSON.stringify({ stage: 'initial-terminal-report', waits, rpcMethods, reportAttempts,
          assignmentReads: assignmentReadCount(), warnings: mockWarn.mock.calls.map(([, failure]) => {
            const code: unknown = failure && typeof failure === 'object' ? Reflect.get(failure, 'errorCode') : null;
            return typeof code === 'string' ? code : 'unclassified';
          }) }), { cause: error });
      });
      expect(assignmentReadCount()).toBe(1);
      expect(socketIoBoundary.mock.results.some(result => {
        const socket: unknown = result.value;
        return socket !== null && typeof socket === 'object' && Reflect.get(socket, 'connected') === true;
      })).toBe(true);
      failNextAssignmentRead = readWaitMs > 0;
      await vi.advanceTimersByTimeAsync(999);
      expect(assignmentReadCount()).toBe(1);
      await vi.advanceTimersByTimeAsync(1);
      await worker.liveWorkProducer.read();
      expect(assignmentReadCount()).toBe(2);
      if (readWaitMs > 0) {
        expect(await worker.liveWorkProducer.read()).toMatchObject({ coverage: 'unknown' });
        releaseSourceB();
        await waitForCondition(() => reportAttempts.includes('source-b'));
        await settleRequestDispatch();
        // A later source failure shares recovery, but cannot shorten the
        // authoritative Retry-After from the failed assignment read.
        await vi.advanceTimersByTimeAsync(readWaitMs - 1);
        expect(assignmentReadCount()).toBe(2);
        await vi.advanceTimersByTimeAsync(1);
        await worker.liveWorkProducer.read();
        expect(assignmentReadCount()).toBe(3);
      }
      await waitForCondition(() => reports.includes('source-a'));
      expect(waits.filter(id => id === 'source-a')).toHaveLength(2);
      expect(waits.filter(id => id === 'source-b')).toHaveLength(readWaitMs > 0 ? 2 : 1);
      releaseSourceB();
      await waitForCondition(() => reports.includes('source-b'));
      expect(reports.sort()).toEqual(['source-a', 'source-b']);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(assignmentReadCount()).toBe(readWaitMs > 0 ? 3 : 2);
      expect(reportAttempts.filter(id => id === 'source-a')).toHaveLength(2);
      expect(reportAttempts.filter(id => id === 'source-b')).toHaveLength(readWaitMs > 0 ? 2 : 1);
    } finally { worker.stop(); releaseSourceB(); }
  });

  it.each([undefined, 'cancel_requested'] as const)('claims after a queued direct-run wake with control %s and no Automation assignments', async (workflowControl) => {
    vi.useFakeTimers();
    try {
      process.env.HAPPIER_SERVER_URL = 'https://api.example.test';
      process.env.HAPPIER_WEBAPP_URL = 'https://app.example.test';
      process.env.HAPPIER_HOME_DIR = join(
        os.tmpdir(),
        `happier-automation-worker-${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`,
      );

      mockGet.mockResolvedValue({ data: { assignments: [], settings: DEFAULT_WORKER_SETTINGS } });
      mockPost.mockResolvedValue({ data: { run: null, automation: null, accountCurrentness: null } });

      const { reloadConfiguration } = await import('@/configuration');
      reloadConfiguration();

      const { startAutomationWorker } = await import('./automationWorker');
      const recoverWorkflowRuns = vi.fn(async () => {});
      const worker = startConnectedAutomationWorker(startAutomationWorker, {
        recoverWorkflowRuns,
        token: 'token-1',
      credentials: { token: 'token-1', encryption: null },
        machineId: 'machine-1',
        env: { NODE_ENV: 'test',
          HAPPIER_AUTOMATION_ASSIGNMENT_REFRESH_MS: '600000',
          HAPPIER_AUTOMATION_CLAIM_POLL_MS: '1000',
        },
      });

      await vi.advanceTimersByTimeAsync(0);
      expect(mockGet).toHaveBeenCalledTimes(1);
      mockPost.mockClear();
      recoverWorkflowRuns.mockClear();

      worker.handleServerUpdate({
        id: 'u-run',
        seq: 1,
        createdAt: Date.now(),
        body: {
          t: 'automation-run-updated',
          runId: 'run-1',
          automationId: null,
          state: 'queued',
          scheduledAt: Date.now(),
          startedAt: null,
          finishedAt: null,
          updatedAt: Date.now(),
          machineId: null,
          targetMachineId: 'machine-1',
          ...(workflowControl ? { workflowControl } : {}),
        },
      } satisfies Update);

      await vi.advanceTimersByTimeAsync(0);
      expect(mockGet).toHaveBeenCalledTimes(1);
      expect(mockPost).toHaveBeenCalledWith(
        expect.stringContaining('/automations/runs/claim'),
        expect.objectContaining({ machineId: 'machine-1' }),
        expect.anything(),
      );

      expect(recoverWorkflowRuns).not.toHaveBeenCalled();
      worker.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('takes a direct Run back after a missed lease, without a new push', async () => {
    vi.useFakeTimers();
    process.env.HAPPIER_SERVER_URL = 'https://api.example.test';
    process.env.HAPPIER_WEBAPP_URL = 'https://app.example.test';
    process.env.HAPPIER_HOME_DIR = join(os.tmpdir(), `happier-direct-lease-${Math.random().toString(16).slice(2)}`);
    reloadCapacityConfiguration();
    const runId = '00000000-0000-4000-8000-000000000061';
    let attempt = 0;
    let leaseExpiresAt = 0;
    mockGet.mockImplementation(async (url: string) => {
      if (!url.endsWith('/worker/assignments')) throw createAxios404(url);
      return { data: { assignments: [], settings: DEFAULT_WORKER_SETTINGS,
        directRunClaimDeadlines: attempt > 0 ? [{ runId, nextClaimAt: leaseExpiresAt }] : [] } };
    });
    mockPost.mockImplementation(async (url: string) => {
      if (!url.endsWith('/v3/automations/runs/claim')) return { data: { ok: true } };
      if (Date.now() < leaseExpiresAt) return { data: { run: null, automation: null, accountCurrentness: null } };
      attempt += 1;
      leaseExpiresAt = Date.now() + 30_000;
      return { data: { run: { id: runId, automationId: null, leaseExpiresAt, attempt, revision: 1, recipeKind: 'workflow-v2',
        origin: { kind: 'direct' }, workflowAcceptedSnapshotEnvelope: '{}', triggerId: null, triggerRetired: false },
        automation: null, accountCurrentness: V3_CLAIM_CURRENTNESS } };
    });
    const attempts: number[] = [];
    // The Home stalls on every renewal, so the lease runs out.
    heartbeatBoundary.stalled = true;
    const worker = startCapacityAutomationWorker({ token: 'token-1', credentials: { token: 'token-1', encryption: null },
      machineId: 'machine-1', recoverWorkflowRuns: async () => {},
      coordinateWorkflowRun: async claim => {
        attempts.push(claim.attempt);
        return await new Promise((_, reject) => claim.signal?.addEventListener('abort', () => reject(claim.signal?.reason), { once: true }));
      } });
    try {
      await vi.advanceTimersByTimeAsync(0);
      worker.handleServerUpdate({ id: 'direct-start', seq: 1, createdAt: Date.now(), body: {
        t: 'automation-run-updated', runId, automationId: null, state: 'queued', scheduledAt: Date.now(),
        startedAt: null, finishedAt: null, updatedAt: Date.now(), machineId: null, targetMachineId: 'machine-1',
      } } satisfies Update);
      await vi.waitFor(() => expect(attempts).toEqual([1]));
      await vi.advanceTimersByTimeAsync(30_000);
      await vi.waitFor(() => expect(attempts).toEqual([1, 2]));
    } finally { heartbeatBoundary.stalled = false; worker.stop(); vi.useRealTimers(); }
  });

  it.each(['present', 'withdrawn'] as const)('claims a guest Run left without an outcome only with the guest sign-in (%s)', async signIn => {
    mockPost.mockClear();
    const now = Date.now();
    process.env.HAPPIER_SERVER_URL = 'https://api.example.test';
    process.env.HAPPIER_WEBAPP_URL = 'https://app.example.test';
    process.env.HAPPIER_HOME_DIR = join(os.tmpdir(), `happier-guest-lease-${now}-${Math.random()}`);
    reloadCapacityConfiguration();
    const { configuration } = await import('@/configuration');
    const runId = '00000000-0000-4000-8000-000000000062';
    const attribution = { serverId: configuration.activeServerId, accountId: 'guest', machineId: 'machine-1', installationId: 'installation' };
    await retainWorkflowRequesterCredentials({ happyHomeDir: configuration.happyHomeDir, scopeId: runId,
      attribution, credentials: { token: 'guest-token', encryption: null }, homeServerIdentityId: 'srv_guest_home' });
    mockGet.mockImplementation(async (url: string) => ({ status: 200, data: url.endsWith('/profile') ? { id: 'guest' }
      : url.endsWith('/currentness') ? { mode: 'plain', version: 1, updatedAt: 1, signingKeyFingerprint: null, contentKeyFingerprint: null }
      // The computer's own Account is never told about a guest's Run.
      : { assignments: [], directRunClaimDeadlines: [], settings: DEFAULT_WORKER_SETTINGS } }));
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    let attempt = 0;
    heartbeatBoundary.leaseExpiresAt = 0;
    let claims = 0;
    let installedClaims = 0;
    mockPost.mockImplementation(async (url: string, _body: unknown, options: { headers: { Authorization: string } }) => {
      if (url.endsWith('/workflow-storage')) return { data: { runs: [] } };
      if (!url.endsWith('/v3/automations/runs/claim')) return { data: { ok: true } };
      claims += 1;
      if (options.headers.Authorization === 'Bearer custodian-token') installedClaims += 1;
      if (options.headers.Authorization !== 'Bearer guest-token' || Date.now() < heartbeatBoundary.leaseExpiresAt) {
        return { data: { run: null, automation: null, accountCurrentness: null } };
      }
      attempt += 1;
      heartbeatBoundary.leaseExpiresAt = Date.now() + 30_000;
      return { data: { run: { id: runId, automationId: null, leaseExpiresAt: heartbeatBoundary.leaseExpiresAt, attempt, revision: 1, recipeKind: 'workflow-v2',
        origin: { kind: 'direct' }, workflowAcceptedSnapshotEnvelope: '{}', triggerId: null, triggerRetired: false },
        automation: null, accountCurrentness: V3_CLAIM_CURRENTNESS } };
    });
    // The guest's sign-in is read from disk, so real time has to pass too.
    const pass = async (ms: number) => {
      await vi.advanceTimersByTimeAsync(ms);
      for (let turn = 0; turn < 5; turn += 1) { await pauseForHttp(10); await vi.advanceTimersByTimeAsync(0); }
    };
    const attempts: number[] = [];
    let fail = (_error: Error) => {};
    const worker = startCapacityAutomationWorker({ token: 'custodian-token', credentials: { token: 'custodian-token', encryption: null },
      machineId: 'machine-1', requesterWorkAttributionV1: { ...attribution, accountId: 'custodian' }, requesterHomeServerIdentityId: 'srv_guest_home',
      recoverWorkflowRuns: async () => {},
      coordinateWorkflowRun: async claim => {
        attempts.push(claim.attempt);
        return await new Promise((_, reject) => { fail = reject; });
      } });
    try {
      await vi.advanceTimersByTimeAsync(0);
      worker.handleServerUpdate({ id: 'guest-start', seq: 1, createdAt: now, body: {
        t: 'automation-run-updated', runId, automationId: null, requesterScope: { kind: 'workflow_trigger', id: runId },
        state: 'queued', scheduledAt: now, startedAt: null, finishedAt: null,
        updatedAt: now, machineId: null, targetMachineId: 'machine-1',
      } } satisfies Update);
      await pass(0);
      expect(attempts).toEqual([1]);
      // The lease is renewed before the executor stops.
      await pass(20_000);
      expect(heartbeatBoundary.leaseExpiresAt).toBeGreaterThan(now + 31_000);
      fail(new Error('The connection broke while the step was sent'));
      await pass(0);
      if (signIn === 'withdrawn') await retireWorkflowRequesterCredentials({ ...attribution, happyHomeDir: configuration.happyHomeDir, scopeId: runId });
      await pass(heartbeatBoundary.leaseExpiresAt - Date.now() - 1);
      expect(attempts).toEqual([1]);
      const claimsWhileLeased = claims;
      const installedClaimsWhileLeased = installedClaims;
      await pass(1);
      expect(attempts).toEqual(signIn === 'present' ? [1, 2] : [1]);
      if (signIn === 'withdrawn') {
        // Nobody claims it in the guest's place, and the Home learns why it doesn't go on.
        await pass(60_000);
        expect(installedClaims).toBe(installedClaimsWhileLeased);
        expect(claims).toBe(claimsWhileLeased);
        expect(mockPost.mock.calls.some(([url]) => String(url).endsWith(`/runs/${runId}/requester-custody-unavailable`))).toBe(true);
      }
      // Waiting for the lease doesn't ask again and again.
      expect(claimsWhileLeased).toBeLessThanOrEqual(4);
    } finally { worker.stop(); vi.useRealTimers(); }
  });

  it.each([
    { whose: 'guest', renewalReachedHome: false },
    { whose: 'guest', renewalReachedHome: true },
    { whose: 'own', renewalReachedHome: false },
    { whose: 'own', renewalReachedHome: true },
  ] as const)('goes on with a running Run whose lease ran out while Home was unavailable ($whose, last renewal reached Home: $renewalReachedHome)', async ({ whose, renewalReachedHome }) => {
    mockPost.mockClear();
    const now = Date.now();
    process.env.HAPPIER_SERVER_URL = 'https://api.example.test';
    process.env.HAPPIER_WEBAPP_URL = 'https://app.example.test';
    process.env.HAPPIER_HOME_DIR = join(os.tmpdir(), `happier-unavailable-lease-${now}-${Math.random()}`);
    reloadCapacityConfiguration();
    const { configuration } = await import('@/configuration');
    const runId = '00000000-0000-4000-8000-000000000065';
    const bearer = whose === 'guest' ? 'Bearer guest-token' : 'Bearer custodian-token';
    const attribution = { serverId: configuration.activeServerId, accountId: 'guest', machineId: 'machine-1', installationId: 'installation' };
    if (whose === 'guest') await retainWorkflowRequesterCredentials({ happyHomeDir: configuration.happyHomeDir, scopeId: runId,
      attribution, credentials: { token: 'guest-token', encryption: null }, homeServerIdentityId: 'srv_guest_home' });
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    let homeUnavailable = false;
    let attempt = 0;
    let claims = 0;
    const answer = <T,>(value: T): T => {
      if (homeUnavailable) throw { response: { status: 503 } };
      return value;
    };
    heartbeatBoundary.leaseExpiresAt = 0;
    mockGet.mockImplementation(async (url: string) => answer({ status: 200, data: url.endsWith('/profile') ? { id: 'guest' }
      : url.endsWith('/currentness') ? { mode: 'plain', version: 1, updatedAt: 1, signingKeyFingerprint: null, contentKeyFingerprint: null }
      : { assignments: [], settings: DEFAULT_WORKER_SETTINGS,
        directRunClaimDeadlines: whose === 'own' && attempt > 0 ? [{ runId, nextClaimAt: heartbeatBoundary.leaseExpiresAt }] : [] } }));
    mockPost.mockImplementation(async (url: string, _body: unknown, options: { headers: { Authorization: string } }) => {
      answer(null);
      if (url.endsWith('/workflow-storage')) return { data: { runs: [] } };
      if (!url.endsWith('/v3/automations/runs/claim')) return { data: { ok: true } };
      claims += 1;
      if (options.headers.Authorization !== bearer || Date.now() < heartbeatBoundary.leaseExpiresAt) {
        return { data: { run: null, automation: null, accountCurrentness: null } };
      }
      attempt += 1;
      heartbeatBoundary.leaseExpiresAt = Date.now() + 30_000;
      return { data: { run: { id: runId, automationId: null, leaseExpiresAt: heartbeatBoundary.leaseExpiresAt, attempt, revision: 1, recipeKind: 'workflow-v2',
        origin: { kind: 'direct' }, workflowAcceptedSnapshotEnvelope: '{}', triggerId: null, triggerRetired: false },
        automation: null, accountCurrentness: V3_CLAIM_CURRENTNESS } };
    });
    // A guest's sign-in is read from disk, so real time has to pass too.
    const pass = async (ms: number) => {
      await vi.advanceTimersByTimeAsync(ms);
      for (let turn = 0; turn < 5; turn += 1) { await pauseForHttp(10); await vi.advanceTimersByTimeAsync(0); }
    };
    const attempts: number[] = [];
    const worker = startCapacityAutomationWorker({ token: 'custodian-token', credentials: { token: 'custodian-token', encryption: null },
      machineId: 'machine-1', requesterWorkAttributionV1: { ...attribution, accountId: 'custodian' }, requesterHomeServerIdentityId: 'srv_guest_home',
      // Recovery asks Home for the Run's saved state first.
      recoverWorkflowRuns: async () => { answer(null); },
      coordinateWorkflowRun: async claim => {
        attempts.push(claim.attempt);
        return await new Promise((_, reject) => claim.signal?.addEventListener('abort', () => reject(claim.signal?.reason), { once: true }));
      } });
    try {
      await vi.advanceTimersByTimeAsync(0);
      worker.handleServerUpdate({ id: 'unavailable-lease', seq: 1, createdAt: now, body: {
        t: 'automation-run-updated', runId, automationId: null,
        ...(whose === 'guest' ? { requesterScope: { kind: 'workflow_trigger', id: runId } } : {}),
        state: 'queued', scheduledAt: now, startedAt: null, finishedAt: null,
        updatedAt: now, machineId: null, targetMachineId: 'machine-1',
      } } satisfies Update);
      await pass(0);
      expect(attempts).toEqual([1]);
      homeUnavailable = true;
      heartbeatBoundary.stalled = true;
      await pass(29_000);
      // Home saved the last renewal, but its answer never came back.
      if (renewalReachedHome) heartbeatBoundary.leaseExpiresAt = Date.now() + 30_000;
      await pass(1_000);
      if (!renewalReachedHome) await pass(240_000);
      expect(attempts).toEqual([1]);
      // The connection never closed and no push follows.
      homeUnavailable = false;
      heartbeatBoundary.stalled = false;
      for (let waited = 0; waited < 120_000 && attempts.length === 1; waited += 1_000) await pass(1_000);
      expect(attempts).toEqual([1, 2]);
      expect(claims).toBeLessThanOrEqual(12);
    } finally { heartbeatBoundary.stalled = false; worker.stop(); vi.useRealTimers(); }
  }, 60_000);

  it.each(['guest', 'own'] as const)('goes on with a running Run after this computer crashed and came back before the old lease ran out (%s)', async whose => {
    mockPost.mockClear();
    const now = Date.now();
    process.env.HAPPIER_SERVER_URL = 'https://api.example.test';
    process.env.HAPPIER_WEBAPP_URL = 'https://app.example.test';
    process.env.HAPPIER_HOME_DIR = join(os.tmpdir(), `happier-crashed-lease-${now}-${Math.random()}`);
    reloadCapacityConfiguration();
    const { configuration } = await import('@/configuration');
    const runId = '00000000-0000-4000-8000-000000000066';
    const bearer = whose === 'guest' ? 'Bearer guest-token' : 'Bearer custodian-token';
    const attribution = { serverId: configuration.activeServerId, accountId: 'guest', machineId: 'machine-1', installationId: 'installation' };
    if (whose === 'guest') await retainWorkflowRequesterCredentials({ happyHomeDir: configuration.happyHomeDir, scopeId: runId,
      attribution, credentials: { token: 'guest-token', encryption: null }, homeServerIdentityId: 'srv_guest_home' });
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    // The process that died renewed its lease a moment before.
    heartbeatBoundary.leaseExpiresAt = Date.now() + 25_000;
    let claims = 0;
    mockGet.mockImplementation(async (url: string) => ({ status: 200, data: url.endsWith('/profile') ? { id: 'guest' }
      : url.endsWith('/currentness') ? { mode: 'plain', version: 1, updatedAt: 1, signingKeyFingerprint: null, contentKeyFingerprint: null }
      : { assignments: [], settings: DEFAULT_WORKER_SETTINGS,
        directRunClaimDeadlines: whose === 'own' ? [{ runId, nextClaimAt: heartbeatBoundary.leaseExpiresAt }] : [] } }));
    mockPost.mockImplementation(async (url: string, _body: unknown, options: { headers: { Authorization: string } }) => {
      if (url.endsWith('/workflow-storage')) return { data: { runs: [] } };
      if (!url.endsWith('/v3/automations/runs/claim')) return { data: { ok: true } };
      claims += 1;
      if (options.headers.Authorization !== bearer || Date.now() < heartbeatBoundary.leaseExpiresAt) {
        return { data: { run: null, automation: null, accountCurrentness: null } };
      }
      heartbeatBoundary.leaseExpiresAt = Date.now() + 30_000;
      return { data: { run: { id: runId, automationId: null, leaseExpiresAt: heartbeatBoundary.leaseExpiresAt, attempt: 2, revision: 1, recipeKind: 'workflow-v2',
        origin: { kind: 'direct' }, workflowAcceptedSnapshotEnvelope: '{}', triggerId: null, triggerRetired: false },
        automation: null, accountCurrentness: V3_CLAIM_CURRENTNESS } };
    });
    const attempts: number[] = [];
    const worker = startCapacityAutomationWorker({ token: 'custodian-token', credentials: { token: 'custodian-token', encryption: null },
      machineId: 'machine-1', requesterWorkAttributionV1: { ...attribution, accountId: 'custodian' }, requesterHomeServerIdentityId: 'srv_guest_home',
      coordinateWorkflowRun: async claim => {
        attempts.push(claim.attempt);
        return await new Promise((_, reject) => claim.signal?.addEventListener('abort', () => reject(claim.signal?.reason), { once: true }));
      } });
    try {
      for (let waited = 0; waited < 90_000 && attempts.length === 0; waited += 1_000) {
        await vi.advanceTimersByTimeAsync(1_000);
        for (let turn = 0; turn < 5; turn += 1) { await pauseForHttp(10); await vi.advanceTimersByTimeAsync(0); }
      }
      expect(attempts).toEqual([2]);
      expect(claims).toBeLessThanOrEqual(5);
    } finally { worker.stop(); vi.useRealTimers(); }
  }, 60_000);

  it('claims a guest Run that became due while every place was taken, once a place is free', async () => {
    mockPost.mockClear();
    const now = Date.now();
    process.env.HAPPIER_HOME_DIR = join(os.tmpdir(), `happier-guest-capacity-${now}-${Math.random()}`);
    reloadCapacityConfiguration();
    const { configuration } = await import('@/configuration');
    const [ownRunId, guestRunId] = ['00000000-0000-4000-8000-000000000063', '00000000-0000-4000-8000-000000000064'];
    const attribution = { serverId: configuration.activeServerId, accountId: 'guest', machineId: 'machine-1', installationId: 'installation' };
    await retainWorkflowRequesterCredentials({ happyHomeDir: configuration.happyHomeDir, scopeId: guestRunId,
      attribution, credentials: { token: 'guest-token', encryption: null }, homeServerIdentityId: 'srv_guest_home' });
    mockGet.mockImplementation(async (url: string) => ({ status: 200, data: url.endsWith('/profile') ? { id: 'guest' }
      : url.endsWith('/currentness') ? { mode: 'plain', version: 1, updatedAt: 1, signingKeyFingerprint: null, contentKeyFingerprint: null }
      : { assignments: [], directRunClaimDeadlines: [], settings: { maxActiveRunsPerMachine: 1 } } }));
    const waiting = new Map([['Bearer custodian-token', ownRunId], ['Bearer guest-token', guestRunId]]);
    let guestClaims = 0;
    mockPost.mockImplementation(async (url: string, _body: unknown, options: { headers: { Authorization: string } }) => {
      if (!url.endsWith('/v3/automations/runs/claim')) return { data: { ok: true } };
      const bearer = options.headers.Authorization;
      if (bearer === 'Bearer guest-token') guestClaims += 1;
      const id = waiting.get(bearer);
      waiting.delete(bearer);
      return { data: id ? { run: { id, automationId: null, leaseExpiresAt: Date.now() + 30_000, attempt: 1, revision: 1, recipeKind: 'workflow-v2',
        origin: { kind: 'direct' }, workflowAcceptedSnapshotEnvelope: '{}', triggerId: null, triggerRetired: false },
        automation: null, accountCurrentness: V3_CLAIM_CURRENTNESS } : { run: null, automation: null, accountCurrentness: null } };
    });
    const started: string[] = [];
    const finishOwnRun = createDeferred<void>();
    const worker = startCapacityAutomationWorker({ token: 'custodian-token', credentials: { token: 'custodian-token', encryption: null },
      machineId: 'machine-1', requesterWorkAttributionV1: { ...attribution, accountId: 'custodian' }, requesterHomeServerIdentityId: 'srv_guest_home',
      recoverWorkflowRuns: async () => {},
      coordinateWorkflowRun: async claim => {
        started.push(claim.runId);
        if (claim.runId === ownRunId) await finishOwnRun.promise;
        return { state: 'succeeded' };
      } });
    const queued = (runId: string, requesterScope?: { kind: 'workflow_trigger'; id: string }) => worker.handleServerUpdate({ id: `queued-${runId}`, seq: 1,
      createdAt: now, body: { t: 'automation-run-updated', runId, automationId: null, ...(requesterScope ? { requesterScope } : {}),
        state: 'queued', scheduledAt: now, startedAt: null, finishedAt: null, updatedAt: now, machineId: null, targetMachineId: 'machine-1' } } satisfies Update);
    try {
      await worker.refreshAssignments();
      queued(ownRunId);
      await waitForCondition(() => started.length === 1);
      queued(guestRunId, { kind: 'workflow_trigger', id: guestRunId });
      await pauseForHttp(100);
      expect(guestClaims).toBe(0);
      finishOwnRun.resolve();
      await waitForCondition(() => started.length === 2);
      expect(started).toEqual([ownRunId, guestRunId]);
    } finally { finishOwnRun.resolve(); worker.stop(); }
  });

  it('keeps a claimed Run when the reconnect replays its queued row from before the claim', async () => {
    vi.useFakeTimers();
    process.env.HAPPIER_SERVER_URL = 'https://api.example.test';
    process.env.HAPPIER_WEBAPP_URL = 'https://app.example.test';
    process.env.HAPPIER_HOME_DIR = join(os.tmpdir(), `happier-replayed-wake-${Math.random().toString(16).slice(2)}`);
    reloadCapacityConfiguration();
    const runId = '00000000-0000-4000-8000-000000000062';
    let claims = 0;
    mockGet.mockImplementation(async (url: string) => {
      if (!url.endsWith('/worker/assignments')) throw createAxios404(url);
      return { data: { assignments: [], settings: DEFAULT_WORKER_SETTINGS } };
    });
    mockPost.mockImplementation(async (url: string) => {
      if (!url.endsWith('/v3/automations/runs/claim')) return { data: { ok: true } };
      if (claims > 0) return { data: { run: null, automation: null, accountCurrentness: null } };
      claims += 1;
      return { data: { run: { id: runId, automationId: null, leaseExpiresAt: Date.now() + 30_000, attempt: 1, revision: 1,
        recipeKind: 'workflow-v2', origin: { kind: 'direct' }, workflowAcceptedSnapshotEnvelope: '{}', triggerId: null, triggerRetired: false },
        automation: null, accountCurrentness: V3_CLAIM_CURRENTNESS } };
    });
    const signals: Array<AbortSignal | undefined> = [];
    const worker = startCapacityAutomationWorker({ token: 'token-1', credentials: { token: 'token-1', encryption: null },
      machineId: 'machine-1', recoverWorkflowRuns: async () => {},
      coordinateWorkflowRun: async claim => {
        signals.push(claim.signal);
        return await new Promise((_, reject) => claim.signal?.addEventListener('abort', () => reject(claim.signal?.reason), { once: true }));
      } });
    const wake = (body: Readonly<{ state: 'queued' | 'claimed'; machineId: string | null; attempt: number }>) => ({
      id: 'reconnect-replay', seq: 1, createdAt: Date.now(), body: { t: 'automation-run-updated', runId, automationId: null,
        scheduledAt: Date.now(), startedAt: null, finishedAt: null, updatedAt: Date.now(), targetMachineId: 'machine-1', ...body },
    } satisfies Update);
    // The Home reads the queued row when each connection opens and delivers it after its other reads.
    const replayed = wake({ state: 'queued', machineId: null, attempt: 0 });
    try {
      await vi.advanceTimersByTimeAsync(0);
      worker.pause();
      const firstConnection = worker.resume();
      worker.handleServerUpdate(replayed);
      await vi.waitFor(() => expect(signals).toHaveLength(1));
      await firstConnection;
      worker.pause();
      const secondConnection = worker.resume();
      worker.handleServerUpdate(replayed);
      await secondConnection;
      await vi.advanceTimersByTimeAsync(0);
      expect(signals.map(signal => signal?.aborted)).toEqual([false]);
      // Another computer that took the Run over still ends this attempt.
      worker.handleServerUpdate(wake({ state: 'claimed', machineId: 'machine-2', attempt: 2 }));
      expect(signals.map(signal => signal?.aborted)).toEqual([true]);
    } finally { worker.stop(); vi.useRealTimers(); }
  });

  it('coalesces assignment reads while preserving newer queued demand and its authoritative snapshot', async () => {
    vi.useFakeTimers();
    let worker: ReturnType<typeof startAutomationWorker> | undefined;
    try {
      vi.setSystemTime(new Date('2026-02-01T00:00:00.000Z'));
      const now = Date.now();
      process.env.HAPPIER_SERVER_URL = 'https://api.example.test';
      process.env.HAPPIER_WEBAPP_URL = 'https://app.example.test';
      process.env.HAPPIER_HOME_DIR = join(
        os.tmpdir(),
        `happier-automation-worker-${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`,
      );

      let resolveOlderAssignments!: (value: {
        data: { assignments: never[]; settings: typeof DEFAULT_WORKER_SETTINGS; runLifecycleSources: never[] };
      }) => void;
      let resolveNewerAssignments!: (value: {
        data: {
          assignments: Array<{
            machineId: string;
            automationId: string;
            nextClaimAt: number;
            executionRecipeVersion: 2;
          }>;
          settings: typeof DEFAULT_WORKER_SETTINGS;
        };
      }) => void;
      const assignmentReads = vi.fn<(_url: string, config?: { params?: { automationId?: string } }) => Promise<unknown>>()
        .mockImplementationOnce(() => new Promise((resolve) => { resolveOlderAssignments = resolve; }))
        .mockImplementationOnce(() => new Promise((resolve) => { resolveNewerAssignments = resolve; }));
      mockGet.mockImplementation((url: string, config?: { params?: { automationId?: string } }) => url.endsWith('/v2/account/settings')
        ? Promise.resolve({ status: 200, data: { content: { t: 'plain', v: {} }, version: 1 } })
        : assignmentReads(url, config));
      mockPost.mockResolvedValue({ data: { run: null, automation: null, accountCurrentness: null } });

      const { reloadConfiguration } = await import('@/configuration');
      reloadConfiguration();

      const { startAutomationWorker } = await import('./automationWorker');
      worker = startConnectedAutomationWorker(startAutomationWorker, {
        token: 'token-1',
      credentials: { token: 'token-1', encryption: null },
        machineId: 'machine-1',
        env: { NODE_ENV: 'test',
          HAPPIER_AUTOMATION_ASSIGNMENT_REFRESH_MS: '600000',
          HAPPIER_AUTOMATION_CLAIM_POLL_MS: '1000',
          HAPPIER_AUTOMATION_LEASE_MS: '30000',
        },
      });

      await settleRequestDispatch();
      expect(assignmentReads).toHaveBeenCalledTimes(1);
      const joinedFirst = worker.refreshAssignments();
      const joinedSecond = worker.refreshAssignments();
      await settleRequestDispatch();
      expect(assignmentReads).toHaveBeenCalledTimes(1);
      worker.handleServerUpdate({
        id: 'u-run',
        seq: 1,
        createdAt: now,
        body: {
          t: 'automation-run-updated',
          runId: 'run-1',
          automationId: 'automation-1',
          state: 'queued',
          scheduledAt: now,
          startedAt: null,
          finishedAt: null,
          updatedAt: now,
          machineId: null,
          targetMachineId: 'machine-1',
        },
      } as any);
      await vi.advanceTimersByTimeAsync(0);
      await settleRequestDispatch();
      expect(assignmentReads).toHaveBeenCalledTimes(1);

      worker.handleServerUpdate({
        id: 'exact-assignment', seq: 2, createdAt: now,
        body: { t: 'automation-assignment-updated', machineId: 'machine-1', automationId: 'automation-1',
          enabled: true, updatedAt: now, reconcile: 'automation' },
      });
      resolveOlderAssignments({ data: { assignments: [], settings: DEFAULT_WORKER_SETTINGS, runLifecycleSources: [] } });
      await settleRequestDispatch();
      expect(assignmentReads).toHaveBeenCalledTimes(2);
      expect(assignmentReads.mock.calls[1]?.[1]?.params?.automationId).toBe('automation-1');

      resolveNewerAssignments({
        data: {
          assignments: [{
            machineId: 'machine-1',
            automationId: 'automation-1',
            nextClaimAt: now + 60_000,
            // This cadence fixture represents a current Workflow definition;
            // unread predecessor reconciliation has separate real-owner tests.
            executionRecipeVersion: 2,
          }],
          settings: DEFAULT_WORKER_SETTINGS,
        },
      });
      await settleRequestDispatch();
      await Promise.all([joinedFirst, joinedSecond]);

      vi.advanceTimersByTime(0);
      await settleRequestDispatch();

      expect(mockPost).toHaveBeenCalledTimes(1);

      worker.stop();
    } finally {
      worker?.stop();
      vi.useRealTimers();
    }
  });

  it('supersedes a held assignment HTTP read on catch-up and cancels the remaining read on stop', async () => {
    vi.useFakeTimers();
    let worker: ReturnType<typeof startAutomationWorker> | undefined;
    let releaseHeld: (() => void) | undefined;
    try {
      process.env.HAPPIER_SERVER_URL = 'https://api.example.test';
      process.env.HAPPIER_WEBAPP_URL = 'https://app.example.test';
      process.env.HAPPIER_HOME_DIR = join(os.tmpdir(), `happier-assignment-cancel-${Date.now()}-${Math.random()}`);
      const { reloadConfiguration } = await import('@/configuration');
      reloadConfiguration();
      const response = { data: { assignments: [], settings: DEFAULT_WORKER_SETTINGS } };
      let signal: AbortSignal | undefined;
      const heldRead = (_url: string, options: { signal?: AbortSignal }) => new Promise(resolve => {
        signal = options.signal;
        releaseHeld = () => resolve(response);
        // Model Axios' cancellation at the actual HTTP boundary. The worker,
        // claim client, response parsing and cache owner remain real.
        options.signal?.addEventListener('abort', () => resolve(response), { once: true });
      });
      mockGet.mockImplementationOnce(heldRead).mockResolvedValue(response);
      mockPost.mockResolvedValue({ data: { run: null, automation: null, accountCurrentness: null } });
      worker = startConnectedAutomationWorker(startAutomationWorker, { token: 'token-1', credentials: { token: 'token-1', encryption: null }, machineId: 'machine-1' });
      await settleRequestDispatch();
      expect(mockGet).toHaveBeenCalledTimes(1);
      const originalSignal = signal;
      const catchUp = worker.catchUp();
      await settleRequestDispatch();
      expect(originalSignal?.aborted).toBe(true);
      await catchUp;
      expect(mockGet).toHaveBeenCalledTimes(2);
      expect(mockPost).toHaveBeenCalledTimes(1);

      mockGet.mockImplementationOnce(heldRead);
      const pending = worker.refreshAssignments();
      await settleRequestDispatch();
      worker.stop();
      expect(signal?.aborted).toBe(true);
      await pending;
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      worker?.stop();
      releaseHeld?.();
      vi.useRealTimers();
    }
  });

  it.each([1, 12])('makes one claim at a shared deadline with %i armed schedules', async (scheduleCount) => {
    vi.useFakeTimers();
    let worker: ReturnType<typeof startAutomationWorker> | undefined;
    try {
      vi.spyOn(Math, 'random').mockReturnValue(0);
      vi.setSystemTime(new Date('2026-02-01T00:00:00.000Z'));
      const now = Date.now();

      process.env.HAPPIER_SERVER_URL = 'https://api.example.test';
      process.env.HAPPIER_WEBAPP_URL = 'https://app.example.test';
      process.env.HAPPIER_HOME_DIR = join(
        os.tmpdir(),
        `happier-automation-worker-${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`,
      );

      let assignments = Array.from({ length: scheduleCount }, (_, index) => ({
        machineId: 'machine-1',
        automationId: `automation-${index}`,
        nextClaimAt: now + 60_000,
        executionRecipeVersion: 2,
      }));
      mockGet.mockImplementation(async () => ({ data: { assignments, settings: DEFAULT_WORKER_SETTINGS } }));
      const assignmentReads = () => mockGet.mock.calls.filter(([url]) => String(url).endsWith('/worker/assignments')).length;

      mockPost.mockResolvedValue({ data: { run: null, automation: null, accountCurrentness: null } });

      const { reloadConfiguration } = await import('@/configuration');
      reloadConfiguration();

      const { startAutomationWorker } = await import('./automationWorker');
      worker = startConnectedAutomationWorker(startAutomationWorker, {
        token: 'token-1',
      credentials: { token: 'token-1', encryption: null },
        machineId: 'machine-1',
        env: { NODE_ENV: 'test',
          HAPPIER_AUTOMATION_ASSIGNMENT_REFRESH_MS: '600000',
          HAPPIER_AUTOMATION_CLAIM_POLL_MS: '1000',
          HAPPIER_AUTOMATION_LEASE_MS: '30000',
        },
      });

      await worker.refreshAssignments();
      await settleRequestDispatch();
      mockPost.mockClear().mockImplementation(async () => {
        // The Home advances all rows sharing the deadline after an empty claim.
        assignments = assignments.map(row => ({ ...row, nextClaimAt: now + 120_000 }));
        return { data: { run: null, automation: null, accountCurrentness: null } };
      });
      const readsAfterArming = assignmentReads();

      await vi.advanceTimersByTimeAsync(59_999);
      expect(assignmentReads()).toBe(readsAfterArming);
      expect(mockPost).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1);
      await settleRequestDispatch();
      expect(mockPost).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(mockPost).toHaveBeenCalledTimes(1);

      worker.stop();
    } finally {
      worker?.stop();
      vi.useRealTimers();
    }
  });

  it('consumes pushed assignment add, due-time change and removal with no periodic reads or stale cooldown claims', async () => {
    vi.useFakeTimers();
    const deadlineTimers = vi.fn(globalThis.setTimeout);
    vi.stubGlobal('setTimeout', deadlineTimers);
    try {
      vi.setSystemTime(new Date('2026-02-01T00:00:00.000Z'));

      process.env.HAPPIER_SERVER_URL = 'https://api.example.test';
      process.env.HAPPIER_WEBAPP_URL = 'https://app.example.test';
      process.env.HAPPIER_HOME_DIR = join(
        os.tmpdir(),
        `happier-automation-worker-${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`,
      );

      let rows: Array<{ machineId: string; automationId: string; nextClaimAt: number; executionRecipeVersion: 2 }> = [];
      const assignmentReads = vi.fn(async (automationId?: string) => ({
        data: { assignments: automationId ? rows.filter(row => row.automationId === automationId) : rows,
          settings: DEFAULT_WORKER_SETTINGS },
      }));
      const fullReads = () => assignmentReads.mock.calls.filter(([automationId]) => automationId === undefined).length;
      mockGet.mockImplementation((url: string, config?: { params?: { automationId?: string } }) => url.endsWith('/v2/account/settings')
        ? Promise.resolve({ status: 200, data: { content: { t: 'plain', v: {} }, version: 1 } })
        : url.endsWith('/worker/run-lifecycle') ? Promise.resolve({ data: { sources: [] } })
          : assignmentReads(config?.params?.automationId));
      mockPost.mockClear().mockResolvedValue({ data: { run: null, automation: null, accountCurrentness: null } });

      const { reloadConfiguration } = await import('@/configuration');
      reloadConfiguration();

      const { startAutomationWorker } = await import('./automationWorker');
      const worker = startConnectedAutomationWorker(startAutomationWorker, {
        token: 'token-1',
      credentials: { token: 'token-1', encryption: null },
        machineId: 'machine-1',
        env: { NODE_ENV: 'test',
          HAPPIER_AUTOMATION_ASSIGNMENT_REFRESH_MS: '600000',
          HAPPIER_AUTOMATION_CLAIM_POLL_MS: '1000',
        },
      });

      // Allow any initial background refresh to complete.
      await vi.advanceTimersByTimeAsync(0);
      const callsBefore = fullReads();
      expect(callsBefore).toBe(1);
      mockPost.mockClear();

      const pushAssignment = () => worker.handleServerUpdate({
        id: 'u-1',
        seq: 1,
        createdAt: Date.now(),
        body: {
          t: 'automation-assignment-updated',
          machineId: 'machine-1',
          automationId: 'automation-1',
          reconcile: 'automation',
          enabled: true,
          updatedAt: Date.now(),
        },
      } satisfies Update);

      rows = [{ machineId: 'machine-1', automationId: 'automation-1', nextClaimAt: Date.now() + 120_000, executionRecipeVersion: 2 }];
      pushAssignment();
      await vi.advanceTimersByTimeAsync(300);
      expect(fullReads() - callsBefore).toBe(0);
      expect(assignmentReads).toHaveBeenLastCalledWith('automation-1');
      expect(mockPost).not.toHaveBeenCalled();

      rows = [{ ...rows[0]!, nextClaimAt: Date.now() }];
      pushAssignment();
      await vi.advanceTimersByTimeAsync(300);
      expect(mockPost).toHaveBeenCalledTimes(1);

      // A real push moves the assignment into the future while its null-claim
      // cooldown is armed. The old cooldown must no longer trigger a claim.
      rows = [{ ...rows[0]!, nextClaimAt: Date.now() + 120_000 }];
      pushAssignment();
      await vi.advanceTimersByTimeAsync(300);
      const readsAfterFuturePush = assignmentReads.mock.calls.length;
      deadlineTimers.mockClear();
      await vi.advanceTimersByTimeAsync(30_000);
      expect(mockPost).toHaveBeenCalledTimes(1);
      expect(assignmentReads).toHaveBeenCalledTimes(readsAfterFuturePush);
      expect(deadlineTimers).not.toHaveBeenCalled();

      rows = [];
      pushAssignment();
      await vi.advanceTimersByTimeAsync(300);
      const readsAfterRemoval = assignmentReads.mock.calls.length;
      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(180_000);
      expect(assignmentReads).toHaveBeenCalledTimes(readsAfterRemoval);
      expect(mockPost).toHaveBeenCalledTimes(1);
      expect(fullReads()).toBe(callsBefore);

      worker.stop();
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it('claims after a queued run wake arrives before assignments refresh catches up', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-02-01T00:00:00.000Z'));
      const now = Date.now();

      process.env.HAPPIER_SERVER_URL = 'https://api.example.test';
      process.env.HAPPIER_WEBAPP_URL = 'https://app.example.test';
      process.env.HAPPIER_HOME_DIR = join(
        os.tmpdir(),
        `happier-automation-worker-${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`,
      );

      const assignmentReads = vi.fn()
        .mockResolvedValueOnce({ data: { assignments: [], settings: DEFAULT_WORKER_SETTINGS } })
        .mockResolvedValueOnce({
          data: {
            assignments: [{
              machineId: 'machine-1',
              automationId: 'automation-1',
              nextClaimAt: now + 60_000,
              executionRecipeVersion: 2,
            }],
            settings: DEFAULT_WORKER_SETTINGS,
          },
        });
      mockGet.mockImplementation((url: string) => url.endsWith('/v2/account/settings')
        ? Promise.resolve({ status: 200, data: { content: { t: 'plain', v: {} }, version: 1 } })
        : assignmentReads(url));
      mockPost.mockResolvedValue({ data: { run: null, automation: null, accountCurrentness: null } });

      const { reloadConfiguration } = await import('@/configuration');
      reloadConfiguration();

      const { startAutomationWorker } = await import('./automationWorker');
      const worker = startConnectedAutomationWorker(startAutomationWorker, {
        token: 'token-1',
      credentials: { token: 'token-1', encryption: null },
        machineId: 'machine-1',
        env: { NODE_ENV: 'test',
          HAPPIER_AUTOMATION_ASSIGNMENT_REFRESH_MS: '600000',
          HAPPIER_AUTOMATION_CLAIM_POLL_MS: '1000',
          HAPPIER_AUTOMATION_LEASE_MS: '30000',
        },
      });

      await vi.advanceTimersByTimeAsync(0);
      mockPost.mockClear();

      worker.handleServerUpdate({
        id: 'u-run',
        seq: 1,
        createdAt: now,
        body: {
          t: 'automation-run-updated',
          runId: 'run-1',
          automationId: 'automation-1',
          state: 'queued',
          scheduledAt: now,
          startedAt: null,
          finishedAt: null,
          updatedAt: now,
          machineId: null,
          targetMachineId: 'machine-1',
        },
      } as any);

      worker.handleServerUpdate({
        id: 'u-assignment',
        seq: 2,
        createdAt: now,
        body: {
          t: 'automation-assignment-updated',
          machineId: 'machine-1',
          automationId: 'automation-1',
          enabled: true,
          updatedAt: now,
        },
      } as any);

      await vi.advanceTimersByTimeAsync(300);

      expect(assignmentReads.mock.calls.length).toBeGreaterThanOrEqual(2);
      expect(mockPost).toHaveBeenCalledTimes(1);

      worker.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps one claim when queued wakes overlap asynchronous assignment preparation', async () => {
    const now = Date.now();
    process.env.HAPPIER_SERVER_URL = 'https://api.example.test';
    process.env.HAPPIER_WEBAPP_URL = 'https://app.example.test';
    process.env.HAPPIER_HOME_DIR = join(os.tmpdir(), `happier-claim-preparation-${now}-${Math.random()}`);
    const assignmentSnapshot = { data: { assignments: [], settings: { maxActiveRunsPerMachine: 1 } } };
    let holdReads = false;
    const releaseAssignmentReads: Array<() => void> = [];
    mockGet.mockImplementation(async (url: string) => {
      if (url.endsWith('/v1/account/encryption/currentness')) {
        return { status: 200, data: createAccountCurrentnessResponse(V3_CLAIM_CURRENTNESS, now) };
      }
      if (url.endsWith('/v2/account/settings')) {
        return { status: 200, data: { content: { t: 'plain', v: {} }, version: 1 } };
      }
      if (holdReads) await new Promise<void>((resolve) => releaseAssignmentReads.push(resolve));
      return assignmentSnapshot;
    });
    const scopes: Array<string | undefined> = [];
    const releaseWorkflowClaims: Array<() => void> = [];
    mockPost.mockImplementation(async (url: string, body: { scope?: string }) => {
      if (url.endsWith('/v3/automations/runs/claim')) {
        scopes.push(body.scope);
        if (releaseWorkflowClaims.length === 2) return { data: { run: null, automation: null, accountCurrentness: null } };
        await new Promise<void>((resolve) => releaseWorkflowClaims.push(resolve));
        return { data: { run: null, automation: null, accountCurrentness: null } };
      }
      if (url.endsWith('/start')) return { data: {
        ...createV3StartResponse({ runId: url.split('/').at(-2)!, now, attempt: 1 }), accountCurrentness: V3_CLAIM_CURRENTNESS,
      } };
      return { data: { ok: true } };
    });
    reloadCapacityConfiguration();
    const worker = startCapacityAutomationWorker({ token: 'preparation-token', credentials: { token: 'preparation-token', encryption: null }, machineId: 'machine-1' });
    const wake = () => worker.handleServerUpdate({ id: 'preparation-wake', seq: 1, createdAt: now,
      body: { t: 'automation-run-updated', runId: 'preparation-1', automationId: 'automation-1', state: 'queued',
        scheduledAt: now, startedAt: null, finishedAt: null, updatedAt: now, machineId: null, targetMachineId: 'machine-1' },
    } satisfies Update);
    try {
      await worker.refreshAssignments();
      holdReads = true;
      worker.handleServerUpdate({ id: 'preparation-assignment', seq: 1, createdAt: now,
        body: { t: 'automation-assignment-updated', machineId: 'machine-1', automationId: 'automation-1',
          enabled: true, updatedAt: now, reconcile: 'automation' },
      });
      wake();
      await waitForCondition(() => releaseAssignmentReads.length === 1);
      wake();
      await settleRequestDispatch();
      holdReads = false;
      releaseAssignmentReads[0]!();
      await waitForCondition(() => releaseWorkflowClaims.length === 1);
      await settleRequestDispatch();
      expect(releaseWorkflowClaims).toHaveLength(1);
      expect(scopes).toEqual(['execution']);
    } finally {
      worker.stop();
      holdReads = false;
      for (const release of releaseAssignmentReads) release();
      for (const release of releaseWorkflowClaims) release();
    }
  });

  it.each([
    { ending: 'settle', budget: 1 }, { ending: 'cancel_waiter', budget: 1 },
    { ending: 'settle', budget: DEFAULT_AUTOMATION_V3_MAX_ACTIVE_RUNS_PER_MACHINE },
  ] as const)('admits Account and Session destination writes at full start capacity ($ending, budget $budget)', async ({ ending, budget }) => {
    const phaseLog = vi.spyOn(logger, 'infoFile').mockImplementation(() => {});
    const now = Date.now();
    const directory = realpathSync(process.cwd());
    process.env.HAPPIER_SERVER_URL = 'https://api.example.test';
    process.env.HAPPIER_WEBAPP_URL = 'https://app.example.test';
    process.env.HAPPIER_HOME_DIR = join(os.tmpdir(), `happier-destination-capacity-${now}-${Math.random()}`);
    reloadCapacityConfiguration();
    const machineId = 'machine-1';
    const accountId = 'account-1';
    const kinds: Array<'fresh' | 'origin_session' | 'existing_session'> = [
      ...Array.from({ length: budget }, () => 'fresh' as const), 'origin_session', 'existing_session', 'fresh',
    ];
    const ids = kinds.map((_, index) => `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`);
    const destinationIndex = budget;
    const waiterIndex = budget + 2;
    let projectedBudget: number = budget;
    const accepted = await Promise.all(kinds.map(async (kind, index) => {
      const result = await materializeWorkflowAcceptedSnapshotV1({
        definition: { version: 1, defaults: {
          agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
          conversation: kind === 'existing_session' ? { kind, sessionId: 'destination', machineId } : { kind },
        }, blocks: [{ kind: 'step', id: 'write', document: { text: 'Write', references: [], attachments: [] } }] },
        context: { source: { kind: 'automation', automationId: `automation-${index}` }, inputs: {}, machineId,
          executionTarget: { kind: 'session' },
          workspaceTarget: { project: { machineId, directory, checkoutRootPath: directory } },
          ...(kind === 'origin_session' ? { origin: { kind: 'direct', originSessionId: 'destination' } } : {}),
          authorization: { principal: { kind: 'host' } } },
        admission: { kind: 'user' }, effects: { resolveTargetAvailability: async () => true },
      });
      if (!result.ok) throw new Error(result.error.code);
      return serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
        mode: 'plain', binding: { v: 1, purpose: 'accepted_snapshot', accountId, runId: ids[index]! }, acceptedSnapshot: result.snapshot,
      }));
    }));
    const stores = ids.map((id, index) => createWorkflowRunStorageTestkit({ runId: id, machineId,
      origin: { kind: 'automation', automationId: `automation-${index}` }, acceptedEnvelope: accepted[index], state: 'claimed',
      keyCensus: { ...createPlainWorkflowRunKeyCensusFixture({ runId: id, accountId }), ownerAccountCurrentness: V3_CLAIM_CURRENTNESS } }));
    const runReads = createWorkflowAccountRunActionOwner({
      storage: stores[waiterIndex]!,
      resolveAccountId: async () => accountId,
      resolveEncryption: async () => ({ kind: 'available', witness: V3_CLAIM_CURRENTNESS }),
      definitions: { get: async () => { throw new Error('Reads use the accepted snapshot'); } },
      normalizeAbsolutePath: path => path,
      randomBytes: () => { throw new Error('Plain Runs do not request keys'); },
    });
    const readWaitingRun = () => runReads.execute({ actionId: 'workflow.run.get',
      input: { runId: ids[waiterIndex]!, includeUsage: false }, context: {} });
    const listWaitingRun = () => runReads.execute({ actionId: 'workflow.run.list', input: { machineId }, context: {} });
    const claims: Array<string | undefined> = [];
    let holdSettledAssignmentRefresh = false;
    let settledAssignmentRefreshHeld = false;
    const releaseSettledAssignmentRefreshes: Array<() => void> = [];
    const httpObservations: Array<Readonly<{ method: 'GET' | 'POST'; path: string; elapsedMs: number }>> = [];
    let ordinal = 0;
    const destination = createSessionRecordFixture({ id: 'destination', active: true, encryptionMode: 'plain', machineId,
      metadata: JSON.stringify({ machineId, path: directory, claudeSessionId: 'native-session',
        runtimeDescriptorV1: { v: 1, agentId: 'claude', agent: {} } }) });
    mockGet.mockImplementation(async (url: string) => {
      httpObservations.push({ method: 'GET', path: new URL(url).pathname, elapsedMs: Date.now() - now });
      if (url.endsWith('/v1/account/encryption/currentness')) return {
        status: 200, data: createAccountCurrentnessResponse(V3_CLAIM_CURRENTNESS, now) };
      if (url.endsWith('/v2/account/settings')) return {
        status: 200, data: { content: { t: 'plain', v: {} }, version: 1 } };
      // Fresh Session preparation reads Account defaults through the real
      // invocation-scoped purpose owner. The assignments response below is
      // not valid catalog content and must not stand in for native defaults.
      if (url.endsWith(`${CONNECTED_ACCOUNT_CATALOG_ROWS_ROUTE_V1}/purposes`)) return {
        status: 200, data: ConnectedAccountCatalogRowReadResponseV1Schema.parse({
          status: 'present', revision: 1,
          content: { t: 'plain', v: emptyConnectedAccountCatalogRecordV1('purposes') },
        }) };
      if (url.endsWith('/v2/sessions/destination')) return { status: 200, data: { session: destination } };
      if (url.endsWith(`/v1/machines/${machineId}`)) return { status: 200,
        data: { machine: { ...createAvailableSessionSpawnMachineSnapshot(machineId), storageMode: 'plain' } } };
      if (url.endsWith('/v1/account/encryption')) return { status: 200, data: { mode: 'plain', updatedAt: now } };
      if (holdSettledAssignmentRefresh && url.endsWith('/v3/automations/worker/assignments')) {
        settledAssignmentRefreshHeld = true;
        await new Promise<void>(resolve => releaseSettledAssignmentRefreshes.push(resolve));
      }
      return { data: { assignments: [{ machineId, automationId: 'automation-0', nextClaimAt: now + 60_000,
        executionRecipeVersion: 2 }], settings: { maxActiveRunsPerMachine: projectedBudget } } };
    });
    mockPost.mockImplementation(async (url: string, body: { scope?: string; tags?: string[] }) => {
      httpObservations.push({ method: 'POST', path: new URL(url).pathname, elapsedMs: Date.now() - now });
      if (url.endsWith('/v2/sessions/lookup-by-tags')) {
        return { status: 200, data: { sessions: body.tags?.includes('destination') ? [destination] : [] } };
      }
      if (url.endsWith('/start')) return { data: { ...createV3StartResponse({ runId: ids[0]!, now, attempt: 1 }), accountCurrentness: V3_CLAIM_CURRENTNESS } };
      if (!url.endsWith('/v3/automations/runs/claim')) return { data: { ok: true } };
      claims.push(body.scope);
      const index = ordinal++;
      return { data: index >= ids.length ? { run: null, automation: null, accountCurrentness: null } : {
        run: { id: ids[index], automationId: `automation-${index}`, leaseExpiresAt: now + 30_000, attempt: 1, revision: 0, recipeKind: 'workflow-v2',
          triggerId: null, triggerRetired: false, cause: { kind: 'manual', invokedAt: now },
          executionInputEnvelope: '{}', automationEvidenceEnvelope: null, workflowAcceptedSnapshotEnvelope: accepted[index] },
        automation: { id: `automation-${index}`, name: 'Capacity', enabled: true,
          ...(index === 0 || index === destinationIndex ? { scopeSessionId: 'destination' } : {}) }, accountCurrentness: V3_CLAIM_CURRENTNESS,
      } };
    });
    const starts: Array<() => void> = [];
    const writes: string[] = [];
    const startingSockets: ApiSessionSocketStub[] = [];
    const activeStartingSockets = new Set<ApiSessionSocketStub>();
    const coordinationErrors: Array<Readonly<{ runId: string; error: unknown }>> = [];
    const coordinationResults: unknown[] = [];
    let resolveFreshStartup!: () => void;
    let rejectFreshStartup!: (error: unknown) => void;
    const freshStartup = new Promise<void>((resolve, reject) => {
      resolveFreshStartup = resolve;
      rejectFreshStartup = reject;
    });
    void freshStartup.catch(() => undefined);
    freshSpawnBoundary.mockImplementation(async (socket: ApiSessionSocketStub) => {
      startingSockets.push(socket);
      activeStartingSockets.add(socket);
      try {
        await new Promise<void>(resolve => {
          starts.push(resolve);
          if (starts.length === budget) resolveFreshStartup();
        });
        throw new Error('start_boundary_stopped');
      } finally {
        activeStartingSockets.delete(socket);
      }
    });
    const coordinators = stores.map((storage, index) => createProductionWorkflowRunCoordinator({
      token: 'token', accountId, machineId, storage,
      resolveControllerContext: async () => ({ surface: 'cli', authority: 'account_automation', callerPermissionMode: 'yolo' }),
      resolveAccountEncryption: async () => ({ kind: 'available', witness: V3_CLAIM_CURRENTNESS }),
      isAcceptedAuthorizationCurrent: async () => true,
      workspaceScm: { realizeWorktree: async () => { throw new Error('unexpected_worktree'); },
        inspectLocation: async () => null, verifyRecordedWorkspace: async () => 'available' },
      execution: { credentials: { token: 'token', encryption: null }, serverId: 'server-1',
        ...createAdmittedWorkflowSessionHost({ credentials: { token: 'token', encryption: null }, serverId: 'server-1',
          machineId, workDepth: 0, originRunId: ids[index]!,
          machineAdmissionTransport: async () => { throw new Error('unexpected_message_admission'); } }),
        machineAdmissionTransport: async () => { throw new Error('unexpected_message_admission'); },
        resolveExistingSessionConversation: async () => ({ sessionId: 'destination', machineId, directory }),
        sessionInput: { enqueue: async request => ({ status: 'accepted', localId: deriveWorkflowSessionInputLocalIdV2(request.workflow) }),
          observe: async ({ sessionId, localId }) => { writes.push(ids[index]!);
            return { ok: true, sessionId, localId, result: { kind: 'final_text', text: 'Written' } }; } },
        detachedRun: { actionExecutor: { execute: async () => { throw new Error('unexpected_detached'); } },
          buildActionContext: () => ({ surface: 'cli', authority: 'account_automation' }) },
      },
    }));
    const worker = startCapacityAutomationWorker({ token: 'token', credentials: { token: 'token', encryption: null }, machineId,
      coordinateWorkflowRun: async claim => {
        try {
          const index = ids.indexOf(claim.runId);
          const result = await coordinators[index]!(claim);
          coordinationResults.push(result);
          if (index < budget && starts.length < budget) {
            rejectFreshStartup(new Error(JSON.stringify({ state: result.state, ...('reason' in result ? { reason: result.reason } : {}) })));
          }
          return result;
        }
        catch (error) { coordinationErrors.push({ runId: claim.runId, error }); rejectFreshStartup(error); throw error; }
      },
    });
    let replacementObservation: ReturnType<typeof stores[number]['observeChanges']> | undefined;
    onTestFailed(() => {
      console.error(JSON.stringify({ diagnostic: 'capacity_release',
        phases: phaseLog.mock.calls.flatMap(([, event]) => event && typeof event === 'object'
          && 'runId' in event && event.runId === ids[waiterIndex] ? [event] : []),
        httpObservations, operations: stores[waiterIndex]!.operations(),
      }));
    });
    try {
      await worker.refreshAssignments();
      // Home pushes every queued Run to its Machine; the worker asks once per known Run.
      for (const [index, runId] of ids.entries()) {
        worker.handleServerUpdate({ id: `wake-${index}`, seq: index + 1, createdAt: now, body: { t: 'automation-run-updated',
          runId, automationId: `automation-${index}`, state: 'queued', scheduledAt: now, startedAt: null,
          finishedAt: null, updatedAt: now, machineId: null, targetMachineId: machineId } } satisfies Update);
      }
      // Await genuine process admission, including first-use source preparation,
      // before timing the capacity behavior. A shorter fixture polling deadline
      // must not race the actual settings/native startup boundary.
      await freshStartup;
      await waitForCondition(() => (starts.length === budget && writes.length === 2 && ordinal >= ids.length && stores[waiterIndex]!.rows().length > 0) || coordinationErrors.length > 0 || coordinationResults.length >= ids.length).catch(async error => {
        const activity = await worker.liveWorkProducer.read();
        throw new Error(JSON.stringify({ claims, ordinal, starts: starts.length, writes, coordinationResults,
          httpObservations, activity: { coverage: activity.coverage,
            items: activity.items.map(item => ({ category: item.category, attribution: item.attribution, state: item.state })) },
          states: stores.map(store => store.run().state), progress: stores.map(store => store.rows().map(row => row.index)),
          operations: stores.map(store => store.operations()) }), { cause: error });
      });
      expect(coordinationErrors).toEqual([]);
      expect({ starts: starts.length, writes: writes.length }, JSON.stringify({ coordinationResults, progress: stores.map(store => store.rows()) })).toEqual({ starts: budget, writes: 2 });
      expect(new Set(writes)).toEqual(new Set([ids[destinationIndex], ids[destinationIndex + 1]]));
      expect(claims).toContain('execution');
      expect(stores[destinationIndex]!.run().state).toBe('succeeded');
      expect(stores[destinationIndex + 1]!.run().state).toBe('succeeded');
      expect(stores[waiterIndex]!.rows()).toHaveLength(1); // Accepted root, no Agent leaf admitted while full.
      const capacityPhases = () => phaseLog.mock.calls.flatMap(([, event]) =>
        event && typeof event === 'object' && 'runId' in event && event.runId === ids[waiterIndex]
          && 'phase' in event && event.phase === 'machine_start_capacity' ? [event] : []);
      expect(capacityPhases()).toEqual([expect.objectContaining({ status: 'started',
        activeRuns: budget, maxActiveRunsPerMachine: budget, paused: false, draining: false })]);
      await vi.waitFor(async () => {
        expect(await readWaitingRun()).toMatchObject({ run: { state: 'running', machineId, startWaitReason: 'machine_start_capacity' } });
      });
      expect(await listWaitingRun()).toMatchObject({ runs: [{ id: ids[waiterIndex], startWaitReason: 'machine_start_capacity' }] });
      if (ending === 'settle') {
        const replacementAdmitted = new Promise<void>((resolve, reject) => {
          replacementObservation = stores[waiterIndex]!.observeChanges(ids[waiterIndex]!, () => {
            if (stores[waiterIndex]!.rows().length > 1) resolve();
          }, reject);
        });
        holdSettledAssignmentRefresh = budget === 1;
        starts[0]!();
        if (holdSettledAssignmentRefresh) await waitForCondition(() => settledAssignmentRefreshHeld);
        await replacementAdmitted;
        expect(await readWaitingRun()).toMatchObject({ run: { startWaitReason: null } });
        expect(capacityPhases()).toEqual([
          expect.objectContaining({ status: 'started', activeRuns: budget }),
          expect.objectContaining({ status: 'completed', activeRuns: budget }),
        ]);
        holdSettledAssignmentRefresh = false;
        for (const release of releaseSettledAssignmentRefreshes) release();
        // Accepted graph rows precede actual process admission. Observe the
        // replacement at the native boundary before closing this fixture.
        await waitForCondition(() => activeStartingSockets.size === budget);
        if (budget === DEFAULT_AUTOMATION_V3_MAX_ACTIVE_RUNS_PER_MACHINE) {
          projectedBudget = 2;
          await worker.refreshAssignments();
          expect(startingSockets.length).toBeGreaterThanOrEqual(budget);
          expect(activeStartingSockets.size).toBe(budget);
          expect([...activeStartingSockets].every(socket => socket.connected)).toBe(true);
        }
      } else {
        worker.stop();
        await waitForCondition(() => coordinationErrors.some(entry => entry.runId === ids[waiterIndex]));
        expect(coordinationErrors.find(entry => entry.runId === ids[waiterIndex])?.error).toMatchObject({ name: 'AbortError' });
        starts[0]!();
        expect(stores[waiterIndex]!.rows()).toHaveLength(1);
      }
    } finally {
      worker.stop();
      await replacementObservation?.dispose();
      holdSettledAssignmentRefresh = false;
      for (const release of releaseSettledAssignmentRefreshes) release();
      for (const release of starts) release();
    }
  });

  it('gives the place of a Run that waits for a person to the next Run and takes one again when the person answers', async () => {
    const phaseLog = vi.spyOn(logger, 'infoFile').mockImplementation(() => {});
    const now = Date.now();
    const directory = realpathSync(process.cwd());
    process.env.HAPPIER_SERVER_URL = 'https://api.example.test';
    process.env.HAPPIER_WEBAPP_URL = 'https://app.example.test';
    process.env.HAPPIER_HOME_DIR = join(os.tmpdir(), `happier-waiting-capacity-${now}-${Math.random()}`);
    reloadCapacityConfiguration();
    const machineId = 'machine-1';
    const accountId = 'account-1';
    const credentials = { token: 'token', encryption: null };
    // Four Runs ask before their Agent step, one writes into an open Session, the others start an Agent at once.
    const kinds = [...Array.from({ length: 4 }, () => 'asks' as const), ...Array.from({ length: 4 }, () => 'starts' as const), 'writes' as const,
      'starts' as const, 'starts' as const];
    const scheduled = 7;
    const writer = 8;
    const ids = kinds.map((_, index) => `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`);
    const accepted = await Promise.all(kinds.map(async (kind, index) => {
      const result = await materializeWorkflowAcceptedSnapshotV1({
        definition: { version: 1, defaults: {
          agentTarget: { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } },
          conversation: kind === 'writes' ? { kind: 'existing_session', sessionId: 'destination', machineId } : { kind: 'fresh' },
        }, blocks: [
          ...(kind === 'asks' ? [{ kind: 'action' as const, id: 'ask', actionId: 'machines.list', input: {} }] : []),
          { kind: 'step', id: 'write', document: { text: 'Write', references: [], attachments: [] } },
        ] },
        context: { source: { kind: 'automation', automationId: `automation-${index}` }, inputs: {}, machineId,
          executionTarget: { kind: 'session' },
          workspaceTarget: { project: { machineId, directory, checkoutRootPath: directory } },
          origin: { kind: 'direct', authenticatedStarterV1: { requestRef: ids[index]!, requester: { serverId: 'srv_home', accountId } } },
          authorization: { principal: { kind: 'host' } } },
        admission: { kind: 'user' }, effects: { resolveTargetAvailability: async () => true,
          readActionContract: async id => freezeWorkflowActionContractV1(actionSpecToActionDefinitionV1(getActionSpec(ActionIdSchema.parse(id)))) },
      });
      if (!result.ok) throw new Error(JSON.stringify(result.error));
      return serializeWorkflowStoredContentEnvelopeV1(sealWorkflowAcceptedSnapshotStoredEnvelopeV1({
        mode: 'plain', binding: { v: 1, purpose: 'accepted_snapshot', accountId, runId: ids[index]! }, acceptedSnapshot: result.snapshot,
      }));
    }));
    const stores = ids.map((id, index) => createWorkflowRunStorageTestkit({ runId: id, machineId,
      origin: { kind: 'automation', automationId: `automation-${index}` }, acceptedEnvelope: accepted[index], state: 'claimed',
      keyCensus: { ...createPlainWorkflowRunKeyCensusFixture({ runId: id, accountId }), ownerAccountCurrentness: V3_CLAIM_CURRENTNESS } }));
    const waitsForPerson = (index: number) => stores[index]!.rows().some(row => row.index.lifecycle === 'waiting_for_approval');
    const destination = createSessionRecordFixture({ id: 'destination', active: true, encryptionMode: 'plain', machineId,
      metadata: JSON.stringify({ machineId, path: directory, claudeSessionId: 'native-session',
        runtimeDescriptorV1: { v: 1, agentId: 'claude', agent: {} } }) });
    // Home hands out its queued Runs in order.
    const queued: number[] = [];
    let scheduleDueAt = now + 60_000;
    mockGet.mockImplementation(async (url: string) => {
      if (url.endsWith('/v1/account/encryption/currentness')) return {
        status: 200, data: createAccountCurrentnessResponse(V3_CLAIM_CURRENTNESS, now) };
      if (url.endsWith('/v2/account/settings')) return { status: 200, data: { content: { t: 'plain', v: {} }, version: 1 } };
      if (url.endsWith(`${CONNECTED_ACCOUNT_CATALOG_ROWS_ROUTE_V1}/purposes`)) return {
        status: 200, data: ConnectedAccountCatalogRowReadResponseV1Schema.parse({ status: 'present', revision: 1,
          content: { t: 'plain', v: emptyConnectedAccountCatalogRecordV1('purposes') } }) };
      if (url.endsWith('/v2/sessions/destination')) return { status: 200, data: { session: destination } };
      if (url.endsWith(`/v1/machines/${machineId}`)) return { status: 200,
        data: { machine: { ...createAvailableSessionSpawnMachineSnapshot(machineId), storageMode: 'plain' } } };
      if (url.endsWith('/v1/account/encryption')) return { status: 200, data: { mode: 'plain', updatedAt: now } };
      return { data: { assignments: [{ machineId, automationId: `automation-${scheduled}`, nextClaimAt: scheduleDueAt,
        executionRecipeVersion: 2 }], settings: { maxActiveRunsPerMachine: 4 } } };
    });
    mockPost.mockImplementation(async (url: string, body: { tags?: string[] }) => {
      if (url.endsWith('/v2/sessions/lookup-by-tags')) {
        return { status: 200, data: { sessions: body.tags?.includes('destination') ? [destination] : [] } };
      }
      if (!url.endsWith('/v3/automations/runs/claim')) return { data: { ok: true } };
      const index = queued.shift();
      if (index === scheduled) scheduleDueAt = now + 60_000;
      return { data: index === undefined ? { run: null, automation: null, accountCurrentness: null } : {
        run: { id: ids[index], automationId: `automation-${index}`, leaseExpiresAt: Date.now() + 30_000, attempt: 1, revision: stores[index]!.run().revision, recipeKind: 'workflow-v2',
          triggerId: null, triggerRetired: false, cause: { kind: 'manual', invokedAt: now },
          executionInputEnvelope: '{}', automationEvidenceEnvelope: null, workflowAcceptedSnapshotEnvelope: accepted[index] },
        automation: { id: `automation-${index}`, name: 'Capacity', enabled: true }, accountCurrentness: V3_CLAIM_CURRENTNESS,
      } };
    });
    const starts: Array<() => void> = [];
    freshSpawnBoundary.mockImplementation(async () => {
      await new Promise<void>(resolve => { starts.push(resolve); });
      throw new Error('start_boundary_stopped');
    });
    const writes: string[] = [];
    const answers = ids.map(() => createDeferred<void>());
    const asked: number[] = [];
    const coordinators = stores.map((storage, index) => {
      const host = createAdmittedWorkflowSessionHost({ credentials, serverId: 'server-1', machineId, workDepth: 0, originRunId: ids[index]!,
        machineAdmissionTransport: async () => { throw new Error('unexpected_message_admission'); } });
      const asks = createActionExecutor({ ...createUnavailableActionTransportDeps(),
        readApprovalProfile: id => bindApprovalProfileV1([{ id: 'ask-list', access: 'owner', revision: { headerVersion: 1, bodyVersion: 1 },
          profile: ApprovalProfileV1Schema.parse({ id: 'ask-list', name: 'Ask before listing',
            actions: { 'machines.list': { approvalRequiredSurfaces: ['agent'] } } }) }], id),
        approvalsCreate: async () => ({ artifactId: `approval-${index}` }),
        approvalsGet: async () => null });
      return createProductionWorkflowRunCoordinator({
      token: 'token', accountId, machineId, storage,
      resolveControllerContext: async () => ({ surface: 'cli', authority: 'account_automation', callerPermissionMode: 'yolo' }),
      resolveAccountEncryption: async () => ({ kind: 'available', witness: V3_CLAIM_CURRENTNESS }),
      isAcceptedAuthorizationCurrent: async () => true,
      workspaceScm: { realizeWorktree: async () => { throw new Error('unexpected_worktree'); },
        inspectLocation: async () => null, verifyRecordedWorkspace: async () => 'available' },
      execution: { credentials, serverId: 'server-1',
        sessionStartup: host.sessionStartup,
        machineAdmissionTransport: async () => { throw new Error('unexpected_message_admission'); },
        resolveExistingSessionConversation: async () => ({ sessionId: 'destination', machineId, directory }),
        sessionInput: { enqueue: async request => ({ status: 'accepted', localId: deriveWorkflowSessionInputLocalIdV2(request.workflow) }),
          observe: async ({ sessionId, localId }) => { writes.push(ids[index]!);
            return { ok: true, sessionId, localId, result: { kind: 'final_text', text: 'Written' } }; } },
        detachedRun: { actionExecutor: { execute: async () => { throw new Error('unexpected_detached'); } },
          buildActionContext: () => ({ surface: 'cli', authority: 'account_automation' }) },
        action: {
          ...host.action,
          executor: { ...host.action.executor, prepare: (actionId, input, context, options) => actionId === 'machines.list'
            ? asks.prepare(actionId, input, { ...context, approvalProfileId: 'ask-list', serverId: 'server-1', serverIdentityId: 'srv_home', runtimeAccountId: accountId }, options)
            : host.action.executor.prepare(actionId, input, context, options) },
          // The person's answer is the system boundary; the approved listing then settles the step.
          observeApproval: async ({ signal }) => {
            asked.push(index);
            await Promise.race([answers[index]!.promise, new Promise((_, reject) => {
              signal.addEventListener('abort', () => reject(signal.reason), { once: true });
            })]);
            return { ok: true, result: { items: [] } };
          },
        },
      },
      });
    });
    const results: Array<Readonly<{ index: number; result?: unknown; error?: string }>> = [];
    const startWorker = () => startCapacityAutomationWorker({ token: 'token', credentials, machineId,
      coordinateWorkflowRun: async claim => {
        const index = ids.indexOf(claim.runId);
        try {
          const result = await coordinators[index]!(claim);
          results.push({ index, result });
          return result;
        } catch (error) { results.push({ index, error: String(error) }); throw error; }
      },
    });
    let worker = startWorker();
    const push = (...indexes: number[]) => {
      queued.push(...indexes);
      for (const index of indexes) worker.handleServerUpdate({ id: `wake-${index}`, seq: index + 1, createdAt: now, body: { t: 'automation-run-updated',
        runId: ids[index]!, automationId: `automation-${index}`, state: 'queued', scheduledAt: now, startedAt: null,
        finishedAt: null, updatedAt: now, machineId: null, targetMachineId: machineId } } satisfies Update);
    };
    const state = () => JSON.stringify({ queued, starts: starts.length, writes, results,
      rows: stores.map(store => store.rows().map(row => row.index.lifecycle)) });
    const settles = (check: () => boolean) => waitForCondition(check, 8_000).catch(() => { throw new Error(state()); });
    try {
      await worker.refreshAssignments();
      push(0, 1, 2, 3);
      await settles(() => [0, 1, 2, 3].every(waitsForPerson));
      push(4);
      await settles(() => starts.length === 1);
      queued.push(scheduled);
      scheduleDueAt = Date.now() + 20;
      await worker.refreshAssignments();
      await settles(() => starts.length === 2);
      // The four places are the working Runs' now, and a write into an open Session still goes beside them.
      push(5, 6);
      await settles(() => starts.length === 4);
      push(writer);
      await settles(() => writes.length === 1);

      // The answered Run waits for a free place before its Agent starts, as a new Run does.
      answers[0]!.resolve();
      const capacityPhases = () => phaseLog.mock.calls.flatMap(([, event]) =>
        event && typeof event === 'object' && 'runId' in event && event.runId === ids[0]
          && 'phase' in event && event.phase === 'machine_start_capacity' && 'status' in event ? [event.status] : []);
      await settles(() => capacityPhases().length === 3);
      expect(capacityPhases()).toEqual(['started', 'completed', 'started']);
      expect(starts).toHaveLength(4);
      starts[0]!();
      await settles(() => starts.length === 5);
      expect(capacityPhases()).toEqual(['started', 'completed', 'started', 'completed']);
      expect([1, 2, 3].every(waitsForPerson)).toBe(true);

      // A restarted daemon takes the waiting Runs over; they hold no place there either.
      worker.stop();
      await settles(() => [1, 2, 3].every(index => results.some(entry => entry.index === index)));
      worker = startWorker();
      await worker.refreshAssignments();
      asked.length = 0;
      push(1, 2, 3);
      await settles(() => [1, 2, 3].every(index => asked.includes(index)));
      const startedBefore = starts.length;
      push(9, 10);
      await settles(() => starts.length === startedBefore + 2);
    } finally {
      worker.stop();
      for (const answer of answers) answer.resolve();
      for (const release of starts) release();
    }
  });

  it('claims a requester-scoped Workflow Run that arrives while an installed-account empty claim is in flight', async () => {
    const now = Date.now();
    const machineId = 'machine-empty-claim-requester-overlap';
    const triggerId = 'trigger-overlap-1';
    const automationId = 'automation-overlap-1';
    const runId = '00000000-0000-4000-8000-000000000099';
    process.env.HAPPIER_HOME_DIR = join(os.tmpdir(), `happier-aw-overlap-${now}-${Math.random()}`);
    reloadCapacityConfiguration();
    const { configuration } = await import('@/configuration');
    const attribution = {
      serverId: configuration.activeServerId, accountId: 'guest',
      machineId, installationId: 'installation-overlap',
    };
    const homeId = 'srv_overlap_home';
    mockGet.mockImplementation(async (url: string) => ({
      status: 200,
      data: url.endsWith('/profile') ? { id: 'guest' }
        : url.endsWith('/currentness') ? createAccountCurrentnessResponse(V3_CLAIM_CURRENTNESS, now)
        : { assignments: [], settings: DEFAULT_WORKER_SETTINGS },
    }));
    const emptyClaim = { run: null, automation: null, accountCurrentness: null };
    const installedClaimStarted = createDeferred<void>();
    const releaseInstalledClaim = createDeferred<void>();
    let guestClaimCount = 0;
    let holdInstalledClaim = false;
    mockPost.mockImplementation(async (url: string, body: { scope?: string }, options: { headers: { Authorization: string } }) => {
      if (url.endsWith('/workflow-storage')) return { data: { runs: [] } };
      if (url.endsWith('/runs/claim') && holdInstalledClaim
        && options.headers.Authorization === 'Bearer custodian-token') {
        installedClaimStarted.resolve();
        await releaseInstalledClaim.promise;
        return { data: emptyClaim };
      }
      if (url.endsWith('/runs/claim') && body.scope === 'workflow' && options.headers.Authorization === 'Bearer guest-token') {
        guestClaimCount += 1;
        return { data: emptyClaim };
      }
      return { data: emptyClaim };
    });

    // A saved trigger: its requester's credentials are here before the worker and the Run.
    await retainWorkflowRequesterCredentials({
      scopeId: triggerId, happyHomeDir: configuration.happyHomeDir,
      attribution, credentials: { token: 'guest-token', encryption: null },
      homeServerIdentityId: homeId,
      machineAdmission: {
        actorAccountId: 'guest', custodianAccountId: 'custodian', role: 'manage', encryptionMode: 'plain',
      },
    });
    const worker = startCapacityAutomationWorker({
      machineId,
      token: 'custodian-token',
      credentials: { token: 'custodian-token', encryption: null },
      requesterHomeServerIdentityId: homeId,
      requesterWorkAttributionV1: { ...attribution, accountId: 'custodian' },
    });
    try {
      // Startup looks for work for both Accounts once and then settles.
      await expect.poll(() => guestClaimCount, { timeout: 5_000 }).toBeGreaterThan(0);
      await pauseForHttp(250);
      const settledGuestClaims = guestClaimCount;
      holdInstalledClaim = true;

      // Trigger an installed-account claim that stays in flight and returns empty.
      worker.handleServerUpdate({
        id: 'evt-installed-queued', seq: 1, createdAt: now,
        body: {
          t: 'automation-run-updated', runId: 'installed-empty-run', automationId: null,
          state: 'queued', scheduledAt: now, startedAt: null, finishedAt: null, updatedAt: now,
          machineId: null, targetMachineId: machineId,
        },
      } satisfies Update);
      await installedClaimStarted.promise;

      // While the installed-account empty claim is in flight, a requester-scoped
      // Workflow Run arrives and its 0ms claim timer fires into claimInFlight.
      worker.handleServerUpdate({
        id: 'evt-guest-queued', seq: 2, createdAt: now,
        body: {
          t: 'automation-run-updated', runId, automationId,
          requesterScope: { kind: 'workflow_trigger', id: triggerId },
          state: 'queued', scheduledAt: now, startedAt: null, finishedAt: null, updatedAt: now,
          machineId: null, targetMachineId: machineId,
        },
      } satisfies Update);
      await pauseForHttp(25);

      // Release the installed-account empty claim. The worker must NOT drop the
      // due requester wake via futureOnly emptyClaim rescheduling.
      releaseInstalledClaim.resolve();
      await expect.poll(() => guestClaimCount, { timeout: 5_000 }).toBe(settledGuestClaims + 1);
    } finally {
      releaseInstalledClaim.resolve();
      await worker.stop();
    }
  });

});
