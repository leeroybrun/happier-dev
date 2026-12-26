import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FeaturesResponseSchema } from '@happier-dev/protocol';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';

import type { RpcHandlerManager } from '@/api/rpc/RpcHandlerManager';
import type { RpcHandler, RpcHandlerContext } from '@/api/rpc/types';
import type { HostAgentIsolationLaunchContext } from '@/daemon/agentIsolation/agentIsolationLaunchPolicy';
import { createAdmittedPluginRuntimeFixture } from '@/plugins/testkit/admittedRuntime';
import { pluginReloadController } from '@/plugins/runtime/reload/singleton';
import { readSessionHandoffBundleFormat } from '@/session/handoff/agentBundle/export';
import { createSessionHandoffPrepareTargetJobStore } from '@/session/handoff/prepare/sessionHandoffPrepareTargetJobStore';
import { createSessionHandoffSourceExportStore } from '@/session/handoff/state/sessionHandoffSourceExportStore';
import type { SessionHandoffAgentBundle } from '@/session/handoff/types';
import { writeExecutableShim } from '@/testkit/fs/executableShim';
import { registerMachineSessionHandoffRpcHandlers } from './handlers';
import { createSessionHandoffPrepareTargetActionHandler } from './prepareTarget';

/**
 * Who is refused, by where the Agent of a guest's Session runs. What a move writes and
 * reads beside the owner is in `guestHome.test.ts`. Real: the handoff handlers, the prepare job and its stores, and the admitted OpenCode plugin.
 * Stand-ins: Home's admission, the Session read, the native Stop and the import effect.
 */
const SESSION = 'guest-session';
const CONVERSATION = 'ses_0199b7a4c3f0AbCdEfGhIjKlMn';
const REFUSAL = { ok: false, errorCode: 'handoff_guest_unsupported', error: expect.stringMatching(/OpenCode.*own computer/u) };
const SAME_USER_REFUSAL = { ok: false, errorCode: 'machine_manage_required', error: expect.stringMatching(/same user.*Manage access/u) };
const features = { status: 'ready' as const, features: FeaturesResponseSchema.parse({ capabilities: {}, features: {
  sessions: { enabled: true, handoff: { enabled: true } },
  machines: { enabled: true, transfer: { enabled: true, directPeer: { enabled: true }, serverRouted: { enabled: true } } },
} }) };

const ISOLATION = { daemon: { enabled: false }, sharedAgent: { enabled: true }, member: { enabled: true, memberProvisioning: 'linuxUsersV1' } } as const;
const isolationOf = (placement: keyof typeof ISOLATION) => ({ read: () => ISOLATION[placement] }) as unknown as HostAgentIsolationLaunchContext;

