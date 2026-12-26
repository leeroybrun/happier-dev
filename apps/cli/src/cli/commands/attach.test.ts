import { hostname } from 'node:os';

import axios from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createPlainSessionOwnerMetadataEnvelopeV1,
  SessionOwnerMetadataV1Schema,
} from '@happier-dev/protocol';

import type { BackendExecutionSurfaces } from '@/agent/runtime/registry/engineRegistryTypes';
import type { AnyTerminalRuntimeOps } from '@/agent/terminalRuntime/providers/types';
import type { AttachSurfaceV1 } from '@happier-dev/agents';
import type { Credentials, TokenOnlyCredentials } from '@/persistence';
import { AccountSettingsEncryptionMaterialUnavailableError } from '@/settings/accountSettings/accountSettingsEncryptionMaterial';
import { AccountSettingsStaleError } from '@/settings/accountSettings/accountSettingsRefreshError';
import { tryDecryptSessionOwnerMetadataView } from '@/session/transport/encryption/sessionEncryptionContext';
import { createAccountEncryptionCurrentnessFixture, createSessionRecordFixture } from '@/testkit/backends/sessionFixtures';

import { handleAttachCommand } from './attach';

const {
  resolveBackendExecutionSurfaces,
  createMockBackendExecutionSurfaces,
  bootstrapAccountSettingsContext,
} = vi.hoisted(() => {
  const createMockBackendExecutionSurfaces = (backendId: string | null | undefined): BackendExecutionSurfaces => {
    if (backendId === 'opencode') {
      const attach: AttachSurfaceV1 = {
        evaluateAvailability: async () => ({ available: true }),
        attach: async () => ({ ok: true, value: { exitCode: 0 } }),
      };
      return {
        terminalRuntime: null,
        externalSession: null,
        attach,
        handoff: null,
        fork: null,
      };
    }

    if (backendId === 'claude' || backendId === 'codex' || backendId === 'ohMyPi') {
      const terminalRuntime: AnyTerminalRuntimeOps = backendId === 'ohMyPi'
        ? {}
        : {
            launch: async () => 'launched',
          };
      return {
        terminalRuntime,
        externalSession: null,
        attach: null,
        handoff: null,
        fork: null,
      };
    }

    return {
      terminalRuntime: null,
      externalSession: null,
      attach: null,
      handoff: null,
      fork: null,
    };
  };
  const resolveBackendExecutionSurfaces = vi.fn(createMockBackendExecutionSurfaces);
  return {
    resolveBackendExecutionSurfaces,
    createMockBackendExecutionSurfaces,
    bootstrapAccountSettingsContext: vi.fn(),
  };
});

vi.mock('@/agent/runtime/registry/engineRegistry', () => ({
  resolveBackendExecutionSurfaces,
}));

vi.mock('@/settings/accountSettings/bootstrapAccountSettingsContext', () => ({
  bootstrapAccountSettingsContext,
}));
vi.mock('axios');

