import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { withTempDir } from '@/testkit/fs/tempDir';
import { createSpawnHappyCliEnvScope } from '@/testkit/process/spawnHappyCliHarness';
import type { SpawnSessionResult } from '@/rpc/handlers/registerSessionHandlers';
import { SPAWN_SESSION_ERROR_CODES } from '@/rpc/handlers/registerSessionHandlers';
import { hashProcessCommand } from '../sessionRegistry';
import { spawnWindowsHostedSessionAndWaitForWebhook } from './spawnWindowsHostedSessionAndWaitForWebhook';
import { createOnHappySessionWebhook } from '../sessions/onHappySessionWebhook';
import { configuration } from '@/configuration';
import type { TrackedSession } from '../types';
import {
  trackedSessionForSingleSessionProcess,
  trackedSessionsForProcess,
  untrackSession,
  type SessionTrackingKey,
  type TrackedSessionMap,
} from '@/daemon/sessions/sessionTrackingKey';

// Production mints each spawned Session's key; the fixture launchers report
// fixed host PIDs, so lookups go through the Session tracked on that process.
function trackedFor(input: { trackedSessionsByKey: TrackedSessionMap }, pid: number): TrackedSession | undefined {
  return trackedSessionForSingleSessionProcess(input.trackedSessionsByKey, pid);
}

function keyFor(input: { trackedSessionsByKey: TrackedSessionMap }, pid: number): SessionTrackingKey {
  return trackedFor(input, pid)?.trackingKey ?? (`pid-untracked-${pid}` as SessionTrackingKey);
}

const mocks = vi.hoisted(() => {
  const visibleConsoleCancel = vi.fn(async () => ({
    status: 'stopped' as const,
  }));
  return {
  reportVisibleSession: null as ((pid: number) => void) | null,
  visibleConsoleCancel,
  startHappySessionInVisibleWindowsConsole: vi.fn(async (): Promise<
    | {
        ok: true;
        pid: number;
        processStartTimeMs: number;
        cancel: () => Promise<{ status: 'stopped' }>;
      }
    | { ok: false; errorMessage: string }
  > => {
    setImmediate(() => mocks.reportVisibleSession?.(7777));
    return { ok: true, pid: 7777, processStartTimeMs: 1_717_171_717_777, cancel: visibleConsoleCancel };
  }),
  startHappySessionInWindowsTerminal: vi.fn(async (params: {
    onDispatcherSpawned?: (
      pid: number,
      stop: () => void,
    ) => void;
  }): Promise<
    | { ok: true; pid: number; custodyPid: number }
    | {
        ok: false;
        dispatch: 'not_started';
        errorMessage: string;
      }
    | {
        ok: false;
        dispatch: 'uncertain';
        custodyPid: number;
        errorMessage: string;
      }
  > => {
    params.onDispatcherSpawned?.(8888, vi.fn());
    return {
      ok: true,
      pid: 8888,
      custodyPid: 8888,
    };
  }),
  writeTerminalAttachmentInfo: vi.fn<typeof import('@/terminal/attachment/terminalAttachmentInfo')['writeTerminalAttachmentInfo']>(async () => {}),
  };
});

vi.mock('../platform/windows/spawnHappyCliVisibleConsole', () => ({
  startHappySessionInVisibleWindowsConsole: mocks.startHappySessionInVisibleWindowsConsole,
}));

vi.mock('@/daemon/platform/windows/spawnHappyCliVisibleConsole', () => ({
  startHappySessionInVisibleWindowsConsole: mocks.startHappySessionInVisibleWindowsConsole,
}));

vi.mock('../platform/windows/spawnHappyCliWindowsTerminal', () => ({
  startHappySessionInWindowsTerminal: mocks.startHappySessionInWindowsTerminal,
}));

vi.mock('@/daemon/platform/windows/spawnHappyCliWindowsTerminal', () => ({
  startHappySessionInWindowsTerminal: mocks.startHappySessionInWindowsTerminal,
}));

vi.mock('@/terminal/attachment/terminalAttachmentInfo', () => ({
  writeTerminalAttachmentInfo: mocks.writeTerminalAttachmentInfo,
}));

