import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import axios from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SOCKET_RPC_EVENTS, type SocketRpcRequestPayload } from '@happier-dev/protocol/socketRpc';
import { RPC_ERROR_CODES, RpcError } from '@happier-dev/protocol/rpcErrors';
import { SessionMetadataTuplePatchV1Schema, SessionSharedMetadataV1Schema } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import { LegacyHostSessionSystemRecordSchema, LegacyHostSessionSystemRecordUpsertRequestSchema,
  type LegacyHostSessionSystemRecord } from '@happier-dev/protocol/sessions/system/records/sessionSystemRecordRoutes';
import { RpcHandlerManager } from '@/api/rpc/RpcHandlerManager';
import type { Metadata } from '@/api/types';
import { registerSessionGuardNoticeRpc, requestSessionGuardNotice } from '@/agent/runtime/session/input/sessionGuardNoticeRpc';
import { createRequesterCurrentnessSocketHarness } from '@/testkit/backends/requesterCurrentnessSocketHarness';
import { createSessionRecordFixture } from '@/testkit/backends/sessionFixtures';
import { createTestMetadata } from '@/testkit/backends/sessionMetadata';
import { retainCommittedTrackedSessionRpcContext, withTrackedSessionRpc, withTrackedSessionRpcContext } from './withTrackedSessionRpc';
import { createGuardSessionAccess } from '../guard/sessionAccess';
import { createOnChildExited } from '../sessions/onChildExited';
import { withConfiguredDaemonTestHome } from '../testkit/fakeDaemonLifecycle.testkit';
import { createRequesterSessionRuntimeContextResolver, releaseUnretainedRequesterSessionRuntimeContext } from './requesterSessionCredentials';
import type { TrackedSession } from '../types';
import { legacyPidSessionTrackingKey } from '@/daemon/sessions/sessionTrackingKey';
import { AccountEncryptionCurrentnessResponseSchema } from '@happier-dev/protocol/account/encryptionMode';
import { V2SessionByIdResponseSchema } from '@happier-dev/protocol/sessions/control/contract';
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { acquireRequesterAccountEncryptionCurrentness } from '@/api/client/accountEncryptionCurrentnessObservation';
import { logger } from '@/ui/logger';
import type { RequesterSessionRuntimeContext } from './requesterSessionCredentials';
import { SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { buildSessionStopSystemRecordLocalId } from '@happier-dev/protocol/sessions/system/records/activity/activitySystemRecordKinds';
import { SESSION_DRAFT_PRESENCE_ROUTE } from '@happier-dev/protocol/drafts/sessionDraftsV2';
import { EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER } from '@happier-dev/protocol/actions/externalActionApi';
import { createSessionSystemRecordPayloadService } from '@/session/systemRecords/sessionSystemRecordPayloadService';
import { registerLocalSessionRpcTarget } from '@/session/transport/rpc/localSessionRpcChannel';
import * as processCustody from '@/subprocess/supervision/processCustody';
import { captureProcessBirthWitness } from '../processIdentity';
import { readOrCreateInstallationIdentity } from '../identity/store';
import { writeSessionMarker } from '../sessionRegistry';
import { readCurrentSessionEligibility } from '../guard/sessionEligibility';
import { ApiSessionClient } from '@/api/session/sessionClient';
import { createPlainSessionFixture } from '@/testkit/backends/sessionFixtures';
import { createApiSessionSocketStub } from '@/testkit/backends/apiSessionSocketHarness';
import { createSocketTransportAdapter } from '@happier-dev/sync-client';
import { publishLocalIdleSessionStopNotice } from '@/session/transport/rpc/localSessionRpcChannel';
import { writeDaemonState } from '@/persistence';

const sessionId = 'caaaaaaaaaaaaaaaaaaaaaaaa';
const guardHome = 'https://guard-home.test';
const requesterStamp = { accountId: 'guest', serverId: 'home', machineId: 'machine', installationId: 'installation' };
afterEach(() => vi.restoreAllMocks());

it.each([
  { mode: 'e2ee', lent: false },
  { mode: 'e2ee', lent: true },
  { mode: 'plain', lent: true },
] as const)('stops a guest through the exact running Session ($mode, lent sign-in: $lent)', async ({ mode, lent }) => {
  await withConfiguredDaemonTestHome({ prefix: 'guard-guest-idle-' }, async ({ homeDir }) => {
    const installation = await readOrCreateInstallationIdentity();
    const attribution = { ...requesterStamp, installationId: installation.installationId };
    const installedToken = 'installed-credential';
    const guestToken = 'lent-guest-sign-in';
    const token = mode === 'plain' ? guestToken : installedToken;
    const startToken = 'fixture-signed-start';
    const { machineId, serverId, installationId, accountId } = attribution;
    const scopedSessionRequester: NonNullable<TrackedSession['scopedSessionRequester']> = {
      attribution, homeServerIdentityId: serverId,
      start: { v: 1, token: startToken, binding: { actionId: 'session.spawn_new', authentication: { kind: 'account', tokenEpoch: 1 },
        accountEncryptionMode: mode, accountId, custodianAccountId: 'account', restrictedTarget: true,
        ...(mode === 'e2ee' ? { restrictedSessionSpawnCodec: true, restrictedSpawnBeforeActionSelection: [], ...(lent ? { sealsRequesterSignIn: true } : {}) } : {}),
        serverIdentityId: serverId, installationId, machineId, requestId: 'guest-start',
        requestEnvelopeDigest: 'a'.repeat(43), target: { kind: 'machine', machineId } } },
    };
    const tracked: TrackedSession = { trackingKey: legacyPidSessionTrackingKey(process.pid), pid: process.pid,
      startedBy: 'daemon', happySessionId: sessionId,
      ...(lent ? { requesterWorkAttributionV1: attribution } : {}),
      ...(mode === 'e2ee' ? { scopedSessionRequester } : {}) };
    const base = { token, serverHttpBaseUrl: guardHome };
    const crypto = mode === 'plain' ? { mode } as const : {
      mode, ctx: { encryptionKey: randomBytes(32), encryptionVariant: 'dataKey' as const },
    };
    retainCommittedTrackedSessionRpcContext(tracked, {
      ...base, sessionId,
    }, crypto.mode === 'plain' ? { v: 2, encryptionMode: 'plain' } : { v: 2, encryptionMode: 'e2ee',
      encryptionKeyBase64: crypto.ctx.encryptionKey.toString('base64'), encryptionVariant: crypto.ctx.encryptionVariant });
    await writeSessionMarker({ trackingKey: tracked.trackingKey, pid: tracked.pid, happySessionId: sessionId, ...(mode === 'e2ee' ? { scopedSessionRequester } : {}),
      respawn: { version: 1, directory: homeDir, ...(mode === 'e2ee' ? { resume: 'native-conversation' } : {}) } });

    let receipt: LegacyHostSessionSystemRecord | null = null;
    let hasDraft = true;
    let workArrivesDuringDraftRead = false;
    let inputIsActive = false;
    let runnerEnded = false;
    const transcript = vi.fn(async () => ({ persisted: true, delivered: true }));
    function persistReceipt(request: unknown) {
      receipt = LegacyHostSessionSystemRecordSchema.parse({
        ...LegacyHostSessionSystemRecordUpsertRequestSchema.parse(request), id: 'guest-receipt', sessionId,
        createdAt: new Date(0).toISOString(), updatedAt: new Date(0).toISOString(),
      });
      return receipt;
    }
    const records = createSessionSystemRecordPayloadService({ sessionId, getStoredContentEncryptionContext: () => crypto,
      fetchSessionSystemRecord: async () => receipt, upsertSessionSystemRecord: async request => { persistReceipt(request); } });
    const expectSigned = (headers: unknown) => expect(headers).toMatchObject({
      Authorization: `Bearer ${token}`, ...(mode === 'e2ee' ? { [EXTERNAL_ACTION_EXECUTION_AUTHORIZATION_HEADER]: startToken } : {}),
    });
    // Home HTTP and OS peer credentials are the fixture boundaries.
    vi.spyOn(axios, 'get').mockImplementation(async (url: string, config) => {
      expectSigned(config?.headers);
      if (url === `${guardHome}/v2/sessions/${sessionId}`) {
        expect(runnerEnded).toBe(false);
        return { status: 200, data: { session: createSessionRecordFixture({
          id: sessionId, encryptionMode: mode, dataEncryptionKey: null, pendingCount: 0, pendingVersion: 1,
          ...(mode === 'plain' ? { metadata: JSON.stringify({ machineId, path: homeDir, flavor: 'opencode',
            runtimeDescriptorV1: { v: 1, agentId: 'opencode', agent: { backendMode: 'server', providerSessionId: 'native-conversation' } },
            nativeResumeIdentityV1: { v: 1, vendorResumeId: 'native-conversation' },
          }), metadataLayoutVersion: 0 } : {}),
        }), ...(mode === 'e2ee' ? { accessKey: { machineEnvelope: 'installation-envelope' },
          restrictedRuntimeAdmission: { v: 1 } } : {}) } };
      }
      if (url === guardHome + SESSION_DRAFT_PRESENCE_ROUTE.replace(':sessionId', sessionId)) {
        if (workArrivesDuringDraftRead) inputIsActive = true;
        return { status: 200, data: { present: hasDraft } };
      }
      if (url === `${guardHome}/v2/sessions/${sessionId}/system-records/record`) {
        expect(runnerEnded).toBe(true);
        return { status: 200, data: { record: receipt } };
      }
      throw new Error(`Unexpected Home path: ${new URL(url).pathname}`);
    });
    vi.spyOn(axios, 'put').mockImplementation(async (url, body, config) => {
      expectSigned(config?.headers);
      expect(url).toBe(`${guardHome}/v2/sessions/${sessionId}/system-records`);
      return { status: 200, data: { record: persistReceipt(body) } };
    });
    const manager = new RpcHandlerManager({ scopePrefix: sessionId, encryptionMode: 'plain', logger: () => {} });
    registerSessionGuardNoticeRpc({ rpcHandlerRegistrar: manager, machineId, agentId: 'test-agent', sessionOnly: true,
      notify: async () => { throw new Error('Unexpected Account notification'); },
      session: { sessionId, getMetadataSnapshot: () => createTestMetadata(), checkCurrentPublisherAuthority: async () => !runnerEnded,
        updateMetadataAsCurrentPublisher: async () => { throw new Error('Unexpected Account metadata mutation'); },
        getStoredContentEncryptionContext: () => crypto, fetchSessionSystemRecord: async () => receipt,
        upsertSessionSystemRecord: async request => { persistReceipt(request); }, enqueueAgentMessageCommitted: transcript },
    });
    vi.spyOn(processCustody, 'resolveProcessCustodyPeerIdentityExecutable').mockReturnValue('fixture-peer-identity');
    vi.spyOn(processCustody, 'observeLocalIpcPeerIdentity').mockResolvedValue({ pid: process.pid, uid: process.getuid?.() ?? null });
    const daemonBirth = await captureProcessBirthWitness(process.pid);
    if (!daemonBirth) throw new Error('Missing fixture process birth');
    const retire = await registerLocalSessionRpcTarget({
      sessionId, credentialToken: token, rpcCalls: false, registerTranscriptSecrets: () => {},
      handleRequest: async () => { throw new Error('Unexpected general RPC'); },
      cancelRequest: () => {}, readTrustedCaller: async () => daemonBirth,
      readLiveWork: async () => ({ session: 'settled', input: inputIsActive ? 'active' : 'settled', agents: 'settled', settledAt: 20, attention: 'settled' }),
      publishIdleStopNotice: async notice => {
        const reply: unknown = await manager.invokeLocal(SESSION_RPC_METHODS.SESSION_GUARD_NOTICE, notice);
        return reply !== null && typeof reply === 'object' && 'ok' in reply && reply.ok === true;
      },
    });
    const lentContext = lent ? { bootstrap: { attribution, credentials: { token: guestToken, encryption: null },
      accountEncryptionMode: mode, serverHttpBaseUrl: guardHome, getBoundSessionId: () => sessionId, isCurrent: async () => true },
    } as RequesterSessionRuntimeContext : null;
    if (lentContext) tracked.requesterSessionRuntimeContext = lentContext;
    const guard = createGuardSessionAccess({
      readAccess: () => ({ ...base, credentials: { token: installedToken, encryption: null }, custodianAccountId: 'account', serverId, machineId }),
      resolveRequesterSessionRuntimeContext: async () => { throw new Error('Unexpected guest sign-in acquisition'); }, releaseRequesterSessionRuntimeContext: async () => {},
      isTrackedCurrent: candidate => candidate === tracked && !runnerEnded,
    });
    try {
      const eligibility = () => guard.withEligibilityAccess(tracked, access => readCurrentSessionEligibility({ access }));
      await expect(eligibility()).resolves.toMatchObject({ eligible: false, reasons: [{ kind: 'unsent_draft' }] });
      hasDraft = false;
      workArrivesDuringDraftRead = true;
      await expect(eligibility()).resolves.toMatchObject({ eligible: false, reasons: [{ kind: 'working' }] });
      workArrivesDuringDraftRead = false;
      inputIsActive = false;
      await expect(eligibility()).resolves.toMatchObject({ eligible: true, resumeOptions: { existingSessionId: sessionId, resume: 'native-conversation' } });
      await expect(guard.sendNotice(tracked, { kind: 'stopped', at: 300_000, rule: 'idle_sessions' })).resolves.toBe(true);
      expect(transcript).toHaveBeenCalledOnce();
      const address = { namespace: 'activity', localId: buildSessionStopSystemRecordLocalId({ at: 300_000 }) } as const;
      await expect(records.read(address)).resolves.toMatchObject({ payload: { status: 'requested' } });
      runnerEnded = true;
      await retire();
      await expect(tracked.guardStopReceipt?.settle('stopped')).resolves.toBeUndefined();
      await expect(records.read(address)).resolves.toMatchObject({ payload: { status: 'stopped' } });
    } finally { if (!runnerEnded) await retire(); }
  });
});

it('commits an idle stop notice through an ordinary plain Session runner', async () => {
  await withConfiguredDaemonTestHome({ prefix: 'guard-plain-runner-' }, async () => {
    const processBirth = await captureProcessBirthWitness(process.pid);
    if (!processBirth) throw new Error('Missing fixture process birth');
    writeDaemonState({ pid: process.pid, processBirth, httpPort: 1, startedAt: Date.now(), startedWithCliVersion: '0.0.0-test' });
    vi.spyOn(processCustody, 'resolveProcessCustodyPeerIdentityExecutable').mockReturnValue('fixture-peer-identity');
    vi.spyOn(processCustody, 'observeLocalIpcPeerIdentity').mockResolvedValue({ pid: process.pid, uid: process.getuid?.() ?? null });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })));
    const socket = createApiSessionSocketStub({ connected: false });
    const credentials = { token: 'plain-requester', encryption: null };
    const client = new ApiSessionClient(credentials.token, createPlainSessionFixture({ id: sessionId }), {
      metadataAuthority: { kind: 'owner', credentials }, localMachineId: 'machine',
      durableMutationDeliveryInitiallyActive: false,
      transport: { serverId: 'home', serverUrl: guardHome,
        createSessionSocketTransport: () => ({ socket: socket as never, transport: createSocketTransportAdapter(socket as never) }) },
    });
    const write = vi.fn(async (_request: unknown) => {});
    const transcript = vi.fn(async () => ({ persisted: true, delivered: true }));
    try {
      // The publisher's storage and transcript writes terminate at the Home boundary.
      registerSessionGuardNoticeRpc({ rpcHandlerRegistrar: client.rpcHandlerManager, machineId: 'machine', agentId: 'opencode',
        sessionOnly: true, notify: async () => { throw new Error('Unexpected Account notification'); },
        session: { sessionId, getMetadataSnapshot: () => null, checkCurrentPublisherAuthority: async () => true,
          updateMetadataAsCurrentPublisher: async () => { throw new Error('Unexpected Account metadata mutation'); },
          getStoredContentEncryptionContext: () => ({ mode: 'plain' }), fetchSessionSystemRecord: async () => null,
          upsertSessionSystemRecord: write, enqueueAgentMessageCommitted: transcript },
      });
      await vi.waitFor(async () => {
        await expect(publishLocalIdleSessionStopNotice({ expectedHostPid: process.pid,
          notice: { sessionId, state: { kind: 'stopped', at: 300_000, rule: 'idle_sessions' } },
        })).resolves.toBe(true);
      });
      expect(write).toHaveBeenCalledWith(expect.objectContaining({ kind: 'session_stop.v1' }));
      expect(transcript).toHaveBeenCalledOnce();
    } finally {
      await client.close();
      vi.unstubAllGlobals();
    }
  });
});

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

