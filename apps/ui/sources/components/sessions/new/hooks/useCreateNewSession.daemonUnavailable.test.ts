import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import 'fake-indexeddb/auto';
import { createAuthoringMemoryHttpBoundary } from '@/dev/testkit/mocks/authoringMemoryHttp';
import React from 'react';
import { createNewSessionPromptStore } from '@/components/sessions/new/hooks/screenModel/newSessionPromptStore';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, onTestFailed, onTestFinished, vi } from 'vitest';
import { act } from 'react-test-renderer';
import type { PermissionMode, ModelMode } from '@/sync/domains/permissions/permissionTypes';
import type { Settings } from '@/sync/domains/settings/settings';
import type { UseMachineEnvPresenceResult } from '@/hooks/machine/useMachineEnvPresence';
import { SessionSpawnNewInputV2Schema, type SessionSpawnNewActionAuthoringInputV2, type SessionSpawnNewInputV2} from '@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2';
import { type AccountEncryptionCurrentnessResponse} from '@happier-dev/protocol/account/encryptionMode';
import { projectSessionSpawnNewActionResultV1, type SessionSpawnNewResultV1 } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';
import { RPC_ERROR_CODES, RPC_METHODS, SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc';
import { BUNDLED_AGENT_CONTRIBUTION_IDENTITIES } from '@happier-dev/agents/agent-ids';
import { createDeferred, createPlainAccountEncryptionCurrentnessFixture, flushHookEffects, renderHook, renderScreen, standardCleanup } from '@/dev/testkit';
import { createExistingSessionDirectoryPreflightResult, createPlainSessionCurrentProjectionRecordFixture, createSessionFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { createEmptyAccountBootstrapHttpResponse } from '@/dev/testkit/fixtures/accountBootstrapHttpBoundary';
import { createUnservedHttpReadLedger } from '@/dev/testkit/harness/unservedHttpReads';
import { createMachineFixture, createMachineReadBatchResponseFixture, createPlainMachineRowFixture } from '@/dev/testkit/fixtures/machineFixtures';
import { createSessionListSourceFixture, createSessionReadBatchFetchBoundary } from '@/dev/testkit/harness/sessionReadBatchHttpBoundary';
import { MachineAccessGrantsListResponseV1Schema } from '@happier-dev/protocol/machines/machineAccessV1';
import { PENDING_INPUT_PROTOCOL_VERSION_V4 } from '@happier-dev/protocol/clientCompatibility/primitives';
import { DEFAULT_SESSION_CAPABILITIES } from '@happier-dev/protocol/features/payload/capabilities/sessionCapabilities';
import { createTextModuleMock } from '@/dev/testkit/mocks/text';
import { createModalModuleMock } from '@/dev/testkit/mocks/modal';
import { serveActionHomes } from '@/dev/testkit/harness/actionHomesHttpHarness';
import { createSocketIoBoundaryStub } from '@/dev/testkit/mocks/socketIo';
import { installLocalStorageMock } from '@/auth/storage/tokenStorage.web.testHelpers';

import type { SavedSecretReferenceResolution } from '@/sync/store/settings/savedSecretCatalogSnapshot';

import { installNewSessionScreenModelCommonModuleMocks, selectNewSessionTestHome } from './newSessionScreenModelTestHelpers';

/** No Saved Secret is bound in these daemon-availability cases, so every ref resolves as deleted. */
const resolveSavedSecretReference = (ref: string): SavedSecretReferenceResolution => ({
  ref,
  kind: 'personal',
  status: 'deleted',
  entry: null,
  secret: null,
  revision: null,
  fingerprint: null,
});


(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const unservedReads = createUnservedHttpReadLedger();

const socketRpcBoundary = vi.hoisted(() => ({
  respond: null as ((method: string, input: unknown) => Promise<unknown>) | null,
  cipher: null as import('@/sync/encryption/machineEncryption').MachineEncryption | null,
}));
vi.mock('socket.io-client', () => ({ io: () => {
  const boundary = createSocketIoBoundaryStub();
  boundary.socket.emitWithAck.mockImplementation(async (event, payload) => {
    if (event !== 'rpc-call') return { v: 1, ok: true, admittedSessionIds: [] };
    if (!payload || typeof payload !== 'object' || !('method' in payload) || typeof payload.method !== 'string') throw new Error('Invalid test RPC payload');
    if (!socketRpcBoundary.respond) throw new Error('Test RPC boundary is not prepared');
    const raw = 'params' in payload ? payload.params : undefined;
    const encrypted = typeof raw === 'string' && socketRpcBoundary.cipher !== null;
    const { socketRpcCodec } = await import('@happier-dev/sync-client');
    const content = encrypted ? { mode: 'e2ee' as const, cipher: socketRpcBoundary.cipher! } : { mode: 'plain' as const };
    const method = payload.method.slice(payload.method.indexOf(':') + 1);
    const decoded = await socketRpcCodec.decodeRequestParams(content, raw, payload.method).catch(async error => {
      if (!encrypted) throw error;
      const opened: unknown = await socketRpcBoundary.cipher!.decryptRaw(raw);
      const sealedMethod = opened && typeof opened === 'object' && 'm' in opened ? opened.m : null;
      throw new Error(`Synthetic RPC binding mismatch: carrier=${payload.method}, sealed=${String(sealedMethod)}`, { cause: error });
    });
    const result = await socketRpcBoundary.respond(method, decoded.params);
    return { ok: true, result: await socketRpcCodec.encodeResponse(content, result, decoded.callId) };
  });
  return boundary.socket;
} }));

const syncSingletonBridge = vi.hoisted(() => ({
  current: null as typeof import('@/sync/sync').sync | null,
}));
vi.mock('@/sync/runtime/getSyncSingleton', () => ({
  getSyncSingleton: () => {
    if (!syncSingletonBridge.current) throw new Error('Test Sync singleton is not loaded');
    return syncSingletonBridge.current;
  },
}));

function spawnSuccess(sessionId: string): Extract<SessionSpawnNewResultV1, { type: 'success' }> {
  return {
    type: 'success',
    disposition: 'created',
    sessionId,
    executionTarget: { serverId: 'server-a', machineId: 'm1' },
    organizationPlacement: { folderId: null, tagIds: [] },
    initialInput: { status: 'accepted', localId: `input-${sessionId}` },
  };
}

function readDraftComposerText(snapshot: import('@/sync/ops/sessionDrafts/sessionDraftRepository').SessionDraftSnapshot | null) {
  if (!snapshot) return undefined;
  if (!('composer' in snapshot.document)) throw new Error('Expected a composer draft');
  return snapshot.document.composer.text.value;
}

async function expectSubmittedDraftRetired(scope: import('@/sync/domains/scope/serverAccountScope').ServerAccountScope, draftId: string) {
  const { getSessionDraftSnapshot, listNewSessionDraftProjections } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
  expect(listNewSessionDraftProjections(scope).map(draft => draft.draftId)).not.toContain(draftId);
  const retained = getSessionDraftSnapshot(scope, { kind: 'newSession', draftId });
  // Local supplements may retain an unmaterialized scratch document after clearing.
  if (!retained) return;
  expect(retained.materialized).toBe(false);
  if (retained.document.target.kind !== 'newSession') throw new Error('Expected New Session draft');
  expect(retained.document.target.authoring).toEqual({});
  expect(readDraftComposerText(retained)).toBe('');
  if (!('composer' in retained.document)) throw new Error('Expected draft composer');
  expect(retained.document.composer.mentions.value).toEqual([]);
  expect(retained.document.composer.attachments.value).toEqual([]);
  expect(retained.localSupplement.launchUserAttemptId).toBeUndefined();
  expect(retained.localSupplement.launchCurrentnessCapture).toBeUndefined();
}

async function createHarness() {
  let machineRow = createPlainMachineRowFixture({ id: 'm1', accountId: 'account-a' });
  let serveMachineInventory = false;
  const additionalBoundary = {
    http: null as ((url: URL, init?: RequestInit) => Promise<Response | null>) | null,
    accountHttp: null as ((url: URL, init?: RequestInit) => Promise<Response | null>) | null,
    rpc: null as ((method: string, input: unknown) => Promise<unknown | undefined>) | null,
  };
  const plainCurrentness = createPlainAccountEncryptionCurrentnessFixture();
  const todoKv = {
    currentness: plainCurrentness as AccountEncryptionCurrentnessResponse,
    items: new Map<string, { key: string; value: string; version: number }>(),
    failWrite: false,
    conflictOnce: false,
    writes: [] as Array<{ key: string; value: string | null; version: number }>,
  };
  const modalAlertSpy = vi.fn<typeof import('@/modal').Modal.alert>();
  const sessionSpawnNewActionBoundarySpy = vi.fn(async (_input: SessionSpawnNewInputV2): Promise<SessionSpawnNewResultV1> => ({
    type: 'error',
      code: 'machine_offline',
      retryable: true,
  }));
  installNewSessionScreenModelCommonModuleMocks({
    text: () =>
      createTextModuleMock({
        translate: (key: string, params?: Record<string, unknown>) => {
          if (key === 'status.lastSeen') return `status.lastSeen:${String(params?.time ?? '')}`;
          if (key === 'time.minutesAgo') return `time.minutesAgo:${String(params?.count ?? '')}`;
          if (key === 'time.hoursAgo') return `time.hoursAgo:${String(params?.count ?? '')}`;
          if (key === 'errors.errorWithCode') return `${key}:${String(params?.code ?? '')}:${String(params?.message ?? '')}`;
          if (key === 'session.startFailure.requestId') return `${key}:${String(params?.id ?? '')}`;
          return key;
        },
      }),
    modal: async () => createModalModuleMock({ spies: { alert: modalAlertSpy } }).module,
  });
  vi.doUnmock('@/sync/domains/state/storage');
  vi.doUnmock('@/sync/domains/state/persistence');
  await selectNewSessionTestHome();
  const { storage } = await import('@/sync/domains/state/storageStore');
  storage.getState().activateProfileScope({ serverId: 'server-a', accountId: 'account-a' });
  storage.getState().activateSettingsScope({ serverId: 'server-a', accountId: 'account-a' });
  storage.getState().applySettings(storage.getState().settings, 1);
  storage.getState().applyMachines([createMachineFixture({ id: 'm1' })], true, { sourceServerId: 'server-a' });
  vi.spyOn(storage.getState(), 'upsertPendingMessage');
  vi.spyOn(storage.getState(), 'markSessionOptimisticThinking');




  // Keep Action dispatch and local launch custody real; replace only daemon transport.
  const { apiSocket } = await import('@/sync/api/session/apiSocket');
  const respondMachineRpc = async (method: string, input: unknown) => {
    const additional = await additionalBoundary.rpc?.(method, input);
    if (additional !== undefined) return additional;
    if (method === RPC_METHODS.DAEMON_SESSION_CREATION_DIRECTORY_PREFLIGHT) return createExistingSessionDirectoryPreflightResult(input);
    if (method === RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE) {
      return { protocolVersion: 1, projection: { v: 2, generation: 1, familiesById: {}, agentsById: {
        codex: { id: 'codex', title: 'Codex', identity: BUNDLED_AGENT_CONTRIBUTION_IDENTITIES.codex },
        claude: { id: 'claude', title: 'Claude', identity: BUNDLED_AGENT_CONTRIBUTION_IDENTITIES.claude },
      } } };
    }
    if (method === RPC_METHODS.CAPABILITIES_INVOKE) {
      return { protocolVersion: 1, ok: true, result: { source: 'static', configOptions: [
        { id: 'codexBackendMode', name: 'Runtime', type: 'select', options: [{ name: 'App server', value: 'appServer' }] },
      ] } };
    }
    if (method !== RPC_METHODS.SESSION_SPAWN_NEW) return { errorCode: RPC_ERROR_CODES.METHOD_NOT_FOUND, error: 'Method not found' };
    return await sessionSpawnNewActionBoundarySpy(SessionSpawnNewInputV2Schema.parse(input));
  };
  socketRpcBoundary.respond = respondMachineRpc;
  const machineRpcSpy = vi.spyOn(apiSocket, 'machineRPC').mockImplementation(async (_machineId, method, input, options) => {
    options?.onIssued?.();
    return await respondMachineRpc(method, input);
  });
  const { sync } = await import('@/sync/syncEngine');
  syncSingletonBridge.current = sync;
  const { InjectedAuthProvider } = await import('@/auth/context/AuthContext');
  let authProjection: Awaited<ReturnType<typeof renderScreen>> | null = null;
  const authoringMemoryHttp = createAuthoringMemoryHttpBoundary();
  const { createAccountKvHttpFixture } = await import('@/dev/testkit/fixtures/accountKvHttpFixture');
  const todoKvHttp = createAccountKvHttpFixture({ rows: todoKv.items });
  const { setRuntimeFetch } = await import('@/utils/system/runtimeFetch');
  const fetchBoundary = createSessionReadBatchFetchBoundary(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const memory = await authoringMemoryHttp.handle(input, init);
    if (memory) return memory;
    const url = String(input instanceof Request ? input.url : input);
    const additional = await additionalBoundary.http?.(new URL(url), init);
    if (additional) return additional;
    const account = await additionalBoundary.accountHttp?.(new URL(url), init);
    if (account) return account;
    if (serveMachineInventory && new URL(url).pathname === '/v1/machines') return Response.json([machineRow]);
    if (url.endsWith('/v1/kv') && init?.method === 'POST') {
      const { mutations } = JSON.parse(String(init.body)) as { mutations: typeof todoKv.writes };
      todoKv.writes.push(...mutations);
      if (todoKv.failWrite) return Response.json({ error: 'task link unavailable' }, { status: 400 });
      if (todoKv.conflictOnce) {
        todoKv.conflictOnce = false;
        const row = todoKv.items.get(mutations[0]!.key)!;
        const { decodeBase64StoredJsonContentEnvelope, encodeBase64StoredJsonContentEnvelope } = await import('@/sync/encryption/base64StoredJsonContent');
        const envelope = decodeBase64StoredJsonContentEnvelope(row.value);
        if (envelope?.t !== 'plain') throw new Error('Plain conflict fixture expected');
        const item = envelope.v as Record<string, unknown>;
        row.value = encodeBase64StoredJsonContentEnvelope({ t: 'plain', v: { ...item, linkedSessions: { ...(item.linkedSessions as object), concurrent: { title: 'Another session', linkedAt: 2 } } } });
        row.version += 1;
      }
    }
    const kvResponse = await todoKvHttp.handleFetch(input, init);
    if (kvResponse) return kvResponse;
    // These retained-KV cases exercise the historical Home fallback added in
    // 5569e99312f; only Fastify's unknown-route response selects that reader.
    if (new URL(url).pathname.startsWith('/v1/tasks/')) return Response.json({
      statusCode: 404, error: 'Not Found', message: `Route GET:${new URL(url).pathname} not found`,
    }, { status: 404 });
    const bootstrap = createEmptyAccountBootstrapHttpResponse(new URL(url).pathname, init);
    if (bootstrap) return bootstrap;
    if (url.endsWith('/v1/account/encryption/currentness')) return Response.json(todoKv.currentness);
    if (url.endsWith('/v1/account/encryption')) return Response.json({ mode: todoKv.currentness.mode, updatedAt: 1 });
    if (url.endsWith('/v2/account/settings')) return Response.json(todoKv.currentness.mode === 'e2ee'
      ? { content: null, version: 0 } : { content: { t: 'plain', v: {} }, version: 1 });
    if (new URL(url).pathname === '/v1/machines/read-batch' && init?.method === 'POST') {
      return createMachineReadBatchResponseFixture(init.body, id => id === 'm1' ? machineRow : createPlainMachineRowFixture({ id, accountId: 'account-a' }));
    }
    const machinePath = new URL(url).pathname;
    const machineId = machinePath.match(/^\/v1\/machines\/([^/]+)(?:\/access)?$/)?.[1];
    if (machineId && !machinePath.endsWith('/access')) return Response.json({ machine: machineId === 'm1' ? machineRow : createPlainMachineRowFixture({ id: machineId, accountId: 'account-a' }) });
    // Session creation reads current Machine custody through the real HTTP owner.
    if (machineId && machinePath.endsWith('/access')) return Response.json(MachineAccessGrantsListResponseV1Schema.parse({
      machineId, custodian: { accountId: 'account-a', displayName: 'Test Account' },
      access: { custodian: { accountId: 'account-a', displayName: 'Test Account' }, role: 'manage', resourceMode: 'plain', accessState: 'ready' },
      canManage: true, grants: [], ownDirectGrant: false, ownAccessSources: [],
    }));
    if (/^\/v1\/sessions\/[^/]+\/messages$/.test(new URL(url).pathname)) {
      return Response.json({ messages: [], hasMore: false });
    }
    const sessionId = new URL(url).pathname.match(/^\/v2\/sessions\/([^/]+)$/)?.[1];
    if (sessionId) {
      const session = storage.getState().sessions[decodeURIComponent(sessionId)];
      if (!session) return Response.json({ error: 'unavailable' }, { status: 503 });
      return Response.json({ session: {
        id: session.id, seq: session.seq, createdAt: session.createdAt, updatedAt: session.updatedAt,
        active: session.active, activeAt: session.activeAt, encryptionMode: session.encryptionMode,
        dataEncryptionKey: null, metadataLayoutVersion: 0, metadataVersion: session.metadataVersion,
        metadata: JSON.stringify(session.metadata), agentStateVersion: session.agentStateVersion,
        agentState: session.agentState === null ? null : JSON.stringify(session.agentState), share: null,
      } });
    }
    if (url.endsWith('/health') || url.endsWith('/v1/auth/ping')) return Response.json({ ok: true });
    return unservedReads.refuse(init?.method ?? 'GET', url);
  });
  const token = `header.${Buffer.from(JSON.stringify({ sub: 'account-a' })).toString('base64url')}.signature`;
  vi.spyOn(sync, 'sendMessage');
  await import('@/sync/ops/actions/defaultActionExecutor');

  const { useCreateNewSession: useCreateNewSessionOwner } = await import('./useCreateNewSession');
  const useCreateNewSession: typeof useCreateNewSessionOwner = (params) => useCreateNewSessionOwner({
    ...params,
    draftScope: params.draftScope ?? { serverId: 'server-a', accountId: 'account-a' },
  });
  const initialStore = storage.getState();
  return {
    async reset(currentAccount = false, e2ee = false, originAtBirth = false) {
      await authProjection?.unmount();
      authProjection = null;
      todoKv.currentness = plainCurrentness;
      todoKv.items.clear();
      todoKv.failWrite = false;
      todoKv.conflictOnce = false;
      todoKv.writes = [];
      additionalBoundary.http = null;
      additionalBoundary.accountHttp = null;
      additionalBoundary.rpc = null;
      modalAlertSpy.mockClear();
      machineRpcSpy.mockClear();
      sessionSpawnNewActionBoundarySpy.mockReset().mockResolvedValue({ type: 'error', code: 'machine_offline', retryable: true });
      storage.setState({ ...initialStore, sessions: {}, sessionPending: {} });
      const { actionOperationStore } = await import('@/sync/domains/actionOperations/actionOperationStore');
      actionOperationStore.reset();
      authoringMemoryHttp.reset();
      setRuntimeFetch(fetchBoundary);
      vi.stubGlobal('fetch', fetchBoundary);
      await selectNewSessionTestHome();
      // The package harness clears browser storage before each test. Restore
      // credentials through its real owner before Account-scoped Action reads.
      const { TokenStorage } = await import('@/auth/storage/tokenStorage');
      const { getActiveServerSnapshot } = await import('@/sync/domains/server/serverRuntime');
      const accountToken = currentAccount
        ? (await import('@/dev/testkit/harness/homeGovernanceHarness')).createAccountTokenForTests('account-a', { currentAccount: true })
        : token;
      const secret = new Uint8Array(32).fill(17);
      const machine = createMachineFixture({ id: 'm1', ...(originAtBirth ? {
        operationProtocolCapabilities: { sessionSpawnAuthoringOrigin: { protocolVersions: [1] } },
        operationProtocolCapabilitiesRevision: 1,
      } : {}) });
      machineRow = createPlainMachineRowFixture({ id: 'm1', accountId: 'account-a', machine });
      serveMachineInventory = e2ee;
      socketRpcBoundary.cipher = null;
      if (e2ee) {
        const { Encryption } = await import('@/sync/encryption/encryption');
        const { createMachineDataEncryptionKeyV1 } = await import('@happier-dev/protocol/machines/machineStoredContent');
        const { encodeBase64 } = await import('@/encryption/base64');
        const writer = await Encryption.create(secret);
        const key = createMachineDataEncryptionKeyV1({ material: { type: 'legacy', secret },
          randomBytes: length => new Uint8Array(length).fill(5) });
        await writer.initializeMachines(new Map([['m1', key.encryptionKey]]));
        const cipher = writer.getMachineEncryption('m1');
        if (!cipher) throw new Error('Expected encrypted Machine boundary cipher');
        socketRpcBoundary.cipher = cipher;
        machineRow = { ...machineRow, metadata: await cipher.encryptMetadata(machine.metadata!),
          dataEncryptionKey: encodeBase64(key.dataEncryptionKey),
          access: {
            custodian: { accountId: 'account-a', displayName: 'Test Account' },
            role: 'manage', resourceMode: 'e2ee', accessState: 'ready',
          } };
      }
      if (e2ee) todoKv.currentness = (await import('@/dev/testkit/fixtures/accountEncryptionCurrentness')).createLegacyAccountEncryptionCurrentnessFixture({ secret });
      const credentials = { token: accountToken, ...(e2ee ? { secret: (await import('@/encryption/base64')).encodeBase64(secret) } : {}) };
      await TokenStorage.setCredentialsForServerUrl('https://server-a', { serverId: getActiveServerSnapshot().serverId }, credentials);
      await sync.switchServer(credentials);
      // Sync credentials alone do not authenticate the rendered UI. Let the
      // real auth projection supply the Action owner's credential provenance.
      authProjection = await renderScreen(React.createElement(InjectedAuthProvider, { credentials, children: null }));
      storage.getState().applySettings(storage.getState().settings, 1);
      storage.getState().applyMachines([machine], true, { sourceServerId: 'server-a' });
    },
    useCreateNewSession,
    modalAlertSpy,
    sessionSpawnNewActionBoundarySpy,
    todoKv,
    machineRpcSpy,
    additionalBoundary,
    setMachineInventoryRow(row: typeof machineRow) { machineRow = row; },
    async disposeAuth() { await authProjection?.unmount(); authProjection = null; },
    get storageState() { return storage.getState(); },
  };
}

// Load the real cold module graph during collection; setup's budget observes
// Account/HTTP/draft hydration, not compilation of the Action executor graph.
const harness = await createHarness();
const daemonPreparationModules = await Promise.all([
  import('../../../../../../cli/src/session/creation/prepareSessionSpawnInput'),
  import('../../../../../../cli/src/session/creation/cliManagedSessionDefaultsContext'),
  import('@/sync/ops/actions/agentInventoryActionDeps'),
]);
// Call-through observation only: keep the real Action owner and returned values.
const spawnActionObservation = vi.spyOn(await import('@/sync/ops/actions/sessionSpawnNewAction'), 'executeSessionSpawnNewAction');
const scopedTransportObservation = vi.spyOn(await import('@/sync/runtime/orchestration/serverScopedRpc/resolveServerScopedTransport'), 'resolveServerScopedTransport');
// The composed cold graph belongs to collection, like the Action graph above;
// per-test time observes the journey, rather than compiling its UI owners.
const approvalAttachmentModules = await Promise.all([
  import('./screenModel/useNewSessionActionOperationReconciliation'),
  import('../attachments/useNewSessionAttachmentsController'),
  import('./screenModel/useNewSessionComposerDocument'),
  import('@/dev/testkit/harness/artifactStoreBoundary'),
  import('@/sync/domains/transfers/runtime/transferRuntime/plumbing/transferChunkEncryption'),
]);
let actionHomesBoundary: Awaited<ReturnType<typeof serveActionHomes>>;
let browserStorageBoundary: ReturnType<typeof installLocalStorageMock>;
let approvalAttachmentCase = 0;
async function setupHarness(currentAccount = false, e2ee = false, originAtBirth = false) {
  await harness.reset(currentAccount, e2ee, originAtBirth);
  return harness;
}

async function setupTaskHarness(options: Readonly<{ httpsHome?: boolean; currentAccount?: boolean; e2ee?: boolean; originAtBirth?: boolean }> = {}) {
  // The real cold connection owner awaits its initial-sync budget. Frozen timers
  // cannot settle that budget when unrelated bootstrap endpoints are unavailable.
  vi.useRealTimers();
  if (options.httpsHome) {
    await selectNewSessionTestHome();
    const { setServerProfileIdentityForUrl } = await import('@/sync/domains/server/serverProfiles');
    const identified = await setServerProfileIdentityForUrl('https://server-a', 'srv_session_fixture');
    if (!identified) throw new Error('The synthetic Home identity must precede credential restoration');
  }
  const result = await setupHarness(options.currentAccount ?? options.httpsHome, options.e2ee, options.originAtBirth);
  let homeConnectionDescriptor: import('@happier-dev/protocol/auth/accountDirectory').HomeConnectionDescriptorV1 | undefined;
  if (options.httpsHome) {
    const { HomeConnectionDescriptorV1Schema } = await import('@happier-dev/protocol/auth/accountDirectory');
    const { getActiveServerSnapshot } = await import('@/sync/domains/server/serverRuntime');
    const { getServerProfileById } = await import('@/sync/domains/server/serverProfiles');
    const { adoptHomeProfileWithCredentials } = await import('@/sync/domains/server/adoptHomeProfile');
    const { TokenStorage } = await import('@/auth/storage/tokenStorage');
    const profile = getServerProfileById(getActiveServerSnapshot().serverId);
    if (!profile) throw new Error('The synthetic Home must exist before descriptor adoption');
    homeConnectionDescriptor = HomeConnectionDescriptorV1Schema.parse({ v: 1,
      homeServerIdentityId: profile.serverIdentityId ?? 'srv_approval_fixture', canonicalServerUrl: profile.serverUrl,
      revision: (profile.homeConnectionDescriptor?.revision ?? 0) + 1,
      endpoints: [{ kind: 'https', url: profile.serverUrl }],
    });
    const credentials = await TokenStorage.getCredentialsForServerUrl(profile.serverUrl, { serverId: profile.id });
    if (!credentials) throw new Error('The synthetic Home must retain its Account credential before adoption');
    await adoptHomeProfileWithCredentials({ source: 'manual', descriptor: homeConnectionDescriptor,
      descriptorAuthority: 'current_connection_observation', credentials });
  }
  const { switchConnectionToActiveServer } = await import('@/sync/runtime/orchestration/connectionManager');
  // reset() already initialized Sync. Apply descriptor adoption through the
  // warm switch owner so it rebinds the Account scope as well as the carrier.
  await switchConnectionToActiveServer();
  const { storage } = await import('@/sync/domains/state/storageStore');
  const scope = storage.getState().profileScope!;
  if (options.httpsHome) {
    const { resolveServerCredentialAccountScope } = await import('@/sync/domains/scope/serverCredentialAccountScope');
    expect(await resolveServerCredentialAccountScope(scope.serverId)).toMatchObject({ kind: 'bound', scope });
  }
  storage.getState().applySettings(storage.getState().settings, 1);
  // Match the already-hydrated projection to the Machine content served by HTTP.
  storage.getState().applyMachines([createMachineFixture({ id: 'm1', storageMode: options.e2ee ? 'e2ee' : 'plain', ...(options.originAtBirth ? {
    operationProtocolCapabilities: { sessionSpawnAuthoringOrigin: { protocolVersions: [1] } },
    operationProtocolCapabilitiesRevision: 1,
  } : {}) })], true, { sourceServerId: scope.serverId });
  // Accepted creation also hydrates the destination through the real request
  // owner. Keep its propagation/recovery timers running through completion.
  const context = { ...result, scope, homeConnectionDescriptor, get storageState() { return storage.getState(); } };
  if (options.httpsHome) await installSessionActionHttpBoundary(context);
  return context;
}

async function installSessionActionHttpBoundary(
  context: Awaited<ReturnType<typeof setupHarness>> & { scope: import('@/sync/domains/scope/serverAccountScope').ServerAccountScope },
  custodian?: Readonly<{ accountId: string; displayName: string }>,
  executeAuthored?: (input: SessionSpawnNewActionAuthoringInputV2) => SessionSpawnNewResultV1,
) {
  const { getServerProfileById } = await import('@/sync/domains/server/serverProfiles');
  const profile = getServerProfileById(context.scope.serverId);
  if (!profile?.serverIdentityId) throw new Error('The synthetic Home must have its published identity');
  const { createSessionCreationActionHttpBoundary } = await import('@/dev/testkit/harness/sessionCreationActionHttpBoundary');
  const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
  const account = await captureLazyActionAccountContext(context.scope.serverId);
  onTestFinished(account.dispose);
  const { accountMode } = await account.resolveAccountEncryption();
  const { decodeStoredCredentials } = await import('../../../../../../cli/src/persistence');
  const daemonCredentials = decodeStoredCredentials(account.credentials);
  if (!daemonCredentials) throw new Error('Expected credentials for the synthetic daemon');
  const [{ createPrepareSessionSpawnInput }, { readSessionCreationPoolAuthoring }, { listSpawnConnectedServicesForActions }] = daemonPreparationModules;
  const boundary = await createSessionCreationActionHttpBoundary({
    account, machineId: 'm1', machine: context.storageState.machineListByServerId[context.scope.serverId]?.find(machine => machine.id === 'm1'),
    tokenEpoch: 0, ...(custodian ? { custodian } : {}),
    prepareSessionSpawnNewInput: createPrepareSessionSpawnInput({
      token: account.credentials.token, sessionId: '', credentials: daemonCredentials, admittedAccountEncryptionMode: accountMode,
      ...(accountMode === 'plain' ? { mode: 'plain', ctx: null } : { mode: 'e2ee', ctx: null }),
    }, { serverId: profile.serverIdentityId, serverHttpBaseUrl: profile.serverUrl }, {
        spawnConnectedServicesList: (input, executionContext) => listSpawnConnectedServicesForActions({ ...input, signal: executionContext?.signal }),
      }),
    sessionSpawnNew: async ({ admittedInput, context: executionContext }) => {
      if (!admittedInput) throw new Error('Expected admitted Session creation input');
      return executeAuthored
        ? executeAuthored(readSessionCreationPoolAuthoring(executionContext?.sessionCreationDefaults)
          ?? (await import('@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2')).projectSessionSpawnNewActionInputV2(admittedInput))
        : await context.sessionSpawnNewActionBoundarySpy(admittedInput);
    },
  });
  context.additionalBoundary.accountHttp = (url, init) => boundary.handle(url, init);
  context.setMachineInventoryRow(boundary.machine);
  if (context.todoKv.currentness.mode === 'e2ee') {
    const { sync } = await import('@/sync/sync');
    await sync.refreshMachinesThrottled({ force: true });
    socketRpcBoundary.cipher = sync.encryption?.getMachineEncryption('m1') ?? null;
  }
  return boundary;
}

/** Current Account launches use the installed HTTP Action carrier, not raw spawn RPC. */
async function setupCurrentAccountSessionActionHarness(
  custodian?: Readonly<{ accountId: string; displayName: string }>,
  executeAuthored?: (input: SessionSpawnNewActionAuthoringInputV2) => SessionSpawnNewResultV1,
) {
  await selectNewSessionTestHome();
  const { setServerProfileIdentityForUrl } = await import('@/sync/domains/server/serverProfiles');
  const identified = await setServerProfileIdentityForUrl('https://server-a', 'srv_session_fixture');
  if (!identified) throw new Error('The synthetic Home identity must be established before Account restore');
  const context = await setupTaskHarness({ currentAccount: true });
  const boundary = await installSessionActionHttpBoundary(context, custodian, executeAuthored);
  return { ...context, machineAccess: boundary.machine.access, sessionActionBoundary: boundary };
}

type CreateSessionParams = Parameters<(typeof import('./useCreateNewSession'))['useCreateNewSession']>[0];

function createRetryParams(settings: Settings, overrides: Partial<CreateSessionParams> = {}): CreateSessionParams {
  return {
    launchIntentSignature: 'test-launch-intent',
    router: { push: vi.fn(), replace: vi.fn() },
    selectedMachineId: 'm1',
    selectedMachine: createMachineFixture({ id: 'm1' }),
    selectedPath: '/tmp',
    draftScope: { serverId: 'server-a', accountId: 'account-a' },
    targetServerId: 'server-a',
    allowedTargetServerIds: ['server-a'],
    setIsCreating: vi.fn(),
    setIsResumeSupportChecking: vi.fn(),
    selectedProfileId: null,
    profileMap: new Map(),
    recentMachinePaths: [],
    agentType: 'codex',
    permissionMode: 'default',
    modelMode: 'default',
    promptStore: createNewSessionPromptStore(''),
    resumeSessionId: '',
    agentNewSessionOptions: null,
    machineEnvPresence: { isPreviewEnvSupported: false, isLoading: false, meta: {}, refreshedAt: null, refresh: () => {} },
    secretBindingsByProfileId: {},
    selectedSecretIdByProfileIdByEnvVarName: {},
    resolveSavedSecretReference,
    sessionOnlySecretValueByProfileIdByEnvVarName: {},
    selectedMachineCapabilities: {},
    ...overrides,
  };
}

function alertRetry(modalAlertSpy: Awaited<ReturnType<typeof setupHarness>>['modalAlertSpy']): () => void {
  const buttons = modalAlertSpy.mock.calls.at(-1)?.[2] as ReadonlyArray<{ text: string; onPress?: () => void }> | undefined;
  const retry = buttons?.find((button) => button.text === 'common.retry')?.onPress;
  expect(retry).toBeTypeOf('function');
  return retry!;
}

type StartFailureLine = Readonly<{ text: string; action?: { label: string; onPress: () => void }; secondaryAction?: { label: string; onPress: () => void } }>;

/** The failed start's own line above the composer, with what it offers beside the reason. */
function readStartFailure(launch: Readonly<{ startFailureLine: StartFailureLine | null }>) {
  const line = launch.startFailureLine;
  if (!line) throw new Error('The composer says nothing about the failed start.');
  const press = (label: string) => {
    const offered = [line.action, line.secondaryAction].find(action => action?.label === label);
    if (!offered) throw new Error(`${label} is not offered.`);
    offered.onPress();
  };
  return { text: line.text, openDetails: () => press('approvals.technicalDetails'), retry: () => press('common.retry') };
}

async function setupApprovalAttachmentLaunch(askOnUi = true) {
  let phase = 'restore Account';
  const observedHttpPaths: string[] = [];
  const observedRpcMethods: string[] = [];
  onTestFailed(() => console.error('Attachment approval phase:', phase, 'HTTP paths:', [...new Set(observedHttpPaths)], 'RPC methods:', [...new Set(observedRpcMethods)]));
  const context = await setupTaskHarness({ httpsHome: true });
  spawnActionObservation.mockClear();
  scopedTransportObservation.mockClear();
  const { getServerProfileById } = await import('@/sync/domains/server/serverProfiles');
  const profile = getServerProfileById(context.scope.serverId);
  if (!profile) throw new Error('The adopted synthetic Home must remain addressable');
  const { TokenStorage } = await import('@/auth/storage/tokenStorage');
  const credentials = await TokenStorage.getCredentialsForServerUrl(profile.serverUrl);
  if (!credentials) throw new Error('The adopted synthetic Home must retain its Account credentials');
  const { resolveServerScopedTransport } = await import('@/sync/runtime/orchestration/serverScopedRpc/resolveServerScopedTransport');
  const transport = await resolveServerScopedTransport({ profile, credentials });
  expect(transport.carrier, JSON.stringify({ endpointKinds: profile.homeConnectionDescriptor?.endpoints.map(endpoint => endpoint.kind),
    descriptorProvenance: profile.descriptorProvenance ?? 'established' })).toBe('https');
  await transport.release();
  phase = 'load composed owners';
  const { storage } = await import('@/sync/domains/state/storageStore');
  const { createRootLayoutFeaturesResponse } = await import('@/dev/testkit/fixtures/featureFixtures');
  const { tryWriteServerEnabledBitInPlace } = await import('@happier-dev/protocol/features/serverEnabledBit');
  const { getReadyServerFeatures } = await import('@/sync/api/capabilities/getReadyServerFeatures');
  const [
    { useNewSessionActionOperationReconciliation },
    { useNewSessionAttachmentsController },
    { useNewSessionComposerDocument },
    { createArtifactStoreBoundary },
    { createTransferRecipientKeyPair, decryptEncryptedTransferChunkEnvelope },
  ] = approvalAttachmentModules;
  const { normalizeActionsSettingsV1 } = await import('@happier-dev/protocol/actions/actionSettings');
  const { encodePlainMachineStoredContent } = await import('@happier-dev/protocol/machines/machineStoredContent');
  const { SessionPendingMessageComposerAdmissionPrepareRequestV1Schema, SessionPendingMessageComposerAdmissionPrepareResponseV1Schema } = await import('@happier-dev/protocol/sessions/userMessageRpc');
  const { writeNewSessionDraft, getSessionDraftSnapshot } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
  const { writeNewSessionAttachmentDrafts, readNewSessionAttachmentDrafts, newSessionAttachmentDraftKey } = await import('@/components/sessions/new/attachments/newSessionAttachmentDraftStore');
  const { subscribeAttachmentDraftsForKey, flushAttachmentDraftsForKey } = await import('@/components/sessions/attachments/attachmentDraftMemoryStore');
  const draftId = `approval-attachment-draft-${++approvalAttachmentCase}`;
  const flowId = `approval-attachment-flow-${context.scope.serverId}-${approvalAttachmentCase}`;
  const selectedPath = `/tmp/${draftId}`;
  const promptStore = createNewSessionPromptStore('Inspect the attached note');
  writeNewSessionDraft({ scope: context.scope, draftId, patch: { text: promptStore.getPrompt() }, materializationIntent: 'userEdit' });
  writeNewSessionAttachmentDrafts(flowId, [{ id: 'note-file', source: { kind: 'memory', name: 'note.txt', mimeType: 'text/plain', bytes: new TextEncoder().encode('hello') }, status: 'pending' }], context.scope);
  const features = createRootLayoutFeaturesResponse({ homeConnectionDescriptor: context.homeConnectionDescriptor,
    capabilities: { serverIdentity: { serverIdentityId: context.homeConnectionDescriptor!.homeServerIdentityId },
      session: { ...DEFAULT_SESSION_CAPABILITIES, pendingInput: { protocolVersion: PENDING_INPUT_PROTOCOL_VERSION_V4 } },
      server: { canonicalServerUrl: profile.serverUrl } } });
  if (!tryWriteServerEnabledBitInPlace(features, 'machines.transfer', true)) throw new Error('Missing Machine transfer feature');
  if (!tryWriteServerEnabledBitInPlace(features, 'attachments.uploads', true)) throw new Error('Missing attachment upload feature');
  const actionsSettingsV1 = normalizeActionsSettingsV1({ v: 1, actions: askOnUi
    ? { 'session.spawn_new': { approvalRequiredSurfaces: ['ui'] } } : {} });
  const settingsSnapshot = { ...storage.getState().settings, actionsSettingsV1, experiments: true,
    featureToggles: { ...storage.getState().settings.featureToggles, 'attachments.uploads': true } };
  storage.getState().applySettingsLocal(settingsSnapshot);
  const artifacts = createArtifactStoreBoundary({ ownerAccountId: () => context.scope.accountId, encryptionMode: 'plain' });
  const uploadedBytes: number[] = [];
  const submittedMessages: unknown[] = [];
  const recipient = createTransferRecipientKeyPair();
  const machine = createMachineFixture({ id: 'm1', daemonState: { status: 'running', transfer: {
    supported: { import: true, export: true },
    listenerClasses: { loopback_http: { enabled: false, configured: false, active: false }, tailscale_serve_https: { enabled: false, configured: false, active: false } },
    lifecycle: { mode: 'lazy_idle_shutdown', version: 1 },
  } } });
  const machineRow = { ...createPlainMachineRowFixture({ id: 'm1', accountId: context.scope.accountId }),
    metadata: encodePlainMachineStoredContent(machine.metadata), daemonState: encodePlainMachineStoredContent(machine.daemonState) };
  const approvedSessionRecord = () => createPlainSessionCurrentProjectionRecordFixture({ id: 'approved-note-session',
    metadata: { path: selectedPath, host: 'test', machineId: 'm1' } });
  context.additionalBoundary.http = async (url, init) => {
    observedHttpPaths.push(`${init?.method ?? 'GET'} ${url.pathname}`);
    const artifactResponse = await artifacts.handle(`${url.pathname}${url.search}`, init);
    if (artifactResponse) return artifactResponse;
    if (url.pathname === '/v1/features' || url.pathname === '/v1/features/authenticated') return Response.json(features);
    if (url.pathname === '/v2/account/settings') return Response.json({ content: { t: 'plain', v: settingsSnapshot }, version: 1 });
    if (url.pathname === '/v1/machines') return Response.json([machineRow]);
    if (url.pathname === '/v1/machines/m1') return Response.json({ machine: machineRow });
    // /active is a list resource, not a Session id. The generic detail fixture
    // would otherwise answer 503 and mark this healthy synthetic Home offline.
    if (url.pathname === '/v2/sessions/active') return Response.json(createSessionListSourceFixture({
      sessions: storage.getState().sessions['approved-note-session'] ? [approvedSessionRecord()] : [],
      nextCursor: null, hasNext: false,
    }));
    if (url.pathname === '/v2/sessions/approved-note-session') return Response.json({
      session: approvedSessionRecord(),
    });
    if (url.pathname.endsWith('/pending') && init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as { localId: string; requestedAction: unknown; content: unknown };
      submittedMessages.push(body);
      return Response.json({ requestedAction: body.requestedAction, pending: { localId: body.localId }, didWrite: true });
    }
    if (url.pathname.endsWith('/pending')) return Response.json({ pending: [], pendingCount: 0 });
    return null;
  };
  phase = 'admit server features';
  await getReadyServerFeatures({ serverId: context.scope.serverId, force: true });
  storage.getState().applyMachines([machine], true, { sourceServerId: context.scope.serverId });
  context.additionalBoundary.rpc = async (method, input) => {
    observedRpcMethods.push(method);
    if (method === SESSION_RPC_METHODS.SESSION_PENDING_MESSAGE_COMPOSER_ADMISSION_PREPARE_V1) {
      const request = SessionPendingMessageComposerAdmissionPrepareRequestV1Schema.parse(input);
      return SessionPendingMessageComposerAdmissionPrepareResponseV1Schema.parse({ ok: true, text: request.text,
        structuredInput: { v: 1 }, stagedMediaHandles: [], sessionAttachmentMetadata: { key: 'happier',
          envelope: { kind: 'attachments.v1', payload: { attachments: [{ id: 'note-file', name: 'note.txt',
            path: '.happier/uploads/note.txt', sizeBytes: 5, sha256: 'a'.repeat(64),
            attachmentHandle: { v: 1, sessionId: 'approved-note-session', id: 'note-attachment' } }] } },
        } });
    }
    if (method === SESSION_RPC_METHODS.SESSION_PENDING_MESSAGE_COMPOSER_ADMISSION_ACCEPTED_V1) return { ok: true };
    if (method === RPC_METHODS.DAEMON_TRANSFER_UPLOAD_INIT) return {
      success: true, uploadId: 'approval-note-upload',
      chunkSizeBytes: 2, recipientPublicKeyBase64: recipient.recipientPublicKeyBase64, expiresAt: Date.now() + 60_000,
    };
    if (method === RPC_METHODS.DAEMON_TRANSFER_UPLOAD_CHUNK) {
      const chunk = input;
      if (!chunk || typeof chunk !== 'object' || !('index' in chunk) || typeof chunk.index !== 'number'
        || !('payloadBase64' in chunk) || !('encryptedDataKeyEnvelopeBase64' in chunk)
        || typeof chunk.payloadBase64 !== 'string' || typeof chunk.encryptedDataKeyEnvelopeBase64 !== 'string') throw new Error('Invalid encrypted upload chunk');
      uploadedBytes.push(...await decryptEncryptedTransferChunkEnvelope({ transferId: 'approval-note-upload', sequence: chunk.index,
        payloadBase64: chunk.payloadBase64, encryptedDataKeyEnvelopeBase64: chunk.encryptedDataKeyEnvelopeBase64, recipientSecretKeySeed: recipient.recipientSecretKeySeed }));
      return { success: true };
    }
    if (method === RPC_METHODS.DAEMON_TRANSFER_UPLOAD_FINALIZE) return { success: true,
      path: '.happier/uploads/note.txt', sizeBytes: 5, sha256: 'a'.repeat(64),
      attachmentHandle: { v: 1, sessionId: 'approved-note-session', id: 'note-attachment' } };
    if (method === RPC_METHODS.DAEMON_TRANSFER_UPLOAD_ABORT) return { success: true };
    return undefined;
  };
  let requestId: string | null = null;
  const settlement = vi.fn();
  const router = { push: vi.fn(), replace: vi.fn() };
  const disableDraftPersistence = vi.fn();
  const emptyAttachments: readonly import('@happier-dev/protocol/runtime/input/composerAttachmentV1').ComposerAttachmentDraftV1[] = [];
  const emptyEntries = {};
  const canSubmitRef = { current: true };
  let creationSettled = false;
  phase = 'render composed owners';
  const hook = await renderHook(() => {
    const [isCreating, setIsCreating] = React.useState(false);
    const [launchRequestId, setLaunchRequestId] = React.useState<string | null>(null);
    const reconciliation = useNewSessionActionOperationReconciliation({ draftId, draftScope: context.scope, requestId: launchRequestId,
      localCreationInFlight: isCreating, disableDraftPersistence, resetLaunchRequestId: setLaunchRequestId, router });
    const composerDocument = useNewSessionComposerDocument({ draftId, draftScope: context.scope, promptStore,
      persistedAttachments: emptyAttachments, composerAttachmentEntriesById: emptyEntries,
      scopeKey: `approval:${context.scope.serverId}:${context.scope.accountId}`, canSubmitRef, isSubmitting: isCreating });
    const creator = context.useCreateNewSession(createRetryParams(storage.getState().settings, {
      draftId, draftScope: context.scope, targetServerId: context.scope.serverId, allowedTargetServerIds: [context.scope.serverId],
      launchIntentSignature: draftId,
      selectedPath,
      selectedMachine: machine, promptStore, router, setIsCreating,
      onLaunchUserAttemptIdChange: id => { requestId = id; setLaunchRequestId(id); },
      onLaunchApprovalPending: reconciliation.launchApproval.request,
    }));
    const attachments = useNewSessionAttachmentsController({ flowId, isCreating, promptStore,
      selectedProfileId: null, selectedMachineId: 'm1', targetServerId: context.scope.serverId, selectedPath, composerDocument,
      handleCreateSession: opts => {
        return creator.handleCreateSession({ ...opts, onAfterCreatedSettled: value => {
          creationSettled = true;
          settlement(value);
          opts?.onAfterCreatedSettled?.(value);
        } });
      },
    });
    return { attachments, reconciliation, composerDocument, isCreating };
  });
  const { Modal } = await import('@/modal');
  const confirm = vi.mocked(Modal.confirm);
  confirm.mockClear();
  const decision = createDeferred<boolean>();
  if (askOnUi) confirm.mockImplementationOnce(() => decision.promise);
  context.sessionSpawnNewActionBoundarySpy.mockImplementation(async () => {
    storage.getState().applySessions([createSessionFixture({ id: 'approved-note-session', serverId: context.scope.serverId,
      metadata: { path: selectedPath, host: 'test', machineId: 'm1' }, encryptionMode: 'plain' })]);
    return { ...spawnSuccess('approved-note-session'), executionTarget: { serverId: context.scope.serverId, machineId: 'm1' },
      initialInput: { status: 'notRequested' } };
  });
  phase = 'submit attachment';
  await act(async () => {
    hook.getCurrent().attachments.handleSend();
    await flushHookEffects({ cycles: 8, turns: 4 });
  });
  if (askOnUi) {
    phase = 'native launch confirmation';
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledOnce());
  }
  expect(artifacts.list()).toEqual([]);
  return { ...context, hook, settlement, router, uploadedBytes, submittedMessages, observedRpcMethods, confirm,
    decide: (accepted: boolean) => decision.resolve(accepted),
    artifacts,
    draftSnapshot: () => getSessionDraftSnapshot(context.scope, { kind: 'newSession', draftId }),
    fileDrafts: () => readNewSessionAttachmentDrafts(flowId, context.scope),
    reopenFileDrafts: async () => {
      const key = newSessionAttachmentDraftKey(flowId, context.scope);
      const unsubscribe = subscribeAttachmentDraftsForKey(key, () => {});
      try {
        await flushAttachmentDraftsForKey(key);
        return readNewSessionAttachmentDrafts(flowId, context.scope);
      } finally { unsubscribe(); }
    },
    get creationSettled() { return creationSettled; },
    waitForCreation: async () => {
      await vi.waitFor(() => expect(creationSettled, JSON.stringify({ phase, uploadedBytes: uploadedBytes.length,
        submittedMessages: submittedMessages.length, settlements: settlement.mock.calls, alerts: context.modalAlertSpy.mock.calls,
        rpcMethods: context.machineRpcSpy.mock.calls.map(call => call[1]) })).toBe(true));
    },
  };
}

describe('useCreateNewSession (daemon unavailable UX)', () => {
  beforeAll(async () => {
    // beforeAll precedes the package's per-test browser Storage installation.
    browserStorageBoundary = installLocalStorageMock();
    actionHomesBoundary = await serveActionHomes({ homes: [{ key: 'task', serverUrl: 'https://server-a', accountId: 'account-a' }], route: () => undefined });
    const { prepareSessionDraftPersistenceStorage } = await import('@/sync/ops/sessionDrafts/sessionDraftPersistenceStorage');
    await prepareSessionDraftPersistenceStorage();
  });
  afterAll(async () => {
    await actionHomesBoundary?.dispose();
    browserStorageBoundary?.restore();
    syncSingletonBridge.current = null;
    vi.restoreAllMocks();
  });
  beforeEach(() => {
    unservedReads.reset();
    unservedReads.reportOnFailure();
    // Launches use real asynchronous batch dispatch; only the asserted clock is synthetic.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-02-05T00:00:00.000Z'));
  });

  afterEach(async () => {
    await standardCleanup();
    await harness?.disposeAuth();
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it.each([
    { title: 'submits no-Machine Cursor Start', receivesSession: false },
    { title: 'opens the created Home Cursor Session', receivesSession: true },
  ])('$title', async ({ receivesSession }) => {
    const { useCreateNewSession, scope, storageState, additionalBoundary, machineRpcSpy, modalAlertSpy } =
      await setupTaskHarness({ httpsHome: true });
    const { storage } = await import('@/sync/domains/state/storageStore');
    const { buildNewSessionAuthoringDraftFromResolvedInputs } = await import('@/components/sessions/authoring/draft/sessionAuthoringDraftAdapters');
    const { SESSION_SPAWN_NEW_ACTION_ID_V1 } = await import('@happier-dev/protocol/actions/actionIds');
    const { ExternalActionRequestEnvelopeV1Schema, projectExternalActionResponseEnvelopeV1 } =
      await import('@happier-dev/protocol/actions/externalActionApi');
    const { SessionSpawnNewHomeActionInputV2Schema } =
      await import('@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2');

    storage.getState().applyMachines([], true, { sourceServerId: scope.serverId });
    const prompt = 'Review the Cloud workspace';
    const providerEnvironment = { selection: { savedEnvironmentId: 'selected-environment' } };
    const agentTarget = { kind: 'agent', identity: BUNDLED_AGENT_CONTRIBUTION_IDENTITIES.cursor } as const;
    const starts: unknown[] = [];
    const router = { push: vi.fn(), replace: vi.fn() };
    const sessionId = 'created-home-cursor-session';
    const onAfterCreatedSettled = vi.fn();
    additionalBoundary.http = async (url, init) => {
      if (url.pathname === '/v2/sessions/' + sessionId) return Response.json({
        session: createPlainSessionCurrentProjectionRecordFixture({ id: sessionId, active: true }),
      });
      if (init?.method !== 'POST' || url.pathname !== '/v1/actions/' + SESSION_SPAWN_NEW_ACTION_ID_V1) return null;
      const envelope = ExternalActionRequestEnvelopeV1Schema.parse(JSON.parse(String(init.body)));
      expect(envelope.target).toBeUndefined();
      starts.push(SessionSpawnNewHomeActionInputV2Schema.parse(envelope.input));
      return Response.json(projectExternalActionResponseEnvelopeV1({
        v: 1, actionId: SESSION_SPAWN_NEW_ACTION_ID_V1, requestId: envelope.requestId,
        execution: receivesSession ? { ok: true, result: {
          type: 'success', disposition: 'created', sessionId,
          executionTarget: { kind: 'home', homeId: 'target-home' },
          organizationPlacement: { sectionId: null, tagIds: [] },
          initialInput: { status: 'accepted', localId: 'home-cursor-first-prompt' },
        } } : { ok: false, errorCode: 'cloud_credential_missing', error: 'cloud_credential_missing' },
      }));
    };
    machineRpcSpy.mockClear();

    const { useNewSessionAttachmentsController } = await import('../attachments/useNewSessionAttachmentsController');
    const { useNewSessionComposerDocument } = await import('./screenModel/useNewSessionComposerDocument');
    const draftId = 'home-cursor-start';
    const promptStore = createNewSessionPromptStore(prompt);
    const canSubmitRef = { current: true };
    const composerAttachments = { persistedAttachments: [], composerAttachmentEntriesById: {} };
    const homePlacement = { hostedByHome: true };
    const hook = await renderHook(() => {
      const [isCreating, setIsCreating] = React.useState(false);
      const composerDocument = useNewSessionComposerDocument({
        ...composerAttachments, draftId, draftScope: scope, promptStore,
        scopeKey: draftId, canSubmitRef, isSubmitting: isCreating,
      });
      const creator = useCreateNewSession(createRetryParams(storageState.settings, {
        router, draftId, draftScope: scope, targetServerId: scope.serverId, allowedTargetServerIds: [scope.serverId],
        selectedMachineId: null, selectedMachine: null, selectedPath: '', directoryKind: 'managed',
        agentType: 'cursor', permissionMode: 'yolo', promptStore, setIsCreating,
        authoringDraft: buildNewSessionAuthoringDraftFromResolvedInputs({
          prompt, directory: '', directoryKind: 'managed', agentTarget, providerEnvironment, connectedServices: null,
          permissionMode: 'yolo',
          ...(receivesSession ? { transcriptStorage: 'persisted', capabilitySelection: {} } : {}),
        }),
      }));
      return useNewSessionAttachmentsController({
        ...homePlacement, isCreating, promptStore, composerDocument, selectedProfileId: null,
        selectedMachineId: null, targetServerId: scope.serverId, textOnlyReason: 'Cloud accepts text only',
        handleCreateSession: opts => creator.handleCreateSession({
          ...opts,
          onAfterCreatedSettled: outcome => {
            opts?.onAfterCreatedSettled?.(outcome);
            onAfterCreatedSettled(outcome);
          },
        }),
      });
    });
    try {
      await act(async () => {
        hook.getCurrent().handleSend();
        await flushHookEffects({ cycles: 8, turns: 4 });
      });
      await vi.waitFor(() => {
        if (receivesSession) expect(onAfterCreatedSettled).toHaveBeenCalled();
        else expect(modalAlertSpy).toHaveBeenCalled();
      });
      expect(starts, JSON.stringify(modalAlertSpy.mock.calls.at(-1)?.slice(0, 2))).toMatchObject([{
        agentTarget, sessionPlacement: { kind: 'home' }, directory: { kind: 'managed' },
        configuration: { providerEnvironment }, permissionMode: 'yolo', initialInput: { text: prompt },
      }]);
      expect(machineRpcSpy).not.toHaveBeenCalled();
      if (receivesSession) {
        expect(onAfterCreatedSettled).toHaveBeenCalledWith({ status: 'accepted', sessionId });
        expect(router.replace).toHaveBeenCalledWith(`/session/${sessionId}?serverId=${scope.serverId}`, expect.anything());
      } else {
        expect(modalAlertSpy.mock.calls.at(-1)?.[1]).toContain('cloud_credential_missing');
        expect(router.replace).not.toHaveBeenCalled();
      }
    } finally { await hook.unmount(); }
  });

  it.each([
    { title: 'stops a Home Cloud Session in the App', action: 'stop' },
    { title: 'reopens a Home Cloud Session in the App', action: 'open' },
    { title: 'messages a Home Cloud Session in the App', action: 'message' },
  ] as const)('$title', async ({ action }) => {
    const { scope, additionalBoundary, machineRpcSpy } = await setupTaskHarness({ httpsHome: true });
    const { storage } = await import('@/sync/domains/state/storageStore');
    const { createDefaultActionExecutor } = await import('@/sync/ops/actions/defaultActionExecutor');
    const { SESSION_MESSAGE_SEND_ACTION_ID_V1, SESSION_OPEN_ACTION_ID_V1, SESSION_STOP_ACTION_ID_V1 } =
      await import('@happier-dev/protocol/actions/actionIds');
    const { ExternalActionRequestEnvelopeV1Schema, projectExternalActionResponseEnvelopeV1 } =
      await import('@happier-dev/protocol/actions/externalActionApi');
    const sessionId = 'retained-home-cursor-session';
    const actionId = action === 'stop' ? SESSION_STOP_ACTION_ID_V1
      : action === 'open' ? SESSION_OPEN_ACTION_ID_V1 : SESSION_MESSAGE_SEND_ACTION_ID_V1;
    const input = action === 'stop' ? { sessionId }
      : action === 'open' ? { sessionId, intent: 'resume' } : { sessionId, message: 'Keep going' };
    const receipt = action === 'stop' ? { sessionId, stopped: true }
      : action === 'open' ? { sessionId, status: 'opened' } : { status: 'accepted', localId: 'home-cursor-follow-up' };
    const envelopes: unknown[] = [];
    storage.getState().applyMachines([], true, { sourceServerId: scope.serverId });
    const session = {
      ...createPlainSessionCurrentProjectionRecordFixture({
        id: sessionId, active: action !== 'open', metadata: { path: '', host: '' },
      }),
      runtimePlacement: { kind: 'home' } as const,
    };
    additionalBoundary.http = async (url, init) => {
      if (url.pathname === '/v2/sessions/' + sessionId) return Response.json({ session });
      if (init?.method !== 'POST' || url.pathname !== '/v1/actions/' + actionId) return null;
      const envelope = ExternalActionRequestEnvelopeV1Schema.parse(JSON.parse(String(init.body)));
      envelopes.push(envelope);
      return Response.json(projectExternalActionResponseEnvelopeV1({
        v: 1, actionId, requestId: envelope.requestId, execution: { ok: true, result: receipt },
      }));
    };
    machineRpcSpy.mockClear();

    const result = await createDefaultActionExecutor().execute(actionId, input, {
      surface: 'ui', authority: 'present_user', serverId: scope.serverId,
    });
    expect(envelopes, JSON.stringify(result)).toMatchObject([{ input }]);
    expect(result).toMatchObject({ ok: true, result: receipt });
    expect(machineRpcSpy).not.toHaveBeenCalled();
  });

  it.each(['fresh', 'reopened-preset', 'prewarmed-without-child', 'delayed-retry', 'failed-start', 'failed-start-edited'] as const)('reuses the managed child Session receipt without duplicate persisted Sessions (%s)', async mode => {
    // Both end the first attempt on the failure card and press its Retry, without a reload.
    const failedStart = mode === 'failed-start' || mode === 'failed-start-edited';
    const edited = mode === 'failed-start-edited';
    const draftId = 'managed-start-draft';
    const delayedRetry = mode === 'delayed-retry' || failedStart;
    const context = await setupCurrentAccountSessionActionHarness();
    const { scope } = context;
    const { getServerProfileById } = await import('@/sync/domains/server/serverProfiles');
    const { createExternalActionAccountHttpBoundary } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
    const { createManagedMachineSelectionDraft, managedMachineCreationIntent } = await import('@/sync/domains/state/newSessionManagedMachineDraft');
    const { buildNewSessionLaunchIntentSignature } = await import('../modules/newSessionLaunchIntent');
    const { buildManualSessionCreationKey } = await import('@/sync/ops/actions/sessionSpawnNewAction');
    const { buildNewSessionAuthoringDraftFromResolvedInputs } = await import('@/components/sessions/authoring/draft/sessionAuthoringDraftAdapters');
    const { ManagedAcquireInputV1Schema } = await import('@happier-dev/protocol/machines/managed/actionsV1');
    const { describeManagedCreationProgress } = await import('@/components/settings/machines/managed/managedCreationProgressPresentation');
    const profile = getServerProfileById(scope.serverId)!;
    const startAdmissions: string[] = [];
    // The daemon transport is external to this UI process. Its persistence
    // boundary records every POST and retained row, independently of navigation.
    const persistedSessions = new Map<string, ReturnType<typeof createSessionFixture>>();
    const sessionPosts: string[] = [];
    const acquisitionKeys: string[] = [];
    const requestedStarts: unknown[] = [];
    let interruptManagedRead = mode === 'delayed-retry';
    const childSessionId = 'preset-child-session';
    const publishSession = async (id: string) => {
      startAdmissions.push(id);
      const response = await fetch(`${profile.serverUrl}/v1/sessions`, { method: 'POST',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) });
      expect(response.status).toBe(200);
    };
    const boundary = await createExternalActionAccountHttpBoundary({
      serverUrl: profile.serverUrl, serverIdentityId: profile.serverIdentityId!, accountId: scope.accountId,
      machineId: 'controller', actionId: 'machines.managed.acquire', tokenEpoch: 0,
      execute: async input => {
        const start = ManagedAcquireInputV1Schema.parse(input).agentStart;
        if (start && 'workflowRun' in start) throw new Error('Expected an authored Session start');
        expect(start).toBeDefined();
        if (delayedRetry) {
          if (!start?.creationKey) throw new Error('Missing managed Start creation key');
          acquisitionKeys.push(start.creationKey);
        }
        requestedStarts.push(start);
        if (!failedStart) await publishSession(childSessionId);
        return { managedId: 'sandbox', operation: { operationId: 'sandbox-create' } };
      },
    });
    const controller = { machineId: boundary.machine.id, installationId: boundary.machine.installationId! };
    const launch = { provider: { pluginId: 'custom.compute', localId: 'native' }, schemaVersion: 1, name: 'Sandbox', choices: {} };
    const resource = { contributionRef: launch.provider, schemaVersion: 1, value: { nativeId: 'sandbox' } };
    const machine = { id: 'sandbox', homeId: profile.serverIdentityId!, custodianAccountId: scope.accountId, controller, launch,
      resource, allocation: 'bound', creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 1,
      retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false, enrolledMachineId: 'm1' };
    const operationBoundary = await createExternalActionAccountHttpBoundary({
      serverUrl: profile.serverUrl, serverIdentityId: profile.serverIdentityId!, accountId: scope.accountId,
      machineId: controller.machineId, installationId: controller.installationId,
      actionId: 'action.operations.get', tokenEpoch: 0, requesterInvocation: 'optional',
      execute: () => readAcquisition(),
    });
    const readAcquisition = () => ({
        kind: 'found', operation: { version: 1, operationId: 'sandbox-create', revision: 2,
        actionId: 'machines.managed.acquire',
        ...(failedStart ? { state: 'failed', error: { errorCode: 'outcome_unknown', error: 'outcome_unknown' },
          progress: { kind: 'phase', phase: 'machines.managed.agentStart', label: 'Starting Session' } } : { state: 'succeeded' }), scope: { accountId: scope.accountId, machineId: controller.machineId },
        title: 'Create sandbox', createdAt: 1, startedAt: 1, settledAt: 2, cancellation: 'supported',
        domainRef: { kind: 'managedMachine', id: 'sandbox', controller, resource,
          ...(mode !== 'prewarmed-without-child' && !failedStart ? { childSessionId } : {}) } },
    });
    context.additionalBoundary.http = async (url, init) => {
      if (url.pathname === '/v1/sessions' && init?.method === 'POST') {
        const { id } = JSON.parse(String(init.body)) as { id: string };
        sessionPosts.push(id);
        const row = createSessionFixture({ id, serverId: scope.serverId, encryptionMode: 'plain' });
        persistedSessions.set(id, row);
        context.storageState.applySessions([...persistedSessions.values()]);
        return Response.json({ session: row });
      }
      if (url.pathname === '/v2/sessions/lookup-by-tags') return Response.json({ sessions: [] });
      if (url.pathname === '/v1/machines/managed/actions/get') {
        return interruptManagedRead ? Response.json({ error: 'unavailable' }, { status: 503 }) : Response.json(machine);
      }
      // Compose the Home inventory before the per-controller handlers: their
      // batch reader reports every other Machine as not_found, including m1.
      const readMachine = (id: string) => id === controller.machineId ? operationBoundary.projectMachineRow(init)
        : id === context.sessionActionBoundary.machine.id ? context.sessionActionBoundary.projectMachineRow(init) : null;
      if (url.pathname === '/v1/machines/read-batch' && init?.method === 'POST') {
        return createMachineReadBatchResponseFixture(init.body, readMachine);
      }
      if (url.pathname === '/v1/machines') return Response.json([
        operationBoundary.projectMachineRow(init), context.sessionActionBoundary.projectMachineRow(init),
      ]);
      return await operationBoundary.handle(url, init) ?? boundary.handle(url, init);
    };
    context.sessionSpawnNewActionBoundarySpy.mockImplementation(async () => {
      const id = mode === 'prewarmed-without-child' || failedStart ? childSessionId : 'duplicate-session';
      await publishSession(id);
      return spawnSuccess(id);
    });
    const selection = createManagedMachineSelectionDraft({
      enrollmentIdentity: { kind: 'guestProcess', role: 'sandbox' },
      selection: mode === 'reopened-preset'
        ? { kind: 'preset', homeId: profile.serverIdentityId!, id: 'sandbox-preset', revision: 1 }
        : { kind: 'one-off', homeId: profile.serverIdentityId!, launch, controller,
          retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false },
      receipt: { launch, controller, optionStatus: 'current', prerequisites: [], billing: { location: 'local', stoppedBilling: 'not-billed' },
        retentionCapabilities: { supportedIntents: ['start', 'stop', 'delete'] }, retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false },
    });
    const target = { kind: 'agent', identity: { pluginId: 'happier.agent.codex', localId: 'codex' } } as const;
    const router = { push: vi.fn(), replace: vi.fn() };
    const enrollmentRequested = createDeferred<void>();
    const enrolledTargetReady = createDeferred<void>();
    const afterCreated = vi.fn();
    let params = createRetryParams(context.storageState.settings, {
      router, draftScope: scope, targetAccountScope: scope, targetServerId: scope.serverId, allowedTargetServerIds: [scope.serverId],
      agentType: 'codex', backendTarget: target, spawnBackendTarget: target,
      managedMachineSelection: selection, managedMachineAcquisition: mode === 'fresh' || delayedRetry ? null : {
        requestId: 'original-acquire', selection: selection.selection, managedId: machine.id, operation: { operationId: 'sandbox-create' },
      }, selectedMachineId: null, selectedMachine: null,
      authoringDraft: buildNewSessionAuthoringDraftFromResolvedInputs({ directory: '/tmp', prompt: '', agentTarget: target, connectedServices: null }),
      onManagedMachineAcquisitionChange: () => {},
      onManagedMachineEnrolled: async () => {
        enrollmentRequested.resolve(undefined);
        await enrolledTargetReady.promise;
      },
    });
    if (mode === 'reopened-preset') await publishSession(childSessionId);
    const { writeNewSessionDraft, getSessionDraftSnapshot } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
    const type = (text: string) => {
      params.promptStore.setPrompt(text);
      writeNewSessionDraft({ scope, draftId, patch: { text }, materializationIntent: 'userEdit' });
    };
    if (failedStart) {
      params = { ...params, draftId };
      type('First text');
    }
    const hook = await renderHook(() => {
      const [acquisition, setAcquisition] = React.useState(params.managedMachineAcquisition ?? null);
      const [attempt, setAttempt] = React.useState<string | null>(null);
      const readLaunchIntentSignature: NonNullable<CreateSessionParams['readLaunchIntentSignature']> = prepared =>
        buildNewSessionLaunchIntentSignature({
          draft: { ...params.authoringDraft!, executionTarget: null, ...prepared }, machineId: null,
          composerDocument: { text: params.promptStore.getPrompt(), structuredInputMentions: [], composerAttachments: [] },
          managedMachineSelection: managedMachineCreationIntent(selection), sourceContext: null,
          selectedSecretReferences: {}, targetServerId: scope.serverId,
        });
      const result = context.useCreateNewSession(delayedRetry ? {
        ...params, launchIntentSignature: readLaunchIntentSignature(), readLaunchIntentSignature,
        launchUserAttemptId: attempt, onLaunchUserAttemptIdChange: setAttempt,
        managedMachineAcquisition: acquisition, onManagedMachineAcquisitionChange: setAcquisition,
      } : params);
      return { ...result, acquisition, attempt };
    });
    try {
      let creation: Promise<void> | undefined;
      if (delayedRetry) {
        // The child's POST has committed when the managed Machine lookup fails.
        await act(async () => { await hook.getCurrent().handleCreateSession({ initialMessage: 'skip', afterCreated }); });
        expect(hook.getCurrent().managedMachineCreationProgress).toMatchObject({ kind: 'failed' });
        expect(hook.getCurrent().acquisition?.managedId).toBe(machine.id);
        expect({ sessionPosts, persistedSessionIds: [...persistedSessions.keys()] }).toEqual({
          sessionPosts: failedStart ? [] : [childSessionId], persistedSessionIds: failedStart ? [] : [childSessionId],
        });
        expect(afterCreated).not.toHaveBeenCalled();
        expect(router.replace).not.toHaveBeenCalled();
        expect(context.sessionSpawnNewActionBoundarySpy).not.toHaveBeenCalled();
        interruptManagedRead = false;
        if (edited) {
          const { actionOperationStore } = await import('@/sync/domains/actionOperations/actionOperationStore');
          const { ActionOperationSnapshotV1Schema } = await import('@happier-dev/protocol/actions/operations/v1');
          // The daemon's operation push keeps the failure on screen while the person types.
          actionOperationStore.mergeSnapshots({ serverId: scope.serverId, snapshots: [ActionOperationSnapshotV1Schema.parse(readAcquisition().operation)] });
          await act(async () => { type('Edited after the failure'); });
          await hook.rerender();
          expect(hook.getCurrent().managedMachineCreationProgress).toMatchObject({ kind: 'failed' });
        }
        act(() => { void hook.getCurrent().handleCreateSession({ initialMessage: 'skip', afterCreated }); });
        // The new try is on screen at once, without the last one's failure.
        expect(describeManagedCreationProgress('Sandbox', hook.getCurrent().managedMachineCreationProgress)).toMatchObject({ failed: false, failureMessage: null });
        // The computer gets the draft as it is now, so no edit stays behind.
        expect(hook.getCurrent().managedMachineCreationProgress).not.toHaveProperty('keepsEdits');
        await act(async () => { await enrollmentRequested.promise; });
      } else {
        await act(async () => {
          creation = hook.getCurrent().handleCreateSession({ initialMessage: 'skip', afterCreated });
          await enrollmentRequested.promise;
        });
      }
      const { attempt, acquisition } = hook.getCurrent();
      if (delayedRetry) {
        if (!edited) expect(attempt).toBe(acquisition?.requestId);
        if (!attempt) throw new Error('Expected the parent launch attempt to survive enrollment');
        // The request that made the computer goes out once.
        expect(acquisitionKeys).toEqual([buildManualSessionCreationKey(attempt)]);
      }
      // Enrollment refreshes the screen before its callback resolves. Commit
      // that render outside the creation act; a nested act leaves the old
      // selected Machine in latestParamsRef until the outer act has finished.
      params = { ...params, selectedMachineId: 'm1', selectedMachine: createMachineFixture({ id: 'm1' }),
        daemonMergedProjectionInputs: { mergedBackendProjectionById: {}, mergedProviderProjectionById: {} } };
      await hook.rerender();
      await act(async () => {
        enrolledTargetReady.resolve(undefined);
        await creation;
      });
      if (delayedRetry) {
        await vi.waitFor(() => expect(router.replace).toHaveBeenCalled());
        expect(afterCreated).toHaveBeenCalledWith(expect.objectContaining({ sessionId: childSessionId,
          ...(edited ? {} : { launchAttempt: expect.objectContaining({ attemptId: attempt }) }) }));
      }
      if (failedStart) expect(readDraftComposerText(getSessionDraftSnapshot(scope, { kind: 'newSession', draftId })) || null)
        .toBeNull();
      const diagnostics = JSON.stringify({ progress: hook.getCurrent().managedMachineCreationProgress,
        startAdmissions, sessionPosts, persistedSessionIds: [...persistedSessions.keys()], alerts: context.modalAlertSpy.mock.calls });
      expect(hook.getCurrent().managedMachineCreationProgress, diagnostics).toMatchObject({ kind: 'ready' });
      if (delayedRetry) {
        // The sent text leaves the composer before the Session opens; the card doesn't fall back to an earlier step.
        const { actionOperationStore } = await import('@/sync/domains/actionOperations/actionOperationStore');
        const { ActionOperationSnapshotV1Schema } = await import('@happier-dev/protocol/actions/operations/v1');
        await act(async () => {
          actionOperationStore.mergeSnapshots({ serverId: scope.serverId, snapshots: [ActionOperationSnapshotV1Schema.parse(readAcquisition().operation)] });
          params.promptStore.setPrompt('');
        });
        await hook.rerender();
        expect(hook.getCurrent().managedMachineCreationProgress).toMatchObject({ kind: 'ready', managedId: machine.id });
      }
      expect(afterCreated, diagnostics).toHaveBeenCalledWith(expect.objectContaining({ sessionId: childSessionId }));
      expect({ startAdmissions, sessionPosts, persistedSessionIds: [...persistedSessions.keys()] }, diagnostics).toEqual({
        startAdmissions: [childSessionId], sessionPosts: [childSessionId], persistedSessionIds: [childSessionId],
      });
      expect(context.sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(mode === 'prewarmed-without-child' || failedStart ? 1 : 0);
      expect(router.replace, diagnostics).toHaveBeenCalledWith(`/session/${childSessionId}?serverId=${scope.serverId}`, expect.anything());
    } finally { await hook.unmount(); }
    if (delayedRetry) {
      context.sessionSpawnNewActionBoundarySpy.mockImplementationOnce(async () => {
        await publishSession('next-session');
        return { ...spawnSuccess('next-session'), executionTarget: { serverId: scope.serverId, machineId: 'm1' } };
      });
      const next = await renderHook(() => context.useCreateNewSession({ ...params,
        managedMachineSelection: null, managedMachineAcquisition: null, onManagedMachineEnrolled: undefined,
        launchUserAttemptId: null, launchIntentSignature: buildNewSessionLaunchIntentSignature({
          draft: params.authoringDraft!, machineId: 'm1', composerDocument: {
            text: params.promptStore.getPrompt(), structuredInputMentions: [], composerAttachments: [],
          }, managedMachineSelection: null, sourceContext: null, selectedSecretReferences: {}, targetServerId: scope.serverId,
        }),
      }));
      try {
        await act(async () => { await next.getCurrent().handleCreateSession({ initialMessage: 'skip', afterCreated }); });
        expect(afterCreated).toHaveBeenLastCalledWith(expect.objectContaining({ sessionId: 'next-session' }));
        const start = context.sessionSpawnNewActionBoundarySpy.mock.calls.at(-1);
        expect(start?.[0].creationKey).toBeDefined();
        expect(start?.[0].creationKey).not.toBe(acquisitionKeys[0]);
        expect({ sessionPosts, persistedSessionIds: [...persistedSessions.keys()] }).toEqual({
          sessionPosts: [childSessionId, 'next-session'], persistedSessionIds: [childSessionId, 'next-session'],
        });
      } finally { await next.unmount(); }
    }
  });

  it('names the shared connection of the chosen model when its key could not be read', async () => {
    const context = await setupCurrentAccountSessionActionHarness(undefined, () => ({
      type: 'error', code: 'spawn_failed', retryable: true,
      launchError: { kind: 'launch_error', code: 'provider_secret_unavailable', message: 'The key of Work gateway can’t be read right now.' },
    }));
    const params = createRetryParams(context.storageState.settings, { draftScope: context.scope,
      targetServerId: context.scope.serverId, allowedTargetServerIds: [context.scope.serverId], permissionMode: 'read-only',
      sharedModelConnection: { connectionName: 'Work gateway', sharedBy: 'Ada' } });
    const hook = await renderHook(() => context.useCreateNewSession(params));
    await act(async () => { await hook.getCurrent().handleCreateSession(); });
    const failure = readStartFailure(hook.getCurrent());
    expect(failure.text).toContain('settingsProviders.errors.keyUnreadableSharedNamed');
    expect(failure.retry).toBeTypeOf('function');
    await hook.unmount();
  });

  it('retains the terminal creation explanation and its typed Technical details', async () => {
    const launchMessage = 'The workspace could not be prepared';
    const context = await setupCurrentAccountSessionActionHarness(undefined, () => ({
      type: 'error', code: 'spawn_failed', retryable: false,
      launchError: { kind: 'launch_error', code: 'workspace_preparation_failed',
        message: launchMessage,
        failureCause: { phase: 'client_start', failureReason: 'unknown' } },
    }));
    const params = createRetryParams(context.storageState.settings, { draftScope: context.scope,
      targetServerId: context.scope.serverId, allowedTargetServerIds: [context.scope.serverId], permissionMode: 'read-only' });
    const hook = await renderHook(() => context.useCreateNewSession(params));
    await act(async () => { await hook.getCurrent().handleCreateSession(); });
    expect(context.modalAlertSpy).not.toHaveBeenCalled();
    const failure = readStartFailure(hook.getCurrent());
    expect(failure.text).toContain(launchMessage);
    expect(failure.text).not.toContain('workspace_preparation_failed');
    expect(failure.text).not.toContain('spawn_failed');
    await act(async () => { failure.openDetails(); });
    const details = context.modalAlertSpy.mock.calls.at(-1);
    expect(details?.[0]).toBe('approvals.technicalDetails');
    expect(details?.[1]).toContain('spawn_failed');
    expect(details?.[1]).toContain('session.launch.client_start');
    expect(details?.[1]).toContain('workspace_preparation_failed');
    await hook.unmount();
  });

  it('explains an unavailable Agent before any Session creation', async () => {
    const { useCreateNewSession, modalAlertSpy, storageState, sessionSpawnNewActionBoundarySpy } = await setupHarness();
    const params = createRetryParams(storageState.settings, {
      spawnBackendTarget: { kind: 'backend', backendId: 'missing-plugin-agent' },
    });
    const hook = await renderHook(() => useCreateNewSession(params));
    await act(async () => { await hook.getCurrent().handleCreateSession(); });
    expect(modalAlertSpy.mock.calls.at(-1)?.[1]).toContain('agent_unavailable');
    expect(modalAlertSpy.mock.calls.at(-1)?.[1]).toContain('newSession.agentUnavailable');
    expect(sessionSpawnNewActionBoundarySpy).not.toHaveBeenCalled();
    await hook.unmount();
  });

  it.each([
    ['string', 'Draft commit refused', 'action_failed', 'newSession.failedToStart'],
    ['typed object', { ok: false, error: 'Draft revision is unavailable', message: 'Draft revision is unavailable', errorCode: 'draft_revision_unavailable' }, 'draft_revision_unavailable', 'Draft revision is unavailable'],
  ])('preserves a %s rejection from submitted authoring', async (_kind, cause, code, reason) => {
    const { useCreateNewSession, modalAlertSpy, storageState } = await setupHarness();
    const params = createRetryParams(storageState.settings, {
      flushAuthoringDraft: () => { throw cause; },
    });
    const hook = await renderHook(() => useCreateNewSession(params));
    await act(async () => { await hook.getCurrent().handleCreateSession(); });
    // The typed refusal's own sentence leads; its code stays behind Technical details.
    const failure = readStartFailure(hook.getCurrent());
    expect(failure.text).toBe(reason);
    failure.openDetails();
    expect(modalAlertSpy.mock.calls.at(-1)?.[1]).toContain(code);
    await hook.unmount();
  });

  it('keeps the readiness refusal cause before launch admission', async () => {
    const { useCreateNewSession, modalAlertSpy, storageState } = await setupHarness();
    const params = createRetryParams(storageState.settings, {
      requireConnectedAccountDefaultsReady: () => { throw new Error('Provider catalog is offline'); },
    });
    const hook = await renderHook(() => useCreateNewSession(params));
    await act(async () => { await hook.getCurrent().handleCreateSession(); });
    expect(modalAlertSpy.mock.calls.at(-1)?.[1]).toContain('Provider catalog is offline');
    expect(modalAlertSpy.mock.calls.at(-1)?.[1]).toContain('action_failed');
    await hook.unmount();
  });

  it('requires vendor consent for a known missing CLI and restores the editable draft when declined', async () => {
    const { useCreateNewSession, sessionSpawnNewActionBoundarySpy, storageState, modalAlertSpy, scope } = await setupCurrentAccountSessionActionHarness();
    const { machineAgentInventoryStore } = await import('@/agents/machineAgents/machineAgentInventoryStore');
    const { serverAccountScopedResourceKey } = await import('@/sync/domains/scope/serverAccountScope');
    const key = serverAccountScopedResourceKey(scope, 'machine-agents', 'm1');
    const item = { agentId: 'claude', title: 'Claude', installed: false, version: null, latestVersion: null,
      update: { supported: false, command: null }, signIn: { status: 'unknown' as const, loginSupport: 'login_terminal' as const },
      platform: { supported: true as const }, install: { available: true, mode: 'vendor_recipe' as const, sizeBytes: null, guideUrl: null }, dependencies: [] };
    machineAgentInventoryStore.publish(key, { status: 'ready', items: [item], lastCheckedAt: Date.now() });
    const { Modal } = await import('@/modal');
    const confirm = vi.mocked(Modal.confirm);
    confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const { getSessionDraftSnapshot, writeNewSessionDraft } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
    const { useNewSessionComposerDocument } = approvalAttachmentModules[2];
    const draftId = 'canceled-vendor-consent';
    writeNewSessionDraft({ scope, draftId, patch: { text: 'Read this project' }, materializationIntent: 'userEdit' });
    const promptStore = createNewSessionPromptStore('Read this project');
    const persistedAttachments: readonly import('@happier-dev/protocol/runtime/input/composerAttachmentV1').ComposerAttachmentDraftV1[] = [];
    const composerAttachmentEntriesById = {};
    const canSubmitRef = { current: true };
    const hook = await renderHook(() => {
      const [isCreating, setIsCreating] = React.useState(false);
      const composerDocument = useNewSessionComposerDocument({
        draftId, draftScope: scope, promptStore, persistedAttachments, composerAttachmentEntriesById,
        scopeKey: `consent:${scope.serverId}:${scope.accountId}`, canSubmitRef, isSubmitting: isCreating,
      });
      const creator = useCreateNewSession(createRetryParams(storageState.settings, {
        agentType: 'claude', modelMode: 'claude-haiku-4-5', promptStore, draftId, draftScope: scope,
        targetServerId: scope.serverId, allowedTargetServerIds: [scope.serverId], setIsCreating,
      }));
      return { ...creator, isCreating, composerDocument };
    });
    try {
      await act(async () => { await hook.getCurrent().handleCreateSession(); });
      expect(sessionSpawnNewActionBoundarySpy).not.toHaveBeenCalled();
      expect(confirm, JSON.stringify({ alerts: modalAlertSpy.mock.calls, spawnCount: sessionSpawnNewActionBoundarySpy.mock.calls.length })).toHaveBeenCalledTimes(1);
      expect(hook.getCurrent().isCreating, 'Cancel must unlock the New Session composer').toBe(false);
      expect(hook.getCurrent().composerDocument.readCurrentDocumentSnapshot()).toMatchObject({
        text: 'Read this project', state: { editable: true, submitting: false, submittable: true },
      });
      expect(promptStore.getPrompt()).toBe('Read this project');
      expect(readDraftComposerText(getSessionDraftSnapshot(scope, { kind: 'newSession', draftId }))).toBe('Read this project');
      promptStore.setPrompt('Read this project and explain it');
      await act(async () => { await hook.getCurrent().handleCreateSession(); });
      expect(sessionSpawnNewActionBoundarySpy.mock.calls[0]?.[0]).toMatchObject({
        agentInstallConsent: { vendorRecipe: true },
      });
    } finally {
      await hook.unmount();
    }
  });

  it('installs the chosen Agent on a new computer without a question, repeats exactly that Start on Retry and sends a changed one as new', async () => {
    const context = await setupCurrentAccountSessionActionHarness();
    const { useCreateNewSession, storageState, sessionSpawnNewActionBoundarySpy, scope } = context;
    const { Modal } = await import('@/modal');
    const { getServerProfileById } = await import('@/sync/domains/server/serverProfiles');
    const { createExternalActionAccountHttpBoundary } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
    const { createManagedMachineSelectionDraft } = await import('@/sync/domains/state/newSessionManagedMachineDraft');
    const { buildNewSessionAuthoringDraftFromResolvedInputs } = await import('@/components/sessions/authoring/draft/sessionAuthoringDraftAdapters');
    const { ManagedAcquireInputV1Schema, managedMachineActionEndpointPathV1 } = await import('@happier-dev/protocol/machines/managed/actionsV1');
    const { writeNewSessionDraft } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
    const profile = getServerProfileById(scope.serverId);
    if (!profile?.serverIdentityId) throw new Error('Expected the restored Home identity');
    const acquireRequests: import('@happier-dev/protocol/machines/managed/actionsV1').ManagedAcquireInputV1[] = [];
    const requestIds: Array<string | undefined> = [];
    // What Home answers when it is asked for the earlier try's computer.
    let left: 'none' | 'live' | 'unreachable' = 'none';
    const boundary = await createExternalActionAccountHttpBoundary({
      serverUrl: profile.serverUrl, serverIdentityId: profile.serverIdentityId, accountId: scope.accountId,
      machineId: 'controller', actionId: 'machines.managed.acquire', tokenEpoch: 0,
      execute: (input, { requestId }) => { acquireRequests.push(ManagedAcquireInputV1Schema.parse(input)); requestIds.push(requestId); return null; },
      failure: () => ({ errorCode: 'policy_denied_field', error: 'policy_denied_field' }),
    });
    const managedActionRequests: string[] = [];
    context.additionalBoundary.http = async (url, init) => {
      if (url.pathname.startsWith('/v1/actions/machines.managed.') || url.pathname.startsWith('/v1/actions/action.operations.')) managedActionRequests.push(url.pathname);
      if (url.pathname === managedMachineActionEndpointPathV1('machines.managed.get')) {
        if (left === 'unreachable') throw new TypeError('Network request failed');
        return left === 'none' ? Response.json({ code: 'managed_not_found' }, { status: 404 })
          : Response.json({ id: 'left-behind', homeId: profile.serverIdentityId, custodianAccountId: scope.accountId, launch, controller,
            allocation: 'bound', resource: { contributionRef: launch.provider, schemaVersion: 1, value: { nativeId: 'left-behind' } },
            creationState: 'active', desired: 'start', desiredWhen: 'now', intentRevision: 0,
            retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false });
      }
      return boundary.handle(url, init);
    };
    const launch = { provider: { pluginId: 'custom.compute', localId: 'native' }, schemaVersion: 1, name: 'Guest', choices: {} };
    const controller = { machineId: boundary.machine.id, installationId: boundary.machine.installationId! };
    const selection = createManagedMachineSelectionDraft({
      enrollmentIdentity: { kind: 'guestProcess', role: 'sandbox' },
      selection: { kind: 'one-off', homeId: profile.serverIdentityId, launch, controller, retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false },
      receipt: { launch, controller, optionStatus: 'current', prerequisites: [], billing: { location: 'local', stoppedBilling: 'not-billed' },
        retentionCapabilities: { supportedIntents: ['start', 'stop', 'delete'] }, retention: { kind: 'until-delete' }, wakeOnAcceptedMessage: false },
    });
    const draftId = 'managed-vendor-consent';
    const text = 'Read this project on the new Machine';
    writeNewSessionDraft({ scope, draftId, patch: { text }, materializationIntent: 'userEdit' });
    const promptStore = createNewSessionPromptStore(text);
    const target = { kind: 'agent', identity: { pluginId: 'happier.agent.claude', localId: 'claude' } } as const;
    const confirm = vi.mocked(Modal.confirm);
    const onEnrolled = vi.fn();
    let launchIntentSignature = 'claude-on-guest';
    const hook = await renderHook(() => useCreateNewSession(createRetryParams(storageState.settings, {
      launchIntentSignature,
      draftId, draftScope: scope, targetAccountScope: scope, targetServerId: scope.serverId, allowedTargetServerIds: [scope.serverId],
      agentType: 'claude', backendTarget: target, spawnBackendTarget: target, promptStore,
      managedMachineSelection: selection, managedMachineAcquisition: null, selectedMachineId: null, selectedMachine: null,
      authoringDraft: buildNewSessionAuthoringDraftFromResolvedInputs({ directory: '/tmp', prompt: text, agentTarget: target, connectedServices: null }),
      onManagedMachineAcquisitionChange: () => {}, onManagedMachineEnrolled: onEnrolled,
    })));
    try {
      await act(async () => { await hook.getCurrent().handleCreateSession(); });
      expect(acquireRequests, JSON.stringify({ progress: hook.getCurrent().managedMachineCreationProgress, managedActionRequests })).toHaveLength(1);
      expect(acquireRequests[0]).toMatchObject({ agentStart: { agentInstallConsent: { vendorRecipe: true } } });
      expect(sessionSpawnNewActionBoundarySpy).not.toHaveBeenCalled();
      expect(onEnrolled).not.toHaveBeenCalled();
      // No computer exists yet. Retry sends the same Start, and its card starts afresh.
      expect(hook.getCurrent().managedMachineCreationProgress).toMatchObject({ kind: 'failed', code: 'policy_denied_field' });
      const pressedAt = Date.now();
      await vi.waitFor(() => expect(Date.now()).toBeGreaterThan(pressedAt + 1));
      act(() => { void hook.getCurrent().handleCreateSession(); });
      expect(hook.getCurrent().managedMachineCreationProgress).toEqual({ kind: 'acquiring' });
      await act(async () => { await vi.waitFor(() => expect(acquireRequests).toHaveLength(2)); });
      await vi.waitFor(() => expect(hook.getCurrent().managedMachineCreationProgress).toMatchObject({ kind: 'failed', code: 'policy_denied_field' }));
      expect(acquireRequests[1]).toEqual(acquireRequests[0]);
      expect(requestIds[1]).toBe(requestIds[0]);
      // Another choice since then is another Start. Home holds no computer of the refused one, so it goes out under its own request.
      launchIntentSignature = 'changed-since';
      await hook.rerender();
      promptStore.setPrompt('Only list the tests');
      await act(async () => { await hook.getCurrent().handleCreateSession(); });
      expect(acquireRequests).toHaveLength(3);
      expect(acquireRequests[2]).toMatchObject({ agentStart: { initialInput: { text: 'Only list the tests' } } });
      expect(requestIds[2]).not.toBe(requestIds[0]);
      expect(hook.getCurrent().managedMachineCreationProgress).not.toHaveProperty('keepsEdits');
      // While Home can't say what that try left, nothing is sent and the request is kept.
      left = 'unreachable';
      launchIntentSignature = 'changed-while-uncertain';
      await hook.rerender();
      promptStore.setPrompt('Edited while uncertain');
      await act(async () => { await hook.getCurrent().handleCreateSession(); });
      expect(acquireRequests).toHaveLength(3);
      const { describeManagedCreationProgress } = await import('@/components/settings/machines/managed/managedCreationProgressPresentation');
      const { t } = await import('@/text');
      expect(describeManagedCreationProgress('Guest', hook.getCurrent().managedMachineCreationProgress).failureMessage, JSON.stringify(hook.getCurrent().managedMachineCreationProgress)).toBe(t('settingsPlugins.targetSelection.unreachableThisHome'));
      // Home holds its computer: that Start is repeated as it was sent, and the edit stays with the person.
      left = 'live';
      await act(async () => { await hook.getCurrent().handleCreateSession(); });
      expect(hook.getCurrent().managedMachineCreationProgress).toMatchObject({ kind: 'failed', code: 'policy_denied_field', keepsEdits: true });
      expect(acquireRequests).toHaveLength(4);
      expect(acquireRequests[3]).toEqual(acquireRequests[2]);
      expect(requestIds[3]).toBe(requestIds[2]);
      expect(promptStore.getPrompt()).toBe('Edited while uncertain');
      // Another edit still repeats the original.
      launchIntentSignature = 'changed-again';
      await hook.rerender();
      await act(async () => { await hook.getCurrent().handleCreateSession(); });
      expect(acquireRequests).toHaveLength(5);
      expect(acquireRequests[4]).toEqual(acquireRequests[2]);
      expect(requestIds[4]).toBe(requestIds[2]);
      // The kept Start ends with the sign-in that sent it: after signing in again nothing is repeated.
      left = 'none';
      const { TokenStorage } = await import('@/auth/storage/tokenStorage');
      const signIn = { serverId: profile.id };
      const credentials = await TokenStorage.getCredentialsForServerUrl(profile.serverUrl, signIn);
      if (!credentials) throw new Error('Expected the signed-in Account');
      await act(async () => {
        await TokenStorage.removeCredentialsForServerUrl(profile.serverUrl, signIn);
        await TokenStorage.setCredentialsForServerUrl(profile.serverUrl, signIn, credentials);
      });
      await act(async () => { await hook.getCurrent().handleCreateSession(); });
      expect(acquireRequests).toHaveLength(6);
      expect(acquireRequests[5]).toMatchObject({ agentStart: { initialInput: { text: 'Edited while uncertain' } } });
      expect(confirm).not.toHaveBeenCalled();
    } finally { await hook.unmount(); }
  });

  it.each([
    { status: 'pending' as const, requestId: 'manual:optional-update-pending' },
    { status: 'failed' as const, requestId: 'manual:optional-update-failed' },
    { status: 'pending' as const, requestId: undefined },
  ])('creates the Session and passively shows the optional Agent update notice ($status, $requestId)', async ({ status, requestId }) => {
    const { useCreateNewSession, sessionSpawnNewActionBoundarySpy, storageState, modalAlertSpy, scope } = await setupCurrentAccountSessionActionHarness();
    const { readPresentationNotice, retirePresentationNotice } = await import('@/components/sessions/presentation/presentationNotices');
    retirePresentationNotice();
    const sessionId = `session-update-${status}`;
    storageState.applySessions([createSessionFixture({ id: sessionId, serverId: scope.serverId, encryptionMode: 'plain' })]);
    sessionSpawnNewActionBoundarySpy.mockResolvedValueOnce({ ...spawnSuccess(sessionId),
      executionTarget: { serverId: scope.serverId, machineId: 'm1' }, agentUpdate: { agentId: 'codex', status, ...(requestId ? { requestId } : {}) } });
    const router = { push: vi.fn(), replace: vi.fn() };
    let launchRequestId: string | null = null;
    const hook = await renderHook(() => useCreateNewSession(createRetryParams(storageState.settings, {
      router, draftScope: scope, targetServerId: scope.serverId, allowedTargetServerIds: [scope.serverId],
      onLaunchUserAttemptIdChange: value => { if (value) launchRequestId = value; },
    })));
    try {
      await act(async () => { await hook.getCurrent().handleCreateSession(); });
      await vi.waitFor(() => expect(router.replace).toHaveBeenCalledWith(`/session/${sessionId}?serverId=${scope.serverId}`, expect.anything()));
      expect(sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(1);
      expect(modalAlertSpy).not.toHaveBeenCalled();
      const actualRequestId = requestId ?? launchRequestId;
      expect(actualRequestId).toBeTruthy();
      expect(readPresentationNotice()).toMatchObject({ severity: 'warning',
        message: expect.stringContaining(`session.startFailure.requestId:${actualRequestId}`) });
    } finally { retirePresentationNotice(); await hook.unmount(); }
  });

  it.each([
    { latestVersion: '2.0.0', signInStatus: 'signedIn' as const },
    { latestVersion: '2.1.0', signInStatus: 'signedIn' as const },
    { latestVersion: '2.1.0', signInStatus: 'signedOut' as const },
  ])('starts an installed vendor Agent without install consent (latest $latestVersion, $signInStatus)', async ({ latestVersion, signInStatus }) => {
    const { useCreateNewSession, sessionSpawnNewActionBoundarySpy, storageState, scope, modalAlertSpy, machineAccess } = await setupCurrentAccountSessionActionHarness({ accountId: 'machine-owner', displayName: 'Alex' });
    const { machineAgentInventoryStore } = await import('@/agents/machineAgents/machineAgentInventoryStore');
    const { serverAccountScopedResourceKey } = await import('@/sync/domains/scope/serverAccountScope');
    const { Modal } = await import('@/modal');
    const key = serverAccountScopedResourceKey(scope, 'machine-agents', 'm1');
    const item = { agentId: 'claude', title: 'Claude', installed: true, version: '2.0.0', latestVersion,
      update: { supported: true, command: null }, signIn: { status: signInStatus, loginSupport: 'login_terminal' as const },
      platform: { supported: true as const }, install: { available: true, mode: 'vendor_recipe' as const, sizeBytes: null, guideUrl: null }, dependencies: [] };
    machineAgentInventoryStore.publish(key, { status: 'ready', items: [item], lastCheckedAt: Date.now() });
    const hook = await renderHook(() => useCreateNewSession(createRetryParams(storageState.settings, {
      agentType: 'claude', selectedMachine: createMachineFixture({ id: 'm1', access: machineAccess }),
      draftScope: scope, targetServerId: scope.serverId, allowedTargetServerIds: [scope.serverId],
    })));
    try {
      await act(async () => { await hook.getCurrent().handleCreateSession(); });
      expect(Modal.confirm).not.toHaveBeenCalled();
      expect(sessionSpawnNewActionBoundarySpy, JSON.stringify(modalAlertSpy.mock.calls)).toHaveBeenCalled();
      expect(sessionSpawnNewActionBoundarySpy.mock.calls[0]?.[0].agentInstallConsent).toBeUndefined();
    } finally {
      await hook.unmount();
      machineAgentInventoryStore.publish(key, { status: 'idle', items: [{ ...item, installed: false }], lastCheckedAt: null });
    }
  });

  it.each([false, true])('submits an own-UI attachment launch with no approval Artifact (saved Ask: %s)', async askOnUi => {
    const launch = await setupApprovalAttachmentLaunch(askOnUi);
    expect(launch.hook.getCurrent().attachments.attachmentsUploadsEnabled).toBe(true);
    expect(launch.hook.getCurrent().reconciliation.launchApproval.pending).toBeNull();
    if (askOnUi) {
      const { Modal } = await import('@/modal');
      expect(vi.mocked(Modal.show).mock.calls[0]?.[0].props).toMatchObject({ confirmLabel: 'sessionGettingStarted.steps.createSession.copyLabel' });
      expect(launch.hook.getCurrent().isCreating, 'Native consent retains the submitted launch').toBe(true);
      expect(launch.creationSettled).toBe(false);
      expect(launch.settlement).not.toHaveBeenCalled();
      expect(launch.uploadedBytes).toEqual([]);
      expect(launch.submittedMessages).toEqual([]);
      expect(launch.sessionSpawnNewActionBoundarySpy).not.toHaveBeenCalled();
      expect(readDraftComposerText(launch.draftSnapshot())).toBe('Inspect the attached note');
      await act(async () => { launch.decide(true); });
    }
    await launch.waitForCreation();
    await vi.waitFor(() => expect(launch.settlement, JSON.stringify({ alerts: launch.modalAlertSpy.mock.calls,
      rpcMethods: launch.observedRpcMethods })).toHaveBeenCalledWith({ status: 'accepted', sessionId: 'approved-note-session' }));
    expect(launch.confirm).toHaveBeenCalledTimes(askOnUi ? 1 : 0);
    expect(launch.artifacts.list()).toEqual([]);
    expect(launch.uploadedBytes).toEqual([...new TextEncoder().encode('hello')]);
    expect(launch.submittedMessages).toEqual([expect.objectContaining({ content: expect.objectContaining({
      t: 'plain', v: expect.objectContaining({
        content: { type: 'text', text: 'Inspect the attached note' },
        meta: expect.objectContaining({ happier: { kind: 'attachments.v1', payload: {
          attachments: [expect.objectContaining({ id: 'note-file', path: '.happier/uploads/note.txt', name: 'note.txt', sizeBytes: 5 })],
        } } }),
      }),
    }) })]);
    await vi.waitFor(() => expect(readDraftComposerText(launch.draftSnapshot()) ?? '').toBe(''));
    expect(launch.fileDrafts()).toEqual([]);
    expect(launch.sessionSpawnNewActionBoundarySpy).toHaveBeenCalledOnce();
    await launch.hook.unmount();
  });

  it('keeps the submitted attachment draft editable after native launch consent is declined', async () => {
    const launch = await setupApprovalAttachmentLaunch();
    expect(launch.settlement).not.toHaveBeenCalled();
    await act(async () => { launch.decide(false); });
    await launch.waitForCreation();
    expect(launch.settlement).toHaveBeenCalledWith({ status: 'rejected' });
    expect(launch.hook.getCurrent().isCreating).toBe(false);
    expect(launch.uploadedBytes).toEqual([]);
    expect(launch.submittedMessages).toEqual([]);
    expect(readDraftComposerText(launch.draftSnapshot())).toBe('Inspect the attached note');
    expect(launch.fileDrafts()).toHaveLength(1);
    expect(launch.router.replace).not.toHaveBeenCalled();
    expect(launch.sessionSpawnNewActionBoundarySpy).not.toHaveBeenCalled();
    expect(launch.artifacts.list()).toEqual([]);
    await launch.hook.unmount();
  });

  it('keeps a late native launch confirmation from acting after the original surface unmounts', async () => {
    const launch = await setupApprovalAttachmentLaunch();
    expect(launch.creationSettled).toBe(false);
    await launch.hook.unmount();
    await act(async () => { launch.decide(true); });
    await launch.waitForCreation();
    expect(launch.uploadedBytes).toEqual([]);
    expect(launch.submittedMessages).toEqual([]);
    expect(readDraftComposerText(launch.draftSnapshot())).toBe('Inspect the attached note');
    expect(await launch.reopenFileDrafts()).toMatchObject([{ id: 'note-file', source: { kind: 'memory', bytes: new TextEncoder().encode('hello') } }]);
    expect(launch.router.replace).not.toHaveBeenCalled();
    expect(launch.sessionSpawnNewActionBoundarySpy).not.toHaveBeenCalled();
    expect(launch.artifacts.list()).toEqual([]);
  });

  it('commits submitted authoring before capturing launch revisions and keeps later edits after completion', async () => {
    const { useCreateNewSession, sessionSpawnNewActionBoundarySpy, storageState, scope } = await setupTaskHarness();
    const { writeNewSessionAuthoringDraftToRepository, readNewSessionDraftFromRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
    const { writeNewSessionDraft, getSessionDraftSnapshot } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
    const draftId = 'submitted-selections-draft';
    const submitted = {
      input: '', selectedMachineId: 'm1', selectedPath: '/submitted', targetServerId: scope.serverId,
      selectedProfileId: null, selectedSecretId: null, agentType: 'codex', permissionMode: 'read-only',
      modelSelection: { v: 1, ref: { agentTargetKey: 'agent:happier.agent.codex/codex', providerConnectionId: null, modelId: 'gpt-5.5' }, updatedAt: 10 },
      acpSessionModeId: null, updatedAt: Date.now(),
    } satisfies import('@/sync/domains/state/persistence').NewSessionDraft;
    writeNewSessionDraft({ scope, draftId, patch: { text: 'Original draft' }, materializationIntent: 'userEdit' });
    writeNewSessionAuthoringDraftToRepository({ scope, draftId, draft: { ...submitted, selectedPath: '/older', permissionMode: 'default', modelSelection: null } });
    expect(readNewSessionDraftFromRepository({ scope, draftId })?.selectedPath).toBe('/older');
    const creation = createDeferred<void>();
    const enteredSpawn = createDeferred<void>();
    sessionSpawnNewActionBoundarySpy.mockImplementationOnce(async () => {
      enteredSpawn.resolve(undefined);
      await creation.promise;
      harness.storageState.applySessions([createSessionFixture({ id: 'submitted-session', serverId: scope.serverId, encryptionMode: 'plain' })]);
      return { ...spawnSuccess('submitted-session'), executionTarget: { serverId: scope.serverId, machineId: 'm1' } };
    });
    const params = createRetryParams(storageState.settings, {
      draftId, draftScope: scope, targetServerId: scope.serverId, allowedTargetServerIds: [scope.serverId],
      selectedPath: submitted.selectedPath, permissionMode: submitted.permissionMode,
      modelMode: submitted.modelSelection.ref.modelId,
      flushAuthoringDraft: () => writeNewSessionAuthoringDraftToRepository({ scope, draftId, draft: submitted }),
    });
    const hook = await renderHook(() => useCreateNewSession(params));
    const settled = createDeferred<void>();
    let createPromise: Promise<void> | void | null = null;
    await act(async () => {
      createPromise = hook.getCurrent().handleCreateSession({ initialMessage: 'skip', onAfterCreatedSettled: () => settled.resolve(undefined) });
      await enteredSpawn.promise;
    });
    expect(readNewSessionDraftFromRepository({ scope, draftId })).toMatchObject({
      selectedPath: submitted.selectedPath, permissionMode: submitted.permissionMode, modelSelection: submitted.modelSelection,
    });
    // A later text edit is a successor, whereas the submitted selection fields
    // must be cleared with the accepted launch, not misclassified as successors.
    writeNewSessionDraft({ scope, draftId, patch: { text: 'Follow up after launch' }, materializationIntent: 'userEdit' });
    creation.resolve(undefined);
    // Acceptance is reported before the launch owner finishes revision-safe clearing.
    await act(async () => { await createPromise; });
    await settled.promise;
    const snapshot = getSessionDraftSnapshot(scope, { kind: 'newSession', draftId });
    expect(readDraftComposerText(snapshot)).toBe('Follow up after launch');
    if (snapshot?.document.target.kind !== 'newSession') throw new Error('Expected successor draft');
    expect(snapshot.document.target.authoring).not.toHaveProperty('directory');
    expect(snapshot.document.target.authoring).not.toHaveProperty('permissionMode');
    expect(snapshot.document.target.authoring).not.toHaveProperty('modelSelection');
    await hook.unmount();
  });

  it('ignores retired Zen launch metadata and leaves task links with the Tasks orchestrator', async () => {
    const { useCreateNewSession, sessionSpawnNewActionBoundarySpy, storageState, todoKv, scope } = await setupTaskHarness();
    const { storage } = await import('@/sync/domains/state/storageStore');
    const { encodeBase64StoredJsonContentEnvelope } = await import('@/sync/encryption/base64StoredJsonContent');
    const { seedNewSessionDraftV1 } = await import('@/components/sessions/new/newSessionDraftSeed');
    const { readNewSessionDraftFromRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
    const source = { kind: 'zen_task', taskId: 'task-1', scope, title: 'Fix task' } as const;
    const todo = { id: source.taskId, title: source.title, done: false, createdAt: 1, updatedAt: 1 };
    storage.getState().applyTodos({ todos: { [todo.id]: todo }, undoneOrder: [todo.id], doneOrder: [], versions: {} });
    todoKv.items.set('todo.task-1', { key: 'todo.task-1', value: encodeBase64StoredJsonContentEnvelope({ t: 'plain', v: todo }), version: 1 });
    const draftId = seedNewSessionDraftV1({
      scope, seed: { prompt: { text: 'Fix task', mode: 'replace' },
        placement: { kind: 'exactTarget', serverId: scope.serverId, machineId: 'm1', directory: '/tmp' } },
      createDraftId: () => 'retired-task-draft',
    })!;
    storage.setState({ sessions: { ...storage.getState().sessions, 'task-session': createSessionFixture({ id: 'task-session', serverId: scope.serverId }) } });
    sessionSpawnNewActionBoundarySpy.mockResolvedValue({ ...spawnSuccess('task-session'), executionTarget: { serverId: scope.serverId, machineId: 'm1' } });
    const params = createRetryParams(storageState.settings, {
      draftId, promptStore: createNewSessionPromptStore('Fix task'),
      draftScope: scope, targetServerId: scope.serverId, allowedTargetServerIds: [scope.serverId],
      // Retained callers cannot revive the retired task-specific completion path.
      ...{ zenTaskSource: source }, targetAccountScope: scope,
    });
    const hook = await renderHook(() => useCreateNewSession(params));
    const afterCreated = vi.fn(async () => {});
    await act(async () => { await hook.getCurrent().handleCreateSession({ afterCreated }); });
    await flushHookEffects({ cycles: 8, turns: 4 });
    expect(sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(1);
    expect(todoKv.writes).toEqual([]);
    expect(storage.getState().todoState!.todos['task-1']).not.toHaveProperty('linkedSessions');
    expect(afterCreated).toHaveBeenCalledTimes(1);
    await expectSubmittedDraftRetired(scope, draftId);
    await hook.unmount();
  });

  it('refuses a deleted task or a foreign Account/Home instead of recreating or retargeting it', async () => {
    const { todoKv, scope } = await setupTaskHarness();
    const { linkTaskToSession } = await import('@/sync/domains/todos/taskSessionLink');
    const source = { taskId: 'deleted', scope, title: 'Deleted task' } as const;
    const link = { source, session: { scope, sessionId: 'accepted-session' } };
    // The new link contract is an intent, not a replacement map.
    const linkIntent = linkTaskToSession;
    await expect(linkIntent(link)).rejects.toMatchObject({ code: 'task_deleted' });
    await expect(linkIntent({ ...link, source: { ...source, scope: { ...scope, accountId: 'foreign' } } })).rejects.toMatchObject({ code: 'task_scope_mismatch' });
    await expect(linkIntent({ ...link, source: { ...source, scope: { ...scope, serverId: 'foreign' } } })).rejects.toMatchObject({ code: 'task_scope_mismatch' });
    expect(todoKv.writes).toEqual([]);
  });

  it('retries a Temporary-computer follow-up without reviving retired task linking or another activation', async () => {
    const { useCreateNewSession, todoKv, scope, storageState, sessionSpawnNewActionBoundarySpy } = await setupTaskHarness();
    const { storage } = await import('@/sync/domains/state/storageStore');
    const { seedNewSessionDraftV1 } = await import('@/components/sessions/new/newSessionDraftSeed');
    const { readNewSessionDraftFromRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
    const { buildNewSessionAuthoringDraftFromResolvedInputs } = await import('@/components/sessions/authoring/draft/sessionAuthoringDraftAdapters');
    const source = { kind: 'zen_task', taskId: 'temporary-task', title: 'Temporary task', scope } as const;
    const todo = { id: source.taskId, title: source.title, done: false, createdAt: 1, updatedAt: 1 };
    storage.getState().applyTodos({ todos: { [todo.id]: todo }, undoneOrder: [todo.id], doneOrder: [], versions: {} });
    const draftId = seedNewSessionDraftV1({ scope, seed: { prompt: { text: todo.title, mode: 'replace' } }, createDraftId: () => 'temporary-task-draft' })!;
    storage.setState({ sessions: { ...storage.getState().sessions, 'temporary-session': createSessionFixture({ id: 'temporary-session', serverId: scope.serverId }) } });
    const settlements: Array<import('./useCreateNewSession').TemporaryComputerCreatorSettlement> = [];
    const params = createRetryParams(storageState.settings, {
      draftScope: scope, draftId, targetServerId: scope.serverId, allowedTargetServerIds: [scope.serverId],
      temporaryComputerTargetScope: scope,
      ...{ zenTaskSource: source }, targetAccountScope: scope,
      authoringDraft: buildNewSessionAuthoringDraftFromResolvedInputs({
        executionTarget: { kind: 'temporary_computer', serverId: scope.serverId, artifactTarget: 'linux-x64', workspace: { kind: 'choose_on_endpoint' } },
        directory: '', prompt: todo.title, connectedServices: null,
      }),
      // Remote activation settles later. Exercise the actual accepted-Session
      // settlement port rather than substituting completion or task logic.
      temporaryComputerLaunch: async (_submission, settlement) => { settlements.push(settlement); },
    });
    const hook = await renderHook(() => useCreateNewSession(params));
    const afterCreated = vi.fn(async () => {}).mockRejectedValueOnce(new Error('follow_up_unavailable'));
    await act(async () => {
      await hook.getCurrent().handleCreateSession({
        afterCreated,
        temporaryComputerSubmission: {
          composer: {
            revision: 1, ref: { kind: 'newSession', instanceId: draftId }, text: todo.title,
            references: [], attachments: [], layout: 'wrap',
            capabilities: { text: true, references: true, attachments: true, submit: true },
            state: { focused: false, editable: true, submittable: true, submitting: false, running: false },
          },
          reviewComments: null, attachmentDrafts: [],
          attachmentDestination: { uploadLocation: 'workspace', workspaceRelativeDir: '.happier/uploads', vcsIgnoreStrategy: 'git_info_exclude', vcsIgnoreWritesEnabled: true },
          maxFileBytes: 1024,
        },
      });
    });
    expect(settlements).toHaveLength(1);
    await act(async () => {
      await expect(settlements[0]!.complete('temporary-session', [])).rejects.toMatchObject({ stage: 'follow_up' });
    });
    expect(readNewSessionDraftFromRepository({ scope, draftId })).not.toBeNull();
    expect(todoKv.writes).toEqual([]);
    expect(afterCreated).toHaveBeenCalledTimes(1);
    expect(readNewSessionDraftFromRepository({ scope, draftId })?.input).toBe(todo.title);
    await act(async () => { await settlements[0]!.complete('temporary-session', []); });
    expect(todoKv.writes).toEqual([]);
    await act(async () => { await settlements[0]!.complete('temporary-session', []); });
    expect(todoKv.writes).toEqual([]);
    expect(afterCreated).toHaveBeenCalledTimes(2);
    expect(afterCreated).toHaveBeenLastCalledWith(expect.objectContaining({
      sessionId: 'temporary-session', sessionTarget: { ...scope, sessionId: 'temporary-session' },
    }));
    expect(settlements).toHaveLength(1);
    expect(sessionSpawnNewActionBoundarySpy).not.toHaveBeenCalled();
    // No successor edits exist, so acceptance retires the submitted authoring draft.
    await expectSubmittedDraftRetired(scope, draftId);
    await hook.unmount();
  });

  it('keeps same-id Sessions on different Homes distinct and makes repeated link acceptance a no-op', async () => {
    const { todoKv, scope } = await setupTaskHarness();
    const { storage } = await import('@/sync/domains/state/storageStore');
    const { encodeBase64StoredJsonContentEnvelope } = await import('@/sync/encryption/base64StoredJsonContent');
    const { linkTaskToSession, getSessionsForTask } = await import('@/sync/domains/todos/taskSessionLink');
    const source = { taskId: 'task-1', scope, title: 'Task' } as const;
    const todo = { id: source.taskId, title: source.title, done: false, createdAt: 1, updatedAt: 1 };
    storage.getState().applyTodos({ todos: { [todo.id]: todo }, undoneOrder: [todo.id], doneOrder: [], versions: {} });
    todoKv.items.set('todo.task-1', { key: 'todo.task-1', value: encodeBase64StoredJsonContentEnvelope({ t: 'plain', v: todo }), version: 1 });
    const input = { source, session: { scope, sessionId: 'same-id' } };
    const linkIntent = linkTaskToSession;
    await linkIntent(input);
    await linkIntent({ ...input, session: { scope: { serverId: 'server-b', accountId: 'account-b' }, sessionId: 'same-id' } });
    const before = todoKv.items.get('todo.task-1');
    const writeCount = todoKv.writes.length;
    await linkIntent(input);
    expect(todoKv.items.get('todo.task-1')).toEqual(before);
    expect(todoKv.writes).toHaveLength(writeCount);
    expect(getSessionsForTask('task-1')).toEqual(expect.arrayContaining([
      expect.objectContaining({ ...scope, sessionId: 'same-id' }),
      expect.objectContaining({ serverId: 'server-b', accountId: 'account-b', sessionId: 'same-id' }),
    ]));
  });

  it('links E2EE tasks with real Account crypto and rejects mode mismatches before writing', async () => {
    const { todoKv, scope } = await setupTaskHarness({ e2ee: true });
    const { sync } = await import('@/sync/syncEngine');
    const { storage } = await import('@/sync/domains/state/storageStore');
    const { encodeBase64StoredJsonContentEnvelope } = await import('@/sync/encryption/base64StoredJsonContent');
    const { linkTaskToSession, getSessionsForTask } = await import('@/sync/domains/todos/taskSessionLink');
    const source = { taskId: 'e2ee-task', scope, title: 'Private task' } as const;
    const todo = { id: source.taskId, title: source.title, done: false, createdAt: 1, updatedAt: 1 };
    storage.getState().applyTodos({ todos: { [todo.id]: todo }, undoneOrder: [todo.id], doneOrder: [], versions: {} });
    // Raw ciphertext is the pinned 0.2-produced reader input; the real codec owns new writes.
    todoKv.items.set('todo.e2ee-task', { key: 'todo.e2ee-task', value: await sync.encryption!.encryptRaw(todo), version: 1 });
    await linkTaskToSession({ source, session: { scope, sessionId: 'private-session' } });
    const row = todoKv.items.get('todo.e2ee-task')!;
    expect(row.value).not.toContain(source.title);
    expect(await sync.encryption!.decryptRaw(row.value)).toMatchObject({ done: false });
    expect(getSessionsForTask(todo.id)).toEqual([expect.objectContaining({ ...scope, sessionId: 'private-session' })]);
    const writes = todoKv.writes.length;
    todoKv.items.set(row.key, { ...row, value: encodeBase64StoredJsonContentEnvelope({ t: 'plain', v: todo }) });
    await expect(linkTaskToSession({ source, session: { scope, sessionId: 'another' } })).rejects.toMatchObject({ code: 'task_link_failed', cause: { code: 'todo_stored_content_unavailable', reason: 'account_mode_mismatch' } });
    expect(todoKv.writes).toHaveLength(writes);
  });

  it('retries the same creation identity from the daemon-unavailable Retry action', async () => {
    const { useCreateNewSession, sessionSpawnNewActionBoundarySpy, modalAlertSpy, storageState } = await setupHarness();
    const params = createRetryParams(storageState.settings);
    const hook = await renderHook(() => useCreateNewSession(params));
    await act(async () => { await hook.getCurrent().handleCreateSession(); });
    const retry = alertRetry(modalAlertSpy);
    // The daemon rejects a reused Action request id whose input differs, so a
    // later retry of the same attempt must replay byte-identical input.
    vi.setSystemTime(new Date('2026-02-05T00:05:00.000Z'));
    await act(async () => { retry(); });
    await vi.waitFor(() => expect(sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(2));
    expect(sessionSpawnNewActionBoundarySpy.mock.calls[1]?.[0])
      .toEqual(sessionSpawnNewActionBoundarySpy.mock.calls[0]?.[0]);
    await hook.unmount();
  });

  it('submits the pool choice through the Account Action and allows clearing a refused choice', async () => {
    const daemonAdmission = vi.fn((_input: SessionSpawnNewActionAuthoringInputV2): SessionSpawnNewResultV1 => ({
      type: 'error', code: 'target_unavailable', retryable: false,
      failureCause: { phase: 'session.multi_provider_pool', errorClass: 'Error', errorCode: 'multi_provider_pool_unavailable', httpStatus: null },
    }));
    const { useCreateNewSession, modalAlertSpy, storageState, scope, additionalBoundary } = await setupCurrentAccountSessionActionHarness(undefined, daemonAdmission);
    const { MultiProviderPoolV1Schema } = await import('@happier-dev/protocol/connect/multiProviderPoolV1');
    const settings = { ...storageState.settings, multiProviderPoolsV1: [MultiProviderPoolV1Schema.parse({
      id: 'work', label: 'Work', models: [], legs: [
        { group: { service: { pluginId: 'test.provider', localId: 'first' }, groupId: 'one' } },
        { group: { service: { pluginId: 'test.provider', localId: 'second' }, groupId: 'two' } },
      ],
    })] };
    const { storage } = await import('@/sync/domains/state/storageStore');
    storage.getState().applySettingsLocal(settings);
    additionalBoundary.http = async url => url.pathname === '/v2/account/settings'
      ? Response.json({ content: { t: 'plain', v: settings }, version: 1 }) : null;
    const { buildNewSessionAuthoringDraftFromResolvedInputs } = await import('@/components/sessions/authoring/draft/sessionAuthoringDraftAdapters');
    const clear = vi.fn();
    const hook = await renderHook(() => useCreateNewSession(createRetryParams(storageState.settings, {
      draftScope: scope, targetServerId: scope.serverId, allowedTargetServerIds: [scope.serverId],
      authoringDraft: buildNewSessionAuthoringDraftFromResolvedInputs({
        prompt: '', directory: '/tmp', multiProviderPoolId: 'work', connectedServices: null,
      }),
      poolLaunchSelection: { hasExplicitBindings: false, suppliesLaunchRoute: true, clear },
    })));
    await act(async () => { await hook.getCurrent().handleCreateSession(); });
    const authored = daemonAdmission.mock.calls[0]?.[0];
    expect(authored, JSON.stringify(modalAlertSpy.mock.calls)).toMatchObject({ multiProviderPoolId: 'work' });
    expect(authored).not.toHaveProperty('agentTarget');
    expect(authored).not.toHaveProperty('connectedServices');
    expect(modalAlertSpy.mock.calls.at(-1)?.[1]).toContain('multi_provider_pool_unavailable');
    const buttons = modalAlertSpy.mock.calls.at(-1)?.[2] as ReadonlyArray<{ text: string; onPress?: () => void }> | undefined;
    await act(async () => { buttons?.find(button => button.text === 'multiProviderPools.startWithoutPool')?.onPress?.(); });
    expect(clear).toHaveBeenCalledOnce();
    await hook.unmount();
  });

  it('explains an unconfirmed Session birth and waits for Retry on the same launch', async () => {
    const { useCreateNewSession, sessionSpawnNewActionBoundarySpy, modalAlertSpy, storageState } = await setupHarness();
    sessionSpawnNewActionBoundarySpy.mockResolvedValueOnce({ type: 'error', code: 'spawn_failed', retryable: true,
      failureCause: { phase: 'session.creation', errorClass: 'Error', errorCode: 'spawn_failed',
        nativeErrorReason: 'daemon_reconnected_before_session_birth_confirmed', httpStatus: null } });
    let params = createRetryParams(storageState.settings, { transcriptStorage: 'persisted' });
    const hook = await renderHook(() => useCreateNewSession(params));
    await act(async () => { await hook.getCurrent().handleCreateSession(); });
    expect(sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(1);
    expect(modalAlertSpy.mock.calls.at(-1)?.[1]).toContain('newSession.guestReconnectedBeforeSessionConfirmed');
    const retry = alertRetry(modalAlertSpy);
    // The computer woke for this start, so the App now reads what its Agent can do. The daemon refuses other input for the same request.
    params = { ...params, transcriptStorage: 'direct' };
    await hook.rerender();
    await act(async () => { retry(); });
    await vi.waitFor(() => expect(sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(2));
    expect(sessionSpawnNewActionBoundarySpy.mock.calls[1]?.[0])
      .toEqual(sessionSpawnNewActionBoundarySpy.mock.calls[0]?.[0]);
    await hook.unmount();
  });

  it('retains Provider launch errors and their explicit retry alongside Profile refusal presentation', async () => {
    const { useCreateNewSession, sessionSpawnNewActionBoundarySpy, modalAlertSpy, storageState, scope } = await setupTaskHarness({ httpsHome: true });
    const { createProviderErrorV1 } = await import('@happier-dev/protocol/providers/errors');
    const providerError = createProviderErrorV1('provider_not_enabled_on_machine');
    sessionSpawnNewActionBoundarySpy.mockResolvedValue({ type: 'error', code: 'spawn_failed', retryable: false, providerError });
    const hook = await renderHook(() => useCreateNewSession(createRetryParams(storageState.settings, { draftScope: scope,
      targetServerId: scope.serverId, allowedTargetServerIds: [scope.serverId] })));
    try {
      await act(async () => { await hook.getCurrent().handleCreateSession(); });
      expect(sessionSpawnNewActionBoundarySpy.mock.calls, JSON.stringify(modalAlertSpy.mock.calls)).not.toHaveLength(0);
      await vi.waitFor(() => expect(hook.getCurrent().providerLaunchError).toEqual(providerError));
      await act(async () => { hook.getCurrent().retryProviderLaunch(); });
      await vi.waitFor(() => expect(sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(2));
      await vi.waitFor(() => expect(hook.getCurrent().providerLaunchError).toEqual(providerError));
    } finally { await hook.unmount(); }
  });

  it('clears the refused Provider launch after changing the qualified source for the same model', async () => {
    const { useCreateNewSession, modalAlertSpy, storageState, scope } = await setupTaskHarness({ httpsHome: true });
    const { readSpawnAttemptCustodyState } = await import('@/sync/domains/session/spawn/spawnAttemptNonceStore');
    const { createProviderErrorV1 } = await import('@happier-dev/protocol/providers/errors');
    const { buildNewSessionAuthoringDraftFromResolvedInputs } = await import('@/components/sessions/authoring/draft/sessionAuthoringDraftAdapters');
    const { NewSessionEmbeddedHostProvider } = await import('@/components/sessions/new/navigation/newSessionHost');
    const providerError = createProviderErrorV1('provider_not_enabled_on_machine');
    const executeSpawnAction = vi.fn<import('@/sync/ops/actions/sessionSpawnNewAction').SessionSpawnNewActionExecutor>().mockResolvedValue({ ok: true,
      result: { type: 'error', code: 'spawn_failed', retryable: false, providerError } });
    const host = { params: {}, demanded: true, setParams: () => {}, openDraft: () => {}, onHandedOff: () => {}, executeSpawnAction };
    const target = { kind: 'agent', identity: BUNDLED_AGENT_CONTRIBUTION_IDENTITIES.codex } as const;
    let endpointTemplateId = 'gateway-a';
    const hook = await renderHook(() => useCreateNewSession(createRetryParams(storageState.settings, { draftScope: scope,
      targetServerId: scope.serverId, allowedTargetServerIds: [scope.serverId],
      authoringDraft: buildNewSessionAuthoringDraftFromResolvedInputs({ directory: '/tmp', prompt: '', agentTarget: target, connectedServices: null,
        modelSelection: { v: 2, updatedAt: 1, ref: { source: 'connected_account', agentTargetKey: 'agent:happier.agent.codex/codex',
          modelId: 'same-model', endpointTemplateId, purpose: { consumer: { pluginId: 'happier.providers.gateway', localId: 'gateway' }, purpose: 'inference' } } } }) })), {
      wrapper: ({ children }) => React.createElement(NewSessionEmbeddedHostProvider, { host, children }),
    });
    try {
      await act(async () => { await hook.getCurrent().handleCreateSession(); });
      expect(executeSpawnAction.mock.calls[0]?.[0], JSON.stringify(modalAlertSpy.mock.calls))
        .toMatchObject({ modelSelection: { ref: { endpointTemplateId } } });
      await vi.waitFor(() => expect(hook.getCurrent().providerLaunchError).toEqual(providerError));
      expect(readSpawnAttemptCustodyState(scope)).toEqual({ status: 'missing' });
      endpointTemplateId = 'gateway-b';
      await hook.rerender();
      expect(hook.getCurrent().providerLaunchError).toBeNull();
    } finally { await hook.unmount(); }
  });

  it('retains a refused remembered Profile on its draft until the Profile or target changes', async () => {
    const { useCreateNewSession, sessionSpawnNewActionBoundarySpy, modalAlertSpy, additionalBoundary, storageState, scope } = await setupTaskHarness({ httpsHome: true });
    const { SessionSpawnNewResultV1Schema } = await import('@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1');
    const { storage } = await import('@/sync/domains/state/storageStore');
    const { sync } = await import('@/sync/sync');
    const { AIBackendProfileSchema } = await import('@/sync/domains/profiles/profileCompatibility');
    const profileId = 'remembered-refused-profile';
    const profile = AIBackendProfileSchema.parse({ id: profileId, name: 'Remembered Profile',
      compatibility: { codex: true }, createdAt: 1, updatedAt: 1 });
    const profileMap = new Map([[profileId, profile]]);
    const { PROFILE_ROWS_ROUTE_V1, PROFILE_REFERENCE_GUARD_ROUTE_V1, ProfileRowsListResponseV1Schema,
      ProfileReferenceGuardReadResponseV1Schema } = await import('@happier-dev/protocol/profiles/profileRecordV1');
    const { PROFILE_TRANSFER_ROUTE_V1, ProfileTransferRowReadResponseV1Schema } = await import('@happier-dev/protocol/profiles/profileTransferV1');
    const transferControl = ProfileTransferRowReadResponseV1Schema.parse({ status: 'present', revision: 1, content: { t: 'plain', v: {
      v: 1, phase: 'active', sourceSettingsVersion: 1, migratedLogicalRevision: 1, inventory: [],
    } } });
    const { createArtifactStoreBoundary } = await import('@/dev/testkit/harness/artifactStoreBoundary');
    const artifacts = createArtifactStoreBoundary({ ownerAccountId: () => scope.accountId, encryptionMode: 'plain' });
    // Real Profile admission reads the Account catalog before sending to the daemon.
    additionalBoundary.http = async (url, init) => {
      const artifactResponse = await artifacts.handle(`${url.pathname}${url.search}`, init);
      if (artifactResponse) return artifactResponse;
      if (url.pathname === PROFILE_TRANSFER_ROUTE_V1) return Response.json(transferControl);
      if (url.pathname === PROFILE_REFERENCE_GUARD_ROUTE_V1) return Response.json(ProfileReferenceGuardReadResponseV1Schema.parse({ status: 'ready', revision: 'absent' }));
      if (url.pathname !== PROFILE_ROWS_ROUTE_V1) return null;
      return Response.json(ProfileRowsListResponseV1Schema.parse({ status: 'listed', rows: [{ id: profileId, revision: 1,
        content: { t: 'plain', v: { v: 1, id: profileId, enabled: true, promptStack: [], skillSeeds: [], secretBindings: {},
          definition: { kind: 'legacy', profile } } } }], nextCursor: null, complete: true,
        referenceGuardRevision: 'absent', transferControl, diagnostics: [] }));
    };
    await sync.applyAuthoringMemoryDelta({ lastUsedProfile: profileId }, {
      expectedSettingsScope: scope,
    });
    const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
    const { createUiProfileActionExecuteV1 } = await import('@/sync/ops/actions/profileActionDeps');
    const { parseProfileActionRequestV1 } = await import('@happier-dev/protocol/profiles/profileActionsV1');
    const account = await captureLazyActionAccountContext(scope.serverId);
    try {
      const profileRead = await createUiProfileActionExecuteV1(account)(parseProfileActionRequestV1('launch_profiles.read', { id: profileId }), {});
      expect(profileRead, JSON.stringify(profileRead))
        .toMatchObject({ ok: true, result: { status: 'present' } });
    } finally { account.dispose(); }
    const refusal = SessionSpawnNewResultV1Schema.parse({ type: 'error', code: 'spawn_failed', retryable: false,
      launchError: { kind: 'launch_error', code: 'profile_launch_unavailable', message: 'The selected Profile changed.',
        profileRefusal: { profileId, reason: 'profile_overlay_mismatch' } },
    });
    if (refusal.type !== 'error') throw new Error('Expected Profile refusal fixture');
    sessionSpawnNewActionBoundarySpy.mockResolvedValue(refusal);
    let selectedProfileId: string | null = profileId;
    let selectedMachineId = 'm1';
    let modelMode: ModelMode = 'default';
    const hook = await renderHook(() => useCreateNewSession(createRetryParams(storageState.settings, {
      selectedProfileId, selectedMachineId, modelMode, profileMap, draftScope: scope,
      // This Preset names no Agent or model, so the ones on screen are started.
      startDefaultsLeaveOpen: { agent: true, model: true },
      targetServerId: scope.serverId, allowedTargetServerIds: [scope.serverId],
    })));
    try {
      await act(async () => { await hook.getCurrent().handleCreateSession(); });
      expect(sessionSpawnNewActionBoundarySpy.mock.calls, JSON.stringify(modalAlertSpy.mock.calls)).not.toHaveLength(0);
      await vi.waitFor(() => expect(hook.getCurrent().profileLaunchFailure?.profileId).toBe(profileId));
      expect(hook.getCurrent().profileLaunchFailure?.message).toContain('profile_overlay_mismatch');
      expect(storage.getState().authoringMemory.lastUsedProfile).toBe(profileId);
      const refusedSpawnCount = sessionSpawnNewActionBoundarySpy.mock.calls.length;
      await act(async () => { await hook.getCurrent().handleCreateSession(); });
      expect(sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(refusedSpawnCount);
      expect(hook.getCurrent().profileLaunchFailure?.profileId).toBe(profileId);

      modelMode = 'haiku';
      await hook.rerender();
      expect(hook.getCurrent().profileLaunchFailure?.profileId).toBe(profileId);

      profileMap.set(profileId, { ...profile, updatedAt: 2 });
      await hook.rerender();
      expect(hook.getCurrent().profileLaunchFailure).toBeNull();
      await act(async () => { await hook.getCurrent().handleCreateSession(); });
      await vi.waitFor(() => expect(hook.getCurrent().profileLaunchFailure?.profileId).toBe(profileId));

      await act(async () => { selectedProfileId = null; });
      await hook.rerender();
      expect(hook.getCurrent().profileLaunchFailure).toBeNull();
      expect(storage.getState().authoringMemory.lastUsedProfile).toBe(profileId);

      await act(async () => { selectedProfileId = profileId; });
      await hook.rerender();
      await act(async () => { await hook.getCurrent().handleCreateSession(); });
      await vi.waitFor(() => expect(hook.getCurrent().profileLaunchFailure?.profileId).toBe(profileId));
      await act(async () => { selectedMachineId = 'm2'; });
      await hook.rerender();
      expect(hook.getCurrent().profileLaunchFailure).toBeNull();
    } finally { await hook.unmount(); }
  });

  it('offers the own account for one start after a Preset names a Team account that is gone', async () => {
    const { useCreateNewSession, sessionSpawnNewActionBoundarySpy, modalAlertSpy, additionalBoundary, storageState, scope } = await setupTaskHarness({ httpsHome: true });
    const { PROFILE_ROWS_ROUTE_V1, PROFILE_RECORD_READ_ROUTE_V1, PROFILE_REFERENCE_GUARD_ROUTE_V1, ProfileRecordV1Schema, ProfileRowsListResponseV1Schema,
      ProfileReferenceGuardReadResponseV1Schema } = await import('@happier-dev/protocol/profiles/profileRecordV1');
    const { PROFILE_TRANSFER_ROUTE_V1, ProfileTransferRowReadResponseV1Schema } = await import('@happier-dev/protocol/profiles/profileTransferV1');
    const { ACP_CATALOG_ROWS_ROUTE_V1 } = await import('@happier-dev/protocol/acp/catalog/catalogRowsV1');
    const { SESSION_PRESET_BODY_VERSION } = await import('@happier-dev/protocol/profiles/v2/schema');
    const { CONNECTED_ACCOUNT_CATALOG_ROWS_ROUTE_V1, ConnectedAccountCatalogRowReadResponseV1Schema } = await import('@happier-dev/protocol/connect/connectedAccountConfigurationRowsV1');
    const { TEAM_CREDENTIAL_RESOURCE_DISCOVERY_PATH_V1 } = await import('@happier-dev/protocol/teams');
    const { qualifyPluginContributionReferenceV1, buildQualifiedPluginContributionKey } = await import('@happier-dev/protocol/plugins/contributionIdentity');
    const { getBundledAgentDeclaration } = await import('@/agents/catalog/catalog');
    const { buildBackendTargetKeyV2 } = await import('@happier-dev/protocol/backends/targets/backendTargetRefV2');
    const { StartAsPicker } = await import('@/components/sessions/new/startAs/StartAsPicker');
    const agent = getBundledAgentDeclaration('codex')!;
    const declared = agent.connectedAccounts![0]!;
    const service = qualifyPluginContributionReferenceV1(declared.service, agent.identity.pluginId);
    const purpose = { consumer: agent.identity, purpose: declared.purpose };
    const profileId = 'studio-review';
    const saved = ProfileRecordV1Schema.parse({ v: 1, id: profileId, enabled: true, promptStack: [], skillSeeds: [], secretBindings: {},
      definition: { kind: 'inline', profile: { v: SESSION_PRESET_BODY_VERSION, id: profileId, name: 'Studio review', createdAt: 1, updatedAt: 1,
        preferredAgentTargetKey: buildBackendTargetKeyV2({ kind: 'agent', identity: agent.identity }),
        connectedAccounts: [{ purpose, choice: { account: 'team', resourceId: 'studio-account' } }] } } });
    const transferControl = ProfileTransferRowReadResponseV1Schema.parse({ status: 'present', revision: 1, content: { t: 'plain', v: {
      v: 1, phase: 'active', sourceSettingsVersion: 1, migratedLogicalRevision: 1, inventory: [] } } });
    const profileWrites: string[] = [];
    additionalBoundary.http = async (url, init) => {
      const path = url.pathname;
      if (path.startsWith(PROFILE_ROWS_ROUTE_V1) && path !== PROFILE_RECORD_READ_ROUTE_V1 && init?.method && init.method !== 'GET') profileWrites.push(`${init.method} ${path}`);
      if (path === PROFILE_TRANSFER_ROUTE_V1) return Response.json(transferControl);
      if (path === PROFILE_REFERENCE_GUARD_ROUTE_V1) return Response.json(ProfileReferenceGuardReadResponseV1Schema.parse({ status: 'ready', revision: 'absent' }));
      if (path === PROFILE_RECORD_READ_ROUTE_V1) return Response.json({ row: { status: 'present', revision: 1, content: { t: 'plain', v: saved } }, transferControl });
      if (path === PROFILE_ROWS_ROUTE_V1) return Response.json(ProfileRowsListResponseV1Schema.parse({ status: 'listed',
        rows: [{ id: profileId, revision: 1, content: { t: 'plain', v: saved } }], nextCursor: null, complete: true,
        referenceGuardRevision: 'absent', transferControl, diagnostics: [] }));
      // The Home no longer lists the Team's account for this person; their own default is still there.
      if (path === TEAM_CREDENTIAL_RESOURCE_DISCOVERY_PATH_V1) return Response.json({ resources: [], nextCursor: null, failures: [] });
      if (path === `${CONNECTED_ACCOUNT_CATALOG_ROWS_ROUTE_V1}/purposes`) return Response.json(ConnectedAccountCatalogRowReadResponseV1Schema.parse({
        status: 'present', revision: 1, content: { t: 'plain', v: { key: 'purposes', value: { v: 1, bindings: [
          { purpose, target: { kind: 'account', account: { service, accountId: 'my-account' } } }] } } } }));
      // A migrated Account always has its ACP catalog row.
      if (path === ACP_CATALOG_ROWS_ROUTE_V1) return Response.json({ status: 'present', revision: 1, content: { t: 'plain', v: { v: 1, definitions: [] } } });
      return null;
    };
    sessionSpawnNewActionBoundarySpy.mockClear();
    let intent = 'draft-1';
    const params = createRetryParams(storageState.settings, { selectedProfileId: profileId, draftScope: scope,
      targetServerId: scope.serverId, allowedTargetServerIds: [scope.serverId],
      // The composer fills in the person's default account; they picked none for this start.
      authoredConnectedServices: null,
      agentNewSessionOptions: { connectedServices: { v: 2, bindingsByServiceId: { [buildQualifiedPluginContributionKey(service)]:
        { source: 'connected', selection: 'profile', profileId: 'my-account' } } } } });
    let create!: ReturnType<typeof useCreateNewSession>;
    function StartAs() {
      create = useCreateNewSession({ ...params, launchIntentSignature: intent });
      return React.createElement(StartAsPicker, { sections: [], recent: [], selected: { kind: 'preset', id: profileId }, composerFacts: [],
        onChoose: vi.fn(), onEditAll: vi.fn(), onRequestClose: vi.fn(), maxHeight: 480, presentation: 'popover',
        useOwnAccount: create.useOwnAccountForThisStart });
    }
    const screen = await renderScreen(React.createElement(StartAs));
    const offered = () => screen.tree.findAll(node => node.props?.testID === 'start-as-use-own-account' && typeof node.props.onPress === 'function');
    expect(offered()).toHaveLength(0);
    await act(async () => { await create.handleCreateSession(); });
    expect(offered(), JSON.stringify(modalAlertSpy.mock.calls)).not.toHaveLength(0);
    expect(sessionSpawnNewActionBoundarySpy).not.toHaveBeenCalled();

    // Another draft is another start: the offer belongs to the refused one.
    intent = 'draft-2';
    await screen.update(React.createElement(StartAs));
    expect(offered()).toHaveLength(0);
    intent = 'draft-1';
    await screen.update(React.createElement(StartAs));
    if (offered().length === 0) await act(async () => { await create.handleCreateSession(); });

    await act(async () => { offered()[0]!.props.onPress(); });
    await vi.waitFor(() => expect(sessionSpawnNewActionBoundarySpy, JSON.stringify(modalAlertSpy.mock.calls)).toHaveBeenCalledTimes(1));
    const started = sessionSpawnNewActionBoundarySpy.mock.calls[0]![0];
    expect(started.connectedServices?.bindingsByServiceId[buildQualifiedPluginContributionKey(service)])
      .toMatchObject({ source: 'connected', selection: 'profile', profileId: 'my-account' });
    expect(started.teamCredentialBindings ?? []).toEqual([]);
    expect(started.profileId).toBe(profileId);
    expect(profileWrites).toEqual([]);
  });

  it('creates a no-folder session: managed directory, no checkout, no recent folder written', async () => {
    const { useCreateNewSession, sessionSpawnNewActionBoundarySpy, modalAlertSpy, storageState } = await setupHarness();
    const { storage } = await import('@/sync/domains/state/storageStore');
    sessionSpawnNewActionBoundarySpy.mockImplementationOnce(async () => {
      // Accepted creation exposes the destination before the real route handoff.
      storage.getState().applySessions([
        createSessionFixture({ id: 'session-managed', serverId: 'server-a' }),
      ]);
      return spawnSuccess('session-managed');
    });
    const recentBefore = storageState.authoringMemory.recentMachinePaths;
    const params = createRetryParams(storageState.settings, {
      // The remembered folder and its checkout draft stay in the draft; neither reaches the spawn.
      selectedPath: '/tmp/remembered',
      directoryKind: 'managed',
      checkoutCreationDraft: { kind: 'git_worktree', displayName: 'feature-x', baseRef: null },
      promptStore: createNewSessionPromptStore('Write a haiku'),
    });
    const hook = await renderHook(() => useCreateNewSession(params));
    await act(async () => { await hook.getCurrent().handleCreateSession(); });
    await flushHookEffects({ cycles: 8, turns: 4 });

    expect(modalAlertSpy.mock.calls.map((call) => call[1])).not.toContain('newSession.noPathSelected');
    const request = sessionSpawnNewActionBoundarySpy.mock.calls[0]?.[0];
    expect(request?.directory).toEqual({ kind: 'managed' });
    expect(request?.checkoutCreationDraft ?? null).toBeNull();
    expect(storage.getState().authoringMemory.recentMachinePaths).toEqual(recentBefore);
    await hook.unmount();
  });

  it('replays the exact persisted attempt input after a reload', async () => {
    const { useCreateNewSession, sessionSpawnNewActionBoundarySpy, storageState } = await setupHarness();
    const { getSessionDraftSnapshot, writeNewSessionDraft } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
    const draftScope = { serverId: 'server-a', accountId: 'account-a' } as const;
    const draftId = 'reload-retry-draft';
    writeNewSessionDraft({ scope: draftScope, draftId, patch: { text: 'Reload retry' }, materializationIntent: 'userEdit' });
    sessionSpawnNewActionBoundarySpy.mockResolvedValue({ type: 'pending', retryWithSameCreationKey: true, outcome: 'unknown' });
    const paramsFor = (launchUserAttemptId: string | null) => createRetryParams(storageState.settings, {
      draftId,
      promptStore: createNewSessionPromptStore('Reload retry'),
      launchUserAttemptId,
    });

    const firstHook = await renderHook(() => useCreateNewSession(paramsFor(null)));
    await act(async () => { await firstHook.getCurrent().handleCreateSession(); });
    await flushHookEffects({ cycles: 8, turns: 4 });
    await firstHook.unmount();

    vi.setSystemTime(new Date('2026-02-05T00:10:00.000Z'));
    const persistedAttemptId = getSessionDraftSnapshot(draftScope, { kind: 'newSession', draftId })
      ?.localSupplement.launchUserAttemptId ?? null;
    expect(persistedAttemptId).toBeTruthy();
    const reloadedHook = await renderHook(() => useCreateNewSession(paramsFor(persistedAttemptId)));
    await act(async () => { await reloadedHook.getCurrent().handleCreateSession(); });
    await flushHookEffects({ cycles: 8, turns: 4 });
    await reloadedHook.unmount();

    expect(sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(2);
    expect(sessionSpawnNewActionBoundarySpy.mock.calls[1]?.[0])
      .toEqual(sessionSpawnNewActionBoundarySpy.mock.calls[0]?.[0]);
  });

  it('preserves the draft and gives host setup recovery for a non-retryable terminal-host failure', async () => {
    const { useCreateNewSession, sessionSpawnNewActionBoundarySpy, modalAlertSpy, storageState } = await setupHarness();
    const { getSessionDraftSnapshot, writeNewSessionDraft } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
    const draftScope = { serverId: 'server-a', accountId: 'account-a' } as const;
    const draftId = 'terminal-host-draft';
    writeNewSessionDraft({ scope: draftScope, draftId, patch: { text: 'Keep this draft' }, materializationIntent: 'userEdit' });
    sessionSpawnNewActionBoundarySpy.mockResolvedValue({ type: 'error', code: 'incompatible_target', retryable: false,
      terminalHostError: { kind: 'terminal_host_unavailable', host: 'herdr', reason: 'installation_unavailable' } });
    const hook = await renderHook(() => useCreateNewSession(createRetryParams(storageState.settings, {
      draftId, promptStore: createNewSessionPromptStore('Keep this draft'),
      spawnBackendTarget: { kind: 'agent', identity: BUNDLED_AGENT_CONTRIBUTION_IDENTITIES.codex },
    })));
    await act(async () => { await hook.getCurrent().handleCreateSession(); });
    expect(sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(1);
    expect(modalAlertSpy.mock.calls.at(-1)?.slice(0, 2)).toEqual([
      'newSession.terminalHostUnavailableTitle', 'newSession.terminalHostUnavailableBody',
    ]);
    expect(readDraftComposerText(getSessionDraftSnapshot(draftScope, { kind: 'newSession', draftId }))).toBe('Keep this draft');
    await hook.unmount();
  });

  it('goes back to the draft without an error when the person cancels the start', async () => {
    const { useCreateNewSession, sessionSpawnNewActionBoundarySpy, modalAlertSpy, storageState } = await setupHarness();
    sessionSpawnNewActionBoundarySpy.mockResolvedValue({ type: 'error', code: 'cancelled', retryable: false });
    const setIsCreating = vi.fn();
    const hook = await renderHook(() => useCreateNewSession(createRetryParams(storageState.settings, {
      promptStore: createNewSessionPromptStore('Keep this draft'), setIsCreating,
    })));
    await act(async () => { await hook.getCurrent().handleCreateSession(); });
    expect(sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(1);
    expect(hook.getCurrent().startFailureLine).toBeNull();
    expect(modalAlertSpy).not.toHaveBeenCalled();
    expect(setIsCreating).toHaveBeenLastCalledWith(false);
    await hook.unmount();
  });

  it('mints a fresh attempt after a terminal spawn failure, in place and after a reload', async () => {
    const { useCreateNewSession, sessionSpawnNewActionBoundarySpy, storageState } = await setupHarness();
    const { getSessionDraftSnapshot, writeNewSessionDraft } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
    const draftScope = { serverId: 'server-a', accountId: 'account-a' } as const;
    const draftId = 'terminal-failure-draft';
    writeNewSessionDraft({ scope: draftScope, draftId, patch: { text: 'Terminal failure' }, materializationIntent: 'userEdit' });
    sessionSpawnNewActionBoundarySpy.mockResolvedValue({ type: 'error', code: 'spawn_failed', retryable: false });
    let durableUserAttemptId: string | null = null;
    const createHook = () => useCreateNewSession(createRetryParams(storageState.settings, {
      draftId,
      promptStore: createNewSessionPromptStore('Terminal failure'),
      launchUserAttemptId: durableUserAttemptId,
      onLaunchUserAttemptIdChange: (next) => { durableUserAttemptId = next; },
    }));
    const creationKeyAt = (index: number) => sessionSpawnNewActionBoundarySpy.mock.calls[index]?.[0].creationKey;

    const hook = await renderHook(createHook);
    await act(async () => { await hook.getCurrent().handleCreateSession(); });
    await hook.rerender();
    await act(async () => { await hook.getCurrent().handleCreateSession(); });
    await hook.unmount();

    durableUserAttemptId = getSessionDraftSnapshot(draftScope, { kind: 'newSession', draftId })
      ?.localSupplement.launchUserAttemptId ?? null;
    const reloadedHook = await renderHook(createHook);
    await act(async () => { await reloadedHook.getCurrent().handleCreateSession(); });
    await reloadedHook.unmount();

    expect(sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(3);
    expect(new Set([creationKeyAt(0), creationKeyAt(1), creationKeyAt(2)]).size).toBe(3);
  });

  it('starts with the edited first message after a retryable spawn refusal', async () => {
    const { useCreateNewSession, sessionSpawnNewActionBoundarySpy, storageState, modalAlertSpy } = await setupHarness();
    const { writeNewSessionDraft } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
    const { t } = await import('@/text');
    const draftId = 'edit-after-spawn-refusal';
    const draftScope = { serverId: 'server-a', accountId: 'account-a' };
    const sessionId = 'session-for-edited-text';
    const router = { push: vi.fn(), replace: vi.fn() };
    storageState.applySessions([createSessionFixture({ id: sessionId, serverId: draftScope.serverId, encryptionMode: 'plain' })]);
    sessionSpawnNewActionBoundarySpy
      .mockResolvedValueOnce({ type: 'error', code: 'spawn_failed', retryable: true, sessionId: 'refused-session' })
      .mockResolvedValueOnce(spawnSuccess(sessionId));
    const edit = (text: string) => {
      writeNewSessionDraft({ scope: draftScope, draftId, patch: { text }, materializationIntent: 'userEdit' });
      return createRetryParams(storageState.settings, { draftScope, draftId, router,
        launchIntentSignature: text, promptStore: createNewSessionPromptStore(text) });
    };
    const hook = await renderHook((params: CreateSessionParams) => useCreateNewSession(params), { initialProps: edit('Original message') });
    try {
      await act(async () => { await hook.getCurrent().handleCreateSession(); });
      expect(router.replace).not.toHaveBeenCalled();
      modalAlertSpy.mockClear();
      await hook.rerender(edit('Edited message'));
      await act(async () => { await hook.getCurrent().handleCreateSession(); });

      const inputs = sessionSpawnNewActionBoundarySpy.mock.calls.map(([input]) => input);
      expect(inputs.map(input => input.initialInput?.text)).toEqual(['Original message', 'Edited message']);
      expect(inputs[1]?.creationKey).not.toBe(inputs[0]?.creationKey);
      expect(router.replace).toHaveBeenCalledWith(expect.stringContaining(`/session/${sessionId}`), expect.anything());
      expect(modalAlertSpy.mock.calls.map(([title]) => title)).not.toContain(t('newSession.initialInputNotConfirmedTitle'));
    } finally { await hook.unmount(); }
  });

  it('invalidates daemon-unavailable Retry after Home, Account, Machine, path, or launch intent changes', async () => {
    const { useCreateNewSession, sessionSpawnNewActionBoundarySpy, modalAlertSpy, storageState } = await setupHarness();
    const changes = [
      ['Home', { targetServerId: 'server-b', draftScope: { serverId: 'server-b', accountId: 'account-a' } }],
      ['Account', { draftScope: { serverId: 'server-a', accountId: 'account-b' } }],
      ['Machine', { selectedMachineId: 'm2', selectedMachine: createMachineFixture({ id: 'm2' }) }],
      ['path', { selectedPath: '/other' }],
      ['launch intent', { launchIntentSignature: 'changed-intent' }],
    ] satisfies ReadonlyArray<readonly [string, Partial<CreateSessionParams>]>;
    for (const [name, overrides] of changes) {
      sessionSpawnNewActionBoundarySpy.mockClear();
      modalAlertSpy.mockClear();
      const initial = createRetryParams(storageState.settings);
      const hook = await renderHook((params: CreateSessionParams) => useCreateNewSession(params), { initialProps: initial });
      await act(async () => { await hook.getCurrent().handleCreateSession(); });
      const retry = alertRetry(modalAlertSpy);
      await hook.rerender({ ...initial, ...overrides });
      await act(async () => { retry(); });
      await flushHookEffects({ cycles: 8, turns: 4 });
      expect(sessionSpawnNewActionBoundarySpy, name).toHaveBeenCalledTimes(1);
      await hook.unmount();
    }
  });

  it('offers manual Retry for a typed daemon-unavailable Action without automatically retrying', async () => {
    const { useCreateNewSession, modalAlertSpy } = await setupHarness();

    const setIsCreating = vi.fn();
    const settings = { experiments: false } as unknown as Settings;
    const machineEnvPresence: UseMachineEnvPresenceResult = {
      isPreviewEnvSupported: false,
      isLoading: false,
      meta: {},
      refreshedAt: null,
      refresh: () => {},
    };

    const hook = await renderHook(() =>
      useCreateNewSession({
        launchIntentSignature: 'test-launch-intent',
        router: { push: vi.fn(), replace: vi.fn() },
        selectedMachineId: 'm1',
        selectedPath: '/tmp',
        selectedMachine: { id: 'm1', active: false, activeAt: Date.now() - 5 * 60_000, metadata: { host: 'devbox' } },
        setIsCreating,
        setIsResumeSupportChecking: vi.fn(),
        selectedProfileId: null,
        profileMap: new Map(),
        recentMachinePaths: [],
        agentType: 'codex' as any,
        permissionMode: 'default' as PermissionMode,
        modelMode: 'default' as ModelMode,
        promptStore: createNewSessionPromptStore(''),
        resumeSessionId: '',
        agentNewSessionOptions: null,
        machineEnvPresence,
        secretBindingsByProfileId: {},
        selectedSecretIdByProfileIdByEnvVarName: {},
        resolveSavedSecretReference,
        sessionOnlySecretValueByProfileIdByEnvVarName: {},
        selectedMachineCapabilities: {},
        targetServerId: undefined,
        allowedTargetServerIds: undefined,
      }),
    );

    let createPromise: Promise<void> | void | null = null;
    await act(async () => {
      createPromise = hook.getCurrent().handleCreateSession();
    });
    await flushHookEffects({ runOnlyPendingTimers: true });
    await createPromise;

    expect(modalAlertSpy).toHaveBeenCalled();
    const args = modalAlertSpy.mock.calls[0] ?? [];
    expect(args).toEqual([
      'errors.daemonUnavailableTitle',
      expect.stringContaining('newSession.daemonRpcUnavailableBody'),
      expect.arrayContaining([
        expect.objectContaining({ text: 'common.retry', onPress: expect.any(Function) }),
        expect.objectContaining({ text: 'common.cancel' }),
      ]),
    ]);
    await hook.unmount();
  });

  it('does not keep the single-flight guard latched after a local validation failure', async () => {
    const { useCreateNewSession, sessionSpawnNewActionBoundarySpy } = await setupHarness();

    const setIsCreating = vi.fn();
    const settings = { experiments: false } as unknown as Settings;
    const machineEnvPresence: UseMachineEnvPresenceResult = {
      isPreviewEnvSupported: false,
      isLoading: false,
      meta: {},
      refreshedAt: null,
      refresh: () => {},
    };

    const hook = await renderHook(
      ({ selectedMachineId }: { selectedMachineId: string | null }) =>
        useCreateNewSession({
        launchIntentSignature: 'test-launch-intent',
          router: { push: vi.fn(), replace: vi.fn() },
          selectedMachineId,
          selectedPath: '/tmp',
          selectedMachine: selectedMachineId
            ? { id: selectedMachineId, active: true, activeAt: Date.now(), metadata: { host: 'devbox' } }
            : null,
          setIsCreating,
          setIsResumeSupportChecking: vi.fn(),
          selectedProfileId: null,
          profileMap: new Map(),
          recentMachinePaths: [],
          agentType: 'codex' as any,
          permissionMode: 'default' as PermissionMode,
          modelMode: 'default' as ModelMode,
          promptStore: createNewSessionPromptStore(''),
          resumeSessionId: '',
          agentNewSessionOptions: null,
          machineEnvPresence,
          secretBindingsByProfileId: {},
          selectedSecretIdByProfileIdByEnvVarName: {},
          resolveSavedSecretReference,
          sessionOnlySecretValueByProfileIdByEnvVarName: {},
          selectedMachineCapabilities: {},
          targetServerId: undefined,
          allowedTargetServerIds: undefined,
        }),
      { initialProps: { selectedMachineId: null as string | null } },
    );

    await act(async () => {
      await hook.getCurrent().handleCreateSession();
    });
    expect(sessionSpawnNewActionBoundarySpy).not.toHaveBeenCalled();

    await hook.rerender({ selectedMachineId: 'm1' });
    await act(async () => {
      await hook.getCurrent().handleCreateSession();
    });
    await flushHookEffects({ runOnlyPendingTimers: true });

    expect(sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(1);
    await hook.unmount();
  });

  it('uses the latest selectedPath immediately after a rerender (no stale ref window)', async () => {
    const { useCreateNewSession, sessionSpawnNewActionBoundarySpy } = await setupHarness();

    let createPromise: Promise<void> | void | null = null;

    const setIsCreating = vi.fn();
    const settings = { experiments: false } as unknown as Settings;
    const machineEnvPresence: UseMachineEnvPresenceResult = {
      isPreviewEnvSupported: false,
      isLoading: false,
      meta: {},
      refreshedAt: null,
      refresh: () => {},
    };

    const hook = await renderHook(
      ({ selectedPath, triggerCreate }: { selectedPath: string; triggerCreate: boolean }) => {
        const createHook = useCreateNewSession({
        launchIntentSignature: 'test-launch-intent',
          router: { push: vi.fn(), replace: vi.fn() },
          selectedMachineId: 'm1',
          selectedPath,
          selectedMachine: { id: 'm1', active: true, activeAt: Date.now(), metadata: { host: 'devbox' } },
          setIsCreating,
          setIsResumeSupportChecking: vi.fn(),
          selectedProfileId: null,
          profileMap: new Map(),
          recentMachinePaths: [],
          agentType: 'codex' as any,
          permissionMode: 'default' as PermissionMode,
          modelMode: 'default' as ModelMode,
          promptStore: createNewSessionPromptStore(''),
          resumeSessionId: '',
          agentNewSessionOptions: null,
          machineEnvPresence,
          secretBindingsByProfileId: {},
          selectedSecretIdByProfileIdByEnvVarName: {},
          resolveSavedSecretReference,
          sessionOnlySecretValueByProfileIdByEnvVarName: {},
          selectedMachineCapabilities: {},
          targetServerId: undefined,
          allowedTargetServerIds: undefined,
        });

        // Simulate the user clicking "Start New Session" immediately after the path
        // rerender commits, before passive effects flush.
        React.useLayoutEffect(() => {
          if (!triggerCreate) return;
          createPromise = createHook.handleCreateSession();
        }, [triggerCreate, createHook.handleCreateSession]);

        return createHook;
      },
      { initialProps: { selectedPath: '', triggerCreate: false } },
    );

    await hook.rerender({ selectedPath: '/tmp', triggerCreate: true });

    if (!createPromise) throw new Error('expected createPromise to be assigned');
    await flushHookEffects({ runOnlyPendingTimers: true });
    await createPromise;

    expect(sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(1);
    const arg = sessionSpawnNewActionBoundarySpy.mock.calls[0]?.[0];
    expect(arg?.directory).toEqual({ kind: 'path', path: '/tmp' });

    await hook.unmount();
  });

  it('uses the latest requested path getter even before the committed selectedPath rerenders', async () => {
    const { useCreateNewSession, sessionSpawnNewActionBoundarySpy } = await setupHarness();

    const requestedPathRef = { current: '/home/happier/projects/subdir' };
    const setIsCreating = vi.fn();
    const settings = { experiments: false } as unknown as Settings;
    const machineEnvPresence: UseMachineEnvPresenceResult = {
      isPreviewEnvSupported: false,
      isLoading: false,
      meta: {},
      refreshedAt: null,
      refresh: () => {},
    };

    const hook = await renderHook(() =>
      useCreateNewSession({
        launchIntentSignature: 'test-launch-intent',
        router: { push: vi.fn(), replace: vi.fn() },
        selectedMachineId: 'm1',
        selectedPath: '/home/happier',
        getRequestedPath: () => requestedPathRef.current,
        selectedMachine: { id: 'm1', active: true, activeAt: Date.now(), metadata: { host: 'devbox' } },
        setIsCreating,
        setIsResumeSupportChecking: vi.fn(),
        selectedProfileId: null,
        profileMap: new Map(),
        recentMachinePaths: [],
        agentType: 'codex' as any,
        permissionMode: 'default' as PermissionMode,
        modelMode: 'default' as ModelMode,
        promptStore: createNewSessionPromptStore(''),
        resumeSessionId: '',
        agentNewSessionOptions: null,
        machineEnvPresence,
        secretBindingsByProfileId: {},
        selectedSecretIdByProfileIdByEnvVarName: {},
        resolveSavedSecretReference,
        sessionOnlySecretValueByProfileIdByEnvVarName: {},
        selectedMachineCapabilities: {},
        targetServerId: undefined,
        allowedTargetServerIds: undefined,
      }),
    );

    let createPromise: Promise<void> | void;
    await act(async () => {
      createPromise = hook.getCurrent().handleCreateSession();
    });
    await flushHookEffects({ runOnlyPendingTimers: true });
    await createPromise!;

    expect(sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(1);
    const arg = sessionSpawnNewActionBoundarySpy.mock.calls[0]?.[0];
    expect(arg?.directory).toEqual({ kind: 'path', path: '/home/happier/projects/subdir' });

    await hook.unmount();
  });

  it('does not automatically retry a typed Action rejection while offering explicit recovery', async () => {
    const { useCreateNewSession, modalAlertSpy, sessionSpawnNewActionBoundarySpy } = await setupHarness();

    const setIsCreating = vi.fn();
    const settings = { experiments: false } as unknown as Settings;
    const machineEnvPresence: UseMachineEnvPresenceResult = {
      isPreviewEnvSupported: false,
      isLoading: false,
      meta: {},
      refreshedAt: null,
      refresh: () => {},
    };

    const hook = await renderHook(() =>
      useCreateNewSession({
        launchIntentSignature: 'test-launch-intent',
        router: { push: vi.fn(), replace: vi.fn() },
        selectedMachineId: 'm1',
        selectedPath: '/tmp',
        selectedMachine: { id: 'm1', active: false, activeAt: Date.now() - 5 * 60_000, metadata: { host: 'devbox' } },
        setIsCreating,
        setIsResumeSupportChecking: vi.fn(),
        selectedProfileId: null,
        profileMap: new Map(),
        recentMachinePaths: [],
        agentType: 'codex' as any,
        permissionMode: 'default' as PermissionMode,
        modelMode: 'default' as ModelMode,
        promptStore: createNewSessionPromptStore(''),
        resumeSessionId: '',
        agentNewSessionOptions: null,
        machineEnvPresence,
        secretBindingsByProfileId: {},
        selectedSecretIdByProfileIdByEnvVarName: {},
        resolveSavedSecretReference,
        sessionOnlySecretValueByProfileIdByEnvVarName: {},
        selectedMachineCapabilities: {},
        targetServerId: undefined,
        allowedTargetServerIds: undefined,
      }),
    );

    await act(async () => {
      await hook.getCurrent().handleCreateSession();
    });
    await flushHookEffects({ runOnlyPendingTimers: true });

    expect(sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(1);
    expect(modalAlertSpy).toHaveBeenCalled();

    expect(modalAlertSpy).toHaveBeenCalledWith(
      'errors.daemonUnavailableTitle',
      expect.stringContaining('newSession.daemonRpcUnavailableBody'),
      expect.arrayContaining([
        expect.objectContaining({ text: 'common.retry', onPress: expect.any(Function) }),
        expect.objectContaining({ text: 'common.cancel' }),
      ]),
    );

    await hook.unmount();
    expect(sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(1);
  });

  it('does not auto-retry in the hook before showing the daemon-unavailable alert', async () => {
    const { useCreateNewSession, modalAlertSpy, sessionSpawnNewActionBoundarySpy } = await setupHarness();

    sessionSpawnNewActionBoundarySpy.mockResolvedValueOnce({
      type: 'error',
      code: 'machine_offline',
      retryable: true,
    });

    const settings = { experiments: false } as unknown as Settings;
    const machineEnvPresence: UseMachineEnvPresenceResult = {
      isPreviewEnvSupported: false,
      isLoading: false,
      meta: {},
      refreshedAt: null,
      refresh: () => {},
    };

    const hook = await renderHook(() =>
      useCreateNewSession({
        launchIntentSignature: 'test-launch-intent',
        router: { push: vi.fn(), replace: vi.fn() },
        selectedMachineId: 'm1',
        selectedPath: '/tmp',
        selectedMachine: { id: 'm1', active: true, activeAt: Date.now(), metadata: { host: 'devbox' } },
        setIsCreating: vi.fn(),
        setIsResumeSupportChecking: vi.fn(),
        selectedProfileId: null,
        profileMap: new Map(),
        recentMachinePaths: [],
        agentType: 'codex' as any,
        permissionMode: 'default' as PermissionMode,
        modelMode: 'default' as ModelMode,
        promptStore: createNewSessionPromptStore(''),
        resumeSessionId: '',
        agentNewSessionOptions: null,
        machineEnvPresence,
        secretBindingsByProfileId: {},
        selectedSecretIdByProfileIdByEnvVarName: {},
        resolveSavedSecretReference,
        sessionOnlySecretValueByProfileIdByEnvVarName: {},
        selectedMachineCapabilities: {},
        targetServerId: undefined,
        allowedTargetServerIds: undefined,
      }),
    );

    await act(async () => {
      await hook.getCurrent().handleCreateSession();
    });
    await flushHookEffects({ runOnlyPendingTimers: true });

    expect(sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(1);
    expect(modalAlertSpy).toHaveBeenCalled();
  });

  it('admits and projects the accepted first prompt before opening the created session route', async () => {
    const { useCreateNewSession, sessionSpawnNewActionBoundarySpy, storageState, modalAlertSpy, scope } = await setupTaskHarness();
    const { storage } = await import('@/sync/domains/state/storageStore');
    harness.storageState.applySessions([createSessionFixture({ id: 'session-created', serverId: scope.serverId, encryptionMode: 'plain' })]);
    sessionSpawnNewActionBoundarySpy.mockResolvedValueOnce({ ...spawnSuccess('session-created'), executionTarget: { serverId: scope.serverId, machineId: 'm1' } });
    const router = {
      push: vi.fn(),
      replace: vi.fn(() => {
        expect(storage.getState().sessionPending['session-created']?.messages).toEqual(expect.arrayContaining([
          expect.objectContaining({ localId: 'input-session-created', text: 'Start here', deliveryStatus: 'accepted' }),
        ]));
      }),
    };
    const hook = await renderHook(() => useCreateNewSession(createRetryParams(storageState.settings, {
      router, promptStore: createNewSessionPromptStore('Start here'),
      draftScope: scope, targetServerId: scope.serverId, allowedTargetServerIds: [scope.serverId], targetAccountScope: scope,
    })));
    await act(async () => { await hook.getCurrent().handleCreateSession(); });
    expect(sessionSpawnNewActionBoundarySpy.mock.calls[0]?.[0]).toMatchObject({
      creationKey: expect.stringMatching(/^manual:/), initialInput: { text: 'Start here' },
    });
    expect(router.replace).toHaveBeenCalledTimes(1);
    const { sync } = await import('@/sync/sync');
    expect(sync.sendMessage).not.toHaveBeenCalled();
    expect(modalAlertSpy).not.toHaveBeenCalled();
    await hook.unmount();
  });

  it.each(['stable', 'newer-Session-push', 'e2ee-Codex-pool', 'e2ee-Codex-pool-birth'] as const)('L12-DEL-SMALL composes Project authoring through Send and cold created-Session hydration (%s)', async publication => {
    const e2ee = publication.startsWith('e2ee');
    const originAtBirth = publication === 'e2ee-Codex-pool-birth';
    const context = await setupTaskHarness({ httpsHome: true, currentAccount: true, e2ee, originAtBirth });
    spawnActionObservation.mockClear();
    const { storage } = await import('@/sync/domains/state/storage');
    const { sync } = await import('@/sync/sync');
    const hydration = vi.spyOn(sync, 'ensureSessionVisibleForMessageRoute');
    const rpcObservation = vi.spyOn(await import('@/sync/runtime/orchestration/serverScopedRpc/serverScopedMachineRpc'), 'machineRpcWithServerScope');
    const { createProjectAccountRowsFixture, createPlainProjectAccountRowListFixture } = await import('@/dev/testkit/fixtures/projectAccountRows');
    const { WorkspaceRefV1WriteSchema } = await import('@happier-dev/protocol/workspaces/workspaceRefV1');
    const { PROJECT_ACCOUNT_ROWS_ROUTE_V1 } = await import('@happier-dev/protocol/projects/projectAccountRowsV1');
    const { WORKSPACE_EXECUTION_CONFIG_ROUTE_V1 } = await import('@happier-dev/protocol/workspaces/workspaceExecutionConfigRowV1');
    const { ProjectDefinitionInspectOutputSchema } = await import('@happier-dev/protocol/actions/projectDefinitionActionFamily');
    const { SessionAuthoringOpenResultV1Schema } = await import('@happier-dev/protocol/plugins/ui');
    const { openProjectSetupAuthoring } = await import('@/components/projects/projectSetup/projectSetupAuthoring');
    const { readNewSessionDraftProjectionFromRepository } = await import('@/components/sessions/composer/newSessionDraftRepositoryAdapter');
    const ref = WorkspaceRefV1WriteSchema.parse({ id: 'L12-DEL-SMALL-setup', serverId: context.scope.serverId,
      machineId: 'm1', rootPath: '/tmp/L12-DEL-SMALL-setup', createdAtMs: 1 });
    const workspace = { serverId: ref.serverId, workspaceId: ref.id, machineId: ref.machineId, rootPath: ref.rootPath };
    const projectRows = createPlainProjectAccountRowListFixture({ workspaceRefs: [ref] });
    if (e2ee) {
      const { createProjectAccountRowCipherV1 } = await import('@happier-dev/protocol/projects/projectAccountRowCipherV1');
      const cipher = createProjectAccountRowCipherV1({ mode: 'e2ee', writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), material: { type: 'legacy', secret: new Uint8Array(32).fill(17) },
        randomBytes: length => new Uint8Array(length).fill(9) });
      for (const row of projectRows.rows) {
        if (row.content?.t !== 'plain') throw new Error('Expected plain fixture payload before sealing');
        row.content = cipher.seal(row.content.v);
      }
    }
    let created: ReturnType<typeof createPlainSessionCurrentProjectionRecordFixture> | null = null;
    let draftOrigin: import('@happier-dev/protocol/plugins/ui').PluginUiNewSessionSeedOriginV1 | undefined;
    let displayConflicts = 0;
    let racedPublication = false;
    const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
    const projectAccount = await captureLazyActionAccountContext(context.scope.serverId);
    onTestFinished(projectAccount.dispose);
    const { encryption: projectEncryption } = await projectAccount.resolveAccountEncryption();
    const { createExternalActionAccountHttpBoundary } = await import('@/dev/testkit/harness/externalActionAccountHttpBoundary');
    const projectBoundary = await createExternalActionAccountHttpBoundary({
      serverUrl: context.homeConnectionDescriptor!.canonicalServerUrl,
      serverIdentityId: context.homeConnectionDescriptor!.homeServerIdentityId, accountId: context.scope.accountId,
      machineId: 'm1', machine: storage.getState().machineListByServerId[context.scope.serverId]?.find(machine => machine.id === 'm1'),
      actionId: 'projects.inspect', tokenEpoch: 0,
      ...(projectEncryption ? { encryption: projectEncryption } : {}),
      requesterInvocation: 'optional',
      execute: () => ProjectDefinitionInspectOutputSchema.parse({
        definition: { basis: { kind: 'absent' }, document: null },
        detection: { entries: [], toolchains: [], devcontainers: [], coverage: 'complete', diagnostics: [] }, importCandidates: [],
      }),
    });
    context.additionalBoundary.http = async (url, init) => {
      const projectResponse = await projectBoundary.handle(url, init);
      if (projectResponse) return projectResponse;
      if (url.pathname === `${WORKSPACE_EXECUTION_CONFIG_ROUTE_V1}/read`) {
        const value = { enabled: true, destination: { kind: 'machine', machineId: 'm1' }, unavailable: 'fail',
          allowAdHoc: false, scriptOverrides: {}, services: {} };
        if (!e2ee) return Response.json({ status: 'present', revision: 1, content: { t: 'plain', v: value } });
        const { buildWorkspaceExecutionConfigRowIdV1, WORKSPACE_EXECUTION_CONFIG_ACCOUNT_SCOPED_BLOB_KIND_V1 } =
          await import('@happier-dev/protocol/workspaces/workspaceExecutionConfigRowV1');
        const { sealAccountScopedBlobCiphertext } = await import('@happier-dev/protocol/crypto/accountScopedCipher');
        return Response.json({ status: 'present', revision: 1, content: { t: 'encrypted', c: sealAccountScopedBlobCiphertext({
          writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }),
          kind: WORKSPACE_EXECUTION_CONFIG_ACCOUNT_SCOPED_BLOB_KIND_V1,
          material: { type: 'legacy', secret: new Uint8Array(32).fill(17) },
          payload: { rowId: buildWorkspaceExecutionConfigRowIdV1({ serverId: workspace.serverId, refId: workspace.workspaceId }), value },
          randomBytes: length => new Uint8Array(length).fill(11),
        }) } });
      }
      if (url.pathname === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`) return Response.json(projectRows);
      if (url.pathname === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/authoring-session`) return Response.json({ status: 'recorded',
        row: { ...projectRows.rows[0],
          authoringSession: { serverId: context.homeConnectionDescriptor!.homeServerIdentityId, sessionId: 'L12-DEL-SMALL-created' } } });
      if (url.pathname === '/v2/sessions/L12-DEL-SMALL-created' && created) {
        if (init?.method === 'PATCH') {
          if (e2ee) {
            const { SessionMetadataTuplePatchV1Schema } = await import('@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1');
            const patch = SessionMetadataTuplePatchV1Schema.parse(JSON.parse(String(init.body)));
            if (patch.mode !== 'owner') throw new Error('Expected owner metadata write');
            created = { ...created, metadata: patch.sharedMetadata.ciphertext, ownerMetadata: patch.ownerMetadata,
              metadataVersion: created.metadataVersion + 1, agentState: patch.agentState.ciphertext,
              agentStateVersion: (created.agentStateVersion ?? 0) + 1,
              ...(patch.displayProjectionV1 ? { displayProjectionV1: patch.displayProjectionV1 } : {}) };
            return Response.json({ success: true, metadataLayoutVersion: 1,
              sharedMetadata: { version: created.metadataVersion }, agentState: { version: created.agentStateVersion } });
          }
          displayConflicts++;
          return Response.json({ code: 'session_active' }, { status: 409 });
        }
        const response = Response.json({ session: created });
        if (publication === 'newer-Session-push' && hydration.mock.calls.length > 0 && !racedPublication) {
          racedPublication = true;
          // A real push may publish the native first turn's newer Session while
          // the already-issued route read is returning its older full snapshot.
          const metadata = { path: ref.rootPath, machineId: ref.machineId, host: 'worker',
            work: { authoringOriginV1: draftOrigin }, summary: { text: 'First turn completed', updatedAt: 2 } };
          created = createPlainSessionCurrentProjectionRecordFixture({ id: created.id, seq: created.seq + 1,
            updatedAt: created.updatedAt + 1, metadataVersion: created.metadataVersion + 1,
            active: true, metadata });
          storage.getState().applySessions([createSessionFixture({ id: created.id, serverId: context.scope.serverId,
            seq: created.seq, updatedAt: created.updatedAt, metadataVersion: created.metadataVersion,
            metadataLayoutVersion: 1, metadata: JSON.parse(created.metadata), ownerMetadataView: metadata })]);
        }
        return response;
      }
      return null;
    };
    context.additionalBoundary.rpc = async method => method === 'projects.worker.status'
      ? { eligible: true, candidate: { serverId: ref.serverId, machineId: ref.machineId }, load: { kind: 'unknown' }, explanation: 'load_unknown' }
      : undefined;
    storage.getState().activateProjectAccountRowsScope(context.scope);
    storage.getState().applyProjectAccountRowsForScope(context.scope, createProjectAccountRowsFixture(context.scope, { workspaceRefs: [ref] }));
    const opened = await openProjectSetupAuthoring({ workspace });
    if (!opened.ok) throw new Error(`${opened.errorCode}: ${opened.error}`);
    const acknowledgement = SessionAuthoringOpenResultV1Schema.parse(opened.result);
    if (acknowledgement.kind !== 'opened') throw new Error('Expected authoring draft');
    const draft = readNewSessionDraftProjectionFromRepository({ scope: context.scope, draftId: acknowledgement.draftId })?.draft;
    if (!draft) throw new Error('Expected real authoring draft');
    draftOrigin = draft.authoringOrigin;
    expect(context.sessionSpawnNewActionBoundarySpy).not.toHaveBeenCalled();
    let committed = createPlainSessionCurrentProjectionRecordFixture({ id: 'L12-DEL-SMALL-created', active: true,
      metadata: { path: ref.rootPath, machineId: ref.machineId, host: 'worker', work: { authoringOriginV1: draft.authoringOrigin } } });
    if (e2ee) {
      const { Encryption } = await import('@/sync/encryption/encryption');
      const { encodeBase64 } = await import('@/encryption/base64');
      const { sealEncryptedDataKeyEnvelopeV1 } = await import('@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1');
      const { sealSessionOwnerMetadataEnvelopeV1 } = await import('@happier-dev/protocol/sessions/metadata/sessionMetadataEnvelopesV1');
      const { createSessionOwnerMetadataV1 } = await import('@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1');
      const { SessionCurrentProjectionRecordV1Schema} = await import('@happier-dev/protocol/sessions/listing/response');
      const secret = new Uint8Array(32).fill(17);
      const dataKey = new Uint8Array(32).fill(8);
      const writer = await Encryption.create(secret);
      await writer.initializeSessions(new Map([[committed.id, dataKey]]));
      const cipher = writer.getSessionEncryption(committed.id)!;
      const owner = createSessionOwnerMetadataV1({ metadata: { path: ref.rootPath, machineId: ref.machineId,
        host: 'worker', work: { authoringOriginV1: draft.authoringOrigin } } });
      if (!owner.ok) throw new Error('Expected authoring owner metadata');
      committed = SessionCurrentProjectionRecordV1Schema.parse({ ...committed, encryptionMode: 'e2ee',
        dataEncryptionKey: encodeBase64(sealEncryptedDataKeyEnvelopeV1({ purpose: 'session', suite: 'legacy', dataKey, recipientPublicKey: writer.contentDataKey,
          randomBytes: length => new Uint8Array(length).fill(3) })),
        metadata: await cipher.encryptRaw(JSON.parse(committed.metadata)),
        ownerMetadata: sealSessionOwnerMetadataEnvelopeV1({ writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }), material: { type: 'legacy', secret },
          ownerMetadata: owner.ownerMetadata, randomBytes: length => new Uint8Array(length).fill(7) }),
      });
    }
    context.sessionSpawnNewActionBoundarySpy.mockImplementationOnce(async input => {
      created = committed;
      return { ...spawnSuccess(created.id), executionTarget: input.executionTarget };
    });
    const router = { push: vi.fn(), replace: vi.fn() };
    const promptStore = createNewSessionPromptStore(draft.input);
    const hook = await renderHook(() => context.useCreateNewSession(createRetryParams(context.storageState.settings, {
      router, promptStore, draftId: acknowledgement.draftId, authoringOrigin: draft.authoringOrigin,
      selectedMachineId: ref.machineId, selectedPath: ref.rootPath,
      ...(originAtBirth ? { selectedMachine: createMachineFixture({ id: ref.machineId,
        operationProtocolCapabilities: { sessionSpawnAuthoringOrigin: { protocolVersions: [1] } },
        operationProtocolCapabilitiesRevision: 1,
      }) } : {}),
      backendTarget: { kind: 'agent', identity: BUNDLED_AGENT_CONTRIBUTION_IDENTITIES.codex },
      ...(e2ee ? { modelMode: 'gpt-6-luna', agentNewSessionOptions: { connectedServices: {
        v: 2, bindingsByServiceId: { 'happier.agent.codex/openai-codex': {
          source: 'connected', selection: 'group', groupId: 'codex-pool',
        } },
      } } } : {}),
      draftScope: context.scope, targetServerId: context.scope.serverId, targetAccountScope: context.scope,
      allowedTargetServerIds: [context.scope.serverId],
    })));
    try {
      await act(async () => { await hook.getCurrent().handleCreateSession(); });
      expect(context.sessionSpawnNewActionBoundarySpy, JSON.stringify({ alerts: context.modalAlertSpy.mock.calls,
        scope: storage.getState().profileScope, expectedScope: context.scope,
        spawn: await Promise.all(spawnActionObservation.mock.results.map(async result => {
          const value = await result.value;
          return value.ok ? { ok: true, result: value.result } : { code: value.errorCode };
        })),
        rpcMethods: context.machineRpcSpy.mock.calls.map(call => call[1]),
        machineCapabilities: Object.fromEntries(Object.entries(storage.getState().machineListByServerId).map(([serverId, machines]) =>
          [serverId, (machines ?? []).map(machine => ({ id: machine.id, capabilities: machine.operationProtocolCapabilities }))])),
        scopedRpc: await Promise.all(rpcObservation.mock.results.map(async result => {
          try { await result.value; return { ok: true }; }
          catch (error) { return error instanceof Error ? { name: error.name, message: error.message, stack: error.stack } : { type: typeof error }; }
        })),
      })).toHaveBeenCalledTimes(1);
      expect(context.modalAlertSpy.mock.calls, JSON.stringify(await Promise.all(hydration.mock.results.map(result => result.value)))).toEqual([]);
      expect(router.replace).toHaveBeenCalledTimes(1);
      const visible = storage.getState().sessions['L12-DEL-SMALL-created'];
      expect(visible).toMatchObject({ id: 'L12-DEL-SMALL-created', encryptionMode: e2ee ? 'e2ee' : 'plain' });
      const { readSessionOwnerMetadataView } = await import('@/sync/domains/session/readSessionOwnerMetadataView');
      expect(readSessionOwnerMetadataView(visible!)).toMatchObject({ path: ref.rootPath,
        work: { authoringOriginV1: draft.authoringOrigin } });
      if (e2ee) expect(context.sessionSpawnNewActionBoundarySpy.mock.calls[0]![0]).toMatchObject({
        agentTarget: { kind: 'agent', identity: BUNDLED_AGENT_CONTRIBUTION_IDENTITIES.codex },
        connectedServices: { v: 2, bindingsByServiceId: { 'happier.agent.codex/openai-codex': {
          source: 'connected', selection: 'group', groupId: 'codex-pool',
        } } },
      });
      expect(context.sessionSpawnNewActionBoundarySpy.mock.calls[0]![0].authoringOrigin).toEqual(originAtBirth ? draft.authoringOrigin : undefined);
      if (e2ee) expect(displayConflicts).toBe(0);
      if (publication === 'stable') await vi.waitFor(() => expect(displayConflicts).toBeGreaterThan(0));
      if (publication === 'newer-Session-push') expect(readSessionOwnerMetadataView(visible!)).toMatchObject({
        summary: { text: 'First turn completed', updatedAt: 2 },
      });
      expect(racedPublication).toBe(publication === 'newer-Session-push');
    } finally { rpcObservation.mockRestore(); hydration.mockRestore(); await hook.unmount(); }
  });

  it('publishes the first prompt as a launch attempt while spawn is unresolved', async () => {
    const { useCreateNewSession, sessionSpawnNewActionBoundarySpy, storageState } = await setupHarness();
    const spawnDeferred = createDeferred<SessionSpawnNewResultV1>();
    sessionSpawnNewActionBoundarySpy.mockImplementationOnce(async () => spawnDeferred.promise);
    const onLaunchAttemptChange = vi.fn();

    const settings = { experiments: false } as unknown as Settings;
    const machineEnvPresence: UseMachineEnvPresenceResult = {
      isPreviewEnvSupported: false,
      isLoading: false,
      meta: {},
      refreshedAt: null,
      refresh: () => {},
    };
    const router = { push: vi.fn(), replace: vi.fn() };

    const hook = await renderHook(() =>
      useCreateNewSession({
        launchIntentSignature: 'test-launch-intent',
        router,
        selectedMachineId: 'm1',
        selectedPath: '/tmp',
        selectedMachine: { id: 'm1', active: true, activeAt: Date.now(), metadata: { host: 'devbox' } },
        setIsCreating: vi.fn(),
        setIsResumeSupportChecking: vi.fn(),
        selectedProfileId: null,
        profileMap: new Map(),
        recentMachinePaths: [],
        agentType: 'codex' as any,
        permissionMode: 'default' as PermissionMode,
        modelMode: 'default' as ModelMode,
        promptStore: createNewSessionPromptStore('Start here'),
        resumeSessionId: '',
        agentNewSessionOptions: null,
        machineEnvPresence,
        secretBindingsByProfileId: {},
        selectedSecretIdByProfileIdByEnvVarName: {},
        resolveSavedSecretReference,
        sessionOnlySecretValueByProfileIdByEnvVarName: {},
        selectedMachineCapabilities: {},
        targetServerId: 'server-a',
        allowedTargetServerIds: ['server-a'],
        onLaunchAttemptChange,
      }),
    );

    let createPromise: Promise<void> | void | null = null;
    try {
      await act(async () => {
        createPromise = hook.getCurrent().handleCreateSession();
        await flushHookEffects({ turns: 2 });
      });

      await vi.waitFor(() => expect(sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(1));
      const publishedAttempts = onLaunchAttemptChange.mock.calls
        .map((call) => call[0])
        .filter(Boolean);
      expect(publishedAttempts[publishedAttempts.length - 1]).toEqual(expect.objectContaining({
        status: 'spawning',
        createdSessionId: null,
        prompt: expect.objectContaining({
          prompt: 'Start here',
          displayText: 'Start here',
        }),
      }));
      expect(storageState.upsertPendingMessage).not.toHaveBeenCalled();
    } finally {
      harness.storageState.applySessions([createSessionFixture({ id: 'session-created', serverId: 'server-a', encryptionMode: 'plain' })]);
      spawnDeferred.resolve(spawnSuccess('session-created'));
      await act(async () => {
        await createPromise;
      });
      await hook.unmount();
    }
  });

  it('shows a default-account launch refusal with the submitted Action request identity', async () => {
    const context = await setupTaskHarness({ httpsHome: true });
    const { buildManualSessionCreationKey } = await import('@/sync/domains/session/spawn/manualSessionSpawnOperation');
    spawnActionObservation.mockClear();
    const requestId = 'default-account-launch-request';
    const code = 'connected_account_purpose_catalog_unavailable';
    context.sessionSpawnNewActionBoundarySpy.mockResolvedValue({
      type: 'error', code: 'spawn_failed', retryable: true,
      launchError: { kind: 'launch_error', code, message: code, failureCause: {
        code, phase: 'authentication', failureReason: 'unknown', connectedServicesDefault: {
          v: 1, source: 'account_default', reason: code, phase: 'purpose_binding', catalogReason: 'unreachable',
        },
      } },
    });
    const hook = await renderHook(() => context.useCreateNewSession(createRetryParams(context.storageState.settings, {
      draftScope: context.scope, targetAccountScope: context.scope, targetServerId: context.scope.serverId,
      allowedTargetServerIds: [context.scope.serverId], launchUserAttemptId: requestId,
    })));
    try {
      await act(async () => { await hook.getCurrent().handleCreateSession(); });
      expect(context.sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(1);
      expect(context.sessionSpawnNewActionBoundarySpy.mock.calls[0]?.[0].creationKey).toBe(buildManualSessionCreationKey(requestId));
      expect(spawnActionObservation.mock.calls[0]?.[1]?.actionRequestId).toBe(requestId);
      const failure = readStartFailure(hook.getCurrent());
      const message = failure.text;
      expect(message).toContain(code);
      expect(message).toContain('purpose_binding');
      expect(message).toContain('unreachable');
      failure.openDetails();
      expect(context.modalAlertSpy.mock.calls.at(-1)?.[0]).toBe('approvals.technicalDetails');
      expect(context.modalAlertSpy.mock.calls.at(-1)?.[1]).toContain(requestId);
      expect(context.modalAlertSpy.mock.calls.at(-1)?.[1]).toContain(code);
    } finally { await hook.unmount(); }
  });

  it('settles a terminal directory preflight refusal without waiting for a spawn operation', async () => {
    const context = await setupTaskHarness({ httpsHome: true });
    const { writeNewSessionDraft, getSessionDraftSnapshot } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
    const { ACTION_OPERATION_RPC_METHODS_V2 } = await import('@happier-dev/protocol/actions/operations/v1');
    const { readSpawnAttemptCustodyState } = await import('@/sync/domains/session/spawn/spawnAttemptNonceStore');
    const draftId = 'directory-refusal-draft';
    const userAttemptId = 'directory-refusal-attempt';
    const prompt = 'Keep my first input';
    writeNewSessionDraft({ scope: context.scope, draftId, patch: { text: prompt }, materializationIntent: 'userEdit' });
    const methods: string[] = [];
    context.additionalBoundary.rpc = async method => {
      methods.push(method);
      if (method === RPC_METHODS.DAEMON_SESSION_CREATION_DIRECTORY_PREFLIGHT) return {
        error: 'filesystem_identity_custody_unavailable', errorCode: 'filesystem_identity_custody_unavailable',
        details: { reason: 'requester_identity_unavailable' },
      };
      return undefined;
    };
    const settlement = vi.fn();
    let terminalResultAtDraftRelease: unknown;
    const attempts = vi.fn(attempt => {
      if (attempt !== null) return;
      const custody = readSpawnAttemptCustodyState(context.scope);
      terminalResultAtDraftRelease = custody.status === 'valid'
        ? Object.values(custody.attempts).find(candidate => candidate.userAttemptId === userAttemptId)?.terminalResult
        : undefined;
    });
    const promptStore = createNewSessionPromptStore(prompt);
    const hook = await renderHook(() => {
      const [isCreating, setIsCreating] = React.useState(false);
      const launch = context.useCreateNewSession(createRetryParams(context.storageState.settings, {
        draftScope: context.scope, targetAccountScope: context.scope, targetServerId: context.scope.serverId,
        allowedTargetServerIds: [context.scope.serverId], draftId, launchUserAttemptId: userAttemptId,
        promptStore, onLaunchAttemptChange: attempts, setIsCreating,
      }));
      return { ...launch, isCreating };
    });
    try {
      await act(async () => { await hook.getCurrent().handleCreateSession({ onAfterCreatedSettled: settlement }); });
      expect(hook.getCurrent().isCreating).toBe(false);
      expect(settlement).toHaveBeenCalledWith({ status: 'rejected' });
      expect(readStartFailure(hook.getCurrent()).text).not.toBe('');
      expect(attempts.mock.calls.at(-1)?.[0]).toBeNull();
      expect(context.sessionSpawnNewActionBoundarySpy).not.toHaveBeenCalled();
      expect(terminalResultAtDraftRelease).toMatchObject({ type: 'error', code: 'spawn_failed', retryable: false,
        launchError: { code: 'filesystem_identity_custody_unavailable' } });
      expect(readSpawnAttemptCustodyState(context.scope)).toEqual({ status: 'missing' });
      expect(methods.filter(method => method === RPC_METHODS.DAEMON_SESSION_CREATION_DIRECTORY_PREFLIGHT)).toHaveLength(1);
      expect(methods).not.toContain(ACTION_OPERATION_RPC_METHODS_V2.list);
      expect(methods).not.toContain(ACTION_OPERATION_RPC_METHODS_V2.get);
      const retained = getSessionDraftSnapshot(context.scope, { kind: 'newSession', draftId });
      expect(readDraftComposerText(retained)).toBe(prompt);
      expect(retained?.localSupplement.launchUserAttemptId).toBeUndefined();
    } finally { await hook.unmount(); }
  });

  it('keeps a refused draft and consumes the successful retry before publishing Session started', async () => {
    const context = await setupTaskHarness();
    const { writeNewSessionDraft, listNewSessionDraftProjections } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
    const { newSessionBackgroundLaunches } = await import('../modules/newSessionBackgroundLaunches');
    const scope = context.scope;
    const draftId = 'retry-background-draft';
    const sessionId = 'retry-background-session';
    const prompt = 'Keep this prompt on failure';
    const listed = () => listNewSessionDraftProjections(scope).some(draft => draft.draftId === draftId);
    writeNewSessionDraft({ scope, draftId, patch: { text: prompt }, materializationIntent: 'userEdit' });
    expect(listed()).toBe(true);
    context.storageState.applySessions([createSessionFixture({ id: sessionId, serverId: scope.serverId, encryptionMode: 'plain' })]);
    context.sessionSpawnNewActionBoundarySpy
      .mockResolvedValueOnce({ type: 'error', code: 'spawn_failed', retryable: false })
      .mockResolvedValueOnce({ ...spawnSuccess(sessionId), executionTarget: { serverId: scope.serverId, machineId: 'm1' } });
    const router = { push: vi.fn(), replace: vi.fn() };
    const hook = await renderHook(() => context.useCreateNewSession(createRetryParams(context.storageState.settings, {
      draftScope: scope, targetAccountScope: scope, targetServerId: scope.serverId, allowedTargetServerIds: [scope.serverId],
      draftId, promptStore: createNewSessionPromptStore(prompt), router,
    })));
    const listedAtStart: boolean[] = [];
    newSessionBackgroundLaunches.resetForTests();
    const unsubscribe = newSessionBackgroundLaunches.subscribe(() => {
      if (newSessionBackgroundLaunches.read().latest?.kind === 'started') listedAtStart.push(listed());
    });
    const create = () => hook.getCurrent().handleCreateSession({ initialMessage: 'skip', deferAcceptedDraftClearToDocument: true });
    try {
      await act(create);
      expect(context.sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(1);
      expect(listed()).toBe(true);
      expect(router.replace).not.toHaveBeenCalled();

      await act(async () => {
        const retry = create();
        hook.getCurrent().handOffLaunchToBackground();
        await retry;
      });
      expect(context.sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(2);
      expect(listedAtStart).toEqual([false]);
      expect(listed()).toBe(false);
      expect(router.replace).not.toHaveBeenCalled();
    } finally {
      unsubscribe();
      newSessionBackgroundLaunches.resetForTests();
      await hook.unmount();
    }
  });

  it('reports the started Session when clearing its draft empties the docked composer', async () => {
    const context = await setupTaskHarness();
    const { writeNewSessionDraft, getSessionDraftSnapshot } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
    const sessionId = 'cleared-draft-session';
    const draftId = 'cleared-draft';
    const prompt = 'Start here';
    writeNewSessionDraft({ scope: context.scope, draftId, patch: { text: prompt }, materializationIntent: 'userEdit' });
    context.storageState.applySessions([createSessionFixture({ id: sessionId, serverId: context.scope.serverId, encryptionMode: 'plain' })]);
    context.sessionSpawnNewActionBoundarySpy.mockImplementation(async () => ({ ...spawnSuccess(sessionId),
      executionTarget: { serverId: context.scope.serverId, machineId: 'm1' },
      initialInput: { status: 'accepted' as const, localId: 'first-turn' } }));
    const { NewSessionEmbeddedHostProvider } = await import('@/components/sessions/new/navigation/newSessionHost');
    const host = { kind: 'docked' as const, params: { draftId, draftAfterSend: 'open' }, demanded: true,
      createdSessionPresentation: 'inPlace' as const, setParams: () => {}, openDraft: () => {}, onHandedOff: () => {} };
    const router = { push: vi.fn(), replace: vi.fn() };
    // The Project's folder and Preset are read from the draft, so both go with it.
    const draftShown = () => getSessionDraftSnapshot(context.scope, { kind: 'newSession', draftId }) !== null;
    const hook = await renderHook(() => context.useCreateNewSession(createRetryParams(context.storageState.settings, {
      draftScope: context.scope, targetAccountScope: context.scope, targetServerId: context.scope.serverId,
      allowedTargetServerIds: [context.scope.serverId], draftId, launchUserAttemptId: 'cleared-attempt',
      promptStore: createNewSessionPromptStore(prompt), router, getRequestedPath: () => draftShown() ? '/tmp' : '',
    })), { wrapper: ({ children }) => React.createElement(NewSessionEmbeddedHostProvider, { host, children }) });
    try {
      await act(async () => { await hook.getCurrent().handleCreateSession(); });
      expect(draftShown()).toBe(false);
      expect(router.replace, JSON.stringify(context.modalAlertSpy.mock.calls)).toHaveBeenCalledWith(expect.stringContaining(`/session/${sessionId}`), expect.anything());
    } finally { await hook.unmount(); }
  });

  it.each([
    { surface: 'the docked composer', hostStarts: false, offered: true },
    { surface: 'a chat embedded on another site', hostStarts: true, offered: false },
  ])('offers to choose an account or key when a shared Machine asks for one: $offered in $surface', async ({ hostStarts, offered }) => {
    const context = await setupTaskHarness();
    const refusal = { type: 'error' as const, code: 'agent_signed_out' as const, agentId: 'codex', retryable: false,
      launchError: { kind: 'launch_error' as const, code: 'agent_signed_out', message: 'Choose your own credential.',
        failureCause: { code: 'requester_agent_credential_required' as const, phase: 'authentication' as const, failureReason: 'authentication_required' as const } } };
    context.sessionSpawnNewActionBoundarySpy.mockImplementation(async () => refusal);
    const { NewSessionEmbeddedHostProvider } = await import('@/components/sessions/new/navigation/newSessionHost');
    const { t } = await import('@/text');
    const host = { kind: 'docked' as const, params: {}, demanded: true, createdSessionPresentation: 'inPlace' as const,
      setParams: () => {}, openDraft: () => {}, onHandedOff: () => {},
      ...(hostStarts ? { executeSpawnAction: async () => ({ ok: true as const, result: refusal }) } : {}) };
    const router = { push: vi.fn(), replace: vi.fn() };
    const hook = await renderHook(() => context.useCreateNewSession(createRetryParams(context.storageState.settings, {
      draftScope: context.scope, targetAccountScope: context.scope, targetServerId: context.scope.serverId,
      allowedTargetServerIds: [context.scope.serverId], launchUserAttemptId: 'own-credential-attempt',
      selectedMachine: createMachineFixture({ id: 'm1' }), promptStore: createNewSessionPromptStore('Start here'), router,
    })), { wrapper: ({ children }) => React.createElement(NewSessionEmbeddedHostProvider, { host, children }) });
    try {
      await act(async () => { await hook.getCurrent().handleCreateSession(); });
      const [title, , buttons = []] = context.modalAlertSpy.mock.calls.at(-1) ?? [];
      expect(title).toBe(t('machineAgents.requesterCredentialRequired', { agent: 'Codex', machine: 'm1' }));
      const choose = buttons.find(button => button.text === t('machineAgents.chooseAccountOrKey'));
      expect(Boolean(choose), JSON.stringify(context.modalAlertSpy.mock.calls)).toBe(offered);
      choose?.onPress?.();
      if (offered) expect(router.push).toHaveBeenCalledWith(expect.stringContaining('/machines/m1/agents'));
    } finally { await hook.unmount(); }
  });

  it.each([
    { outcome: 'accepted', surface: 'page' },
    { outcome: 'refused', surface: 'page' },
    { outcome: 'accepted', surface: 'docked handoff' },
  ] as const)('opens the committed Session in the $surface while its first turn settles as $outcome', async ({ outcome, surface }) => {
    const context = await setupTaskHarness();
    const { storage } = await import('@/sync/domains/state/storageStore');
    const { writeNewSessionDraft, getSessionDraftSnapshot } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
    const { ACTION_OPERATION_RPC_METHODS_V2 } = await import('@happier-dev/protocol/actions/operations/v1');
    const { projectSessionSpawnNewActionResultV1 } = await import('@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1');
    const { resolveSessionSpawnNewResultFailureMessage } = await import('@/sync/ops/actions/sessionSpawnFailurePresentation');
    const sessionId = 'spawnui-committed-session';
    const draftId = 'spawnui-draft';
    const prompt = 'Start here';
    writeNewSessionDraft({ scope: context.scope, draftId, patch: { text: prompt }, materializationIntent: 'userEdit' });
    context.storageState.applySessions([createSessionFixture({ id: sessionId, serverId: context.scope.serverId, encryptionMode: 'plain' })]);
    const address = { serverId: context.scope.serverId, machineId: 'm1', operationId: 'spawnui-operation' };
    const terminal = createDeferred<unknown>();
    let heldGets = 0;
    context.additionalBoundary.rpc = async (method) => {
      if (method !== ACTION_OPERATION_RPC_METHODS_V2.get) return undefined;
      heldGets += 1;
      return await terminal.promise;
    };
    context.sessionSpawnNewActionBoundarySpy.mockImplementation(async (input) => input.observeSessionCommit === true
      ? { type: 'pending', retryWithSameCreationKey: true, outcome: 'accepted', sessionId, operation: address }
      : { type: 'error', code: 'machine_offline', retryable: true });
    const machine = createMachineFixture({ id: 'm1',
      operationProtocolCapabilities: { sessionSpawn: { protocolVersions: [1, 2, 3] } }, operationProtocolCapabilitiesRevision: 1 });
    const { NewSessionEmbeddedHostProvider } = await import('@/components/sessions/new/navigation/newSessionHost');
    const onStartAnother = vi.fn();
    const host = { kind: 'docked' as const, params: { draftId, draftAfterSend: 'open' }, demanded: true,
      createdSessionPresentation: 'inPlace' as const, setParams: () => {}, openDraft: () => {}, onHandedOff: () => {} };
    const router = { push: vi.fn(), replace: vi.fn() };
    const setIsCreating = vi.fn();
    const hook = await renderHook(() => context.useCreateNewSession(createRetryParams(context.storageState.settings, {
      draftScope: context.scope, targetAccountScope: context.scope, targetServerId: context.scope.serverId, setIsCreating,
      allowedTargetServerIds: [context.scope.serverId], draftId, launchUserAttemptId: 'spawnui-attempt', selectedMachine: machine,
      promptStore: createNewSessionPromptStore(prompt), router, onStartAnother,
    })), surface === 'docked handoff' ? {
      wrapper: ({ children }) => React.createElement(NewSessionEmbeddedHostProvider, { host, children }),
    } : undefined);
    const firstMessage = () => storage.getState().sessionPending[sessionId]?.messages.find(message => message.text === prompt);
    const httpSeen: string[] = [];
    context.additionalBoundary.http = async (url, init) => { httpSeen.push(`${init?.method ?? 'GET'} ${url.pathname}`); return null; };
    const capture = vi.spyOn(await import('@/utils/system/sentry'), 'captureExceptionIfEnabled');
    onTestFailed(() => console.error('SPAWNUI-DIAG', JSON.stringify({ httpSeen: httpSeen.slice(-25),
      captured: capture.mock.calls.map(([error]) => String(error instanceof Error ? error.stack?.split('\n').slice(0, 5).join(' | ') : error)),
      alerts: context.modalAlertSpy.mock.calls.map(call => call.slice(0, 2)) })));
    let createPromise: Promise<void> | undefined;
    try {
      await act(async () => {
        createPromise = hook.getCurrent().handleCreateSession();
        await flushHookEffects({ cycles: 8, turns: 4 });
      });
      // Presented at commit, while the launch is still held on its one exact-operation read.
      await vi.waitFor(() => expect(heldGets).toBe(1), { timeout: 20_000 });
      expect(router.replace).toHaveBeenCalledTimes(1);
      expect(router.replace).toHaveBeenCalledWith(expect.stringContaining(`/session/${sessionId}`), expect.anything());
      if (surface === 'docked handoff') {
        expect(onStartAnother).not.toHaveBeenCalled();
        expect(router.replace).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ opensDestination: true }));
      }
      expect(firstMessage()).toMatchObject({ source: 'local_outbound', pendingLaunch: { state: 'starting' } });
      expect(firstMessage()?.deliveryStatus).toBeUndefined();
      expect(storage.getState().markSessionOptimisticThinking).not.toHaveBeenCalled();
      const firstTurnLocalId = firstMessage()!.localId!;
      // The destination replaces the New Session screen: the launch completes without its launcher.
      await hook.unmount();

      const refusal = { type: 'error' as const, code: 'spawn_failed' as const, retryable: false,
        launchError: { kind: 'launch_error' as const, code: 'provider_model_not_found', message: 'provider_model_not_found' } };
      const settled = outcome === 'accepted'
        ? { ...spawnSuccess(sessionId), executionTarget: { serverId: context.scope.serverId, machineId: 'm1' },
          initialInput: { status: 'accepted' as const, localId: firstTurnLocalId } }
        : refusal;
      terminal.resolve({ kind: 'found', operation: { version: 1, operationId: address.operationId, revision: 3,
        actionId: 'session.spawn_new', state: 'succeeded', scope: { accountId: context.scope.accountId, machineId: 'm1' },
        requestId: 'spawnui-request', title: 'Create session', createdAt: 1, startedAt: 2, settledAt: 3,
        cancellation: 'supported', result: projectSessionSpawnNewActionResultV1(settled) } });
      await act(async () => { await createPromise; });

      expect(context.sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(1);
      expect(heldGets).toBe(1);
      expect(router.replace).toHaveBeenCalledTimes(1);
      const { sync } = await import('@/sync/sync');
      expect(sync.sendMessage).not.toHaveBeenCalled();
      if (outcome === 'accepted') {
        expect(firstMessage()).toMatchObject({ localId: firstTurnLocalId, deliveryStatus: 'accepted' });
        expect(firstMessage()?.pendingLaunch).toBeUndefined();
        expect(storage.getState().markSessionOptimisticThinking).toHaveBeenCalledWith(sessionId);
        expect(context.modalAlertSpy).not.toHaveBeenCalled();
      } else {
        expect(firstMessage()).toMatchObject({ localId: firstTurnLocalId, text: prompt,
          pendingLaunch: { state: 'failed', message: resolveSessionSpawnNewResultFailureMessage(refusal), draftId } });
        expect(storage.getState().markSessionOptimisticThinking).not.toHaveBeenCalled();
        // The row carries the typed reason; a non-retryable refusal offers no Retry anywhere.
        expect(context.modalAlertSpy).not.toHaveBeenCalled();
        expect(readDraftComposerText(getSessionDraftSnapshot(context.scope, { kind: 'newSession', draftId }))).toBe(prompt);
      }
    } finally {
      terminal.resolve({ kind: 'not_found' });
      await createPromise?.catch(() => undefined);
      await hook.unmount();
    }
  });

  it.each([
    ['their own computer', undefined],
    ["another person's computer", { custodian: { accountId: 'machine-owner', displayName: 'Alex' }, role: 'use' as const, resourceMode: 'plain' as const, accessState: 'ready' as const }],
  ])('says in the docked composer that a start left to the background on %s waits for its person, and opens that Session', async (_place, access) => {
    const context = await setupTaskHarness();
    const { actionOperationStore } = await import('@/sync/domains/actionOperations/actionOperationStore');
    const { ACTION_OPERATION_RPC_METHODS_V2 } = await import('@happier-dev/protocol/actions/operations/v1');
    const { newSessionBackgroundLaunches } = await import('../modules/newSessionBackgroundLaunches');
    const { useNewSessionBackgroundLaunchStatus } = await import('../components/useNewSessionBackgroundLaunchStatus');
    const { NewSessionEmbeddedHostProvider } = await import('@/components/sessions/new/navigation/newSessionHost');
    const { t } = await import('@/text');
    const sessionId = 'background-setup-session';
    context.storageState.applySessions([createSessionFixture({ id: sessionId, serverId: context.scope.serverId, encryptionMode: 'plain' })]);
    const address = { serverId: context.scope.serverId, machineId: 'm1', operationId: 'background-setup-operation' };
    const terminal = createDeferred<unknown>();
    context.additionalBoundary.rpc = async (method) => method === ACTION_OPERATION_RPC_METHODS_V2.get ? await terminal.promise : undefined;
    context.sessionSpawnNewActionBoundarySpy.mockImplementation(async () => (
      { type: 'pending', retryWithSameCreationKey: true, outcome: 'accepted', sessionId, operation: address }));
    const publish = (revision: number, held: boolean) => actionOperationStore.mergeSnapshots({ serverId: context.scope.serverId, snapshots: [{
      version: 1, operationId: address.operationId, revision, actionId: 'session.spawn_new', state: 'running',
      scope: { accountId: context.scope.accountId, machineId: 'm1' }, title: 'Create session', createdAt: 1, startedAt: 2, cancellation: 'supported',
      domainRef: { kind: 'projectCommand', purpose: 'setup', serverId: context.scope.serverId, machineId: 'm1', workspaceRefId: 'checkout',
        cwd: '/repo', destinationSessionId: sessionId },
      ...(held ? { setupReview: { kind: 'pendingApproval' as const, code: 'project_setup_consent_required' as const,
        reviewedEffectDigest: 'reviewed', reviewedEffect: {} } } : {}) }] });
    const host = { kind: 'docked' as const, params: {}, demanded: true,
      createdSessionPresentation: 'inPlace' as const, setParams: () => {}, openDraft: () => {}, onHandedOff: () => {} };
    const router = { push: vi.fn(), replace: vi.fn() };
    const onStartAnother = vi.fn();
    newSessionBackgroundLaunches.resetForTests();
    const hook = await renderHook(() => context.useCreateNewSession(createRetryParams(context.storageState.settings, {
      draftScope: context.scope, targetAccountScope: context.scope, targetServerId: context.scope.serverId,
      allowedTargetServerIds: [context.scope.serverId], launchUserAttemptId: 'background-setup-attempt',
      selectedMachine: createMachineFixture({ id: 'm1', ...(access ? { access } : {}),
        operationProtocolCapabilities: { sessionSpawn: { protocolVersions: [1, 2, 3] } }, operationProtocolCapabilitiesRevision: 1 }),
      promptStore: createNewSessionPromptStore('Start here'), router, onStartAnother,
    })), { wrapper: ({ children }) => React.createElement(NewSessionEmbeddedHostProvider, { host, children }) });
    const openSession = vi.fn();
    const line = await renderHook(() => useNewSessionBackgroundLaunchStatus({ openSession, openDraft: () => {} }));
    let createPromise: Promise<void> | undefined;
    try {
      await act(async () => {
        createPromise = hook.getCurrent().handleCreateSession();
        await flushHookEffects({ cycles: 8, turns: 4 });
      });
      await vi.waitFor(() => expect(onStartAnother).toHaveBeenCalledTimes(1), { timeout: 20_000 });
      await act(async () => { await flushHookEffects({ cycles: 4, turns: 4 }); publish(1, false); });
      expect(line.getCurrent()).toMatchObject({ text: t('sessionDrafts.startingInBackground') });
      expect(line.getCurrent()?.action).toBeUndefined();
      await act(async () => { publish(2, true); });
      expect(line.getCurrent()?.text).toBe(t('approvals.waitingForYou'));
      act(() => { line.getCurrent()?.action?.onPress(); });
      expect(openSession).toHaveBeenCalledWith(expect.stringContaining(`/session/${sessionId}`));
      await act(async () => { publish(3, false); });
      expect(line.getCurrent()).toMatchObject({ text: t('sessionDrafts.startingInBackground') });
      // The composer stays where it is: only the person opens the Session.
      expect(router.replace).not.toHaveBeenCalled();
    } finally {
      terminal.resolve({ kind: 'not_found' });
      await act(async () => { await createPromise?.catch(() => undefined); });
      await line.unmount();
      await hook.unmount();
      newSessionBackgroundLaunches.resetForTests();
      actionOperationStore.reset();
    }
  });

  it.each(['accepted', 'refused'] as const)('keeps a sent message out of Drafts from the moment its Session exists until the start is %s', async (outcome) => {
    const context = await setupTaskHarness();
    const { writeNewSessionDraft } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
    const { actionOperationStore } = await import('@/sync/domains/actionOperations/actionOperationStore');
    const { ACTION_OPERATION_RPC_METHODS_V2 } = await import('@happier-dev/protocol/actions/operations/v1');
    const { NewSessionDraftsSection } = await import('@/components/sessions/shell/NewSessionDraftsSection');
    const sessionId = `drafts-committed-session-${outcome}`;
    const [sentDraftId, otherDraftId] = [`drafts-sent-${outcome}`, `drafts-other-${outcome}`];
    const prompt = 'Start here';
    const other = `Another task beside the ${outcome} start`;
    const write = (draftId: string, text: string) => writeNewSessionDraft({
      scope: context.scope, draftId, patch: { text }, materializationIntent: 'userEdit' });
    write(sentDraftId, prompt);
    context.storageState.applySessions([createSessionFixture({ id: sessionId, serverId: context.scope.serverId, encryptionMode: 'plain' })]);
    const address = { serverId: context.scope.serverId, machineId: 'm1', operationId: `drafts-operation-${outcome}` };
    const userAttemptId = `drafts-attempt-${outcome}`;
    const operation = { version: 1 as const, operationId: address.operationId, revision: 1, actionId: 'session.spawn_new' as const,
      state: 'running' as const, scope: { accountId: context.scope.accountId, machineId: 'm1' }, requestId: `manual:${userAttemptId}`,
      title: 'Create session', createdAt: 1, startedAt: 2, cancellation: 'supported' as const };
    const pushRunning = () => actionOperationStore.mergeSnapshots({ serverId: context.scope.serverId, snapshots: [operation] });
    const spawned = createDeferred<void>();
    const terminal = createDeferred<unknown>();
    context.additionalBoundary.rpc = async (method) => method === ACTION_OPERATION_RPC_METHODS_V2.get ? await terminal.promise : undefined;
    context.sessionSpawnNewActionBoundarySpy.mockImplementation(async () => {
      await spawned.promise;
      return { type: 'pending', retryWithSameCreationKey: true, outcome: 'accepted', sessionId, operation: address };
    });
    const router = { push: vi.fn(), replace: vi.fn() };
    const hook = await renderHook(() => context.useCreateNewSession(createRetryParams(context.storageState.settings, {
      draftScope: context.scope, targetAccountScope: context.scope, targetServerId: context.scope.serverId,
      allowedTargetServerIds: [context.scope.serverId], draftId: sentDraftId, launchUserAttemptId: userAttemptId,
      selectedMachine: createMachineFixture({ id: 'm1',
        operationProtocolCapabilities: { sessionSpawn: { protocolVersions: [1, 2, 3] } }, operationProtocolCapabilitiesRevision: 1 }),
      promptStore: createNewSessionPromptStore(prompt), router,
    })));
    let drafts = await renderScreen(React.createElement(NewSessionDraftsSection));
    const listed = () => [prompt, other].filter(text => drafts.getTextContent().includes(text));
    let createPromise: Promise<void> | undefined;
    try {
      await act(async () => {
        createPromise = hook.getCurrent().handleCreateSession();
        await flushHookEffects({ cycles: 8, turns: 4 });
        pushRunning();
      });
      // No Session yet: the start is still only this draft.
      expect(listed()).toEqual([prompt]);
      await act(async () => { spawned.resolve(); });
      await vi.waitFor(() => expect(router.replace).toHaveBeenCalledTimes(1), { timeout: 20_000 });
      await act(async () => { await flushHookEffects({ cycles: 4, turns: 4 }); });
      expect(listed()).toEqual([]);
      await hook.unmount();

      // Another message typed meanwhile is its own draft.
      await act(async () => { write(otherDraftId, other); });
      expect(listed()).toEqual([other]);

      // A reloaded App has only what is stored, then hears of the running start again.
      await drafts.unmount();
      actionOperationStore.reset();
      drafts = await renderScreen(React.createElement(NewSessionDraftsSection));
      expect(listed()).toEqual([prompt, other]);
      await act(async () => { pushRunning(); });
      expect(listed()).toEqual([other]);

      const settled = outcome === 'accepted'
        ? { ...spawnSuccess(sessionId), executionTarget: { serverId: context.scope.serverId, machineId: 'm1' },
          initialInput: { status: 'accepted' as const, localId: 'first-turn' } }
        : { type: 'error' as const, code: 'spawn_failed' as const, retryable: false };
      terminal.resolve({ kind: 'found', operation: { ...operation, state: 'succeeded', revision: 2, settledAt: 3,
        result: projectSessionSpawnNewActionResultV1(settled) } });
      await act(async () => { await createPromise; });
      expect(listed()).toEqual(outcome === 'accepted' ? [other] : [prompt, other]);
    } finally {
      spawned.resolve();
      terminal.resolve({ kind: 'not_found' });
      await createPromise?.catch(() => undefined);
      await hook.unmount();
      await drafts.unmount();
    }
  });

  it('lists a sent draft again when its text is changed while the start is running', async () => {
    const context = await setupTaskHarness();
    const { writeNewSessionDraft } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
    const { captureNewSessionDraftLaunchCurrentness } = await import('@/components/sessions/new/modules/newSessionDraftLifecycle');
    const { acquireSpawnAttemptCustody, markSpawnAttemptCreated } = await import('@/sync/domains/session/spawn/spawnAttemptNonceStore');
    const { actionOperationStore } = await import('@/sync/domains/actionOperations/actionOperationStore');
    const { NewSessionDraftsSection } = await import('@/components/sessions/shell/NewSessionDraftsSection');
    const [draftId, userAttemptId] = ['drafts-edited', 'drafts-edited-attempt'];
    const write = (text: string) => writeNewSessionDraft({ scope: context.scope, draftId, patch: { text }, materializationIntent: 'userEdit' });
    write('Sent text');
    captureNewSessionDraftLaunchCurrentness({ scope: context.scope, draftId, launchUserAttemptId: userAttemptId });
    const attempt = { scope: context.scope, machineId: 'm1', targetFingerprint: 'edited-target', userAttemptId };
    const acquired = await acquireSpawnAttemptCustody({ ...attempt, submissionState: 'submitted' });
    if (acquired.status !== 'acquired') throw new Error('Expected launch custody');
    actionOperationStore.mergeSnapshots({ serverId: context.scope.serverId, snapshots: [{ version: 1, operationId: 'drafts-edited-operation',
      revision: 1, actionId: 'session.spawn_new', state: 'running', scope: { accountId: context.scope.accountId, machineId: 'm1' },
      requestId: userAttemptId, title: 'Create session', createdAt: 1, startedAt: 2, cancellation: 'supported' }] });
    const drafts = await renderScreen(React.createElement(NewSessionDraftsSection));
    const listed = () => ['Sent text and a new thought', 'Sent text'].find(text => drafts.getTextContent().includes(text)) ?? null;
    try {
      expect(listed()).toBe('Sent text');
      await act(async () => { await markSpawnAttemptCreated({ ...attempt, nonce: acquired.record.nonce, createdSessionId: 'edited-session' }); });
      expect(listed()).toBeNull();
      await act(async () => { write('Sent text and a new thought'); });
      expect(listed()).toBe('Sent text and a new thought');
    } finally { await drafts.unmount(); }
  });

  it.each([{ brokenReads: 1 }, { brokenReads: 2 }])('never calls an accepted start failed when $brokenReads outcome read(s) break off', async ({ brokenReads }) => {
    const context = await setupTaskHarness();
    const { ACTION_OPERATION_RPC_METHODS_V2 } = await import('@happier-dev/protocol/actions/operations/v1');
    const { resolveSessionSpawnNewResultFailureMessage } = await import('@/sync/ops/actions/sessionSpawnFailurePresentation');
    const userAttemptId = `broken-outcome-read-${brokenReads}`;
    const result = { ...spawnSuccess('broken-read-session'), executionTarget: { serverId: context.scope.serverId, machineId: 'm1' } };
    const operation = { version: 1 as const, operationId: `broken-read-operation-${brokenReads}`, revision: 1,
      actionId: 'session.spawn_new' as const, state: 'running' as const, scope: { accountId: context.scope.accountId, machineId: 'm1' },
      requestId: userAttemptId, title: 'Create session', createdAt: 1, startedAt: 2, cancellation: 'supported' as const };
    let outcomeReads = 0;
    context.additionalBoundary.rpc = async (method) => {
      if (method === ACTION_OPERATION_RPC_METHODS_V2.list) return { items: [operation], nextCursor: null };
      if (method !== ACTION_OPERATION_RPC_METHODS_V2.get) return undefined;
      outcomeReads += 1;
      if (outcomeReads <= brokenReads) throw new TypeError('Failed to fetch');
      return { kind: 'found', operation: { ...operation, state: 'succeeded', revision: 2, settledAt: 3, result: projectSessionSpawnNewActionResultV1(result) } };
    };
    context.storageState.applySessions([createSessionFixture({ id: result.sessionId, serverId: context.scope.serverId, encryptionMode: 'plain' })]);
    // The Machine's receipt names its operation, so the start Action makes the first read itself.
    context.sessionSpawnNewActionBoundarySpy.mockResolvedValueOnce({ type: 'pending', retryWithSameCreationKey: true, outcome: 'accepted',
      operation: { ...result.executionTarget, operationId: operation.operationId } });
    const router = { push: vi.fn(), replace: vi.fn() };
    const hook = await renderHook(() => context.useCreateNewSession(createRetryParams(context.storageState.settings, {
      draftScope: context.scope, targetAccountScope: context.scope, targetServerId: context.scope.serverId,
      allowedTargetServerIds: [context.scope.serverId], draftId: `broken-read-draft-${brokenReads}`, launchUserAttemptId: userAttemptId,
      promptStore: createNewSessionPromptStore('One requester prompt'), router,
    })));
    try {
      await act(async () => { await hook.getCurrent().handleCreateSession(); });
      expect(outcomeReads).toBe(2);
      expect(context.sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(1);
      if (brokenReads === 1) {
        expect(router.replace).toHaveBeenCalledWith(expect.stringContaining('/session/broken-read-session'), expect.anything());
        expect(context.modalAlertSpy).not.toHaveBeenCalled();
      } else {
        expect(router.replace).not.toHaveBeenCalled();
        const message = readStartFailure(hook.getCurrent()).text;
        expect(message).toBe(resolveSessionSpawnNewResultFailureMessage({ type: 'pending', retryWithSameCreationKey: true, outcome: 'unknown' }));
        expect(message).not.toContain('newSession.failedToStart');
      }
    } finally {
      await hook.unmount();
    }
  });

  it.each(['succeeded', 'retired'] as const)('retains requester acceptance without custodian-only operation pushes through %s and ignores a mis-wired neighbor', async terminalState => {
    const context = await setupTaskHarness();
    const { actionOperationStore } = await import('@/sync/domains/actionOperations/actionOperationStore');
    const { readManualSessionSpawnOperation } = await import('@/sync/domains/session/spawn/manualSessionSpawnOperation');
    const { ACTION_OPERATION_RPC_METHODS_V2, ActionOperationGetV2RequestSchema } = await import('@happier-dev/protocol/actions/operations/v1');
    const userAttemptId = 'requester-start-without-push';
    const result = { ...spawnSuccess('requester-start-session'), executionTarget: { serverId: context.scope.serverId, machineId: 'm1' } };
    const operation = {
      version: 1 as const, operationId: 'requester-start-operation', revision: 1,
      actionId: 'session.spawn_new' as const, state: 'running' as const,
      scope: { accountId: context.scope.accountId, machineId: 'm1' },
      requestId: userAttemptId, title: 'Create session', createdAt: 1, startedAt: 2,
      cancellation: 'supported' as const,
    };
    const terminal = createDeferred<unknown>();
    let waitingForTerminal = false;
    context.additionalBoundary.rpc = async (method, input) => {
      if (method === ACTION_OPERATION_RPC_METHODS_V2.list) return {
        items: [{ ...operation, operationId: 'neighbor', requestId: 'another-click' }, operation], nextCursor: null,
      };
      if (method !== ACTION_OPERATION_RPC_METHODS_V2.get) return undefined;
      expect(ActionOperationGetV2RequestSchema.parse(input)).toMatchObject({ operationId: operation.operationId, waitForTerminal: true });
      waitingForTerminal = true;
      return await terminal.promise;
    };
    context.sessionSpawnNewActionBoundarySpy.mockResolvedValueOnce({ type: 'pending', retryWithSameCreationKey: true, outcome: 'accepted' });
    const router = { push: vi.fn(), replace: vi.fn() };
    const settlement = vi.fn();
    const hook = await renderHook(() => context.useCreateNewSession(createRetryParams(context.storageState.settings, {
      draftScope: context.scope, targetAccountScope: context.scope, targetServerId: context.scope.serverId,
      allowedTargetServerIds: [context.scope.serverId], draftId: 'requester-start-draft', launchUserAttemptId: userAttemptId,
      promptStore: createNewSessionPromptStore('One requester prompt'), router,
    })));
    let createPromise: ReturnType<ReturnType<typeof hook.getCurrent>['handleCreateSession']> | undefined;
    try {
      await act(async () => {
        createPromise = hook.getCurrent().handleCreateSession({ onAfterCreatedSettled: settlement });
        await flushHookEffects({ cycles: 8, turns: 4 });
      });
      await vi.waitFor(() => expect(waitingForTerminal).toBe(true));
      expect(settlement).not.toHaveBeenCalled();
      if (terminalState === 'retired') {
        await hook.unmount();
        terminal.resolve({ kind: 'found', operation: { ...operation, state: 'succeeded', revision: 2, settledAt: 3, result: projectSessionSpawnNewActionResultV1(result) } });
        await createPromise;
        expect(settlement).not.toHaveBeenCalled();
        expect(router.replace).not.toHaveBeenCalled();
        expect(router.push).not.toHaveBeenCalled();
        expect(context.modalAlertSpy).not.toHaveBeenCalled();
        expect(context.sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(1);
        expect(readManualSessionSpawnOperation(context.scope, userAttemptId)?.operationId).toBe(operation.operationId);
        expect(Array.from(actionOperationStore.getSnapshot().operationsByKey.values())
          .some(candidate => candidate.snapshot.operationId === 'neighbor')).toBe(false);
        return;
      }
      await act(async () => {
        context.storageState.applySessions([createSessionFixture({ id: result.sessionId, serverId: context.scope.serverId, encryptionMode: 'plain' })]);
        terminal.resolve({ kind: 'found', operation: { ...operation, state: 'succeeded', revision: 2, settledAt: 3, result: projectSessionSpawnNewActionResultV1(result) } });
      });
      await vi.waitFor(() => expect(settlement).toHaveBeenCalledWith({ status: 'accepted', sessionId: result.sessionId }));
      await createPromise;
      expect(router.replace).toHaveBeenCalledWith(expect.stringContaining('/session/requester-start-session'), expect.anything());
      expect(context.modalAlertSpy).not.toHaveBeenCalled();
      expect(context.sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(1);
    } finally {
      terminal.resolve({ kind: 'not_found' });
      await createPromise;
      await hook.unmount();
    }
  });

  it.each(['succeeded', 'failed', 'cancelled', 'retired'] as const)('joins a daemon-qualified manual start through canonical %s settlement without warning or replay', async terminalState => {
    const context = await setupTaskHarness();
    const { actionOperationStore } = await import('@/sync/domains/actionOperations/actionOperationStore');
    const { writeNewSessionDraft, getSessionDraftSnapshot } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
    const draftId = 'accepted-start-draft';
    const userAttemptId = 'accepted-start-attempt';
    const daemonServerId = 'stack_agent-qa-machine-resources__id_default';
    const prompt = 'Keep the accepted first input';
    writeNewSessionDraft({ scope: context.scope, draftId, patch: { text: prompt }, materializationIntent: 'userEdit' });
    const operation = {
      version: 1 as const, operationId: 'accepted-start-operation', revision: 1,
      actionId: 'session.spawn_new' as const, state: 'running' as const,
      scope: { accountId: context.scope.accountId, machineId: 'm1' },
      requestId: `manual:${userAttemptId}`, title: 'Create session', createdAt: 1, startedAt: 2,
      cancellation: 'supported' as const,
    };
    const { ACTION_OPERATION_RPC_METHODS_V2 } = await import('@happier-dev/protocol/actions/operations/v1');
    const terminal = createDeferred<unknown>();
    let operationDetailReads = 0;
    context.additionalBoundary.rpc = async (method, input) => {
      if (method !== ACTION_OPERATION_RPC_METHODS_V2.get) return undefined;
      operationDetailReads += 1;
      expect(input).toMatchObject({ operationId: operation.operationId, waitForTerminal: true });
      return await terminal.promise;
    };
    context.sessionSpawnNewActionBoundarySpy.mockImplementationOnce(async () => {
      actionOperationStore.mergeSnapshots({ serverId: context.scope.serverId, snapshots: [operation] });
      return { type: 'pending', retryWithSameCreationKey: true, outcome: 'accepted',
        operation: { serverId: daemonServerId, machineId: 'm1', operationId: operation.operationId } };
    });
    const router = { push: vi.fn(), replace: vi.fn() };
    const settlement = vi.fn();
    const attempts = vi.fn();
    const promptStore = createNewSessionPromptStore(prompt);
    const hook = await renderHook(() => {
      const [isCreating, setIsCreating] = React.useState(false);
      const launch = context.useCreateNewSession(createRetryParams(context.storageState.settings, {
        draftScope: context.scope, targetAccountScope: context.scope, targetServerId: context.scope.serverId,
        allowedTargetServerIds: [context.scope.serverId], draftId, launchUserAttemptId: userAttemptId,
        promptStore, router, onLaunchAttemptChange: attempts, setIsCreating,
      }));
      return { ...launch, isCreating };
    });
    await act(async () => {
      hook.getCurrent().handleCreateSession({ onAfterCreatedSettled: settlement });
      await flushHookEffects({ cycles: 8, turns: 4 });
    });
    await vi.waitFor(() => expect(context.sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(operationDetailReads).toBe(1));
    expect(context.modalAlertSpy).not.toHaveBeenCalled();
    expect(settlement).not.toHaveBeenCalled();
    expect(hook.getCurrent().isCreating).toBe(true);
    expect(router.replace).not.toHaveBeenCalled();
    expect(attempts.mock.calls.at(-1)?.[0]).toMatchObject({ status: 'spawning' });
    expect(readDraftComposerText(getSessionDraftSnapshot(context.scope, { kind: 'newSession', draftId }))).toBe(prompt);
    if (terminalState === 'retired') {
      await hook.unmount();
      terminal.resolve({ kind: 'not_found' });
      expect(router.replace).not.toHaveBeenCalled();
      expect(context.modalAlertSpy).not.toHaveBeenCalled();
      expect(readDraftComposerText(getSessionDraftSnapshot(context.scope, { kind: 'newSession', draftId }))).toBe(prompt);
      return;
    }
    const result = { ...spawnSuccess('accepted-start-session'), executionTarget: { serverId: daemonServerId, machineId: 'm1' } };
    const observedDetailHttp: string[] = [];
    context.additionalBoundary.http = async (url, init) => {
      observedDetailHttp.push(`${init?.method ?? 'GET'} ${url.pathname}`);
      return null;
    };
    await act(async () => {
      context.storageState.applySessions([createSessionFixture({ id: result.sessionId, serverId: context.scope.serverId, encryptionMode: 'plain' })]);
      actionOperationStore.mergeSnapshots({ serverId: context.scope.serverId, snapshots: [{ ...operation,
        state: terminalState, revision: 2, settledAt: 3,
        // The real daemon list deliberately omits settled result bodies. The
        // qualified get owner retains the actual first-input disposition.
        ...(terminalState === 'failed' ? { error: { errorCode: 'spawn_failed', error: 'Runner failed' } } : {}),
      }] });
      terminal.resolve({ kind: 'found', operation: { ...operation, state: terminalState, revision: 2, settledAt: 3,
        ...(terminalState === 'succeeded' ? { result: projectSessionSpawnNewActionResultV1(result) } : {}),
        ...(terminalState === 'failed' ? { error: { errorCode: 'spawn_failed', error: 'Runner failed' } } : {}),
      } });
      await flushHookEffects({ cycles: 8, turns: 4 });
    });
    await vi.waitFor(async () => {
      await flushHookEffects({ cycles: 8, turns: 4 });
      expect(settlement.mock.calls.length, JSON.stringify({ alerts: context.modalAlertSpy.mock.calls,
        rpcMethods: context.machineRpcSpy.mock.calls.map(call => call[1]), detailHttp: observedDetailHttp,
        operationDetailReads, latestAttempt: attempts.mock.calls.at(-1)?.[0]?.status,
        routed: router.replace.mock.calls.length,
        endpointStatus: context.storageState.endpointStatus, endpointReason: context.storageState.endpointReason })).toBe(1);
      if (terminalState === 'succeeded') expect(router.replace).toHaveBeenCalledTimes(1);
    });
    expect(context.sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(1);
    if (terminalState === 'succeeded') {
      expect(router.replace).toHaveBeenCalledWith(expect.stringContaining('/session/accepted-start-session'), expect.anything());
      expect(settlement).toHaveBeenCalledWith({ status: 'accepted', sessionId: result.sessionId });
      expect(context.storageState.sessionPending[result.sessionId]?.messages).toEqual(expect.arrayContaining([
        expect.objectContaining({ localId: 'input-accepted-start-session', text: prompt, deliveryStatus: 'accepted' }),
      ]));
      const { sync } = await import('@/sync/sync');
      expect(sync.sendMessage).not.toHaveBeenCalled();
      expect(context.modalAlertSpy).not.toHaveBeenCalled();
    } else {
      expect(router.replace).not.toHaveBeenCalled();
      expect(readDraftComposerText(getSessionDraftSnapshot(context.scope, { kind: 'newSession', draftId }))).toBe(prompt);
    }
    await hook.unmount();
  });

  it('keeps a pending Action unresolved without duplicating creation', async () => {
    const {
      useCreateNewSession,
      modalAlertSpy,
      sessionSpawnNewActionBoundarySpy,
      storageState,
    } = await setupHarness();

    harness.storageState.applySessions([createSessionFixture({ id: 'session-created', serverId: 'server-a', encryptionMode: 'plain' })]);
    sessionSpawnNewActionBoundarySpy.mockResolvedValueOnce({
      type: 'pending',
        retryWithSameCreationKey: true,
        outcome: 'unknown',
    });

    const settings = { experiments: false } as unknown as Settings;
    const machineEnvPresence: UseMachineEnvPresenceResult = {
      isPreviewEnvSupported: false,
      isLoading: false,
      meta: {},
      refreshedAt: null,
      refresh: () => {},
    };
    const router = { push: vi.fn(), replace: vi.fn() };

    const hook = await renderHook(() =>
      useCreateNewSession({
        launchIntentSignature: 'test-launch-intent',
        router,
        selectedMachineId: 'm1',
        selectedPath: '/tmp',
        selectedMachine: { id: 'm1', active: true, activeAt: Date.now(), metadata: { host: 'devbox' } },
        setIsCreating: vi.fn(),
        setIsResumeSupportChecking: vi.fn(),
        selectedProfileId: null,
        profileMap: new Map(),
        recentMachinePaths: [],
        agentType: 'codex' as any,
        permissionMode: 'default' as PermissionMode,
        modelMode: 'default' as ModelMode,
        promptStore: createNewSessionPromptStore('Start here'),
        resumeSessionId: '',
        agentNewSessionOptions: null,
        machineEnvPresence,
        secretBindingsByProfileId: {},
        selectedSecretIdByProfileIdByEnvVarName: {},
        resolveSavedSecretReference,
        sessionOnlySecretValueByProfileIdByEnvVarName: {},
        selectedMachineCapabilities: {},
        targetServerId: undefined,
        allowedTargetServerIds: undefined,
      }),
    );

    await act(async () => {
      await hook.getCurrent().handleCreateSession();
    });
    await flushHookEffects({ runOnlyPendingTimers: true });

    const creationKey = (sessionSpawnNewActionBoundarySpy.mock.calls[0]?.[0] as any)?.creationKey;
    expect(creationKey).toEqual(expect.stringMatching(/^manual:new-session-attempt-/));
    expect(sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(1);
    expect(sessionSpawnNewActionBoundarySpy.mock.calls[0]?.[0]).not.toHaveProperty('initialPrompt');
    expect(router.replace).not.toHaveBeenCalled();
    // Said once above the composer, without the request id: that stays behind Technical details.
    expect(modalAlertSpy).not.toHaveBeenCalled();
    const failure = readStartFailure(hook.getCurrent());
    expect(failure.text).toBe('newSession.launchStillPendingBody');
    await act(async () => { failure.retry(); });
    await vi.waitFor(() => expect(sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(2));
    expect((sessionSpawnNewActionBoundarySpy.mock.calls[1]?.[0] as any)?.creationKey).toBe(creationKey);
    expect(hook.getCurrent().startFailureLine).toBeNull();

    await hook.unmount();
  });

  it.each([
    // A browser fetch that never reached its Home rejects with this exact TypeError.
    { name: 'a launch that fails to reach its Home', rejection: () => new TypeError('Failed to fetch'),
      body: 'errors.networkError', code: 'action_failed' },
    // An adapter carries the Action failure, with the terminal creation test's typed result in its details.
    { name: 'a thrown typed start refusal', rejection: () => Object.assign(new Error('spawn adapter rejected'), {
      ok: false, errorCode: 'spawn_failed', error: 'spawn adapter rejected', details: {
        type: 'error', code: 'spawn_failed', retryable: false,
        launchError: { kind: 'launch_error', code: 'workspace_preparation_failed', message: 'The workspace could not be prepared',
          failureCause: { phase: 'client_start', failureReason: 'unknown' } },
      } satisfies SessionSpawnNewResultV1 }),
      body: 'The workspace could not be prepared', code: 'spawn_failed' },
  ])('presents $name in one sentence, with codes behind Technical details', async (launch) => {
    const { useCreateNewSession, modalAlertSpy, sessionSpawnNewActionBoundarySpy } = await setupHarness();
    sessionSpawnNewActionBoundarySpy.mockRejectedValueOnce(launch.rejection());
    const machineEnvPresence: UseMachineEnvPresenceResult = {
      isPreviewEnvSupported: false, isLoading: false, meta: {}, refreshedAt: null, refresh: () => {},
    };
    const hook = await renderHook(() =>
      useCreateNewSession({
        launchIntentSignature: 'test-launch-intent',
        router: { push: vi.fn(), replace: vi.fn() },
        selectedMachineId: 'm1',
        selectedPath: '/tmp',
        selectedMachine: { id: 'm1', active: true, activeAt: Date.now(), metadata: { host: 'devbox' } },
        setIsCreating: vi.fn(),
        setIsResumeSupportChecking: vi.fn(),
        selectedProfileId: null,
        profileMap: new Map(),
        recentMachinePaths: [],
        agentType: 'codex' as any,
        permissionMode: 'default' as PermissionMode,
        modelMode: 'default' as ModelMode,
        promptStore: createNewSessionPromptStore('Start here'),
        resumeSessionId: '',
        agentNewSessionOptions: null,
        machineEnvPresence,
        secretBindingsByProfileId: {},
        selectedSecretIdByProfileIdByEnvVarName: {},
        resolveSavedSecretReference,
        sessionOnlySecretValueByProfileIdByEnvVarName: {},
        selectedMachineCapabilities: {},
        targetServerId: undefined,
        allowedTargetServerIds: undefined,
      }),
    );

    await act(async () => {
      await hook.getCurrent().handleCreateSession();
    });
    await flushHookEffects({ runOnlyPendingTimers: true });

    expect(modalAlertSpy).not.toHaveBeenCalled();
    const failure = readStartFailure(hook.getCurrent());
    const body = failure.text;
    // One human sentence: no exception text, error code or technical field inlined.
    expect(String(body)).toContain(launch.body);
    for (const raw of ['Failed to fetch', 'spawn adapter rejected', 'spawn_failed', 'workspace_preparation_failed', 'action_failed']) {
      expect(String(body)).not.toContain(raw);
    }
    failure.openDetails();
    expect(modalAlertSpy).toHaveBeenCalledWith('approvals.technicalDetails', expect.stringContaining(launch.code));
    expect(String(modalAlertSpy.mock.calls[0]?.[1])).not.toContain('Failed to fetch');

    await hook.unmount();
  });

  it.each([
    {
      initialInput: { status: 'rejected', code: 'session_input_target_unavailable' } as const,
      expectedTitle: 'newSession.initialInputRejectedTitle',
      expectedLabel: 'session.pendingMessages.admissionRejected.targetUnavailable',
    },
    {
      initialInput: {
        status: 'outcomeUnknown' as const,
        localId: 'input-session-created',
        code: 'session_input_rejoin_unavailable',
      },
      // The Session exists and the draft is kept: the title says what to do, never a bare "Error".
      expectedTitle: 'newSession.initialInputNotConfirmedTitle',
      expectedLabel: 'newSession.initialInputNotConfirmed',
    },
    {
      // Home already holds a message under this id, so nobody may claim it wasn't sent.
      initialInput: { status: 'rejected' as const, code: 'session_input_idempotency_conflict' as const },
      expectedTitle: 'newSession.initialInputNotConfirmedTitle',
      expectedLabel: 'newSession.initialInputNotConfirmed',
    },
    {
      initialInput: { status: 'rejected', code: 'session_input_storage_unavailable' } as const,
      expectedTitle: 'newSession.initialInputRejectedTitle',
      expectedLabel: 'session.pendingMessages.admissionRejected.storageUnavailable',
    },
  ])('opens a Session with a failed-send row and a kept draft for $initialInput.status ($initialInput.code)', async ({ initialInput, expectedTitle, expectedLabel }) => {
    const { useCreateNewSession, sessionSpawnNewActionBoundarySpy, storageState, modalAlertSpy, scope } = await setupTaskHarness();
    const { getPendingMessageVisualState } = await import('@/components/sessions/pending/pendingMessageVisualState');
    const { storage } = await import('@/sync/domains/state/storageStore');
    const { prepareSessionDraftPersistenceStorage } = await import('@/sync/ops/sessionDrafts/sessionDraftPersistenceStorage');
    await prepareSessionDraftPersistenceStorage();
    const { getSessionDraftSnapshot } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
    harness.storageState.applySessions([createSessionFixture({ id: 'session-created', serverId: scope.serverId, encryptionMode: 'plain' })]);
    sessionSpawnNewActionBoundarySpy.mockResolvedValueOnce({
      ...spawnSuccess('session-created'),
      type: 'success', disposition: 'created', sessionId: 'session-created',
      executionTarget: { serverId: scope.serverId, machineId: 'm1' },
      organizationPlacement: { folderId: null, tagIds: [] },
      initialInput,
    });
    let firstPromptAtNavigation: string | undefined;
    let rowsAtNavigation: typeof storageState.sessionPending[string]['messages'] = [];
    let warnedBeforeNavigation = false;
    const code = initialInput.code;
    const router = { push: vi.fn(), replace: vi.fn(() => {
      firstPromptAtNavigation = readDraftComposerText(getSessionDraftSnapshot(scope, { kind: 'session', sessionId: 'session-created' }));
      rowsAtNavigation = storage.getState().sessionPending['session-created']?.messages ?? [];
      warnedBeforeNavigation = modalAlertSpy.mock.calls.some((call) => typeof call[1] === 'string'
        && call[1].includes(expectedLabel) && call[1].includes(code));
    }) };
    const hook = await renderHook(() => useCreateNewSession(createRetryParams(storageState.settings, {
      promptStore: createNewSessionPromptStore('Keep this first prompt'), router,
      draftScope: scope, targetServerId: scope.serverId, allowedTargetServerIds: [scope.serverId],
      targetAccountScope: scope,
    })));
    await act(async () => { await hook.getCurrent().handleCreateSession(); });
    expect(sessionSpawnNewActionBoundarySpy.mock.calls, JSON.stringify({ alerts: modalAlertSpy.mock.calls, rpc: harness.machineRpcSpy.mock.calls })).toHaveLength(1);
    expect(sessionSpawnNewActionBoundarySpy.mock.calls[0]?.[0].initialInput).toEqual({ text: 'Keep this first prompt' });
    expect(readDraftComposerText(getSessionDraftSnapshot(scope, { kind: 'session', sessionId: 'session-created' }))).toBe('Keep this first prompt');
    const { sync } = await import('@/sync/sync');
    expect(sync.sendMessage).not.toHaveBeenCalled();
    expect(router.replace).toHaveBeenCalledTimes(1);
    expect(rowsAtNavigation).toEqual([
      expect.objectContaining({ text: 'Keep this first prompt', accountActor: expect.objectContaining({ serverId: scope.serverId, accountId: scope.accountId }), localId: 'localId' in initialInput ? initialInput.localId : expect.any(String) }),
    ]);
    expect(getPendingMessageVisualState(rowsAtNavigation[0]!)).toMatchObject({
      kind: 'send_failed',
      deliveryBlockedPresentation: {
        labelKey: expectedTitle,
        isUnknown: expectedTitle === 'newSession.initialInputNotConfirmedTitle',
        message: expectedTitle === 'newSession.initialInputNotConfirmedTitle'
          ? 'session.pendingMessages.deliveryBlockedReasons.deliveryOutcomeUncertain'
          : expectedLabel,
      },
    });
    // Launch dialogs pass their optional buttons through; `undefined` keeps the default OK.
    expect(modalAlertSpy).toHaveBeenCalledWith(expectedTitle, expect.stringContaining(code), undefined);
    expect(modalAlertSpy).toHaveBeenCalledWith(expectedTitle, expect.stringContaining(expectedLabel), undefined);
    expect(warnedBeforeNavigation).toBe(true);
    expect(firstPromptAtNavigation).toBe('Keep this first prompt');
    await hook.unmount();
  });

  it.each([
    ['in the conversation'],
    // Its computer is still launching, so the message waits in the Session's queue.
    ['in the queue'],
  ])('opens a Session without notice or kept draft when Home already stores its unconfirmed first message %s', async (place) => {
    const { useCreateNewSession, sessionSpawnNewActionBoundarySpy, storageState, modalAlertSpy, scope, additionalBoundary } = await setupTaskHarness();
    const { storage } = await import('@/sync/domains/state/storageStore');
    const { getSessionDraftSnapshot } = await import('@/sync/ops/sessionDrafts/sessionDraftRepository');
    const sessionId = 'session-already-delivered';
    const localId = 'input-already-delivered';
    const prompt = 'Already delivered prompt';
    const session = createPlainSessionCurrentProjectionRecordFixture({ id: sessionId });
    const content = { t: 'plain', v: { role: 'user', content: { type: 'text', text: prompt } } };
    const queued = place === 'in the queue';
    additionalBoundary.http = async url => url.pathname === `/v2/sessions/${sessionId}/messages/by-local-id/${localId}`
      ? queued ? Response.json({ error: 'message_not_found' }, { status: 404 })
        : Response.json({ message: { id: 'delivered', seq: 1, localId, createdAt: 1, content } })
      : url.pathname === `/v2/sessions/${sessionId}/pending` ? Response.json({ pending: queued ? [{ localId, content,
          status: 'queued', deliveryState: null, position: 0, requestedAction: { action: 'auto' }, createdAt: 1, updatedAt: 1 }] : [] })
      : url.pathname === `/v2/sessions/${sessionId}` ? Response.json({ session }) : null;
    harness.storageState.applySessions([createSessionFixture({ id: sessionId, serverId: scope.serverId, encryptionMode: 'plain' })]);
    sessionSpawnNewActionBoundarySpy.mockResolvedValueOnce({
      ...spawnSuccess(sessionId), executionTarget: { serverId: scope.serverId, machineId: 'm1' },
      initialInput: { status: 'outcomeUnknown', localId, code: 'machine_socket_ack_timeout' },
    });
    const router = { push: vi.fn(), replace: vi.fn() };
    const hook = await renderHook(() => useCreateNewSession(createRetryParams(storageState.settings, {
      promptStore: createNewSessionPromptStore(prompt), router,
      draftScope: scope, targetServerId: scope.serverId, allowedTargetServerIds: [scope.serverId], targetAccountScope: scope,
    })));
    await act(async () => { await hook.getCurrent().handleCreateSession(); });
    expect(router.replace).toHaveBeenCalledTimes(1);
    expect(modalAlertSpy).not.toHaveBeenCalled();
    expect(readDraftComposerText(getSessionDraftSnapshot(scope, { kind: 'session', sessionId }))).toBeFalsy();
    expect((storage.getState().sessionPending[sessionId]?.messages ?? []).filter(row => row.sendState === 'failed')).toEqual([]);
    await hook.unmount();
  });

  it('retries an outcome-unknown Action with the same creation identity', async () => {
    const {
      useCreateNewSession,
      modalAlertSpy,
      sessionSpawnNewActionBoundarySpy,
      storageState,
      scope,
    } = await setupCurrentAccountSessionActionHarness();

    harness.storageState.applySessions([createSessionFixture({ id: 'session-after-retry', serverId: scope.serverId, encryptionMode: 'plain' })]);
    sessionSpawnNewActionBoundarySpy
      .mockResolvedValueOnce({
        type: 'pending',
        retryWithSameCreationKey: true,
        outcome: 'unknown',
      })
      .mockResolvedValueOnce(spawnSuccess('session-after-retry'));

    const settings = { experiments: false } as unknown as Settings;
    const machineEnvPresence: UseMachineEnvPresenceResult = {
      isPreviewEnvSupported: false,
      isLoading: false,
      meta: {},
      refreshedAt: null,
      refresh: () => {},
    };
    const router = { push: vi.fn(), replace: vi.fn() };

    const hook = await renderHook(() =>
      useCreateNewSession({
        launchIntentSignature: 'test-launch-intent',
        router,
        selectedMachineId: 'm1',
        selectedPath: '/tmp',
        selectedMachine: { id: 'm1', active: true, activeAt: Date.now(), metadata: { host: 'devbox' } },
        setIsCreating: vi.fn(),
        setIsResumeSupportChecking: vi.fn(),
        selectedProfileId: null,
        profileMap: new Map(),
        recentMachinePaths: [],
        agentType: 'codex' as any,
        permissionMode: 'default' as PermissionMode,
        modelMode: 'default' as ModelMode,
        promptStore: createNewSessionPromptStore('Retry same nonce'),
        resumeSessionId: '',
        agentNewSessionOptions: null,
        machineEnvPresence,
        secretBindingsByProfileId: {},
        selectedSecretIdByProfileIdByEnvVarName: {},
        resolveSavedSecretReference,
        sessionOnlySecretValueByProfileIdByEnvVarName: {},
        selectedMachineCapabilities: {},
        draftScope: scope,
        targetServerId: scope.serverId,
        allowedTargetServerIds: undefined,
      }),
    );

    await act(async () => {
      await hook.getCurrent().handleCreateSession();
    });
    await flushHookEffects();

    expect(router.replace).not.toHaveBeenCalled();
    const firstSpawnOptions = sessionSpawnNewActionBoundarySpy.mock.calls[0]?.[0] as {
      creationKey?: string;
    };
    expect(firstSpawnOptions).not.toHaveProperty('initialPrompt');
    await act(async () => { await hook.getCurrent().handleCreateSession(); });

    expect(sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(2);
    expect(sessionSpawnNewActionBoundarySpy.mock.calls[1]?.[0]).toEqual(expect.objectContaining({
      creationKey: firstSpawnOptions.creationKey,
    }));
    expect(router.replace).toHaveBeenCalledWith(`/session/session-after-retry?serverId=${scope.serverId}`, expect.anything());

    await hook.unmount();
  });

  it('retains the real custody creation identity across remount after an unknown outcome', async () => {
    const {
      useCreateNewSession,
      sessionSpawnNewActionBoundarySpy,
      storageState,
    } = await setupHarness();

    harness.storageState.applySessions([createSessionFixture({
      id: 'session-from-operation-settlement',
      serverId: 'server-a',
      encryptionMode: 'plain',
    })]);
    sessionSpawnNewActionBoundarySpy
      .mockResolvedValueOnce({
        type: 'pending',
        retryWithSameCreationKey: true,
        outcome: 'unknown',
      })
      .mockResolvedValueOnce(spawnSuccess('session-from-operation-settlement'));

    const settings = { experiments: false } as unknown as Settings;
    const machineEnvPresence: UseMachineEnvPresenceResult = {
      isPreviewEnvSupported: false,
      isLoading: false,
      meta: {},
      refreshedAt: null,
      refresh: () => {},
    };

    let durableUserAttemptId: string | null = null;
    const createHook = () =>
      useCreateNewSession({
        launchIntentSignature: 'test-launch-intent',
        router: { push: vi.fn(), replace: vi.fn() },
        selectedMachineId: 'm1',
        selectedPath: '/tmp',
        selectedMachine: { id: 'm1', active: true, activeAt: Date.now(), metadata: { host: 'devbox' } },
        setIsCreating: vi.fn(),
        setIsResumeSupportChecking: vi.fn(),
        selectedProfileId: null,
        profileMap: new Map(),
        recentMachinePaths: [],
        agentType: 'codex' as any,
        permissionMode: 'default' as PermissionMode,
        modelMode: 'default' as ModelMode,
        promptStore: createNewSessionPromptStore('Retry after route stall'),
        resumeSessionId: '',
        agentNewSessionOptions: null,
        machineEnvPresence,
        secretBindingsByProfileId: {},
        selectedSecretIdByProfileIdByEnvVarName: {},
        resolveSavedSecretReference,
        sessionOnlySecretValueByProfileIdByEnvVarName: {},
        selectedMachineCapabilities: {},
        targetServerId: undefined,
        allowedTargetServerIds: undefined,
        launchUserAttemptId: durableUserAttemptId,
        onLaunchUserAttemptIdChange: (next) => {
          durableUserAttemptId = next;
        },
      });

    const firstHook = await renderHook(createHook);
    await act(async () => {
      await firstHook.getCurrent().handleCreateSession();
    });
    await flushHookEffects({ runOnlyPendingTimers: true });
    await firstHook.unmount();

    const secondHook = await renderHook(createHook);
    await act(async () => {
      await secondHook.getCurrent().handleCreateSession();
    });
    await flushHookEffects({ runOnlyPendingTimers: true });
    await secondHook.unmount();

    const firstSpawnOptions = sessionSpawnNewActionBoundarySpy.mock.calls[0]?.[0] as {
      creationKey?: string;
    };
    const secondSpawnOptions = sessionSpawnNewActionBoundarySpy.mock.calls[1]?.[0] as {
      creationKey?: string;
    };

    expect(secondSpawnOptions.creationKey).toBe(sessionSpawnNewActionBoundarySpy.mock.calls[0]?.[0].creationKey);
    expect(secondSpawnOptions.creationKey).toMatch(/^manual:.+/);
  });

  it('keeps the unresolved launch barrier after remounting with a changed prompt on the same launch scope', async () => {
    const {
      useCreateNewSession,
      sessionSpawnNewActionBoundarySpy,
    } = await setupHarness();

    sessionSpawnNewActionBoundarySpy
      .mockResolvedValue({
        type: 'pending',
        retryWithSameCreationKey: true,
        outcome: 'unknown',
      });

    const settings = { experiments: false } as unknown as Settings;
    const machineEnvPresence: UseMachineEnvPresenceResult = {
      isPreviewEnvSupported: false,
      isLoading: false,
      meta: {},
      refreshedAt: null,
      refresh: () => {},
    };

    const createHook = (sessionPrompt: string) =>
      useCreateNewSession({
        launchIntentSignature: 'test-launch-intent',
        router: { push: vi.fn(), replace: vi.fn() },
        selectedMachineId: 'm-remount-prompt',
        selectedPath: '/tmp',
        selectedMachine: { id: 'm-remount-prompt', active: true, activeAt: Date.now(), metadata: { host: 'devbox' } },
        setIsCreating: vi.fn(),
        setIsResumeSupportChecking: vi.fn(),
        selectedProfileId: null,
        profileMap: new Map(),
        recentMachinePaths: [],
        agentType: 'codex' as any,
        permissionMode: 'default' as PermissionMode,
        modelMode: 'default' as ModelMode,
        promptStore: createNewSessionPromptStore(sessionPrompt),
        resumeSessionId: '',
        agentNewSessionOptions: null,
        machineEnvPresence,
        secretBindingsByProfileId: {},
        selectedSecretIdByProfileIdByEnvVarName: {},
        resolveSavedSecretReference,
        sessionOnlySecretValueByProfileIdByEnvVarName: {},
        selectedMachineCapabilities: {},
        targetServerId: undefined,
        allowedTargetServerIds: undefined,
      });

    const firstHook = await renderHook(() => createHook('First timed-out prompt'));
    await act(async () => {
      await firstHook.getCurrent().handleCreateSession();
    });
    await flushHookEffects({ runOnlyPendingTimers: true });
    await firstHook.unmount();

    const firstSpawnOptions = sessionSpawnNewActionBoundarySpy.mock.calls[0]?.[0] as {
      creationKey?: string;
    };

    const secondHook = await renderHook(() => createHook('Changed prompt after timeout'));
    await act(async () => {
      await secondHook.getCurrent().handleCreateSession();
    });
    await flushHookEffects({ runOnlyPendingTimers: true });
    await secondHook.unmount();

    const secondSpawnOptions = sessionSpawnNewActionBoundarySpy.mock.calls[1]?.[0] as {
      creationKey?: string;
    };

    expect(sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(2);
    expect(secondSpawnOptions.creationKey).not.toBe(firstSpawnOptions.creationKey);
  });

  it('rotates the action identity when the canonical launch intent changes on the same mounted screen', async () => {
    const {
      useCreateNewSession,
      sessionSpawnNewActionBoundarySpy,
    } = await setupHarness();

    sessionSpawnNewActionBoundarySpy
      .mockResolvedValue({
        type: 'pending',
        retryWithSameCreationKey: true,
        outcome: 'unknown',
      });

    const settings = { experiments: false } as unknown as Settings;
    const machineEnvPresence: UseMachineEnvPresenceResult = {
      isPreviewEnvSupported: false,
      isLoading: false,
      meta: {},
      refreshedAt: null,
      refresh: () => {},
    };

    const hook = await renderHook(
      ({ launchIntentSignature }: { launchIntentSignature: string }) =>
        useCreateNewSession({
          router: { push: vi.fn(), replace: vi.fn() },
          selectedMachineId: 'm-mounted-prompt',
          selectedPath: '/tmp',
          selectedMachine: { id: 'm-mounted-prompt', active: true, activeAt: Date.now(), metadata: { host: 'devbox' } },
          setIsCreating: vi.fn(),
          setIsResumeSupportChecking: vi.fn(),
          selectedProfileId: null,
          profileMap: new Map(),
          recentMachinePaths: [],
          agentType: 'codex' as any,
          permissionMode: 'default' as PermissionMode,
          modelMode: 'default' as ModelMode,
          promptStore: createNewSessionPromptStore('Unchanged prompt'),
          resumeSessionId: '',
          agentNewSessionOptions: null,
          machineEnvPresence,
          secretBindingsByProfileId: {},
          selectedSecretIdByProfileIdByEnvVarName: {},
          resolveSavedSecretReference,
          sessionOnlySecretValueByProfileIdByEnvVarName: {},
          selectedMachineCapabilities: {},
          targetServerId: undefined,
          allowedTargetServerIds: undefined,
          launchUserAttemptId: 'persisted-attempt-a',
          launchIntentSignature,
        }),
      { initialProps: { launchIntentSignature: 'intent-a' } },
    );

    await act(async () => {
      await hook.getCurrent().handleCreateSession();
    });
    await flushHookEffects({ runOnlyPendingTimers: true });

    const firstSpawnOptions = sessionSpawnNewActionBoundarySpy.mock.calls[0]?.[0] as {
      creationKey?: string;
    };

    await hook.rerender({ launchIntentSignature: 'intent-b' });
    await act(async () => {
      await hook.getCurrent().handleCreateSession();
    });
    await flushHookEffects({ runOnlyPendingTimers: true });

    expect(sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(2);
    const secondSpawnOptions = sessionSpawnNewActionBoundarySpy.mock.calls[1]?.[0] as {
      creationKey?: string;
    };
    expect(secondSpawnOptions.creationKey).not.toBe(firstSpawnOptions.creationKey);

    await hook.unmount();
  });

  it('offers Retry for daemon-unavailable post-create follow-up failures without creating another session', async () => {
    const { useCreateNewSession, modalAlertSpy, sessionSpawnNewActionBoundarySpy, storageState } = await setupHarness();

    harness.storageState.applySessions([createSessionFixture({ id: 'session-created', serverId: 'server-a', encryptionMode: 'plain' })]);
    sessionSpawnNewActionBoundarySpy.mockResolvedValueOnce(spawnSuccess('session-created'));
    const retryableFollowUpError = Object.assign(new Error('Machine target not available for session'), {
      rpcErrorCode: RPC_ERROR_CODES.METHOD_NOT_AVAILABLE,
    });
    const afterCreated = vi.fn()
      .mockRejectedValueOnce(retryableFollowUpError)
      .mockResolvedValueOnce(undefined);

    const settings = { experiments: false } as unknown as Settings;
    const machineEnvPresence: UseMachineEnvPresenceResult = {
      isPreviewEnvSupported: false,
      isLoading: false,
      meta: {},
      refreshedAt: null,
      refresh: () => {},
    };
    const router = { push: vi.fn(), replace: vi.fn() };

    const hook = await renderHook(() =>
      useCreateNewSession({
        launchIntentSignature: 'test-launch-intent',
        router,
        selectedMachineId: 'm1',
        selectedPath: '/tmp',
        selectedMachine: { id: 'm1', active: false, activeAt: Date.now() - 5 * 60_000, metadata: { host: 'devbox' } },
        setIsCreating: vi.fn(),
        setIsResumeSupportChecking: vi.fn(),
        selectedProfileId: null,
        profileMap: new Map(),
        recentMachinePaths: [],
        agentType: 'codex' as any,
        permissionMode: 'default' as PermissionMode,
        modelMode: 'default' as ModelMode,
        promptStore: createNewSessionPromptStore(''),
        resumeSessionId: '',
        agentNewSessionOptions: null,
        machineEnvPresence,
        secretBindingsByProfileId: {},
        selectedSecretIdByProfileIdByEnvVarName: {},
        resolveSavedSecretReference,
        sessionOnlySecretValueByProfileIdByEnvVarName: {},
        selectedMachineCapabilities: {},
        targetServerId: undefined,
        allowedTargetServerIds: undefined,
      }),
    );

    let createPromise: Promise<void> | void | null = null;
    await act(async () => {
      createPromise = hook.getCurrent().handleCreateSession({ afterCreated });
    });
    await vi.waitFor(() => expect(modalAlertSpy.mock.calls.some((call) => {
      const buttons = call[2];
      return Array.isArray(buttons) && buttons.some((button) => button?.text === 'common.retry');
    })).toBe(true));
    const retryAlertCall = modalAlertSpy.mock.calls.find((call) => {
      const buttons = call[2];
      return Array.isArray(buttons) && buttons.some((button) => button?.text === 'common.retry');
    });
    expect(retryAlertCall).toBeTruthy();
    expect(modalAlertSpy.mock.calls.some((call) => call[0] === 'common.error')).toBe(false);
    const buttons = (retryAlertCall?.[2] ?? []) as any[];
    const retry = buttons.find((button) => button?.text === 'common.retry');
    expect(typeof retry?.onPress).toBe('function');

    await act(async () => {
      retry.onPress();
    });
    await createPromise;

    expect(sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(1);
    expect(afterCreated).toHaveBeenCalledTimes(2);
    expect(afterCreated).toHaveBeenLastCalledWith(expect.objectContaining({
      sessionId: 'session-created',
      effectiveSpawnServerId: 'server-a',
      launchAttempt: expect.objectContaining({
        attachmentMessageLocalId: expect.stringMatching(/^plugin-input-v1:/),
      }),
    }));
    expect(router.replace).toHaveBeenCalledTimes(1);

    await hook.unmount();
  });

  it('drops duplicate create requests while a launch is already in flight', async () => {
    const { useCreateNewSession, sessionSpawnNewActionBoundarySpy, storageState } = await setupHarness();

    harness.storageState.applySessions([createSessionFixture({ id: 'session-created', serverId: 'server-a', encryptionMode: 'plain' })]);
    sessionSpawnNewActionBoundarySpy.mockResolvedValue(spawnSuccess('session-created'));
    let resolveAfterCreated: () => void = () => {
      throw new Error('expected afterCreated to be waiting');
    };
    const afterCreated = vi.fn(async () => new Promise<void>((resolve) => {
      resolveAfterCreated = resolve;
    }));

    const settings = { experiments: false } as unknown as Settings;
    const machineEnvPresence: UseMachineEnvPresenceResult = {
      isPreviewEnvSupported: false,
      isLoading: false,
      meta: {},
      refreshedAt: null,
      refresh: () => {},
    };

    const hook = await renderHook(() =>
      useCreateNewSession({
        launchIntentSignature: 'test-launch-intent',
        router: { push: vi.fn(), replace: vi.fn() },
        selectedMachineId: 'm1',
        selectedPath: '/tmp',
        selectedMachine: { id: 'm1', active: true, activeAt: Date.now(), metadata: { host: 'devbox' } },
        setIsCreating: vi.fn(),
        setIsResumeSupportChecking: vi.fn(),
        selectedProfileId: null,
        profileMap: new Map(),
        recentMachinePaths: [],
        agentType: 'codex' as any,
        permissionMode: 'default' as PermissionMode,
        modelMode: 'default' as ModelMode,
        promptStore: createNewSessionPromptStore(''),
        resumeSessionId: '',
        agentNewSessionOptions: null,
        machineEnvPresence,
        secretBindingsByProfileId: {},
        selectedSecretIdByProfileIdByEnvVarName: {},
        resolveSavedSecretReference,
        sessionOnlySecretValueByProfileIdByEnvVarName: {},
        selectedMachineCapabilities: {},
        targetServerId: undefined,
        allowedTargetServerIds: undefined,
      }),
    );

    let firstCreate: Promise<void> | void | null = null;
    let secondCreate: Promise<void> | void | null = null;
    await act(async () => {
      firstCreate = hook.getCurrent().handleCreateSession({ initialMessage: 'skip', afterCreated });
      await flushHookEffects({ cycles: 1, turns: 1 });
      secondCreate = hook.getCurrent().handleCreateSession({ initialMessage: 'skip', afterCreated });
      await flushHookEffects({ cycles: 1, turns: 1 });
    });

    await vi.waitFor(() => expect(afterCreated).toHaveBeenCalledTimes(1));
    expect(sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(1);
    expect(afterCreated).toHaveBeenCalledTimes(1);

    resolveAfterCreated();
    await firstCreate;
    await secondCreate;

    await hook.unmount();
  });

  it.each([
    { change: 'server', targetServerId: 'server-b', path: '/tmp/project ' },
    { change: 'literal folder', targetServerId: 'server-a', path: '/tmp/project' },
  ])('does not navigate when the $change changes before completion', async ({ targetServerId, path }) => {
    const { useCreateNewSession, sessionSpawnNewActionBoundarySpy, storageState } = await setupHarness();

    harness.storageState.applySessions([createSessionFixture({ id: 'session-created', serverId: 'server-a', encryptionMode: 'plain' })]);
    sessionSpawnNewActionBoundarySpy.mockResolvedValueOnce(spawnSuccess('session-created'));
    let resolveAfterCreated: () => void = () => {
      throw new Error('expected afterCreated to be waiting');
    };
    const afterCreated = vi.fn(async () => new Promise<void>((resolve) => {
      resolveAfterCreated = resolve;
    }));

    const settings = { experiments: false } as unknown as Settings;
    const machineEnvPresence: UseMachineEnvPresenceResult = {
      isPreviewEnvSupported: false,
      isLoading: false,
      meta: {},
      refreshedAt: null,
      refresh: () => {},
    };
    const router = { push: vi.fn(), replace: vi.fn() };
    const setIsCreating = vi.fn();

    const hook = await renderHook(
      (props: { targetServerId: string | null; path: string }) =>
        useCreateNewSession({
        launchIntentSignature: 'test-launch-intent',
          router,
          selectedMachineId: 'm1',
          selectedPath: props.path,
          selectedMachine: { id: 'm1', active: true, activeAt: Date.now(), metadata: { host: 'devbox' } },
          setIsCreating,
          setIsResumeSupportChecking: vi.fn(),
          selectedProfileId: null,
          profileMap: new Map(),
          recentMachinePaths: [],
          agentType: 'codex' as any,
          permissionMode: 'default' as PermissionMode,
          modelMode: 'default' as ModelMode,
          promptStore: createNewSessionPromptStore(''),
          resumeSessionId: '',
          agentNewSessionOptions: null,
          machineEnvPresence,
          secretBindingsByProfileId: {},
          selectedSecretIdByProfileIdByEnvVarName: {},
          resolveSavedSecretReference,
          sessionOnlySecretValueByProfileIdByEnvVarName: {},
          selectedMachineCapabilities: {},
          targetServerId: props.targetServerId,
          allowedTargetServerIds: ['server-a', 'server-b'],
        }),
      { initialProps: { targetServerId: 'server-a' as string | null, path: '/tmp/project ' } },
    );

    let createPromise: Promise<void> | void | null = null;
    await act(async () => {
      createPromise = hook.getCurrent().handleCreateSession({ initialMessage: 'skip', afterCreated });
      await flushHookEffects({ cycles: 1, turns: 1 });
    });
    await vi.waitFor(() => expect(afterCreated).toHaveBeenCalledTimes(1));
    await hook.rerender({ targetServerId, path });

    resolveAfterCreated();
    await createPromise;
    await flushHookEffects({ cycles: 8, turns: 4 });

    expect(sessionSpawnNewActionBoundarySpy.mock.calls[0]?.[0]).toMatchObject({ directory: { kind: 'path', path: '/tmp/project ' } });
    expect(router.replace).not.toHaveBeenCalled();
    expect(setIsCreating).toHaveBeenLastCalledWith(false);

    await hook.unmount();
  });

  it('keeps routing when macOS resolves a /tmp launch path to its /private/tmp canonical path', async () => {
    const { useCreateNewSession, sessionSpawnNewActionBoundarySpy, storageState } = await setupHarness();

    harness.storageState.applySessions([createSessionFixture({ id: 'session-created', serverId: 'server-a', encryptionMode: 'plain' })]);
    sessionSpawnNewActionBoundarySpy.mockResolvedValueOnce(spawnSuccess('session-created'));
    let resolveAfterCreated: () => void = () => {
      throw new Error('expected afterCreated to be waiting');
    };
    const afterCreated = vi.fn(async () => new Promise<void>((resolve) => {
      resolveAfterCreated = resolve;
    }));

    const settings = { experiments: false } as unknown as Settings;
    const machineEnvPresence: UseMachineEnvPresenceResult = {
      isPreviewEnvSupported: false,
      isLoading: false,
      meta: {},
      refreshedAt: null,
      refresh: () => {},
    };
    const router = { push: vi.fn(), replace: vi.fn() };

    const hook = await renderHook(
      ({ selectedPath }: { selectedPath: string }) =>
        useCreateNewSession({
        launchIntentSignature: 'test-launch-intent',
          router,
          selectedMachineId: 'm1',
          selectedPath,
          selectedMachine: {
            id: 'm1',
            active: true,
            activeAt: Date.now(),
            metadata: { host: 'devbox', platform: 'darwin', homeDir: '/Users/leeroy' },
          },
          setIsCreating: vi.fn(),
          setIsResumeSupportChecking: vi.fn(),
          selectedProfileId: null,
          profileMap: new Map(),
          recentMachinePaths: [],
          agentType: 'codex' as any,
          permissionMode: 'default' as PermissionMode,
          modelMode: 'default' as ModelMode,
          promptStore: createNewSessionPromptStore(''),
          resumeSessionId: '',
          agentNewSessionOptions: null,
          machineEnvPresence,
          secretBindingsByProfileId: {},
          selectedSecretIdByProfileIdByEnvVarName: {},
          resolveSavedSecretReference,
          sessionOnlySecretValueByProfileIdByEnvVarName: {},
          selectedMachineCapabilities: {},
          targetServerId: undefined,
          allowedTargetServerIds: undefined,
        }),
      { initialProps: { selectedPath: '/tmp/happier-ruqa-late-opencode-hqzCRl' } },
    );

    let createPromise: Promise<void> | void | null = null;
    await act(async () => {
      createPromise = hook.getCurrent().handleCreateSession({ initialMessage: 'skip', afterCreated });
      await flushHookEffects({ cycles: 1, turns: 1 });
    });
    await vi.waitFor(() => expect(afterCreated).toHaveBeenCalledTimes(1));
    await hook.rerender({ selectedPath: '/private/tmp/happier-ruqa-late-opencode-hqzCRl' });

    resolveAfterCreated();
    await createPromise;
    await flushHookEffects({ runOnlyPendingTimers: true });

    expect(router.replace).toHaveBeenCalledWith('/session/session-created?serverId=server-a', expect.anything());

    await hook.unmount();
  });

  it('keeps launch pending and routes when the created session hydrates after an initial route-readiness miss', async () => {
    const { useCreateNewSession, modalAlertSpy, sessionSpawnNewActionBoundarySpy, storageState, scope, additionalBoundary } = await setupTaskHarness();
    sessionSpawnNewActionBoundarySpy.mockResolvedValueOnce({ ...spawnSuccess('session-created'),
      executionTarget: { serverId: scope.serverId, machineId: 'm1' } });
    let sessionPublished = false;
    let observedMissingSession = false;
    additionalBoundary.http = async url => {
      if (url.pathname !== '/v2/sessions/session-created') return null;
      if (!sessionPublished) {
        observedMissingSession = true;
        return Response.json({ error: 'Session not found' }, { status: 404 });
      }
      return Response.json({ session: createPlainSessionCurrentProjectionRecordFixture({ id: 'session-created',
        metadata: { path: '/tmp', host: 'devbox', machineId: 'm1' } }) });
    };
    const router = { push: vi.fn(), replace: vi.fn() };
    const setIsCreating = vi.fn();
    const params = createRetryParams(storageState.settings, {
      router, setIsCreating, draftScope: scope, targetServerId: scope.serverId, allowedTargetServerIds: [scope.serverId],
      promptStore: createNewSessionPromptStore(''),
    });
    const hook = await renderHook(() => useCreateNewSession(params));
    await act(async () => {
      hook.getCurrent().handleCreateSession({ initialMessage: 'skip' });
      await flushHookEffects({ cycles: 1, turns: 1 });
    });
    await vi.waitFor(() => expect(observedMissingSession).toBe(true));
    expect(router.replace).not.toHaveBeenCalled();
    sessionPublished = true;
    await vi.waitFor(() => expect(router.replace).toHaveBeenCalledWith(`/session/session-created?serverId=${scope.serverId}`, expect.anything()));
    expect(modalAlertSpy).not.toHaveBeenCalled();
    expect(setIsCreating).toHaveBeenCalledWith(true);
    expect(setIsCreating).not.toHaveBeenCalledWith(false);

    await hook.unmount();
  });

  it('retries post-create follow-up failures against the created session without respawning', async () => {
    const { useCreateNewSession, modalAlertSpy, sessionSpawnNewActionBoundarySpy, storageState } = await setupHarness();

    harness.storageState.applySessions([createSessionFixture({ id: 'session-created', serverId: 'server-a', encryptionMode: 'plain' })]);
    const retryPresented = createDeferred<void>();
    modalAlertSpy.mockImplementationOnce(() => retryPresented.resolve(undefined));
    const spawnDispatch = createDeferred<SessionSpawnNewInputV2>();
    sessionSpawnNewActionBoundarySpy.mockImplementationOnce(async (input) => {
      spawnDispatch.resolve(input);
      return spawnSuccess('session-created');
    });
    const afterCreated = vi.fn()
      .mockRejectedValueOnce(new Error('Created session is not available locally yet'))
      .mockResolvedValueOnce(undefined);

    const settings = { experiments: false } as unknown as Settings;
    const machineEnvPresence: UseMachineEnvPresenceResult = {
      isPreviewEnvSupported: false,
      isLoading: false,
      meta: {},
      refreshedAt: null,
      refresh: () => {},
    };
    const router = { push: vi.fn(), replace: vi.fn() };

    const hook = await renderHook(() =>
      useCreateNewSession({
        launchIntentSignature: 'test-launch-intent',
        router,
        selectedMachineId: 'm1',
        selectedPath: '/tmp',
        selectedMachine: { id: 'm1', active: true, activeAt: Date.now(), metadata: { host: 'devbox' } },
        setIsCreating: vi.fn(),
        setIsResumeSupportChecking: vi.fn(),
        selectedProfileId: null,
        profileMap: new Map(),
        recentMachinePaths: [],
        agentType: 'codex' as any,
        permissionMode: 'default' as PermissionMode,
        modelMode: 'default' as ModelMode,
        promptStore: createNewSessionPromptStore(''),
        resumeSessionId: '',
        agentNewSessionOptions: null,
        machineEnvPresence,
        secretBindingsByProfileId: {},
        selectedSecretIdByProfileIdByEnvVarName: {},
        resolveSavedSecretReference,
        sessionOnlySecretValueByProfileIdByEnvVarName: {},
        selectedMachineCapabilities: {},
        targetServerId: undefined,
        allowedTargetServerIds: undefined,
      }),
    );

    let createPromise: Promise<void> | void | null = null;
    await act(async () => {
      createPromise = hook.getCurrent().handleCreateSession({ afterCreated });
      await spawnDispatch.promise;
      await retryPresented.promise;
      await flushHookEffects({ runOnlyPendingTimers: true });
    });

    expect(sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(1);
    expect(afterCreated).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
    const retryAlertCall = modalAlertSpy.mock.calls.find((call) => {
      const buttons = call[2];
      return Array.isArray(buttons) && buttons.some((button) => button?.text === 'common.retry');
    });
    expect(retryAlertCall).toBeTruthy();
    const retry = ((retryAlertCall?.[2] ?? []) as Array<{ text?: string; onPress?: () => void }>)
      .find((button) => button?.text === 'common.retry');
    expect(typeof retry?.onPress).toBe('function');

    await act(async () => {
      retry?.onPress?.();
      await flushHookEffects({ runOnlyPendingTimers: true });
    });
    await createPromise;

    expect(sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(1);
    expect(afterCreated).toHaveBeenCalledTimes(2);
    expect(afterCreated).toHaveBeenLastCalledWith(expect.objectContaining({
      sessionId: 'session-created',
      launchAttempt: expect.objectContaining({
        createdSessionId: 'session-created',
      }),
      sessionTarget: { serverId: 'server-a', accountId: 'account-a', sessionId: 'session-created' },
    }));
    expect(router.replace).toHaveBeenCalledWith('/session/session-created?serverId=server-a', expect.anything());

    await hook.unmount();
  });

  it('shows the generic follow-up error when retry fails for a non-daemon reason', async () => {
    const { useCreateNewSession, modalAlertSpy, sessionSpawnNewActionBoundarySpy, storageState } = await setupHarness();

    harness.storageState.applySessions([createSessionFixture({ id: 'session-created', serverId: 'server-a', encryptionMode: 'plain' })]);
    sessionSpawnNewActionBoundarySpy.mockResolvedValueOnce(spawnSuccess('session-created'));
    const retryableFollowUpError = Object.assign(new Error('Machine target not available for session'), {
      rpcErrorCode: RPC_ERROR_CODES.METHOD_NOT_AVAILABLE,
    });
    const afterCreated = vi.fn()
      .mockRejectedValueOnce(retryableFollowUpError)
      .mockRejectedValueOnce(new Error('Attachment validation failed'));

    const settings = { experiments: false } as unknown as Settings;
    const machineEnvPresence: UseMachineEnvPresenceResult = {
      isPreviewEnvSupported: false,
      isLoading: false,
      meta: {},
      refreshedAt: null,
      refresh: () => {},
    };

    const hook = await renderHook(() =>
      useCreateNewSession({
        launchIntentSignature: 'test-launch-intent',
        router: { push: vi.fn(), replace: vi.fn() },
        selectedMachineId: 'm1',
        selectedPath: '/tmp',
        selectedMachine: { id: 'm1', active: false, activeAt: Date.now() - 5 * 60_000, metadata: { host: 'devbox' } },
        setIsCreating: vi.fn(),
        setIsResumeSupportChecking: vi.fn(),
        selectedProfileId: null,
        profileMap: new Map(),
        recentMachinePaths: [],
        agentType: 'codex' as any,
        permissionMode: 'default' as PermissionMode,
        modelMode: 'default' as ModelMode,
        promptStore: createNewSessionPromptStore(''),
        resumeSessionId: '',
        agentNewSessionOptions: null,
        machineEnvPresence,
        secretBindingsByProfileId: {},
        selectedSecretIdByProfileIdByEnvVarName: {},
        resolveSavedSecretReference,
        sessionOnlySecretValueByProfileIdByEnvVarName: {},
        selectedMachineCapabilities: {},
        targetServerId: undefined,
        allowedTargetServerIds: undefined,
      }),
    );

    let createPromise: Promise<void> | void | null = null;
    await act(async () => {
      createPromise = hook.getCurrent().handleCreateSession({ afterCreated });
    });
    await vi.waitFor(() => expect(modalAlertSpy.mock.calls.some((call) => {
      const buttons = call[2];
      return Array.isArray(buttons) && buttons.some((button) => button?.text === 'common.retry');
    })).toBe(true));

    const retryAlertCall = modalAlertSpy.mock.calls.find((call) => {
      const buttons = call[2];
      return Array.isArray(buttons) && buttons.some((button) => button?.text === 'common.retry');
    });
    const buttons = (retryAlertCall?.[2] ?? []) as any[];
    const retry = buttons.find((button) => button?.text === 'common.retry');
    expect(typeof retry?.onPress).toBe('function');

    await act(async () => {
      retry.onPress();
    });
    await createPromise;
    await vi.waitFor(() => expect(afterCreated).toHaveBeenCalledTimes(2));

    expect(sessionSpawnNewActionBoundarySpy).toHaveBeenCalledTimes(1);
    expect(afterCreated).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(modalAlertSpy.mock.calls).toContainEqual([
      'common.error',
      'Attachment validation failed',
      undefined,
    ]));

    await hook.unmount();
  });


});
