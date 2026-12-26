import { machineRowKeysFixture } from '../../../../packages/protocol/src/machines/identity/installationRecipientV1.testkit';
import { refuseAgentActionWithoutRequesterSignInV1 } from '@happier-dev/protocol/auth/restrictedMachineCredentialScope';
import { afterEach, expect, it, vi } from 'vitest';
import axios from 'axios';
import { CallToolResultSchema } from "@modelcontextprotocol/core";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { z } from 'zod/mini';
import { normalizeActionsSettingsV1 } from '@happier-dev/protocol/actions/actionSettings';
import { EXECUTION_RUN_GET_ACTION_ID_V1, EXECUTION_RUN_LIST_ACTION_ID_V1, EXECUTION_RUN_WAIT_ACTION_ID_V1, REVIEW_ENGINES_LIST_ACTION_ID_V1, REVIEW_START_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { buildBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { CALLER_MACHINE_DRIVE_REACH_PATH_V1 } from '@happier-dev/protocol/account/settings/sessionAgentSpawnPolicyV1';
import { ACP_CATALOG_ROWS_ROUTE_V1 } from '@happier-dev/protocol/acp/catalog/catalogRowsV1';
import { PROFILE_ROWS_ROUTE_V1 } from '@happier-dev/protocol/profiles/profileRecordV1';
import { bindExternalActionExecutionAuthorizationHttpPathV1, bindExternalActionExecutionAuthorizationVerifyHttpPathV1,
  EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER, EXTERNAL_ACTION_HTTP_PATH_PREFIX_V1, ExternalActionExecutionAuthorizationRequestV1Schema,
  ExternalActionExecutionAuthorizationV1Schema, ExternalActionRequestEnvelopeV1Schema } from '@happier-dev/protocol/actions/externalActionApi';
import { USAGE_PRICE_ACTION_IDS } from '@happier-dev/protocol/usage/usageActionIdsV1';
import { bundledUsageModelPriceCatalog } from '@happier-dev/protocol/usage/usageModelPriceCatalog';
import { projectUsageModelPriceDelivery, UsageModelPriceReadInputSchema } from '@happier-dev/protocol/usage/usageModelPriceDelivery';
import { MachineReadBatchRequestV1Schema, MachineReadBatchResponseV1Schema } from '@happier-dev/protocol/machines/machineReadBatchV1';
import { readAuthTokenProvenance } from '@happier-dev/protocol/auth/authToken';
import { decodeJwtPayload } from '@/cloud/decodeJwtPayload';
import { computeExternalActionRequestEnvelopeDigestV1 } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import { RPC_METHODS, SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { RPC_ERROR_CODES } from '@happier-dev/protocol/rpcErrors';
import { SOCKET_RPC_EVENTS, type SocketRpcRequestPayload } from '@happier-dev/protocol/socketRpc';
import { RpcHandlerManager } from '@/api/rpc/RpcHandlerManager';
import { createSessionClientExecutionRunService } from '@/api/session/client/executionRuns/createSessionClientExecutionRunService';
import { ReviewEngineInventorySchema } from '@happier-dev/protocol/reviews/reviewEngines';
import { projectAgentRuntimeDaemonServiceTurnWitnessV1 } from '@/agent/runtime/session/process/agentRuntimeDaemonServiceTurnWitness';
import { projectProtectedSessionRunSettings } from '@/agent/runtime/lifecycle/sessionHostRequesterSettings';
import { createRunnerExecutionRunSnapshotResolver } from '@/agent/runtime/session/process/runnerExecutionRunSnapshot';
import * as controlServer from '@/daemon/controlServer';
import * as daemonControlHttp from '@/daemon/controlHttp';
import { deriveConnectedServiceRunMaterializeToken } from '@/daemon/connectedServices/runs/capabilityToken';
import { createInstalledProjectAgentDaemonFixture } from '@/daemon/testkit/installedProjectAgentDaemonFixture';
import { writeDaemonState } from '@/persistence';
import { executeSpawnSessionRequest } from '@/daemon/startup/executeSpawnSessionRequest';
import { SPAWN_SESSION_ERROR_CODES } from '@/session/shared/spawnSessionContract';
import { createPluginManifestV2Fixture } from '@/plugins/testkit/manifestV2Fixture';
import { createMutableApiSessionClientFixture, createSessionRecordFixture } from '@/testkit/backends/sessionFixtures';
import { createTestMetadata } from '@/testkit/backends/sessionMetadata';
import { ProviderEnforcedPermissionHandler } from '@/agent/permissions/providerEnforced/handler';
import { registerExecutionRunHandlers } from '@/rpc/handlers/executionRuns';
import type { ExecutionRunHostBridge } from '@/agent/runtime/bridges/executionRun/ExecutionRunHostBridge';
import { createCliActionInventoryDeps } from '@/session/actions/cliActionDeps/createCliActionInventoryDeps';
import { createSessionRoleContext } from '@/session/roles/sessionRoleContext';
import { createRoleSourceReader } from '@/session/roles/roleSources';
import { createScopedRuntimeActionSettingsProvider } from '@/settings/scopedRuntimeActionSettingsProvider';
import { bootstrapAccountSettingsContext } from '@/settings/accountSettings/bootstrapAccountSettingsContext';
import { createHappierMcpServer } from './createHappierMcpServer';
import { createSessionDaemonAuthorityFixture } from './runtime/sessionDaemonAuthority.testkit';
import type { HappyMcpSessionClient } from './startHappyServer';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it.each(['account_depth', 'account_agent', 'account_ceiling', 'policy_read_unavailable', 'guest_policy_unavailable', 'workflow_preflight', 'ordinary_run_authority',
  'protected_guest_run_observation', 'home_authority', 'review_inventory', 'review_start_inventory', 'review_start_inventory_account_runtime', 'usage_price_read'] as const)(
  'dispatches through the production daemon/native composition for an authored Agent (%s)', async scenario => {
  let installed: Parameters<typeof controlServer.startDaemonControlServer>[0] | null = null;
  // The listener and Home HTTP are system boundaries; startup, request admission,
  // dependency construction, source snapshots and native Agent activation stay real.
  vi.spyOn(controlServer, 'startDaemonControlServer').mockImplementation(async input => {
    installed = input;
    return { port: 43129, stop: async () => {} };
  });
  const realFetch = globalThis.fetch;
  // A guest's Run starts only an Agent that can keep a home of its own, away from the computer owner's sign-in.
  const ownHomeLaunch = { stateSharingDescriptor: { providerSupportStatus: 'supported',
    config: { supported: true, modes: ['isolated'], entries: [] },
    state: { supported: true, modes: ['isolated'], entries: [], symlinkUnavailableDegradePolicy: 'block_continuity' },
    authIsolation: { mode: 'materialized_home', secretEntries: [] },
    nativeHome: { environmentKey: 'RUN_DISPATCH_AGENT_HOME', defaultRelativePath: '.run-dispatch-agent' } } };
  const identity = { pluginId: 'acme.project-launch', localId: 'agent' };
  const accountRuntime = scenario === 'review_start_inventory_account_runtime';
  const reviewStartScenario = scenario === 'review_start_inventory' || accountRuntime;
  const reviewScenario = scenario === 'review_inventory' || reviewStartScenario;
  const custodianCredentials = { token: `e30.${Buffer.from(JSON.stringify({ sub: 'custodian' })).toString('base64url')}.signature`, encryption: null };
  const reviewerIdentity = { pluginId: 'happier.review.deepsec', localId: 'deepsec' };
  const reviewerKey = buildBackendTargetKeyV2({ kind: 'agent', identity: reviewerIdentity });
  const h = await createInstalledProjectAgentDaemonFixture(() => installed, undefined, true, {
    manifest: createPluginManifestV2Fixture({ id: identity.pluginId,
      hostAccess: { required: [{ id: 'native-home', capability: 'environment', reason: 'Select the Agent native home',
        scope: { keys: ['RUN_DISPATCH_AGENT_HOME'] } }], optional: [] }, contributes: { agents: [{ id: identity.localId,
      title: 'Run dispatch Agent', runtime: { kind: 'custom' }, primary: 'sessions', capabilities: { sessions: {
        open: ['create'], delivery: ['newTurn'], cancel: true, workspaceWrites: 'deny',
      } },
    }] } }), files: {
      'runtime.mjs': `export function createRuntime() { return { sessions: { async open(opened) {
        if (opened.kind !== 'create') throw new Error('Unsupported fixture open');
        let listener; let sequence = 0;
        const emit = event => listener?.({ sessionId: opened.sessionId, sequence: ++sequence,
          emittedAtMs: Date.now(), ...event });
        return { watch(next) { listener = next;
          emit({ kind: 'provider-session-id', providerSessionId: 'authored-run-session' });
          return { dispose() { listener = undefined; } }; },
          async send(request) {
            const turnId = request.delivery.turnId;
            emit({ kind: 'input-accepted', inputIds: request.inputIds, delivery: request.delivery });
            emit({ kind: 'turn-start', turnId, startedBy: 'host' });
            emit({ kind: 'message-delta', turnId, channel: 'assistant', text: 'ORC_TASK_RESULT' });
            emit({ kind: 'turn-complete', turnId });
            return { status: 'admitted' };
          }, async cancel(request) { emit({ kind: 'turn-cancelled', turnId: request.turnId, cause: request.reason });
            return { status: 'requested', turnId: request.turnId }; }, async dispose() {} };
      } } }; }`,
      'daemon.mjs': `import { createRuntime } from './runtime.mjs'; export function activate(api) {
        api.agents.register('agent', createRuntime, { sessionRunnerFactory: {
          module: './runtime.mjs', export: 'createRuntime', runtimeApiVersion: 1 },
          connectedAccountLaunch: ${JSON.stringify(ownHomeLaunch)} }); }`,
    },
  }, undefined, {
    ...(reviewScenario ? { additionalPluginIds: [reviewerIdentity.pluginId] } : {}),
    credentials: custodianCredentials,
    ...(reviewStartScenario ? {
      readAdditionalHttpResponse: async (url, request) => {
        if (new URL(url).pathname === '/v2/account/settings'
          && request?.headers?.Authorization === `Bearer ${custodianCredentials.token}`) {
          return { status: 200, data: { content: { t: 'plain', v: { backendEnabledByTargetKey: { [reviewerKey]: false } } }, version: 1 } };
        }
      },
    } : {}),
    resolveCurrentMachineExecutionOriginContext: async () => ({ serverIdentityId: 'srv_run-home', machineId: 'machine' }),
  });
  if (!installed) throw new Error('Missing production daemon routes');
  const control = controlServer.createDaemonControlApp(installed);
  const controlToken = z.object({ controlToken: z.string() }).parse(installed).controlToken;
  // The Session's process finds the daemon through this file, for example to ask for a guest's Agent home.
  writeDaemonState({ pid: process.pid, httpPort: 43129, startedAt: Date.now(), startedWithCliVersion: 'test', controlToken });
  vi.spyOn(daemonControlHttp, 'daemonPost').mockImplementation(async (path, body, options) => {
    const reply = await control.inject({ method: 'POST', url: path, payload: body ?? {},
      headers: { 'x-happier-daemon-token': options?.authScope === 'connected-service-run-materialize'
        ? deriveConnectedServiceRunMaterializeToken(controlToken) : controlToken } });
    expect(reply.statusCode, path).toBe(200);
    return reply.json();
  });
  const homeFetch = globalThis.fetch;
  vi.stubGlobal('fetch', ((input, init) => new URL(String(input)).hostname === '127.0.0.1'
    ? realFetch(input, init) : homeFetch(input, init)) satisfies typeof fetch);
  if (reviewScenario) {
    // The Home relays the daemon's Machine reads back to this Machine. Its Agent list is the
    // daemon's own; whether the reviewer's program is installed is the operating system's answer.
    h.f.channel.server.on('connection', peer => peer.on(SOCKET_RPC_EVENTS.CALL,
      (packet: SocketRpcRequestPayload, acknowledge: (response: unknown) => void) => {
        expect(peer.handshake.auth.token).toBe(h.f.bootstrap.credentials.token);
        if (packet.method === `machine:${RPC_METHODS.CAPABILITIES_DETECT}`) {
          acknowledge({ ok: true, result: { protocolVersion: 1, results: { 'cli.deepsec': { ok: true, checkedAt: 1, data: {
            installed: true, version: null, latestVersion: null, update: { supported: false, command: null },
            signIn: { status: 'unknown', required: false, loginSupport: 'unsupported' }, platform: { supported: true },
            install: { available: false, mode: 'none', sizeBytes: null, guideUrl: null }, dependencies: [],
          } } } } });
          return;
        }
        expect(packet.method).toBe(`machine:${RPC_METHODS.DAEMON_MERGED_CONTRIBUTION_REGISTRY_PROJECTION_DESCRIBE}`);
        void h.machine.getMachineRoleRpcHandlerManager().handleRequest({ ...packet, callerAuthority: 'present_user',
          machineAdmission: { actorAccountId: 'requester', custodianAccountId: 'requester', machineId: 'machine',
            installationId: h.f.installation.installationId, role: 'manage', encryptionMode: 'plain' },
        }, result => acknowledge({ ok: true, result }), 'authenticated_home_socket');
      }));
  }
  const homeRead = vi.mocked(axios.get).getMockImplementation()!;
  const homeWrite = vi.mocked(axios.post).getMockImplementation()!;
  const daemonOutcomes: unknown[] = [];
  let refuseReviewInventory = false;
  const homeReadActionId = scenario === 'usage_price_read' ? USAGE_PRICE_ACTION_IDS.get
    : reviewScenario ? REVIEW_ENGINES_LIST_ACTION_ID_V1 : 'agents.backends.list';
  const priceReads: z.infer<typeof UsageModelPriceReadInputSchema>[] = [];
  vi.mocked(axios.post).mockImplementation(async (...args) => {
    const path = new URL(String(args[0])).pathname;
    if (path === '/v1/machines/read-batch') {
      expect(args[2]?.headers?.Authorization).toBe(`Bearer ${h.f.bootstrap.credentials.token}`);
      expect(MachineReadBatchRequestV1Schema.parse(args[1]).machineIds).toEqual(['machine']);
      const machineUrl = new URL('/v1/machines/machine', String(args[0]));
      const exact = await homeRead(machineUrl.href, args[2]);
      const { machine } = z.object({ machine: z.record(z.string(), z.unknown()) }).parse(exact.data);
      return { status: 200, data: MachineReadBatchResponseV1Schema.parse({ results: [{ machineId: 'machine', status: 'found',
        machine: { ...machine, active: true, activeAt: Date.now(), revokedAt: null, replacedByMachineId: null },
      }] }) };
    }
    if (path === bindExternalActionExecutionAuthorizationVerifyHttpPathV1(homeReadActionId)) {
      return { status: h.f.isHomeCurrent() ? 200 : 403, data: h.f.isHomeCurrent() ? { ok: true } : { error: 'access_denied' } };
    }
    if (path === bindExternalActionExecutionAuthorizationHttpPathV1(homeReadActionId)) {
      const request = ExternalActionExecutionAuthorizationRequestV1Schema.parse(args[1]);
      expect(request.sessionActionOrigin?.caller.sessionId).toBe(h.sessionId);
      if (reviewScenario) {
        expect(args[2]?.headers?.Authorization).toBe(`Bearer ${h.f.bootstrap.credentials.token}`);
      }
      expect(request.sessionActionSource).toEqual({ machineId: 'machine', installationId: h.f.installation.installationId });
      expect(request.installationProof).toBeDefined();
      if (refuseReviewInventory) return { status: 401, data: { error: 'invalid_token' } };
      return { status: 200, data: ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'fixture-home-authorization', binding: {
        accountId: 'requester', authentication: { kind: readAuthTokenProvenance(
          decodeJwtPayload(String(args[2]?.headers?.Authorization).slice('Bearer '.length)), { allowLegacyHome: true })?.provenance.kind,
          tokenEpoch: 0 }, serverIdentityId: 'srv_run-home',
        machineId: 'machine', custodianAccountId: 'custodian', installationId: h.f.installation.installationId,
        actionId: homeReadActionId, requestId: request.envelope.requestId, target: { kind: 'machine', machineId: 'machine' },
        accountEncryptionMode: 'plain', requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(request.envelope),
        sessionActionOrigin: request.sessionActionOrigin, sessionActionSource: request.sessionActionSource,
      } }) };
    }
    return await homeWrite(...args);
  });
  if (scenario === 'usage_price_read') {
    const requestHome = axios.request.bind(axios);
    vi.spyOn(axios, 'request').mockImplementation(async config => {
      const path = new URL(String(config.url)).pathname;
      if (path !== EXTERNAL_ACTION_HTTP_PATH_PREFIX_V1 + USAGE_PRICE_ACTION_IDS.get) return await requestHome(config);
      expect(config.method).toBe('POST');
      // A guest's Agent reads the guest's own Account with the guest's sign-in, marked as an Agent's call.
      expect(config.headers?.Authorization).toBe(`Bearer ${h.f.bootstrap.credentials.token}`);
      expect(config.headers?.['x-happier-authority-ceiling']).toBe('account_automation');
      expect(config.headers?.[EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER]).toBeUndefined();
      const envelope = ExternalActionRequestEnvelopeV1Schema.parse(config.data);
      const input = UsageModelPriceReadInputSchema.parse(envelope.input);
      priceReads.push(input);
      return { status: 200, data: { v: 1, actionId: homeReadActionId, requestId: envelope.requestId,
        execution: { ok: true, result: projectUsageModelPriceDelivery(bundledUsageModelPriceCatalog, input) } } };
    });
  }
  let foreignAccount = false;
  let accountPolicy: Record<string, unknown> | null = null;
  let policyVersion = 0;
  let settingsChangeDuringProfileRead = false;
  let profileReads = 0;
  vi.mocked(axios.get).mockImplementation(async (...args) => {
    const path = new URL(String(args[0])).pathname;
    if (path === CALLER_MACHINE_DRIVE_REACH_PATH_V1) {
      expect(args[1]?.headers?.Authorization).toBe(`Bearer ${custodianCredentials.token}`);
      return { status: 200, data: { rule: { kind: 'own_machine' } } };
    }
    if (path === '/v1/machines/machine') {
      const exact = await homeRead(...args);
      const { machine } = z.object({ machine: z.record(z.string(), z.unknown()) }).parse(exact.data);
      return { ...exact, data: { machine: { ...machine,
        ...machineRowKeysFixture(h.f.installation, h.f.installation.installationId) } } };
    }
    if (path === '/v2/account/settings' && accountPolicy && (!reviewStartScenario
      || args[1]?.headers?.Authorization === `Bearer ${h.f.bootstrap.credentials.token}`)) return { status: 200, data: {
      content: { t: 'plain', v: accountPolicy }, version: policyVersion,
    } };
    if (path === PROFILE_ROWS_ROUTE_V1 && settingsChangeDuringProfileRead) {
      profileReads++;
      // A real Settings publication during an unrelated catalog read must not
      // turn a literal Workflow leaf's policy preparation into a stale commit.
      policyVersion++;
      await h.tracked.requesterSessionRuntimeContext?.bootstrap.refreshAccountSettings(policyVersion);
      throw Object.assign(new Error('Fixture Profile service unavailable'), { code: 'unreachable' });
    }
    if (foreignAccount && path === `/v2/sessions/${h.sessionId}`) return { status: 200, data: {
      session: createSessionRecordFixture({ id: h.sessionId, encryptionMode: 'plain',
        share: { accessLevel: 'admin', canApprovePermissions: true } }),
    } };
    if (path === ACP_CATALOG_ROWS_ROUTE_V1) return { status: 200, data: { status: 'absent' } };
    if (path === '/v1/artifacts') return { status: 200, data: [] };
    return await homeRead(...args);
  });
  const setAccountPolicy = async (policy: Record<string, unknown>) => {
    accountPolicy = policy;
    policyVersion++;
    expect(await h.requester.bootstrap.refreshAccountSettings(policyVersion)).toBe(true);
    expect(h.requester.readAccountSettingsSnapshot().settings).toMatchObject(policy);
  };
  let turnDepth = 0;
  let permission: 'yolo' | 'read-only' = 'yolo';
  const metadata = createTestMetadata({ machineId: 'machine', path: h.cwd });
  const parent = createMutableApiSessionClientFixture({ sessionId: h.sessionId, metadata });
  const readRoleSources = createRoleSourceReader({});
  let selectionAvailable = true;
  const nativeTurnId = 'source-turn';
  const readAppliedChildSelection = () => selectionAvailable ? { status: 'applied' as const,
    backendTarget: { kind: 'backend' as const, backendId: h.retainedAgent.agentId },
    modelId: 'fixture-model', connectedServices: null } : { status: 'unavailable' as const };
  const roles = createSessionRoleContext({ readMetadata: () => metadata, readRoleSources,
    readOrganization: async () => ({ manager: null, origin: null }),
    readAccountRoleOverrides: () => ({ status: 'ready', overrides: {} }),
    readAppliedChildSelection,
  });
  const causalAuthority = () => ({ kind: 'admittedSessionInputV1' as const, admittedPermissionCeiling: permission });
  const protectedGuest = scenario === 'protected_guest_run_observation';
  const guest = h.f.bootstrap.attribution;
  let turnRequester = guest.accountId;
  if (scenario === 'ordinary_run_authority' || protectedGuest) {
    // The guest's hosted Session owns its Run. Home refuses the raw user-scoped
    // relay for this guest, as it does when the daemon owns the connection.
    h.f.channel.server.on('connection', peer => peer.on(SOCKET_RPC_EVENTS.CALL,
      (packet: SocketRpcRequestPayload, acknowledge: (response: unknown) => void) => {
        expect(packet.method).toMatch(/:execution\.run\.(wait|get|list)$/);
        acknowledge({ ok: false, errorCode: RPC_ERROR_CODES.FORBIDDEN, error: 'Forbidden' });
      }));
  }
  const rpcHandlerManager = new RpcHandlerManager({ scopePrefix: h.sessionId, encryptionMode: 'plain' });
  const host: HappyMcpSessionClient = {
    sessionId: h.sessionId, updateMetadata() {}, getMetadataSnapshot: () => metadata,
    getServerBinding: () => ({ serverId: 'session-home', serverUrl: 'https://session-home.test' }),
    rpcHandlerManager,
    ...(scenario === 'ordinary_run_authority' || protectedGuest ? { executionRuns: createSessionClientExecutionRunService({
      token: h.f.bootstrap.credentials.token, sessionId: h.sessionId, serverUrl: 'https://session-home.test',
      getStoredContentCryptoContext: () => ({ mode: 'plain' }),
      invokeWait: (request, signal, localActionContext) => rpcHandlerManager.invokeLocal(
        SESSION_RPC_METHODS.EXECUTION_RUN_WAIT, request,
        signal || localActionContext ? { signal, localActionContext } : undefined,
      ),
    }) } : {}),
    getBackendTarget: () => ({ kind: 'backend', backendId: h.retainedAgent.agentId }),
    getCurrentSessionLocation: () => ({ machineId: 'machine', path: h.cwd }),
    hasOwnerMetadataAuthority: () => scenario !== 'guest_policy_unavailable',
    getSessionRoleContext: () => roles, readRoleSources, getPermissionMode: () => permission,
    getWorkDepth: () => 0, getHostTurnWorkDepth: id => id === nativeTurnId ? turnDepth : undefined,
    getActiveTurnPermissionWitness: () => ({ turnId: nativeTurnId, causalPermissionAuthority: causalAuthority() }),
    getActiveTurnAdmissionWitness: () => ({ turnId: nativeTurnId, inputId: 'source-input', userMessageSeq: 1, userMessageSeqs: [1],
      agentStartCaller: { kind: 'session', sessionId: h.sessionId, starterDepth: 0, turnDepth },
      callerPermissionMode: permission, causalPermissionAuthority: causalAuthority(),
      ...(protectedGuest ? { actionRequestAttributionV1: { requestRef: 'source-input',
        persona: { serverId: guest.serverId, sessionId: h.sessionId },
        requester: { serverId: guest.serverId, accountId: turnRequester }, origin: null } } : {}),
    }),
  };
  const localRpc = vi.spyOn(host.rpcHandlerManager, 'invokeLocal');
  let manager: ExecutionRunHostBridge | undefined;
  const registration = registerExecutionRunHandlers(host.rpcHandlerManager, {
    sessionId: h.sessionId, cwd: h.cwd, parentProvider: 'codex', sendAcp: async () => {},
    resolveExecutionRunProfileCatalog: createRunnerExecutionRunSnapshotResolver({ sessionId: h.sessionId, machineId: 'machine' }),
    readPromptCredentials: async () => h.f.bootstrap.credentials,
    ...(protectedGuest ? { serverId: guest.serverId, runtimeAccountId: guest.accountId,
      readRequesterWorkAttributionV1: async () => guest,
      readProtectedRunSettings: async () => projectProtectedSessionRunSettings(h.requester.readAccountSettingsSnapshot()),
    } : {}),
    resolveAccountSettings: () => ({}), resolveRunReportPolicy: async () => ({ preset: 'important' }),
    sessionInteractionHost: { session: parent, machineId: 'machine',
      permissionHandler: new ProviderEnforcedPermissionHandler(parent, { logPrefix: '[Run dispatch fixture]' }),
      readAppliedChildSelection,
      readCurrentTurnId: () => nativeTurnId,
    }, onManagerCreated: created => { manager = created; },
  });
  let failNextPolicyRead = false;
  const authority = await createSessionDaemonAuthorityFixture({ sessionId: h.sessionId, retainedAgent: h.retainedAgent,
    execute: async operation => {
      const reply = await h.dispatch(operation);
      if (!reply.ok) throw new Error(`Daemon Action refused: ${reply.error.code}`);
      if (reply.result.kind !== 'action.execution') throw new Error('Missing daemon Action result');
      const outcome = reply.result.outcome;
      const details = !outcome.ok ? z.object({ reason: z.optional(z.string()) }).safeParse(outcome.details) : null;
      daemonOutcomes.push({ actionId: operation.actionId, ok: outcome.ok,
        ...(!outcome.ok ? { code: outcome.errorCode,
          ...(details?.success ? { details: details.data } : {}) } : {}) });
      return reply.result.outcome;
    },
    dispatchService: async request => {
      if (failNextPolicyRead && request.operation.kind === 'agent_start.policy.read') {
        failNextPolicyRead = false;
        return { ok: false, error: { code: 'requester_agent_start_policy_unavailable', message: 'Fixture policy read unavailable' } };
      }
      return await h.dispatch(request.operation, request.context.executionRunSnapshotId);
    },
  });
  const runtime = createHappierMcpServer(host, { sessionCredentials: h.f.bootstrap.credentials,
    ...(accountRuntime ? { authorityScope: 'account', credentials: h.f.bootstrap.credentials } : { authorityScope: 'session' }),
    actionsSettingsProvider: createScopedRuntimeActionSettingsProvider(normalizeActionsSettingsV1({})),
  });
  const client = new Client({ name: 'native-run-dispatch-test', version: '1' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  try {
    await runtime.mcp.connect(serverTransport);
    await client.connect(clientTransport);
    if (scenario === 'usage_price_read') {
      const selections = [{}, { modelIds: ['gpt-4o'] }];
      for (const input of selections) {
        const reply = CallToolResultSchema.parse(await client.callTool({ name: 'action_execute',
          arguments: { actionId: USAGE_PRICE_ACTION_IDS.get, input } }));
        const content = reply.content.find(row => row.type === 'text');
        expect(reply.isError, content?.text).not.toBe(true);
        if (content?.type !== 'text') throw new Error('Missing Session MCP price response');
        expect(JSON.parse(content.text)).toEqual(projectUsageModelPriceDelivery(bundledUsageModelPriceCatalog, input));
      }
      expect(priceReads).toEqual(selections);
      expect(authority.actionRequestCount).toBe(selections.length);
      return;
    }
    if (scenario === 'review_inventory') {
      const inventoryActionId = 'review.engines.list';
      const input = { sessionId: h.sessionId, includeDisabled: true, includeExecutionRunProfiles: true };
      const witness = host.getActiveTurnAdmissionWitness?.();
      if (!witness) throw new Error('Missing ordinary turn witness');
      // Establish the same installed daemon's working inventory through its
      // production dispatch before testing delivery from the runner's MCP ingress.
      const controlRead = await h.dispatch({ kind: 'action.execute', requestId: h.operationBase().requestId,
        actionId: inventoryActionId, surface: 'agent', input,
        witness: projectAgentRuntimeDaemonServiceTurnWitnessV1(witness),
      });
      expect(controlRead).toMatchObject({ ok: true, result: { kind: 'action.execution', outcome: { ok: true } } });
      if (!controlRead.ok || controlRead.result.kind !== 'action.execution' || !controlRead.result.outcome.ok) {
        throw new Error('Installed daemon inventory control failed');
      }
      const inventory = ReviewEngineInventorySchema.parse(controlRead.result.outcome.result);
      expect(inventory.executionRunProfiles).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: 'happier.review.deepsec/review', optionsSchema: expect.any(Object) }),
      ]));
      const readInventory = async () => {
        const reply = CallToolResultSchema.parse(await client.callTool({ name: 'action_execute',
          arguments: { actionId: inventoryActionId, input } }));
        const content = reply.content.find(row => row.type === 'text');
        if (content?.type !== 'text') throw new Error('Missing Review inventory response');
        return { ok: reply.isError !== true, payload: JSON.parse(content.text) as unknown };
      };
      expect(await readInventory()).toEqual({ ok: true, payload: { ...inventory, sessionId: h.sessionId } });
      expect(daemonOutcomes).toEqual([{ actionId: inventoryActionId, ok: true }]);

      foreignAccount = true;
      expect(await readInventory()).toMatchObject({ ok: false, payload: { errorCode: 'target_unavailable' } });
      return;
    }
    if (reviewStartScenario) {
      await setAccountPolicy({ backendEnabledByTargetKey: { [reviewerKey]: true } });
      const { serverUrl } = host.getServerBinding();
      await bootstrapAccountSettingsContext({ credentials: custodianCredentials, mode: 'blocking', refresh: 'force' });
      const custodianInventory = createCliActionInventoryDeps({ credentials: custodianCredentials,
        token: custodianCredentials.token, serverHttpBaseUrl: serverUrl, sessionId: h.sessionId, mode: 'plain', ctx: null });
      const inventoryInput = { sessionId: h.sessionId, engineIds: [reviewerKey], scope: 'repository' as const,
        includeDisabled: true, includeNarrationCapabilities: false };
      const custodian = ReviewEngineInventorySchema.parse(await custodianInventory.reviewEnginesList(inventoryInput));
      expect(custodian.items).toContainEqual(expect.objectContaining({ value: reviewerKey, enabled: false, unavailableCode: 'account_disabled' }));
      const callReviewAction = async (actionId: typeof REVIEW_ENGINES_LIST_ACTION_ID_V1 | typeof REVIEW_START_ACTION_ID_V1,
        input: Record<string, unknown>) => {
        const reply = CallToolResultSchema.parse(await client.callTool({ name: 'action_execute', arguments: { actionId, input } }));
        const content = reply.content.find(row => row.type === 'text');
        if (content?.type !== 'text') throw new Error('Missing Review Action response');
        return { isError: reply.isError === true, payload: JSON.parse(content.text) as unknown };
      };
      const discovery = await callReviewAction(REVIEW_ENGINES_LIST_ACTION_ID_V1, inventoryInput);
      expect(discovery.isError, JSON.stringify(discovery.payload)).toBe(false);
      const requester = ReviewEngineInventorySchema.parse(discovery.payload);
      expect(requester.items).toContainEqual(expect.objectContaining({ value: reviewerKey, enabled: true, costConsent: expect.any(Object) }));

      const startInput = { sessionId: h.sessionId, cwd: h.cwd, scope: 'repository', instructions: 'Review the repository.',
        reviewers: [{ kind: 'engine', engineId: reviewerKey, childSelection: 'agentDefault', options: { acceptCharge: true } }] };
      if (!accountRuntime) {
        // The restricted host has no approval writer for the requester's paid reviewer.
        const start = await callReviewAction(REVIEW_START_ACTION_ID_V1, startInput);
        expect.soft(start, JSON.stringify(start)).toMatchObject({
          isError: true, payload: { errorCode: 'approvals_not_supported' },
        });
        expect.soft(daemonOutcomes.slice(1)).toEqual([{ actionId: REVIEW_ENGINES_LIST_ACTION_ID_V1, ok: true }]);
      }

      refuseReviewInventory = true;
      const completedReads = daemonOutcomes.length;
      expect.soft(await callReviewAction(REVIEW_START_ACTION_ID_V1, startInput)).toMatchObject({
        isError: true, payload: { errorCode: 'invalid_token',
          failureCause: { phase: 'session.authorization.mint', errorCode: 'invalid_token', httpStatus: 401 } },
      });
      expect.soft(daemonOutcomes.slice(completedReads)).toMatchObject([
        { actionId: REVIEW_ENGINES_LIST_ACTION_ID_V1, ok: false, code: 'invalid_token' },
      ]);
      expect(manager?.listPublicForRequest({}, h.sessionId) ?? []).toEqual([]);
      return;
    }
    const request = { intent: 'task', backendTarget: { kind: 'agent', identity }, instructions: 'Reply only.', modelId: 'fixture-model',
      permissionMode: 'read_only', retentionPolicy: 'ephemeral', runClass: 'bounded', ioMode: 'request_response', waitForCompletion: true };
    const runTool = async (actionId: string, input: Record<string, unknown>) => {
      const reply = CallToolResultSchema.parse(await client.callTool({ name: 'action_execute',
        arguments: { actionId, input } }));
      const content = reply.content.find(row => row.type === 'text');
      if (content?.type !== 'text') throw new Error('Missing Run response');
      const payload: unknown = JSON.parse(content.text);
      return reply.isError ? { ok: false, ...z.object({ errorCode: z.string(), error: z.optional(z.string()), details: z.optional(z.unknown()) }).parse(payload) }
        : { ok: true, result: payload };
    };
    const start = (input: Record<string, unknown>) => runTool('execution.run.start', input);
    const workflowRequester = h.requester;
    await setAccountPolicy({});
    if (scenario === 'workflow_preflight') {
      settingsChangeDuringProfileRead = true;
      try {
        // Workflow's installed startup callback uses this same daemon entry point.
        // The canonical environment guard immediately after policy preparation
        // keeps this regression independent of later launch/default resolution.
        const spawnLeaf = (profileId?: string) => executeSpawnSessionRequest({ options: { directory: h.cwd,
          environmentVariables: profileId ? { FIXTURE: 'valid' } : { 'BAD=KEY': 'fixture' },
          agentTarget: { kind: 'agent', identity },
          // As a Workflow step does: its Preset was admitted with the step.
          ...(profileId ? { profileId, spawnActionContext: { surface: 'rpc' as const,
            admittedPresetSecretBindingsV1: { presetId: profileId, requirements: [], bindings: {} } } } : {}),
          requesterSessionBootstrap: workflowRequester.bootstrap },
          requesterSessionRuntimeContext: workflowRequester,
          credentials: workflowRequester.bootstrap.credentials, api: workflowRequester.api,
          connectedServicesMaterializationBaseDir: h.cwd,
          connectedServiceRefreshCoordinator: null, connectedServiceQuotasCoordinator: null,
          connectedServiceRuntimeRegistry: workflowRequester.connectedServiceRuntimeRegistry,
          trackedSessionsByKey: h.trackedSessionsByKey, spawnAwaiterByKey: new Map(), spawnResultResolverByKey: new Map(),
          spawnWebhookTimeoutByKey: new Map(), spawnResourceCleanupByKey: new Map(), sessionAttachCleanupByKey: new Map(),
          resolveCanonicalTrackedSessionId: () => { throw new Error('Unexpected leaf launch'); },
          onChildExited: () => { throw new Error('Unexpected leaf launch'); },
        });
        const leaf = await spawnLeaf();
        expect.soft(leaf, JSON.stringify(leaf)).toMatchObject({ type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.INVALID_ENVIRONMENT_VARIABLES });
        expect.soft(profileReads).toBe(0);
        // An explicitly selected Launch Profile must still use its catalog and
        // refuse when that preparation cannot publish a current observation.
        const profileLeaf = await spawnLeaf('unavailable-profile');
        expect.soft(profileLeaf, JSON.stringify(profileLeaf)).toMatchObject({ type: 'error',
          errorCode: SPAWN_SESSION_ERROR_CODES.DAEMON_RPC_UNAVAILABLE });
        expect.soft(profileReads).toBe(1);
      } finally { settingsChangeDuringProfileRead = false; }
      return;
    }
    const refusePolicy = async (policy: Record<string, unknown>, input: Record<string, unknown>, errorCode: string) => {
      await setAccountPolicy(policy);
      const refused = await start(input);
      expect.soft(refused, JSON.stringify({ refused, daemonOutcomes })).toMatchObject({ ok: false, errorCode,
        details: { executionRunStart: { v: 1, runCreation: 'noRunCreated' } } });
      expect.soft(manager?.listPublicForRequest({}, h.sessionId) ?? []).toHaveLength(0);
    };
    if (scenario === 'account_depth') {
      await refusePolicy({ workDepthLimit: 0 }, request, 'work_depth_exceeded');
      return;
    }
    if (scenario === 'account_agent') {
      await refusePolicy({ sessionAgentStartAllowListsV1: { v: 1, allowedRoleIds: null,
        allowedAgentTargetKeys: [] } }, request, 'policy_denied_field');
      return;
    }
    if (scenario === 'account_ceiling') {
      await refusePolicy({ sessionAgentSpawnPolicyV1: { v: 1, permissionCeiling: 'read-only' } },
        { ...request, intent: 'delegate', permissionMode: 'workspace_write' }, 'policy_denied_field');
      return;
    }
    // A failed MCP policy read must not become default spawn policy merely
    // because the subsequent shared-context read succeeds.
    // A guest's Agent is told that the person can do it in the app.
    if (scenario === 'policy_read_unavailable' || scenario === 'guest_policy_unavailable') {
      await setAccountPolicy({ sessionAgentSpawnPolicyV1: { v: 1, permissionCeiling: 'read-only' } });
      failNextPolicyRead = true;
      const refused = await start({ ...request, intent: 'delegate', permissionMode: 'workspace_write' });
      const guestRefusal = refuseAgentActionWithoutRequesterSignInV1();
      expect.soft(refused).toMatchObject(scenario === 'guest_policy_unavailable'
        ? { ok: false, errorCode: guestRefusal.errorCode, error: guestRefusal.error }
        : { ok: false, errorCode: 'native_agent_privileged_effect_authority_unavailable' });
      expect.soft(manager?.listPublicForRequest({}, h.sessionId) ?? []).toHaveLength(0);
      return;
    }
    const result = await start(request);
    const localObservations = await Promise.all(localRpc.mock.results.map(async (row, index) => ({
      method: localRpc.mock.calls[index]?.[0],
      result: await Promise.resolve(row.value).catch((error: unknown) => ({
        exception: error instanceof Error ? error.message : 'unknown',
      })),
    })));
    expect(result, JSON.stringify({ result, daemonOutcomes, localObservations })).toMatchObject({ ok: true, result: { runId: expect.any(String),
      wait: { ok: true, status: 'succeeded', result: { latestToolResult: 'ORC_TASK_RESULT' } } } });
    const accepted = z.object({ result: z.object({ runId: z.string() }) }).parse(result);
    expect(manager?.get(accepted.result.runId)).toMatchObject({ sessionId: h.sessionId, depth: 1,
      backendId: h.retainedAgent.agentId, permissionMode: 'read_only' });
    expect(manager?.listPublicForRequest({}, h.sessionId)).toHaveLength(1);
    if (protectedGuest) {
      const { runId } = accepted.result;
      expect(manager?.get(runId)?.requesterWorkAttributionV1).toEqual(guest);
      expect(await runTool(EXECUTION_RUN_WAIT_ACTION_ID_V1, { runId })).toMatchObject({
        ok: true, result: { ok: true, status: 'succeeded', result: { run: { runId } } },
      });
      expect(await runTool(EXECUTION_RUN_GET_ACTION_ID_V1, { runId })).toMatchObject({
        ok: true, result: { run: { runId, status: 'succeeded' } },
      });
      expect(await runTool(EXECUTION_RUN_LIST_ACTION_ID_V1, {})).toMatchObject({
        ok: true, result: { runs: [expect.objectContaining({ runId })] },
      });
      turnRequester = 'custodian';
      expect(await runTool(EXECUTION_RUN_WAIT_ACTION_ID_V1, { runId })).toMatchObject({
        ok: false, errorCode: 'execution_run_not_found',
      });
      expect(await runTool(EXECUTION_RUN_GET_ACTION_ID_V1, { runId })).toMatchObject({ ok: false, errorCode: 'execution_run_not_found' });
      expect(await runTool(EXECUTION_RUN_LIST_ACTION_ID_V1, {})).toMatchObject({ ok: true, result: { runs: [] } });
      return;
    }
    const refuse = async (input: Record<string, unknown>, errorCode: string) => {
      const refused = await start(input);
      expect(refused, JSON.stringify(refused)).toMatchObject({ ok: false, errorCode,
        details: { executionRunStart: { v: 1, runCreation: 'noRunCreated' } } });
      expect(manager?.listPublicForRequest({}, h.sessionId)).toHaveLength(1);
    };
    if (scenario === 'ordinary_run_authority') {
      selectionAvailable = false;
      await refuse(request, 'target_unavailable');
      selectionAvailable = true;
      await refuse({ ...request, sessionId: 'foreign-session' }, 'unsupported_action');
      await refuse({ ...request, roleId: 'missing-role' }, 'role_target_unavailable');
      turnDepth = 4;
      await refuse(request, 'work_depth_exceeded');
      turnDepth = 0;
      permission = 'read-only';
      // A read-only Agent is refused at its tool's entrance, before anything of a Run exists.
      expect(await start({ ...request, intent: 'delegate', permissionMode: 'workspace_write' }))
        .toMatchObject({ ok: false, errorCode: 'permission_exceeds_ceiling' });
      expect(manager?.listPublicForRequest({}, h.sessionId)).toHaveLength(1);
      permission = 'yolo';
      const unknownAgent = await start({ ...request, backendTarget: { kind: 'agent',
        identity: { pluginId: 'acme.unadmitted', localId: 'agent' } } });
      expect(unknownAgent, JSON.stringify(unknownAgent)).toMatchObject({ ok: false,
        details: { executionRunStart: { v: 1, runCreation: 'noRunCreated' } } });
      expect(manager?.listPublicForRequest({}, h.sessionId)).toHaveLength(1);
      return;
    }
    foreignAccount = true;
    const recipient = await start(request);
    expect(recipient, JSON.stringify(recipient)).toMatchObject({ ok: false });
    expect(manager?.listPublicForRequest({}, h.sessionId)).toHaveLength(1);
    foreignAccount = false;
    h.f.retire();
    const retiredMachine = await start(request);
    expect(retiredMachine, JSON.stringify(retiredMachine)).toMatchObject({ ok: false });
    expect(manager?.listPublicForRequest({}, h.sessionId)).toHaveLength(1);
  } finally {
    try { await client.close(); await runtime.mcp.close(); }
    finally {
      try { registration.dispose(); await manager?.dispose(); await parent.close(); }
      finally { try { await authority.close(); } finally { await control.close(); } }
    }
  }
}, 30_000);