async function setup(notify: () => Promise<void>, closeRequester?: () => Promise<void>, foreignRunnerPid?: number) {
  const channel = await createRequesterCurrentnessSocketHarness();
  const channelLifetime = new AbortController();
  let current = true;
  let metadata: Metadata = createTestMetadata();
  let homeMetadata = createSessionRecordFixture({ id: sessionId, encryptionMode: 'plain', metadataLayoutVersion: 0 });
  let metadataCommitted = false;
  let receipt: LegacyHostSessionSystemRecord | null = null;
  const receiptAuthorization: unknown[] = [];
  const metadataAuthorization = new Set<unknown>();
  function persistReceipt(request: unknown) {
    receipt = LegacyHostSessionSystemRecordSchema.parse({
      ...LegacyHostSessionSystemRecordUpsertRequestSchema.parse(request), id: 'guard-receipt', sessionId,
      createdAt: new Date(0).toISOString(), updatedAt: new Date(0).toISOString(),
    });
    return receipt;
  }
  // Home HTTP and Session metadata persistence are genuine server boundaries.
  // Exact-Session admission, RPC codecs, relay socket and Guard receiver stay real.
  vi.spyOn(axios, 'get').mockImplementation(async (url: string, config) => {
    if (url.endsWith('/v1/account/encryption/currentness')) return { status: 200, data: {
      mode: 'plain', version: 1, signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1,
    } };
    if (url.endsWith(`/v2/sessions/${sessionId}`)) return { status: 200, data: { session:
      metadataCommitted ? homeMetadata : { ...homeMetadata, metadata: JSON.stringify(metadata) },
    } };
    if (url === `${guardHome}/v2/sessions/${sessionId}/system-records/record`) {
      receiptAuthorization.push(config?.headers?.Authorization);
      expect(config?.params).toEqual({ namespace: 'activity', localId: receipt?.localId });
      return { status: 200, data: { record: receipt } };
    }
    throw new Error(`Unexpected Home HTTP path: ${new URL(url).pathname}`);
  });
  vi.spyOn(axios, 'put').mockImplementation(async (url, body, config) => {
    expect(url).toBe(`${guardHome}/v2/sessions/${sessionId}/system-records`);
    receiptAuthorization.push(config?.headers?.Authorization);
    return { status: 200, data: { record: persistReceipt(body) } };
  });
  vi.spyOn(axios, 'patch').mockImplementation(async (url, body, config) => {
    expect(url).toBe(`${guardHome}/v2/sessions/${sessionId}`);
    metadataAuthorization.add(config?.headers?.Authorization);
    const patch = SessionMetadataTuplePatchV1Schema.parse(body);
    if (patch.mode !== 'owner' && patch.mode !== 'owner_migration') throw new Error('Expected owner metadata mutation');
    const updated = patch.mode === 'owner' ? patch : patch.target;
    const shared = SessionSharedMetadataV1Schema.parse(JSON.parse(updated.sharedMetadata.ciphertext));
    metadata = { ...metadata, sessionGuardStateV1: shared.sessionGuardStateV1 };
    homeMetadata = { ...homeMetadata, metadata: updated.sharedMetadata.ciphertext, ownerMetadata: updated.ownerMetadata,
      metadataLayoutVersion: 1, metadataVersion: homeMetadata.metadataVersion + 1,
      agentState: updated.agentState.ciphertext, agentStateVersion: homeMetadata.agentStateVersion! + 1 };
    metadataCommitted = true;
    return { status: 200, data: { success: true, metadataLayoutVersion: 1,
      sharedMetadata: { version: homeMetadata.metadataVersion }, agentState: { version: homeMetadata.agentStateVersion } } };
  });
  const manager = new RpcHandlerManager({ scopePrefix: sessionId, encryptionMode: 'plain', logger: () => {} });
  registerSessionGuardNoticeRpc({ rpcHandlerRegistrar: manager, machineId: 'machine', agentId: 'test-agent', notify, sessionOnly: foreignRunnerPid !== undefined,
    session: { sessionId, getMetadataSnapshot: () => metadata,
      checkCurrentPublisherAuthority: async () => current,
      updateMetadataAsCurrentPublisher: async update => { metadata = update(metadata); },
      getStoredContentEncryptionContext: () => ({ mode: 'plain' }),
      fetchSessionSystemRecord: async () => receipt,
      upsertSessionSystemRecord: async request => { persistReceipt(request); },
      enqueueAgentMessageCommitted: async () => ({ persisted: true, delivered: true }),
    },
  });
  const pending = new Set<Promise<void>>();
  channel.server.on('connection', socket => {
    socket.on(SOCKET_RPC_EVENTS.CALL, (packet: SocketRpcRequestPayload, ack: (value: unknown) => void) => {
      const execution = (async () => {
        try { ack({ ok: true, result: await manager.handleRequest(packet) }); }
        catch { ack({ ok: false, error: 'test_relay_failure' }); }
      })();
      pending.add(execution);
      void execution.finally(() => pending.delete(execution));
    });
  });
  const runnerPid = foreignRunnerPid ?? 123;
  const tracked: TrackedSession = { trackingKey: legacyPidSessionTrackingKey(runnerPid), pid: runnerPid, startedBy: 'daemon', happySessionId: sessionId };
  const sessions = new Map([[tracked.trackingKey, tracked]]);
  function makeRequester(close: () => Promise<void>, attribution = requesterStamp, token = 'fixture-guest') {
    let active = true;
    const isCurrent = async () => active;
    const withdraw = () => { active = false; };
    // Fixture for the opened requester port; the real resolver owns its tracked lifetime.
    const runtime = {
      bootstrap: { attribution, credentials: { token, encryption: null },
        accountEncryptionMode: 'plain', serverHttpBaseUrl: guardHome, getBoundSessionId: () => sessionId, isCurrent },
      isCurrent,
      dispose: async () => { withdraw(); await close(); },
    } as unknown as RequesterSessionRuntimeContext;
    return { runtime, withdraw };
  }
  const stamp = foreignRunnerPid === undefined ? { ...requesterStamp, accountId: 'account' } : requesterStamp;
  const originalRequester = closeRequester ? makeRequester(closeRequester, stamp) : undefined;
  if (originalRequester) {
    tracked.requesterWorkAttributionV1 = stamp;
    tracked.requesterSessionRuntimeContext = originalRequester.runtime;
    retainCommittedTrackedSessionRpcContext(tracked, { token: originalRequester.runtime.bootstrap.credentials.token,
      sessionId, serverHttpBaseUrl: guardHome }, { v: 2, encryptionMode: 'plain' });
  }
  let closeLocal = async () => {};
  if (foreignRunnerPid !== undefined) {
    vi.spyOn(processCustody, 'resolveProcessCustodyPeerIdentityExecutable').mockReturnValue('fixture-peer-identity');
    vi.spyOn(processCustody, 'observeLocalIpcPeerIdentity').mockResolvedValue({ pid: process.pid, uid: process.getuid?.() ?? null });
    const birth = await captureProcessBirthWitness(process.pid);
    if (!birth) throw new Error('Fixture runner identity missing');
    closeLocal = await registerLocalSessionRpcTarget({
      sessionId, credentialToken: 'fixture-guest', rpcCalls: false, handleRequest: async () => null,
      registerTranscriptSecrets: () => {}, cancelRequest: () => {}, readTrustedCaller: async () => birth,
      publishIdleStopNotice: async notice => {
        const response = await manager.invokeLocal(SESSION_RPC_METHODS.SESSION_GUARD_NOTICE, notice);
        return response !== null && typeof response === 'object' && 'ok' in response && response.ok === true;
      },
    });
  }
  let reopenedRequester: RequesterSessionRuntimeContext | undefined;
  const resolveRequester = createRequesterSessionRuntimeContextResolver({
    trackedSessions: sessions,
    getCreateRuntime: () => reopenedRequester ? async () => reopenedRequester ?? null : null,
    recoverBootstrap: async () => {
      if (!reopenedRequester) throw new Error('Unexpected requester custody recovery');
      return reopenedRequester.bootstrap;
    },
  });
  const guard = createGuardSessionAccess({
    readAccess: () => ({ credentials: { token: 'fixture-token', encryption: null }, custodianAccountId: 'account',
      serverId: 'home', machineId: 'machine', serverHttpBaseUrl: guardHome,
      retainedRecordSignal: channelLifetime.signal }),
    resolveRequesterSessionRuntimeContext: resolveRequester,
    releaseRequesterSessionRuntimeContext: context => releaseUnretainedRequesterSessionRuntimeContext(context,
      [...sessions.values()].map(session => session.requesterSessionRuntimeContext)),
    isTrackedCurrent: session => current && sessions.get(session.trackingKey) === session,
  });
  return {
    metadata: () => metadata,
    receipt: () => receipt,
    receiptAuthorization,
    metadataAuthorization,
    tracked,
    sessions,
    retire: () => { current = false; },
    removeRunner: () => { sessions.delete(tracked.trackingKey); },
    replaceRequester: async (accountId: string) => {
      if (!originalRequester) throw new Error('Requester fixture missing');
      const { runtime: replacement } = makeRequester(async () => {}, { ...requesterStamp, accountId }, `fixture-${accountId}-renewed`);
      originalRequester.withdraw();
      if (accountId === requesterStamp.accountId) {
        reopenedRequester = replacement;
        await expect(resolveRequester(sessionId, requesterStamp)).resolves.toBe(replacement);
      } else {
        // A conflicting tracked claimant cannot adopt the original Account's receipt.
        tracked.requesterSessionRuntimeContext = replacement;
        tracked.requesterWorkAttributionV1 = replacement.bootstrap.attribution;
        await releaseUnretainedRequesterSessionRuntimeContext(originalRequester.runtime, [replacement]);
      }
      return { previous: originalRequester.runtime, replacement };
    },
    requestGuardStop: async (signal: AbortSignal) => {
      // The fixture owns the runner channel in this process and reports the separate child exit below.
      tracked.sessionRunnerPid = process.pid;
      try { return await guard.sendNotice(tracked, { kind: 'stopped', at: 300_000, rule: 'idle_sessions' }, signal); }
      finally { delete tracked.sessionRunnerPid; await closeLocal(); }
    },
    sendGuardNotice: () => guard.sendNotice(tracked, { kind: 'stopping', stopAt: 300_000, rule: 'idle_sessions' }),
    send: (signal: AbortSignal, timeoutMs?: number | null) => {
      const access = { tracked: { trackingKey: legacyPidSessionTrackingKey(123), pid: 123, startedBy: 'daemon', happySessionId: sessionId },
        credentials: { token: 'fixture-token', encryption: null }, custodianAccountId: 'account',
        serverId: 'home', machineId: 'machine', serverHttpBaseUrl: 'https://guard-home.test',
        isTrackedCurrent: () => current, signal, ...(timeoutMs === undefined ? {} : { timeoutMs }) };
      return withTrackedSessionRpc(access, callRpc => requestSessionGuardNotice({ callRpc,
        request: { sessionId, state: { kind: 'stopping', stopAt: 300_000, rule: 'idle_sessions' } } }));
    },
    close: async () => { channelLifetime.abort(); await closeLocal(); await Promise.all(pending); await channel.close(); },
  };
}

