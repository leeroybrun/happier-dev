import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { execFileSync } from 'node:child_process';
import { captureProcessBirthWitness } from '@/daemon/processIdentity';
import { EventEmitter, getEventListeners, once } from 'node:events';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve as resolvePath } from 'node:path';
import { PassThrough } from 'node:stream';

import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { resolveEntrypointIdentityFromLaunchSpec } from '../sessionRunnerRuntime/resolveRunnerEntrypointIdentity';
import { resolveTrackedProcessVersionState } from '../sessionRunnerRuntime/resolveRuntimeState';

// Isolated Happier home: the host publishes its endpoint descriptor and the daemon its markers here.
const testHome = vi.hoisted(() => {
  const home = `${process.env.TMPDIR ?? '/tmp'}/happier-daemon-session-host-${process.pid}-${Date.now()}`;
  process.env.HAPPIER_HOME_DIR = home;
  // A Stop's exit deadline; the host process of these tests never disappears by itself.
  process.env.HAPPIER_DAEMON_STOP_SESSION_WAIT_FOR_EXIT_MS = '200';
  return home;
});

/**
 * Process census at the OS boundary: every `happier session-host` launch is counted. The launched
 * "process" is this test process (pid = process.pid) running the real session host, so the daemon
 * side reaches it over the real owner-only endpoint with kernel peer identity (this process is both
 * the daemon and the host's trusted caller).
 */
const census = vi.hoisted(() => ({
  hostLaunches: 0,
  useHostSupervisor: false,
  runnerLaunches: 0,
  /** Runner-code preloads the hosts performed (a prestarted host loads the runner before its first Session). */
  runnerPreloads: 0,
  runtimePreloads: 0,
  /** The environment each session host was launched with. */
  hostLaunchEnvironments: [] as Array<Record<string, string | undefined>>,
  startHost: null as null | (() => Promise<EventEmitter>),
  /** The launched host "processes" as the daemon sees them (exit = the host process died). */
  hostChildren: [] as Array<import('node:events').EventEmitter & Record<string, unknown>>,
}));

/**
 * Transport boundary, observed only: the sockets accepted by the host endpoint, so a test can
 * break every host connection the way a dying host process does.
 */
const hostSockets = vi.hoisted(() => new Set<import('node:net').Socket>());
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  // An ordinary computer's daemon runs outside the test host's jobs slice.
  return { ...actual, readFile: (...args: Parameters<typeof actual.readFile>) => args[0] === '/proc/self/cgroup'
    ? Promise.resolve('0::/\n') : actual.readFile(...args) };
});
vi.mock('node:net', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:net')>();
  return { ...actual, createServer: ((...args: unknown[]) => {
    const listener = args.find((arg): arg is (socket: import('node:net').Socket) => void => typeof arg === 'function');
    const options = args.find(arg => typeof arg === 'object' && arg !== null);
    const observed = (socket: import('node:net').Socket) => {
      hostSockets.add(socket);
      socket.once('close', () => hostSockets.delete(socket));
      listener?.(socket);
    };
    return options ? actual.createServer(options as import('node:net').ServerOpts, observed) : actual.createServer(observed);
  }) as typeof actual.createServer };
});

async function mockChildProcess(importOriginal: () => Promise<typeof import('node:child_process')>) {
  const actual = await importOriginal();
  return { ...actual, spawn: (...args: Parameters<typeof actual.spawn>) => {
    const argv = (args[1] ?? []) as readonly string[];
    if (argv.includes('session-host')) {
      census.hostLaunches += 1;
      census.hostLaunchEnvironments.push({ ...((args[2] as { env?: Record<string, string | undefined> } | undefined)?.env ?? {}) });
      const child = new EventEmitter() as EventEmitter & Record<string, unknown>;
      const stdout = new PassThrough();
      // A scoped launch uses a separate supervisor. READY still names the actual host.
      const pid = census.useHostSupervisor ? SUPERVISOR_PID : process.pid;
      Object.assign(child, { pid, exitCode: null, signalCode: null, stdout, stderr: new PassThrough(), kill: () => true });
      census.hostChildren.push(child);
      void census.startHost!().then(() => stdout.write(`happier-session-host-ready ${process.pid}\n`));
      return child as unknown as ReturnType<typeof actual.spawn>;
    }
    if (argv.some(arg => arg === 'codex')) {
      // A one-Session runner launch: counted, never started (it would be a real CLI process).
      census.runnerLaunches += 1;
      const child = new EventEmitter() as EventEmitter & Record<string, unknown>;
      Object.assign(child, { pid: process.pid, exitCode: null, signalCode: null,
        stdout: new PassThrough(), stderr: new PassThrough(), kill: () => true });
      return child as unknown as ReturnType<typeof actual.spawn>;
    }
    return actual.spawn(...args);
  } };
}
vi.mock('node:child_process', mockChildProcess);
vi.mock('child_process', mockChildProcess);

const SUPERVISOR_PID = 2_000_001;
/** Signals at the OS boundary: a launched host is this test process, so an end of its pid is recorded, never sent. */
const endedHostProcesses = vi.hoisted(() => [] as unknown[]);
vi.mock('@/processes/terminate/terminateProcessTree', async (original) => {
  const actual = await original<typeof import('@/processes/terminate/terminateProcessTree')>();
  return { ...actual, terminateProcessTree: (async (...args: [never, never]) => {
    const input: unknown = args[0];
    const target = input && typeof input === 'object' && 'targets' in input && Array.isArray(input.targets) ? input.targets[0] as { pid: number } : null;
    if (target?.pid !== process.pid) return await actual.terminateProcessTree(...args);
    endedHostProcesses.push(input);
    for (const socket of hostSockets) socket.destroy();
    return { status: 'complete', outcomes: [{ pid: target.pid, outcome: 'ended' }] };
  }) as typeof actual.terminateProcessTree };
});
const peerHelper = vi.hoisted(() => ({ path: null as string | null }));
vi.mock('@/subprocess/supervision/processCustody', async (original) => ({
  ...(await original<typeof import('@/subprocess/supervision/processCustody')>()),
  resolveProcessCustodyPeerIdentityExecutable: () => peerHelper.path,
}));

import type { Metadata } from '@/api/types';
import { reportSessionToDaemonIfRunning } from '@/agent/runtime/startupSideEffects';
import { readSessionPreparationFailureDiagnostic } from '@/agent/runtime/session/errors/classifyPrimarySessionRuntimeIssue';
import { notifyDaemonSessionStarted } from '@/daemon/controlClient';
import { createTestMetadata } from '@/testkit/backends/sessionMetadata';
import { configuration } from '@/configuration';
import { logger } from '@/ui/logger';
import { startSessionHost } from '@/agent/runtime/lifecycle/sessionHost';
import { registerRunnerTerminationHandlers } from '@/agent/runtime/lifecycle/runnerTerminationHandlers';
import { resolveProcessCustodySupportExecutable } from '@/subprocess/supervision/processCustody';

import { createDaemonControlApp } from '../controlServer';
import { readOrCreateDeviceLocalSecretStorage } from '../deviceLocalSecretStorage';
import { createSessionStartupReadinessHandler } from '../startup/sessionStartupReadiness';
import { createOnHappySessionWebhook } from '../sessions/onHappySessionWebhook';
import { SESSION_TRACKING_KEY_ENV, type SessionTrackingKey } from '../sessions/sessionTrackingKey';
import { createSpawnLifecycleCallbacks } from '../spawn/createSpawnLifecycleCallbacks';
import { persistAcceptedSpawnMarker } from '../spawn/persistAcceptedSpawnMarker';
import { spawnRegularProcessAndWaitForWebhook } from '../spawn/spawnRegularProcessAndWaitForWebhook';
import { DEFAULT_SESSION_WEBHOOK_TIMEOUT_MS } from '../spawn/waitForSessionWebhook';
import type { TrackedSession } from '../types';
import type { ChildExit } from '../sessions/onChildExited';

import { bindHostedSessionLiveWork, onHostedSessionHandover, readHostedSessionScope, sessionProcessEnvironment } from '@/agent/runtime/lifecycle/hostedSessionScope';
import type { SessionHost } from '@/agent/runtime/lifecycle/sessionHost';
import { SESSION_HOLDER_ADOPT_ENV_KEY } from '@/subprocess/supervision/sessionHolder';
import { endLocalSessionHostSession, holdLocalSessionHost, SESSION_HOST_HANDOVER_EXIT_CODE, type SessionHostLaunchRecordV1 } from '@/session/transport/rpc/localSessionRpcChannel';
import { PluginAgentContributionV2Schema } from '@happier-dev/protocol';
import { createRunnerAgentSessionBootstrapAuthorization } from '@/daemon/agentRuntime/sessionBridgeAuthorization';
import { SessionHostLaunchAccountChangedError } from '@/agent/runtime/lifecycle/sessionHostCredentialHold';
import { PLUGIN_MANIFEST as codexManifest } from '../../../../../packages/plugins/codex/src/manifest';

import { createSessionRunnerRespawnManager } from '../processSupervision/sessionRunnerRespawn';
import { createSparedHeldAgentCustody } from '../processSupervision/sparedHeldAgents';
import type { OwnerRemainderPort } from '../processes/endOwnerRemainder';
import { createOnChildExited } from '../sessions/onChildExited';

import { createDaemonSessionHost, createSessionHostPlacement } from './daemonSessionHost';
import { requestConnectedServiceSessionRestartSignal } from '../connectedServices/sessionAuthSwitch/requestConnectedServiceSessionRestartSignal';
import axios from 'axios';
import { createAccountScopedCryptoMaterialSnapshotV1, convertContentPublicKeyFingerprintToAccountEncryptionMigrateKeyFingerprintV1,
  SessionMetadataTuplePatchV1Schema } from '@happier-dev/protocol';
import { createSessionRecordFixture } from '@/testkit/backends/sessionFixtures';
import { buildSessionMetadataEnvelopeFields } from '@/session/metadata/buildSessionMetadataEnvelopeCreateFields';
import { tryDecryptSessionOwnerMetadataView } from '@/session/transport/encryption/sessionEncryptionContext';
import { createStopSession } from '../sessions/stopSession';
import { createSessionProcessActionLifecycle } from '../sessions/sessionProcessActionLifecycle';
import { createBeforeShutdownDrain } from '../lifecycle/createBeforeShutdownDrain';
import { startDaemonHeartbeatLoop } from '../lifecycle/heartbeat';
import { resolveComparableCliVersion } from '../resolveComparableCliVersion';
import { startManagedProviderConsumerApplication } from '@/providers/broker/managedProviderConsumerApplication';
import { createProviderLaunchResourceScope, type ProviderLaunchResourceScope } from '@/providers/lifecycle/resourceScope';
import { registerSessionSpawnResourceCleanup, retireUpstreamAuthorityBeforeProcessStop, type SpawnResourceCleanupByKey } from '../sessions/cleanupSessionResources';
import { createSessionSecretRequestTargetResolver } from '../sessions/sessionSecretRequests';
import { SPAWN_SESSION_ERROR_CODES, type SpawnSessionResult } from '@/session/shared/spawnSessionContract';
import { retireExactTerminalControlServiceability, retireStoppedPlainRunnerControlServiceability } from '../sessions/retireTerminalControlServiceability';
import { waitForTrackedRunnerProcessesExit } from '../sessions/waitForTrackedRunnerProcessesExit';
import { readSessionMarker } from '../sessionRegistry';
import { buildTrackedSessionFromMarker } from '../sessions/trackedSessionFromMarker';
import { resolveSessionRunnerRestartEligibility } from '../sessionRunnerRuntime/resolveRestartEligibility';
import { reportSessionRunnerFailure } from '@/cli/resolveSessionRunnerFailureExitCode';
import { bindHostedSessionStop, endSessionCommand } from '@/agent/runtime/lifecycle/runnerTerminationHandlers';
import { projectSessionSpawnFailure } from '@/session/creation/projectSessionSpawnFailure';
import { createAdmittedPluginRuntimeFixture } from '@/plugins/testkit/admittedRuntime';
import { pluginReloadController } from '@/plugins/runtime/reload/singleton';
import { formatProcessOwnerTag, resolveProcessOwnerScopeKey } from '@/processes/ownerTag';
import { createHappierLinuxScopeName } from '../platform/linux/systemdUserResourceGovernor';
import { createProcessOwnershipRuntime } from '../processes/ownership/processOwnershipRuntime';
import { listHappierProcessRoots } from '../processes/roots/listHappierProcessRoots';
import { createReadGuardFacts } from '../guard/readGuardFacts';
import { planGuard, planIdleSessions } from '../guard/guardPlanner';
import { evaluateSessionEligibility } from '../guard/sessionEligibility';
import { normalizeLocalServiceScan } from '../local/services/inventory/scanner';
import { MachineGuardPolicyV1Schema } from '@happier-dev/protocol/machines/guard/guardPolicyV1';

function resolvePeerHelper(): string {
  const staged = resolveProcessCustodySupportExecutable(process.platform);
  if (staged) {
    try { execFileSync(staged, ['peer-identity'], { stdio: 'ignore', timeout: 10_000 }); return staged; } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOEXEC' && code !== 'EACCES' && code !== 'ENOENT') return staged;
    }
  }
  const out = join(testHome, 'happier-process-custody-test');
  execFileSync('go', ['build', '-o', out, '.'], { cwd: resolvePath(__dirname, '../../../native/processcustody'), stdio: 'ignore', timeout: 600_000 });
  return out;
}

type InProcessHost = Readonly<{ process: EventEmitter; exit: ReturnType<typeof vi.fn<(code: number) => void>>; host: SessionHost }>;

/**
 * One daemon's view through the real spawn owner, report owner and daemon session host. Every
 * launched host runs in this process (see the child_process mock); each hosted runner command stays
 * in its turn until the test releases it, and records the Session environment it was added with.
 */
/** In-process hosts still serving at the end of a test (a real host is its own process). */
const liveInProcessHosts = new Set<InProcessHost>();

async function createHarness(startupFailure?: Error,
  readTrustedCaller: Parameters<typeof startSessionHost>[0]['readTrustedCaller'] = () => captureProcessBirthWitness(process.pid),
  runSessionCommand?: Parameters<typeof startSessionHost>[0]['runSessionCommand'],
  processEnv: NodeJS.ProcessEnv = {}) {
  peerHelper.path ??= resolvePeerHelper();
  const releaseSessions: Array<() => void> = [];
  const hostedEnvironments: Array<Readonly<Record<string, string | undefined>>> = [];
  const hostedLaunches: SessionHostLaunchRecordV1[] = [];
  const hosts: InProcessHost[] = [];
  census.startHost = async () => {
    const hostProcess = new EventEmitter();
    const child = census.hostChildren.at(-1);
    // A host process that exits breaks every connection to it.
    const hostExit = vi.fn<(code: number) => void>(code => {
      for (const socket of hostSockets) socket.destroy();
      if (child && child.exitCode === null && child.signalCode === null) {
        child.exitCode = code;
        child.emit('exit', code, null);
      }
    });
    const host = await startSessionHost({
      runSessionCommand: async (argv, launch, bindInstalledAccountContact) => {
        hostedEnvironments.push({ ...sessionProcessEnvironment() });
        hostedLaunches.push(launch);
        if (runSessionCommand) return await runSessionCommand(argv, launch, bindInstalledAccountContact);
        if (startupFailure) {
          endSessionCommand(reportSessionRunnerFailure(startupFailure));
          return;
        }
        const termination = registerRunnerTerminationHandlers({ process: hostProcess, exit: hostExit, onTerminate: () => undefined });
        // The runner's input consumer answers its own live work; this runner is idle.
        bindHostedSessionLiveWork(async () => ({ session: 'settled', input: 'settled', agents: 'settled', attention: 'settled', settledAt: 1 }));
        await Promise.race([new Promise<void>((resolve) => { releaseSessions.push(resolve); }), termination.whenTerminated]);
        termination.dispose();
      },
      readTrustedCaller,
      preloadSessionRunner: async () => { census.runnerPreloads += 1; },
      preloadSessionRuntime: async () => { census.runtimePreloads += 1; },
      process: hostProcess,
      exit: hostExit,
    });
    const inProcess = { process: hostProcess, exit: hostExit, host };
    hosts.push(inProcess);
    liveInProcessHosts.add(inProcess);
    void host.whenEnded.then(() => liveInProcessHosts.delete(inProcess));
    return hostProcess;
  };

  const tracked = new Map<SessionTrackingKey, TrackedSession>();
  const accepted: TrackedSession[] = [];
  const awaiters = new Map<SessionTrackingKey, (session: TrackedSession) => void>();
  const resolvers = new Map<SessionTrackingKey, (result: SpawnSessionResult) => void>();
  const timeouts = new Map<SessionTrackingKey, NodeJS.Timeout>();
  const spawnResourceCleanupByKey: SpawnResourceCleanupByKey = new Map();
  const exits: Array<Readonly<{ pid: number; exit: ChildExit }>> = [];
  let observeExit: (pid: number, exit: ChildExit) => Promise<void> = async () => {};
  if (startupFailure) observeExit = createOnChildExited({ trackedSessionsByKey: tracked,
    spawnResourceCleanupByKey: new Map(), sessionAttachCleanupByKey: new Map(), getApiMachineForSessions: () => null });
  const onChildExited = async (pid: number, exit: ChildExit) => {
    exits.push({ pid, exit });
    await observeExit(pid, exit);
  };
  const deviceLocalSecretStorage = await readOrCreateDeviceLocalSecretStorage({ path: join(testHome, 'device-local-key.json') });
  const createCallbacks = (resources?: ProviderLaunchResourceScope) => createSpawnLifecycleCallbacks({
    connectedServicesBindingsRaw: null, catalogAgentId: null, materializationKey: 'fixture',
    hasConnectedServiceAuth: () => false, getSpawnResourceCleanupOnExit: () => resources?.transfer() ?? null,
    onSpawnResourceCleanupArmed: () => {}, spawnResourceCleanupByKey,
    getSessionAttachCleanup: () => null, setSessionAttachCleanup: () => {}, sessionAttachCleanupByKey: new Map(),
    persistAcceptedSpawnMarker: async (session, options) => {
      accepted.push(session);
      await persistAcceptedSpawnMarker({ trackedSession: session, deviceLocalSecretStorage, ...options });
    },
  });
  const sessionHost = createDaemonSessionHost({
    processEnv: { ...process.env, HAPPIER_HOME_DIR: configuration.happyHomeDir, ...processEnv },
    directory: testHome,
    logDebug: () => {},
  });
  const report = createOnHappySessionWebhook({
    trackedSessionsByKey: tracked, spawnAwaiterByKey: awaiters,
    readProcessIdentityByPidFn: async (pid) => ({ pid, processStartTimeMs: 1_000, command: HOST_COMMAND }),
    readCredentialsFn: async () => null,
  });
  // One spawn at a time, so each report reaches the Session that spawn just tracked.
  let spawnQueue: Promise<unknown> = Promise.resolve();
  type LaunchFacts = Pick<Parameters<typeof spawnRegularProcessAndWaitForWebhook>[0],
    'sessionHostLaunchAccount' | 'runnerAgentSessionBootstrapAuthorization'>;
  const spawnSession = (sessionId: string, extraEnv: Record<string, string> = {}, launch: LaunchFacts = {}) => {
    const run = spawnQueue.then(() => spawnOneSession(sessionId, extraEnv, launch));
    spawnQueue = run.catch(() => undefined);
    return run;
  };
  const startSpawn = (extraEnv: Record<string, string> = {}, launch: LaunchFacts = {},
    existingSessionId = '', resources?: ProviderLaunchResourceScope, launchSignal?: AbortSignal,
    options: Parameters<typeof spawnRegularProcessAndWaitForWebhook>[0]['options'] = { directory: testHome }) =>
    spawnRegularProcessAndWaitForWebhook({
      args: ['codex', '--happy-starting-mode', 'remote', '--started-by', 'daemon'], directory: testHome, options, trackedSpawnOptions: options,
      normalizedExistingSessionId: existingSessionId, effectiveResume: '', directoryCreated: false, extraEnvForChildWithMessage: extraEnv,
      processEnv: { ...process.env, HAPPIER_HOME_DIR: configuration.happyHomeDir },
      trackedSessionsByKey: tracked, spawnAwaiterByKey: awaiters, spawnResultResolverByKey: resolvers, spawnWebhookTimeoutByKey: timeouts,
      resolveCanonicalTrackedSessionId: trackingKey => tracked.get(trackingKey)?.happySessionId ?? '',
      onChildExited,
      spawnLifecycleCallbacks: createCallbacks(resources), cleanupSpawnResources: () => resources?.retire(),
      logDebug: () => {}, warn: () => {},
      sessionHost,
      ...launch,
      launchSignal,
    });
  const spawnOneSession = async (sessionId: string, extraEnv: Record<string, string>, launch: LaunchFacts) => {
    const before = new Set([...tracked.keys(), ...accepted.map(session => session.trackingKey)]);
    const pending = startSpawn(extraEnv, launch);
    const record = await vi.waitFor(() => {
      const added = [...tracked.values(), ...accepted].find(session => !before.has(session.trackingKey));
      if (!added) throw new Error('Session not tracked yet');
      return added;
    }, { timeout: 60_000 });
    await record.acceptedSpawnMarkerGate;
    if (startupFailure) return { record, result: await pending };
    await report(sessionId, { hostPid: record.pid, path: testHome, startedBy: 'daemon' } as Metadata, undefined, undefined, record.trackingKey);
    await record.reportMarkerCustody?.pending;
    return { record, result: await pending };
  };
  return {
    tracked, exits, hosts, hostedEnvironments, hostedLaunches, releaseSessions, spawnSession, startSpawn, sessionHost, onChildExited,
    report, awaiters, resolvers, timeouts, spawnResourceCleanupByKey,
    setExitObserver: (observer: (pid: number, exit: ChildExit) => Promise<void>) => { observeExit = observer; },
    releaseAll: () => { for (const release of releaseSessions.splice(0)) release(); },
    /** Daemon restart: hand the reattached Sessions of a live host to this daemon's session host. */
    adoptReattached: (sessions: readonly TrackedSession[], isCurrentHost?: (tracked: TrackedSession) => boolean) =>
      sessionHost.adoptReattachedSessions({ trackedSessions: sessions, observeExit: onChildExited,
        readPersistedLifecycle: async () => ({ metadata: {}, archivedAt: null }),
        stopReattachedSession: async () => { throw new Error('Unexpected Stop for a continuing Session'); },
        ...(isCurrentHost ? { isCurrentHost } : {}) }),
  };
}

