import { describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';
import { SOCKET_RPC_EVENTS } from '@happier-dev/protocol/socketRpc';
import { FeaturesResponseSchema } from '@happier-dev/protocol';
import { createActionExecutor, type ActionExecutorDeps } from '@happier-dev/protocol/actions/actionExecutor';
import { SessionHandoffWorkspaceEndpointsHandbackV1Schema } from '@happier-dev/protocol/sessions/control/handoff/workspaceSyncSchemas';
import { materializeWorkspaceSyncEndpointsV1 } from '@happier-dev/protocol/workspaces/workspaceRefMaterializationV1';
import type { WorkspaceRefV1 } from '@happier-dev/protocol/workspaces/workspaceRefV1';
import { createSocketRpcContinuation, socketRpcCodec } from '@happier-dev/sync-client';
import { RpcHandlerManager } from '@/api/rpc/RpcHandlerManager';
import { registerMachineSessionHandoffRpcHandlers } from '@/api/machine/sessionHandoff/handlers';
import { withTempDir } from '@/testkit/fs/tempDir';
import { computeWorkspaceSyncPolicyDigest } from '@/workspaces/sync/workspaceSyncTypes';
import { computeWorkspaceSyncRootFingerprint } from '@/workspaces/sync/workspaceSyncRootIdentity';
import { createTrackedSessionHandoffCoordinator } from './createTrackedSessionHandoffCoordinator';

type MachineCallInput = Parameters<NonNullable<Parameters<typeof createTrackedSessionHandoffCoordinator>[0]['callMachine']>>[0];
type Listener = (...args: unknown[]) => void;

const policy = { v: 1 as const, selection: 'all_files' as const, extraIgnorePatterns: [], extraIncludePatterns: [] };
const keepSynced = { kind: 'create_relationship' as const, mode: 'keep_synced' as const, flushBeforeCommit: true as const,
  contentPolicy: { ...policy, policyDigest: computeWorkspaceSyncPolicyDigest(policy) } };
const copyOnce = { kind: 'copy_once' as const, contentPolicy: keepSynced.contentPolicy };

/**
 * One issuing App, one Home relay and one source daemon. The Home relay and the
 * receiving Machine are the system boundaries: the daemon's real RPC ingress,
 * handoff registrar, tracked coordinator and socket continuation stay real.
 * The App half commits through the same shared paired materializer its Account
 * row owner uses (that owner is proven in projectAccountRowsSync.test.ts).
 */
async function runJourney(scenario: 'keep_synced' | 'app_leaves' | 'copy_once', confirmReplacement = false) {
  return await withTempDir('handoff-endpoints-', async activeServerDir => {
    const order: string[] = [];
    const accountRows: WorkspaceRefV1[] = [];
    const captures: Array<Readonly<{ release?: true }>> = [];
    const sessionId = `c${'e'.repeat(24)}`;
    const daemonListeners = new Map<string, Set<Listener>>();
    const appListeners = new Map<string, Set<Listener>>();
    const daemonRequestId = `rpc_${randomUUID()}`;
    const appRequestId = `rpc_${randomUUID()}`;
    const targetPath = confirmReplacement ? join(activeServerDir, 'existing') : '/members/requester/workspace';
    const replacement = confirmReplacement ? await (async () => {
      await mkdir(targetPath);
      await writeFile(join(targetPath, 'destination-only.txt'), 'keep this file');
      return { v: 1 as const, consequences: ['replace_nonempty_workspace_target'] as const,
        serverId: 'home-1', machineId: 'target', canonicalRoot: targetPath,
        rootFingerprint: await computeWorkspaceSyncRootFingerprint(targetPath), operationId: daemonRequestId };
    })() : undefined;
    const listen = (map: Map<string, Set<Listener>>) => ({
      on(event: string, listener: Listener) { const set = map.get(event) ?? new Set(); set.add(listener); map.set(event, set); },
      off(event: string, listener: Listener) { map.get(event)?.delete(listener); },
    });
    const deliver = (map: Map<string, Set<Listener>>, event: string, value: unknown) => {
      for (const listener of [...map.get(event) ?? []]) listener(value);
    };
    // Home relay: continuation frames cross between the two live requests only.
    const daemonSocket = { connected: true, id: 'daemon-socket', ...listen(daemonListeners),
      emit(event: string, ...args: unknown[]) {
        if (event !== SOCKET_RPC_EVENTS.CONTINUATION) return;
        const frame = args[0] as { params: unknown; callId: string; reply?: true; notification?: true };
        deliver(appListeners, event, { requestId: appRequestId, senderSocketId: 'daemon-socket', params: frame.params,
          callId: frame.callId, ...(frame.reply ? { reply: true } : {}), ...(frame.notification ? { notification: true } : {}) });
      } };
    const appSocket = { connected: true, ...listen(appListeners),
      emit(event: string, ...args: unknown[]) {
        if (event !== SOCKET_RPC_EVENTS.CONTINUATION) return;
        const frame = args[0] as { params: unknown; callId: string; reply?: true };
        deliver(daemonListeners, event, { requestId: daemonRequestId, senderSocketId: 'app-socket', params: frame.params,
          callId: frame.callId, ...(frame.reply ? { reply: true } : {}) });
      } };
    const appLeaves = new AbortController();
    const app = createSocketRpcContinuation({ socket: appSocket as never, requestId: appRequestId,
      method: `source:${RPC_METHODS.DAEMON_SESSION_HANDOFF_START_V3}`, content: { mode: 'plain' }, signal: appLeaves.signal,
      onRequest: async value => {
        const handback = SessionHandoffWorkspaceEndpointsHandbackV1Schema.parse(value);
        order.push('app_handback');
        if (scenario === 'app_leaves') {
          // The person closes the App while the operation waits; the relay cancels its request.
          appLeaves.abort();
          deliver(daemonListeners, SOCKET_RPC_EVENTS.CANCEL, { requestId: daemonRequestId });
          return await new Promise(() => {});
        }
        const pair = materializeWorkspaceSyncEndpointsV1(accountRows, handback, { nowMs: () => 1, createId: () => randomUUID() });
        accountRows.splice(0, accountRows.length, ...pair.workspaceRefs);
        order.push('app_rows_committed');
        return { sourceWorkspaceRefId: pair.source.id, targetWorkspaceRefId: pair.target.id };
      } });
    deliver(appListeners, SOCKET_RPC_EVENTS.CONTINUATION, { requestId: appRequestId, selectedSocketId: 'daemon-socket' });

    const callMachine = vi.fn(async (input: MachineCallInput) => {
      if (input.method === RPC_METHODS.DAEMON_SESSION_HANDOFF_CAPABILITY_V3_GET) {
        return { protocolVersion: 3, atomicTargetResume: false, targetCleanup: false };
      }
      if (input.method === RPC_METHODS.DAEMON_SESSION_HANDOFF_WORKSPACE_CAPTURE_V3) {
        const request = (input.request as { input: { release?: true } }).input;
        captures.push(request);
        if (request.release) return { ok: true, capture: 'released' };
        order.push('target_capture');
        return { ok: true, capture: 'member', sourceWorkspaceRefId: 'source-ref',
          targetRootPath: targetPath, targetWorkspaceRefId: 'target-ref' };
      }
      throw Object.assign(new Error('RPC method not available'), { rpcErrorCode: 'RPC_METHOD_NOT_AVAILABLE' });
    });
    const prepare = vi.fn(async (input: Readonly<{ sourceWorkspaceRefId?: string; targetWorkspaceRefId?: string }>) => {
      order.push('sync_prepare');
      // The Sync owner reads both endpoint rows from the Account here.
      if (scenario === 'keep_synced') {
        expect(accountRows.map(ref => ref.id).sort()).toEqual([input.sourceWorkspaceRefId, input.targetWorkspaceRefId].sort());
      }
      throw Object.assign(new Error('Sync preparation reached'), { code: 'workspace_preparation_reached' });
    });
    const sourceStop = vi.fn(async () => { order.push('source_stop'); return 'stopped' as const; });
    const coordinate = createTrackedSessionHandoffCoordinator({ expectedAccountServerId: 'home-1',
      readCredentials: async () => ({ token: 'token', encryption: null }), callMachine,
      resolveSource: async () => ({ ok: true, sourceMachineId: 'source', sourceRootPath: '/source/workspace', sessionStorageMode: 'persisted' }),
      workspaceSyncAdapter: { prepareBetween: vi.fn(), prepare, finalize: vi.fn(), commit: vi.fn(), abort: vi.fn(async () => undefined) },
    });
    const daemon = new RpcHandlerManager({ scopePrefix: 'source', localMachineId: 'source', encryptionMode: 'plain',
      authorizeRequest: async () => ({ ok: true }), logger: () => undefined });
    registerMachineSessionHandoffRpcHandlers({
      rpcHandlerManager: daemon, localMachineId: 'source', runtimeConfig: { activeServerDir },
      coordinateSessionHandoff: coordinate, loadSessionMetadata: async () => ({ machineId: 'source', path: '/source/workspace' }),
      resolveServerFeaturesSnapshot: () => ({ status: 'ready', features: FeaturesResponseSchema.parse({
        features: { sessions: { enabled: true, handoff: { enabled: true } }, machines: { enabled: true, transfer: { enabled: true, directPeer: { enabled: true } } } },
        capabilities: {},
      }) }),
      stopSessionForHandoff: sourceStop,
      exportSessionBundle: async () => ({ targetPath,
        agentBundle: { agentId: 'claude', remoteSessionId: 'native-session', transcriptBase64: 'e30K' } }),
    });
    daemon.onSocketConnect(daemonSocket as never);
    const method = `source:${RPC_METHODS.DAEMON_SESSION_HANDOFF_START_V3}`;
    const actionInput = {
      sessionId, targetMachineId: 'target', targetPath,
      workspaceAction: scenario === 'copy_once' ? copyOnce : keepSynced,
    };
    const relayStart = async (input: unknown) => {
      const params = await socketRpcCodec.encodeParams({ mode: 'plain' }, input, { method, callId: 'start-call' });
      const raw = await daemon.handleRequest({ method, params, requestId: daemonRequestId, callerAuthority: 'present_user',
        continuation: true, continuationReturn: { socketId: 'app-socket', requestId: appRequestId } } as never);
      return await socketRpcCodec.decodeResult({ mode: 'plain' }, raw, 'start-call');
    };
    const confirm = vi.fn<NonNullable<ActionExecutorDeps['presentUserActionConfirmation']>>(async () => true);
    try {
      const result = replacement ? await createActionExecutor({
        sessionHandoffTargetReplacementApprovalPreflight: async () => ({ type: 'approval_required', approval: replacement }),
        presentUserActionConfirmation: confirm,
        sessionHandoffStart: async ({ serverId, actionRequestId: _actionRequestId, signal: _signal, ...input }) =>
          await relayStart({ ...input, accountServerId: serverId }),
      }).execute('session.handoff', actionInput, {
        surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' },
        serverId: 'home-1', actionRequestId: daemonRequestId,
      }) : await relayStart({ ...actionInput, accountServerId: 'home-1' }).catch((error: unknown) => error);
      return { result, order, accountRows, captures, prepare, sourceStop, replacement, actionInput, confirm };
    } finally {
      app.dispose();
    }
  });
}

describe('App-issued kept-synced Handoff endpoints', () => {
  it('returns the target capture to the issuing App, which commits the exact pair before Sync starts', async () => {
    const run = await runJourney('keep_synced');
    expect(run.order).toEqual(['target_capture', 'app_handback', 'app_rows_committed', 'sync_prepare']);
    expect(run.prepare.mock.calls[0]?.[0]).toMatchObject({
      sourceWorkspaceRefId: 'source-ref', targetWorkspaceRefId: 'target-ref', targetRootPath: '/members/requester/workspace' });
    expect(run.accountRows).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'source-ref', machineId: 'source', rootPath: '/source/workspace' }),
      expect.objectContaining({ id: 'target-ref', machineId: 'target', rootPath: '/members/requester/workspace' }),
    ]));
    expect(run.sourceStop).not.toHaveBeenCalled();
    expect(run.captures.at(-1)).toMatchObject({ release: true });
  });

  it('releases the paused operation when the App goes away, writing no rows and leaving the source running', async () => {
    const run = await runJourney('app_leaves');
    expect(run.order).toEqual(['target_capture', 'app_handback']);
    expect(run.accountRows).toEqual([]);
    expect(run.prepare).not.toHaveBeenCalled();
    expect(run.sourceStop).not.toHaveBeenCalled();
    expect(run.captures.at(-1)).toMatchObject({ release: true });
  });

  it('never pauses a one-time copy', async () => {
    const run = await runJourney('copy_once');
    expect(run.order).toEqual(['target_capture', 'sync_prepare']);
  });

  it('carries a person’s confirmation for a non-empty copy destination into Workspace Sync', async () => {
    const run = await runJourney('copy_once', true);
    expect(run.result).toMatchObject({ ok: false, errorCode: 'workspace_preparation_reached' });
    expect(run.confirm.mock.calls).toMatchObject([[{ preview: { handoffTargetReplacementApproval: run.replacement } }]]);
    expect(run.prepare.mock.calls[0]?.[0]).toMatchObject({
      targetReplacementApproval: run.replacement,
      targetReplacementApprovalActionInput: run.actionInput,
    });
  });
});
