import { describe, expect, it, vi } from 'vitest';

import { coordinateTrackedSessionHandoff } from './sessionHandoffCoordinator';
import { computeWorkspaceSyncPolicyDigest } from '@/workspaces/sync/workspaceSyncTypes';
import { createWorkspaceSyncHandoffAdapter } from '@/workspaces/sync/workspaceSyncHandoffAdapter';
import { admitSessionHandoffExistingState, createSessionHandoffPreflightMachineRpc } from '@/session/handoff/sessionHandoffPreflightMachineRpc';
import type { SessionHandoffStatus } from '@happier-dev/protocol';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';

const allFilesPolicyInput = {
  v: 1 as const,
  selection: 'all_files' as const,
  extraIgnorePatterns: [],
  extraIncludePatterns: [],
};
const allFilesContentPolicy = {
  ...allFilesPolicyInput,
  policyDigest: computeWorkspaceSyncPolicyDigest(allFilesPolicyInput),
};

const status = (phase: 'preparing' | 'staging_target' | 'finalizing', state: 'in_progress' | 'ready_for_cutover' | 'completed' = 'in_progress'): SessionHandoffStatus => ({
  handoffId: 'handoff-1',
  status: state,
  phase,
  transportStrategy: 'server_routed_stream',
  recoveryActions: [],
});

const started = {
  handoffId: 'handoff-1',
  status: status('preparing'),
  endpointCandidates: [],
  targetPath: '/repo',
};

const prepared = {
  handoffId: 'handoff-1',
  status: status('staging_target', 'ready_for_cutover'),
  remoteSessionId: 'remote-1',
  directSource: { kind: 'claudeConfig', configDir: null, projectId: null },
  resume: {
    directory: '/repo',
    agent: 'claude',
    resume: 'remote-1',
    transcriptStorage: 'persisted',
    approvedNewDirectoryCreation: true,
  },
};

function createDeps(overrides: Record<string, unknown> = {}) {
  const calls: string[] = [];
  const workspaceSyncAdapter = {
    prepareBetween: vi.fn(async () => { throw new Error('unexpected workspace route preparation'); }),
    prepare: vi.fn(async () => { throw new Error('unexpected workspace preparation'); }),
    finalize: vi.fn(async () => { throw new Error('unexpected workspace finalization'); }),
    commit: vi.fn(async () => { throw new Error('unexpected workspace commit'); }),
    abort: vi.fn(async () => undefined),
  };
  return {
    calls,
    deps: {
      start: vi.fn(async () => ({ ok: true as const, result: started })),
      resolveSource: vi.fn(async () => ({
        ok: true as const,
        sourceMachineId: 'source-machine',
        sessionStorageMode: 'persisted' as const,
      })),
      prepareTarget: vi.fn(async () => {
        calls.push('prepare');
        return prepared;
      }),
      observePreparedTarget: vi.fn(async () => prepared),
      resumeTarget: vi.fn(async () => {
        calls.push('resume');
        return { ok: true as const };
      }),
      confirmTarget: vi.fn(async () => {
        calls.push('confirm');
        return { ok: true as const };
      }),
      commitTarget: vi.fn(async () => {
        calls.push('commit-target');
        return { handoffId: 'handoff-1', status: status('finalizing', 'completed') };
      }),
      cleanupSource: vi.fn(async () => {
        calls.push('cleanup-source');
        return { handoffId: 'handoff-1', status: status('finalizing', 'completed') };
      }),
      abort: vi.fn(async () => undefined),
      publishOwnerUpdate: vi.fn(),
      workspaceSyncAdapter,
      ...overrides,
    },
  };
}