async function startUnacknowledgedHostedSession(
  harness: Awaited<ReturnType<typeof createHarness>>, sessionId: string,
  extraEnv?: Record<string, string>, resources?: ProviderLaunchResourceScope,
) {
  const pending = harness.startSpawn(extraEnv, {}, sessionId, resources);
  const record = await vi.waitFor(() => {
    const current = [...harness.tracked.values()].find(session => session.happySessionId === sessionId);
    if (!current) throw new Error('Expected a tracked Session awaiting startup acknowledgement');
    return current;
  }, { timeout: 60_000 });
  await record.acceptedSpawnMarkerGate;
  return { pending, record };
}

function admitHostedCommandSecret(harness: Awaited<ReturnType<typeof createHarness>>, record: TrackedSession) {
  const accountId = 'hosted-command-secret-account';
  record.commandSecretCustody = { kind: 'local', accountId, stateRoot: testHome };
  const resolveTarget = createSessionSecretRequestTargetResolver({
    trackedSessions: harness.tracked, cleanup: harness.spawnResourceCleanupByKey,
    machineId: () => 'hosted-command-secret-machine', daemonAccountId: accountId, isQuiescing: () => false,
    registerTranscriptSecrets: async () => {},
  });
  const target = resolveTarget({ accountId, sessionId: record.happySessionId! });
  if (!target) throw new Error('Expected live Session to serve command secrets');
  return target;
}

async function deliverHostedCommandSecret(target: ReturnType<typeof admitHostedCommandSecret>) {
  const value = 'hosted-command-secret-fixture';
  const delivery = await target.deliver({ variable: 'API_TOKEN', value });
  expect(delivery).toMatchObject({ ok: true, result: { kind: 'delivered', variable: 'API_TOKEN' } });
  if (!delivery.ok || !delivery.result || typeof delivery.result !== 'object'
    || !('locator' in delivery.result) || typeof delivery.result.locator !== 'string') {
    throw new Error('Expected the Session command secret locator');
  }
  expect(await readFile(delivery.result.locator, 'utf8')).toBe(value);
  return delivery.result.locator;
}

const readInactiveExitMachine: Parameters<typeof createOnChildExited>[0]['getApiMachineForSessions'] = () => ({
  enqueueDaemonTerminalExactTurnEnd: async () => { throw new Error('Daemon terminal mutation custody is unavailable'); },
  captureMachineSessionTerminal: async (sessionId) => ({ v: 1, status: 'already_inactive', sessionId }),
  finalizeMachineSessionTerminal: async () => { throw new Error('Inactive Session cannot finalize again'); },
});

function observeHostedStartupExit(harness: Awaited<ReturnType<typeof createHarness>>) {
  return createOnChildExited({
    trackedSessionsByKey: harness.tracked, spawnResourceCleanupByKey: harness.spawnResourceCleanupByKey,
    sessionAttachCleanupByKey: new Map(), getApiMachineForSessions: readInactiveExitMachine,
  });
}

/** The host process dies (SIGKILL): every host connection breaks and the daemon observes its exit. */
async function crashLatestHost(harness: Awaited<ReturnType<typeof createHarness>>, options: Readonly<{
  beforeExit?: () => Promise<void>;
  childExit?: Readonly<{ code: number | null; signal: NodeJS.Signals | null }>;
}> = {}): Promise<void> {
  for (const socket of hostSockets) socket.destroy();
  // The in-process stand-in stops serving (a dead process serves nothing) before its exit is seen.
  const inProcess = harness.hosts.at(-1)!;
  const child = census.hostChildren.at(-1)!;
  // Suppress the normal simulated exit while the fixture closes the host endpoint.
  child.signalCode = 'SIGKILL';
  inProcess.process.emit('SIGTERM');
  await inProcess.host.whenEnded;
  child.signalCode = null;
  const processKill = process.kill.bind(process);
  const processPresence = vi.spyOn(process, 'kill').mockImplementation((pid, signal) => {
    if (pid === process.pid && signal === 0) throw Object.assign(new Error('Host process no longer exists'), { code: 'ESRCH' });
    return processKill(pid, signal);
  });
  try {
    await options.beforeExit?.();
  } finally {
    const { code, signal } = options.childExit ?? { code: null, signal: 'SIGKILL' };
    child.exitCode = code;
    child.signalCode = signal;
    child.emit('exit', code, signal);
    await Promise.resolve();
    processPresence.mockRestore();
  }
}

function captureHeartbeat(
  daemon: Awaited<ReturnType<typeof createHarness>>,
  isHostMissing: () => boolean,
  isShuttingDown?: () => boolean,
) {
  let tick: (() => Promise<void>) | undefined;
  const setRealInterval = globalThis.setInterval;
  const clock = vi.spyOn(globalThis, 'setInterval').mockImplementation(handler => {
    tick = async () => { await handler(); };
    const inactiveInterval = setRealInterval(() => undefined, 60_000);
    clearInterval(inactiveInterval);
    return inactiveInterval;
  });
  try {
    const currentCliVersion = resolveComparableCliVersion({ fallbackVersion: '1.0.0' });
    startDaemonHeartbeatLoop({
      trackedSessionsByKey: daemon.tracked, spawnResourceCleanupByKey: daemon.spawnResourceCleanupByKey,
      sessionAttachCleanupByKey: new Map(), getApiMachineForSessions: () => null, onChildExited: daemon.onChildExited,
      pidSafetyDependencies: {
        readProcessRunStateFn: async () => isHostMissing() ? 'dead' : 'servable',
        readProcessIdentityByPidFn: async pid => ({ pid, processStartTimeMs: 1_000, command: HOST_COMMAND }),
      },
      fileState: { pid: process.pid, httpPort: 8765, startedAt: Date.now(), startedWithCliVersion: currentCliVersion,
        daemonLogPath: join(testHome, 'daemon.log') },
      currentCliVersion, isShuttingDown,
    });
  } finally {
    clock.mockRestore();
  }
  if (!tick) throw new Error('Heartbeat interval missing');
  return tick;
}

const HOST_COMMAND = '/runtime/bin/happier session-host';

afterEach(async () => {
  census.useHostSupervisor = false;
  for (const inProcess of [...liveInProcessHosts]) {
    inProcess.process.emit('SIGTERM');
    await inProcess.host.whenEnded;
  }
});
afterAll(async () => {
  await rm(testHome, { recursive: true, force: true });
});