describe('happier attach', () => {
  const localMachineId = 'machine-local';
  const credentials: TokenOnlyCredentials = { token: 'token-1', encryption: null };
  const previousManagedServerStatePath = process.env.HAPPIER_OPENCODE_SERVER_STATE_PATH;
  const exitSpy = vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
    throw new Error(`process.exit(${code ?? 0})`);
  }) as any);

  beforeEach(() => {
    exitSpy.mockClear();
    bootstrapAccountSettingsContext.mockResolvedValue({ settings: {} });
    vi.mocked(axios.get).mockReset().mockResolvedValue({
      status: 200,
      data: createAccountEncryptionCurrentnessFixture({ version: 1, updatedAt: 1 }),
    });
  });

  afterEach(() => {
    resolveBackendExecutionSurfaces.mockReset().mockImplementation(createMockBackendExecutionSurfaces);
    bootstrapAccountSettingsContext.mockReset();
    if (previousManagedServerStatePath === undefined) {
      delete process.env.HAPPIER_OPENCODE_SERVER_STATE_PATH;
    } else {
      process.env.HAPPIER_OPENCODE_SERVER_STATE_PATH = previousManagedServerStatePath;
    }
    vi.unstubAllGlobals();
  });

  it('rejects explicit tmux attach for sessions from another machine', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const rawSession = createSessionRecordFixture({
      id: 'sid_remote_tmux_1',
      active: true,
      encryptionMode: 'plain',
      metadata: JSON.stringify({
        machineId: 'machine-remote',
        path: '/tmp/claude-workspace',
        flavor: 'claude',
        terminal: {
          mode: 'tmux',
          requested: 'tmux',
          tmux: {
            target: 'happy:session-1',
          },
        },
      }),
    });

    await expect((handleAttachCommand as any)(['sid_remote_tmux_1'], {
      readCredentialsFn: async () => credentials,
      readActiveMachineIdFn: async () => 'machine-local',
      fetchSessionByIdFn: async () => rawSession,
      readTerminalAttachmentInfoFn: async () => null,
      runProviderAttachFn: vi.fn(async () => false),
      runTmuxAttachFn: vi.fn(async () => 0),
      // The machine check is under test, not this computer's tmux install.
      isTmuxAvailableFn: async () => true,
    })).rejects.toThrow('process.exit(1)');

    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('Session belongs to another machine and cannot be attached from this computer.'));
    errorSpy.mockRestore();
  });

  it.each([
    [
      'retained encrypted settings without account encryption material',
      new AccountSettingsEncryptionMaterialUnavailableError(),
    ],
    [
      'corrupt encrypted settings',
      Object.assign(new Error('The account settings payload could not be decrypted.'), {
        code: 'ACCOUNT_SETTINGS_DECRYPT_FAILED' as const,
      }),
    ],
    [
      'unavailable current settings',
      new AccountSettingsStaleError(),
    ],
  ])('does not build an interactive attach selection with empty defaults when %s', async (
    _caseName,
    settingsError,
  ) => {
    const fetchSessionsPageFn = vi.fn(async () => ({
      sessions: [],
      nextCursor: null,
      hasNext: false,
    }));
    const selectAttachableSessionIdFn = vi.fn(async () => ({
      type: 'cancelled' as const,
    }));
    bootstrapAccountSettingsContext.mockRejectedValueOnce(settingsError);

    await expect(handleAttachCommand([], {
      readCredentialsFn: async () => ({
        token: 'token-only',
        encryption: null,
      }),
      readActiveMachineIdFn: async () => localMachineId,
      fetchSessionsPageFn,
      canUseInkSelectorFn: () => true,
      selectAttachableSessionIdFn,
      readTerminalAttachmentInfoFn: async () => null,
    })).rejects.toBe(settingsError);

    expect(fetchSessionsPageFn).not.toHaveBeenCalled();
    expect(selectAttachableSessionIdFn).not.toHaveBeenCalled();
  });

  it('awaits a provisional empty Settings refresh before interactive selection', async () => {
    const settingsError = new AccountSettingsEncryptionMaterialUnavailableError();
    const fetchSessionsPageFn = vi.fn(async () => ({
      sessions: [],
      nextCursor: null,
      hasNext: false,
    }));
    bootstrapAccountSettingsContext.mockResolvedValueOnce({
      source: 'none',
      settings: {},
      settingsVersion: 0,
      loadedAtMs: Date.now(),
      settingsSecretsReadKeys: [],
      whenRefreshed: Promise.reject(settingsError),
    });

    await expect(handleAttachCommand([], {
      readCredentialsFn: async () => ({
        token: 'token-only',
        encryption: null,
      }),
      readActiveMachineIdFn: async () => localMachineId,
      fetchSessionsPageFn,
      canUseInkSelectorFn: () => true,
      selectAttachableSessionIdFn: async () => ({ type: 'cancelled' }),
      readTerminalAttachmentInfoFn: async () => null,
    })).rejects.toBe(settingsError);

    expect(fetchSessionsPageFn).not.toHaveBeenCalled();
  });

  it('allows explicit remote provider attach when machine ownership is missing', async () => {
    const rawSession = createSessionRecordFixture({
      id: 'sid_opencode_missing_machine_1',
      active: true,
      encryptionMode: 'plain',
      metadata: JSON.stringify({
        path: '/tmp/opencode-workspace',
        host: 'test',
        flavor: 'opencode',
        opencodeSessionId: 'vendor-session-1',
        opencodeBackendMode: 'server',
        opencodeServerBaseUrl: 'http://127.0.0.1:4096/',
        opencodeServerBaseUrlExplicit: true,
      }),
    });
    const runProviderAttachFn = vi.fn(async () => 0);

    await (handleAttachCommand as any)(['sid_opencode_missing_machine_1'], {
      readCredentialsFn: async () => credentials,
      readActiveMachineIdFn: async () => 'machine-local',
      fetchSessionByIdFn: async () => rawSession,
      readTerminalAttachmentInfoFn: async () => null,
      runProviderAttachFn,
      runTmuxAttachFn: vi.fn(async () => 0),
    });

    expect(runProviderAttachFn).toHaveBeenCalledWith(expect.objectContaining({
      agentId: 'opencode',
      sessionId: 'sid_opencode_missing_machine_1',
    }));
  });

  it.each([0, 7])('dispatches provider-native attach through the generic backend execution surface when no custom runner is supplied (surface exit code %i)', async (surfaceExitCode) => {
    const rawSession = createSessionRecordFixture({
      id: 'sid_opencode_generic_attach_1',
      active: true,
      encryptionMode: 'plain',
      metadata: JSON.stringify({
        path: '/tmp/opencode-workspace',
        host: 'test',
        flavor: 'opencode',
        opencodeSessionId: 'vendor-session-1',
        opencodeBackendMode: 'server',
        opencodeServerBaseUrl: 'http://127.0.0.1:4096/',
        opencodeServerBaseUrlExplicit: true,
      }),
    });
    const surfaceAttach = vi.fn<AttachSurfaceV1['attach']>(async () => ({ ok: true, value: { exitCode: surfaceExitCode } }));
    resolveBackendExecutionSurfaces.mockImplementation((backendId) => {
      const surfaces = createMockBackendExecutionSurfaces(backendId);
      return backendId === 'opencode' && surfaces.attach
        ? { ...surfaces, attach: { ...surfaces.attach, attach: surfaceAttach } }
        : surfaces;
    });

    const attachRun = (handleAttachCommand as any)(['sid_opencode_generic_attach_1'], {
      readCredentialsFn: async () => credentials,
      readActiveMachineIdFn: async () => localMachineId,
      fetchSessionByIdFn: async () => rawSession,
      readTerminalAttachmentInfoFn: async () => null,
      runTmuxAttachFn: vi.fn(async () => 0),
    });
    if (surfaceExitCode === 0) {
      await expect(attachRun).resolves.toBeUndefined();
    } else {
      await expect(attachRun).rejects.toThrow(`process.exit(${surfaceExitCode})`);
    }

    expect(resolveBackendExecutionSurfaces).toHaveBeenCalledWith('opencode');
    expect(surfaceAttach).toHaveBeenCalledOnce();
    expect(surfaceAttach).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: 'sid_opencode_generic_attach_1',
      metadata: expect.objectContaining({
        path: '/tmp/opencode-workspace',
        runtimeDescriptorV1: expect.objectContaining({
          agentId: 'opencode',
          agent: expect.objectContaining({ providerSessionId: 'vendor-session-1' }),
        }),
      }),
    }));
  });

  it('passes the resolved attach backend id to direct provider attach when configured backend ownership differs from the agent id', async () => {
    const rawSession = createSessionRecordFixture({
      id: 'sid_plugin_attach_backend_1',
      active: true,
      encryptionMode: 'plain',
      metadata: JSON.stringify({
        machineId: 'machine-remote',
        flavor: 'acp:plugin-review-bot',
        acpConfiguredBackendV1: {
          v: 1,
          updatedAt: 1,
          backendId: 'plugin-review-bot',
          title: 'Plugin Review Bot',
        },
        runtimeDescriptorV1: {
          v: 1,
          agentId: 'opencode',
          provider: {},
        },
      }),
    });
    const runProviderAttachFn = vi.fn(async () => 0);
    resolveBackendExecutionSurfaces.mockImplementation((backendId) => backendId === 'plugin-review-bot'
      ? {
          terminalRuntime: null,
          externalSession: null,
          attach: {
            evaluateAvailability: async () => ({ available: true }),
            attach: async () => ({ ok: true, value: { exitCode: 0 } }),
          },
          handoff: null,
          fork: null,
        }
      : createMockBackendExecutionSurfaces(backendId));

    await (handleAttachCommand as any)(['sid_plugin_attach_backend_1'], {
      readCredentialsFn: async () => credentials,
      readActiveMachineIdFn: async () => localMachineId,
      fetchSessionByIdFn: async () => rawSession,
      runProviderAttachFn,
      readTerminalAttachmentInfoFn: async () => null,
      isTmuxAvailableFn: async () => true,
    });

    expect(runProviderAttachFn).toHaveBeenCalledWith(expect.objectContaining({
      agentId: 'opencode',
      backendId: 'plugin-review-bot',
      sessionId: 'sid_plugin_attach_backend_1',
    }));
  });

  it('allows explicit local OpenCode attach after machine id drift when a local attachment marker exists', async () => {
    const rawSession = createSessionRecordFixture({
      id: 'sid_opencode_local_marker_1',
      active: true,
      encryptionMode: 'plain',
      metadata: JSON.stringify({
        machineId: 'machine-before-reauth',
        path: '/tmp/opencode-workspace',
        host: 'test',
        flavor: 'opencode',
        opencodeSessionId: 'vendor-session-1',
        opencodeBackendMode: 'server',
      }),
    });
    const runProviderAttachFn = vi.fn(async () => 0);
    const runTmuxAttachFn = vi.fn(async () => 0);

    await (handleAttachCommand as any)(['sid_opencode_local_marker_1'], {
      readCredentialsFn: async () => credentials,
      readActiveMachineIdFn: async () => 'machine-after-reauth',
      fetchSessionByIdFn: async () => rawSession,
      readTerminalAttachmentInfoFn: async () => ({
        version: 1,
        sessionId: 'sid_opencode_local_marker_1',
        terminal: {
          mode: 'tmux',
          requested: 'tmux',
          tmux: { target: 'happy:opencode-1' },
        },
        updatedAt: Date.now(),
      }),
      runProviderAttachFn,
      runTmuxAttachFn,
    });

    expect(runTmuxAttachFn).toHaveBeenCalledWith(expect.objectContaining({ terminal: expect.objectContaining({ tmux: { target: 'happy:opencode-1' } }) }));
    expect(runProviderAttachFn).not.toHaveBeenCalled();
  });

  it('shows local rows plus probeable remote provider rows in interactive attach', async () => {
    const fetchSessionsPageFn = vi.fn(async ({ activeOnly = false }: { activeOnly?: boolean } = {}) => ({
      sessions: [
        createSessionRecordFixture({
          id: 'sid_attachable_1',
          active: true,
          updatedAt: 20,
          encryptionMode: 'plain',
          metadata: JSON.stringify({
            machineId: 'machine-local',
            flavor: 'claude',
            tag: 'repo-a',
            path: '/tmp/repo-a',
            terminal: {
              mode: 'tmux',
              requested: 'tmux',
              tmux: { target: 'happy:attachable-1' },
            },
          }),
        }),
        createSessionRecordFixture({
          id: 'sid_not_attachable_1',
          active: true,
          updatedAt: 10,
          encryptionMode: 'plain',
          metadata: JSON.stringify({
            machineId: 'machine-local',
            flavor: 'codex',
            tag: 'repo-b',
            path: '/tmp/repo-b',
            terminal: {
              mode: 'plain',
              requested: 'tmux',
            },
          }),
        }),
        createSessionRecordFixture({
          id: 'sid_remote_tmux_1',
          active: true,
          updatedAt: 30,
          encryptionMode: 'plain',
          metadata: JSON.stringify({
            machineId: 'machine-remote',
            flavor: 'claude',
            path: '/tmp/remote',
            terminal: {
              mode: 'tmux',
              requested: 'tmux',
              tmux: { target: 'happy:remote-1' },
            },
          }),
        }),
        createSessionRecordFixture({
          id: 'sid_remote_opencode_1',
          active: true,
          updatedAt: 35,
          encryptionMode: 'plain',
          metadata: JSON.stringify({
            machineId: 'machine-remote',
            flavor: 'opencode',
            tag: 'remote-server',
            path: '/srv/opencode',
            opencodeSessionId: 'remote-opencode-session-1',
            opencodeBackendMode: 'server',
            opencodeServerBaseUrl: 'https://remote.example.test/',
            opencodeServerBaseUrlExplicit: true,
          }),
        }),
        createSessionRecordFixture({
          id: 'sid_inactive_1',
          active: false,
          updatedAt: 40,
          encryptionMode: 'plain',
          metadata: JSON.stringify({
            machineId: 'machine-local',
            flavor: 'claude',
            path: '/tmp/inactive',
            terminal: {
              mode: 'tmux',
              requested: 'tmux',
              tmux: { target: 'happy:inactive-1' },
            },
          }),
        }),
      ].filter((session) => !activeOnly || session.active),
      nextCursor: null,
      hasNext: false,
    }));
    const selectAttachableSessionIdFn = vi.fn(async ({
      rows,
      probeSessionIdFn,
    }: {
      rows: Array<Record<string, unknown>>;
      probeSessionIdFn?: (sessionId: string) => Promise<{ reachable: boolean; reason?: string }>;
    }) => {
      expect(rows).toHaveLength(3);
      expect(rows[0]).toMatchObject({ sessionId: 'sid_attachable_1', disabled: false });
      expect(rows[1]).toMatchObject({
        sessionId: 'sid_remote_opencode_1',
        disabled: true,
        annotation: 'remote',
        disabledReason: 'Press P to check remote reachability.',
        probeable: true,
      });
      expect(rows[2]).toMatchObject({
        sessionId: 'sid_not_attachable_1',
        disabled: true,
      });
      expect(rows[2]?.disabledReason).toEqual(expect.any(String));

      await expect(probeSessionIdFn?.('sid_remote_opencode_1')).resolves.toMatchObject({
        reachable: true,
      });

      return { type: 'selected', sessionId: 'sid_attachable_1' };
    });
    const runTmuxAttachFn = vi.fn(async () => 0);
    resolveBackendExecutionSurfaces.mockImplementation(createMockBackendExecutionSurfaces);
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true })));

    const readCredentialsFn = vi.fn(async () => credentials);
    const readActiveMachineIdFn = vi.fn(async () => 'machine-local');
    await (handleAttachCommand as any)([], {
      readCredentialsFn,
      readActiveMachineIdFn,
      fetchSessionsPageFn,
      fetchSessionByIdFn: async ({ sessionId }: { sessionId: string }) => {
        const page = await fetchSessionsPageFn();
        return page.sessions.find((row: { id: string }) => row.id === sessionId) ?? null;
      },
      canUseInkSelectorFn: () => true,
      selectAttachableSessionIdFn,
      readTerminalAttachmentInfoFn: async ({ sessionId }: { sessionId: string }) => sessionId === 'sid_attachable_1'
        ? {
            version: 1,
            sessionId,
            updatedAt: Date.now(),
            terminal: {
              mode: 'tmux',
              requested: 'tmux',
              tmux: { target: 'happy:attachable-1' },
            },
          }
        : null,
      runTmuxAttachFn,
    });

    expect(fetchSessionsPageFn).toHaveBeenCalledWith(expect.objectContaining({ activeOnly: true }));
    expect(runTmuxAttachFn).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 'sid_attachable_1' }));
    expect(resolveBackendExecutionSurfaces).toHaveBeenCalled();
    expect(vi.mocked(axios.get).mock.calls.filter(([url]) =>
      new URL(url).pathname === '/v1/account/encryption/currentness')).toHaveLength(1);
    expect(readCredentialsFn).toHaveBeenCalledOnce();
    expect(readActiveMachineIdFn).toHaveBeenCalledOnce();
  });

  it('uses host comparison to show likely local sessions when the current machine id is unavailable', async () => {
    const localHost = hostname().replace(/\.(local|lan|localdomain)$/i, '');
    const rawSession = createSessionRecordFixture({
      id: 'sid_host_fallback_1',
      active: true,
      updatedAt: 20,
      encryptionMode: 'plain',
      metadata: JSON.stringify({
        host: `${localHost}.local`,
        flavor: 'claude',
        tag: 'repo-host',
        path: '/tmp/repo-host',
        terminal: {
          mode: 'plain',
          requested: 'tmux',
        },
      }),
    });
    const selectAttachableSessionIdFn = vi.fn(async ({ rows }: { rows: Array<Record<string, unknown>> }) => {
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        sessionId: 'sid_host_fallback_1',
        disabled: true,
      });
      return { type: 'cancelled' as const };
    });

    await (handleAttachCommand as any)([], {
      readCredentialsFn: async () => credentials,
      readActiveMachineIdFn: async () => null,
      fetchSessionsPageFn: async () => ({
        sessions: [rawSession],
        nextCursor: null,
        hasNext: false,
      }),
      fetchSessionByIdFn: async () => rawSession,
      canUseInkSelectorFn: () => true,
      selectAttachableSessionIdFn,
      readTerminalAttachmentInfoFn: async () => null,
      runTmuxAttachFn: vi.fn(async () => 0),
    });

    expect(selectAttachableSessionIdFn).toHaveBeenCalled();
  });

  it('points to the app for existing unmanaged sessions even with managed tmux enabled', async () => {
    bootstrapAccountSettingsContext.mockResolvedValueOnce({
      settings: {
        sessionUseTmux: true,
      },
    });
    const rawSession = createSessionRecordFixture({
      id: 'sid_plain_claude_1',
      active: true,
      updatedAt: 20,
      encryptionMode: 'plain',
      metadata: JSON.stringify({
        machineId: 'machine-local',
        host: hostname(),
        flavor: 'claude',
        tag: 'repo-tmux',
        path: '/tmp/repo-tmux',
        terminal: {
          mode: 'plain',
          requested: 'tmux',
        },
      }),
    });
    const selectAttachableSessionIdFn = vi.fn(async ({ footerHint }: { footerHint?: string | null }) => {
      expect(footerHint).toMatch(/continue in the Happier app/i);
      expect(footerHint).not.toMatch(/enable .*tmux/i);
      return { type: 'cancelled' as const };
    });

    await (handleAttachCommand as any)([], {
      readCredentialsFn: async () => credentials,
      readActiveMachineIdFn: async () => localMachineId,
      fetchSessionsPageFn: async () => ({
        sessions: [rawSession],
        nextCursor: null,
        hasNext: false,
      }),
      fetchSessionByIdFn: async () => rawSession,
      canUseInkSelectorFn: () => true,
      selectAttachableSessionIdFn,
      readTerminalAttachmentInfoFn: async () => null,
      isTmuxAvailableFn: async () => true,
      runTmuxAttachFn: vi.fn(async () => 0),
    });

    expect(bootstrapAccountSettingsContext).toHaveBeenCalledWith(expect.objectContaining({
      credentials,
      mode: 'fast',
    }));
  });

  it('does not fetch or open a terminal when interactive discovery is empty', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const selectAttachableSessionIdFn = vi.fn(async () => ({ type: 'none' as const }));

    try {
      await (handleAttachCommand as any)([], {
        readCredentialsFn: async () => credentials,
        readActiveMachineIdFn: async () => localMachineId,
        fetchSessionsPageFn: async () => ({
          sessions: [],
          nextCursor: null,
          hasNext: false,
        }),
        fetchSessionByIdFn: async () => {
          throw new Error('fetchSessionByIdFn should not be called');
        },
        canUseInkSelectorFn: () => true,
        selectAttachableSessionIdFn,
        readTerminalAttachmentInfoFn: async () => null,
        runTmuxAttachFn: vi.fn(async () => 0),
      });

      expect(exitSpy).not.toHaveBeenCalled();
    } finally {
      logSpy.mockRestore();
    }
  });

  it('rejects a non-attachable plain session without opening a terminal', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const rawSession = createSessionRecordFixture({
      id: 'sid_plain_codex_1',
      active: true,
      encryptionMode: 'plain',
      metadata: JSON.stringify({
        machineId: 'machine-local',
        host: 'test',
        path: '/tmp/codex-workspace',
        flavor: 'codex',
        terminal: {
          mode: 'plain',
          requested: 'tmux',
        },
      }),
    });

    const runTmuxAttachFn = vi.fn(async () => 0);
    const runProviderAttachFn = vi.fn(async () => 1);
    await expect((handleAttachCommand as any)(['sid_plain_codex_1'], {
      readCredentialsFn: async () => credentials,
      readActiveMachineIdFn: async () => localMachineId,
      fetchSessionByIdFn: async () => rawSession,
      readTerminalAttachmentInfoFn: async () => null,
      runProviderAttachFn,
      runTmuxAttachFn,
    })).rejects.toThrow('process.exit(1)');

    expect(runProviderAttachFn).not.toHaveBeenCalled();
    expect(runTmuxAttachFn).not.toHaveBeenCalled();

    errorSpy.mockRestore();
  });

  it('resolves explicit provider attach context from the layout-v1 owner envelope', async () => {
    const secret = new Uint8Array(32).fill(13);
    const credentials: Credentials = {
      token: 'token-layout1-owner',
      encryption: { type: 'legacy', secret },
      accountE2eeCustody: 'historical',
    };
    const ownerMetadata = SessionOwnerMetadataV1Schema.parse({
      v: 1,
      workspace: {
        machineId: 'machine-local',
        path: '/private/opencode-workspace',
        host: 'layout1-owner-host',
        flavor: 'opencode',
      },
      nativeSession: {
        runtimeDescriptorV1: {
          v: 1,
          agentId: 'opencode',
          agent: {
            providerSessionId: 'opencode-owner-session-1',
            backendMode: 'server',
            serverBaseUrl: 'http://127.0.0.1:4096/',
            serverBaseUrlExplicit: true,
          },
        },
      },
    });
    const rawSession = createSessionRecordFixture({
      id: 'sid_layout1_owner_opencode_1',
      active: true,
      encryptionMode: 'plain',
      metadataLayoutVersion: 1,
      metadata: JSON.stringify({ v: 1 }),
      ownerMetadata: createPlainSessionOwnerMetadataEnvelopeV1(ownerMetadata),
    });
    const decryptOwnerMetadataView = vi.fn(tryDecryptSessionOwnerMetadataView);
    const runProviderAttachFn = vi.fn(async () => 0);

    await (handleAttachCommand as any)(['sid_layout1_owner_opencode_1'], {
      readCredentialsFn: async () => credentials,
      readActiveMachineIdFn: async () => localMachineId,
      fetchSessionByIdFn: async () => rawSession,
      tryDecryptSessionOwnerMetadataViewFn: decryptOwnerMetadataView,
      runProviderAttachFn,
      readTerminalAttachmentInfoFn: async () => null,
      isTmuxAvailableFn: async () => true,
    });

    expect(decryptOwnerMetadataView).toHaveBeenCalledWith({
      credentials,
      rawSession,
      accountEncryptionMode: 'plain',
    });
    expect(runProviderAttachFn).toHaveBeenCalledWith({
      agentId: 'opencode',
      backendId: 'opencode',
      sessionId: 'sid_layout1_owner_opencode_1',
      metadata: expect.objectContaining({
        path: '/private/opencode-workspace',
        runtimeDescriptorV1: ownerMetadata.nativeSession?.runtimeDescriptorV1,
      }),
    });
  });

  it('dispatches provider-native attach for provider-attach local-control sessions', async () => {
    const rawSession = createSessionRecordFixture({
      id: 'sid_opencode_1',
      active: true,
      encryptionMode: 'plain',
      metadata: JSON.stringify({
        machineId: 'machine-local',
        path: '/tmp/opencode-workspace',
        host: 'test',
        flavor: 'opencode',
        opencodeSessionId: 'opencode-session-1',
        opencodeBackendMode: 'server',
        opencodeServerBaseUrl: 'http://127.0.0.1:4096/',
        opencodeServerBaseUrlExplicit: true,
      }),
    });
    const runProviderAttachFn = vi.fn(async () => 0);
    const runTmuxAttachFn = vi.fn(async () => 0);

    await (handleAttachCommand as any)(['sid_opencode_1'], {
      readCredentialsFn: async () => credentials,
      readActiveMachineIdFn: async () => localMachineId,
      fetchSessionByIdFn: async () => rawSession,
      runProviderAttachFn,
      runTmuxAttachFn,
      readTerminalAttachmentInfoFn: async () => null,
      isTmuxAvailableFn: async () => true,
    });

    expect(runProviderAttachFn).toHaveBeenCalledWith({
      agentId: 'opencode',
      backendId: 'opencode',
      metadata: expect.objectContaining({
        path: '/tmp/opencode-workspace',
        runtimeDescriptorV1: expect.objectContaining({ agent: expect.objectContaining({ providerSessionId: 'opencode-session-1' }) }),
      }),
      sessionId: 'sid_opencode_1',
    });
    expect(runTmuxAttachFn).not.toHaveBeenCalled();
  });

  it('reports failure when an independent provider attach exits non-zero', async () => {
    const rawSession = createSessionRecordFixture({
      id: 'sid_opencode_publish_fail_1',
      active: true,
      encryptionMode: 'plain',
      metadata: JSON.stringify({
        machineId: 'machine-local',
        path: '/tmp/opencode-workspace',
        host: 'test',
        flavor: 'opencode',
        opencodeSessionId: 'opencode-session-1',
        opencodeBackendMode: 'server',
        opencodeServerBaseUrl: 'http://127.0.0.1:4096/',
        opencodeServerBaseUrlExplicit: true,
      }),
    });
    await expect((handleAttachCommand as any)(['sid_opencode_publish_fail_1'], {
      readCredentialsFn: async () => credentials,
      readActiveMachineIdFn: async () => localMachineId,
      fetchSessionByIdFn: async () => rawSession,
      runProviderAttachFn: async () => 1,
      readTerminalAttachmentInfoFn: async () => null,
      isTmuxAvailableFn: async () => true,
    })).rejects.toThrow('process.exit(1)');

  });

  it('uses local terminal attachment info for tmux-backed attach on the current machine', async () => {
    const rawSession = createSessionRecordFixture({
      id: 'sid_claude_1',
      active: true,
      encryptionMode: 'plain',
      metadata: JSON.stringify({
        machineId: 'machine-local',
        path: '/tmp/claude-workspace',
        host: 'test',
        flavor: 'claude',
        terminal: {
          mode: 'tmux',
          requested: 'tmux',
          tmux: {
            target: 'happy:session-1',
            tmpDir: '/tmp/happy-tmux',
          },
        },
      }),
    });
    const runTmuxAttachFn = vi.fn(async () => 0);

    await (handleAttachCommand as any)(['sid_claude_1'], {
      readCredentialsFn: async () => credentials,
      readActiveMachineIdFn: async () => localMachineId,
      fetchSessionByIdFn: async () => rawSession,
      readTerminalAttachmentInfoFn: async () => ({
        version: 1,
        sessionId: 'sid_claude_1',
        updatedAt: Date.now(),
        terminal: {
          mode: 'tmux',
          requested: 'tmux',
          tmux: {
            target: 'happy:session-1',
            tmpDir: '/tmp/happy-tmux',
          },
        },
      }),
      isTmuxAvailableFn: async () => true,
      runProviderAttachFn: vi.fn(async () => false),
      runTmuxAttachFn,
    });

    expect(runTmuxAttachFn).toHaveBeenCalledWith(expect.objectContaining({
      terminal: expect.objectContaining({
        mode: 'tmux',
        tmux: expect.objectContaining({ target: 'happy:session-1' }),
      }),
    }));
  });

  it('attaches to the owned Herdr terminal instead of starting another provider client', async () => {
    const terminal = {
      mode: 'herdr' as const,
      requested: 'herdr' as const,
      herdr: { sessionName: 'default', socketPath: '/tmp/herdr.sock', terminalId: 'term_1' },
    };
    const rawSession = createSessionRecordFixture({
      id: 'sid_herdr_opencode_1',
      active: true,
      encryptionMode: 'plain',
      metadata: JSON.stringify({
        machineId: 'machine-local', path: '/tmp/repo', host: 'test', flavor: 'opencode',
        opencodeSessionId: 'opencode-1', opencodeBackendMode: 'server', terminal,
      }),
    });
    const runHerdrAttachFn = vi.fn(async () => 0);
    const runProviderAttachFn = vi.fn(async () => 0);
    await (handleAttachCommand as any)(['sid_herdr_opencode_1'], {
      readCredentialsFn: async () => credentials,
      readActiveMachineIdFn: async () => localMachineId,
      fetchSessionByIdFn: async () => rawSession,
      readTerminalAttachmentInfoFn: async () => ({
        version: 1, sessionId: 'sid_herdr_opencode_1', updatedAt: Date.now(), terminal,
      }),
      runHerdrAttachFn,
      runProviderAttachFn,
      isTmuxAvailableFn: async () => true,
    });
    expect(runHerdrAttachFn).toHaveBeenCalledWith(expect.objectContaining({ terminal }));
    expect(runProviderAttachFn).not.toHaveBeenCalled();
  });

  it('dispatches a Zellij-hosted session through terminal attach', async () => {
    const terminal = {
      mode: 'zellij' as const,
      requested: 'zellij' as const,
      zellij: { sessionName: 'happier', paneId: '9' },
    };
    const rawSession = createSessionRecordFixture({
      id: 'sid_zellij_claude_1', active: true, encryptionMode: 'plain',
      metadata: JSON.stringify({ machineId: 'machine-local', path: '/tmp/repo', host: 'test', flavor: 'claude', terminal }),
    });
    const runZellijAttachFn = vi.fn(async () => 0);
    await (handleAttachCommand as any)(['sid_zellij_claude_1'], {
      readCredentialsFn: async () => credentials,
      readActiveMachineIdFn: async () => localMachineId,
      fetchSessionByIdFn: async () => rawSession,
      readTerminalAttachmentInfoFn: async () => ({
        version: 1, sessionId: 'sid_zellij_claude_1', updatedAt: Date.now(), terminal,
      }),
      runZellijAttachFn,
      isTmuxAvailableFn: async () => true,
    });
    expect(runZellijAttachFn).toHaveBeenCalledWith({
      sessionId: 'sid_zellij_claude_1',
      terminal,
    });
  });

  it('requests a remote-control banner refresh when attaching to daemon-started tmux sessions', async () => {
    const rawSession = createSessionRecordFixture({
      id: 'sid_daemon_claude_1',
      active: true,
      encryptionMode: 'plain',
      metadata: JSON.stringify({
        machineId: 'machine-local',
        path: '/tmp/claude-workspace',
        host: 'test',
        flavor: 'claude',
        startedBy: 'daemon',
        terminal: {
          mode: 'tmux',
          requested: 'tmux',
          tmux: {
            target: 'happy:session-1',
            tmpDir: '/tmp/happy-tmux',
          },
        },
      }),
    });
    const runTmuxAttachFn = vi.fn(async () => 0);

    await (handleAttachCommand as any)(['sid_daemon_claude_1'], {
      readCredentialsFn: async () => credentials,
      readActiveMachineIdFn: async () => localMachineId,
      fetchSessionByIdFn: async () => rawSession,
      readTerminalAttachmentInfoFn: async () => ({
        version: 1,
        sessionId: 'sid_daemon_claude_1',
        updatedAt: Date.now(),
        terminal: {
          mode: 'tmux',
          requested: 'tmux',
          tmux: {
            target: 'happy:session-1',
            tmpDir: '/tmp/happy-tmux',
          },
        },
      }),
      isTmuxAvailableFn: async () => true,
      runProviderAttachFn: vi.fn(async () => false),
      runTmuxAttachFn,
    });

    expect(runTmuxAttachFn).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: 'sid_daemon_claude_1',
      refreshRemoteControl: true,
    }));
  });

  it('falls back to persisted local attachment info when session metadata is unavailable', async () => {
    const runTmuxAttachFn = vi.fn(async () => 0);

    await (handleAttachCommand as any)(['sid_local_1'], {
      readCredentialsFn: async () => null,
      fetchSessionByIdFn: async () => null,
      readTerminalAttachmentInfoFn: async () => ({
        version: 1,
        sessionId: 'sid_local_1',
        updatedAt: Date.now(),
        terminal: {
          mode: 'tmux',
          requested: 'tmux',
          tmux: {
            target: 'happy:local-1',
          },
        },
      }),
      isTmuxAvailableFn: async () => true,
      runProviderAttachFn: vi.fn(async () => false),
      runTmuxAttachFn,
    });

    expect(runTmuxAttachFn).toHaveBeenCalledWith(expect.objectContaining({
      terminal: expect.objectContaining({
        mode: 'tmux',
        tmux: expect.objectContaining({ target: 'happy:local-1' }),
      }),
    }));
  });

  it('dispatches Windows Terminal host attach for windows terminal metadata', async () => {
    const rawSession = createSessionRecordFixture({
      id: 'sid_windows_1',
      active: true,
      encryptionMode: 'plain',
      metadata: JSON.stringify({
        machineId: 'machine-local',
        path: 'C:\\\\workspace',
        host: 'test',
        flavor: 'codex',
        terminal: {
          mode: 'windows_terminal',
          requested: 'windows_terminal',
          windows: {
            host: 'windows_terminal',
            windowId: 'happy-session-1',
          },
        },
      }),
    });
    const runWindowsTerminalAttachFn = vi.fn(async () => 0);

    await (handleAttachCommand as any)(['sid_windows_1'], {
      readCredentialsFn: async () => credentials,
      readActiveMachineIdFn: async () => localMachineId,
      fetchSessionByIdFn: async () => rawSession,
      readTerminalAttachmentInfoFn: async () => ({
        version: 1,
        sessionId: 'sid_windows_1',
        updatedAt: Date.now(),
        terminal: {
          mode: 'windows_terminal',
          requested: 'windows_terminal',
          windows: {
            host: 'windows_terminal',
            windowId: 'happy-session-1',
          },
        },
      }),
      runProviderAttachFn: vi.fn(async () => 1),
      runTmuxAttachFn: vi.fn(async () => 0),
      runWindowsTerminalAttachFn,
      runWindowsConsoleAttachFn: vi.fn(async () => 0),
    });

    expect(runWindowsTerminalAttachFn).toHaveBeenCalledWith({
      sessionId: 'sid_windows_1',
      terminal: expect.objectContaining({
        mode: 'windows_terminal',
      }),
    });
  });

  it('fails with a not-attachable error for hidden Windows sessions', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const rawSession = createSessionRecordFixture({
      id: 'sid_windows_hidden_1',
      active: true,
      encryptionMode: 'plain',
      metadata: JSON.stringify({
        machineId: 'machine-local',
        path: 'C:\\\\workspace',
        host: 'test',
        flavor: 'codex',
        terminal: {
          mode: 'plain',
          requested: 'windows_terminal',
          fallbackReason: 'started hidden on Windows',
        },
      }),
    });

    await expect((handleAttachCommand as any)(['sid_windows_hidden_1'], {
      readCredentialsFn: async () => credentials,
      readActiveMachineIdFn: async () => localMachineId,
      fetchSessionByIdFn: async () => rawSession,
      readTerminalAttachmentInfoFn: async () => null,
      runProviderAttachFn: vi.fn(async () => 1),
      runTmuxAttachFn: vi.fn(async () => 0),
      runWindowsTerminalAttachFn: vi.fn(async () => 0),
      runWindowsConsoleAttachFn: vi.fn(async () => 0),
    })).rejects.toThrow('process.exit(1)');

    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('This Windows session was started hidden and cannot be attached later.'));
    errorSpy.mockRestore();
  });
});