describe('tracked session handoff coordinator', () => {
  it('probes both peers concurrently before checking the target existing state', async () => {
    const calls: Array<{ machineId: string; method: string }> = [];
    let inFlight = 0;
    let peak = 0;
    const rpc = createSessionHandoffPreflightMachineRpc({
      callMachine: async ({ machineId, method }) => {
        calls.push({ machineId, method });
        peak = Math.max(peak, ++inFlight);
        // Long enough for the other call to be prepared and sent too.
        await new Promise(resolve => setImmediate(resolve));
        inFlight -= 1;
        if (method === RPC_METHODS.DAEMON_SESSION_HANDOFF_CAPABILITY_V3_GET) {
          return { protocolVersion: 3, atomicTargetResume: true, targetCleanup: true, existingState: true };
        }
        return { ok: true };
      },
    });
    await expect(admitSessionHandoffExistingState({
      credentials: { token: 'test-token', encryption: null }, rpc,
      request: { sessionId: 'session-1', sourceMachineId: 'source-machine', targetMachineId: 'target-machine',
        targetPath: '/repo', sourceSessionStorageMode: 'persisted' },
    })).resolves.toBeNull();
    expect(calls).toEqual([
      { machineId: 'source-machine', method: RPC_METHODS.DAEMON_SESSION_HANDOFF_CAPABILITY_V3_GET },
      { machineId: 'target-machine', method: RPC_METHODS.DAEMON_SESSION_HANDOFF_EXISTING_STATE_CHECK_V3 },
    ]);
    expect(peak).toBe(2);
  });

  it.each(['source-machine', 'target-machine'])('uses existing state through the ordinary handoff lifecycle to %s', async targetMachineId => {
    const { deps, calls } = createDeps();
    const result = await coordinateTrackedSessionHandoff({
      input: { sessionId: 'session-1', targetMachineId, targetPath: '/repo', stateTransfer: 'existing', workspaceAction: { kind: 'none' } },
      signal: new AbortController().signal, ...deps,
    });
    expect(result).toMatchObject({ ok: true, result: { status: { status: 'completed' } } });
    expect(deps.prepareTarget).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 'session-1', stateTransfer: 'existing' }), expect.any(AbortSignal));
    expect(calls).toEqual(['prepare', 'resume', 'confirm', 'commit-target', 'cleanup-source']);
  });

  it('uses ordinary abort recovery if existing native state disappears after preflight', async () => {
    const { deps } = createDeps({
      prepareTarget: vi.fn(async () => ({ ok: false, errorCode: 'existing_session_state_unavailable' })),
      abort: vi.fn(async () => ({ handoffId: 'handoff-1', status: { ...status('staging_target'), status: 'aborted' } })),
    });
    const result = await coordinateTrackedSessionHandoff({
      input: { sessionId: 'session-1', targetMachineId: 'target-machine', targetPath: '/repo', stateTransfer: 'existing' },
      signal: new AbortController().signal, ...deps,
    });
    expect(result).toMatchObject({ ok: false, errorCode: 'existing_session_state_unavailable' });
    expect(deps.abort).toHaveBeenNthCalledWith(1, { machineId: 'target-machine', handoffId: 'handoff-1', reason: 'existing_session_state_unavailable' });
    expect(deps.abort).toHaveBeenNthCalledWith(2, { machineId: 'source-machine', handoffId: 'handoff-1', reason: 'existing_session_state_unavailable' });
    expect(deps.resumeTarget).not.toHaveBeenCalled();
  });

  it('accepts the source-path fallback and refuses to allocate a managed existing-state target', async () => {
    const { deps } = createDeps({ resolveSource: vi.fn(async () => ({
      ok: true, sourceMachineId: 'source-machine', sourceRootPath: '/repo', sessionStorageMode: 'persisted',
    })) });
    const existingInput = { sessionId: 'session-1', targetMachineId: 'target-machine', stateTransfer: 'existing' as const };
    expect(await coordinateTrackedSessionHandoff({ input: existingInput, signal: new AbortController().signal, ...deps })).toMatchObject({ ok: true });
    deps.start.mockClear();
    expect(await coordinateTrackedSessionHandoff({ input: { ...existingInput, targetDirectory: { kind: 'managed' } },
      signal: new AbortController().signal, ...deps })).toMatchObject({ ok: false, errorCode: 'existing_session_state_unavailable' });
    expect(deps.start).not.toHaveBeenCalled();
  });

  it('finishes local launch and commit when cancellation arrives after binding begins', async () => {
    const controller = new AbortController();
    const { deps } = createDeps({
      workspaceSyncAdapter: createWorkspaceSyncHandoffAdapter({
        sync: {} as never,
        // Session-only handoff has no target workspace bootstrap transport.
        bootstrap: async () => { throw new Error('Unexpected target workspace bootstrap'); },
      }),
      resumeTarget: async (_request: unknown, signal: AbortSignal) => {
        controller.abort();
        signal.throwIfAborted();
        return { ok: true };
      },
      confirmTarget: async (_request: unknown, signal: AbortSignal) => {
        signal.throwIfAborted();
        return { ok: true };
      },
    });
    const result = await coordinateTrackedSessionHandoff({ input: { sessionId: 'session-1', targetMachineId: 'source-machine', targetPath: '/repo/my-app', workspaceAction: { kind: 'none' } }, signal: controller.signal, ...deps });
    expect(result).toMatchObject({ ok: true, result: { status: { status: 'completed' } } });
    expect(deps.abort).not.toHaveBeenCalled();
    expect(deps.cleanupSource).toHaveBeenCalledOnce();
  });

  it('cancels pending local preparation with one abort of the shared daemon job', async () => {
    const controller = new AbortController();
    const { deps } = createDeps({
      workspaceSyncAdapter: createWorkspaceSyncHandoffAdapter({
        sync: {} as never,
        // Session-only handoff has no target workspace bootstrap transport.
        bootstrap: async () => { throw new Error('Unexpected target workspace bootstrap'); },
      }),
      prepareTarget: async () => { controller.abort(); controller.signal.throwIfAborted(); },
      abort: vi.fn(async () => ({ handoffId: 'handoff-1', status: { ...status('staging_target'), status: 'aborted' } })),
    });
    const result = await coordinateTrackedSessionHandoff({ input: { sessionId: 'session-1', targetMachineId: 'source-machine', targetPath: '/repo/my-app', workspaceAction: { kind: 'none' } }, signal: controller.signal, ...deps });
    expect(result).toMatchObject({ ok: false, errorCode: 'cancelled' });
    expect(deps.abort).toHaveBeenCalledOnce();
    expect(deps.resumeTarget).not.toHaveBeenCalled();
  });
  it('stops before target preparation when the final linked route blocks after source quiescence', async () => {
    const linkStatus = {
      relationshipId: 'source-hub', controllerMachineId: 'hub-machine', state: 'watching' as const,
      alphaPath: '/hub', betaPath: '/source', mode: 'keep_both_in_sync' as const,
      endpointStates: {
        alpha: { connected: true, scanned: true, scanProblemCount: 0, transitionProblemCount: 0 },
        beta: { connected: true, scanned: true, scanProblemCount: 0, transitionProblemCount: 0 },
      },
      conflictCount: 0, lastCycleObservedAtMs: null,
    };
    const firstLink = { relationshipId: 'source-hub', policyDigest: allFilesContentPolicy.policyDigest, status: linkStatus };
    const blockedRoute = {
      ok: false as const,
      errorCode: 'workspace_sync_not_clean',
      completed: [firstLink],
      blockedRelationshipId: 'hub-target',
      blockedStatus: { ...linkStatus, relationshipId: 'hub-target', state: 'conflicted' as const, conflictCount: 1 },
    };
    const prepareBetween = vi.fn()
      .mockResolvedValueOnce({ ok: true, traversed: [firstLink, { ...firstLink, relationshipId: 'hub-target' }] })
      .mockResolvedValueOnce(blockedRoute);
    const workspaceSyncAdapter = createWorkspaceSyncHandoffAdapter({
      sync: {} as never,
      bootstrap: async () => ({ release: async () => undefined }),
      prepareBetween,
    });
    const calls: string[] = [];
    const { deps } = createDeps({
      workspaceSyncAdapter,
      start: vi.fn(async () => {
        calls.push('source-quiesced');
        return { ok: true as const, result: started };
      }),
      prepareTarget: vi.fn(async () => {
        calls.push('target-prepared');
        return prepared;
      }),
    });

    const result = await coordinateTrackedSessionHandoff({
      input: {
        operationId: 'linked-operation', sessionId: 'session-1', targetMachineId: 'target-machine',
        targetPath: '/target/packages/app', workspaceAction: { kind: 'linked_workspace' },
        workspaceSyncSourceWorkspaceRefId: 'source-ref', workspaceSyncTargetWorkspaceRefId: 'target-ref',
        workspaceSyncSourceRootPath: '/source', workspaceSyncTargetRootPath: '/target',
        workspaceSyncTargetSessionRelativeCwd: 'packages/app',
      },
      signal: new AbortController().signal,
      ...deps,
    });
    expect(prepareBetween).toHaveBeenCalledTimes(2);
    expect(calls).toEqual(['source-quiesced']);
    expect(result).toMatchObject({
      ok: false,
      errorCode: 'workspace_sync_partial_route_blocked',
      details: blockedRoute,
    });
    expect(deps.abort).toHaveBeenCalledTimes(2);
  });
  it('prepares daemon-owned relationship creation from roots and host Account scope without pre-created refs', async () => {
    const workspaceSyncAdapter = {
      prepare: vi.fn(async (input: { operationId: string; action: { kind: 'create_relationship' } }) => ({
        kind: input.action.kind,
        operationId: input.operationId,
        relationshipId: 'relationship-created',
        action: input.action,
      })),
      finalize: vi.fn(async (input: { operationId: string }) => ({
        kind: 'create_relationship' as const,
        operationId: input.operationId,
        relationshipId: 'relationship-created',
      })),
      commit: vi.fn(async (input: { operationId: string }) => ({
        kind: 'create_relationship' as const,
        operationId: input.operationId,
        relationshipId: 'relationship-created',
      })),
      abort: vi.fn(async () => undefined),
    };
    const { deps } = createDeps({ workspaceSyncAdapter });

    const result = await coordinateTrackedSessionHandoff({
      input: {
        operationId: 'action-create-1',
        sessionId: 'session-1',
        targetMachineId: 'target-machine',
        accountServerId: 'server-host',
        workspaceAction: {
          kind: 'create_relationship',
          mode: 'keep_synced',
          contentPolicy: allFilesContentPolicy,
          flushBeforeCommit: true,
        },
        workspaceSyncSourceRootPath: '/source/repo',
        workspaceSyncTargetRootPath: '/target/repo',
      },
      signal: new AbortController().signal,
      ...deps,
    });

    expect(result.ok).toBe(true);
    expect(workspaceSyncAdapter.prepare).toHaveBeenCalledWith(expect.objectContaining({
      operationId: 'action-create-1',
      accountServerId: 'server-host',
      sourceRootPath: '/source/repo',
      targetRootPath: '/target/repo',
    }));
    expect(workspaceSyncAdapter.prepare).not.toHaveBeenCalledWith(expect.objectContaining({
      sourceWorkspaceRefId: expect.anything(),
    }));
    expect(deps.prepareTarget).not.toHaveBeenCalledWith(expect.objectContaining({
      workspaceRootPath: expect.anything(),
    }), expect.anything());
  });

  it('owns the full parent sequence and publishes the handoff id before settlement', async () => {
    const { deps, calls } = createDeps();
    const result = await coordinateTrackedSessionHandoff({
      input: { sessionId: 'session-1', targetMachineId: 'target-machine' },
      signal: new AbortController().signal,
      ...deps,
    });

    expect(result).toMatchObject({
      ok: true,
      result: { handoffId: 'handoff-1', workspace: { kind: 'none' } },
    });
    expect(calls).toEqual(['prepare', 'resume', 'confirm', 'commit-target', 'cleanup-source']);
    expect(deps.publishOwnerUpdate).toHaveBeenCalledWith(expect.objectContaining({
      domainRef: { kind: 'handoff', id: 'handoff-1', targetMachineId: 'target-machine' },
    }));
    const phases = deps.publishOwnerUpdate.mock.calls
      .map(([update]) => update.progress?.phase)
      .filter(Boolean);
    expect(phases).toEqual([
      'packaging_session_state',
      'preparing_target',
      'resuming_target',
      'confirming_target',
      'committing_target',
      'cleaning_source',
    ]);
  });

  it('uses an explicitly selected target directory instead of the source-derived path', async () => {
    const { deps } = createDeps();

    await coordinateTrackedSessionHandoff({
      input: {
        sessionId: 'session-1',
        targetMachineId: 'target-machine',
        targetPath: '/home/guest/workspace',
      },
      signal: new AbortController().signal,
      ...deps,
    });

    expect(deps.prepareTarget).toHaveBeenCalledWith(expect.objectContaining({
      targetPath: '/home/guest/workspace',
    }), expect.any(AbortSignal));
  });

  it('resumes when the target observation delivers readiness', async () => {
    const { deps } = createDeps({
      prepareTarget: vi.fn(async () => ({ handoffId: 'handoff-1', status: status('staging_target') })),
    });
    const result = await coordinateTrackedSessionHandoff({
      input: { sessionId: 'session-1', targetMachineId: 'target-machine' },
      signal: new AbortController().signal,
      ...deps,
    });
    expect(result.ok).toBe(true);
    expect(deps.observePreparedTarget).toHaveBeenCalledWith(
      { handoffId: 'handoff-1', after: status('staging_target') }, expect.any(AbortSignal), expect.any(Function),
    );
  });

  it('settles a terminal preparation failure with its reason, and lets the stopped Session go on at the source', async () => {
    const { deps } = createDeps({
      start: vi.fn(async () => ({ ok: true, result: { ...started, status: { ...started.status, recoveryActions: ['restart_on_source'] } } })),
      prepareTarget: async () => ({ handoffId: 'handoff-1', status: status('staging_target') }),
      observePreparedTarget: vi.fn(async () => ({ ok: false, errorCode: 'source_export_failed', error: 'Source export failed' })),
    });
    const result = await coordinateTrackedSessionHandoff({
      input: { sessionId: 'session-1', targetMachineId: 'target-machine' },
      signal: new AbortController().signal, ...deps,
    });
    expect(result).toMatchObject({ ok: false, errorCode: 'source_export_failed', error: 'Source export failed' });
    for (const machineId of ['source-machine', 'target-machine']) {
      expect(deps.abort).toHaveBeenCalledWith(expect.objectContaining({ machineId }));
    }
    expect(deps.publishOwnerUpdate).toHaveBeenCalledWith({ outcome: expect.objectContaining({ error: 'Source export failed',
      details: { handoffRecovery: { kind: 'session_handoff_source_stopped' } } }) });
    expect(deps.observePreparedTarget).toHaveBeenCalledTimes(1);
    expect(deps.resumeTarget).not.toHaveBeenCalled();
  });

  it('returns source recovery with the missing Agent refusal after stopping the source', async () => {
    const refusal = { ok: false as const, errorCode: 'agent_cli_missing', error: 'Agent CLI is not installed' };
    const { deps } = createDeps({
      start: async () => ({ ok: true, result: { ...started, status: { ...started.status, recoveryActions: ['restart_on_source'] } } }),
      prepareTarget: async () => ({ handoffId: 'handoff-1', status: status('staging_target') }),
      observePreparedTarget: async () => refusal,
    });

    expect(await coordinateTrackedSessionHandoff({
      input: { sessionId: 'session-1', targetMachineId: 'target-machine' },
      signal: new AbortController().signal, ...deps,
    })).toMatchObject({ ...refusal, details: { handoffRecovery: { kind: 'session_handoff_source_stopped' } } });
    expect(deps.resumeTarget).not.toHaveBeenCalled();
  });

  it('projects authoritative workspace byte transfer into the parent action operation', async () => {
    const transferStatus = {
      ...status('staging_target'),
      progress: {
        updatedAtMs: 123,
        checkpoint: 'transfer_blobs' as const,
        planned: { totalFiles: 4, totalBytes: 4096 },
        transferred: { files: 2, bytes: 1024, blobs: 1 },
        current: { relativePath: 'src/index.ts' },
        resumable: true,
      },
    };
    const { deps } = createDeps({
      prepareTarget: vi.fn(async () => ({ handoffId: 'handoff-1', status: transferStatus })),
    });

    await coordinateTrackedSessionHandoff({
      input: { sessionId: 'session-1', targetMachineId: 'target-machine' },
      signal: new AbortController().signal,
      ...deps,
    });

    expect(deps.publishOwnerUpdate).toHaveBeenCalledWith({
      progress: {
        current: 1024,
        total: 4096,
        phase: 'workspace_transfer_blobs',
        label: 'Transferring workspace · src/index.ts',
      },
    });
  });

  it('projects authoritative session bundle byte transfer into the parent action operation', async () => {
    const transferStatus = {
      ...status('staging_target'),
      progress: {
        updatedAtMs: 123,
        checkpoint: 'import_session',
        planned: { totalBytes: 4096 },
        transferred: { bytes: 1024 },
        current: { phaseDetail: 'transferring_session' },
        resumable: false,
      },
    };
    const { deps } = createDeps({
      prepareTarget: vi.fn(async () => ({ handoffId: 'handoff-1', status: transferStatus })),
    });

    await coordinateTrackedSessionHandoff({
      input: { sessionId: 'session-1', targetMachineId: 'target-machine' },
      signal: new AbortController().signal,
      ...deps,
    });

    expect(deps.publishOwnerUpdate).toHaveBeenCalledWith({
      progress: {
        phase: 'session_transfer',
        current: 1024,
        total: 4096,
        label: 'Transferring session data',
      },
    });
  });

  it('waits for explicit user Resume and continues the parent sequence exactly once after recovery', async () => {
    let releaseWait: (() => void) | undefined;
    const waitForResume = new Promise<void>((resolve) => {
      releaseWait = resolve;
    });
    const { deps, calls } = createDeps({
      prepareTarget: vi.fn(async () => ({
        handoffId: 'handoff-1',
        status: status('staging_target'),
      })),
      observePreparedTarget: async (_request: unknown, _signal: AbortSignal, onStatus: (status: SessionHandoffStatus) => void) => {
        onStatus({
          ...status('staging_target'),
          jobId: 'prepare_handoff-1',
          status: 'awaiting_user_resume',
        });
        await waitForResume;
        return prepared;
      },
    });

    let settled = false;
    const resultPromise = coordinateTrackedSessionHandoff({
      input: { sessionId: 'session-1', targetMachineId: 'target-machine' },
      signal: new AbortController().signal,
      ...deps,
    }).finally(() => {
      settled = true;
    });

    await vi.waitFor(() => {
      expect(deps.publishOwnerUpdate).toHaveBeenCalledWith({
        progress: {
          phase: 'awaiting_user_resume',
          label: 'Waiting for Resume',
        },
      });
    });
    expect(settled).toBe(false);
    expect(deps.prepareTarget).toHaveBeenCalledTimes(1);
    expect(calls).toEqual([]);

    releaseWait?.();
    const result = await resultPromise;

    expect(result.ok).toBe(true);
    expect(calls).toEqual(['resume', 'confirm', 'commit-target', 'cleanup-source']);
    expect(deps.resumeTarget).toHaveBeenCalledTimes(1);
    expect(deps.confirmTarget).toHaveBeenCalledTimes(1);
    expect(deps.commitTarget).toHaveBeenCalledTimes(1);
    expect(deps.cleanupSource).toHaveBeenCalledTimes(1);
  });

  it('settles when the target prepare job is missing', async () => {
    const { deps } = createDeps({
      prepareTarget: vi.fn(async () => ({ ok: false, errorCode: 'not_found', error: 'pending' })),
      observePreparedTarget: vi.fn(async () => ({ ok: false, errorCode: 'not_found' })),
    });

    const result = await coordinateTrackedSessionHandoff({
      input: { sessionId: 'session-1', targetMachineId: 'target-machine' },
      signal: new AbortController().signal,
      ...deps,
    });

    expect(result).toEqual({
      ok: false,
      errorCode: 'not_found',
      error: 'not_found',
    });
    expect(deps.observePreparedTarget).toHaveBeenCalledTimes(1);
    expect(deps.resumeTarget).not.toHaveBeenCalled();
    expect(deps.abort).toHaveBeenCalledTimes(2);
  });

  it('aborts both sides after a target failure', async () => {
    const { deps } = createDeps({
      resumeTarget: vi.fn(async () => ({ ok: false, errorCode: 'resume_failed', error: 'resume_failed' })),
    });
    const result = await coordinateTrackedSessionHandoff({
      input: { sessionId: 'session-1', targetMachineId: 'target-machine' },
      signal: new AbortController().signal,
      ...deps,
    });
    expect(result).toEqual({ ok: false, errorCode: 'resume_failed', error: 'resume_failed' });
    expect(deps.abort).toHaveBeenCalledWith(expect.objectContaining({ machineId: 'target-machine' }));
    expect(deps.abort).toHaveBeenCalledWith(expect.objectContaining({ machineId: 'source-machine' }));
  });

  it.each(['prepareTarget', 'observePreparedTarget'] as const)('lets both computers go when the answer to %s is lost before the launch', async (lost) => {
    const { deps } = createDeps({
      prepareTarget: vi.fn(async () => ({ handoffId: 'handoff-1', status: status('staging_target') })),
      [lost]: vi.fn(async () => {
        throw Object.assign(new Error('Machine RPC timed out'), { code: 'MACHINE_RPC_TIMEOUT' });
      }),
    });

    await expect(coordinateTrackedSessionHandoff({
      input: { sessionId: 'session-1', targetMachineId: 'target-machine' },
      signal: new AbortController().signal,
      ...deps,
    })).resolves.toMatchObject({ ok: false, errorCode: 'MACHINE_RPC_TIMEOUT' });

    expect(deps.abort).toHaveBeenCalledWith({ machineId: 'source-machine', handoffId: 'handoff-1', reason: 'MACHINE_RPC_TIMEOUT' });
    expect(deps.abort).toHaveBeenCalledWith({ machineId: 'target-machine', handoffId: 'handoff-1', reason: 'MACHINE_RPC_TIMEOUT' });
    expect(deps.resumeTarget).not.toHaveBeenCalled();
  });

  it('compensates a durably published relationship when target commit fails', async () => {
    const workspaceSyncAdapter = {
      prepare: vi.fn(async (input: { operationId: string; action: { kind: 'create_relationship' } }) => ({
        kind: input.action.kind,
        operationId: input.operationId,
        relationshipId: 'relationship-created',
        action: input.action,
      })),
      finalize: vi.fn(async (input: { operationId: string }) => ({
        kind: 'create_relationship' as const,
        operationId: input.operationId,
        relationshipId: 'relationship-created',
      })),
      commit: vi.fn(async (input: { operationId: string }) => ({
        kind: 'create_relationship' as const,
        operationId: input.operationId,
        relationshipId: 'relationship-created',
      })),
      abort: vi.fn(async () => undefined),
    };
    const { deps } = createDeps({
      workspaceSyncAdapter,
      commitTarget: vi.fn(async () => ({
        ok: false,
        errorCode: 'target_commit_failed',
        error: 'target_commit_failed',
      })),
    });

    const result = await coordinateTrackedSessionHandoff({
      input: {
        operationId: 'action-request-1',
        sessionId: 'session-1',
        targetMachineId: 'target-machine',
        accountServerId: 'server-host',
        workspaceAction: {
          kind: 'create_relationship',
          mode: 'keep_synced',
          contentPolicy: allFilesContentPolicy,
          flushBeforeCommit: true,
        },
        workspaceSyncSourceRootPath: '/source/repo',
        workspaceSyncTargetRootPath: '/target/repo',
      },
      signal: new AbortController().signal,
      ...deps,
    });

    expect(result).toEqual({
      ok: false,
      errorCode: 'target_commit_failed',
      error: 'target_commit_failed',
    });
    expect(workspaceSyncAdapter.commit).not.toHaveBeenCalled();
    expect(workspaceSyncAdapter.abort).toHaveBeenCalledWith(expect.objectContaining({
      operationId: 'action-request-1',
    }));
  });

  it('fails before target preparation when durable relationship publication is rejected', async () => {
    const workspaceSyncAdapter = {
      prepare: vi.fn(async (input: { operationId: string; action: { kind: 'create_relationship' } }) => ({
        kind: input.action.kind,
        operationId: input.operationId,
        relationshipId: 'relationship-created',
        action: input.action,
      })),
      finalize: vi.fn(async () => {
        throw Object.assign(new Error('settings conflict'), { code: 'workspace_sync_settings_conflict' });
      }),
      commit: vi.fn(),
      abort: vi.fn(async () => undefined),
    };
    const { deps } = createDeps({ workspaceSyncAdapter });

    const result = await coordinateTrackedSessionHandoff({
      input: {
        operationId: 'action-create-1',
        sessionId: 'session-1',
        targetMachineId: 'target-machine',
        accountServerId: 'server-host',
        workspaceAction: {
          kind: 'create_relationship',
          mode: 'keep_synced',
          contentPolicy: allFilesContentPolicy,
          flushBeforeCommit: true,
        },
        workspaceSyncSourceRootPath: '/source/repo',
        workspaceSyncTargetRootPath: '/target/repo',
      },
      signal: new AbortController().signal,
      ...deps,
    });

    expect(result).toEqual({ ok: false, errorCode: 'workspace_sync_settings_conflict', error: 'settings conflict' });
    expect(deps.prepareTarget).not.toHaveBeenCalled();
    expect(deps.commitTarget).not.toHaveBeenCalled();
    expect(workspaceSyncAdapter.abort).toHaveBeenCalledOnce();
  });

  it('preserves retry authority when durable relationship publication has an unknown outcome', async () => {
    const workspaceSyncAdapter = {
      prepare: vi.fn(async (input: { operationId: string; action: { kind: 'create_relationship' } }) => ({
        kind: input.action.kind,
        operationId: input.operationId,
        relationshipId: 'relationship-created',
        action: input.action,
      })),
      finalize: vi.fn(async () => {
        throw Object.assign(new Error('settings outcome unknown'), { code: 'indeterminate' });
      }),
      commit: vi.fn(),
      abort: vi.fn(async () => undefined),
    };
    const { deps } = createDeps({ workspaceSyncAdapter });

    const result = await coordinateTrackedSessionHandoff({
      input: {
        operationId: 'action-create-1',
        sessionId: 'session-1',
        targetMachineId: 'target-machine',
        accountServerId: 'server-host',
        workspaceAction: {
          kind: 'create_relationship',
          mode: 'keep_synced',
          contentPolicy: allFilesContentPolicy,
          flushBeforeCommit: true,
        },
        workspaceSyncSourceRootPath: '/source/repo',
        workspaceSyncTargetRootPath: '/target/repo',
      },
      signal: new AbortController().signal,
      ...deps,
    });

    expect(result).toEqual({ ok: false, errorCode: 'indeterminate', error: 'settings outcome unknown' });
    expect(workspaceSyncAdapter.abort).not.toHaveBeenCalled();
    expect(deps.abort).not.toHaveBeenCalled();
    expect(deps.commitTarget).not.toHaveBeenCalled();
  });

  it('finalizes workspace bytes after source quiescence and before target preparation or resume', async () => {
    const calls: string[] = [];
    const workspaceSyncAdapter = {
      prepare: vi.fn(async (input: { operationId: string; action: { kind: 'copy_once' } }) => {
        calls.push('workspace-prepare');
        return {
          kind: input.action.kind,
          operationId: input.operationId,
          action: input.action,
        };
      }),
      finalize: vi.fn(async (input: { operationId: string }) => {
        calls.push('workspace-finalize');
        return { kind: 'copy_once' as const, operationId: input.operationId };
      }),
      commit: vi.fn(async (input: { operationId: string }) => {
        calls.push('workspace-commit');
        return { kind: 'copy_once' as const, operationId: input.operationId };
      }),
      abort: vi.fn(async () => undefined),
    };
    const { deps } = createDeps({
      workspaceSyncAdapter,
      start: vi.fn(async () => {
        calls.push('source-quiesced');
        return { ok: true as const, result: started };
      }),
      prepareTarget: vi.fn(async () => {
        calls.push('target-prepare');
        return prepared;
      }),
      resumeTarget: vi.fn(async () => {
        calls.push('target-resume');
        return { ok: true as const };
      }),
      confirmTarget: vi.fn(async () => {
        calls.push('target-confirm');
        return { ok: true as const };
      }),
      commitTarget: vi.fn(async () => {
        calls.push('target-commit');
        return { handoffId: 'handoff-1', status: status('finalizing', 'completed') };
      }),
    });

    const result = await coordinateTrackedSessionHandoff({
      input: {
        operationId: 'action-request-1',
        sessionId: 'session-1',
        targetMachineId: 'target-machine',
        workspaceAction: {
          kind: 'copy_once',
          contentPolicy: allFilesContentPolicy,
        },
        workspaceSyncSourceRootPath: '/source/repo',
        workspaceSyncTargetRootPath: '/target/repo',
        workspaceSyncSourceWorkspaceRefId: 'source-ref',
        workspaceSyncTargetWorkspaceRefId: 'target-ref',
      },
      signal: new AbortController().signal,
      ...deps,
    });

    expect(result.ok).toBe(true);
    expect(calls).toEqual([
      'workspace-prepare',
      'source-quiesced',
      'workspace-finalize',
      'target-prepare',
      'target-resume',
      'target-confirm',
      'target-commit',
      'workspace-commit',
    ]);
    expect(workspaceSyncAdapter.prepare).toHaveBeenCalledWith(expect.objectContaining({
      operationId: 'action-request-1',
      sourceWorkspaceRefId: 'source-ref',
      targetWorkspaceRefId: 'target-ref',
    }));
  });

  it('releases a prepared workspace when cancellation happens before a handoff id exists', async () => {
    const controller = new AbortController();
    const workspaceSyncAdapter = {
      prepare: vi.fn(async (input: { operationId: string; action: { kind: 'copy_once' } }) => ({
        kind: input.action.kind,
        operationId: input.operationId,
        action: input.action,
      })),
      finalize: vi.fn(),
      commit: vi.fn(),
      abort: vi.fn(async () => undefined),
    };
    const { deps } = createDeps({
      workspaceSyncAdapter,
      start: vi.fn(async () => await new Promise<never>((_resolve, reject) => {
        controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true });
      })),
    });
    const operation = coordinateTrackedSessionHandoff({
      input: {
        operationId: 'action-request-before-start',
        sessionId: 'session-1',
        targetMachineId: 'target-machine',
        workspaceAction: {
          kind: 'copy_once',
          contentPolicy: allFilesContentPolicy,
        },
        workspaceSyncSourceRootPath: '/source/repo',
        workspaceSyncTargetRootPath: '/target/repo',
        workspaceSyncSourceWorkspaceRefId: 'source-ref',
        workspaceSyncTargetWorkspaceRefId: 'target-ref',
      },
      signal: controller.signal,
      ...deps,
    });
    await vi.waitFor(() => expect(workspaceSyncAdapter.prepare).toHaveBeenCalledTimes(1));
    controller.abort(new Error('cancel'));

    await expect(operation).resolves.toEqual({ ok: false, errorCode: 'cancelled', error: 'cancelled' });
    expect(workspaceSyncAdapter.abort).toHaveBeenCalledWith(expect.objectContaining({
      operationId: 'action-request-before-start',
    }));
    expect(deps.abort).not.toHaveBeenCalled();
  });

  it.each(['copying the workspace', 'preparing the source'] as const)('is cancelled, not failed, when the person stops it while %s', async (step) => {
    const controller = new AbortController();
    // The interrupted call answers with its transport's own refusal, it doesn't throw the signal's reason.
    const interrupted = async () => await new Promise<never>((_resolve, reject) => {
      controller.signal.addEventListener('abort', () => reject(Object.assign(new Error('Socket RPC was aborted by the caller'),
        { rpcErrorCode: 'SOCKET_RPC_ABORTED' })), { once: true });
    });
    const prepared = async (input: { operationId: string; action: { kind: 'copy_once' } }) => ({
      kind: input.action.kind, operationId: input.operationId, action: input.action });
    const workspaceSyncAdapter = {
      prepare: vi.fn(step === 'copying the workspace' ? interrupted : prepared),
      finalize: vi.fn(), commit: vi.fn(), abort: vi.fn(async () => undefined),
    };
    const start = vi.fn(async () => await interrupted().catch((error: Error & { rpcErrorCode: string }) => ({
      ok: false as const, errorCode: error.rpcErrorCode, error: error.message })));
    const { deps } = createDeps({ workspaceSyncAdapter, start });
    const operation = coordinateTrackedSessionHandoff({
      input: { operationId: 'action-request-stopped', sessionId: 'session-1', targetMachineId: 'target-machine',
        workspaceAction: { kind: 'copy_once', contentPolicy: allFilesContentPolicy },
        workspaceSyncSourceRootPath: '/source/repo', workspaceSyncTargetRootPath: '/target/repo',
        workspaceSyncSourceWorkspaceRefId: 'source-ref', workspaceSyncTargetWorkspaceRefId: 'target-ref' },
      signal: controller.signal, ...deps,
    });
    await vi.waitFor(() => expect(step === 'copying the workspace' ? workspaceSyncAdapter.prepare : start).toHaveBeenCalledOnce());
    controller.abort(new Error('cancel'));

    await expect(operation).resolves.toEqual({ ok: false, errorCode: 'cancelled', error: 'cancelled' });
    expect(workspaceSyncAdapter.abort).toHaveBeenCalledTimes(step === 'copying the workspace' ? 0 : 1);
  });

  it('acknowledges cancellation only after both handoff owners report aborted', async () => {
    const controller = new AbortController();
    const { deps } = createDeps({
      prepareTarget: vi.fn(async () => ({ handoffId: 'handoff-1', status: status('staging_target') })),
      observePreparedTarget: vi.fn(async (_request, signal: AbortSignal) => await new Promise<never>((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      })),
      abort: vi.fn(async () => ({
        handoffId: 'handoff-1',
        status: { ...status('staging_target'), status: 'aborted' },
      })),
    });
    const operation = coordinateTrackedSessionHandoff({
      input: { sessionId: 'session-1', targetMachineId: 'target-machine' },
      signal: controller.signal,
      ...deps,
    });
    await vi.waitFor(() => expect(deps.observePreparedTarget).toHaveBeenCalled());
    const reason = new Error('cancel');
    reason.name = 'AbortError';
    controller.abort(reason);

    await expect(operation).resolves.toEqual({ ok: false, errorCode: 'cancelled', error: 'cancelled' });
    expect(deps.abort).toHaveBeenCalledTimes(2);
  });

  it('fails cancellation when either handoff owner does not acknowledge abort', async () => {
    const controller = new AbortController();
    const abort = vi.fn()
      .mockResolvedValueOnce({
        handoffId: 'handoff-1',
        status: { ...status('staging_target'), status: 'aborted' },
      })
      .mockResolvedValueOnce({ ok: false, errorCode: 'not_found' });
    const { deps } = createDeps({
      prepareTarget: vi.fn(async () => ({ handoffId: 'handoff-1', status: status('staging_target') })),
      observePreparedTarget: vi.fn(async (_request, signal: AbortSignal) => await new Promise<never>((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      })),
      abort,
    });
    const operation = coordinateTrackedSessionHandoff({
      input: { sessionId: 'session-1', targetMachineId: 'target-machine' },
      signal: controller.signal,
      ...deps,
    });
    await vi.waitFor(() => expect(deps.observePreparedTarget).toHaveBeenCalled());
    const reason = new Error('cancel');
    reason.name = 'AbortError';
    controller.abort(reason);

    await expect(operation).resolves.toEqual({
      ok: false,
      errorCode: 'session_handoff_cancellation_unconfirmed',
      error: 'session_handoff_cancellation_unconfirmed',
    });
    expect(abort).toHaveBeenCalledTimes(2);
  });

  it('keeps target-commit success when source cleanup returns a nested failure', async () => {
    const { deps } = createDeps({
      cleanupSource: vi.fn(async () => ({ ok: false, errorCode: 'cleanup_failed', error: 'cleanup_failed' })),
    });
    const result = await coordinateTrackedSessionHandoff({
      input: { sessionId: 'session-1', targetMachineId: 'target-machine' },
      signal: new AbortController().signal,
      ...deps,
    });
    expect(result).toMatchObject({
      ok: true,
      result: {
        handoffId: 'handoff-1',
        warning: { code: 'source_cleanup_failed', message: 'cleanup_failed' },
      },
    });
  });

  it.each([
    ['throws', () => { throw new Error('cleanup transport failed'); }],
    ['is cancelled', () => { throw Object.assign(new Error('cancelled during cleanup'), { name: 'AbortError', code: 'cancelled' }); }],
  ])('keeps target-commit success when source cleanup %s', async (_label, cleanup) => {
    const abort = vi.fn(async () => undefined);
    const { deps } = createDeps({
      cleanupSource: vi.fn(async () => cleanup()),
      abort,
    });
    const result = await coordinateTrackedSessionHandoff({
      input: { sessionId: 'session-1', targetMachineId: 'target-machine' },
      signal: new AbortController().signal,
      ...deps,
    });
    expect(result).toMatchObject({
      ok: true,
      result: {
        handoffId: 'handoff-1',
        warning: { code: 'source_cleanup_failed' },
      },
    });
    expect(abort).not.toHaveBeenCalled();
  });

  it('keeps target-commit success when a later progress publication throws', async () => {
    const abort = vi.fn(async () => undefined);
    const publishOwnerUpdate = vi.fn((update: { progress?: { phase?: string } }) => {
      if (update.progress?.phase === 'cleaning_source') {
        throw new Error('progress consumer unavailable');
      }
    });
    const { deps } = createDeps({ abort, publishOwnerUpdate });

    await expect(coordinateTrackedSessionHandoff({
      input: { sessionId: 'session-1', targetMachineId: 'target-machine' },
      signal: new AbortController().signal,
      ...deps,
    })).resolves.toMatchObject({
      ok: true,
      result: {
        handoffId: 'handoff-1',
        warning: { code: 'source_cleanup_failed', message: 'progress consumer unavailable' },
      },
    });
    expect(abort).not.toHaveBeenCalled();
  });

  it('starts source cleanup while the workspace fence is releasing and preserves both failures', async () => {
    const workspaceReleaseStarted = Promise.withResolvers<void>();
    const finishWorkspaceRelease = Promise.withResolvers<void>();
    const workspaceSyncAdapter = {
      prepare: vi.fn(async (input: { operationId: string; action: { kind: 'create_relationship' } }) => ({
        kind: input.action.kind,
        operationId: input.operationId,
        relationshipId: 'relationship-created',
        action: input.action,
      })),
      finalize: vi.fn(async (input: { operationId: string }) => ({
        kind: 'create_relationship' as const,
        operationId: input.operationId,
        relationshipId: 'relationship-created',
      })),
      commit: vi.fn(async () => {
        workspaceReleaseStarted.resolve();
        await finishWorkspaceRelease.promise;
        throw Object.assign(new Error('target workspace authority release failed'), { code: 'peer_unavailable' });
      }),
      abort: vi.fn(async () => undefined),
    };
    const { deps } = createDeps({
      workspaceSyncAdapter,
      cleanupSource: vi.fn(async () => ({ ok: false, errorCode: 'source_stop_failed', error: 'source stop failed' })),
    });

    const handoff = coordinateTrackedSessionHandoff({
      input: {
        operationId: 'action-request-1',
        sessionId: 'session-1',
        targetMachineId: 'target-machine',
        accountServerId: 'server-host',
        workspaceAction: {
          kind: 'create_relationship',
          mode: 'keep_synced',
          contentPolicy: allFilesContentPolicy,
          flushBeforeCommit: true,
        },
        workspaceSyncSourceRootPath: '/source/repo',
        workspaceSyncTargetRootPath: '/target/repo',
      },
      signal: new AbortController().signal,
      ...deps,
    });

    await workspaceReleaseStarted.promise;
    const sourceCleanupsWhileWorkspacePending = deps.cleanupSource.mock.calls.length;
    finishWorkspaceRelease.resolve();
    const result = await handoff;
    expect(sourceCleanupsWhileWorkspacePending).toBe(1);
    // Each cleanup failure remains attached to its own outcome.
    expect(result).toEqual({
      ok: true,
      result: {
        handoffId: 'handoff-1',
        status: expect.anything(),
        warning: { code: 'source_cleanup_failed', message: 'source stop failed' },
        workspace: {
          kind: 'relationship',
          relationshipId: 'relationship-created',
          created: true,
          cleanupWarning: {
            code: 'peer_unavailable',
            message: 'target workspace authority release failed',
          },
        },
      },
    });
    expect(deps.cleanupSource).toHaveBeenCalledTimes(1);
    expect(workspaceSyncAdapter.abort).not.toHaveBeenCalled();
  });

  it('preserves the primary handoff failure and every workspace abort failure', async () => {
    const terminationFailure = new Error('copy termination failed');
    const fenceFailure = new Error('workspace fence release failed');
    const workspaceSyncAdapter = {
      prepare: vi.fn(async (input: { operationId: string; action: { kind: 'copy_once' } }) => ({
        kind: input.action.kind,
        operationId: input.operationId,
        action: input.action,
      })),
      finalize: vi.fn(),
      commit: vi.fn(),
      abort: vi.fn(async () => {
        throw new AggregateError([terminationFailure, fenceFailure], 'Workspace handoff abort cleanup failed');
      }),
    };
    const { deps } = createDeps({
      workspaceSyncAdapter,
      start: vi.fn(async () => ({
        ok: false as const,
        errorCode: 'session_handoff_start_failed',
        error: 'source stop failed',
      })),
    });

    const result = await coordinateTrackedSessionHandoff({
      input: {
        operationId: 'action-copy-1',
        sessionId: 'session-1',
        targetMachineId: 'target-machine',
        workspaceAction: {
          kind: 'copy_once',
          contentPolicy: allFilesContentPolicy,
        },
        workspaceSyncSourceRootPath: '/source/repo',
        workspaceSyncTargetRootPath: '/target/repo',
        workspaceSyncSourceWorkspaceRefId: 'source-ref',
        workspaceSyncTargetWorkspaceRefId: 'target-ref',
      },
      signal: new AbortController().signal,
      ...deps,
    });

    expect(result).toEqual({
      ok: false,
      errorCode: 'session_handoff_start_failed',
      error: 'source stop failed; workspace cleanup failed: copy termination failed; workspace fence release failed',
    });
    expect(workspaceSyncAdapter.abort).toHaveBeenCalledOnce();
  });
});