describe('session host launch', () => {
  it('refuses late child readiness and preserves the Resume nonce while the launcher retains custody', async () => {
    const sessionId = 'late-child-existing-session';
    const lateNonce = 'timed-out-resume';
    const freshNonce = 'new-resume';
    const cancellationRequested = Promise.withResolvers<void>();
    const finishLateCommand = Promise.withResolvers<void>();
    const finishOtherCommands = Promise.withResolvers<void>();
    type Report = Readonly<{
      trackingKey: string | undefined;
      replay: () => ReturnType<typeof notifyDaemonSessionStarted>;
      acknowledgement: NonNullable<ReturnType<typeof readHostedSessionScope>>['runnerDaemonReportAcknowledgedAt'];
      failure: unknown;
    }>;
    const lateReport = { send: Promise.withResolvers<boolean>(), completed: Promise.withResolvers<Report>() };
    const freshReport = { send: Promise.withResolvers<boolean>(), completed: Promise.withResolvers<Report>() };
    const stopSibling = vi.fn(async () => {});
    const controlToken = 'late-child-fixture';
    let controlPort: number | undefined;
    const harness = await createHarness(undefined, undefined, async () => {
      const fixtureRole = sessionProcessEnvironment().HAPPIER_TEST_HOSTED_WEBHOOK_ROLE;
      if (fixtureRole === 'sibling') {
        bindHostedSessionStop(stopSibling);
        await finishOtherCommands.promise;
        return;
      }
      const late = fixtureRole === 'late';
      if (late) bindHostedSessionStop(async () => { cancellationRequested.resolve(); });
      const report = late ? lateReport : freshReport;
      if (await report.send.promise) {
        const scope = readHostedSessionScope();
        if (!scope || controlPort === undefined) throw new Error('Missing fixture hosted scope or control listener');
        // The stand-in is already inside the hosted CLI command at runner bootstrap.
        scope.runnerBootstrapStartedAt = performance.now();
        const target = { pid: process.pid, httpPort: controlPort, controlToken };
        const metadata = createTestMetadata({ hostPid: process.pid, startedBy: 'daemon', happyHomeDir: testHome, path: testHome });
        let trackingKey: string | undefined;
        let replay: Report['replay'] | undefined;
        const failure = await reportSessionToDaemonIfRunning({ sessionId, metadata, requireDaemonAck: true }, {
          notifyDaemonSessionStartedFn: (id, snapshot, options) => {
            trackingKey = options?.trackingKey;
            const send = () => notifyDaemonSessionStarted(id, snapshot, { ...options, target });
            replay = send;
            return send();
          },
          sleepFn: async () => { throw new Error('A terminal readiness refusal should not be retried'); },
        }).catch((error: unknown) => error);
        if (!replay) throw new Error('Hosted runner did not send a startup report');
        report.completed.resolve({ trackingKey, replay, acknowledgement: scope.runnerDaemonReportAcknowledgedAt, failure });
      }
      // V8 leaves launch resources with the exact command until it reports End.
      await (late ? finishLateCommand : finishOtherCommands).promise;
    });
    const readyKeys: SessionTrackingKey[] = [];
    harness.setExitObserver(observeHostedStartupExit(harness));
    const app = createDaemonControlApp({
      getChildren: () => [...harness.tracked.values()], machineId: 'late-child-machine',
      stopSession: async () => ({ status: 'not_found' }), requestShutdown: () => {}, controlToken,
      spawnSession: async (request) => await harness.startSpawn(
        request.spawnNonce === lateNonce ? { HAPPIER_TEST_HOSTED_WEBHOOK_ROLE: 'late' } : {},
        {}, request.existingSessionId ?? '', undefined, undefined, request,
      ),
      onHappySessionWebhook: createSessionStartupReadinessHandler({
        onHappySessionWebhook: harness.report,
        ...(harness.sessionHost.isCurrentHostProcess
          ? { isCurrentSessionHostProcess: harness.sessionHost.isCurrentHostProcess } : {}),
        reconcileCanonicalReadiness: async () => {},
        reconcileFollowUp: async () => {
          const tracked = [...harness.tracked.values()].find((candidate) => candidate.happySessionId === sessionId);
          if (tracked) readyKeys.push(tracked.trackingKey);
        },
        onFollowUpError: (error) => { throw error; },
      }),
    });
    const headers = { 'x-happier-daemon-token': controlToken };
    const spawn = async (spawnNonce: string) => await app.inject({ method: 'POST', url: '/spawn-session', headers,
      payload: { directory: testHome, existingSessionId: sessionId, spawnNonce } });
    const waitForRegistered = async (spawnNonce: string, launchIndex: number) => await vi.waitFor(async () => {
      const tracked = [...harness.tracked.values()].find((candidate) => candidate.spawnOptions?.spawnNonce === spawnNonce);
      if (!tracked) throw new Error('Session not tracked yet');
      await tracked.acceptedSpawnMarkerGate;
      const reportedKey = harness.hostedEnvironments[launchIndex]?.[SESSION_TRACKING_KEY_ENV];
      if (reportedKey !== tracked.trackingKey) throw new Error('Session host has not started the exact command');
      return tracked;
    });
    try {
      await app.listen({ host: '127.0.0.1', port: 0 });
      const address = app.server.address();
      if (!address || typeof address === 'string') throw new Error('Missing fixture control listener');
      controlPort = address.port;
      // Register an actual sibling under the same hosted process.
      const sibling = await harness.spawnSession('s4-live-sibling', { HAPPIER_TEST_HOSTED_WEBHOOK_ROLE: 'sibling' });
      expect(sibling.result).toMatchObject({ type: 'success', sessionId: 's4-live-sibling' });
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      let firstResponse: Awaited<ReturnType<typeof spawn>> | undefined;
      const first = spawn(lateNonce).then((response) => { firstResponse = response; return response; });
      const late = await waitForRegistered(lateNonce, 1);
      await vi.advanceTimersByTimeAsync(DEFAULT_SESSION_WEBHOOK_TIMEOUT_MS);
      vi.useRealTimers();
      await Promise.race([cancellationRequested.promise, first.then((response) => {
        throw new Error(`Spawn returned before the hosted command received Stop: ${response.statusCode}`);
      })]);
      expect(late.sessionWebhookTimedOutAtMs).toEqual(expect.any(Number));
      expect(harness.tracked.get(late.trackingKey)).toBe(late);
      expect(late.pid).toBe(sibling.record.pid);
      expect(late.hostedSession!.hasReportedCommandEnd()).toBe(false);

      lateReport.send.resolve(true);
      const refused = await lateReport.completed.promise;
      expect(refused.trackingKey).toBe(late.trackingKey);
      expect.soft(refused.acknowledgement).toBeUndefined();
      expect.soft(readSessionPreparationFailureDiagnostic(refused.failure)).toMatchObject({
        failureCause: { code: SPAWN_SESSION_ERROR_CODES.SESSION_WEBHOOK_TIMEOUT },
      });
      expect.soft(readyKeys).toEqual([]);
      const resolution = await app.inject({ method: 'POST', url: '/spawn-session/resolve', headers,
        payload: { spawnNonce: lateNonce } });
      expect.soft(resolution.json()).toEqual({ success: true, status: 'pending' });
      const replay = await spawn(lateNonce);
      expect.soft(replay.statusCode, replay.body).toBe(202);
      expect(firstResponse).toBeUndefined();

      finishLateCommand.resolve();
      const timedOut = await first;
      expect(timedOut.statusCode, timedOut.body).toBe(202);
      expect(timedOut.json()).toMatchObject({ status: 'pending', errorCode: SPAWN_SESSION_ERROR_CODES.SESSION_WEBHOOK_TIMEOUT });
      expect(late.hostedSession!.hasReportedCommandEnd()).toBe(true);
      expect(harness.tracked.has(late.trackingKey)).toBe(false);
      expect(stopSibling).not.toHaveBeenCalled();
      expect(harness.tracked.get(sibling.record.trackingKey)).toBe(sibling.record);
      expect(harness.hosts[0]!.host.watchSession(sibling.record.trackingKey)).not.toBeNull();

      const siblingMetadata = sibling.record.happySessionMetadataFromLocalWebhook;
      expect.soft(await refused.replay()).toMatchObject({ httpStatus: 503, errorCode: 'session_startup_reconciliation_failed' });
      expect.soft(sibling.record.happySessionId).toBe('s4-live-sibling');
      expect.soft(sibling.record.happySessionMetadataFromLocalWebhook).toBe(siblingMetadata);
      expect.soft(sibling.record.spawnStartupReadinessFailure).toBeUndefined();

      const next = spawn(freshNonce);
      const fresh = await waitForRegistered(freshNonce, 2);
      freshReport.send.resolve(true);
      const accepted = await freshReport.completed.promise;
      expect(accepted.trackingKey).toBe(fresh.trackingKey);
      expect(accepted.failure).toBeUndefined();
      expect(accepted.acknowledgement).toMatchObject({ sessionId });
      const recovered = await next;
      expect(recovered.statusCode, recovered.body).toBe(200);
      expect(recovered.json()).toMatchObject({ success: true, sessionId });
      expect(readyKeys).toContain(fresh.trackingKey);

      finishOtherCommands.resolve();
      await Promise.all([sibling.record.hostedSession!.observed, fresh.hostedSession!.observed]);
      expect(harness.tracked.size).toBe(0);
      expect(harness.sessionHost.isRunning?.()).toBe(true);
      expect.soft(await refused.replay()).toMatchObject({ httpStatus: 503, errorCode: 'session_startup_reconciliation_failed' });
      expect.soft(harness.tracked.size).toBe(0);
    } finally {
      vi.useRealTimers();
      lateReport.send.resolve(false);
      freshReport.send.resolve(false);
      finishLateCommand.resolve();
      finishOtherCommands.resolve();
      await app.close();
    }
  }, 60_000);

  it('ends cancelled prestart and Add waits while a second Add joins the same cold host', async () => {
    const harness = await createHarness();
    const startHost = census.startHost!;
    const allowReady = Promise.withResolvers<void>();
    census.startHost = async () => {
      await allowReady.promise;
      return await startHost();
    };
    const launchesBefore = census.hostLaunches;
    const controller = new AbortController();
    const add = (trackingKey: string, signal?: AbortSignal) =>
      harness.sessionHost.addSession({ trackingKey, argv: ['codex'], env: {}, cwd: testHome }, undefined, signal);
    const intent = new AbortController();
    const held = harness.sessionHost.prestart(intent.signal);
    const cancelled = add('cancelled-cold', controller.signal);
    const surviving = add('surviving-cold');
    let cancelledStatus: string | undefined;
    let prestartEnded = false;
    void cancelled.then(result => { cancelledStatus = result.status; });
    void held.then(() => { prestartEnded = true; });
    try {
      await vi.waitFor(() => expect(census.hostLaunches).toBe(launchesBefore + 1));
      controller.abort();
      intent.abort();
      await vi.waitFor(() => {
        expect(cancelledStatus).toBe('cancelled');
        expect(prestartEnded).toBe(true);
      });
      expect(getEventListeners(intent.signal, 'abort')).toHaveLength(0);
      allowReady.resolve();
      const added = await surviving;
      expect(added.status).toBe('added');
      expect(census.hostLaunches).toBe(launchesBefore + 1);
      expect(harness.hosts[0]!.host.watchSession('cancelled-cold')).toBeNull();
      expect(harness.hosts[0]!.host.watchSession('surviving-cold')).not.toBeNull();
    } finally {
      intent.abort();
      allowReady.resolve();
      await Promise.all([held, cancelled, surviving]);
      harness.releaseAll();
    }
  });

  it('keeps resources and exact tracking when a cancelled Add starts before Stop registration', { timeout: 120_000 }, async () => {
    const addReachedHost = Promise.withResolvers<void>();
    const admitAdd = Promise.withResolvers<void>();
    const runnerStarted = Promise.withResolvers<string>();
    const registerStop = Promise.withResolvers<void>();
    const stopReady = Promise.withResolvers<void>();
    const finishTarget = Promise.withResolvers<void>();
    const finishSibling = Promise.withResolvers<void>();
    let holdNextAdd = false;
    const harness = await createHarness(undefined, async () => {
      if (holdNextAdd) {
        holdNextAdd = false;
        addReachedHost.resolve();
        await admitAdd.promise;
      }
      return captureProcessBirthWitness(process.pid);
    }, async () => {
      const environment = sessionProcessEnvironment();
      if (!environment.HAPPIER_TEST_CANCEL_DURING_ADD) {
        await finishSibling.promise;
        return;
      }
      runnerStarted.resolve(environment[SESSION_TRACKING_KEY_ENV]!);
      await registerStop.promise;
      bindHostedSessionStop(async () => { finishTarget.resolve(); });
      stopReady.resolve();
      await finishTarget.promise;
    });
    harness.setExitObserver(observeHostedStartupExit(harness));
    const resources = createProviderLaunchResourceScope();
    const retireUnstarted = vi.fn();
    const releaseOnExit = vi.fn();
    resources.register({ onFailure: retireUnstarted, onExit: releaseOnExit });
    const targetId = 'cancelled-in-add';
    const siblingId = 'surviving-in-add';
    const cancellation = new AbortController();
    try {
      const sibling = await harness.spawnSession(siblingId);
      expect(sibling.result).toMatchObject({ type: 'success', sessionId: siblingId });
      const host = harness.hosts[0]!;
      holdNextAdd = true;
      const pending = harness.startSpawn({ HAPPIER_TEST_CANCEL_DURING_ADD: '1' }, {}, targetId, resources, cancellation.signal);
      await addReachedHost.promise;
      cancellation.abort();
      admitAdd.resolve();

      const trackingKey = await runnerStarted.promise;
      expect(host.host.watchSession(trackingKey)).not.toBeNull();
      expect(retireUnstarted).not.toHaveBeenCalled();
      expect(releaseOnExit).not.toHaveBeenCalled();
      const tracked = await vi.waitFor(() => {
        const record = [...harness.tracked.values()].find(session => session.trackingKey === trackingKey);
        expect(record?.happySessionId).toBe(targetId);
        return record!;
      });
      await tracked.acceptedSpawnMarkerGate;
      expect(await readSessionMarker(tracked.trackingKey)).toMatchObject({ happySessionId: targetId, pid: sibling.record.pid });
      expect(host.host.watchSession(sibling.record.trackingKey)).not.toBeNull();

      // The cancellation reached the host before the runner could take it; no second Stop is needed.
      registerStop.resolve();
      await stopReady.promise;
      await expect(pending).resolves.toMatchObject({ type: 'error' });
      expect(harness.tracked.has(tracked.trackingKey)).toBe(false);
      expect(harness.exits.map(({ exit }) => exit.trackingKey)).toEqual([tracked.trackingKey]);
      expect(retireUnstarted).not.toHaveBeenCalled();
      expect(releaseOnExit).toHaveBeenCalledOnce();
      expect(harness.tracked.get(sibling.record.trackingKey)).toBe(sibling.record);
      expect(host.host.watchSession(sibling.record.trackingKey)).not.toBeNull();
      expect(host.exit).not.toHaveBeenCalled();
    } finally {
      cancellation.abort();
      admitAdd.resolve();
      registerStop.resolve();
      finishTarget.resolve();
      finishSibling.resolve();
    }
  });

  it('admits a cold Spawn without preloading the runner from its prestart hold', async () => {
    const harness = await createHarness();
    const preloadsBefore = census.runnerPreloads;
    const demand = new AbortController();
    const held = harness.sessionHost.prestart(demand.signal, { preloadRunner: false });
    try {
      await vi.waitFor(async () => {
        expect(hostSockets.size).toBeGreaterThan(0);
        expect(await harness.sessionHost.readIdleHost(demand.signal)).toBeUndefined();
      });
      const added = await harness.sessionHost.addSession({
        trackingKey: 'cold-spawn', argv: ['codex'], env: {}, cwd: testHome,
      });
      expect(added.status).toBe('added');
      demand.abort();
      await held;
      expect(census.runnerPreloads - preloadsBefore).toBe(0);
    } finally {
      demand.abort();
      await held;
      harness.releaseAll();
    }
  }, 60_000);

  it('does not start an intent preload while Add admission is pending', async () => {
    const preloadsBefore = census.runnerPreloads;
    const addReachedHost = Promise.withResolvers<void>();
    const finishAdd = Promise.withResolvers<void>();
    let checkingAdd = false;
    const harness = await createHarness(undefined, async () => {
      if (!checkingAdd) {
        checkingAdd = true;
        addReachedHost.resolve();
        await finishAdd.promise;
      }
      return captureProcessBirthWitness(process.pid);
    });
    const added = harness.sessionHost.addSession({
      trackingKey: 'add-before-intent', argv: ['codex'], env: {}, cwd: testHome,
    });
    await addReachedHost.promise;
    const intent = holdLocalSessionHost({ hostPid: process.pid });
    try {
      expect(await intent.held).toBe(true);
      expect(census.runnerPreloads - preloadsBefore).toBe(0);
      finishAdd.resolve();
      expect((await added).status).toBe('added');
    } finally {
      intent.release();
      finishAdd.resolve();
      await added;
      harness.releaseAll();
    }
  }, 60_000);

  it.each([
    { scenario: 'admits Add when its prestart hold closes during admission', resetTransport: false },
    { scenario: 'preserves a transport reset during Add as a typed failure', resetTransport: true },
  ])('$scenario', { timeout: 120_000 }, async ({ resetTransport }) => {
    const preloadsBefore = census.runnerPreloads;
    let beginAdd!: () => void;
    const addReachedHost = new Promise<void>(resolve => { beginAdd = resolve; });
    let finishAdd!: () => void;
    const peerRead = new Promise<void>(resolve => { finishAdd = resolve; });
    let holdAdmitted = false;
    let addRequests = 0;
    const harness = await createHarness(undefined, async () => {
      if (holdAdmitted) {
        addRequests += 1;
        beginAdd();
        await peerRead;
      }
      return captureProcessBirthWitness(process.pid);
    });
    const intent = new AbortController();
    const held = harness.sessionHost.prestart(intent.signal);
    try {
      await vi.waitFor(() => expect(census.runnerPreloads).toBe(preloadsBefore + 1));
      holdAdmitted = true;
      const [holdSocket] = hostSockets;
      const trackingKey = 'session-during-prestart-release';
      const admission = harness.sessionHost.addSession({ trackingKey,
        argv: ['codex'], env: {}, cwd: testHome });
      await addReachedHost;
      if (resetTransport) {
        for (const socket of hostSockets) if (socket !== holdSocket) socket.destroy();
      } else {
        const holdClosed = once(holdSocket!, 'close');
        intent.abort();
        await holdClosed;
        finishAdd();
      }
      const added = await admission;
      if (resetTransport) {
        expect(added).toMatchObject({ status: 'failed' });
        if (added.status !== 'failed' || added.result.type !== 'error') throw new Error('Expected admission reset');
        expect(projectSessionSpawnFailure(added.result)).toMatchObject({ type: 'error', code: 'spawn_failed',
          launchError: { code: 'ECONNRESET', failureCause: { phase: 'client_start',
            carrierFailure: { closingSide: 'peer_or_transport', closingStage: 'local_http_head' },
            actionCause: { phase: 'session_host.admission', errorClass: 'Error', errorCode: 'ECONNRESET', httpStatus: null },
          } },
        });
        expect(harness.hostedEnvironments).toEqual([]);
      } else {
        expect(added).toMatchObject({ status: 'added' });
        if (added.status !== 'added') throw new Error('Expected Session admission');
        expect(harness.hosts).toHaveLength(1);
        expect(addRequests).toBe(1);
        expect(harness.hosts[0]!.host.watchSession(trackingKey)).not.toBeNull();
        expect(harness.hostedEnvironments).toHaveLength(1);
        harness.releaseAll();
        await expect(added.session.ended).resolves.toMatchObject({ exitCode: 0, hostLost: false });
        expect(harness.hosts[0]!.exit).not.toHaveBeenCalled();
      }
    } finally {
      intent.abort();
      finishAdd();
      await held;
      harness.releaseAll();
      for (const { process, host } of harness.hosts) {
        process.emit('SIGTERM');
        await host.whenEnded;
      }
    }
  });
  it('retains a host admission refusal in the public spawn failure without starting a Session', { timeout: 120_000 }, async () => {
    const harness = await createHarness(undefined, async () => null);
    const record = vi.spyOn(logger, 'infoFile');
    try {
      const result = await harness.startSpawn();
      if (result.type !== 'error') throw new Error('Expected admission refusal');
      expect(projectSessionSpawnFailure(result))
        .toMatchObject({ type: 'error', launchError: { code: 'local_session_peer_refused',
          failureCause: { phase: 'client_start', httpStatus: 403 } } });
      expect(record.mock.calls.filter(([, fields]) => (fields as { phase?: string })?.phase === 'runner_process_start'))
        .toEqual([[expect.any(String), expect.objectContaining({ status: 'refused', launchMode: 'cold_host',
          trackingKey: expect.stringMatching(/^session-/) })]]);
    } finally {
      record.mockRestore();
    }
    expect(harness.hostedEnvironments).toEqual([]);
  });
  it('preserves a hosted runner startup cause through the public spawn failure', { timeout: 120_000 }, async () => {
    const failureCause = { code: 'RUNNER_AGENT_SESSION_RUNTIME_SOURCE_MISSING',
      phase: 'client_start' as const, failureReason: 'unknown' as const };
    const harness = await createHarness(Object.assign(new Error('PRIVATE_BODY'), { failureCause }));
    const { result } = await harness.spawnSession('failed-session');
    if (result.type !== 'error') throw new Error('Expected startup failure');
    const projected = projectSessionSpawnFailure({ errorCode: result.errorCode,
      errorMessage: result.errorMessage, errorDetail: result.errorDetail });
    expect(projected).toMatchObject({ type: 'error', code: 'spawn_failed', launchError: { failureCause } });
    expect(JSON.stringify(projected)).not.toContain('PRIVATE_BODY');
  });
  it('ends a Session admitted for another Account with its typed account_changed cause in the public spawn failure', { timeout: 120_000 }, async () => {
    const harness = await createHarness(new SessionHostLaunchAccountChangedError());
    const { result } = await harness.spawnSession('account-changed');
    if (result.type !== 'error') throw new Error('Expected startup refusal');
    expect(projectSessionSpawnFailure({ errorCode: result.errorCode, errorMessage: result.errorMessage, errorDetail: result.errorDetail }))
      .toMatchObject({ type: 'error', launchError: { failureCause: { phase: 'authentication', failureReason: 'account_changed' } } });
  });
  it('sends the admitted launch record (Account, epoch, Machine, Settings floor, runner bootstrap) with the host add', { timeout: 120_000 }, async () => {
    const definition = PluginAgentContributionV2Schema.parse(codexManifest.contributes.agents?.[0]);
    const issued = await createRunnerAgentSessionBootstrapAuthorization({
      happyHomeDir: configuration.happyHomeDir, publicReleaseRing: configuration.publicReleaseRing,
      descriptor: { v: 1, pluginId: codexManifest.id, pluginVersion: codexManifest.version, agentId: definition.id,
        backendId: 'codex', occurrenceId: 'recorded-admitted-runtime',
        sourceCustody: { kind: 'bundled_first_party', packagedRuntime: { kind: 'pinned_runner_snapshot', snapshotId: 'recorded' } },
        agentDeclaration: { provenance: 'first_party', source: { kind: 'bundled' }, definition } },
    });
    const account = { accountId: 'account-a', credentialEpoch: 1, machineId: 'machine-1', settingsVersion: 7 };
    const harness = await createHarness();
    // The record reaches the host at add time. The later report runs the recorded descriptor's own
    // adoption checks, which this fixture does not satisfy; only the add is asserted here.
    const launched = harness.spawnSession('launch-record', {}, {
      sessionHostLaunchAccount: account, runnerAgentSessionBootstrapAuthorization: issued.authorization }).catch(() => null);
    await vi.waitFor(() => expect(harness.hostedLaunches).toHaveLength(1), { timeout: 60_000 });
    expect(harness.hostedLaunches[0]).toEqual({ account,
      runnerBootstrap: { path: issued.authorization.bootstrapFilePath, bootstrap: issued.authorization.bootstrap } });
    // Facts only (exact shape above): no bearer or Settings read key crosses the host channel.
    await launched;
    harness.releaseAll();
    await issued.cleanupBootstrapFile();
  });
  it('delivers the exact requester Settings version and values in the authenticated launch record', { timeout: 120_000 }, async () => {
    const harness = await createHarness();
    const requesterSettings = {
      accountId: 'launch-requester', serverId: 'launch-home', sessionId: 'settings-session',
      versionFloor: 7, admitted: { version: 7, loadedAtMs: 42, values: {
        backendEnabledByTargetKey: { 'agent:happier.agent.claude/claude': true },
        sessionPendingQueueDeliveryTiming: 'after_runtime_idle' as const,
        notificationsSettingsV1: { readyIncludeMessageText: false },
      } },
    };
    const added = await harness.sessionHost.addSession({
      trackingKey: 'settings-session', argv: ['claude', '--started-by', 'daemon'], env: {}, cwd: testHome,
      launch: { requesterSettings },
    });
    expect(added.status).toBe('added');
    await vi.waitFor(() => expect(harness.hostedLaunches).toEqual([{ requesterSettings }]));
    expect(harness.hostedEnvironments[0]).not.toHaveProperty('requesterSettings');
    harness.releaseAll();
  });
  it('launches the host with the daemon\'s Home and server identity, even when the daemon environment lacks them', { timeout: 120_000 }, async () => {
    const harness = await createHarness();
    const launchesBefore = census.hostLaunchEnvironments.length;
    const a = await harness.spawnSession('session-a');
    expect(a.result).toMatchObject({ type: 'success', sessionId: 'session-a' });
    const launched = census.hostLaunchEnvironments.slice(launchesBefore);
    expect(launched).toHaveLength(1);
    expect(launched[0]).toMatchObject({
      HAPPIER_HOME_DIR: configuration.happyHomeDir,
      HAPPIER_ACTIVE_SERVER_ID: configuration.activeServerId,
    });
    // The host is tracked by its own pid (from its ready line), never the launch supervisor's.
    expect(a.record.pid).toBe(process.pid);
    harness.releaseAll();
    await a.record.hostedSession!.observed;
  });
});

describe('session host placement decision', () => {
  it.each(['linux', 'darwin', 'win32'])('uses one shared host for headless Sessions on %s', (platform) => {
    const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!;
    Object.defineProperty(process, 'platform', { ...originalPlatform, value: platform });
    try {
      const placement = createSessionHostPlacement({ processEnv: {}, logDebug: () => {} });
      const host = placement.place();
      expect(host).toBeDefined();
      expect(placement.place()).toBe(host);
    } finally {
      Object.defineProperty(process, 'platform', originalPlatform);
    }
  });
});

