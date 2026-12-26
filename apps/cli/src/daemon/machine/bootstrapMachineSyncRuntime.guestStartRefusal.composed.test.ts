import axios from 'axios';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PendingSessionActivationHintNotification } from '@/api/apiMachine';
import { configuration, reloadConfiguration } from '@/configuration';
import { readOrCreateInstallationIdentitySync } from '@/daemon/identity/store';
import { removeSessionMarker, writeSessionMarker } from '@/daemon/sessionRegistry';
import type { RequesterSessionCredentialBindingsResult } from '@/daemon/sessionEncryption/requesterSessionCredentials';
import { legacyPidSessionTrackingKey } from '@/daemon/sessions/sessionTrackingKey';
import { computeDaemonSpawnRequestKey, createSpawnRequestCoalescer, type SessionLaunchActivity } from '@/daemon/spawn/spawnRequestCoalescer';
import { createCliRegistryHostV1 } from '@/registries/createCliRegistryHost';
import { createApiMachineTransportFixture } from '@/testkit/apiMachineTransport';
import { createAccountEncryptionCurrentnessFixture, createSessionListResponseFixture, createSessionRecordFixture } from '@/testkit/backends/sessionFixtures';
import { bootstrapMachineSyncRuntime, retireMachineSyncRuntimeAttempt, type BootstrapMachineSyncRuntimeParams } from './bootstrapMachineSyncRuntime';

/** Runs right after this computer looked for a file; the file system itself is real. */
let afterStat: ((path: string) => Promise<void>) | undefined;
let keptSessionReads = 0;
vi.mock('node:fs/promises', async importOriginal => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  const stat: typeof actual.stat = (async (...input: Parameters<typeof actual.stat>) => {
    try { return await actual.stat(...input); } finally { await afterStat?.(String(input[0])); }
  }) as typeof actual.stat;
  const readFile: typeof actual.readFile = ((...input: Parameters<typeof actual.readFile>) => {
    if (/daemon-(?:scoped-)?sessions/u.test(String(input[0]))) keptSessionReads += 1;
    return actual.readFile(...input);
  }) as typeof actual.readFile;
  return { ...actual, stat, readFile, default: { ...actual, stat, readFile } };
});

type MachineClient = NonNullable<Awaited<ReturnType<BootstrapMachineSyncRuntimeParams['createConnectedApiMachine']>>>;