describe("a guest moves an OpenCode Session on somebody else's computer", () => {
  let fixture: Awaited<ReturnType<typeof createAdmittedPluginRuntimeFixture>> | null = null;
  let activeServerDir: string;
  beforeAll(async () => {
    fixture = await createAdmittedPluginRuntimeFixture({
      controller: pluginReloadController, runtimeOptions: { pluginIds: ['happier.agent.opencode', 'happier.agent.claude'] },
    });
  });
  afterAll(async () => { await fixture?.dispose(); });
  beforeEach(async () => {
    activeServerDir = await mkdtemp(join(tmpdir(), 'handoff-guest-'));
    vi.stubEnv('HAPPIER_OPENCODE_PATH', join(activeServerDir, 'not-installed'));
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(activeServerDir, { recursive: true, force: true });
  });

  const contextOf = (actorAccountId: string, role: 'use' | 'manage', binding?: unknown): RpcHandlerContext => ({
    signal: new AbortController().signal,
    machineAdmission: { actorAccountId, custodianAccountId: 'owner', machineId: 'here', installationId: 'installation', role, encryptionMode: 'plain' },
    verifyMachineAdmissionCurrent: async () => true,
    ...(binding ? { callerInputAuthorization: { binding } } : {}),
  } as unknown as RpcHandlerContext);

  // The named server runs, but no longer has the conversation.
  const SERVER = { serverBaseUrl: '', serverBaseUrlExplicit: true };
  const namedServer = createServer((request, response) => {
    const health = request.url?.split('?')[0] === '/global/health';
    response.writeHead(health ? 200 : 404, { 'content-type': 'application/json' }).end(JSON.stringify(health ? { healthy: true, version: '1.0.0' } : {}));
  });
  beforeAll(async () => {
    await new Promise<void>(resolve => { namedServer.listen(0, '127.0.0.1', resolve); });
    SERVER.serverBaseUrl = `http://127.0.0.1:${(namedServer.address() as AddressInfo).port}`;
  });
  afterAll(async () => { namedServer.closeAllConnections(); await new Promise(resolve => { namedServer.close(resolve); }); });
  function computer(placement: keyof typeof ISOLATION = 'daemon', server: Partial<typeof SERVER> = {}) {
    const handlers = new Map<string, RpcHandler<unknown, unknown>>();
    const loadSessionMetadata = vi.fn(async () => ({ machineId: 'here', path: activeServerDir, opencodeSessionId: CONVERSATION,
      runtimeDescriptorV1: { v: 1, agentId: 'opencode', agent: { backendMode: 'server', providerSessionId: CONVERSATION, ...server } } }));
    const stop = vi.fn(async () => 'stopped' as const);
    const bootstrap = { attribution: { serverId: 'home', accountId: 'guest', machineId: 'here', installationId: 'installation' },
      allowNativeAccountCredentials: false, getBoundSessionId: () => SESSION, isCurrent: async () => true };
    registerMachineSessionHandoffRpcHandlers({
      rpcHandlerManager: { registerHandler: (method: string, handler: RpcHandler<unknown, unknown>) => handlers.set(method, handler) } as unknown as RpcHandlerManager,
      localMachineId: 'here',
      runtimeConfig: { activeServerDir },
      memberHandoffRuntime: { agentIsolation: isolationOf(placement) },
      loadSessionMetadata,
      stopSessionForHandoff: stop,
      resolveServerFeaturesSnapshot: () => features,
      admitExistingSessionState: async () => null,
      requesterBootstrapBoundary: { serverId: 'home', serverHttpBaseUrl: 'https://home.invalid', happyHomeDir: activeServerDir,
        getObservedServerIdentityId: () => 'home' },
      readHandoffTargetMachineMetadata: () => ({ status: 'ready', metadataVersion: 1, metadata: {} }),
      requesterSessionRuntime: { serverId: 'home', resolve: async () => ({ bootstrap, isCurrent: async () => true }), release: async () => undefined } as unknown as
        NonNullable<Parameters<typeof registerMachineSessionHandoffRpcHandlers>[0]['requesterSessionRuntime']>,
    });
    return { call: async (method: string, input: unknown, context: RpcHandlerContext) => await handlers.get(method)!(input, context), loadSessionMetadata, stop };
  }

  /** The import job here, up to the Agent's own import. */
  async function receive(bundle: Readonly<Record<string, unknown>>, context: RpcHandlerContext, placement: keyof typeof ISOLATION, member: boolean) {
    const sourceExportStore = createSessionHandoffSourceExportStore({ activeServerDir });
    const agentBundle = await sourceExportStore.writeAgentBundleFile({ handoffId: 'move',
      agentBundle: bundle as SessionHandoffAgentBundle });
    await sourceExportStore.save({ handoffId: 'move', exportedAtMs: 1, sourceMachineId: 'here', targetMachineId: 'here', agentBundle });
    const prepareJobStore = createSessionHandoffPrepareTargetJobStore({ activeServerDir });
    const activePrepareJobs = new Map<string, Promise<void>>();
    const importConversation = vi.fn(async () => { throw new Error('imported'); });
    await createSessionHandoffPrepareTargetActionHandler({
      prepareJobStore, sourceExportStore, activePrepareJobs, prepareTargetJobLeaseOwnerId: 'guest-test', runtimeConfig: { activeServerDir },
      importSessionBundle: importConversation, agentIsolation: isolationOf(placement),
      prepareMemberImport: async () => member ? { workspaceRoot: activeServerDir, agentUid: 1001, import: importConversation } : undefined,
    }).handle({ handoffId: 'move', sourceMachineId: 'here', targetMachineId: 'here', sourceSessionStorageMode: 'persisted',
      negotiatedTransportStrategy: 'direct_peer', targetPath: activeServerDir }, context);
    await Promise.all(activePrepareJobs.values());
    return { imported: importConversation, job: await prepareJobStore.read('prepare_move') };
  }

  it.each([
    { actor: 'guest', role: 'use', placement: 'member', refused: true },
    { actor: 'guest', role: 'manage', placement: 'member', refused: true },
    { actor: 'guest', role: 'manage', placement: 'sharedAgent', refused: true },
    { actor: 'guest', role: 'manage', placement: 'daemon', refused: false },
    { actor: 'owner', role: 'manage', placement: 'daemon', refused: false },
  ] as const)('from it: $actor ($role, $placement) refused before the Session stops: $refused', async ({ actor, role, placement, refused }) => {
    const { call, stop } = computer(placement);
    const result = await call(RPC_METHODS.DAEMON_SESSION_HANDOFF_START_V3, { sessionId: SESSION, sourceMachineId: 'here', targetMachineId: 'there',
      sessionStorageMode: 'persisted', preferredTransportStrategies: ['server_routed_stream'], negotiatedTransportStrategy: 'server_routed_stream',
    }, contextOf(actor, role));
    if (refused) expect(result).toMatchObject(REFUSAL);
    expect(stop).toHaveBeenCalledTimes(refused ? 0 : 1);
  });

  // The conversation is on a server the person named. A guest is told so while the Session still runs.
  it.each([{ actor: 'guest', refused: true }, { actor: 'owner', refused: false }] as const)(
    'a conversation on a named server: $actor refused before the Session stops: $refused', async ({ actor, refused }) => {
      const refusal = { ...REFUSAL, error: expect.stringMatching(/separate OpenCode server/u) };
      const from = computer('daemon', SERVER);
      const started = await from.call(RPC_METHODS.DAEMON_SESSION_HANDOFF_START_V3, { sessionId: SESSION, sourceMachineId: 'here', targetMachineId: 'there',
        sessionStorageMode: 'persisted', preferredTransportStrategies: ['server_routed_stream'], negotiatedTransportStrategy: 'server_routed_stream',
      }, contextOf(actor, 'manage'));
      if (refused) expect(started).toMatchObject(refusal);
      expect(from.stop).toHaveBeenCalledTimes(refused ? 0 : 1);

      // What the source says about the conversation is all the receiving computer needs.
      const agentBundle = await readSessionHandoffBundleFormat(await from.loadSessionMetadata());
      const ends = { sessionId: SESSION, sourceMachineId: 'there', targetMachineId: 'here' };
      expect(await computer().call(RPC_METHODS.DAEMON_SESSION_HANDOFF_CAPABILITY_V3_GET,
        { ...ends, targetPath: '/target', sourceSessionStorageMode: 'persisted', agentBundle },
        contextOf(actor, 'manage', { handoffPreflight: true, handoffAdmission: ends })))
        .toMatchObject(refused ? refusal : { protocolVersion: 3 });
    });

  it.each([
    { actor: 'guest', role: 'use', placement: 'member', installed: false, expected: REFUSAL },
    { actor: 'guest', role: 'manage', placement: 'member', installed: false, expected: REFUSAL },
    { actor: 'guest', role: 'manage', placement: 'daemon', installed: true, expected: { protocolVersion: 3 } },
    { actor: 'owner', role: 'manage', placement: 'member', installed: true, expected: { protocolVersion: 3 } },
    { actor: 'guest', role: 'manage', placement: 'daemon', installed: false, expected: { ok: false, errorCode: 'agent_cli_missing' } },
    { actor: 'owner', role: 'manage', placement: 'member', installed: false, expected: { ok: false, errorCode: 'agent_cli_missing' } },
  ] as const)('to it: $actor ($role, $placement) checks the receiver before the source starts (installed: $installed)', async ({ actor, role, placement, installed, expected }) => {
    if (installed) {
      const windows = process.platform === 'win32';
      vi.stubEnv('HAPPIER_OPENCODE_PATH', await writeExecutableShim({
        dir: activeServerDir,
        fileName: windows ? 'opencode.cmd' : 'opencode',
        contents: windows ? '@echo off\r\necho opencode v2.6.7\r\n' : '#!/bin/sh\necho opencode v2.6.7\n',
      }));
    }
    const ends = { sessionId: SESSION, sourceMachineId: 'there', targetMachineId: 'here' };
    const result = await computer(placement).call(RPC_METHODS.DAEMON_SESSION_HANDOFF_CAPABILITY_V3_GET,
      { ...ends, targetPath: '/target', sourceSessionStorageMode: 'persisted', agentBundle: { agentId: 'opencode', format: 'v2' } },
      contextOf(actor, role, { handoffPreflight: true, handoffAdmission: ends }));
    expect(result).toMatchObject(expected);
  });

  it.each([
    { actor: 'guest', role: 'use', placement: 'member', member: true, refused: true },
    { actor: 'guest', role: 'manage', placement: 'member', member: true, refused: true },
    { actor: 'guest', role: 'manage', placement: 'daemon', member: false, refused: false },
    { actor: 'owner', role: 'manage', placement: 'member', member: false, refused: false },
  ] as const)('to it: $actor ($role, $placement) refused before the import: $refused', async ({ actor, role, placement, member, refused }) => {
    const { imported, job } = await receive({ agentId: 'opencode', remoteSessionId: CONVERSATION, exportJsonBase64: 'e30K' }, contextOf(actor, role), placement, member);
    expect(imported).toHaveBeenCalledTimes(refused ? 0 : 1);
    expect(job).toMatchObject(refused
      ? { lastErrorCode: REFUSAL.errorCode, lastErrorMessage: REFUSAL.error } : { lastErrorMessage: 'imported' });
  });

  // With one user for everybody, Full access gives the Session a folder of its own there, like one started there.
  it.each([
    { actor: 'guest', role: 'use', placement: 'member', member: true, refused: false },
    { actor: 'guest', role: 'manage', placement: 'member', member: true, refused: false },
    { actor: 'guest', role: 'use', placement: 'sharedAgent', member: true, refused: true },
    { actor: 'guest', role: 'manage', placement: 'sharedAgent', member: true, refused: false },
    { actor: 'guest', role: 'use', placement: 'daemon', member: false, refused: true },
    { actor: 'owner', role: 'manage', placement: 'member', member: false, refused: false },
  ] as const)("a Claude conversation of $actor ($role, $placement) stays out of the owner's folder, refused: $refused", async ({ actor, role, placement, member, refused }) => {
    const ends = { sessionId: SESSION, sourceMachineId: 'there', targetMachineId: 'here' };
    expect(await computer(placement).call(RPC_METHODS.DAEMON_SESSION_HANDOFF_CAPABILITY_V3_GET,
      { ...ends, targetPath: '/target', sourceSessionStorageMode: 'persisted' },
      contextOf(actor, role, { handoffPreflight: true, handoffAdmission: ends })))
      .toMatchObject(refused ? SAME_USER_REFUSAL : { protocolVersion: 3 });

    const { imported, job } = await receive({ agentId: 'claude', remoteSessionId: CONVERSATION, transcriptBase64: 'e30K' }, contextOf(actor, role), placement, member);
    expect(imported).toHaveBeenCalledTimes(refused ? 0 : 1);
    expect(job).toMatchObject(refused
      ? { lastErrorCode: SAME_USER_REFUSAL.errorCode, lastErrorMessage: SAME_USER_REFUSAL.error } : { lastErrorMessage: 'imported' });
  });

  it.each(['use', 'manage'] as const)('a guest (%s) learns nothing about conversations that are already there', async role => {
    const { call, loadSessionMetadata } = computer();
    expect(await call(RPC_METHODS.DAEMON_SESSION_HANDOFF_EXISTING_STATE_CHECK_V3, { sessionId: SESSION, sourceMachineId: 'there',
      targetMachineId: 'here', targetPath: '/target', sourceSessionStorageMode: 'persisted' }, contextOf('guest', role)))
      .toMatchObject({ ok: false, errorCode: 'existing_session_state_unavailable' });
    expect(loadSessionMetadata).not.toHaveBeenCalled();
  });
});