describe.skipIf(process.platform === 'win32')('daemon session host placement', () => {
  it('drains a sent command failure before classifying a physical host exit', async () => {
    const finishCommand = Promise.withResolvers<void>();
    const failureCause = { code: 'RUNNER_AGENT_SESSION_RUNTIME_SOURCE_MISSING',
      phase: 'client_start', failureReason: 'unknown' } as const;
    const harness = await createHarness(undefined, undefined, async () => {
      await finishCommand.promise;
      endSessionCommand(reportSessionRunnerFailure(Object.assign(new Error('fixture command failed'), { failureCause })));
    });
    try {
      const existing = new Set(hostSockets);
      const added = await harness.sessionHost.addSession({ trackingKey: 'buffered-command-failure', argv: ['codex'], env: {}, cwd: testHome });
      if (added.status !== 'added') throw new Error('Expected Session admission');
      const sockets = [...hostSockets].filter(socket => !existing.has(socket));
      expect(sockets).toHaveLength(1);
      const socket = sockets[0]!;
      const bytesBeforeEnd = socket.bytesWritten;
      const child = census.hostChildren.at(-1)!;
      let commandDelivered = false;
      let deliveredBeforeHostExit: boolean | undefined;
      void added.session.ended.then(() => { commandDelivered = true; });
      // HTTP has flushed the response to the socket when its writable side
      // finishes. Node may report the child exit before the daemon reads it.
      socket.once('finish', () => {
        deliveredBeforeHostExit = commandDelivered;
        child.signalCode = 'SIGKILL';
        child.emit('exit', null, 'SIGKILL');
      });
      finishCommand.resolve();
      await vi.waitFor(() => expect(deliveredBeforeHostExit).toBe(false));
      expect(socket.bytesWritten).toBeGreaterThan(bytesBeforeEnd);
      await expect(added.session.ended).resolves.toMatchObject({ exitCode: 1, signal: null, hostLost: false, failureCause });
      expect(added.session.hasReportedCommandEnd()).toBe(true);
    } finally {
      finishCommand.resolve();
    }
  });

  it('preserves a peer refusal for both End requests sharing one replacement Watch', async () => {
    const refuseWatch = Promise.withResolvers<void>();
    let peerAdmission: 'accept' | 'reject' | 'hold_first' = 'accept';
    let watchPending = false;
    const harness = await createHarness(undefined, async () => {
      if (peerAdmission === 'reject') return null;
      if (peerAdmission === 'hold_first' && !watchPending) {
        watchPending = true;
        await refuseWatch.promise;
        return null;
      }
      return captureProcessBirthWitness(process.pid);
    });
    try {
      const existing = new Set(hostSockets);
      const trackingKey = 'end-awaits-observation';
      const added = await harness.sessionHost.addSession({ trackingKey, argv: ['codex'], env: {}, cwd: testHome });
      if (added.status !== 'added') throw new Error('Expected Session admission');
      const sockets = [...hostSockets].filter(socket => !existing.has(socket));
      expect(sockets).toHaveLength(1);
      peerAdmission = 'reject';
      sockets[0]!.destroy();
      await expect(added.session.waitForCommandEnd()).resolves.toBe(false);

      peerAdmission = 'hold_first';
      const first = added.session.end();
      await vi.waitFor(() => expect(watchPending).toBe(true));
      const second = added.session.end();
      refuseWatch.resolve();
      await expect(Promise.all([first, second])).resolves.toEqual([
        { status: 'peer_refused' }, { status: 'peer_refused' },
      ]);
      expect(harness.hosts[0]!.host.watchSession(trackingKey)).not.toBeNull();

      peerAdmission = 'accept';
      await expect(added.session.end()).resolves.toEqual({ status: 'termination_requested' });
      await expect(added.session.ended).resolves.toMatchObject({ exitCode: 0, hostLost: false });
    } finally {
      peerAdmission = 'accept';
      refuseWatch.resolve();
      harness.releaseAll();
    }
  });

  it.each([false, true])('observes only the interrupted Session when the host stays alive (ends during reattachment: %s)', async (endsDuringWatch) => {
    const resumeWatch = Promise.withResolvers<void>();
    let holdWatch = false;
    const harness = await createHarness(undefined, async () => {
      if (holdWatch) await resumeWatch.promise;
      return captureProcessBirthWitness(process.pid);
    });
    const add = (trackingKey: string) => harness.sessionHost.addSession({ trackingKey, argv: ['codex'], env: {}, cwd: testHome });
    const existing = new Set(hostSockets);
    const first = await add('interrupted');
    if (first.status !== 'added') throw new Error('Expected first Session admission');
    const original = [...hostSockets].filter(s => !existing.has(s));
    const sibling = await add('uninterrupted');
    if (sibling.status !== 'added') throw new Error('Expected sibling admission');
    const host = harness.hosts[0]!;
    try {
      expect(original).toHaveLength(1);
      const [socket] = original;
      // Interrupt only the admitted Add response. The host still owns both commands.
      holdWatch = endsDuringWatch;
      socket!.destroy();
      if (endsDuringWatch) {
        const ended = host.host.watchSession('interrupted');
        harness.releaseSessions[0]!();
        await expect(ended).resolves.toMatchObject({ exitCode: 0 });
        resumeWatch.resolve();
      } else {
        const beforeWatch = new Set(hostSockets);
        await vi.waitFor(() => expect([...hostSockets].some(s => !beforeWatch.has(s) && s.bytesWritten > 0)).toBe(true));
        await expect(first.session.end()).resolves.toEqual({ status: 'termination_requested' });
      }
      const ends: unknown[] = [];
      void first.session.ended.then(end => ends.push(end));
      await vi.waitFor(() => expect(ends).toEqual([
        { exitCode: endsDuringWatch ? null : 0, signal: null, hostLost: false },
      ]));
      expect(first.session.hasReportedCommandEnd()).toBe(!endsDuringWatch);
      expect(harness.hostedEnvironments).toHaveLength(2);
      expect(host.host.watchSession('uninterrupted')).not.toBeNull();
      expect(host.exit).not.toHaveBeenCalled();
    } finally {
      resumeWatch.resolve();
      harness.releaseAll();
    }
    await expect(sibling.session.ended).resolves.toMatchObject({ exitCode: 0, hostLost: false });
  });

  it.each([false, true])('retains a live Session on refused Watch and observes its next Stop (adopted: %s)', { timeout: 120_000 }, async adopted => {
    let refusals = 0;
    let refuse = false;
    const owner = await createHarness(undefined, async () => {
      if (!refuse) return captureProcessBirthWitness(process.pid);
      refusals++;
      return null;
    });
    const before = new Set(hostSockets);
    const { record } = await owner.spawnSession('interrupted-command');
    const original = [...hostSockets].filter(socket => !before.has(socket) && !socket.destroyed);
    const sibling = await owner.spawnSession('other-command');
    const daemon = adopted ? await createHarness() : owner;
    const target: TrackedSession = adopted ? {
      trackingKey: record.trackingKey, pid: record.pid, happySessionId: record.happySessionId,
      processCommand: HOST_COMMAND, startedBy: 'daemon', processStartTimeMs: 1_000,
      reattachedFromDiskMarker: true, spawnOptions: { directory: testHome },
    } : record;
    const host = owner.hosts[0]!;
    try {
      let interrupted = original;
      if (adopted) {
        const existing = new Set(hostSockets);
        daemon.tracked.set(target.trackingKey, target);
        expect(daemon.adoptReattached([target])).toBe(1);
        interrupted = await vi.waitFor(() => {
          const sockets = [...hostSockets].filter(socket => !existing.has(socket) && socket.bytesWritten > 0);
          expect(sockets).toHaveLength(1);
          return sockets;
        });
      }
      daemon.setExitObserver(observeHostedStartupExit(daemon));
      const stop = createStopSession({
        trackedSessionsByKey: daemon.tracked, retireUpstreamAuthorityBeforeProcessStop: async () => true,
        waitForTrackedRunnersExit: async () => { throw new Error('Cannot wait for the shared host'); },
      });
      expect(interrupted).toHaveLength(1);
      refuse = true;
      interrupted[0]!.destroy();
      await vi.waitFor(() => expect(refusals).toBe(1));
      await expect(stop(target.happySessionId!)).resolves.toMatchObject({ status: 'incomplete' });
      expect(daemon.exits).toHaveLength(0);
      expect(daemon.tracked.get(target.trackingKey)).toBe(target);
      expect(daemon.sessionHost.isRunning?.()).toBe(true);
      expect(host.host.watchSession(target.trackingKey)).not.toBeNull();
      refuse = false;
      await expect(stop(target.happySessionId!)).resolves.toEqual({ status: 'stopped' });
      expect(target.hostedSession!.hasReportedCommandEnd()).toBe(true);
      expect(daemon.exits.map(({ exit }) => exit.trackingKey)).toEqual([target.trackingKey]);
      expect(owner.hostedEnvironments).toHaveLength(2);
      expect(host.host.watchSession(sibling.record.trackingKey)).not.toBeNull();
      expect(host.exit).not.toHaveBeenCalled();
    } finally {
      refuse = false;
      owner.releaseAll();
    }
  });

  it('returns an incomplete Stop if the command observer is unavailable after the host accepted End', { timeout: 120_000 }, async () => {
    const finish = Promise.withResolvers<void>();
    let accepted = false;
    let interrupted: import('node:net').Socket;
    const harness = await createHarness(undefined, async () => accepted ? null : captureProcessBirthWitness(process.pid), async () => {
      bindHostedSessionStop(async () => {
        accepted = true;
        interrupted.destroy();
      });
      await finish.promise;
    });
    harness.setExitObserver(observeHostedStartupExit(harness));
    const existing = new Set(hostSockets);
    try {
      const { record } = await harness.spawnSession('stop-after-watch-loss');
      const sockets = [...hostSockets].filter(socket => !existing.has(socket) && !socket.destroyed);
      expect(sockets).toHaveLength(1);
      interrupted = sockets[0]!;
      const stop = createStopSession({
        trackedSessionsByKey: harness.tracked, retireUpstreamAuthorityBeforeProcessStop: async () => true,
        waitForTrackedRunnersExit: async () => { throw new Error('Cannot wait for the shared host'); },
      });
      let result: unknown;
      void stop(record.happySessionId!).then(outcome => { result = outcome; });
      await expect.poll(() => result, { timeout: 15_000 }).toEqual({ status: 'incomplete', reason: 'runner_exit_observer_unavailable' });
      expect(accepted).toBe(true);
      expect(harness.tracked.get(record.trackingKey)).toBe(record);
      expect(harness.hosts[0]!.host.watchSession(record.trackingKey)).not.toBeNull();
      finish.resolve();
      await crashLatestHost(harness);
      await record.hostedSession!.observed;
      expect(record.hostedSession!.hasReportedCommandEnd()).toBe(false);
    } finally {
      finish.resolve();
    }
  });

  it('starts no process for a second Session and ends only the Session whose host end it observed', { timeout: 120_000 }, async () => {
    const launchesBefore = census.hostLaunches;
    const harness = await createHarness();
    const a = await harness.spawnSession('session-a');
    const b = await harness.spawnSession('session-b');

    expect(a.result).toMatchObject({ type: 'success', sessionId: 'session-a' });
    expect(b.result).toMatchObject({ type: 'success', sessionId: 'session-b' });
    // Process census: one session host process, no runner process, for two Sessions.
    expect(census.hostLaunches - launchesBefore).toBe(1);
    expect(census.runnerLaunches).toBe(0);
    expect(a.record.pid).toBe(process.pid);
    expect(b.record.pid).toBe(process.pid);
    expect(a.record.childProcess).toBeUndefined();
    // Real spawn + report + marker reattachment retain the Session's mode, not the host argv.
    const marker = await readSessionMarker(a.record.trackingKey);
    const reattached = buildTrackedSessionFromMarker({ marker: marker!, startedByFallback: 'reattached',
      spawnOptions: { directory: testHome, existingSessionId: 'session-a' }, reattachedFromDiskMarker: true });
    expect(resolveSessionRunnerRestartEligibility(reattached)).toEqual({ eligible: true, disabledReason: null });

    // Stop of A goes through the host; its end is observed for A only, never as the host's exit.
    await expect(a.record.hostedSession!.end()).resolves.toEqual({ status: 'termination_requested' });
    await a.record.hostedSession!.observed;
    expect(harness.exits).toEqual([{ pid: process.pid, exit: expect.objectContaining({ trackingKey: a.record.trackingKey }) }]);
    expect(harness.hosts[0]!.exit).not.toHaveBeenCalled();

    harness.releaseAll();
    await b.record.hostedSession!.observed;
    expect(harness.exits.map(({ exit }) => exit.trackingKey)).toEqual([a.record.trackingKey, b.record.trackingKey]);
  });

  it('settles Stop from the exact hosted end report after the endpoint retires', { timeout: 120_000 }, async () => {
    const harness = await createHarness();
    const started = await harness.spawnSession('stop-during-hosted-exit');
    const { record } = started;
    const host = harness.hosts[0]!;
    let settleExit!: () => void;
    const settlement = new Promise<void>(resolve => { settleExit = resolve; });
    const observeExit = createOnChildExited({ trackedSessionsByKey: harness.tracked, spawnResourceCleanupByKey: new Map(),
      sessionAttachCleanupByKey: new Map(), getApiMachineForSessions: readInactiveExitMachine });
    harness.setExitObserver(async (pid, exit) => {
      await settlement;
      await observeExit(pid, exit);
    });
    try {
      harness.releaseAll();
      await vi.waitFor(() => expect(harness.exits).toEqual([
        { pid: record.pid, exit: expect.objectContaining({ trackingKey: record.trackingKey, code: 0 }) },
      ]));
      host.process.emit('SIGTERM');
      await host.host.whenEnded;
      await expect(endLocalSessionHostSession({ hostPid: record.pid, trackingKey: record.trackingKey }))
        .resolves.toEqual({ status: 'host_unavailable' });
      const stop = createStopSession({
        trackedSessionsByKey: harness.tracked,
        waitForTrackedRunnersExit: async () => { throw new Error('Hosted Stop must use its Session end observer'); },
        retireUpstreamAuthorityBeforeProcessStop: async () => {
          expect(harness.tracked.get(record.trackingKey)).toBe(record);
          return true;
        },
      });
      const stopping = stop(record.happySessionId!);
      // The daemon needs the exact command end plus the existing lifecycle settlement.
      await expect(Promise.race([stopping, new Promise(resolve => setTimeout(() => resolve('pending'), 100))]))
        .resolves.toBe('pending');
      settleExit();
      await expect(stopping).resolves.toEqual({ status: 'stopped' });
      expect(harness.tracked.has(record.trackingKey)).toBe(false);
    } finally {
      settleExit();
      harness.releaseAll();
      await record.hostedSession!.observed;
    }
  });

  it('reports an early hosted startup Stop refusal and shares the accepted retry while a sibling starts', { timeout: 120_000 }, async () => {
    const registerStop = Promise.withResolvers<void>();
    const stopReady = Promise.withResolvers<void>();
    const stopRequested = Promise.withResolvers<void>();
    const finishCommand = Promise.withResolvers<void>();
    const finishSibling = Promise.withResolvers<void>();
    const onStop = vi.fn(async () => {
      stopRequested.resolve();
      await finishCommand.promise;
    });
    let refuseNextCaller = false;
    const readCaller = async () => {
      if (!refuseNextCaller) return captureProcessBirthWitness(process.pid);
      refuseNextCaller = false;
      return null;
    };
    const harness = await createHarness(undefined, readCaller, async () => {
      if (sessionProcessEnvironment().HAPPIER_TEST_STARTUP_STOP_SIBLING) {
        await finishSibling.promise;
        return;
      }
      await registerStop.promise;
      bindHostedSessionStop(onStop);
      stopReady.resolve();
      await finishCommand.promise;
    });
    harness.setExitObserver(observeHostedStartupExit(harness));
    const stop = createStopSession({ trackedSessionsByKey: harness.tracked });
    const targetId = 'stop-before-hosted-registration';
    const siblingId = 'sibling-during-hosted-stop';
    const consumer = await startManagedProviderConsumerApplication({
      signal: new AbortController().signal,
      endpointUrl: 'https://provider.test/v1/messages',
      credentialTransport: { destination: { kind: 'httpHeader', name: 'Authorization', format: 'bearer' } },
      request: async () => ({ ok: true, response: {
        ok: true, status: 200, statusText: 'OK', headers: {},
        body: new Response('provider available').body!,
      } }),
    });
    const closeConsumer = vi.fn(consumer.cleanup);
    const resources = createProviderLaunchResourceScope();
    resources.register(closeConsumer);
    const useConsumer = async () => {
      const response = await fetch(consumer.endpointUrl, { headers: { authorization: consumer.renderedCredential } });
      expect(response.status).toBe(200);
      return await response.text();
    };
    try {
      const target = await startUnacknowledgedHostedSession(harness, targetId, undefined, resources);
      const commandSecretTarget = admitHostedCommandSecret(harness, target.record);
      const sibling = await startUnacknowledgedHostedSession(harness, siblingId, { HAPPIER_TEST_STARTUP_STOP_SIBLING: '1' });
      const host = harness.hosts[0]!;
      expect(target.record.pid).toBe(sibling.record.pid);
      expect(await useConsumer()).toBe('provider available');
      let refusal: unknown;
      refuseNextCaller = true;
      void stop(targetId).then(result => { refusal = result; });
      await expect.poll(() => refusal, { timeout: 15_000 }).toEqual({ status: 'incomplete', reason: 'runner_signal_incomplete' });
      expect(harness.tracked.get(target.record.trackingKey)).toBe(target.record);
      expect(host.host.watchSession(target.record.trackingKey)).not.toBeNull();
      expect(await useConsumer()).toBe('provider available');
      const commandSecretPath = await deliverHostedCommandSecret(commandSecretTarget);

      registerStop.resolve();
      await stopReady.promise;
      const stopping = Promise.all([stop(targetId), stop(targetId)]);
      await stopRequested.promise;
      expect(harness.tracked.get(target.record.trackingKey)).toBe(target.record);
      finishCommand.resolve();
      await expect(stopping).resolves.toEqual([{ status: 'stopped' }, { status: 'stopped' }]);
      expect(onStop).toHaveBeenCalledOnce();
      await expect(target.pending).resolves.toMatchObject({ type: 'error' });
      expect(harness.tracked.has(target.record.trackingKey)).toBe(false);
      expect(consumer.isCurrent()).toBe(false);
      expect(closeConsumer).toHaveBeenCalledOnce();
      await expect(readFile(commandSecretPath)).rejects.toMatchObject({ code: 'ENOENT' });

      expect(harness.awaiters.has(sibling.record.trackingKey)).toBe(true);
      expect(host.host.watchSession(sibling.record.trackingKey)).not.toBeNull();
      expect(host.exit).not.toHaveBeenCalled();
      await harness.report(siblingId, { hostPid: sibling.record.pid, path: testHome, startedBy: 'daemon' } as Metadata,
        undefined, undefined, sibling.record.trackingKey);
      await expect(sibling.pending).resolves.toMatchObject({ type: 'success', sessionId: siblingId });
    } finally {
      registerStop.resolve();
      finishCommand.resolve();
      finishSibling.resolve();
      await consumer.cleanup();
    }
  });

  it.each(['startup', 'ready'] as const)('retries retained %s hosted exit cleanup on explicit Stop', { timeout: 120_000 }, async (phase) => {
    const finishTarget = Promise.withResolvers<void>();
    const finishSibling = Promise.withResolvers<void>();
    const stopReady = Promise.withResolvers<void>();
    const endTarget = vi.fn(async () => { finishTarget.resolve(); });
    const failureCause = { code: 'RUNNER_AGENT_SESSION_RUNTIME_SOURCE_MISSING',
      phase: 'client_start' as const, failureReason: 'unknown' as const };
    const harness = await createHarness(undefined, undefined, async () => {
      if (sessionProcessEnvironment().HAPPIER_TEST_EXIT_CLEANUP_SIBLING) {
        await finishSibling.promise;
        return;
      }
      bindHostedSessionStop(endTarget);
      stopReady.resolve();
      await finishTarget.promise;
      endSessionCommand(reportSessionRunnerFailure(Object.assign(new Error('Runner failed'), { failureCause })));
    });
    harness.setExitObserver(observeHostedStartupExit(harness));
    const sessionId = `hosted-retry-exit-cleanup-${phase}`;
    const stop = createStopSession({
      trackedSessionsByKey: harness.tracked, onChildExited: harness.onChildExited,
      waitForTrackedRunnersExit: async () => { throw new Error('Hosted Stop must use its Session end observer'); },
    });
    const processAction = createSessionProcessActionLifecycle({
      trackedSessionsByKey: harness.tracked, stopSession: stop,
      markStopRequested: () => {}, prepareStopIntent: async () => {}, endWaitingStart: async () => {}, registerPhysicalStopEffect: () => {},
    });
    const resource = join(testHome, `${sessionId}-resource`);
    try {
      const sibling = await harness.spawnSession(`${sessionId}-sibling`, { HAPPIER_TEST_EXIT_CLEANUP_SIBLING: '1' });
      const target = phase === 'startup'
        ? await startUnacknowledgedHostedSession(harness, sessionId)
        : await harness.spawnSession(sessionId);
      const { record } = target;
      await stopReady.promise;
      expect(harness.hosts).toHaveLength(1);
      expect(record.pid).toBe(sibling.record.pid);
      expect(sibling.result).toMatchObject({ type: 'success' });
      if ('result' in target) expect(target.result).toMatchObject({ type: 'success', sessionId });
      if (record.processStartTimeMs === undefined) throw new Error('Expected the hosted process birth');
      const targetStop = { sessionId, pid: record.pid, start: { startTimeMs: record.processStartTimeMs } };
      const host = harness.hosts[0]!;
      await writeFile(resource, 'owned by the target');
      const cleanup = vi.fn(async () => { await rm(resource); })
        .mockRejectedValueOnce(Object.assign(new Error('Temporary file removal failure'), { code: 'EBUSY' }));
      expect(registerSessionSpawnResourceCleanup({
        trackingKey: record.trackingKey, spawnResourceCleanupByKey: harness.spawnResourceCleanupByKey,
        isCurrentOwner: () => harness.tracked.get(record.trackingKey) === record, cleanup,
      })).not.toBeNull();

      const firstReason = phase === 'startup' ? 'runner_signal_incomplete' : 'runner_exit_timeout';
      await expect(processAction.stopExactSession(targetStop)).resolves.toEqual({ status: 'incomplete', reason: firstReason });
      expect(harness.tracked.get(record.trackingKey)).toBe(record);
      expect(host.host.watchSession(record.trackingKey)).toBeNull();
      expect(harness.exits).toEqual([{ pid: record.pid, exit: expect.objectContaining({ trackingKey: record.trackingKey, failureCause }) }]);
      await expect(readFile(resource, 'utf8')).resolves.toBe('owned by the target');

      await expect(processAction.stopExactSession(targetStop)).resolves.toEqual({ status: 'stopped' });
      expect(harness.tracked.has(record.trackingKey)).toBe(false);
      expect(harness.exits).toEqual([harness.exits[0], harness.exits[0]]);
      await expect(readFile(resource)).rejects.toMatchObject({ code: 'ENOENT' });
      expect(endTarget).toHaveBeenCalledOnce();
      expect(harness.tracked.get(sibling.record.trackingKey)).toBe(sibling.record);
      expect(host.host.watchSession(sibling.record.trackingKey)).not.toBeNull();
      expect(host.exit).not.toHaveBeenCalled();
    } finally {
      finishTarget.resolve();
      finishSibling.resolve();
      await rm(resource, { force: true });
    }
  });

  it('preserves ready hosted command-secret delivery when Stop is definitively refused', { timeout: 120_000 }, async () => {
    const finishCommand = Promise.withResolvers<void>();
    let refuseNextCaller = false;
    const readCaller = async () => {
      if (!refuseNextCaller) return captureProcessBirthWitness(process.pid);
      refuseNextCaller = false;
      return null;
    };
    const harness = await createHarness(undefined, readCaller, async () => { await finishCommand.promise; });
    harness.setExitObserver(observeHostedStartupExit(harness));
    const sessionId = 'ready-hosted-stop-refused';
    const { record, result } = await harness.spawnSession(sessionId);
    try {
      expect(result).toMatchObject({ type: 'success', sessionId });
      const target = admitHostedCommandSecret(harness, record);
      const before = await deliverHostedCommandSecret(target);
      const stop = createStopSession({
        trackedSessionsByKey: harness.tracked,
        retireUpstreamAuthorityBeforeProcessStop: trackingKey => retireUpstreamAuthorityBeforeProcessStop({
          trackingKey, spawnResourceCleanupByKey: harness.spawnResourceCleanupByKey,
        }),
      });
      const processAction = createSessionProcessActionLifecycle({
        trackedSessionsByKey: harness.tracked, stopSession: stop,
        markStopRequested: () => {}, prepareStopIntent: async () => {}, endWaitingStart: async () => {}, registerPhysicalStopEffect: () => {},
      });
      if (record.processStartTimeMs === undefined) throw new Error('Expected the hosted process birth');
      refuseNextCaller = true;
      await expect(processAction.stopExactSession({ sessionId, pid: record.pid, start: { startTimeMs: record.processStartTimeMs } }))
        .resolves.toEqual({ status: 'incomplete', reason: 'runner_signal_incomplete' });
      const after = await deliverHostedCommandSecret(target);
      await expect(readFile(before, 'utf8')).resolves.toBe('hosted-command-secret-fixture');

      finishCommand.resolve();
      await record.hostedSession!.observed;
      await expect(readFile(before)).rejects.toMatchObject({ code: 'ENOENT' });
      await expect(readFile(after)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      finishCommand.resolve();
      await record.hostedSession!.observed;
    }
  });

  it('keeps command-secret delivery fenced when an overlapping hosted Stop accepts termination', { timeout: 120_000 }, async () => {
    const firstEndArrived = Promise.withResolvers<void>();
    const refuseFirstEnd = Promise.withResolvers<void>();
    const terminationRequested = Promise.withResolvers<void>();
    const finishCommand = Promise.withResolvers<void>();
    let holdNextEnd = false;
    const harness = await createHarness(undefined, async () => {
      if (holdNextEnd) {
        holdNextEnd = false;
        firstEndArrived.resolve();
        await refuseFirstEnd.promise;
        return null;
      }
      return captureProcessBirthWitness(process.pid);
    }, async () => {
      bindHostedSessionStop(async () => { terminationRequested.resolve(); });
      await finishCommand.promise;
    });
    harness.setExitObserver(observeHostedStartupExit(harness));
    const sessionId = 'ready-hosted-overlapping-stop';
    const { record, result } = await harness.spawnSession(sessionId);
    try {
      expect(result).toMatchObject({ type: 'success', sessionId });
      const target = admitHostedCommandSecret(harness, record);
      const stop = createStopSession({
        trackedSessionsByKey: harness.tracked,
        waitForTrackedRunnersExit: async () => { throw new Error('Hosted Stop must use its Session end observer'); },
      });
      holdNextEnd = true;
      const refused = stop(sessionId);
      await firstEndArrived.promise;
      const accepted = stop(sessionId);
      await terminationRequested.promise;
      refuseFirstEnd.resolve();
      await expect(refused).resolves.toEqual({ status: 'incomplete', reason: 'runner_signal_incomplete' });
      await expect(target.deliver({ variable: 'API_TOKEN', value: 'overlapping-stop-fixture' }))
        .resolves.toMatchObject({ ok: false, errorCode: 'target_unavailable' });
      finishCommand.resolve();
      await expect(accepted).resolves.toEqual({ status: 'stopped' });
    } finally {
      refuseFirstEnd.resolve();
      finishCommand.resolve();
      await record.hostedSession!.observed;
    }
  });

  it('completes shutdown drain with incomplete retirement when the hosted startup refuses Stop', { timeout: 120_000 }, async () => {
    const finishCommand = Promise.withResolvers<void>();
    let refuseNextCaller = false;
    const readCaller = async () => {
      if (!refuseNextCaller) return captureProcessBirthWitness(process.pid);
      refuseNextCaller = false;
      return null;
    };
    const harness = await createHarness(undefined, readCaller, async () => { await finishCommand.promise; });
    harness.setExitObserver(observeHostedStartupExit(harness));
    try {
      const { record, pending } = await startUnacknowledgedHostedSession(harness, 'drain-before-hosted-registration');
      const incomplete = { type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.SPAWN_FAILED, errorMessage: 'Incomplete startup retirement' } as const;
      const drain = createBeforeShutdownDrain({
        trackedSessionsByKey: harness.tracked, spawnAwaiterByKey: harness.awaiters,
        spawnResultResolverByKey: harness.resolvers, spawnWebhookTimeoutByKey: harness.timeouts,
        shutdownSpawnDrainGraceMs: 0, shutdownSpawnDrainPollMs: 0, getApiMachineForSessions: () => null,
        buildUnexpectedSpawnResult: errorMessage => ({ type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.UNEXPECTED, errorMessage }),
        buildIncompleteRetirementResult: () => incomplete,
      });
      let drained = false;
      refuseNextCaller = true;
      void drain().then(() => { drained = true; });
      await expect.poll(() => drained, { timeout: 15_000 }).toBe(true);
      await expect(pending).resolves.toEqual(incomplete);
      expect(harness.awaiters.has(record.trackingKey)).toBe(false);
      expect(harness.tracked.get(record.trackingKey)).toBe(record);
      expect(harness.hosts[0]!.host.watchSession(record.trackingKey)).not.toBeNull();
    } finally {
      finishCommand.resolve();
    }
  });

  it('settles hosted startup Stop when the exact command end races its refusal', { timeout: 120_000 }, async () => {
    const finishCommand = Promise.withResolvers<void>();
    const sawExit = Promise.withResolvers<void>();
    const settleExit = Promise.withResolvers<void>();
    let onNextPeerRead: (() => Promise<void>) | undefined;
    const harness = await createHarness(undefined, async () => {
      const onRead = onNextPeerRead;
      onNextPeerRead = undefined;
      await onRead?.();
      return captureProcessBirthWitness(process.pid);
    }, async () => { await finishCommand.promise; });
    const observeExit = observeHostedStartupExit(harness);
    harness.setExitObserver(async (pid, exit) => {
      sawExit.resolve();
      await settleExit.promise;
      await observeExit(pid, exit);
    });
    const sessionId = 'hosted-startup-stop-end-race';
    try {
      const { record, pending } = await startUnacknowledgedHostedSession(harness, sessionId);
      onNextPeerRead = async () => {
        finishCommand.resolve();
        await sawExit.promise;
      };
      const stop = createStopSession({ trackedSessionsByKey: harness.tracked });
      const stopping = stop(sessionId);
      await sawExit.promise;
      expect(record.hostedSession!.hasReportedCommandEnd()).toBe(true);
      expect(harness.tracked.get(record.trackingKey)).toBe(record);
      settleExit.resolve();
      await expect(stopping).resolves.toEqual({ status: 'stopped' });
      await expect(pending).resolves.toMatchObject({ type: 'error' });
      expect(harness.tracked.has(record.trackingKey)).toBe(false);
    } finally {
      finishCommand.resolve();
      settleExit.resolve();
    }
  });

  it('reports incomplete when only the hosted startup Stop response is lost, then observes the command end', { timeout: 120_000 }, async () => {
    const finishCommand = Promise.withResolvers<void>();
    const finishSibling = Promise.withResolvers<void>();
    const droppedResponse = Promise.withResolvers<boolean>();
    let watchSockets: ReadonlySet<import('node:net').Socket>;
    const harness = await createHarness(undefined, undefined, async () => {
      if (sessionProcessEnvironment().HAPPIER_TEST_STARTUP_STOP_SIBLING) {
        await finishSibling.promise;
        return;
      }
      bindHostedSessionStop(async () => {
        // This is the one new socket, serving End. Keep both Add/Watch connections alive.
        const endSockets = [...hostSockets].filter(socket => !watchSockets.has(socket));
        if (endSockets.length === 1) endSockets[0]!.destroy();
        droppedResponse.resolve(endSockets.length === 1);
      });
      await finishCommand.promise;
    });
    harness.setExitObserver(observeHostedStartupExit(harness));
    const closeResource = vi.fn();
    const resources = createProviderLaunchResourceScope();
    resources.register(closeResource);
    const targetId = 'hosted-startup-stop-lost-reply';
    const siblingId = 'sibling-during-lost-stop-reply';
    try {
      const target = await startUnacknowledgedHostedSession(harness, targetId, undefined, resources);
      const sibling = await startUnacknowledgedHostedSession(harness, siblingId, { HAPPIER_TEST_STARTUP_STOP_SIBLING: '1' });
      const host = harness.hosts[0]!;
      const commandSecretTarget = admitHostedCommandSecret(harness, target.record);
      watchSockets = new Set(hostSockets);
      let outcome: unknown;
      const stop = createStopSession({ trackedSessionsByKey: harness.tracked });
      void stop(targetId).then(result => { outcome = result; });
      await expect(droppedResponse.promise).resolves.toBe(true);
      await expect.poll(() => outcome, { timeout: 15_000 }).toEqual({ status: 'incomplete', reason: 'runner_signal_incomplete' });
      expect(harness.tracked.get(target.record.trackingKey)).toBe(target.record);
      expect(closeResource).not.toHaveBeenCalled();
      await expect(commandSecretTarget.deliver({ variable: 'API_TOKEN', value: 'uncertain-stop-fixture' }))
        .resolves.toMatchObject({ ok: false, errorCode: 'target_unavailable' });

      finishCommand.resolve();
      await target.record.hostedSession!.observed;
      expect(target.record.hostedSession!.hasReportedCommandEnd()).toBe(true);
      expect(harness.tracked.has(target.record.trackingKey)).toBe(false);
      expect(closeResource).toHaveBeenCalledOnce();
      await expect(target.pending).resolves.toMatchObject({ type: 'error' });
      expect(host.exit).not.toHaveBeenCalled();
      expect(host.host.watchSession(sibling.record.trackingKey)).not.toBeNull();
      await harness.report(siblingId, { hostPid: sibling.record.pid, path: testHome, startedBy: 'daemon' } as Metadata,
        undefined, undefined, sibling.record.trackingKey);
      await expect(sibling.pending).resolves.toMatchObject({ type: 'success', sessionId: siblingId });
    } finally {
      finishCommand.resolve();
      finishSibling.resolve();
    }
  });

  it('reports incomplete hosted startup Stop when the host disappears before reporting command end', { timeout: 120_000 }, async () => {
    const stopRequested = Promise.withResolvers<void>();
    const finishCommand = Promise.withResolvers<void>();
    const harness = await createHarness(undefined, undefined, async () => {
      bindHostedSessionStop(async () => { stopRequested.resolve(); });
      await finishCommand.promise;
    });
    harness.setExitObserver(observeHostedStartupExit(harness));
    const sessionId = 'hosted-startup-stop-host-loss';
    try {
      const { record, pending } = await startUnacknowledgedHostedSession(harness, sessionId);
      const stop = createStopSession({ trackedSessionsByKey: harness.tracked });
      const stopping = stop(sessionId);
      await stopRequested.promise;
      await crashLatestHost(harness);
      await expect(stopping).resolves.toEqual({ status: 'incomplete', reason: 'runner_signal_incomplete' });
      await expect(pending).resolves.toMatchObject({ type: 'error' });
      expect(record.hostedSession!.hasReportedCommandEnd()).toBe(false);
    } finally {
      finishCommand.resolve();
    }
  });

  it('refuses Stop completion when a hosted watch channel is lost without a command-end report', { timeout: 120_000 }, async () => {
    let onNextPeerRead: (() => Promise<void>) | undefined;
    const harness = await createHarness(undefined, async () => {
      const onRead = onNextPeerRead;
      onNextPeerRead = undefined;
      await onRead?.();
      return captureProcessBirthWitness(process.pid);
    });
    const { record } = await harness.spawnSession('stop-during-host-loss');
    const host = harness.hosts[0]!;
    const hosted = record.hostedSession!;
    harness.setExitObserver(observeHostedStartupExit(harness));
    const stop = createStopSession({
      trackedSessionsByKey: harness.tracked,
      waitForTrackedRunnersExit: async () => { throw new Error('Hosted Stop must use its Session end observer'); },
    });
    try {
      onNextPeerRead = async () => {
        expect(harness.tracked.get(record.trackingKey)).toBe(record);
        await crashLatestHost(harness);
      };
      await expect(stop(record.happySessionId!)).resolves.toEqual({
        status: 'incomplete', reason: 'runner_signal_incomplete',
      });
      await hosted.observed;
      expect(harness.tracked.has(record.trackingKey)).toBe(false);
      expect(hosted.hasReportedCommandEnd()).toBe(false);
    } finally {
      harness.releaseAll();
      host.process.emit('SIGTERM');
      await host.host.whenEnded;
    }
  });

  it('admits an idle hosted Session when its Linux scope belongs to Happier', { timeout: 120_000 }, async () => {
    const runtime = await createAdmittedPluginRuntimeFixture({ controller: pluginReloadController,
      runtimeOptions: { pluginIds: ['happier.agent.claude'] } });
    const harness = await createHarness();
    let hosted: TrackedSession | undefined;
    try {
      const sessionId = 'guard-idle-hosted';
      const { record, result } = await harness.spawnSession(sessionId);
      hosted = record;
      expect(result).toMatchObject({ type: 'success', sessionId });
      const marker = await readSessionMarker(record.trackingKey);
      expect(marker).toMatchObject({ pid: record.pid, happySessionId: sessionId, processCommand: HOST_COMMAND });
      if (record.processStartTimeMs === undefined) throw new Error('Expected witnessed host birth');
      const daemonPid = SUPERVISOR_PID + 1;
      const platform = 'linux';
      const daemonScopeKey = resolveProcessOwnerScopeKey(testHome, platform);
      const ownerTag = formatProcessOwnerTag({ happierHomeDir: testHome, owner: { kind: 'happier' }, platform });
      const scope = createHappierLinuxScopeName(ownerTag);
      const principal = { kind: 'uid', value: '1000' } as const;
      // Idle time starts when this daemon accepted the Session's runner.
      const acceptedAt = record.sessionAcceptedAtMs;
      if (acceptedAt === undefined) throw new Error('Expected an accepted Session');
      const now = acceptedAt + 1;
      // Only native observation is simulated. Spawn, marker publication, process custody and Guard read the real Session.
      const runtimeOwnership = createProcessOwnershipRuntime({ platform, selfPid: daemonPid, daemonScopeKey,
        listRoots: snapshot => listHappierProcessRoots({ snapshot, platform, selfPid: daemonPid, daemonScopeKey,
          bootTimeMs: 0, trackedSessions: harness.tracked.values() }) });
      const ownership = await runtimeOwnership.resolveSnapshot({ status: 'ok', capturedAtMs: now, logicalCpus: 1, rows: [
        { pid: daemonPid, ppid: 1, start: { startTimeMs: 1 }, principal, name: 'happier', ownerTag, memory: null, cpuTimeUs: null },
        { pid: record.pid, ppid: daemonPid, start: { startTimeMs: record.processStartTimeMs }, principal,
          name: 'happier', ownerTag, cgroup: `/user.slice/${scope}`, memory: null, cpuTimeUs: null },
      ] });
      const inventory = { coverage: 'complete' as const, items: (['session', 'input', 'agents', 'attention'] as const)
        .map(category => ({ category, ownerRef: record, state: 'settled' as const, settledAt: 1,
          attribution: { kind: 'unknown' as const } })) };
      const readFacts = createReadGuardFacts({ trackedSessions: () => harness.tracked.values(), readBrowsers: () => [],
        readInventory: async () => inventory,
        readServices: async () => normalizeLocalServiceScan({ machineId: 'm', now, previous: null,
          workspaces: [], ownership: [], listeners: [], processes: new Map() }),
        readSessionEligibility: tracked => evaluateSessionEligibility({ tracked, inventory, draft: { status: 'absent' }, resume: {
          sessionId, rawSession: { machineId: 'm', path: testHome },
          metadata: { runtimeDescriptorV1: { v: 1, agentId: 'claude', agent: { backendMode: 'agentSdk' } },
            machineId: 'm', path: testHome, flavor: 'claude', claudeSessionId: 'native-resume' },
        } }),
      });
      const facts = await readFacts({ ownership, inventory });
      const target = facts.targets.find(target => target.kind === 'session');
      expect(target).toMatchObject({ eligibility: { eligible: true }, root: { live: true, pid: record.pid } });
      const idlePlan = planIdleSessions({ ...facts, policy: { enabled: true, afterMs: 60_000, warnBeforeMs: 0 },
        now, keepRunningAnchors: new Map() });
      const pressurePlan = planGuard({ ...facts, policy: MachineGuardPolicyV1Schema.parse({}).memoryGuard, now });
      expect({ idleStopAt: idlePlan.items.map(item => item.stopAt), exclusion: pressurePlan.ladder.excluded[0]?.reason })
        .toEqual({ idleStopAt: [acceptedAt + 60_000], exclusion: 'footprint_unknown' });
    } finally {
      harness.releaseAll();
      await hosted?.hostedSession?.observed;
      await runtime.dispose();
    }
  });

  it.each(['launched', 'reattached'] as const)('refreshes only the selected Session in a shared host (%s)', { timeout: 120_000 }, async placement => {
    const first = await createHarness();
    const a = await first.spawnSession('refresh-a');
    const b = await first.spawnSession('refresh-b');
    const liveHost = first.hosts.at(-1)!;
    const launchesBeforeRefresh = census.hostLaunches;
    let daemon = first;
    let selected = a.record;
    let peer = b.record;
    if (placement === 'reattached') {
      daemon = await createHarness();
      const reattached: TrackedSession[] = [a.record, b.record].map(record => ({
        trackingKey: record.trackingKey, pid: record.pid, happySessionId: record.happySessionId,
        startedBy: 'daemon', processStartTimeMs: 1_000, processCommand: HOST_COMMAND,
        reattachedFromDiskMarker: true, spawnOptions: { directory: testHome },
      }));
      for (const session of reattached) daemon.tracked.set(session.trackingKey, session);
      expect(daemon.adoptReattached(reattached)).toBe(2);
      [selected, peer] = [reattached[0]!, reattached[1]!];
    }
    // Model the OS signal boundary without ever signalling this test process.
    // The old PID restart path terminates the real in-process host and its peers.
    const processKill = process.kill.bind(process);
    const kill = vi.spyOn(process, 'kill').mockImplementation((pid, signal) => {
      if (signal === 'SIGTERM' && Math.abs(pid) === process.pid) {
        liveHost.process.emit('SIGTERM');
        return true;
      }
      return processKill(pid, signal);
    });
    try {
      await expect(requestConnectedServiceSessionRestartSignal({
        pid: selected.pid, delayMs: 0, preferProcessGroup: true,
        hostedSession: selected.hostedSession,
        onSignalFailure: error => { throw error; },
      })).resolves.toEqual({ status: 'requested' });
      expect(kill.mock.calls.filter(([, signal]) => signal === 'SIGTERM')).toEqual([]);
      await selected.hostedSession!.observed;
      expect(daemon.exits.map(({ exit }) => exit.trackingKey)).toEqual([selected.trackingKey]);
      expect(liveHost.exit).not.toHaveBeenCalled();

      const replacement = await daemon.spawnSession('refresh-a');
      expect(replacement.result).toMatchObject({ type: 'success', sessionId: 'refresh-a' });
      expect(replacement.record.trackingKey).not.toBe(selected.trackingKey);
      expect(replacement.record.pid).toBe(peer.pid);
      expect(census.hostLaunches).toBe(launchesBeforeRefresh);
      expect(daemon.exits.map(({ exit }) => exit.trackingKey)).toEqual([selected.trackingKey]);
      first.releaseAll();
      daemon.releaseAll();
      await Promise.all([peer.hostedSession!.observed, replacement.record.hostedSession!.observed]);
    } finally {
      kill.mockRestore();
      first.releaseAll();
      daemon.releaseAll();
    }
  });

  it.each(['plain', 'e2ee'] as const)('Stop retires only its Session while the shared host stays alive (%s)', { timeout: 120_000 }, async accountMode => {
    const harness = await createHarness();
    const a = await harness.spawnSession('stop-ready');
    const b = await harness.spawnSession('stop-never-ready');
    const c = await harness.spawnSession('stop-publication-refused');
    const secret = new Uint8Array(32).fill(7);
    const credentials = { token: 'fixture', encryption: accountMode === 'e2ee' ? { type: 'legacy' as const, secret } : null };
    const accountCurrentness = { mode: accountMode, version: 1, signingKeyFingerprint: null,
      contentKeyFingerprint: accountMode === 'e2ee'
        ? convertContentPublicKeyFingerprintToAccountEncryptionMigrateKeyFingerprintV1(
          createAccountScopedCryptoMaterialSnapshotV1({ accountEncryptionMode: 'e2ee', material: { type: 'legacy', secret } }).contentPublicKeyFingerprint)
        : null, updatedAt: 1 };
    const rawSessions = new Map([a, b, c].map(({ record }) => {
      const sessionId = record.happySessionId!;
      const fields = buildSessionMetadataEnvelopeFields({ writePolicy: admitAccountWritePolicy({ mode: accountMode, accountScopedWriteV2At: null }), credentials, accountEncryptionMode: accountMode, agentState: null,
        metadata: { path: testHome, hostPid: record.pid, hostProcessStartTimeMs: record.processStartTimeMs,
          ...(record === a.record ? { lifecycleState: 'running', lifecycleStateSince: 1, machineId: 'machine-1',
            flavor: 'claude', claudeSessionId: 'native-stop-ready',
            runtimeDescriptorV1: { v: 1, agentId: 'claude', agent: {}, nativeExternalTranscriptSource: {
              machineId: 'machine-1', remoteSessionId: 'native-stop-ready',
              source: { kind: 'claudeConfig', configDir: testHome, projectId: 'stop-ready' },
            } } } : {}) },
        ...(accountMode === 'e2ee' ? { storedContentMode: 'e2ee', encryptionKey: secret, encryptionVariant: 'legacy' }
          : { storedContentMode: 'plain' }) });
      return [sessionId, createSessionRecordFixture({ id: sessionId, encryptionMode: accountMode, active: false,
        share: null, metadataLayoutVersion: 1, metadataVersion: 1, metadata: fields.sharedMetadata.ciphertext,
        ownerMetadata: fields.ownerMetadata, agentState: fields.agentState })] as const;
    }));
    // HTTP/socket carriers are boundaries. Session-host transport, Session end,
    // exit custody, metadata encryption/publication and Stop all remain real.
    const get = vi.spyOn(axios, 'get').mockImplementation(async url => ({ status: 200,
      data: String(url).includes('/v2/sessions/')
        ? { session: rawSessions.get(new URL(String(url)).pathname.split('/').at(-1)!) } : accountCurrentness }));
    const patch = vi.spyOn(axios, 'patch').mockImplementation(async (url, body) => {
      const raw = [...rawSessions.values()].find(session => String(url).includes(session.id));
      if (!raw) throw new Error('Unknown fixture Session');
      const mutation = SessionMetadataTuplePatchV1Schema.parse(body);
      if (mutation.mode !== 'owner') throw new Error('Expected owner metadata publication');
      if (raw.id === c.record.happySessionId) {
        throw new axios.AxiosError('Private fixture publication refusal', 'ERR_BAD_REQUEST', undefined, undefined,
          { status: 403, statusText: 'Forbidden', data: {}, headers: {}, config: { headers: new axios.AxiosHeaders() } });
      }
      raw.ownerMetadata = mutation.ownerMetadata;
      raw.metadataVersion++;
      return { status: 200, data: { success: true, metadataLayoutVersion: 1,
        sharedMetadata: { version: raw.metadataVersion }, agentState: { version: raw.agentStateVersion } } };
    });
    const onExit = createOnChildExited({ trackedSessionsByKey: harness.tracked, spawnResourceCleanupByKey: new Map(),
      sessionAttachCleanupByKey: new Map(), getApiMachineForSessions: readInactiveExitMachine });
    harness.setExitObserver(onExit);
    const stop = createStopSession({ trackedSessionsByKey: harness.tracked,
      waitForTrackedRunnersExit: ({ runners }) => waitForTrackedRunnerProcessesExit({
        runners, timeoutMs: 0, pollIntervalMs: 0 }),
      retireAbsentTerminalControlServiceability: ({ sessionId, trackedSession, stoppedAt }) =>
        retireStoppedPlainRunnerControlServiceability({ sessionId, trackedSession,
          publishRetirement: expectedRunner => retireExactTerminalControlServiceability({
            credentials, sessionId, terminalMode: 'plain', expectedRunner, stoppedAt }) }),
    });
    try {
      await expect(stop(a.record.happySessionId!)).resolves.toEqual({ status: 'stopped' });
      expect(tryDecryptSessionOwnerMetadataView({ credentials, accountEncryptionMode: accountMode,
        rawSession: rawSessions.get(a.record.happySessionId!)! })).toMatchObject({ lifecycleState: 'stopped',
          terminal: { mode: 'plain', controlServiceabilityV1: { retired: true, nativeWriterSessionEndV1: {
            kind: 'happier_managed_process_state', sessionId: a.record.happySessionId,
            agentId: 'claude', address: { machineId: 'machine-1', remoteSessionId: 'native-stop-ready',
              source: { kind: 'claudeConfig', configDir: testHome, projectId: 'stop-ready' } },
            pid: b.record.pid, startedAtMs: a.record.processStartTimeMs,
          } } } });
      expect(harness.tracked.has(a.record.trackingKey)).toBe(false);
      expect(harness.tracked.has(b.record.trackingKey)).toBe(true);
      expect(harness.hosts[0]!.host.watchSession(b.record.trackingKey)).not.toBeNull();
      expect(harness.hosts[0]!.exit).not.toHaveBeenCalled();
      await expect(stop(c.record.happySessionId!)).resolves.toMatchObject({
        status: 'incomplete', reason: 'terminal_control_serviceability_retirement_failed', effectAttempted: true,
        failureCause: { phase: 'stop.plain_control_serviceability_retirement', errorClass: 'AxiosError',
          errorCode: null, httpStatus: 403 },
      });
      expect(harness.tracked.has(c.record.trackingKey)).toBe(false);
      expect(harness.hosts[0]!.host.watchSession(b.record.trackingKey)).not.toBeNull();
      expect(harness.hosts[0]!.exit).not.toHaveBeenCalled();
      // Stop consumes the last Session's end report while the host stays available.
      await expect(stop(b.record.happySessionId!)).resolves.toEqual({ status: 'stopped' });
      expect(tryDecryptSessionOwnerMetadataView({ credentials, accountEncryptionMode: accountMode,
        rawSession: rawSessions.get(b.record.happySessionId!)! })).toMatchObject({ lifecycleState: 'stopped',
          terminal: { mode: 'plain', controlServiceabilityV1: { retired: true } } });
      expect(harness.tracked.size).toBe(0);
      expect(harness.hosts[0]!.exit).not.toHaveBeenCalled();
    } finally {
      harness.releaseAll();
      await Promise.all([a.record.hostedSession!.observed, b.record.hostedSession!.observed, c.record.hostedSession!.observed]);
      get.mockRestore(); patch.mockRestore();
    }
  });

  it.each([
    { mode: 'direct', reason: 'process-exited', code: null, signal: 'SIGKILL' },
    { mode: 'scoped target exits', reason: 'process-exited', code: 137, signal: null },
    { mode: 'scoped supervisor is signalled', reason: 'process-missing', code: null, signal: null },
    { mode: 'adopted', reason: 'process-missing', code: null, signal: null },
  ] as const)('retries exact hosted exit cleanup after physical exit ($mode)', { timeout: 120_000 }, async ({ mode, ...expectedExit }) => {
    census.useHostSupervisor = mode === 'scoped target exits' || mode === 'scoped supervisor is signalled';
    const owner = await createHarness();
    let daemon = owner;
    try {
      const first = await owner.spawnSession('heartbeat-retry-first');
      let target = first.record;
      if (mode === 'adopted') {
        daemon = await createHarness();
        target = {
          trackingKey: first.record.trackingKey, pid: first.record.pid, happySessionId: first.record.happySessionId,
          startedBy: 'daemon', processStartTimeMs: 1_000, processCommand: HOST_COMMAND,
          reattachedFromDiskMarker: true, spawnOptions: { directory: testHome },
        };
        daemon.tracked.set(target.trackingKey, target);
        expect(daemon.adoptReattached([target])).toBe(1);
      }
      // In the adopted case a fresh Add joins the same host as the reattached Session.
      const launchesBeforeSecond = census.hostLaunches;
      const second = await daemon.spawnSession('heartbeat-retry-second');
      expect(census.hostLaunches).toBe(launchesBeforeSecond);
      const cleanup = vi.fn<() => Promise<void>>().mockRejectedValueOnce(new Error('Resource release unavailable')).mockResolvedValue(undefined);
      daemon.spawnResourceCleanupByKey.set(target.trackingKey, cleanup);
      daemon.setExitObserver(observeHostedStartupExit(daemon));
      let hostMissing = false;
      let shuttingDown = false;
      const tick = captureHeartbeat(daemon, () => hostMissing, () => shuttingDown);
      expect(census.hostChildren.at(-1)?.pid).toBe(census.useHostSupervisor ? SUPERVISOR_PID : target.pid);
      await crashLatestHost(owner, {
        // Linux scope-exec relays SIGKILL of its target as numeric 128 + 9.
        childExit: mode === 'scoped target exits' ? { code: 137, signal: null } : undefined,
        beforeExit: async () => {
          hostMissing = true;
          await tick();
          if (mode !== 'adopted') {
            // Census saw the absent host before the launch notified Node.
            expect(daemon.exits).toEqual([]);
            expect([...daemon.tracked.keys()]).toEqual([target.trackingKey, second.record.trackingKey]);
          }
        },
      });
      const expectedTargetExit = expect.objectContaining({ trackingKey: target.trackingKey, ...expectedExit });
      await vi.waitFor(() => {
        expect(daemon.exits.map(({ exit }) => exit)).toEqual(expect.arrayContaining([
          expectedTargetExit, expect.objectContaining({ trackingKey: second.record.trackingKey, ...expectedExit }),
        ]));
      });
      await Promise.all([target.hostedSession!.observed, second.record.hostedSession!.observed]);
      expect(cleanup).toHaveBeenCalledTimes(1);
      expect(daemon.tracked.get(target.trackingKey)).toBe(target);
      expect(daemon.tracked.has(second.record.trackingKey)).toBe(false);

      shuttingDown = true;
      await tick();
      expect(cleanup).toHaveBeenCalledTimes(1);
      shuttingDown = false;
      await tick();
      expect(daemon.tracked.size).toBe(0);
      expect(daemon.spawnResourceCleanupByKey.has(target.trackingKey)).toBe(false);
      expect(daemon.exits.filter(({ exit }) => exit.trackingKey === target.trackingKey).map(({ exit }) => exit))
        .toEqual([expectedTargetExit, expectedTargetExit]);
    } finally {
      owner.releaseAll();
      if (daemon !== owner) daemon.releaseAll();
    }
  });

  it('publishes the loss of an adopted host while retrying a prior command exit', { timeout: 120_000 }, async () => {
    const owner = await createHarness();
    try {
      const { record } = await owner.spawnSession('heartbeat-ended-before-host');
      const daemon = await createHarness();
      const tracked: TrackedSession = {
        trackingKey: record.trackingKey, pid: record.pid, happySessionId: record.happySessionId,
        startedBy: 'daemon', processStartTimeMs: 1_000, processCommand: HOST_COMMAND,
        reattachedFromDiskMarker: true, spawnOptions: { directory: testHome },
      };
      daemon.tracked.set(tracked.trackingKey, tracked);
      daemon.setExitObserver(observeHostedStartupExit(daemon));
      const cleanup = vi.fn<() => Promise<void>>().mockRejectedValueOnce(new Error('Resource release unavailable')).mockResolvedValue(undefined);
      daemon.spawnResourceCleanupByKey.set(tracked.trackingKey, cleanup);
      const existing = new Set(hostSockets);
      expect(daemon.adoptReattached([tracked])).toBe(1);
      await vi.waitFor(() => expect([...hostSockets].some(socket => !existing.has(socket) && socket.bytesWritten > 0)).toBe(true));
      owner.releaseAll();
      await tracked.hostedSession!.observed;
      const commandExit = expect.objectContaining({ trackingKey: tracked.trackingKey, reason: 'process-exited', code: 0, signal: null });
      expect(daemon.exits.map(({ exit }) => exit)).toEqual([commandExit]);
      expect(cleanup).toHaveBeenCalledTimes(1);
      expect(daemon.tracked.get(tracked.trackingKey)).toBe(tracked);

      let hostMissing = false;
      const tick = captureHeartbeat(daemon, () => hostMissing);
      await crashLatestHost(owner, { beforeExit: async () => {
        hostMissing = true;
        await tick();
      } });
      expect(daemon.exits.map(({ exit }) => exit)).toEqual([commandExit, commandExit]);
      expect(daemon.tracked.has(tracked.trackingKey)).toBe(false);
      // The boundary's temporary ESRCH probe has been restored. The host owner
      // still knows that its old READY process is gone and cannot take new Adds.
      expect(daemon.sessionHost.isRunning?.()).toBe(false);
    } finally {
      owner.releaseAll();
    }
  });

  it('keeps a live hosted Session after its supervisor exits and observes physical exit by census', { timeout: 120_000 }, async () => {
    census.useHostSupervisor = true;
    const daemon = await createHarness();
    let hostMissing = false;
    const tick = captureHeartbeat(daemon, () => hostMissing);
    try {
      const { record } = await daemon.spawnSession('reparented-host-session');
      const child = census.hostChildren.at(-1)!;
      expect(child.pid).not.toBe(record.pid);
      child.signalCode = 'SIGKILL';
      child.emit('exit', null, 'SIGKILL');
      await tick();
      expect(daemon.sessionHost.isRunning?.()).toBe(true);
      expect(daemon.exits).toEqual([]);
      expect(daemon.tracked.get(record.trackingKey)).toBe(record);
      daemon.setExitObserver(observeHostedStartupExit(daemon));

      for (const socket of hostSockets) socket.destroy();
      const host = daemon.hosts.at(-1)!;
      host.process.emit('SIGTERM');
      await host.host.whenEnded;
      hostMissing = true;
      await tick();
      await vi.waitFor(() => expect(daemon.tracked.has(record.trackingKey)).toBe(false));
      expect(daemon.exits.map(({ exit }) => [exit.trackingKey, exit.signal])).toEqual([[record.trackingKey, null]]);
    } finally {
      daemon.releaseAll();
    }
  });

  it('observes a host crash as each Session\'s unexpected exit and respawns them into ONE new host, adopting held Agents', { timeout: 120_000 }, async () => {
    const harness = await createHarness();
    const a = await harness.spawnSession('session-a');
    const b = await harness.spawnSession('session-b');
    // A's runner holds an adoptable primary Agent (reported over the daemon control route); B holds none.
    const heldA = { role: 'primary' as const, socketPath: join(testHome, 'held-a.sock'), holderPid: 7101, agentPid: 7102 };
    a.record.heldAgentsV1 = [heldA];

    // The real exit owner, spare custody and respawn owner. The owner remainder (OS process ends)
    // and the holder probe (holder socket) are the boundaries.
    const remainderEnds: Array<Readonly<{ sessionId: string; spare: readonly number[] }>> = [];
    const ownerRemainder: OwnerRemainderPort = {
      capture: async () => undefined,
      captureTree: async () => undefined,
      observeEnd: async () => ({ status: 'complete', outcomes: [] }),
      end: async (owner, _capture, options) => {
        remainderEnds.push({ sessionId: owner.kind === 'session' ? owner.sessionId : '', spare: options?.spare ?? [] });
        return { status: 'complete', outcomes: [] };
      },
    };
    const spared = createSparedHeldAgentCustody({ ownerRemainder, endTurn: async () => {}, probe: async held => held.holderPid === heldA.holderPid });
    const respawned: Array<Promise<unknown>> = [];
    const respawn = createSessionRunnerRespawnManager({
      enabled: true, maxRestarts: 3, baseDelayMs: 0, maxDelayMs: 0, jitterMs: 0, random: () => 0,
      isSessionAlreadyRunning: () => false,
      // The daemon spawn path: the adopt token travels in the Session environment (prepareDaemonSpawnChildEnvironment).
      spawnSession: (options, predecessor) => {
        const spawn = harness.spawnSession(predecessor.sessionId, options.adoptSessionHolder
          ? { [SESSION_HOLDER_ADOPT_ENV_KEY]: JSON.stringify(options.adoptSessionHolder) } : {}).then(({ result }) => result);
        respawned.push(spawn);
        return spawn;
      },
      onRespawnSuccess: ({ sessionId }) => spared.handOver(sessionId,
        [...harness.tracked.values()].find(tracked => tracked.happySessionId === sessionId) ?? null),
      onRespawnTerminal: async ({ sessionId }) => { await spared.end(sessionId); },
      logDebug: () => {}, logWarn: () => {},
    });
    const exitOwner = createOnChildExited({
      trackedSessionsByKey: harness.tracked,
      ownerRemainder,
      spareHeldAgent: tracked => spared.spare(tracked),
      spawnResourceCleanupByKey: new Map(), sessionAttachCleanupByKey: new Map(),
      getApiMachineForSessions: () => null,
      onUnexpectedExit: (tracked, exit) => { respawn.handleUnexpectedExit(tracked, exit); },
    });
    harness.setExitObserver((pid, exit) => exitOwner(pid, exit));
    const launchesBeforeCrash = census.hostLaunches;
    const environmentsBeforeCrash = harness.hostedEnvironments.length;

    await crashLatestHost(harness);
    await Promise.all([a.record.hostedSession!.observed, b.record.hostedSession!.observed]);

    // Each hosted Session observed the host's death as its own unexpected exit.
    expect(harness.exits.map(({ exit }) => [exit.trackingKey, exit.signal])).toEqual(expect.arrayContaining([
      [a.record.trackingKey, 'SIGKILL'], [b.record.trackingKey, 'SIGKILL']]));
    // A's held Agent was spared by its Session's remainder end; B had nothing to spare.
    expect(remainderEnds).toEqual(expect.arrayContaining([
      { sessionId: 'session-a', spare: [heldA.holderPid] }, { sessionId: 'session-b', spare: [] }]));

    await vi.waitFor(() => { if (respawned.length < 2) throw new Error('respawns pending'); }, { timeout: 30_000 });
    const results = await Promise.all(respawned);
    expect(results).toEqual([expect.objectContaining({ type: 'success' }), expect.objectContaining({ type: 'success' })]);
    // ONE new host for both Sessions, no runner process.
    expect(census.hostLaunches - launchesBeforeCrash).toBe(1);
    expect(census.runnerLaunches).toBe(0);
    // A re-added with its adopt token; B through today's path (no token).
    const readded = harness.hostedEnvironments.slice(environmentsBeforeCrash);
    expect(readded.map(environment => environment[SESSION_HOLDER_ADOPT_ENV_KEY] ? JSON.parse(environment[SESSION_HOLDER_ADOPT_ENV_KEY]!).holderPid : null).sort())
      .toEqual([heldA.holderPid, null].sort());
    harness.releaseAll();
  });

  it('hands a stale npm host\'s live Sessions to a current host: the old host exits and each Session takes the adopt path', { timeout: 120_000 }, async () => {
    const first = await createHarness();
    const a = await first.spawnSession('session-a');
    const b = await first.spawnSession('session-b');
    const oldHost = first.hosts.at(-1)!;
    const launchesBeforeUpdate = census.hostLaunches;

    // Both command lines resolve to the same installed manifest after npm replaces the old CLI.
    const packageDist = join(testHome, 'node_modules', '@happier-dev', 'cli', 'package-dist');
    await mkdir(packageDist, { recursive: true });
    await writeFile(join(packageDist, '.build-manifest.json'), JSON.stringify({ fingerprint: 'a0f6b624c2d62dcb' }));
    await writeFile(join(packageDist, '..', 'package.json'), JSON.stringify({ name: '@happier-dev/cli', version: '0.3.1' }));
    const entrypoint = join(packageDist, 'index.mjs');
    const installed = resolveEntrypointIdentityFromLaunchSpec({ runtime: 'node', filePath: process.execPath, args: [entrypoint] });
    for (const socket of hostSockets) socket.destroy();
    const updated = await createHarness();
    const reattached = [a.record, b.record].map(record => ({
      trackingKey: record.trackingKey, pid: record.pid, happySessionId: record.happySessionId,
      startedBy: 'daemon' as const, processStartTimeMs: 1_000, processCommand: `node "${entrypoint}" session-host`,
      reattachedFromDiskMarker: true, spawnOptions: { directory: testHome },
      happySessionMetadataFromLocalWebhook: createTestMetadata({ version: '0.3.0' }),
    }) as TrackedSession);
    for (const session of reattached) updated.tracked.set(session.trackingKey, session);
    expect(resolveTrackedProcessVersionState({
      ...reattached[0]!, happySessionMetadataFromLocalWebhook: createTestMetadata({ version: '0.3.1' }),
    }, installed)).toBe('current');
    expect(updated.adoptReattached(reattached, session => resolveTrackedProcessVersionState(session, installed) !== 'stale')).toBe(2);
    expect(updated.sessionHost.isCurrentHostProcess?.(process.pid)).toBe(false);

    // The old host stops admitting and exits without ending its Sessions; each Session's end is an
    // unexpected exit (the crash path: spare held Agents, respawn into the current host, adopt).
    await vi.waitFor(() => expect(oldHost.exit).toHaveBeenCalledWith(SESSION_HOST_HANDOVER_EXIT_CODE), { timeout: 20_000 });
    // The test process stands in for the host, so the daemon's process census must
    // deliver the disappearance after the real handover has closed the endpoint.
    for (const session of reattached) session.hostedSession!.reportHostMissing();
    await Promise.all(reattached.map(session => session.hostedSession!.observed));
    expect(updated.exits.map(({ exit }) => [exit.trackingKey, exit.reason]).sort())
      .toEqual(reattached.map(session => [session.trackingKey, 'process-missing']).sort());

    // A new Session starts a current host (the stale one is never reused).
    const c = await updated.spawnSession('session-c');
    expect(c.result).toMatchObject({ type: 'success', sessionId: 'session-c' });
    expect(census.hostLaunches - launchesBeforeUpdate).toBe(1);
    first.releaseAll();
    updated.releaseAll();
  });

  it.each(['installed CLI update', 'direct source cut'] as const)(
    'lets a stale host finish a running answer after a %s before it hands over', { timeout: 120_000 }, async update => {
    // The Agent has no holder that a newer host could adopt: ending the host would cut its answer.
    let answering = true;
    let reads = 0;
    let workChanged: () => void = () => {};
    const answered = Promise.withResolvers<void>();
    const first = await createHarness(undefined, undefined, async () => {
      const work = bindHostedSessionLiveWork(async () => {
        reads += 1;
        return { session: answering ? 'active' : 'settled', input: 'settled',
          agents: 'settled', attention: 'settled', ...(answering ? {} : { settledAt: 1 }) };
      });
      workChanged = work.changed;
      await answered.promise;
    });
    const a = await first.spawnSession('session-a');
    const oldHost = first.hosts.at(-1)!;
    const launchesBeforeUpdate = census.hostLaunches;

    for (const socket of hostSockets) socket.destroy();
    const updated = await createHarness(undefined, undefined, undefined, update === 'direct source cut'
      ? { HAPPIER_SOURCE_RUNTIME_LOADED_FILES: join(testHome, 'loaded.txt') } : {});
    const reattached = { trackingKey: a.record.trackingKey, pid: a.record.pid, happySessionId: a.record.happySessionId,
      startedBy: 'daemon' as const, processStartTimeMs: 1_000, processCommand: HOST_COMMAND,
      reattachedFromDiskMarker: true, spawnOptions: { directory: testHome } } as TrackedSession;
    updated.tracked.set(reattached.trackingKey, reattached);
    // Both direct source processes name the same checkout path after it moves.
    expect(updated.adoptReattached([reattached], () => update === 'direct source cut')).toBe(1);
    expect(updated.sessionHost.isCurrentHostProcess?.(process.pid)).toBe(false);

    // Asked to hand over, the host reads its Sessions' work (this daemon asks for no live work itself).
    await vi.waitFor(() => expect(reads).toBeGreaterThan(0), { timeout: 20_000 });
    const admission = holdLocalSessionHost({ hostPid: process.pid });
    expect(await admission.held).toBe(true);
    admission.release();
    expect(oldHost.exit).not.toHaveBeenCalled();
    expect(updated.exits).toEqual([]);
    // It still answers, but no new Session joins it: the next one starts its own host.
    expect(updated.sessionHost.isRunning?.()).toBe(false);
    expect(updated.sessionHost.isCurrentHostProcess?.(process.pid)).toBe(false);

    answering = false;
    workChanged();
    await vi.waitFor(() => expect(oldHost.exit).toHaveBeenCalledWith(SESSION_HOST_HANDOVER_EXIT_CODE), { timeout: 20_000 });
    // This process stands in for every host, and it can serve only one at a time.
    reattached.hostedSession!.reportHostMissing();
    const b = await updated.spawnSession('session-b');
    expect(b.result).toMatchObject({ type: 'success', sessionId: 'session-b' });
    expect(census.hostLaunches - launchesBeforeUpdate).toBe(1);
    answered.resolve();
    first.releaseAll();
    updated.releaseAll();
  });

  describe('a host whose hand-over hangs after it gave up its endpoint', () => {
    const settled = { session: 'settled', input: 'settled', agents: 'settled', attention: 'settled', settledAt: 1 } as const;
    async function reattachToHostThatCannotSave() {
      endedHostProcesses.length = 0;
      const turns = Promise.withResolvers<void>();
      const first = await createHarness(undefined, undefined, async () => {
        // A transcript write that never answers.
        onHostedSessionHandover(() => new Promise<void>(() => {}));
        bindHostedSessionLiveWork(async () => settled);
        await turns.promise;
      });
      const spawned = [await first.spawnSession('session-a'), await first.spawnSession('session-b')];
      for (const socket of hostSockets) socket.destroy();
      const restarted = await createHarness();
      const reattached = spawned.map(({ record }) => ({ trackingKey: record.trackingKey, pid: record.pid,
        happySessionId: record.happySessionId, startedBy: 'daemon' as const, processStartTimeMs: 1_000,
        processCommand: HOST_COMMAND, reattachedFromDiskMarker: true, spawnOptions: { directory: testHome } }) as TrackedSession);
      for (const session of reattached) restarted.tracked.set(session.trackingKey, session);
      return { oldHost: first.hosts.at(-1)!, restarted, a: reattached[0]!, b: reattached[1]!,
        release: () => turns.resolve() };
    }
    const exactHostEnd = expect.objectContaining({ targets: [{ pid: process.pid, start: { startTimeMs: 1_000 } }], tree: false });

    it('is ended by a person\'s Stop, and its other Session takes the crash path', { timeout: 120_000 }, async () => {
      const { oldHost, restarted, a, b, release } = await reattachToHostThatCannotSave();
      restarted.setExitObserver(observeHostedStartupExit(restarted));
      expect(restarted.adoptReattached([a, b])).toBe(2);
      // Both Sessions are observed through the endpoint before the host gives it up.
      const admission = holdLocalSessionHost({ hostPid: process.pid });
      expect(await admission.held).toBe(true);
      admission.release();
      expect(oldHost.host.handOver()).toBe(true);
      await vi.waitFor(async () => expect(await holdLocalSessionHost({ hostPid: process.pid }).held).toBe(false), { timeout: 20_000 });

      const stop = createStopSession({ trackedSessionsByKey: restarted.tracked, onChildExited: restarted.onChildExited,
        waitForTrackedRunnersExit: async () => true });
      await expect(stop('session-a')).resolves.toEqual({ status: 'stopped' });
      expect(endedHostProcesses).toEqual([exactHostEnd]);
      expect(a.stopRequestedAtMs).toEqual(expect.any(Number));
      await b.hostedSession!.observed;
      expect(b.stopRequestedAtMs).toBeUndefined();
      expect(restarted.exits.map(({ exit }) => [exit.trackingKey, exit.reason]).sort())
        .toEqual([a, b].map(session => [session.trackingKey, 'process-missing']).sort());
      release();
    });

    it.each([
      ['asked by this daemon', false],
      ['asked before this daemon started', true],
    ] as const)('is ended without a person when it was %s, so its Sessions go on in a current host', { timeout: 120_000 }, async (_label, before) => {
      const { oldHost, restarted, a, b, release } = await reattachToHostThatCannotSave();
      if (before) {
        expect(oldHost.host.handOver()).toBe(true);
        await vi.waitFor(async () => expect(await holdLocalSessionHost({ hostPid: process.pid }).held).toBe(false), { timeout: 20_000 });
      }
      expect(restarted.adoptReattached([a, b], () => false)).toBe(2);
      await vi.waitFor(() => expect(restarted.exits.map(({ exit }) => [exit.trackingKey, exit.reason]).sort())
        .toEqual([a, b].map(session => [session.trackingKey, 'process-missing']).sort()), { timeout: 20_000 });
      expect(endedHostProcesses).toEqual([exactHostEnd]);
      release();
    });
  });

  it('gives a restarted daemon each re-adopted Session\'s current live work once, without a runner push', { timeout: 120_000 }, async () => {
    const first = await createHarness();
    const a = await first.spawnSession('session-a');
    for (const socket of hostSockets) socket.destroy();
    const restarted = await createHarness();
    const reattached = { trackingKey: a.record.trackingKey, pid: a.record.pid, happySessionId: a.record.happySessionId,
      startedBy: 'daemon' as const, processStartTimeMs: 1_000, processCommand: HOST_COMMAND,
      reattachedFromDiskMarker: true, spawnOptions: { directory: testHome } } as TrackedSession;
    restarted.tracked.set(reattached.trackingKey, reattached);
    const observed: Array<[string, unknown]> = [];
    expect(restarted.sessionHost.adoptReattachedSessions({
      trackedSessions: [reattached], observeExit: restarted.onChildExited,
      readPersistedLifecycle: async () => ({ metadata: {}, archivedAt: null }),
      stopReattachedSession: async () => { throw new Error('Nothing recorded offline'); },
      observeLiveWork: (tracked, liveWork) => { observed.push([tracked.trackingKey, liveWork]); },
    })).toBe(1);
    await vi.waitFor(() => expect(observed).toEqual([[reattached.trackingKey,
      { session: 'settled', input: 'settled', agents: 'settled', attention: 'settled', settledAt: 1 }]]));
    first.releaseAll();
    restarted.releaseAll();
    await reattached.hostedSession!.observed;
  });

  it('ends a Session its person stopped before a host that is no longer current hands the others over', { timeout: 120_000 }, async () => {
    const first = await createHarness();
    const stopped = await first.spawnSession('session-stopped');
    const running = await first.spawnSession('session-running');
    const oldHost = first.hosts.at(-1)!;
    for (const socket of hostSockets) socket.destroy();
    const updated = await createHarness();
    const [a, b] = [stopped.record, running.record].map(record => ({
      trackingKey: record.trackingKey, pid: record.pid, happySessionId: record.happySessionId,
      startedBy: 'daemon' as const, processStartTimeMs: 1_000, processCommand: HOST_COMMAND,
      reattachedFromDiskMarker: true, spawnOptions: { directory: testHome },
    }) as TrackedSession);
    for (const session of [a!, b!]) updated.tracked.set(session.trackingKey, session);
    const exitsBeforeStop: number[] = [];
    expect(updated.sessionHost.adoptReattachedSessions({
      trackedSessions: [a!, b!], observeExit: updated.onChildExited, isCurrentHost: () => false,
      readPersistedLifecycle: async sessionId => ({ archivedAt: null, metadata: sessionId === 'session-stopped'
        ? { sessionExplicitStopV1: { v: 1, cause: 'explicit_stop', requestId: 'offline-stop', requestedAtMs: 2 } } : {} }),
      stopReattachedSession: async (_sessionId, tracked) => {
        exitsBeforeStop.push(oldHost.exit.mock.calls.length);
        await tracked.hostedSession!.end();
        await tracked.hostedSession!.waitForCommandEnd();
      },
    })).toBe(2);
    await vi.waitFor(() => expect(oldHost.exit).toHaveBeenCalledWith(SESSION_HOST_HANDOVER_EXIT_CODE), { timeout: 20_000 });
    b!.hostedSession!.reportHostMissing();
    await Promise.all([a!.hostedSession!.observed, b!.hostedSession!.observed]);
    // Only the running one is lost with its host and so opened again; the stopped one ended by its Stop.
    expect(exitsBeforeStop).toEqual([0]);
    expect(updated.exits.map(({ exit }) => [exit.trackingKey, exit.reason]))
      .toEqual([[a!.trackingKey, 'process-exited'], [b!.trackingKey, 'process-missing']]);
    first.releaseAll();
    updated.releaseAll();
  });

  it('applies offline Archive and Stop on re-adoption while reusing the host for other Sessions', { timeout: 120_000 }, async () => {
    const first = await createHarness();
    const a = await first.spawnSession('session-a');
    const b = await first.spawnSession('session-b');
    const c = await first.spawnSession('session-c');
    const launchesBeforeRestart = census.hostLaunches;
    const liveHost = first.hosts.at(-1)!;

    // Daemon restart: the previous daemon's host connections are gone; the new daemon rebuilds its
    // tracked Sessions from the markers (pid, birth and command identity of the host process).
    for (const socket of hostSockets) socket.destroy();
    const restarted = await createHarness();
    const reattached = [a.record, b.record, c.record].map(record => ({
      trackingKey: record.trackingKey, pid: record.pid, happySessionId: record.happySessionId,
      startedBy: 'daemon' as const, processStartTimeMs: 1_000, processCommand: HOST_COMMAND,
      reattachedFromDiskMarker: true, spawnOptions: { directory: testHome },
    }) as TrackedSession);
    for (const session of reattached) restarted.tracked.set(session.trackingKey, session);

    restarted.setExitObserver(createOnChildExited({ trackedSessionsByKey: restarted.tracked,
      spawnResourceCleanupByKey: new Map(), sessionAttachCleanupByKey: new Map(), getApiMachineForSessions: readInactiveExitMachine }));
    const stop = createStopSession({ trackedSessionsByKey: restarted.tracked,
      waitForTrackedRunnersExit: ({ runners }) => waitForTrackedRunnerProcessesExit({
        runners, timeoutMs: 0, pollIntervalMs: 0 }),
    });
    const stopOutcomes = new Map<string, Awaited<ReturnType<typeof stop>>>();
    const adoption = {
      trackedSessions: reattached,
      observeExit: restarted.onChildExited,
      readPersistedLifecycle: async (sessionId: string) => ({
        metadata: sessionId === 'session-b'
          ? { sessionExplicitStopV1: { v: 1, cause: 'explicit_stop', requestId: 'offline-stop', requestedAtMs: 2 } }
          : {},
        archivedAt: sessionId === 'session-a' ? 1 : null,
      }),
      stopReattachedSession: async (sessionId: string, tracked: TrackedSession) => {
        const result = await stop(sessionId, { expectedTrackedRunner: {
          tracked, sessionRunnerPid: tracked.sessionRunnerPid,
          processStartTimeMs: tracked.processStartTimeMs, processCommandHash: tracked.processCommandHash,
        } });
        stopOutcomes.set(sessionId, result);
      },
    };
    expect(restarted.sessionHost.adoptReattachedSessions(adoption)).toBe(3);
    const [ra, rb, rc] = reattached;
    await vi.waitFor(() => {
      expect(stopOutcomes.get('session-a')).toEqual({ status: 'stopped' });
      expect(stopOutcomes.get('session-b')).toEqual({ status: 'stopped' });
    });
    expect(restarted.exits.map(({ exit }) => exit.trackingKey).sort()).toEqual([ra!.trackingKey, rb!.trackingKey].sort());
    expect(restarted.tracked.has(ra!.trackingKey)).toBe(false);
    expect(restarted.tracked.has(rb!.trackingKey)).toBe(false);
    expect(liveHost.host.watchSession(rc!.trackingKey)).not.toBeNull();
    expect(liveHost.exit).not.toHaveBeenCalled();

    // A new Session joins the reattached host: no host launch.
    const d = await restarted.spawnSession('session-d');
    expect(d.result).toMatchObject({ type: 'success', sessionId: 'session-d' });
    expect(census.hostLaunches).toBe(launchesBeforeRestart);

    first.releaseAll();
    restarted.releaseAll();
    await Promise.all([rc!.hostedSession!.observed, d.record.hostedSession!.observed]);
    expect(restarted.exits.map(({ exit }) => exit.trackingKey).sort())
      .toEqual([ra!.trackingKey, rb!.trackingKey, rc!.trackingKey, d.record.trackingKey].sort());
  });

  it('records cold and warm starts by tracking key on the same host PID', { timeout: 120_000 }, async () => {
    const record = vi.spyOn(logger, 'infoFile');
    const harness = await createHarness();
    try {
      const first = await harness.spawnSession('cold-mode');
      const second = await harness.spawnSession('warm-mode');
      expect(first.record.pid).toBe(second.record.pid);
      expect(first.record.trackingKey).not.toBe(second.record.trackingKey);
      expect(record.mock.calls.filter(([, fields]) => (fields as { phase?: string })?.phase === 'runner_process_start'))
        .toEqual([
          [expect.any(String), expect.objectContaining({ status: 'completed', launchMode: 'cold_host', trackingKey: first.record.trackingKey })],
          [expect.any(String), expect.objectContaining({ status: 'completed', launchMode: 'warm_host', trackingKey: second.record.trackingKey })],
        ]);
      expect(record.mock.calls.filter(([, fields]) => (fields as { phase?: string })?.phase === 'runner_wait_for_webhook')
        .map(([, fields]) => fields)).toEqual([
          expect.objectContaining({ status: 'completed', trackingKey: first.record.trackingKey }),
          expect.objectContaining({ status: 'completed', trackingKey: second.record.trackingKey }),
        ]);
    } finally {
      harness.releaseAll();
      record.mockRestore();
    }
  });

  it('reuses the idle host for Start and retires it on daemon stop', { timeout: 120_000 }, async () => {
    const harness = await createHarness();
    const add = (trackingKey: string) => harness.sessionHost.addSession({
      trackingKey, argv: ['codex'], env: {}, cwd: testHome,
    });
    const first = await add('warm-host-first');
    expect(first).toMatchObject({ status: 'added' });
    if (first.status !== 'added') throw new Error('Expected the first Session to be admitted');
    harness.releaseAll();
    await first.session.ended;

    const launchesAtStart = census.hostLaunches;
    const second = await add('warm-host-second');
    expect(second).toMatchObject({ status: 'added' });
    if (second.status !== 'added') throw new Error('Expected the second Session to be admitted');
    expect(second.session.hostPid).toBe(first.session.hostPid);
    expect(census.hostLaunches - launchesAtStart).toBe(0);
    // Plain daemon stop preserves an active Session for reattachment.
    await harness.sessionHost.stopIdleHost();
    expect(harness.hosts[0]!.host.watchSession('warm-host-second')).not.toBeNull();

    harness.releaseAll();
    await second.session.ended;
    expect(harness.hosts[0]!.exit).not.toHaveBeenCalled();
    await harness.sessionHost.stopIdleHost();
    expect(harness.hosts[0]!.exit).toHaveBeenCalledExactlyOnceWith(0);
    expect(census.hostLaunches - launchesAtStart).toBe(0);
  });

  it('warms a single idle host, replaces it after the last Session ends, and retires it when disabled', { timeout: 120_000 }, async () => {
    const harness = await createHarness();
    const preloads = census.runnerPreloads;
    await harness.sessionHost.setIdleWarmth(true, () => false);
    expect(harness.hosts).toHaveLength(0);
    await harness.sessionHost.setIdleWarmth(true);
    await vi.waitFor(() => expect(census.runnerPreloads - preloads).toBe(1));
    const first = harness.hosts[0]!;
    await vi.waitFor(async () => {
      expect(await harness.sessionHost.readIdleHost(new AbortController().signal)).toBeDefined();
    });
    const add = (trackingKey: string) => harness.sessionHost.addSession({
      trackingKey, argv: ['codex'], env: {}, cwd: testHome,
    });
    const a = await add('warm-a');
    const b = await add('warm-b');
    if (a.status !== 'added' || b.status !== 'added') throw new Error('Expected both Sessions to be admitted');
    expect(harness.hosts).toEqual([first]);
    expect(await a.session.end()).toEqual({ status: 'termination_requested' });
    await a.session.ended;
    expect(first.host.watchSession('warm-b')).not.toBeNull();
    expect(first.exit).not.toHaveBeenCalled();

    await harness.sessionHost.setIdleWarmth(false);
    expect(first.host.watchSession('warm-b')).not.toBeNull();
    await harness.sessionHost.setIdleWarmth(true);
    await b.session.end();
    await b.session.ended;
    await vi.waitFor(() => {
      expect(harness.hosts).toHaveLength(2);
      expect(census.runnerPreloads - preloads).toBe(2);
    }, { timeout: 60_000 });
    expect(first.exit).toHaveBeenCalledExactlyOnceWith(0);

    await harness.sessionHost.setIdleWarmth(false);
    expect(harness.hosts[1]!.exit).toHaveBeenCalledExactlyOnceWith(0);
    expect(harness.hosts).toHaveLength(2);
  });

  it('loads what a Session starts with only once a person is about to start one, not in a host at rest', { timeout: 120_000 }, async () => {
    const harness = await createHarness();
    const { runnerPreloads, runtimePreloads } = census;
    await harness.sessionHost.setIdleWarmth(true);
    await vi.waitFor(() => expect(census.runnerPreloads - runnerPreloads).toBe(1));
    expect(census.runtimePreloads - runtimePreloads).toBe(0);

    const intent = new AbortController();
    const held = harness.sessionHost.prestart(intent.signal);
    await vi.waitFor(() => expect(census.runtimePreloads - runtimePreloads).toBe(1));
    expect(harness.hosts).toHaveLength(1);
    expect(census.runnerPreloads - runnerPreloads).toBe(1);
    intent.abort();
    await held;
    await harness.sessionHost.setIdleWarmth(false);
  });

  it('rechecks Guard retirement against an active New Session hold and a newly admitted Session', { timeout: 120_000 }, async () => {
    const harness = await createHarness();
    const intent = new AbortController();
    const preloadsBefore = census.runnerPreloads;
    const held = harness.sessionHost.prestart(intent.signal);
    const signal = new AbortController().signal;
    try {
      await vi.waitFor(() => expect(census.runnerPreloads - preloadsBefore).toBe(1), { timeout: 60_000 });
      expect(await harness.sessionHost.readIdleHost(signal)).toBeUndefined();
      intent.abort();
      await held;
      const idle = await vi.waitFor(async () => {
        const idle = await harness.sessionHost.readIdleHost(signal);
        expect(idle).toBeDefined();
        return idle!;
      }, { timeout: 60_000 });

      const added = await harness.sessionHost.addSession({ trackingKey: 'guard-protected',
        argv: ['codex'], env: {}, cwd: testHome });
      if (added.status !== 'added') throw new Error('Expected a running hosted Session');
      expect(added.session.hostPid).toBe(idle.pid);
      expect(await harness.sessionHost.readIdleHost(signal)).toBeUndefined();
      expect(await idle.stop(signal)).toBe(false);
      expect(harness.hosts[0]!.host.watchSession('guard-protected')).not.toBeNull();
      expect(harness.hosts[0]!.exit).not.toHaveBeenCalled();

      harness.releaseAll();
      await added.session.ended;
      const reclaim = await vi.waitFor(async () => {
        const reclaim = await harness.sessionHost.readIdleHost(signal);
        expect(reclaim).toBeDefined();
        return reclaim!;
      }, { timeout: 60_000 });
      expect(await reclaim.stop(signal)).toBe(true);
      await harness.hosts[0]!.host.whenEnded;
      expect(harness.hosts[0]!.exit).toHaveBeenCalledExactlyOnceWith(0);
    } finally {
      intent.abort();
      await held;
      harness.releaseAll();
    }
  });

  it('prestarts ONE host on New Session intents, preloads the runner once, and the next Session joins that host', { timeout: 120_000 }, async () => {
    const launchesBefore = census.hostLaunches;
    const preloadsBefore = census.runnerPreloads;
    const harness = await createHarness();
    // No intent, no host: an idle daemon starts nothing.
    expect(census.hostLaunches - launchesBefore).toBe(0);

    // Two devices open New Session on this Machine at once.
    const phone = new AbortController();
    const web = new AbortController();
    const held = [harness.sessionHost.prestart(phone.signal), harness.sessionHost.prestart(web.signal)];
    await vi.waitFor(() => expect(census.runnerPreloads - preloadsBefore).toBe(1), { timeout: 60_000 });
    expect(census.hostLaunches - launchesBefore).toBe(1);

    // The Session created after the intent runs in the prestarted host: no second launch, no second preload.
    const a = await harness.spawnSession('prestarted-a');
    expect(a.result).toMatchObject({ type: 'success', sessionId: 'prestarted-a' });
    expect(census.hostLaunches - launchesBefore).toBe(1);
    expect(census.runnerPreloads - preloadsBefore).toBe(1);

    // The intents end (New Session closed) while the Session runs: the host stays for it.
    phone.abort();
    web.abort();
    await Promise.all(held);
    const host = harness.hosts.at(-1)!;
    expect(host.exit).not.toHaveBeenCalled();
    harness.releaseAll();
    await a.record.hostedSession!.observed;
    expect(host.exit).not.toHaveBeenCalled();
  });

  it('ends an empty host on daemon replacement when only its host descriptor was published', { timeout: 120_000 }, async () => {
    const previous = await createHarness();
    const preloadsBeforeReplacement = census.runnerPreloads;
    // The old daemon disappeared after the detached host published its descriptor, before it
    // could hold the host or add a Session. There is no per-Session marker to reattach.
    await census.startHost!();
    const stranded = previous.hosts[0]!;
    expect(previous.tracked.size).toBe(0);

    const replacement = createSessionHostPlacement({ processEnv: process.env, logDebug: () => {} });
    expect(replacement.adoptReattachedSessions({
      trackedSessions: [],
      observeExit: () => { throw new Error('No Session exit to observe'); },
      readPersistedLifecycle: async () => { throw new Error('No Session lifecycle to read'); },
      stopReattachedSession: async () => { throw new Error('No Session to stop'); },
    })).toBe(0);

    await stranded.host.whenEnded;
    expect(stranded.exit).toHaveBeenCalledWith(0);
    expect(census.runnerPreloads).toBe(preloadsBeforeReplacement);
  });

  it('ends the spare host it was still starting when its replacement took over', { timeout: 120_000 }, async () => {
    // The host only takes orders from the daemon whose state is published, and that is the new one by now.
    const harness = await createHarness(undefined, async () => await captureProcessBirthWitness(process.ppid));
    endedHostProcesses.length = 0;
    const warming = harness.sessionHost.setIdleWarmth(true);
    const stopping = vi.waitFor(() => expect(harness.hosts).toHaveLength(1), { timeout: 60_000 })
      .then(() => vi.waitFor(() => expect(endedHostProcesses).toHaveLength(1), { timeout: 10_000 }));
    // The operating system reports the end of the process the daemon launched.
    void stopping.then(() => harness.hosts[0]!.exit(0), () => undefined);
    await stopping;
    expect(endedHostProcesses).toEqual([expect.objectContaining({ targets: [{ pid: process.pid }], tree: false })]);
    await warming;
    await harness.sessionHost.stopIdleHost();
    expect(harness.sessionHost.isRunning?.()).toBe(false);
    expect(endedHostProcesses).toHaveLength(1);
  });

  it('reuses the prestarted host after the intent ends without creating a Session', { timeout: 120_000 }, async () => {
    const launchesBefore = census.hostLaunches;
    const harness = await createHarness();
    const intent = new AbortController();
    const held = harness.sessionHost.prestart(intent.signal);
    await vi.waitFor(() => expect(harness.hosts).toHaveLength(1), { timeout: 60_000 });
    const prestarted = harness.hosts[0]!;
    intent.abort();
    await held;
    expect(prestarted.exit).not.toHaveBeenCalled();

    const b = await harness.spawnSession('after-abandoned-intent');
    expect(b.result).toMatchObject({ type: 'success', sessionId: 'after-abandoned-intent' });
    expect(census.hostLaunches - launchesBefore).toBe(1);
    harness.releaseAll();
    await b.record.hostedSession!.observed;
  });

  it('keeps the host idle after the prestart intent disconnects during daemon admission', { timeout: 120_000 }, async () => {
    let admissionStarted!: () => void;
    const started = new Promise<void>(resolve => { admissionStarted = resolve; });
    let finishAdmission!: () => void;
    const admitted = new Promise<void>(resolve => { finishAdmission = resolve; });
    const harness = await createHarness(undefined, async () => {
      admissionStarted();
      await admitted;
      return captureProcessBirthWitness(process.pid);
    });
    const intent = new AbortController();
    const held = harness.sessionHost.prestart(intent.signal);
    await started;
    expect(hostSockets.size).toBe(1);
    const serverSocket = [...hostSockets][0]!;
    const serverClosed = once(serverSocket, 'close');
    intent.abort();
    await held;
    await serverClosed;
    expect(serverSocket.destroyed).toBe(true);
    finishAdmission();
    const signal = new AbortController().signal;
    await vi.waitFor(async () => expect(await harness.sessionHost.readIdleHost(signal)).toBeDefined(), { timeout: 60_000 });
    expect(harness.hosts[0]!.exit).not.toHaveBeenCalled();
  });

  it('releases the New Session hold if its connection breaks', { timeout: 120_000 }, async () => {
    const harness = await createHarness();
    const preloadsBeforeIntent = census.runnerPreloads;
    const intent = new AbortController();
    void harness.sessionHost.prestart(intent.signal);
    // A connected socket can still be awaiting admission. Preload starts inside the accepted hold.
    await vi.waitFor(() => expect(census.runnerPreloads).toBe(preloadsBeforeIntent + 1), { timeout: 60_000 });
    for (const socket of hostSockets) socket.destroy();
    const signal = new AbortController().signal;
    await vi.waitFor(async () => expect(await harness.sessionHost.readIdleHost(signal)).toBeDefined(), { timeout: 60_000 });
    expect(harness.hosts[0]!.exit).not.toHaveBeenCalled();
    intent.abort();
  });
});