/** The Home's socket is the replaced boundary; what this computer keeps is read from its real files. */
describe('a computer that keeps no start of a guest Session says so to the Home', () => {
  const machineId = 'machine';
  const sessionId = 'c123456789012345678901234';
  const start = { sessionId, requestId: 'waiting-message', requestedAt: 5, accountId: 'guest' };
  const report = { sessionId, requestId: 'waiting-message', requestedAt: 5 };
  const previousHome = process.env.HAPPIER_HOME_DIR;
  let root: string;
  let retire: (() => Promise<void>) | undefined;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'happier-guest-start-refusal-'));
    process.env.HAPPIER_HOME_DIR = root;
    reloadConfiguration();
    vi.spyOn(axios, 'get').mockImplementation(async url => ({ status: 200,
      data: url.includes('/v1/account/encryption/currentness') ? createAccountEncryptionCurrentnessFixture({ mode: 'plain' })
        : url.includes('/v2/sessions') ? createSessionListResponseFixture([]) : {} }));
    vi.spyOn(axios, 'post').mockImplementation(async url => ({ status: 200,
      data: url.includes('/v2/follows/pending-receivers') ? { ok: true, v: 1, sessionIds: [] } : {} }));
  });

  afterEach(async () => {
    await retire?.();
    retire = undefined;
    afterStat = undefined;
    vi.restoreAllMocks();
    if (previousHome === undefined) delete process.env.HAPPIER_HOME_DIR; else process.env.HAPPIER_HOME_DIR = previousHome;
    reloadConfiguration();
    await rm(root, { recursive: true, force: true });
  });

  async function computer(options: Readonly<{
    custody?: () => RequesterSessionCredentialBindingsResult;
    handOvers?: () => unknown[];
    onWaitingStartsRead?: () => void;
    launches?: SessionLaunchActivity;
    resolveSignIn?: BootstrapMachineSyncRuntimeParams['resolveRequesterSessionRuntimeContext'];
    reopen?: BootstrapMachineSyncRuntimeParams['spawnSessionForInternalResume'];
  }> = {}) {
    const refused: unknown[] = [];
    let onConnect: (() => void | Promise<void>) | undefined;
    let onHint: ((hint: PendingSessionActivationHintNotification) => void | Promise<void>) | undefined;
    const transport = {
      ...createApiMachineTransportFixture(),
      connect: (input: { onConnect?: () => void | Promise<void> }) => { onConnect = input.onConnect; },
      setRPCHandlers: () => ({ restoreSessionAccountUsageLimitRecovery: async () => {} }),
      registerLiveStreamRelayRoutes: () => {},
      listPendingRequesterSessionBootstraps: async () => options.handOvers?.() ?? [],
      listWaitingGuestStarts: async () => { options.onWaitingStartsRead?.(); return [start]; },
      refuseGuestStart: async (input: unknown) => { refused.push(input); return true; },
      onPendingSessionActivationHint: (listener: typeof onHint) => { onHint = listener; return () => {}; },
      waitForStartupAgentIsolation: async () => true,
      updateDaemonState: async () => 'published' as const,
      updateMachineMetadata: async () => 'published' as const,
      requestSessionMessageReplyRecoveryForSession: async () => {},
      emitExternalSessionTranscriptUpdate: () => {}, sendMachineTransferEnvelope: () => {},
      sendMachineLiveStreamRelayEnvelope: () => {},
      getPeerMediationMachineRpcHandlerManager: () => ({ invokeLocal: async () => ({ ok: true }) }),
    };
    const runtime = await bootstrapMachineSyncRuntime({
      cliVersion: 'test', machineId,
      machine: { id: machineId, encryptionMode: 'plain', metadata: null, metadataVersion: 0, daemonState: null, daemonStateVersion: 0 },
      credentials: { token: `e30.${Buffer.from(JSON.stringify({ sub: 'owner' })).toString('base64url')}.signature`, encryption: null },
      preferredHost: 'host.local', happyHomeDir: root, happyLibDir: root, filesystemAccessPolicy: { kind: 'osUser' },
      takeoverRequested: false, isShuttingDown: () => false,
      createConnectedApiMachine: () => transport as unknown as MachineClient,
      attachTransferRuntimeStatePublisher: async () => {}, startAutomationWorkerForMachine: () => null,
      startMemoryWorkerForMachine: async () => null, startVoiceInferenceWorkerForMachine: async () => null,
      spawnSession: async () => { throw new Error('Nothing may start'); },
      spawnSessionForInternalResume: options.reopen ?? (async () => ({ type: 'error', errorCode: 'UNEXPECTED', errorMessage: 'not here' })),
      ...(options.launches ? { sessionLaunchActivity: options.launches } : {}),
      stopSession: async () => ({ status: 'stopped' }), isSessionAlreadyRunning: async () => false,
      requesterServerId: configuration.activeServerId,
      resolveCurrentMachineExecutionOriginContext: async () => ({ serverIdentityId: 'home', machineId }),
      readRequesterSessionCredentialBindings: async () => options.custody?.() ?? { status: 'ready', bindings: [] },
      resolveRequesterSessionRuntimeContext: options.resolveSignIn ?? (async () => null),
      releaseRequesterSessionRuntimeContext: async () => {},
      loadLocalSessionMetadataForHandoff: async () => null, beforeShutdown: async () => {}, requestShutdown: () => {},
      directPeerServerLifecycle: null, directTransferRegistryHost: createCliRegistryHostV1(),
      connectedServiceRefreshLoopHandle: null, connectedServiceQuotasLoopHandle: null, daemonServerWorkScheduler: {} as never,
    });
    retire = () => retireMachineSyncRuntimeAttempt(runtime);
    return { refused,
      reconnect: async () => { await onConnect!(); },
      hint: async (accountId = 'guest') => { await onHint!({ sessionId, requestId: start.requestId, requestedAt: start.requestedAt,
        pendingVersion: 1, source: 'live', target: { homeId: 'home', accountId, sessionId, machineId,
          installationId: readOrCreateInstallationIdentitySync().installationId } }); } };
  }

  /** Without a signed start the marker is the one of a Session with another owner, such as a Review. */
  async function keepStart(signed = true, keptSessionId = sessionId, pid = 12_351) {
    const { installationId } = readOrCreateInstallationIdentitySync();
    const trackingKey = legacyPidSessionTrackingKey(pid);
    await writeSessionMarker({ trackingKey, pid, processStartTimeMs: 1, happySessionId: keptSessionId,
      respawn: { version: 1, directory: '/stored/folder', permissionMode: 'read-only' },
      scopedSessionRequester: { homeServerIdentityId: 'home',
        attribution: { serverId: 'home', accountId: 'guest', machineId, installationId }, sessionKeyDigest: 'c'.repeat(64), picks: {},
        ...(signed ? { start: { v: 1, token: 'signed-start', binding: {
          actionId: 'session.spawn_new', authentication: { kind: 'account', tokenEpoch: 1 }, accountEncryptionMode: 'plain',
          accountId: 'guest', custodianAccountId: 'owner', serverIdentityId: 'home', machineId, installationId,
          requestId: 'start', requestEnvelopeDigest: 'a'.repeat(43), restrictedTarget: true, target: { kind: 'machine', machineId } } } } : {}) } });
    return trackingKey;
  }

  it('after it was away, and at once when the message arrives while it is connected', async () => {
    const f = await computer();
    await f.reconnect();
    expect(f.refused).toEqual([report]);
    await f.hint();
    expect(f.refused).toEqual([report, report]);
    // The owner's own Session has no such record; that says nothing about it.
    await f.hint('owner');
    expect(f.refused).toHaveLength(2);
  });

  it('says nothing while it keeps a start, a sign-in or a waiting hand-over of that guest', async () => {
    const trackingKey = await keepStart();
    let held: 'start' | 'sign-in' | 'hand-over' = 'start';
    const f = await computer({
      custody: () => ({ status: 'ready', bindings: held === 'sign-in' ? [{ sessionId, attribution: {
        serverId: configuration.activeServerId, accountId: 'guest', machineId, installationId: 'installation' } }] : [] }),
      handOvers: () => held === 'hand-over' ? [{ target: { homeId: 'home', accountId: 'guest', sessionId, machineId, installationId: 'installation' },
        requestId: start.requestId, requesterBootstrap: { kind: 'sealed' } }] : [] });
    const askBoth = async () => { await f.reconnect(); await f.hint(); };
    await askBoth();
    await removeSessionMarker(trackingKey);
    await askBoth();
    await rm(join(root, 'tmp'), { recursive: true, force: true });
    held = 'sign-in';
    await askBoth();
    held = 'hand-over';
    await askBoth();
    expect(f.refused).toEqual([]);
  });

  it.each([
    { label: 'reopened from its kept start and reports no failed start', kept: true, opens: true, failed: [] },
    { label: 'refused once, for the reason its reopening gave', kept: true, opens: false, failed: ['spawn-rejected'] },
    { label: 'started with the sign-in when no start is kept', kept: false, opens: true, failed: ['identity-unavailable'] },
  ])('after a full stop, a guest Session that also left a sign-in is $label', async ({ kept, opens, failed }) => {
    const { installationId } = readOrCreateInstallationIdentitySync();
    if (kept) await removeSessionMarker(await keepStart());
    const attribution = { serverId: configuration.activeServerId, accountId: 'guest', machineId, installationId };
    const session = createSessionRecordFixture({ id: sessionId, encryptionMode: 'plain', metadataLayoutVersion: 1, share: null,
      ownerMetadata: { t: 'plain', v: { v: 1 } }, pendingActivationAuthorization: { status: 'waiting', requestId: start.requestId,
        requestedAt: start.requestedAt, admittedTarget: { homeId: 'home', accountId: 'guest', sessionId, machineId, installationId } } });
    const read = vi.mocked(axios.get).getMockImplementation()!;
    vi.mocked(axios.get).mockImplementation(async (url, ...rest) => url.includes(`/v2/sessions/${sessionId}`)
      ? { status: 200, data: { session, accessKey: { machineEnvelope: null }, restrictedRuntimeAdmission: { v: 1 } } } : await read(url, ...rest));
    const reported: unknown[] = [];
    const write = vi.mocked(axios.post).getMockImplementation()!;
    vi.mocked(axios.post).mockImplementation(async (url, body, config) => {
      if (!url.includes('/pending/activation/fail')) return await write(url, body, config);
      reported.push(JSON.parse(config!.params.failureDetails).reason);
      return { status: 200, data: { ok: true, didFail: true } };
    });
    const reopened: unknown[] = [];
    const f = await computer({
      custody: () => ({ status: 'ready', bindings: [{ sessionId, attribution }] }),
      // The sealed Session can't be read with the sign-in alone, which its owner reports as a refused start.
      resolveSignIn: async (_sessionId, _attribution, _signal, refuse) => {
        await refuse?.({ sessionId, attribution, credentials: { token: 'guest-sign-in', encryption: null }, serverHttpBaseUrl: 'http://home.test' });
        return null;
      },
      reopen: async options => {
        reopened.push(options.scopedSessionReopen?.sessionId);
        return opens ? { type: 'success', sessionId } : { type: 'error', errorCode: 'SPAWN_VALIDATION_FAILED', errorMessage: 'refused' };
      } });
    await f.reconnect();
    expect(reopened).toEqual(kept ? [sessionId] : []);
    expect(reported).toEqual(failed);
  });

  it('reads what it keeps of stopped Sessions as often for many sign-ins as for one', async () => {
    const sessionIds = Array.from({ length: 8 }, (_, index) => `c12345678901234567890123${index}`);
    for (const [index, id] of sessionIds.entries()) await removeSessionMarker(await keepStart(true, id, 12_351 + index));
    const { installationId } = readOrCreateInstallationIdentitySync();
    const attribution = { serverId: configuration.activeServerId, accountId: 'guest', machineId, installationId };
    const read = vi.mocked(axios.get).getMockImplementation()!;
    vi.mocked(axios.get).mockImplementation(async (url, ...rest) => {
      const id = sessionIds.find(candidate => url.includes(`/v2/sessions/${candidate}`));
      return id ? { status: 200, data: { session: createSessionRecordFixture({ id, encryptionMode: 'plain', metadataLayoutVersion: 1, share: null,
        ownerMetadata: { t: 'plain', v: { v: 1 } } }), accessKey: { machineEnvelope: null }, restrictedRuntimeAdmission: { v: 1 } } } : await read(url, ...rest);
    });
    let signedIn: string[] = [];
    const f = await computer({ custody: () => ({ status: 'ready', bindings: signedIn.map(id => ({ sessionId: id, attribution })) }) });
    const readsWith = async (ids: string[]) => {
      signedIn = ids;
      keptSessionReads = 0;
      await f.reconnect();
      return keptSessionReads;
    };
    const one = await readsWith(sessionIds.slice(0, 1));
    expect(one).toBeGreaterThanOrEqual(sessionIds.length);
    expect(await readsWith(sessionIds)).toBe(one);
  });

  it('says nothing while a waiting hand-over becomes a sign-in here', async () => {
    let place: 'other' | 'hand-over' | 'sign-in' = 'other';
    // The start that runs beside this check moves the sign-in after whichever read comes first.
    const read = <T,>(answer: () => T): T => { const result = answer(); if (place === 'hand-over') place = 'sign-in'; return result; };
    const f = await computer({
      onWaitingStartsRead: () => { place = 'hand-over'; },
      custody: () => read(() => ({ status: 'ready', bindings: place === 'sign-in' ? [{ sessionId, attribution: {
        serverId: configuration.activeServerId, accountId: 'guest', machineId, installationId: 'installation' } }] : [] })),
      handOvers: () => read(() => place === 'hand-over' ? [{ target: { homeId: 'home', accountId: 'guest', sessionId, machineId, installationId: 'installation' },
        requestId: start.requestId, requesterBootstrap: { kind: 'sealed' } }] : []) });
    await f.reconnect();
    expect(f.refused).toEqual([]);
  });

  it.each([{ starts: true, refusals: [] }, { starts: false, refusals: [report] }])(
    'waits for a message being sent to the Session here, whose send starts it: $starts', async ({ starts, refusals }) => {
      const launches = createSpawnRequestCoalescer();
      let signedIn = false;
      const f = await computer({ launches, custody: () => ({ status: 'ready', bindings: signedIn ? [{ sessionId, attribution: {
        serverId: configuration.activeServerId, accountId: 'guest', machineId, installationId: 'installation' } }] : [] }) });
      let finish!: () => void;
      const sending = launches.runMessageSend(sessionId, () => new Promise<void>(resolve => { finish = resolve; }));
      // The Home stored the message and asks for the start before the send goes on to start the Session itself.
      const hinted = f.hint();
      await launches.runMessageSend('another-session', async () => {});
      await new Promise(resolve => setTimeout(resolve, 200));
      signedIn = starts;
      finish();
      await Promise.all([sending, hinted]);
      expect(f.refused).toEqual(refusals);
    });

  it('waits for an existing Session launch before reporting that nothing is kept', async () => {
    const launches = createSpawnRequestCoalescer();
    let signedIn = false;
    const f = await computer({ launches, custody: () => ({ status: 'ready', bindings: signedIn ? [{ sessionId, attribution: {
      serverId: configuration.activeServerId, accountId: 'guest', machineId, installationId: 'installation' } }] : [] }) });
    let finish!: () => void;
    const launch = launches.run(computeDaemonSpawnRequestKey({ directory: root, existingSessionId: sessionId }), async () => {
      await new Promise<void>(resolve => { finish = resolve; });
      signedIn = true;
      return { type: 'success', sessionId };
    });
    const hinted = f.hint();
    await new Promise(resolve => setTimeout(resolve, 200));
    finish();
    await Promise.all([launch, hinted]);
    expect(f.refused).toEqual([]);
  });

  it('says nothing while the runner of a Session is ending', async () => {
    const trackingKey = await keepStart();
    const f = await computer();
    // The stop completes between the look for the record and the look for the runner.
    afterStat = async path => {
      if (!/daemon-scoped-sessions/u.test(path)) return;
      afterStat = undefined;
      await removeSessionMarker(trackingKey);
    };
    await f.reconnect();
    expect(afterStat).toBeUndefined();
    expect(f.refused).toEqual([]);
  });

  it('says nothing while a runner without a kept start has only just gone', async () => {
    const trackingKey = await keepStart(false);
    const f = await computer();
    await f.reconnect();
    await f.hint();
    expect(f.refused).toEqual([]);
    await removeSessionMarker(trackingKey);
    await f.reconnect();
    expect(f.refused).toEqual([report]);
  });

  it('says nothing after a failed read', async () => {
    let failing: 'record' | 'marker' | 'custody' | 'unreadable custody' | 'hand-over' | null = 'record';
    const f = await computer({
      custody: () => failing === 'custody' ? { status: 'unavailable', reason: 'requester_session_custody_unavailable' }
        : { status: 'ready', bindings: [], ...(failing === 'unreadable custody'
          ? { unreadable: [{ sessionId, reason: 'requester_session_custody_unavailable' as const }] } : {}) },
      handOvers: () => { if (failing === 'hand-over') throw new Error('Machine socket is unavailable'); return []; } });
    const askBoth = async () => { await f.reconnect(); await f.hint(); };
    const trackingKey = await keepStart();
    const marker = (await readdir(root, { recursive: true })).find(name => name.endsWith(`${trackingKey}.json`))!;
    await removeSessionMarker(trackingKey);
    const record = (await readdir(root, { recursive: true })).find(name => /daemon-scoped-sessions[^/\\]*[/\\].+\.json$/u.test(name))!;
    await writeFile(join(root, record), '{ broken');
    await askBoth();
    await rm(join(root, record));
    failing = 'marker';
    await writeFile(join(root, marker), '{ broken');
    // Other recovery at a reconnect stops at such a marker as well.
    await f.reconnect().catch(() => {});
    await f.hint();
    await rm(join(root, marker));
    for (failing of ['custody', 'unreadable custody', 'hand-over'] as const) await askBoth();
    expect(f.refused).toEqual([]);
    failing = null;
    await f.reconnect();
    expect(f.refused).toEqual([report]);
  });
});