function createParams(overrides: Partial<Parameters<typeof import('./spawnWindowsHostedSessionAndWaitForWebhook').spawnWindowsHostedSessionAndWaitForWebhook>[0]> = {}) {
  const trackedSessionsByKey: TrackedSessionMap =
    overrides.trackedSessionsByKey ?? new Map();
  const onChildExited =
    overrides.onChildExited
    ?? vi.fn(async (pid: number) => {
      for (const tracked of trackedSessionsForProcess(trackedSessionsByKey, pid)) {
        untrackSession(trackedSessionsByKey, tracked);
      }
    });
  const input = {
    windowsLaunchMode: 'console' as const,
    args: ['codex', '--happy-starting-mode', 'remote', '--started-by', 'daemon'],
    agentCommand: 'codex',
    directory: 'C:\\repo',
    options: { directory: 'C:\\repo' },
    trackedSpawnOptions: { directory: 'C:\\repo' },
    normalizedExistingSessionId: '',
    effectiveResume: '',
    reservedSessionId: 'reserved-session',
    directoryCreated: false,
    extraEnvForChildWithMessage: {},
    processEnv: {
      ...process.env,
      HAPPIER_DAEMON_REPORT_SESSION_RETRY_TIMEOUT_MS: '0',
      HAPPIER_DAEMON_REPORT_SESSION_RETRY_INTERVAL_MS: '50',
      HAPPIER_DAEMON_REPORT_SESSION_HTTP_TIMEOUT_MS: '100',
    },
    happyHomeDir: 'C:\\Users\\test\\.happier',
    trackedSessionsByKey,
    spawnAwaiterByKey: new Map(),
    spawnResultResolverByKey: new Map(),
    spawnWebhookTimeoutByKey: new Map(),
    resolveCanonicalTrackedSessionId: vi.fn(() => 'session-1'),
    onChildExited,
    spawnLifecycleCallbacks: {
      registerConnectedServiceSpawnTarget: vi.fn(),
      registerSpawnResourceCleanupForSession: vi.fn(),
      cleanupSpawnResourcesForSession: vi.fn(async () => true),
      consumeSessionAttachCleanupForSession: vi.fn(),
      cleanupPendingSessionAttach: vi.fn(async () => {}),
      persistAcceptedSpawnMarker: vi.fn(async () => {}),
      removeAcceptedSpawnMarkerIfOwned: vi.fn(async () => true),
    },
    cleanupSpawnResources: vi.fn(),
    logDebug: vi.fn(),
    warn: vi.fn(),
    windowsProcessCustodyDependencies: {
      nowFn: () => 0,
      sleepFn: async () => undefined,
      readAllWindowsProcessFactsFn: async () => new Map(),
      readProcessIdentityByPidFn: async () => null,
      terminateProcessTreeFn: vi.fn(async () => undefined),
      isPidAliveFn: () => false,
    },
    ...overrides,
  };
  const report = createOnHappySessionWebhook({ trackedSessionsByKey: input.trackedSessionsByKey, spawnAwaiterByKey: input.spawnAwaiterByKey,
    readProcessIdentityByPidFn: async () => null, findHappyProcessByPidFn: async () => null,
    readCredentialsFn: async () => null, writeSessionMarkerFn: async () => {} });
  // Simulate only the child's network report after the external launcher returns;
  // the real visible monitor, shared waiter and attachment finalizer remain active.
  mocks.reportVisibleSession = (pid) => {
    void report(`session-${pid}`, { path: input.directory, host: 'fixture', homeDir: input.happyHomeDir,
      happyHomeDir: configuration.happyHomeDir, happyLibDir: input.happyHomeDir, happyToolsDir: input.happyHomeDir,
      hostPid: pid, startedBy: 'daemon', machineId: 'fixture-machine' }).catch(() => {});
  };
  return input;
}

async function resolveWindowsTerminalWebhook(
  input: ReturnType<typeof createParams>,
  updateTrackedSession: (
    trackedSession: NonNullable<
      ReturnType<typeof input.trackedSessionsByKey.get>
    >,
  ) => void,
): Promise<SpawnSessionResult> {
  const pending =
    spawnWindowsHostedSessionAndWaitForWebhook(input);
  await vi.waitFor(() => {
    expect(input.spawnAwaiterByKey.get(keyFor(input, 8888))).toEqual(
      expect.any(Function),
    );
  });
  const trackedSession = trackedFor(input, 8888);
  if (!trackedSession) {
    throw new Error('Expected Windows Terminal tracked session');
  }
  updateTrackedSession(trackedSession);
  await trackedSession
    .persistWindowsTerminalAcceptedAgentMarker?.({
      pid: 9_999,
      processStartTimeMs: 2_000,
      processCommandHash: 'a'.repeat(64),
    });
  input.spawnAwaiterByKey.get(trackedSession.trackingKey)?.(trackedSession);
  return await pending;
}