describe('tracked Session Guard notice acknowledgement lifetime', () => {
  it.each(['original', 'recovered', 'outsider'] as const)('settles an already-dead foreign runner only under its admitted requester (%s)', async (mode) => {
    await withConfiguredDaemonTestHome({ prefix: 'guard-requester-exit-' }, async () => {
      const child = spawn(process.execPath, ['-e', ''], { stdio: 'ignore' });
      await once(child, 'exit');
      if (child.pid === undefined) throw new Error('Missing fixture runner PID');
      const owner = await setup(async () => {}, async () => {}, child.pid);
      try {
        const notice = new AbortController();
        await expect(owner.requestGuardStop(notice.signal)).resolves.toBe(true);
        notice.abort();
        expect(owner.receipt()?.content).toMatchObject({ t: 'plain', v: { status: 'requested' } });
        owner.tracked.stopRequestedAtMs = Date.now();
        if (mode !== 'original') {
          const { previous } = await owner.replaceRequester(mode === 'recovered' ? 'guest' : 'outsider');
          await expect(previous.isCurrent()).resolves.toBe(false);
        }
        const requester = owner.tracked.requesterSessionRuntimeContext;
        if (!requester) throw new Error('Requester fixture missing');
        await expect(requester.isCurrent()).resolves.toBe(true);
        let receiptAtResourceRelease: unknown;
        const onChildExited = createOnChildExited({
          trackedSessionsByKey: owner.sessions,
          spawnResourceCleanupByKey: new Map([[owner.tracked.trackingKey, () => {
            receiptAtResourceRelease = owner.receipt()?.content;
          }]]),
          sessionAttachCleanupByKey: new Map(),
          getApiMachineForSessions: () => ({
            captureMachineSessionTerminal: async () => ({ v: 1, status: 'already_inactive', sessionId }),
            finalizeMachineSessionTerminal: async () => { throw new Error('Unexpected already-inactive Session finalization'); },
            enqueueDaemonTerminalExactTurnEnd: async () => { throw new Error('No running turn in this Session'); },
          }),
        });
        await onChildExited(child.pid, { reason: 'process-missing', code: null, signal: null });
        if (mode !== 'outsider') {
          expect(receiptAtResourceRelease).toMatchObject({ t: 'plain', v: { at: 300_000, status: 'stopped' } });
          expect(owner.receiptAuthorization).toEqual(['Bearer fixture-guest', 'Bearer fixture-guest']);
          expect(owner.metadataAuthorization.size).toBe(0);
          expect(owner.metadata().sessionGuardStateV1).toBeUndefined();
          expect(owner.sessions.has(owner.tracked.trackingKey)).toBe(false);
          await expect(requester.isCurrent()).resolves.toBe(false);
        } else {
          expect(receiptAtResourceRelease).toBeUndefined();
          expect(owner.receipt()?.content).toMatchObject({ t: 'plain', v: { status: 'requested' } });
          expect(owner.receiptAuthorization).toEqual([]);
          expect(owner.metadataAuthorization.size).toBe(0);
          expect(owner.sessions.get(owner.tracked.trackingKey)).toBe(owner.tracked);
          await expect(owner.tracked.guardStopReceipt?.settle('stopped')).rejects.toThrow('guard_stop_receipt_unavailable');
          await requester.dispose();
        }
      } finally { await owner.close(); }
    });
  });

  it('publishes the daemon Guard notice through its scoped Session access owner', async () => {
    const owner = await setup(async () => {});
    try {
      await expect(owner.sendGuardNotice()).resolves.toBe(true);
      expect(owner.metadata()).toHaveProperty('sessionGuardStateV1.kind', 'stopping');
      owner.retire();
      await expect(owner.sendGuardNotice()).resolves.toBe(false);
    } finally { await owner.close(); }
  });

  it('keeps the Guard acknowledgement when runner removal leaves a failing requester close', async () => {
    const entered = deferred();
    const released = deferred();
    const closeRequester = vi.fn(async () => { throw new Error('Requester close failed at the I/O boundary'); });
    const diagnostic = vi.spyOn(logger, 'warn');
    const owner = await setup(async () => { entered.resolve(); await released.promise; }, closeRequester);
    try {
      const notice = Promise.allSettled([owner.sendGuardNotice()]);
      await Promise.race([entered.promise, notice]);
      owner.removeRunner();
      released.resolve();
      expect((await notice)[0]).toEqual({ status: 'fulfilled', value: true });
      expect(owner.metadata()).toHaveProperty('sessionGuardStateV1.kind', 'stopping');
      expect(closeRequester).toHaveBeenCalledOnce();
      expect(diagnostic).toHaveBeenCalledWith('[DAEMON GUARD] Requester retirement incomplete');
    } finally { released.resolve(); await owner.close(); }
  });

  it('admits a real delayed Guard acknowledgement beyond the default RPC deadline without changing that default', async () => {
    // The observed notification boundary took >22 s. Exercise the existing
    // 20 s transport deadline with real clocks and sockets, not option assertions.
    const owner = await setup(async () => { await new Promise(resolve => setTimeout(resolve, 20_100)); });
    try {
      const results = await Promise.allSettled([
        owner.send(new AbortController().signal, null),
        owner.send(new AbortController().signal),
      ]);
      expect(owner.metadata()).toHaveProperty('sessionGuardStateV1.kind', 'stopping');
      expect(results[0]).toEqual({ status: 'fulfilled', value: { ok: true } });
      expect(results[1]).toMatchObject({ status: 'rejected', reason: expect.objectContaining({ name: 'RpcError', message: 'RPC call timeout' }) });
    } finally { await owner.close(); }
  }, 40_000);

  it('cancels the caller while notification admission is held and refuses a retired late acknowledgement', async () => {
    const entered = deferred();
    const released = deferred();
    const owner = await setup(async () => { entered.resolve(); await released.promise; });
    const lifetime = new AbortController();
    const result = Promise.allSettled([owner.send(lifetime.signal, null)]);
    try {
      await entered.promise;
      owner.retire();
      lifetime.abort();
      expect((await result)[0]).toMatchObject({ status: 'rejected' });
    } finally { released.resolve(); await owner.close(); }
  });

  it('finishes an admitted warning after Session retirement and refuses the next call', async () => {
    const entered = deferred();
    const released = deferred();
    const owner = await setup(async () => { entered.resolve(); await released.promise; });
    const result = owner.send(new AbortController().signal, null);
    try {
      await entered.promise;
      owner.retire();
      released.resolve();
      // The publisher owns this acknowledgement; caller custody must not replace it with null.
      await expect(result).resolves.toEqual({ ok: false });
      expect(owner.metadata()).toHaveProperty('sessionGuardStateV1.kind', 'stopping');
      await expect(owner.send(new AbortController().signal, null)).resolves.toBeNull();
    } finally { released.resolve(); await owner.close(); }
  });
});

