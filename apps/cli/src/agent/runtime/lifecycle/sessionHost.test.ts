import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { EventEmitter, once } from 'node:events';
import { captureProcessBirthWitness } from '@/daemon/processIdentity';
import { rm } from 'node:fs/promises';
import axios from 'axios';

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

// Isolated Happier home: the host publishes its endpoint descriptor under the active server directory.
const testHome = vi.hoisted(() => {
  const home = `${process.env.TMPDIR ?? '/tmp'}/happier-session-host-${process.pid}-${Date.now()}`;
  process.env.HAPPIER_HOME_DIR = home;
  return home;
});

import { runBackendSessionCliCommand } from '@/cli/runBackendSessionCliCommand';

import { addLocalSessionHostSession, endLocalSessionHostSession, publishLocalSessionHostAccountCurrentness, publishLocalSessionHostHomeFeatures, type SessionHostDeliveryPresenceFrame } from '@/session/transport/rpc/localSessionRpcChannel';
import { FeaturesResponseSchema, PluginAgentContributionV2Schema } from '@happier-dev/protocol';
import { configuration } from '@/configuration';
import { createRunnerAgentSessionBootstrapAuthorization } from '@/daemon/agentRuntime/sessionBridgeAuthorization';
import { claimSessionRunnerOwnership, withSessionRunnerOwnership } from '@/daemon/sessionRunnerLock';
import { isSessionRunnerActive } from '@/daemon/sessions/isSessionRunnerActive';
import { HAPPIER_AGENT_RUNTIME_RUNNER_BOOTSTRAP_FILE_ENV_KEY } from '@/agent/runtime/session/process/agentRuntimeRunnerEnvironment';
import { readRunnerAgentSessionBootstrap } from '@/agent/runtime/session/process/runnerAgentSessionBootstrap';
import { PLUGIN_MANIFEST as codexManifest } from '../../../../../../packages/plugins/codex/src/manifest';
import { reportSessionRunnerFailure } from '@/cli/resolveSessionRunnerFailureExitCode';
import { logger } from '@/ui/logger';
import { MessageQueue2 } from '@/agent/runtime/modeMessageQueue';
import { createSessionProviderInputConsumer } from '@/agent/runtime/session/input/sessionProviderInputConsumer';
import { endSessionCommand } from './runnerTerminationHandlers';