describe('spawnWindowsHostedSessionAndWaitForWebhook', () => {
  it('refuses readiness when the required local Windows attachment cannot commit', async () => {
    await withTempDir('happier-windows-attachment-denied-', async (home) => {
      const blockedHome = join(home, 'not-a-directory');
      writeFileSync(blockedHome, 'fixture');
      const [{ configuration }, actualAttachment] = await Promise.all([
        import('@/configuration'),
        vi.importActual<typeof import('@/terminal/attachment/terminalAttachmentInfo')>('@/terminal/attachment/terminalAttachmentInfo'),
      ]);
      const previousHome = configuration.happyHomeDir;
      Object.defineProperty(configuration, 'happyHomeDir', { value: home });
      mocks.writeTerminalAttachmentInfo.mockImplementationOnce(actualAttachment.writeTerminalAttachmentInfo);
      const input = createParams({ happyHomeDir: blockedHome });
      mocks.reportVisibleSession = null;
      const pending = spawnWindowsHostedSessionAndWaitForWebhook(input);
      let trackedSession: TrackedSession | undefined;
      try {
        await vi.waitFor(() => expect(input.spawnAwaiterByKey.has(keyFor(input, 7777))).toBe(true));
        trackedSession = trackedFor(input, 7777);
        if (!trackedSession) throw new Error('Expected visible-console tracked Session');
        const report = createOnHappySessionWebhook({
          trackedSessionsByKey: input.trackedSessionsByKey, spawnAwaiterByKey: input.spawnAwaiterByKey,
          readProcessIdentityByPidFn: async () => null, findHappyProcessByPidFn: async () => null,
          readCredentialsFn: async () => null, writeSessionMarkerFn: async () => {},
        });
        await report('session-required-windows-attachment', {
          path: home, host: 'fixture', homeDir: home, happyHomeDir: home, happyLibDir: home, happyToolsDir: home,
          hostPid: 7777, startedBy: 'daemon', machineId: 'fixture-machine',
        });
        await expect(pending).resolves.toMatchObject({ type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.SPAWN_FAILED });
      } finally {
        if (trackedSession) input.spawnResultResolverByKey.get(trackedSession.trackingKey)?.({ type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.CHILD_EXITED_BEFORE_WEBHOOK, errorMessage: 'Fixture cleanup' });
        await Promise.allSettled([pending]);
        await trackedSession?.reportMarkerCustody?.pending;
        for (const timeout of input.spawnWebhookTimeoutByKey.values()) clearTimeout(timeout);
        Object.defineProperty(configuration, 'happyHomeDir', { value: previousHome });
      }
    });
  });
  const envScope = createSpawnHappyCliEnvScope();
  const originalPlatformDescriptor = Object.getOwnPropertyDescriptor(process, 'platform');
  const originalSessionWebhookTimeoutMs =
    process.env.HAPPIER_DAEMON_SESSION_WEBHOOK_TIMEOUT_MS;

  afterEach(() => {
    vi.clearAllMocks();
    envScope.restore();
    if (originalSessionWebhookTimeoutMs === undefined) {
      delete process.env.HAPPIER_DAEMON_SESSION_WEBHOOK_TIMEOUT_MS;
    } else {
      process.env.HAPPIER_DAEMON_SESSION_WEBHOOK_TIMEOUT_MS =
        originalSessionWebhookTimeoutMs;
    }
    if (originalPlatformDescriptor) {
      Object.defineProperty(process, 'platform', originalPlatformDescriptor);
    }
  });

  it('tracks the stable V2 authority path and exact bootstrap identity for a Windows runner bootstrap', async () => {
    const input = createParams({
      windowsLaunchMode: 'windows_terminal',
      runnerAgentSessionBootstrapAuthorization: {
        authorityFilePath: '/private/runner-authority.json',
        bootstrapFilePath: '/private/runner-bootstrap.json',
        descriptor: {
          v: 1,
          pluginId: 'plugin.acme',
          pluginVersion: '1.0.0',
          agentId: 'agent',
          backendId: 'agent',
          occurrenceId: 'occurrence:plugin.acme:1',
          sourceCustody: {
            kind: 'managed',
            immutableGenerationId: 'generation-1',
            installSource: 'npm',
          },
        },
      },
      runnerAgentInvocationContext: Object.freeze({
        cwd: '/tmp/project',
        environment: Object.freeze({}),
        providerBindingActive: true,
      }),
      extraEnvForChildWithMessage: {
        PROVIDER_SECRET: 'must-not-become-daemon-authority',
      },
    });

    await expect(resolveWindowsTerminalWebhook(
      input,
      (tracked) => {
        expect(tracked).toMatchObject({
          agentRuntimeDaemonServiceAuthorityFilePath:
            '/private/runner-authority.json',
          runnerAgentBootstrapIdentity: {
            agentId: 'agent',
            backendId: 'agent',
          },
          runnerAgentInvocationContext: {
            cwd: '/tmp/project',
            environment: {},
            providerBindingActive: true,
          },
        });
        expect(JSON.stringify(tracked)).not.toContain(
          'must-not-become-daemon-authority',
        );
        tracked.happySessionId = 'session-8888';
      },
    )).resolves.toMatchObject({
      type: 'success',
      sessionId: 'session-8888',
    });
  });

  async function withPackagedWindowsCli<T>(fn: (binaryPath: string) => Promise<T> | T): Promise<T> {
    if (!originalPlatformDescriptor) {
      throw new Error('Expected process.platform descriptor to be available');
    }

    return await withTempDir('happier-windows-hosted-', async (dir) => {
      const packageDistDir = join(dir, 'package-dist');
      const entrypoint = join(packageDistDir, 'index.mjs');
      const binaryPath = join(dir, 'happier.exe');
      mkdirSync(packageDistDir, { recursive: true });
      writeFileSync(entrypoint, 'export {};\n', 'utf8');
      writeFileSync(binaryPath, '', 'utf8');

      Object.defineProperty(process, 'platform', {
        ...originalPlatformDescriptor,
        value: 'win32',
      });

      envScope.patch({
        HAPPIER_CLI_SUBPROCESS_RUNTIME: 'node',
        HAPPIER_CLI_SUBPROCESS_ENTRYPOINT: entrypoint,
        HAPPIER_CLI_SUBPROCESS_PREFER_TSX: '0',
        HAPPIER_CLI_SUBPROCESS_ALLOW_TSX_FALLBACK: '0',
        HAPPIER_VARIANT: undefined,
        HAPPIER_STACK_REPO_DIR: undefined,
        HAPPIER_STACK_CLI_ROOT_DIR: undefined,
        HAPPIER_STACK_STACK: undefined,
        HAPPIER_WINDOWS_SESSION_RUNNER_BINARY: undefined,
      });

      return await fn(binaryPath);
    });
  }

  it('runs the final provider authorization guard immediately before Windows child creation', async () => {
    await withPackagedWindowsCli(async () => {
      const refusal = {
        type: 'error' as const,
        errorCode: SPAWN_SESSION_ERROR_CODES.SPAWN_VALIDATION_FAILED,
        errorMessage: 'provider_authorization_changed',
      };
      const revalidateBeforeCommit = vi.fn(async () => refusal);

      await expect(spawnWindowsHostedSessionAndWaitForWebhook(createParams({ revalidateBeforeCommit })))
        .resolves.toEqual(refusal);
      expect(revalidateBeforeCommit).toHaveBeenCalledTimes(1);
      expect(mocks.startHappySessionInVisibleWindowsConsole).not.toHaveBeenCalled();
      expect(mocks.startHappySessionInWindowsTerminal).not.toHaveBeenCalled();
    });
  });

  it('starts visible console sessions through the packaged Windows binary', async () => {
    await withPackagedWindowsCli(async (binaryPath) => {
      await expect(spawnWindowsHostedSessionAndWaitForWebhook(createParams())).resolves.toEqual({
        type: 'success',
        sessionId: 'session-7777',
      });

      expect(mocks.startHappySessionInVisibleWindowsConsole).toHaveBeenCalledWith(expect.objectContaining({
        filePath: binaryPath,
        args: expect.arrayContaining([
          'codex',
          '--happy-terminal-mode',
          'windows_console',
        ]),
      }));
      const consoleCalls =
        mocks.startHappySessionInVisibleWindowsConsole
          .mock.calls as unknown as Array<[
            { args: string[] },
          ]>;
      const consoleLaunch = consoleCalls[0]?.[0];
      expect(consoleLaunch?.args).not.toContain(
        '--happy-terminal-launch-correlation',
      );
      expect(mocks.writeTerminalAttachmentInfo).toHaveBeenCalledWith(
        expect.objectContaining({
          sessionId: 'session-7777',
          terminal: expect.objectContaining({
            mode: 'windows_console',
            requested: 'console',
            windows: {
              host: 'console',
              pid: 7777,
            },
          }),
        }),
      );
    });
  });

  it('installs visible-console webhook custody before accepted marker persistence completes', async () => {
    await withPackagedWindowsCli(async () => {
      const order: string[] = [];
      let resolveMarker!: () => void;
      const markerPersistence = new Promise<void>((resolve) => {
        resolveMarker = resolve;
      });
      const persistAcceptedSpawnMarker = vi.fn(
        async () => {
          order.push('marker-start');
          await markerPersistence;
          order.push('marker-end');
        },
      );
      const input = createParams({
        spawnLifecycleCallbacks: {
          ...createParams().spawnLifecycleCallbacks,
          persistAcceptedSpawnMarker,
        },
      });

      const pending = spawnWindowsHostedSessionAndWaitForWebhook(input);
      await vi.waitFor(() => {
        expect(order).toEqual(['marker-start']);
        expect(input.spawnAwaiterByKey.has(keyFor(input, 7777))).toBe(true);
      });
      expect(
        trackedFor(input, 7777)?.acceptedSpawnMarkerGate,
      ).toEqual(expect.any(Promise));

      resolveMarker();
      await expect(pending).resolves.toEqual({
        type: 'success',
        sessionId: 'session-7777',
      });
      expect(order).toEqual([
        'marker-start',
        'marker-end',
      ]);
    });
  });

  it('retains denied custody when marker publication fails so a late hosted webhook cannot be adopted externally', async () => {
    await withPackagedWindowsCli(async () => {
      const persistAcceptedSpawnMarker = vi.fn(async () => {});
      persistAcceptedSpawnMarker.mockRejectedValueOnce(new Error('marker refused'));
      const input = createParams({
        windowsLaunchMode: 'windows_terminal',
        spawnLifecycleCallbacks: {
          ...createParams().spawnLifecycleCallbacks,
          persistAcceptedSpawnMarker,
        },
      });

      const pending =
        spawnWindowsHostedSessionAndWaitForWebhook(input);
      await vi.waitFor(() => {
        expect(
          trackedFor(input, 8888)
            ?.persistWindowsTerminalAcceptedAgentMarker,
        ).toEqual(expect.any(Function));
      });
      await expect(
        trackedFor(input, 8888)!
          .persistWindowsTerminalAcceptedAgentMarker?.({
            pid: 9_999,
            processStartTimeMs: 2_000,
            processCommandHash: 'a'.repeat(64),
          }),
      ).rejects.toThrow('marker refused');
      await expect(pending).rejects.toThrow('marker refused');
      expect(mocks.visibleConsoleCancel).not.toHaveBeenCalled();
      expect(input.onChildExited).toHaveBeenCalledWith(
        8888,
        expect.objectContaining({
          reason: 'startup-cancelled-before-ack',
        }),
      );
      expect(trackedFor(input, 8888) !== undefined).toBe(false);
    });
  });

  it('retires the exact Windows-hosted startup owner when canonical readiness is refused', async () => {
    await withPackagedWindowsCli(async () => {
      const input = createParams();
      const deliverReport = mocks.reportVisibleSession;
      mocks.reportVisibleSession = (pid) => {
          const tracked = trackedFor(input, pid);
          Object.assign(tracked!, {
            happySessionId: 'session-windows-readiness-refused',
            spawnStartupReadinessFailure: {
              type: 'error',
              errorCode: SPAWN_SESSION_ERROR_CODES.SPAWN_VALIDATION_FAILED,
              errorMessage: 'managed_provider_request_auth_activation_failed',
            },
          });
          deliverReport?.(pid);
      };

      await expect(
        spawnWindowsHostedSessionAndWaitForWebhook(input),
      ).resolves.toMatchObject({
        type: 'error',
        errorCode: SPAWN_SESSION_ERROR_CODES.SPAWN_VALIDATION_FAILED,
      });
      expect(mocks.visibleConsoleCancel).toHaveBeenCalledOnce();
      expect(input.cleanupSpawnResources).toHaveBeenCalledOnce();
      expect(
        vi.mocked(
          input.cleanupSpawnResources,
        ).mock.invocationCallOrder[0],
      ).toBeLessThan(
        mocks.visibleConsoleCancel.mock.invocationCallOrder[0]!,
      );
      expect(input.onChildExited).toHaveBeenCalledOnce();
      expect(trackedFor(input, 7777) !== undefined).toBe(false);
    });
  });

  it('sanitizes provider credentials from Windows launcher errors and diagnostics', async () => {
    await withPackagedWindowsCli(async () => {
      const rawSecret = 'provider-secret-windows';
      mocks.startHappySessionInVisibleWindowsConsole.mockResolvedValueOnce({
        ok: false as const,
        errorMessage: `launcher echoed ${rawSecret}`,
      });
      const logDebug = vi.fn();
      const params = createParams({
        sanitizeDiagnosticText: (value: string) => value.replaceAll(rawSecret, '[REDACTED]'),
        logDebug,
      });

      const result = await spawnWindowsHostedSessionAndWaitForWebhook(params);
      expect(JSON.stringify(result)).not.toContain(rawSecret);
      expect(JSON.stringify(logDebug.mock.calls)).not.toContain(rawSecret);
      expect(JSON.stringify(result)).toContain('[REDACTED]');
    });
  });

  it('builds visible console launch env from the daemon-owned process env', async () => {
    await withPackagedWindowsCli(async () => {
      envScope.patch({
        HAPPIER_WINDOWS_HOSTED_AMBIENT_ONLY_TEST: 'ambient-only',
        HAPPIER_WINDOWS_HOSTED_SHARED_TEST: 'ambient',
      });
      await expect(spawnWindowsHostedSessionAndWaitForWebhook(createParams({
        processEnv: {
          ...process.env,
          HAPPIER_WINDOWS_HOSTED_AMBIENT_ONLY_TEST: undefined,
          HAPPIER_WINDOWS_HOSTED_DAEMON_ONLY_TEST: 'daemon-only',
          HAPPIER_WINDOWS_HOSTED_SHARED_TEST: 'daemon',
        },
        extraEnvForChildWithMessage: {
          HAPPIER_WINDOWS_HOSTED_SHARED_TEST: 'message',
          HAPPIER_WINDOWS_HOSTED_MESSAGE_ONLY_TEST: 'message-only',
        },
      }))).resolves.toEqual({
        type: 'success',
        sessionId: 'session-7777',
      });

      expect(mocks.startHappySessionInVisibleWindowsConsole).toHaveBeenCalledTimes(1);
      const visibleConsoleCalls = mocks.startHappySessionInVisibleWindowsConsole.mock.calls as unknown as
        Array<[{ env?: NodeJS.ProcessEnv }]>;
      const launchArgs = visibleConsoleCalls[0]?.[0];
      const launchedEnv = launchArgs?.env;
      expect(launchedEnv).toMatchObject({
        HAPPIER_WINDOWS_HOSTED_DAEMON_ONLY_TEST: 'daemon-only',
        HAPPIER_WINDOWS_HOSTED_SHARED_TEST: 'message',
        HAPPIER_WINDOWS_HOSTED_MESSAGE_ONLY_TEST: 'message-only',
      });
      expect(launchedEnv?.HAPPIER_WINDOWS_HOSTED_AMBIENT_ONLY_TEST).toBeUndefined();
    });
  });

  it('builds Windows hosted launch env through the canonical session child env builder', async () => {
    await withPackagedWindowsCli(async () => {
      await expect(spawnWindowsHostedSessionAndWaitForWebhook(createParams({
        processEnv: {
          ...process.env,
          HAPPIER_STACK_STACK: 'repo-dev',
          HAPPIER_STACK_ENV_FILE: 'C:\\happier\\repo-dev\\env',
          HAPPIER_STACK_PROCESS_KIND: 'infra',
          HAPPIER_DAEMON_RUNTIME_ID: 'runtime-parent',
          HAPPIER_DAEMON_STARTUP_SOURCE: 'self-restart',
          HAPPIER_DAEMON_TAKEOVER: '1',
        },
        extraEnvForChildWithMessage: {},
      }))).resolves.toEqual({
        type: 'success',
        sessionId: 'session-7777',
      });

      const visibleConsoleCalls = mocks.startHappySessionInVisibleWindowsConsole.mock.calls as unknown as
        Array<[{ env?: NodeJS.ProcessEnv }]>;
      const launchedEnv = visibleConsoleCalls[0]?.[0]?.env;
      expect(launchedEnv?.HAPPIER_STACK_PROCESS_KIND).toBe('session');
      expect(launchedEnv?.HAPPIER_DAEMON_RUNTIME_ID).toBeUndefined();
      expect(launchedEnv?.HAPPIER_DAEMON_STARTUP_SOURCE).toBeUndefined();
      expect(launchedEnv?.HAPPIER_DAEMON_TAKEOVER).toBeUndefined();
    });
  });

  it('starts Windows Terminal sessions through the packaged Windows binary', async () => {
    await withPackagedWindowsCli(async (binaryPath) => {
      const input = createParams({
        windowsLaunchMode: 'windows_terminal',
      });
      await expect(resolveWindowsTerminalWebhook(
        input,
        (trackedSession) => {
          trackedSession.happySessionId = 'session-8888';
        },
      )).resolves.toEqual({
        type: 'success',
        sessionId: 'session-8888',
      });

      expect(mocks.startHappySessionInWindowsTerminal).toHaveBeenCalledWith(expect.objectContaining({
        filePath: binaryPath,
        args: expect.arrayContaining([
          'codex',
          '--happy-terminal-mode',
          'windows_terminal',
          '--happy-terminal-launch-correlation',
        ]),
      }));
      const terminalCalls = (
        mocks.startHappySessionInWindowsTerminal.mock.calls
      ) as unknown as Array<[
            {
              args: string[];
            },
          ]>;
      const terminalLaunch = terminalCalls[0]?.[0];
      const correlationIndex = terminalLaunch?.args.indexOf(
        '--happy-terminal-launch-correlation',
      ) ?? -1;
      expect(terminalLaunch?.args[correlationIndex + 1]).toMatch(
        /^[a-f0-9]{32}$/u,
      );
      expect(input.trackedSessionsByKey.size).toBe(1);
      expect(mocks.writeTerminalAttachmentInfo).toHaveBeenCalledWith(expect.objectContaining({
        sessionId: 'session-8888',
        terminal: expect.objectContaining({
          mode: 'windows_terminal',
          requested: 'windows_terminal',
          windows: expect.objectContaining({
            host: 'windows_terminal',
          }),
        }),
      }));
    });
  });

  it.each([
    ['readiness refusal', false],
    ['webhook timeout', true],
  ] as const)(
    'proves Windows Terminal retirement from two quiescent zero scans on %s',
    async (_label, timedOut) => {
      await withPackagedWindowsCli(async () => {
        const input = createParams({
          windowsLaunchMode: 'windows_terminal',
        });
        if (timedOut) {
          process.env.HAPPIER_DAEMON_SESSION_WEBHOOK_TIMEOUT_MS =
            '10';
        }

        const pending = timedOut
          ? spawnWindowsHostedSessionAndWaitForWebhook(input)
          : resolveWindowsTerminalWebhook(input, (tracked) => {
            tracked.spawnStartupReadinessFailure = {
              type: 'error',
              errorCode:
                SPAWN_SESSION_ERROR_CODES.SPAWN_VALIDATION_FAILED,
              errorMessage:
                'managed_provider_request_auth_activation_failed',
            };
          });

        await expect(pending).resolves.toMatchObject({
          type: 'error',
          errorCode: timedOut
            ? SPAWN_SESSION_ERROR_CODES.SESSION_WEBHOOK_TIMEOUT
            : SPAWN_SESSION_ERROR_CODES.SPAWN_VALIDATION_FAILED,
        });
        expect(mocks.visibleConsoleCancel).not.toHaveBeenCalled();
        expect(input.cleanupSpawnResources).toHaveBeenCalledOnce();
        expect(input.onChildExited).toHaveBeenCalledOnce();
        expect(trackedFor(input, 8888) !== undefined).toBe(false);
        expect(mocks.writeTerminalAttachmentInfo).not.toHaveBeenCalled();
      });
    },
  );

  it('waits for an overlapping exact Agent marker write and removes it after timeout retirement', async () => {
    await withPackagedWindowsCli(async () => {
      let resolveMarkerWrite!: () => void;
      const markerWriteBlocked =
        new Promise<void>((resolve) => {
          resolveMarkerWrite = resolve;
        });
      const persistAcceptedSpawnMarker = vi.fn(
        async () => {
          await markerWriteBlocked;
        },
      );
      const removeAcceptedSpawnMarkerIfOwned =
        vi.fn(async () => true);
      const input = createParams({
        windowsLaunchMode: 'windows_terminal',
        spawnLifecycleCallbacks: {
          ...createParams().spawnLifecycleCallbacks,
          persistAcceptedSpawnMarker,
          removeAcceptedSpawnMarkerIfOwned,
        },
      });

      const pending =
        spawnWindowsHostedSessionAndWaitForWebhook(input);
      await vi.waitFor(() => {
        expect(
          trackedFor(input, 8888)
            ?.persistWindowsTerminalAcceptedAgentMarker,
        ).toEqual(expect.any(Function));
      });
      const tracked = trackedFor(input, 8888)!;
      tracked.happySessionId =
        'session-timeout-overlap';
      const exactAgentIdentity = {
        pid: 9_999,
        processStartTimeMs: 2_000,
        processCommandHash: 'a'.repeat(64),
      };
      const markerWrite = tracked
        .persistWindowsTerminalAcceptedAgentMarker!(
          exactAgentIdentity,
        );
      await vi.waitFor(() => {
        expect(persistAcceptedSpawnMarker)
          .toHaveBeenCalledOnce();
      });
      tracked.sessionWebhookTimedOutAtMs = Date.now();
      input.spawnResultResolverByKey.get(keyFor(input, 8888))?.({
        type: 'error',
        errorCode:
          SPAWN_SESSION_ERROR_CODES
            .SESSION_WEBHOOK_TIMEOUT,
        errorMessage:
          'Session webhook timeout for PID 8888',
      });

      expect(removeAcceptedSpawnMarkerIfOwned)
        .not.toHaveBeenCalled();
      resolveMarkerWrite();
      await markerWrite;

      await expect(pending).resolves.toMatchObject({
        type: 'error',
        errorCode:
          SPAWN_SESSION_ERROR_CODES
            .SESSION_WEBHOOK_TIMEOUT,
      });
      expect(
        removeAcceptedSpawnMarkerIfOwned,
      ).toHaveBeenCalledOnce();
      expect(
        removeAcceptedSpawnMarkerIfOwned,
      ).toHaveBeenCalledWith({
        trackingKey: tracked.trackingKey,
        happySessionId:
          'session-timeout-overlap',
        processStartTimeMs:
          exactAgentIdentity.processStartTimeMs,
        processCommandHash:
          exactAgentIdentity.processCommandHash,
        isStillOwned: expect.any(Function),
      });
      expect(input.onChildExited).toHaveBeenCalledOnce();
      expect(trackedFor(input, 8888) !== undefined)
        .toBe(false);
    });
  });

  it('bounds a never-settling Windows Terminal dispatcher through provisional hosted custody', async () => {
    await withPackagedWindowsCli(async () => {
      const stopDispatcher = vi.fn();
      mocks.startHappySessionInWindowsTerminal
        .mockImplementationOnce((params) => {
          params.onDispatcherSpawned?.(
            8_888,
            stopDispatcher,
          );
          return new Promise<never>(() => {});
        });
      const input = createParams({
        windowsLaunchMode: 'windows_terminal',
      });

      const pending =
        spawnWindowsHostedSessionAndWaitForWebhook(input);
      await vi.waitFor(() => {
        expect(
          input.spawnResultResolverByKey.get(keyFor(input, 8888)),
        ).toEqual(expect.any(Function));
      });
      const tracked = trackedFor(input, 8888)!;
      tracked.sessionWebhookTimedOutAtMs = Date.now();
      input.spawnResultResolverByKey.get(keyFor(input, 8888))?.({
        type: 'error',
        errorCode:
          SPAWN_SESSION_ERROR_CODES
            .SESSION_WEBHOOK_TIMEOUT,
        errorMessage:
          'Session webhook timeout for PID 8888',
      });

      await expect(pending).resolves.toMatchObject({
        type: 'error',
        errorCode:
          SPAWN_SESSION_ERROR_CODES
            .SESSION_WEBHOOK_TIMEOUT,
      });
      expect(stopDispatcher).toHaveBeenCalledOnce();
      expect(
        mocks.startHappySessionInVisibleWindowsConsole,
      ).not.toHaveBeenCalled();
      expect(input.cleanupSpawnResources)
        .toHaveBeenCalledOnce();
      expect(input.onChildExited).toHaveBeenCalledOnce();
      expect(trackedFor(input, 8888) !== undefined)
        .toBe(false);
    });
  });

  it('preserves the timeout after exact Agent retirement when target marker removal fails', async () => {
    await withPackagedWindowsCli(async () => {
      const processCommand =
        '"C:\\Program Files\\Happier\\happier.exe" codex';
      let agentAlive = true;
      const terminateProcessTreeFn = vi.fn(
        async () => {
          agentAlive = false;
        },
      );
      const removeAcceptedSpawnMarkerIfOwned =
        vi.fn(async () => {
          throw new Error('marker removal failed');
        });
      const input = createParams({
        windowsLaunchMode: 'windows_terminal',
        spawnLifecycleCallbacks: {
          ...createParams().spawnLifecycleCallbacks,
          removeAcceptedSpawnMarkerIfOwned,
        },
        windowsProcessCustodyDependencies: {
          readAllWindowsProcessFactsFn:
            async () => new Map(),
          readProcessIdentityByPidFn:
            async (pid) =>
              pid === 9_999 && agentAlive
                ? {
                    pid,
                    processStartTimeMs: 2_000,
                    command: processCommand,
                  }
                : null,
          terminateProcessTreeFn,
          isPidAliveFn: (pid) =>
            pid === 9_999 && agentAlive,
          nowFn: () => 0,
          sleepFn: async () => undefined,
        },
      });

      const pending =
        spawnWindowsHostedSessionAndWaitForWebhook(input);
      await vi.waitFor(() => {
        expect(
          trackedFor(input, 8888)
            ?.persistWindowsTerminalAcceptedAgentMarker,
        ).toEqual(expect.any(Function));
      });
      const tracked = trackedFor(input, 8888)!;
      const exactAgentIdentity = {
        pid: 9_999,
        processStartTimeMs: 2_000,
        processCommandHash:
          hashProcessCommand(processCommand),
      };
      tracked.happySessionId =
        'session-marker-cleanup-failure';
      tracked.runnerProcessIdentity =
        exactAgentIdentity;
      await tracked
        .persistWindowsTerminalAcceptedAgentMarker!(
          exactAgentIdentity,
        );
      tracked.sessionWebhookTimedOutAtMs = Date.now();
      input.spawnResultResolverByKey.get(keyFor(input, 8888))?.({
        type: 'error',
        errorCode:
          SPAWN_SESSION_ERROR_CODES
            .SESSION_WEBHOOK_TIMEOUT,
        errorMessage:
          'Session webhook timeout for PID 8888',
      });

      await expect(pending).resolves.toEqual({
        type: 'error',
        errorCode:
          SPAWN_SESSION_ERROR_CODES.SESSION_WEBHOOK_TIMEOUT,
        errorMessage: 'Session webhook timeout for PID 8888',
      });
      expect(terminateProcessTreeFn)
        .toHaveBeenCalledOnce();
      expect(removeAcceptedSpawnMarkerIfOwned)
        .toHaveBeenCalledOnce();
      expect(input.onChildExited).toHaveBeenCalledOnce();
      expect(trackedFor(input, 8888) !== undefined)
        .toBe(false);
      expect(
        mocks.startHappySessionInVisibleWindowsConsole,
      ).not.toHaveBeenCalled();
    });
  });

  it('proves Windows Terminal retirement when marker publication fails before ACK', async () => {
    await withPackagedWindowsCli(async () => {
      const persistAcceptedSpawnMarker = vi.fn(
        async () => {
          throw new Error('marker refused');
        },
      );
      const input = createParams({
        windowsLaunchMode: 'windows_terminal',
        spawnLifecycleCallbacks: {
          ...createParams().spawnLifecycleCallbacks,
          persistAcceptedSpawnMarker,
        },
      });

      const pending =
        spawnWindowsHostedSessionAndWaitForWebhook(input);
      await vi.waitFor(() => {
        expect(
          trackedFor(input, 8888)
            ?.persistWindowsTerminalAcceptedAgentMarker,
        ).toEqual(expect.any(Function));
      });
      await expect(
        trackedFor(input, 8888)!
          .persistWindowsTerminalAcceptedAgentMarker?.({
            pid: 9_999,
            processStartTimeMs: 2_000,
            processCommandHash: 'a'.repeat(64),
          }),
      ).rejects.toThrow('marker refused');
      await expect(pending).rejects.toThrow(
        'marker refused',
      );
      expect(mocks.visibleConsoleCancel).not.toHaveBeenCalled();
      expect(input.cleanupSpawnResources).toHaveBeenCalledOnce();
      expect(input.onChildExited).toHaveBeenCalledOnce();
      expect(trackedFor(input, 8888) !== undefined).toBe(false);
      expect(mocks.writeTerminalAttachmentInfo).not.toHaveBeenCalled();
    });
  });

  it.each([
    ['console', 'windows_console'],
    ['windows_terminal', 'windows_terminal'],
  ] as const)('uses the admitted immutable runner decision for %s launches', async (windowsLaunchMode, terminalMode) => {
    await withPackagedWindowsCli(async () => {
      const immutableEntrypoint = 'C:\\runtime\\.runner-snapshots\\0123456789abcdef\\index.mjs';
      const params = createParams({
        windowsLaunchMode,
        runnerLaunchOptions: {
          runtimeDecision: {
            runtime: 'node',
            argvPrefix: ['--no-warnings', '--no-deprecation', immutableEntrypoint],
            env: { HAPPIER_TEST_ADMITTED_CLOSURE: '0123456789abcdef' },
          },
        },
      });

      const result = windowsLaunchMode === 'windows_terminal'
        ? resolveWindowsTerminalWebhook(
            params,
            (trackedSession) => {
              trackedSession.happySessionId = 'session-8888';
            },
          )
        : spawnWindowsHostedSessionAndWaitForWebhook(params);
      await expect(result).resolves.toEqual({
        type: 'success',
        sessionId: windowsLaunchMode === 'windows_terminal' ? 'session-8888' : 'session-7777',
      });

      const spawner = windowsLaunchMode === 'windows_terminal'
        ? mocks.startHappySessionInWindowsTerminal
        : mocks.startHappySessionInVisibleWindowsConsole;
      expect(spawner).toHaveBeenCalledWith(expect.objectContaining({
        args: expect.arrayContaining([
          immutableEntrypoint,
          'codex',
          '--happy-terminal-mode',
          terminalMode,
        ]),
        env: expect.objectContaining({
          HAPPIER_TEST_ADMITTED_CLOSURE: '0123456789abcdef',
        }),
      }));
    });
  });

  it('retires the provisional Terminal startup when the dispatcher confirms Windows refused it', async () => {
    await withPackagedWindowsCli(async () => {
      mocks.startHappySessionInWindowsTerminal.mockImplementationOnce(async ({ onDispatcherSpawned }) => {
        onDispatcherSpawned?.(8888, vi.fn());
        return { ok: false, dispatch: 'not_started', errorMessage: 'Windows could not start Windows Terminal' };
      });
      const params = createParams({ windowsLaunchMode: 'windows_terminal' });

      await expect(spawnWindowsHostedSessionAndWaitForWebhook(params)).resolves.toMatchObject({
        type: 'error',
        errorCode: SPAWN_SESSION_ERROR_CODES.SPAWN_FAILED,
        errorMessage: 'Windows could not start Windows Terminal',
      });

      expect(params.trackedSessionsByKey.size).toBe(0);
      expect(params.spawnAwaiterByKey.size).toBe(0);
      expect(params.spawnResultResolverByKey.size).toBe(0);
      expect(params.spawnWebhookTimeoutByKey.size).toBe(0);
      expect(mocks.startHappySessionInVisibleWindowsConsole).not.toHaveBeenCalled();
    });
  });

  it.each([false, true])('preserves a Windows Terminal dispatch failure without Console fallback (cleanup failure: %s)', async cleanupFails => {
    await withPackagedWindowsCli(async () => {
      mocks.startHappySessionInWindowsTerminal.mockResolvedValueOnce({
        ok: false,
        dispatch: 'not_started',
        errorMessage: 'wt.exe unavailable',
      });

      const params = createParams({
        windowsLaunchMode: 'windows_terminal',
      });
      if (cleanupFails) params.cleanupSpawnResources = vi.fn(async () => { throw new Error('private cleanup failure'); });
      await expect(spawnWindowsHostedSessionAndWaitForWebhook(params)).resolves.toMatchObject({
        type: 'error',
        errorCode: SPAWN_SESSION_ERROR_CODES.SPAWN_FAILED,
        errorMessage: 'wt.exe unavailable',
      });

      expect(mocks.startHappySessionInVisibleWindowsConsole).not.toHaveBeenCalled();
      expect(mocks.writeTerminalAttachmentInfo).not.toHaveBeenCalled();
    });
  });
});