// OWNER-RULINGS 2026-11-16 "Remove overbuilt re-reads": the Guard memory-ceiling scan reads every
// live Session's metadata on each plan pass. A read-only tracked operation borrows the held,
// push-updated Account observation; the Session record stays fresh, and other operations keep
// the fresh witness.
describe('tracked Session read operations', () => {
  it.each([
    ['arrives before its socket is known', () => new RpcError('Runner not ready', 'target_unavailable')],
    ['arrives before its handler is registered', () => new RpcError('Runner not ready', RPC_ERROR_CODES.METHOD_NOT_AVAILABLE)],
    ['finds the Session host too busy to connect', () => Object.assign(new Error('connect EAGAIN'), { code: 'EAGAIN', syscall: 'connect' })],
    ['is ended by its caller', (caller: AbortController) => {
      caller.abort();
      return new RpcError('Socket RPC was aborted by the caller', 'SOCKET_RPC_ABORTED');
    }],
  ])('keeps the committed launch context when the first observation %s', async (_moment, fail) => {
    const token = 'launch-token';
    const serverHttpBaseUrl = 'http://127.0.0.1:3210';
    const tracked: TrackedSession = {
      trackingKey: legacyPidSessionTrackingKey(321), pid: 321, startedBy: 'daemon', happySessionId: sessionId,
    };
    retainCommittedTrackedSessionRpcContext(tracked, {
      token, serverHttpBaseUrl, sessionId,
    }, { v: 2, encryptionMode: 'plain' });
    const home = vi.spyOn(axios, 'get').mockRejectedValue(new Error('Unexpected Home read'));
    const caller = new AbortController();
    const callRpc = vi.fn()
      .mockImplementationOnce(async () => { throw fail(caller); })
      .mockResolvedValueOnce({ session: 'idle', input: 'idle' });
    const observe = (signal?: AbortSignal) => withTrackedSessionRpcContext({
      tracked, credentials: { token, encryption: null }, custodianAccountId: 'account', serverId: 'home',
      machineId: 'machine', serverHttpBaseUrl, isTrackedCurrent: () => true, callRpc, ...(signal ? { signal } : {}),
    }, call => call('session.providerInput.admission', { action: 'activity_read' }));

    await expect(observe(caller.signal)).rejects.toThrow();
    await expect(observe()).resolves.toEqual({ session: 'idle', input: 'idle' });
    expect(home).not.toHaveBeenCalled();
  });

  it('opens a runner once for observers that ask at the same moment, and reads again after a failed read', async () => {
    const tracked: TrackedSession = {
      trackingKey: legacyPidSessionTrackingKey(321), pid: 321, startedBy: 'daemon', happySessionId: sessionId,
    };
    const released = deferred();
    let sessionReads = 0;
    vi.spyOn(axios, 'get').mockImplementation(async (url: string) => {
      if (url.endsWith('/v1/account/encryption/currentness')) return { status: 200, data: {
        mode: 'plain', version: 1, signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1,
      } };
      sessionReads += 1;
      if (sessionReads === 1) return { status: 429, data: { error: 'rate_limited' } };
      await released.promise;
      return { status: 200, data: { session: createSessionRecordFixture({
        id: sessionId, encryptionMode: 'plain', metadata: '{}', dataEncryptionKey: null }) } };
    });
    const observe = (signal?: AbortSignal) => withTrackedSessionRpcContext({
      tracked, credentials: { token: 'observer-token', encryption: null }, custodianAccountId: 'account', serverId: 'home',
      machineId: 'machine', serverHttpBaseUrl: 'http://127.0.0.1:3210', isTrackedCurrent: () => true,
      callRpc: async () => ({ session: 'idle', input: 'idle' }), ...(signal ? { signal } : {}),
    }, call => call('session.providerInput.admission', { action: 'activity_read' }));

    await expect(observe()).rejects.toThrow();
    const leaving = new AbortController();
    const first = Promise.allSettled([observe(leaving.signal)]);
    const others = [observe(), observe(), observe()];
    await vi.waitFor(() => expect(sessionReads).toBeGreaterThan(1));
    leaving.abort();
    // The first observer leaves at once; the read it began still serves the others.
    expect((await first)[0]).toMatchObject({ status: 'rejected' });
    released.resolve();
    await expect(Promise.all(others)).resolves.toEqual(others.map(() => ({ session: 'idle', input: 'idle' })));
    expect(sessionReads).toBe(2);
  });

  it('borrow the held Account observation for read usage and keep the fresh witness otherwise', async () => {
    const requests: string[] = [];
    const server = createServer((request, response) => {
      requests.push(request.url ?? '');
      response.setHeader('Content-Type', 'application/json');
      if (request.url === '/v1/account/encryption/currentness') {
        response.end(JSON.stringify(AccountEncryptionCurrentnessResponseSchema.parse({ mode: 'plain', version: 1,
          updatedAt: 1, signingKeyFingerprint: null, contentKeyFingerprint: null })));
      } else if (request.url === `/v2/sessions/${sessionId}`) {
        response.end(JSON.stringify(V2SessionByIdResponseSchema.parse({ session: createSessionRecordFixture({
          id: sessionId, encryptionMode: 'plain', metadata: '{}', dataEncryptionKey: null }) })));
      } else {
        response.writeHead(404).end('{}');
      }
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Loopback HTTP address unavailable');
    const base = `http://127.0.0.1:${address.port}`;
    const channel = await createRequesterCurrentnessSocketHarness();
    const token = 'tracked-read-held-fixture';
    const holder = acquireRequesterAccountEncryptionCurrentness({ accountId: 'account', token, serverBaseUrl: base });
    const count = (url: string) => requests.filter(value => value === url).length;
    const tracked: TrackedSession = { trackingKey: legacyPidSessionTrackingKey(321), pid: 321, startedBy: 'daemon', happySessionId: sessionId };
    const run = (usage?: 'read') => withTrackedSessionRpc({ tracked, credentials: { token, encryption: null },
      custodianAccountId: 'account', serverId: 'home', machineId: 'machine', serverHttpBaseUrl: base,
      isTrackedCurrent: () => true, ...(usage ? { usage } : {}) },
    async (_callRpc, access) => ({ mode: access.accountEncryptionMode, sessionId: access.rawSession.id }));
    try {
      await runWithServerHttpBaseUrl(base, async () => { await holder.read(); });
      const witnessesBefore = count('/v1/account/encryption/currentness');
      for (let index = 0; index < 3; index += 1) {
        await expect(run('read')).resolves.toEqual({ mode: 'plain', sessionId });
      }
      expect(count('/v1/account/encryption/currentness') - witnessesBefore).toBe(0);
      expect(count(`/v2/sessions/${sessionId}`)).toBe(3);
      await expect(run()).resolves.toEqual({ mode: 'plain', sessionId });
      expect(count('/v1/account/encryption/currentness') - witnessesBefore).toBe(1);
    } finally {
      await holder.dispose();
      await channel.close();
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
  });
});