import { bindHostedSessionActiveRuns, bindHostedSessionLiveWork, onHostedSessionHandover, readHostedSessionScope } from './hostedSessionScope';
import { bindHostedSessionStop, registerRunnerTerminationHandlers } from './runnerTerminationHandlers';
import { startSessionHost, type SessionHost } from './sessionHost';
import { createSessionHostAccountCurrentness } from './sessionHostAccountCurrentness';
import { createSessionHostCredentialHold } from './sessionHostCredentialHold';
import { createSessionHostHomeFeatures, readSessionHostHomeFeatures } from '@/features/sessionHostHomeFeatures';
import { acquireRequesterAccountEncryptionCurrentness, readAccountEncryptionCurrentnessForRead, readObservedAccountEncryptionCurrentnessWitness } from '@/api/client/accountEncryptionCurrentnessObservation';
import { readAccountSessionDeliveryMutedScopes } from '@/api/sessionDeliveryMuteTransport';
import { resolveServerHttpBaseUrl, runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { Expo } from 'expo-server-sdk';
import { PushNotificationClient } from '@/api/pushNotifications';
import { createAccountRunFollowRoutes } from '@/agent/runtime/session/follow/accountRunFollowRoutes';
import { dispatchActivityNotificationAsync } from '@/notifications/activity/dispatchActivityNotification';
import { readAccountDeliveryPresence } from '@/notifications/activity/accountDeliveryPresence';
import { holdSessionNotificationFacts } from '@/notifications/activity/heldSessionNotificationFacts';
import { resolveAccountSettingsScopeKey } from '@/settings/accountSettings/accountSettingsScopeKey';
import { getActiveAccountSettingsSnapshot, resetActiveAccountSettingsSnapshotForTests,
  setActiveAccountSettingsSnapshot } from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import { readAccountE2eeCustody, writeAccountE2eeCustodyForServerId, writeCredentialsLegacy, writeCredentialsTokenOnly } from '@/persistence';
import { createSessionNotificationContextFixture } from '@/testkit/backends/sessionFixtures';
import { createRequesterCurrentnessSocketHarness } from '@/testkit/backends/requesterCurrentnessSocketHarness';
import { createRequesterAccountSettingsPublication } from '@/settings/accountSettings/requesterAccountSettingsPublication';
import { createInvocationSavedSecretOperationContextV1 } from '@/settings/secrets/savedSecretOperationContext';
import { subscribeProtectedSessionLiveSettings, type ProtectedSessionLiveSettings } from './sessionHostRequesterSettings';
import { accountSettingsParse } from '@happier-dev/protocol/account/settings/accountSettings';
import type { AccountEncryptionCurrentnessResponse } from '@happier-dev/protocol/account/encryptionMode';

type Deferred = { promise: Promise<void>; resolve: () => void };
function deferred(): Deferred {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

/** The settled value within `ms`, or 'pending'. */
async function settledWithin<T>(promise: Promise<T>, ms = 1_000): Promise<T | 'pending'> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const pending = new Promise<'pending'>((resolve) => { timer = setTimeout(() => resolve('pending'), ms); });
  try {
    return await Promise.race([promise, pending]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Two Sessions in one session host. The OS process is the boundary: a fake process emitter carries
 * signals/fatal events and a spied exit; the host, the Session scopes, the termination owner and
 * the real runner command run unchanged.
 */
describe('session host', () => {
  const processExit = vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
    throw new Error(`process.exit(${code}) called by a hosted Session`);
  }) as typeof process.exit);
  let hostProcess: EventEmitter;
  let hostExit: ReturnType<typeof vi.fn<(code: number) => void>>;
  let host: SessionHost | null = null;

  async function startHost(
    runSessionCommand: Parameters<typeof startSessionHost>[0]['runSessionCommand'],
    trustedCallerPid = process.pid,
    preloadSessionRunner?: () => Promise<unknown>,
    holdAccountCurrentness?: Parameters<typeof startSessionHost>[0]['holdAccountCurrentness'],
    holdHomeFeatures?: Parameters<typeof startSessionHost>[0]['holdHomeFeatures'],
  ): Promise<SessionHost> {
    const own = await captureProcessBirthWitness(process.pid);
    hostProcess = new EventEmitter();
    hostExit = vi.fn<(code: number) => void>();
    host = await startSessionHost({
      runSessionCommand,
      preloadSessionRunner,
      holdAccountCurrentness,
      holdHomeFeatures,
      readTrustedCaller: async () => own && { ...own, pid: trustedCallerPid },
      process: hostProcess,
      exit: hostExit,
    });
    return host;
  }

  /** A Session whose runtime registered with the termination owner and is in the middle of a turn. */
  function sessionInTurn(turn: Deferred): () => Promise<void> {
    return async () => {
      const termination = registerRunnerTerminationHandlers({ process: hostProcess, exit: hostExit, onTerminate: () => undefined });
      await Promise.race([turn.promise, termination.whenTerminated]);
      termination.dispose();
    };
  }

  // The runner command's failure path loads its reporting module on demand; load it once up front
  // so the assertions below time the Session's end, not a cold module transform.
  beforeAll(async () => { await import('@/cli/resolveSessionRunnerFailureExitCode'); }, 120_000);

  const add = (trackingKey: string) => host!.addSession({ trackingKey, argv: [trackingKey], env: {}, cwd: testHome });

  function observeInspector(available = true) {
    const disconnect = vi.fn();
    const post = vi.fn<(method: string, callback: (error: Error | null) => void) => void>();
    const getBuiltinModule = process.getBuiltinModule;
    const load = vi.spyOn(process, 'getBuiltinModule').mockImplementation(id => {
      if (id !== 'node:inspector' && id !== 'inspector') return getBuiltinModule(id);
      if (!available) return undefined;
      return { Session: class { connect() {} post = post; disconnect = disconnect; } };
    });
    return { load, post, disconnect };
  }

  it('reclaims once when the last admitted Session ends, and admits a warm Add while reclaim is pending', async () => {
    const inspector = observeInspector();
    const turns = { first: deferred(), sibling: deferred(), warm: deferred() };
    const started = deferred();
    await startHost(async argv => {
      if (argv[0] === 'warm') started.resolve();
      await turns[argv[0] as keyof typeof turns].promise;
    });
    const first = addLocalSessionHostSession({ hostPid: process.pid, request: {
      trackingKey: 'first', argv: ['first'], env: {}, cwd: testHome,
    } });
    const sibling = add('sibling');
    try {
      await expect(first.admitted).resolves.toBe(true);
      turns.sibling.resolve();
      await sibling;
      expect(inspector.post).not.toHaveBeenCalled();

      turns.first.resolve();
      await expect(first.ended).resolves.toMatchObject({ exitCode: 0 });
      expect(inspector.post).toHaveBeenCalledExactlyOnceWith('HeapProfiler.collectGarbage', expect.any(Function));

      const warm = addLocalSessionHostSession({ hostPid: process.pid, request: {
        trackingKey: 'warm', argv: ['warm'], env: {}, cwd: testHome,
      } });
      await expect(warm.admitted).resolves.toBe(true);
      await started.promise;
      expect(inspector.disconnect).toHaveBeenCalledOnce();
      expect(inspector.post).toHaveBeenCalledOnce();
      turns.warm.resolve();
      await expect(warm.ended).resolves.toMatchObject({ exitCode: 0 });
      expect(inspector.post).toHaveBeenCalledTimes(2);
      inspector.post.mock.calls[1][1](null);
      expect(inspector.disconnect).toHaveBeenCalledOnce();
      await Promise.resolve();
      expect(inspector.disconnect).toHaveBeenCalledTimes(2);
    } finally {
      for (const turn of Object.values(turns)) turn.resolve();
      inspector.load.mockRestore();
    }
  });

  it('skips reclaim under a hold or pending prestart without retrying when either clears', async () => {
    const inspector = observeInspector();
    inspector.post.mockImplementation((_method, callback) => callback(null));
    const preload = deferred();
    try {
      const running = await startHost(async () => {}, process.pid, () => preload.promise);
      const release = running.hold();
      await add('held');
      expect(inspector.post).not.toHaveBeenCalled();
      release();
      await add('prestarting');
      expect(inspector.post).not.toHaveBeenCalled();

      preload.resolve();
      await new Promise<void>(resolve => setImmediate(resolve));
      expect(inspector.post).not.toHaveBeenCalled();
      await add('available');
      expect(inspector.post).toHaveBeenCalledExactlyOnceWith('HeapProfiler.collectGarbage', expect.any(Function));
    } finally {
      preload.resolve();
      inspector.load.mockRestore();
    }
  });

  it('logs unavailable Inspector only once and keeps admitting Sessions', async () => {
    const inspector = observeInspector(false);
    const warn = vi.spyOn(logger, 'warnLocalFile');
    try {
      await startHost(async () => {});
      await expect(add('first')).resolves.toEqual({ exitCode: 0 });
      await expect(add('next')).resolves.toEqual({ exitCode: 0 });
      expect(warn.mock.calls.filter(([message]) => message === '[session-host] Idle memory reclaim unavailable')).toHaveLength(1);
    } finally {
      warn.mockRestore();
      inspector.load.mockRestore();
    }
  });

  it('ends a Session whose admitted policy is invalid without stranding the host or its healthy sibling', async () => {
    const turn = deferred();
    const running = await startHost(async () => { await turn.promise; });
    const healthy = add('healthy-policy');
    try {
      await expect(Promise.resolve().then(() => running.addSession({
        trackingKey: 'invalid-policy', argv: ['invalid'],
        env: { HAPPIER_ENCRYPTION_REQUIREMENT: 'invalid' }, cwd: testHome,
      }))).resolves.toEqual({ exitCode: 1 });
      expect(await settledWithin(healthy, 50)).toBe('pending');
    } finally {
      turn.resolve();
      await healthy;
    }
    expect(running.watchSession('healthy-policy')).toBeNull();
  });

  it('carries Account revocation through a pending add and leaves another credential running', async () => {
    const allowLateBinding = deferred();
    const holdSibling = deferred();
    const installedReady = deferred();
    const token = 'admitted-fixture-bearer';
    const refusal = { status: 'auth_failed', reasonCode: 'account_access_revoked', statusCode: 401 } as const;
    const failureCause = { code: refusal.reasonCode, phase: 'authentication', failureReason: 'authentication_required',
      httpStatus: 401, retryable: false };
    let reportRefusal: NonNullable<ReturnType<typeof readHostedSessionScope>>['onInstalledAccountAuthRefusal'];
    const host = await startHost(async (argv, _launch, bindInstalledAccountContact) => {
      if (argv[0] === 'sibling') return await holdSibling.promise;
      if (argv[0] === 'pending') {
        await allowLateBinding.promise;
        expect(bindInstalledAccountContact(token)).toBe(false);
        return;
      }
      expect(bindInstalledAccountContact(token)).toBe(true);
      reportRefusal = readHostedSessionScope()?.onInstalledAccountAuthRefusal;
      const termination = registerRunnerTerminationHandlers({ process: hostProcess, exit: hostExit, onTerminate: () => undefined });
      installedReady.resolve();
      await termination.whenTerminated;
    });
    const addAccountSession = (trackingKey: string, credentialEpoch: number) => host.addSession({
      trackingKey, argv: [trackingKey], env: {}, cwd: testHome,
      launch: { account: { accountId: 'fixture-account', credentialEpoch, machineId: 'fixture-machine' } },
    });
    const installed = addAccountSession('installed', 1);
    const pending = addAccountSession('pending', 1);
    const sibling = addAccountSession('sibling', 2);
    try {
      await installedReady.promise;
      expect(reportRefusal).toBeTypeOf('function');
      reportRefusal?.(refusal, 'different-credential');
      expect(host.watchSession('installed')).toBe(installed);
      reportRefusal?.(refusal, token);
      await installed;
      allowLateBinding.resolve();
      expect(await pending).toEqual({ exitCode: 1, failureCause });
      expect(host.watchSession('sibling')).toBe(sibling);
      expect(hostExit).not.toHaveBeenCalled();
    } finally {
      allowLateBinding.resolve();
      holdSibling.resolve();
      await Promise.all([installed, pending, sibling]);
    }
    await expect(host.whenEnded).resolves.toMatchObject({ event: { kind: refusal.reasonCode, statusCode: 401 },
      outcome: { exitCode: 1 } });
    expect(hostExit).toHaveBeenCalledExactlyOnceWith(1);
  });

  it.each(['command', 'background', 'before registration'] as const)('preserves a %s failure cause without ending the sibling Session', async delivery => {
    const failureCause = { code: 'ACCOUNT_SETTINGS_SCOPE_CHANGED', phase: 'client_start' as const,
      failureReason: 'account_changed' as const };
    const turn = deferred();
    const startupStop = vi.fn(async () => {});
    await startHost(async argv => {
      if (argv[0] === 'healthy') return await turn.promise;
      const error = Object.assign(new Error('PRIVATE_BODY'), { failureCause });
      if (delivery === 'command') {
        endSessionCommand(reportSessionRunnerFailure(error));
      } else if (delivery === 'background') {
        const termination = registerRunnerTerminationHandlers({ process: hostProcess, exit: hostExit, onTerminate: () => undefined });
        hostProcess.emit('unhandledRejection', error);
        await termination.whenTerminated;
      } else {
        hostProcess.emit('unhandledRejection', error);
        bindHostedSessionStop(startupStop);
      }
    });
    const healthy = add('healthy');
    const failed = addLocalSessionHostSession({ hostPid: process.pid, request: {
      trackingKey: 'failed-diagnostic', argv: ['failed'], env: {}, cwd: testHome,
    } });
    try {
      expect(await failed.admitted).toBe(true);
      expect(await failed.ended).toMatchObject({ exitCode: 1, failureCause });
      expect(await settledWithin(healthy, 50)).toBe('pending');
      if (delivery === 'before registration') expect(startupStop).toHaveBeenCalledOnce();
    } finally {
      turn.resolve();
      await healthy;
    }
  });

  afterEach(async () => {
    processExit.mockClear();
    if (host) {
      hostProcess.emit('SIGTERM');
      await host.whenEnded;
    }
    vi.useRealTimers();
    host = null;
  });
  afterAll(async () => {
    processExit.mockRestore();
    await rm(testHome, { recursive: true, force: true });
  });

  it('borrows the admitted daemon Account witness and delivery mutes until the daemon connection ends', async () => {
    const held = createSessionHostAccountCurrentness();
    const account = { accountId: 'account-a', credentialEpoch: 0 };
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const token = `${encode({ alg: 'none' })}.${encode({ sub: account.accountId, tokenEpoch: 0 })}.sig`;
    const credentials = { token, encryption: null };
    const initial: AccountEncryptionCurrentnessResponse = {
      mode: 'plain', version: 1, updatedAt: 1, signingKeyFingerprint: null, contentKeyFingerprint: null,
    };
    let getCount = 0;
    let muteRequests = 0;
    const storedScopes = [{ kind: 'sender_session' as const, sessionId: 'muted-session' }];
    const emptyPresence = { workflowReceivers: false, personalSources: false,
      pushTokens: false, emptyNotificationChannelCatalogRevision: null, muteScopes: [] };
    const home = createServer((request, response) => {
      response.setHeader('content-type', 'application/json');
      if (request.url === '/v2/account/session-delivery-mutes') {
        muteRequests++;
        response.end(JSON.stringify({ scopes: storedScopes }));
        return;
      }
      getCount++;
      response.end(JSON.stringify({ ...initial, version: 9 }));
    });
    home.listen(0, '127.0.0.1');
    await once(home, 'listening');
    const address = home.address();
    if (!address || typeof address === 'string') throw new Error('Missing fixture Home');
    const origin = `http://127.0.0.1:${address.port}`;
    const retired = deferred();
    await startHost(async () => {}, process.pid, undefined, (scope, signal) => {
      signal.addEventListener('abort', retired.resolve, { once: true });
      return held.hold(scope, signal);
    });
    let update: ((witness: AccountEncryptionCurrentnessResponse | null) => void) | undefined;
    let updatePresence: ((frame: SessionHostDeliveryPresenceFrame) => void) | undefined;
    const connection = publishLocalSessionHostAccountCurrentness({
      hostPid: process.pid,
      scope: { ...account, serverId: configuration.activeServerId },
      subscribe(listener) {
        update = listener;
        listener(initial);
        return () => { update = undefined; };
      },
      subscribeDeliveryPresence(listener) {
        updatePresence = listener;
        listener({ presence: emptyPresence });
        return () => { updatePresence = undefined; };
      },
    });
    try {
      await expect(connection.admitted).resolves.toBe(true);
      await runWithServerHttpBaseUrl(origin, async () => {
        expect(held.attach({ ...account, credentialEpoch: 1 }, credentials)).toBeUndefined();
        const release = held.attach(account, credentials);
        expect(release).toBeTypeOf('function');
        try {
          const read = () => readAccountEncryptionCurrentnessForRead({ token, credentials });
          await expect(read()).resolves.toMatchObject({ version: 1 });
          await expect(read()).resolves.toMatchObject({ version: 1 });
          expect(getCount).toBe(0);
          const readMutes = () => readAccountSessionDeliveryMutedScopes({ token, accountId: account.accountId,
            serverHttpBaseUrl: origin });
          await expect(readMutes()).resolves.toEqual([]);
          expect(muteRequests).toBe(0);
          updatePresence?.({ presence: { ...emptyPresence, muteScopes: storedScopes } });
          await expect.poll(readMutes).toEqual(storedScopes);
          expect(muteRequests).toBe(0);
          const refresh = readObservedAccountEncryptionCurrentnessWitness({ serverBaseUrl: origin, token }, { refresh: true });
          void refresh?.catch(() => {});
          expect(refresh).toBeNull();
          update?.(null);
          await expect.poll(() => read().then(value => value.version)).toBe(9);
          update?.({ ...initial, version: 2 });
          await expect.poll(() => read().then(value => value.version)).toBe(2);

          connection.release();
          await retired.promise;
          await expect(read()).resolves.toMatchObject({ version: 9 });
          expect(getCount).toBeGreaterThan(1);
          await expect(readMutes()).resolves.toEqual(storedScopes);
          expect(muteRequests).toBe(1);
        } finally {
          release?.();
        }
      });
    } finally {
      connection.release();
      const closed = once(home, 'close');
      home.close();
      await closed;
    }
  });

  it('uses the successor daemon’s installed custody for a new Add on a warm host', async () => {
    const currentness = createSessionHostAccountCurrentness();
    const hold = createSessionHostCredentialHold(currentness.installedCredentialIdentity);
    const account = { accountId: 'account-mode-switch', credentialEpoch: 0, machineId: 'machine-1' };
    const scope = { accountId: account.accountId, credentialEpoch: account.credentialEpoch, serverId: configuration.activeServerId };
    const token = `e30.${Buffer.from(JSON.stringify({ sub: account.accountId, tokenEpoch: 0, session: 'terminal-sign-in' })).toString('base64url')}.signature`;
    const encrypted = {
      mode: 'e2ee', version: 1, updatedAt: 1, signingKeyFingerprint: 'signer', contentKeyFingerprint: 'content',
    } as const;
    const plain = { mode: 'plain', version: 2, updatedAt: 2, signingKeyFingerprint: null, contentKeyFingerprint: null } as const;
    const firstStarted = deferred();
    const finishFirst = deferred();
    const results = new Map<string, { custody: ReturnType<typeof readAccountE2eeCustody>; mode: 'e2ee' | 'plain' | undefined }>();
    await writeCredentialsLegacy({ token, secret: new Uint8Array(32).fill(7) });
    await startHost(async ([key], { account: admitted }) => {
      if (!admitted) throw new Error('Missing installed Account admission');
      const credentials = await hold.resolve(admitted);
      const release = currentness.attach(admitted, credentials);
      try {
        const witness = await readObservedAccountEncryptionCurrentnessWitness({ token, serverBaseUrl: resolveServerHttpBaseUrl() });
        results.set(key, { custody: readAccountE2eeCustody(credentials), mode: witness?.mode });
      } finally {
        if (key === 'before-switch') {
          firstStarted.resolve();
          await finishFirst.promise;
        }
        release?.();
      }
    }, process.pid, undefined, currentness.hold);
    const connect = (witness: AccountEncryptionCurrentnessResponse) => publishLocalSessionHostAccountCurrentness({
      hostPid: process.pid, scope,
      subscribe(listener) { listener(witness); return () => {}; },
    });
    const addInstalled = (key: string) => addLocalSessionHostSession({ hostPid: process.pid, request: {
      argv: [key], cwd: testHome, env: {}, trackingKey: key, launch: { account },
    } });
    const initial = connect(encrypted);
    let successor: ReturnType<typeof connect> | undefined;
    let first: ReturnType<typeof addInstalled> | undefined;
    try {
      await expect(initial.admitted).resolves.toBe(true);
      first = addInstalled('before-switch');
      await expect(first.admitted).resolves.toBe(true);
      await Promise.race([firstStarted.promise, first.ended]);
      expect(results.get('before-switch')).toEqual({ custody: 'active', mode: 'e2ee' });

      expect(await writeAccountE2eeCustodyForServerId(scope.serverId, token, 'historical')).toBe(true);
      successor = connect(plain);
      await expect(successor.admitted).resolves.toBe(true);
      initial.release();
      const next = addInstalled('after-switch');
      await expect(next.admitted).resolves.toBe(true);
      await expect(next.ended).resolves.toMatchObject({ exitCode: 0 });
      expect(results.get('after-switch')).toEqual({ custody: 'historical', mode: 'plain' });
    } finally {
      finishFirst.resolve();
      initial.release();
      successor?.release();
      await first?.ended;
    }
  });

  it('keeps plain reply delivery reads at zero only while the daemon owns empty presence', async () => {
    const hostAccount = createSessionHostAccountCurrentness();
    const account = { accountId: 'reply-account', credentialEpoch: 0 };
    const token = `e30.${Buffer.from(JSON.stringify({ sub: account.accountId, tokenEpoch: 0, session: 'terminal-sign-in' })).toString('base64url')}.signature`;
    const credentials = { token, encryption: null };
    const sessionId = 'c1234567890123456789012345';
    const source = { kind: 'workflow_run', runId: 'reply-workflow' } as const;
    const follower = { destinationSessionId: sessionId, relation: 'follower', attachedAt: 1,
      policy: { preset: 'everything' }, expectedRevision: 2 };
    const witness = { mode: 'plain', version: 1, settingsVersion: 1, updatedAt: 1,
      signingKeyFingerprint: null, contentKeyFingerprint: null } as const;
    const channel = { v: 1, kind: 'expo_push', id: 'push', enabled: true, topics: {} };
    const registration = { id: 'device', token: 'ExpoPushToken[reply-device]', createdAt: 1, updatedAt: 1 };
    const empty = { workflowReceivers: false, personalSources: false, pushTokens: false,
      emptyNotificationChannelCatalogRevision: 1, muteScopes: [] };
    const paths = {
      mutes: '/v2/account/session-delivery-mutes', catalog: '/v1/account/entity-rows/notification-channels',
      tokens: '/v1/push-tokens', routes: '/v2/follows/sources/run-occurrence-routes',
    };
    const requests: string[] = [];
    let destination = false;
    let following = false;
    const home = createServer((request, response) => {
      const path = new URL(request.url!, 'http://home.test').pathname;
      if (Object.values(paths).includes(path)) requests.push(path);
      response.setHeader('content-type', 'application/json');
      request.resume();
      if (path === paths.mutes) response.end(JSON.stringify({ scopes: [] }));
      else if (path === paths.catalog) response.end(JSON.stringify(destination
        ? { status: 'present', revision: 2, content: { t: 'plain', v: { v: 1, channels: [channel] } } }
        : { status: 'deleted', revision: 1 }));
      else if (path === paths.tokens) response.end(JSON.stringify({ tokens: destination ? [registration] : [] }));
      else if (path === paths.routes) response.end(JSON.stringify(following
        ? { ok: true, v: 1, original: { source, revision: 2 }, event: { kind: 'finished' }, routes: [follower] }
        : { ok: false, v: 1, error: 'source_unavailable' }));
      else if (path === '/v1/account/encryption/currentness') response.end(JSON.stringify(witness));
      else {
        response.statusCode = 404;
        response.end('{}');
      }
    });
    home.listen(0, '127.0.0.1');
    await once(home, 'listening');
    const address = home.address();
    if (!address || typeof address === 'string') throw new Error('Missing fixture Home');
    const origin = `http://127.0.0.1:${address.port}`;
    const retired = deferred();
    await startHost(async () => {}, process.pid, undefined, (scope, signal) => {
      signal.addEventListener('abort', retired.resolve, { once: true });
      return hostAccount.hold(scope, signal);
    });
    let publish: ((frame: SessionHostDeliveryPresenceFrame) => void) | undefined;
    const connection = publishLocalSessionHostAccountCurrentness({
      hostPid: process.pid,
      scope: { ...account, serverId: configuration.activeServerId },
      subscribe(listener) { listener(witness); return () => {}; },
      subscribeDeliveryPresence(listener) {
        publish = listener;
        listener({ presence: empty });
        return () => { publish = undefined; };
      },
    });
    const expo = vi.spyOn(Expo.prototype, 'sendPushNotificationsAsync').mockResolvedValue([{ status: 'ok', id: 'ticket' }]);
    const receipts = vi.spyOn(Expo.prototype, 'getPushNotificationReceiptsAsync').mockResolvedValue({});
    const controller = new AbortController();
    const routes = createAccountRunFollowRoutes({ credentials, serverHttpBaseUrl: origin, signal: controller.signal });
    const push = new PushNotificationClient(token, {}, origin);
    const facts = holdSessionNotificationFacts(token, sessionId);
    try {
      await expect(connection.admitted).resolves.toBe(true);
      await runWithServerHttpBaseUrl(origin, async () => {
        await writeCredentialsTokenOnly(credentials);
        const settings = accountSettingsParse({});
        const setSnapshot = () => setActiveAccountSettingsSnapshot({ source: 'network', settings, rawSettings: {},
          settingsVersion: 1, loadedAtMs: 1, settingsSecretsReadKeys: [], scopeKey: resolveAccountSettingsScopeKey(credentials) });
        const session = createSessionNotificationContextFixture(sessionId);
        const reply = () => dispatchActivityNotificationAsync({ settings: getActiveAccountSettingsSnapshot()?.settings,
          event: { topic: 'ready', sessionId, waitingForCommandLabel: 'Ready' }, dedupeWindowMs: 0,
          fetchSessionNotificationContext: async () => ({ ...session, viewer: { ...session.viewer!,
            follow: { ...session.viewer!.follow, policy: { preset: 'everything' } } } }),
          readAccountSessionDeliveryMutedScopes: push.readAccountSessionDeliveryMutedScopes.bind(push),
          expoPushSender: push, pluginNotifications: null,
        });
        const route = () => routes.read({ v: 1, source });
        setSnapshot();
        await expect(reply()).resolves.toMatchObject({ deliveredChannels: 0 });
        await push.fetchPushTokens();
        await route();
        expect(requests.splice(0).sort()).toEqual(Object.values(paths).sort());

        resetActiveAccountSettingsSnapshotForTests();
        setSnapshot();
        facts.invalidate('account');
        const release = hostAccount.attach(account, credentials);
        expect(release).toBeTypeOf('function');
        try {
          for (let turn = 0; turn < 2; turn++) {
            await expect(reply()).resolves.toMatchObject({ deliveredChannels: 0 });
            await expect(push.fetchPushTokens()).resolves.toEqual([]);
            await route();
          }
          expect(requests).toEqual([]);

          destination = true;
          // A null frame is sent before the daemon's observation GET completes.
          publish?.({ presence: null });
          await expect.poll(() => readAccountDeliveryPresence({ token, serverHttpBaseUrl: origin })).toBeUndefined();
          await expect(reply()).resolves.toMatchObject({ deliveredChannels: 1 });
          await route();
          expect(requests.splice(0).sort()).toEqual(Object.values(paths).sort());
          expect(expo).toHaveBeenCalledOnce();

          following = true;
          publish?.({ presence: { ...empty, workflowReceivers: true,
            pushTokens: true, emptyNotificationChannelCatalogRevision: null } });
          await expect.poll(() => readAccountDeliveryPresence({ token, serverHttpBaseUrl: origin })?.workflowReceivers).toBe(true);
          await expect(reply()).resolves.toMatchObject({ deliveredChannels: 1 });
          await expect(route()).resolves.toMatchObject({ routes: [follower] });
          expect(requests.splice(0).sort()).toEqual([paths.tokens, paths.routes].sort());

          connection.release();
          await retired.promise;
          await expect(reply()).resolves.toMatchObject({ deliveredChannels: 1 });
          await expect(route()).resolves.toMatchObject({ routes: [follower] });
          expect(requests.sort()).toEqual([paths.mutes, paths.tokens, paths.routes].sort());
        } finally {
          release?.();
        }
      });
    } finally {
      connection.release();
      facts.release();
      routes.dispose();
      resetActiveAccountSettingsSnapshotForTests();
      expo.mockRestore();
      receipts.mockRestore();
      const closed = once(home, 'close');
      home.close();
      await closed;
    }
  });

  it('carries real requester Settings convergence over the admitted local peer and withdraws on EOF', async () => {
    const channel = await createRequesterCurrentnessSocketHarness();
    const hostAccount = createSessionHostAccountCurrentness();
    const accountId = 'protected-settings-requester';
    const serverId = configuration.activeServerId;
    const sessionId = 'protected-settings-session';
    const origin = channel.serverUrl;
    const ownerToken = `e30.${Buffer.from(JSON.stringify({ sub: accountId })).toString('base64url')}.fixture`;
    const credentials = { token: ownerToken, encryption: null };
    const child = { token: 'exact-protected-bearer', encryption: null, requesterSessionCredentialScope: {
      serverId, serverHttpBaseUrl: origin,
      requesterSession: { sessionId, attribution: { accountId, serverId, machineId: 'machine', installationId: 'installation' } },
    } };
    const witness = { mode: 'plain', version: 1, updatedAt: 1, signingKeyFingerprint: null, contentKeyFingerprint: null } as const;
    const http = vi.spyOn(axios, 'get').mockImplementation(async url => {
      if (new URL(String(url)).pathname.endsWith('/currentness')) return { status: 200, data: witness };
      throw new Error('Unexpected extra Home request');
    });
    const observation = acquireRequesterAccountEncryptionCurrentness({ accountId, token: ownerToken, serverBaseUrl: origin });
    let publication: ReturnType<typeof createRequesterAccountSettingsPublication> | undefined;
    let connection: ReturnType<typeof publishLocalSessionHostAccountCurrentness> | undefined;
    try {
      const currentness = await observation.read();
      await channel.settleTransport();
      const rawSettings = { sessionPendingQueueDeliveryTiming: 'after_runtime_idle', analyticsOptOut: false };
      const context = runWithServerHttpBaseUrl(origin, () => createInvocationSavedSecretOperationContextV1({
        credentials, serverHttpBaseUrl: origin, isCurrent: async () => observation.isCurrent(currentness),
        snapshot: { source: 'network', settings: accountSettingsParse(rawSettings), rawSettings,
          settingsVersion: 1, loadedAtMs: 1, settingsSecretsReadKeys: [], scopeKey: resolveAccountSettingsScopeKey(credentials) },
      }));
      const owner = publication = createRequesterAccountSettingsPublication({ observation, currentness, operationContext: context });
      await startHost(async () => {}, process.pid, undefined, (scope, signal) => hostAccount.hold(scope, signal));
      connection = publishLocalSessionHostAccountCurrentness({ hostPid: process.pid,
        scope: { accountId, serverId, requester: { sessionId, bearerDigest: createHash('sha256').update(child.token).digest('hex') } },
        subscribe: observation.subscribeWitness,
        subscribeRequesterSettings: listener => subscribeProtectedSessionLiveSettings(owner, context.readSnapshot, settings => listener({ settings })),
      });
      await expect(connection.admitted).resolves.toBe(true);
      await runWithServerHttpBaseUrl(origin, async () => {
        expect(hostAccount.observeRequesterSettings({ ...child, token: 'other-bearer' })).toBeUndefined();
        expect(hostAccount.observeRequesterSettings({ ...child, requesterSessionCredentialScope: {
          ...child.requesterSessionCredentialScope, requesterSession: { ...child.requesterSessionCredentialScope.requesterSession,
            attribution: { ...child.requesterSessionCredentialScope.requesterSession.attribution, accountId: 'other-requester' } },
        } })).toBeUndefined();
        let received: ProtectedSessionLiveSettings | null | undefined;
        const release = hostAccount.observeRequesterSettings(child)?.(settings => { received = settings; });
        expect(release).toBeTypeOf('function');
        try {
          await expect.poll(() => received).toMatchObject({ settingsVersion: 1, sessionPendingQueueDeliveryTiming: 'after_runtime_idle' });
          await channel.pushSettings(accountId, { ...rawSettings, analyticsOptOut: true }, 2);
          await expect.poll(() => received).toMatchObject({ settingsVersion: 2, sessionPendingQueueDeliveryTiming: 'after_runtime_idle' });
          await channel.pushSettings(accountId, { ...rawSettings, sessionPendingQueueDeliveryTiming: 'after_foreground_ready' }, 3);
          await expect.poll(() => received).toMatchObject({ settingsVersion: 3, sessionPendingQueueDeliveryTiming: 'after_foreground_ready' });
          await channel.disconnect();
          await expect.poll(() => received).toBeNull();
          connection?.release();
          await expect.poll(() => received).toBeUndefined();
        } finally { release?.(); }
      });
    } finally {
      connection?.release();
      publication?.dispose();
      await observation.dispose();
      await channel.close();
      http.mockRestore();
    }
  });

  it('borrows only the exact protected Session bearer and retires its stream independently', async () => {
    const held = createSessionHostAccountCurrentness();
    const accountId = 'account-a';
    const serverId = configuration.activeServerId;
    const origin = 'http://127.0.0.1:7777';
    const makeCredentials = (sessionId: string, token: string) => ({
      token, encryption: null,
      requesterSessionCredentialScope: {
        serverId, serverHttpBaseUrl: origin,
        requesterSession: { sessionId, attribution: { accountId, serverId, machineId: 'machine', installationId: 'installation' } },
      },
    });
    const first = makeCredentials('session-a', 'protected-a');
    const second = makeCredentials('session-b', 'protected-b');
    const firstLifetime = new AbortController();
    const secondLifetime = new AbortController();
    const witness = { mode: 'plain', version: 1, updatedAt: 1, signingKeyFingerprint: null, contentKeyFingerprint: null } as const;
    const scope = (sessionId: string, token: string) => ({
      accountId, serverId,
      requester: { sessionId, bearerDigest: createHash('sha256').update(token).digest('hex') },
    });
    held.hold(scope('session-a', first.token), firstLifetime.signal)(witness);
    held.hold(scope('session-b', second.token), secondLifetime.signal)({ ...witness, version: 2 });

    await runWithServerHttpBaseUrl(origin, async () => {
      const account = { accountId, credentialEpoch: 0 };
      expect(held.attach(account, makeCredentials('session-a', second.token))).toBeUndefined();
      const releaseFirst = held.attach(account, first);
      const releaseSecond = held.attach(account, second);
      const observed = (token: string) => readObservedAccountEncryptionCurrentnessWitness({ serverBaseUrl: origin, token });
      try {
        expect(releaseFirst).toBeTypeOf('function');
        expect(releaseSecond).toBeTypeOf('function');
        await expect(observed(first.token)).resolves.toMatchObject({ version: 1 });
        await expect(observed(second.token)).resolves.toMatchObject({ version: 2 });
        firstLifetime.abort();
        expect(observed(first.token)).toBeNull();
        await expect(observed(second.token)).resolves.toMatchObject({ version: 2 });
      } finally {
        firstLifetime.abort();
        secondLifetime.abort();
        releaseFirst?.();
        releaseSecond?.();
      }
    });
  });

  it('reads Home capability changes from the daemon and withdraws them when it disconnects', async () => {
    const held = createSessionHostHomeFeatures();
    const origin = 'https://bound-home.example.test';
    const retired = deferred();
    await startHost(async () => {}, process.pid, undefined, undefined, (scope, signal) => {
      signal.addEventListener('abort', retired.resolve, { once: true });
      return held.hold(scope, signal);
    });
    const ready = (version: number) => FeaturesResponseSchema.parse({
      features: {},
      capabilities: { session: { pendingInput: { protocolVersion: version } } },
    });
    let update: ((features: ReturnType<typeof ready>) => void) | undefined;
    const connection = publishLocalSessionHostHomeFeatures({
      hostPid: process.pid,
      scope: configuration.activeServerId,
      subscribe(listener) {
        update = listener;
        listener(ready(1));
        return () => { update = undefined; };
      },
    });
    try {
      await expect(connection.admitted).resolves.toBe(true);
      await held.run(configuration.activeServerId, origin, async () => {
        const version = () => {
          const snapshot = readSessionHostHomeFeatures(origin);
          return snapshot?.status === 'ready'
            ? snapshot.features.capabilities.session.pendingInput?.protocolVersion : undefined;
        };
        expect(version()).toBe(1);
        expect(readSessionHostHomeFeatures('https://other-home.example.test')).toBeUndefined();
        update?.(ready(2));
        await expect.poll(version).toBe(2);
        connection.release();
        await retired.promise;
        expect(version()).toBeUndefined();
      });
    } finally {
      connection.release();
    }
  });

  it('refuses Account witness publication from a peer other than the owning daemon', async () => {
    const receive = vi.fn();
    await startHost(async () => {}, process.pid + 1, undefined, receive);
    const connection = publishLocalSessionHostAccountCurrentness({
      hostPid: process.pid,
      scope: { accountId: 'account-a', credentialEpoch: 0, serverId: configuration.activeServerId },
      subscribe(listener) {
        listener(null);
        return () => {};
      },
    });
    try {
      await expect(connection.admitted).resolves.toBe(false);
      expect(receive).not.toHaveBeenCalled();
    } finally {
      connection.release();
    }
  });

  it('reuses the host after its last Session ends and stays warm without a retirement request', async () => {
    const nextTurn = deferred();
    await startHost(async argv => {
      if (argv[0] === 'next') await nextTurn.promise;
    });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await expect(add('first')).resolves.toEqual({ exitCode: 0 });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(hostExit).not.toHaveBeenCalled();

    const next = add('next');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(hostExit).not.toHaveBeenCalled();
    nextTurn.resolve();
    await expect(next).resolves.toEqual({ exitCode: 0 });
    expect(hostExit).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(60_000);
    expect(hostExit).not.toHaveBeenCalled();
  });

  it('honors process termination while the host is idle', async () => {
    const running = await startHost(async () => {});
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await add('ends-before-stop');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(hostExit).not.toHaveBeenCalled();

    hostProcess.emit('SIGTERM');
    await running.whenEnded;
    expect(hostExit).toHaveBeenCalledExactlyOnceWith(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(hostExit).toHaveBeenCalledTimes(1);
  });

  it('keeps a Stop that arrives before the Session can take it, for that start only', async () => {
    const starting = deferred();
    const starts: Array<Readonly<{ key: string; stop: ReturnType<typeof vi.fn<() => Promise<void>>> }>> = [];
    await startHost(async ([key]) => {
      await starting.promise;
      const stopped = deferred();
      const stop = vi.fn(async () => { stopped.resolve(); });
      bindHostedSessionStop(stop);
      starts.push({ key: key!, stop });
      await stopped.promise;
    });
    const sibling = add('sibling');
    const ended = add('starting');
    const answer = await endLocalSessionHostSession({ hostPid: process.pid, trackingKey: 'starting' });
    starting.resolve();
    expect(await settledWithin(ended)).toEqual({ exitCode: 0 });
    expect(answer).toEqual({ status: 'termination_requested' });
    expect(await settledWithin(sibling, 50)).toBe('pending');
    // A new start of the same Session is not stopped by the earlier Stop.
    const again = add('starting');
    expect(await settledWithin(again, 50)).toBe('pending');
    expect(starts.map(({ key, stop }) => [key, stop.mock.calls.length])).toEqual([['sibling', 0], ['starting', 1], ['starting', 0]]);
    for (const { stop } of starts) await stop();
    await Promise.all([sibling, again]);
  });

  it('distinguishes a Session without a Stop yet from an absent Session and transport refusal', async () => {
    const turn = deferred();
    await startHost(async () => { await turn.promise; });
    const ended = add('unregistered');
    try {
      await expect(endLocalSessionHostSession({ hostPid: process.pid, trackingKey: 'unregistered' }))
        .resolves.toEqual({ status: 'termination_requested' });
      await expect(endLocalSessionHostSession({ hostPid: process.pid, trackingKey: 'absent' }))
        .resolves.toEqual({ status: 'not_hosted' });
      await expect(endLocalSessionHostSession({ hostPid: 2147483647, trackingKey: 'absent' }))
        .resolves.toEqual({ status: 'host_unavailable' });
    } finally {
      turn.resolve();
      await ended;
    }
  });

  it('keeps startup Stop with its Session when a child delegates lifecycle to its caller', async () => {
    const stopped = deferred();
    const sibling = deferred();
    await startHost(async argv => {
      if (argv[0] === 'sibling') return await sessionInTurn(sibling)();
      bindHostedSessionStop(async () => { stopped.resolve(); });
      bindHostedSessionStop(async () => { throw new Error('Child must not own parent Stop'); }, 'caller');
      await stopped.promise;
    });
    const siblingEnded = add('sibling');
    const ended = add('startup');
    try {
      await expect(endLocalSessionHostSession({ hostPid: process.pid, trackingKey: 'startup' }))
        .resolves.toEqual({ status: 'termination_requested' });
      expect(await settledWithin(ended)).toEqual({ exitCode: 0 });
      expect(await settledWithin(siblingEnded, 50)).toBe('pending');
      expect(hostExit).not.toHaveBeenCalled();
    } finally {
      stopped.resolve(); sibling.resolve();
      await Promise.all([ended, siblingEnded]);
    }
  });

  it('passes a pre-birth Account checkpoint only into the admitted local Session scope', async () => {
    const received = new Map<string, unknown>();
    await startHost(async argv => {
      received.set(argv[0], readHostedSessionScope()?.accountChangesCheckpoint);
    });
    const checkpoint = { accountId: 'account-a', sessionId: 'newborn', serverHttpBaseUrl: 'http://home.example.test', after: 349 };
    await Promise.all(['newborn', 'unrelated'].map(async trackingKey => {
      const handle = addLocalSessionHostSession({ hostPid: process.pid, request: {
        trackingKey, argv: [trackingKey], env: {}, cwd: testHome,
        ...(trackingKey === 'newborn' ? { accountChangesCheckpoint: checkpoint } : {}),
      } });
      await expect(handle.admitted).resolves.toBe(true);
      await expect(handle.ended).resolves.toMatchObject({ exitCode: 0 });
    }));
    expect(received.get('newborn')).toEqual(checkpoint);
    expect(received.get('unrelated')).toBeUndefined();
  });

  it('runs an added Session from its daemon-admitted launch record: 0 bootstrap-file reads, the admitted Account handed to its command', async () => {
    const definition = PluginAgentContributionV2Schema.parse(codexManifest.contributes.agents?.[0]);
    // The daemon's real bootstrap producer writes the file the Session environment names.
    const issued = await createRunnerAgentSessionBootstrapAuthorization({
      happyHomeDir: configuration.happyHomeDir, publicReleaseRing: configuration.publicReleaseRing,
      descriptor: { v: 1, pluginId: codexManifest.id, pluginVersion: codexManifest.version, agentId: definition.id,
        backendId: 'codex', occurrenceId: 'recorded-admitted-runtime',
        sourceCustody: { kind: 'bundled_first_party', packagedRuntime: { kind: 'pinned_runner_snapshot', snapshotId: 'recorded' } },
        agentDeclaration: { provenance: 'first_party', source: { kind: 'bundled' }, definition } },
    });
    const path = issued.authorization.bootstrapFilePath;
    const account = { accountId: 'account-a', credentialEpoch: 2, machineId: 'machine-1' };
    let received: unknown = null;
    let readBootstrap: unknown = null;
    await startHost(async (_argv, launch) => {
      received = launch.account ?? null;
      readBootstrap = (await readRunnerAgentSessionBootstrap(path)).descriptor.agentId;
    });
    // The host never touches the file: it is gone before the Session starts.
    await issued.cleanupBootstrapFile();
    const session = addLocalSessionHostSession({ hostPid: process.pid, request: {
      trackingKey: 'launch-record', argv: ['codex'], env: { [HAPPIER_AGENT_RUNTIME_RUNNER_BOOTSTRAP_FILE_ENV_KEY]: path }, cwd: testHome,
      launch: { account, runnerBootstrap: { path, bootstrap: issued.authorization.bootstrap! } },
    } });
    await expect(session.admitted).resolves.toBe(true);
    await expect(session.ended).resolves.toMatchObject({ exitCode: 0 });
    expect(received).toEqual(account);
    expect(readBootstrap).toBe(definition.id);
  });

  it('retains peer refusal without ending the Session', async () => {
    const turn = deferred();
    await startHost(async () => { await turn.promise; }, process.pid + 1);
    const ended = add('refused');
    try {
      await expect(endLocalSessionHostSession({ hostPid: process.pid, trackingKey: 'refused' }))
        .resolves.toEqual({ status: 'peer_refused' });
      expect(await settledWithin(ended, 50)).toBe('pending');
    } finally {
      turn.resolve();
      await ended;
    }
  });

  type LiveWork = Awaited<ReturnType<Parameters<typeof bindHostedSessionLiveWork>[0]>>;
  const settledWork: LiveWork = { session: 'settled', input: 'settled', agents: 'settled', attention: 'settled', settledAt: 1 };
  const answering: LiveWork = { session: 'active', input: 'settled', agents: 'settled', attention: 'settled' };

  /** A Session whose Agent runs in this process tree without a holder: its work ends with the host. */
  function sessionWithWork(turn: Deferred, initial: LiveWork) {
    const state = { work: initial, scope: undefined as ReturnType<typeof readHostedSessionScope>, readScopes: [] as unknown[] };
    let changed: () => void = () => {};
    let runs: (count: number) => void = () => {};
    return {
      state,
      command: async () => {
        state.scope = readHostedSessionScope();
        runs = bindHostedSessionActiveRuns();
        const bound = bindHostedSessionLiveWork(async () => {
          state.readScopes.push(readHostedSessionScope());
          return state.work;
        });
        changed = bound.changed;
        await sessionInTurn(turn)();
        bound.unbind();
      },
      become(work: LiveWork) { state.work = work; changed(); },
      runActive(count: number) { runs(count); },
    };
  }
  /** A host stops admitting at the moment it hands over; its exit follows only after its saves. */
  const expectHostGoesOn = () => {
    expect(() => host!.hold()()).not.toThrow();
    expect(hostExit).not.toHaveBeenCalled();
  };
  const settleTicks = async () => { for (let tick = 0; tick < 20; tick += 1) await new Promise(resolve => setImmediate(resolve)); };

  it('lets a running answer finish before a planned hand-over, and hands every Session over once all are settled', { timeout: 30_000 }, async () => {
    const turns = { busy: deferred(), idle: deferred() };
    const busy = sessionWithWork(turns.busy, answering);
    const idle = sessionWithWork(turns.idle, settledWork);
    await startHost(argv => (argv[0] === 'busy' ? busy : idle).command());
    void add('busy'); void add('idle');
    await settleTicks();

    expect(host!.handOver()).toBe(true);
    // A daemon that restarts again while the host waits asks again.
    expect(host!.handOver()).toBe(true);
    await settleTicks();
    expectHostGoesOn();

    busy.become({ ...answering, session: 'settled', settledAt: 2, attention: 'active' });
    await settleTicks();
    expectHostGoesOn();

    busy.become(settledWork);
    await vi.waitFor(() => expect(hostExit).toHaveBeenCalledExactlyOnceWith(75));
    // One Session's change makes the host read them all; each answers in its own scope.
    expect(new Set(busy.state.readScopes)).toEqual(new Set([busy.state.scope]));
    expect(new Set(idle.state.readScopes)).toEqual(new Set([idle.state.scope]));
    turns.busy.resolve(); turns.idle.resolve();
  });

  it('hands over a Session whose message could not be prepared, once that message is held as blocked', { timeout: 30_000 }, async () => {
    const turn = deferred();
    const queue = new MessageQueue2<string>(() => 'mode');
    queue.push('message', 'mode');
    let blocked = 0;
    const pending = () => ({ known: true as const, pendingCount: 1, pendingBlockedCount: blocked, pendingVersion: 1 + blocked });
    // The runner's real answer about its work: first it prepares the message, then the Home holds the row as blocked.
    const consumer = createSessionProviderInputConsumer({ messageQueue: queue, session: {
      waitForMetadataUpdate: async () => false, getMetadataSnapshot: () => ({}), getAgentStateSnapshot: () => ({}),
      readSubagentLiveWork: () => ({ state: 'settled', activeCount: 0 }),
      readRuntimeActivitySnapshotTail: () => ({ sequence: 1, custody: null, settlement: {
        identity: { mutationKey: 'runtime-activity:s1', admissionOrder: 1 }, desiredValue: { state: 'idle', activeCount: 0 }, result: 'applied',
        committedProjection: { state: 'idle', activeCount: 0, observedAt: 1, revision: 2 }, committedRevision: 2 } }),
      getPendingQueueState: pending, readPendingQueueStateForLiveWork: async () => pending(),
      materializeNextPendingMessageSafely: async () => ({ type: 'no_pending' as const }),
    } });
    let changed: () => void = () => {};
    await startHost(async () => {
      changed = bindHostedSessionLiveWork(() => consumer.readLiveWork()).changed;
      await sessionInTurn(turn)();
    });
    void add('stuck');
    await settleTicks();
    host!.handOver();
    await settleTicks();
    expectHostGoesOn();

    queue.reset();
    blocked = 1;
    changed();
    await vi.waitFor(() => expect(hostExit).toHaveBeenCalledExactlyOnceWith(75));
    turn.resolve();
  });

  it('asks each Session what a hand-over must wait for, not what it still has to do', { timeout: 30_000 }, async () => {
    const turn = deferred();
    await startHost(async () => {
      bindHostedSessionLiveWork(async opts => opts?.forHandover ? settledWork : answering);
      await sessionInTurn(turn)();
    });
    void add('waits-for-preparation');
    await settleTicks();
    host!.handOver();
    await vi.waitFor(() => expect(hostExit).toHaveBeenCalledExactlyOnceWith(75));
    turn.resolve();
  });

  it('keeps serving Stop while a planned hand-over waits, and hands over once the busy Session ended', { timeout: 30_000 }, async () => {
    const turns = { busy: deferred(), idle: deferred() };
    const busy = sessionWithWork(turns.busy, answering);
    const idle = sessionWithWork(turns.idle, settledWork);
    await startHost(argv => (argv[0] === 'busy' ? busy : idle).command());
    const ended = add('busy'); void add('idle');
    await settleTicks();
    host!.handOver();
    await settleTicks();
    expectHostGoesOn();

    await expect(endLocalSessionHostSession({ hostPid: process.pid, trackingKey: 'busy' }))
      .resolves.toEqual({ status: 'termination_requested' });
    expect(await settledWithin(ended, 10_000)).toMatchObject({ exitCode: 0 });
    await vi.waitFor(() => expect(hostExit).toHaveBeenCalledExactlyOnceWith(75));
    turns.idle.resolve();
  });

  it('keeps a background Run of an otherwise settled Session through a planned hand-over', { timeout: 30_000 }, async () => {
    const turn = deferred();
    const session = sessionWithWork(turn, settledWork);
    await startHost(() => session.command());
    void add('session');
    await settleTicks();
    session.runActive(1);

    host!.handOver();
    await settleTicks();
    expectHostGoesOn();
    session.runActive(0);
    await vi.waitFor(() => expect(hostExit).toHaveBeenCalledExactlyOnceWith(75));
    turn.resolve();
  });

  it('does not hand over on facts that changed while it was reading them', { timeout: 30_000 }, async () => {
    const turns = { first: deferred(), second: deferred() };
    const first = sessionWithWork(turns.first, settledWork);
    const secondRead = deferred();
    const secondReading = deferred();
    await startHost(async argv => {
      if (argv[0] === 'first') return await first.command();
      bindHostedSessionLiveWork(async () => { secondReading.resolve(); await secondRead.promise; return settledWork; });
      await turns.second.promise;
    });
    void add('first'); void add('second');
    await settleTicks();

    host!.handOver();
    await secondReading.promise;
    // A message arrives in the Session that already answered "settled".
    first.become(answering);
    secondRead.resolve();
    await settleTicks();
    expectHostGoesOn();
    first.become(settledWork);
    await vi.waitFor(() => expect(hostExit).toHaveBeenCalledExactlyOnceWith(75));
    turns.first.resolve(); turns.second.resolve();
  });

  it('saves each Session\'s pending transcript before a planned hand-over exits, without ending the Session', { timeout: 30_000 }, async () => {
    // Update: the newer host replays only what this host never acknowledged, and every chunk this host
    // took is already acknowledged. Its Sessions' pending transcript checkpoints must be saved first.
    const turns = { a: deferred(), b: deferred() };
    const saved: string[] = [];
    const order: string[] = [];
    const session = (key: 'a' | 'b') => async () => {
      onHostedSessionHandover(async () => { await new Promise(resolve => setImmediate(resolve)); saved.push(key); order.push(`save ${key}`); });
      bindHostedSessionLiveWork(async () => settledWork);
      await turns[key].promise;
    };
    await startHost((argv) => session(argv[0] as 'a' | 'b')());
    void add('a'); void add('b');
    await new Promise(resolve => setImmediate(resolve));
    hostExit.mockImplementation(code => { order.push(`exit ${code}`); });

    expect(host!.handOver()).toBe(true);
    await vi.waitFor(() => expect(hostExit).toHaveBeenCalled());
    expect({ saved: [...saved].sort(), exitLast: order.at(-1) }).toEqual({ saved: ['a', 'b'], exitLast: 'exit 75' });
    turns.a.resolve(); turns.b.resolve();
  });

  it('ends at its termination deadline when a save hangs during a planned hand-over, and names the Session it could not save', { timeout: 30_000 }, async () => {
    vi.stubEnv('HAPPIER_RUNNER_TERMINATION_TIMEOUT_MS', '250');
    const warn = vi.spyOn(logger, 'warn');
    const turns = { hung: deferred(), saved: deferred() };
    const saves: string[] = [];
    try {
      await startHost(async argv => {
        const key = argv[0] as 'hung' | 'saved';
        // A transcript write that never answers.
        onHostedSessionHandover(key === 'hung' ? () => new Promise<void>(() => {}) : async () => { saves.push(key); });
        bindHostedSessionLiveWork(async () => settledWork);
        await turns[key].promise;
      });
      void add('hung'); void add('saved');
      await settleTicks();

      expect(host!.handOver()).toBe(true);
      await vi.waitFor(() => expect(hostExit).toHaveBeenCalledExactlyOnceWith(75), { timeout: 5_000 });
      expect(saves).toEqual(['saved']);
      expect(warn.mock.calls.filter(([message]) => message.includes('hand-over')).map(([, fields]) => fields))
        .toEqual([{ trackingKeys: ['hung'] }]);
    } finally {
      vi.unstubAllEnvs();
      warn.mockRestore();
      turns.hung.resolve(); turns.saved.resolve();
    }
  });

  it('ends only the Session whose runner command failed while another keeps its turn', { timeout: 30_000 }, async () => {
    const turnB = deferred();
    const commands: Record<string, () => Promise<void>> = {
      // The real runner command, failing before any runtime exists (no backend id).
      'session-a': () => runBackendSessionCliCommand({
        context: { args: [], rawArgv: [], terminalRuntime: null },
        backendIdForSessionRuntime: ' ',
        resolveSessionRuntimePreferences: null,
      }),
      'session-b': sessionInTurn(turnB),
    };
    await startHost((argv) => commands[argv[0]!]!());

    const endedB = add('session-b');
    const endedA = add('session-a');

    expect(await settledWithin(endedA, 20_000)).toEqual({ exitCode: 1 });
    expect(processExit).not.toHaveBeenCalled();
    expect(await settledWithin(endedB, 50)).toBe('pending');
    expect(hostExit).not.toHaveBeenCalled();

    turnB.resolve();
    expect(await settledWithin(endedB)).toEqual({ exitCode: 0 });
    expect(hostExit).not.toHaveBeenCalled();
  });

  it('makes a hosted runner replaceable before reporting its planned restart to the daemon', async () => {
    const sessionId = 'capability-restart-session';
    const armed = deferred();
    const commandLeaving = deferred();
    const commandLeft = deferred();
    const siblingTurn = deferred();
    await startHost(async argv => {
      if (argv[0] !== sessionId) return sessionInTurn(siblingTurn)();
      try {
        await withSessionRunnerOwnership(async () => {
          await claimSessionRunnerOwnership(sessionId);
          const termination = registerRunnerTerminationHandlers({
            process: hostProcess, exit: hostExit, onTerminate: () => undefined,
          });
          armed.resolve();
          await termination.whenTerminated;
          await commandLeaving.promise;
        });
      } finally {
        commandLeft.resolve();
      }
    });
    const sibling = add('capability-restart-sibling');
    const ended = add(sessionId);
    const readRunnerActive = () => isSessionRunnerActive({ sessionId, trackedSessions: [] });
    try {
      await armed.promise;
      await expect(readRunnerActive()).resolves.toBe(true);
      expect(host!.endSession(sessionId)).toEqual({ status: 'termination_requested' });
      await expect(ended).resolves.toEqual({ exitCode: 0 });
      await expect(readRunnerActive()).resolves.toBe(false);
      expect(host!.watchSession('capability-restart-sibling')).toBe(sibling);
      expect(hostExit).not.toHaveBeenCalled();
    } finally {
      commandLeaving.resolve();
      siblingTurn.resolve();
      await Promise.all([commandLeft.promise, sibling]);
    }
  });

  it('does not start a replacement while the previous hosted runner is still closing', async () => {
    const closing = deferred();
    const close = deferred();
    const armed = deferred();
    const replacementStarted = deferred();
    const replacementTurn = deferred();
    await startHost(async argv => {
      if (argv[0] === 'replacement') {
        replacementStarted.resolve();
        return await sessionInTurn(replacementTurn)();
      }
      const termination = registerRunnerTerminationHandlers({
        process: hostProcess, exit: hostExit,
        onTerminate: async () => {
          closing.resolve();
          await close.promise;
        },
      });
      armed.resolve();
      await termination.whenTerminated;
    });
    const old = host!.addSession({ trackingKey: 'original', argv: ['original'],
      env: { HAPPIER_RUNNER_TERMINATION_TIMEOUT_MS: '250' }, cwd: testHome });
    const replacement = old.then(() => add('replacement'));
    try {
      await armed.promise;
      expect(host!.endSession('original')).toEqual({ status: 'termination_requested' });
      await closing.promise;
      expect(await settledWithin(replacementStarted.promise, 500)).toBe('pending');
      close.resolve();
      await expect(old).resolves.toEqual({ exitCode: 0 });
      await replacementStarted.promise;
      expect(hostExit).not.toHaveBeenCalled();
    } finally {
      close.resolve();
      replacementTurn.resolve();
      await replacement;
    }
  });

  it('ends only the Session whose own work raised a fatal error, and only on its own end', async () => {
    const turnB = deferred();
    const commands: Record<string, () => Promise<void>> = {
      'session-a': async () => {
        const termination = registerRunnerTerminationHandlers({ process: hostProcess, exit: hostExit, onTerminate: () => undefined });
        // A fatal error raised inside this Session's own work.
        hostProcess.emit('uncaughtException', new Error('Session A failed'));
        await termination.whenTerminated;
        // A terminated runtime never returns from its command on its own.
        await new Promise<void>(() => undefined);
      },
      'session-b': sessionInTurn(turnB),
    };
    await startHost((argv) => commands[argv[0]!]!());

    const endedB = add('session-b');
    const endedA = add('session-a');

    expect(await settledWithin(endedA)).toEqual({ exitCode: 1 });
    expect(await settledWithin(endedB, 50)).toBe('pending');
    expect(hostExit).not.toHaveBeenCalled();
    expect(processExit).not.toHaveBeenCalled();

    // The daemon's Stop of B ends B through the host.
    expect(host!.endSession('session-b')).toEqual({ status: 'termination_requested' });
    expect(await settledWithin(endedB)).toEqual({ exitCode: 0 });
    expect(hostExit).not.toHaveBeenCalled();
  });
});
