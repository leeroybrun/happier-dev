import { describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { configuration } from '@/configuration';
import { createComputerRoutes } from './routes';
import { createMachineLiveStreamCaptureRegistry } from '../peer/mediation/stream/captureRegistry';
import { createDaemonRuntimeActionExecutor } from '../runtimeActionExecutor';
import { createDaemonApprovalExecutionOriginCurrentness, createDaemonExternalActionTargetResolver } from '../externalActions/daemonExternalActionTargetResolver';
import { accountSettingsParse, ActionsSettingsV1Schema, ComputerCaptureResponseV1Schema, ComputerQueryResponseV1Schema, createActionExecutor, type ActionExecutorDeps, type ApprovalRequest } from '@happier-dev/protocol';
import { decideApprovalRequestTransition } from '@happier-dev/protocol/approvals/approvalRequestTransition';
import { createComputerCaptureSource } from './source';
import { native, target as cuaTarget, captureResult, png } from './driver/nativeComputerBoundary.testkit';
import { logger } from '@/ui/logger';
import { isActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { settleActionOutput } from '@happier-dev/protocol/actions/executor/resultProjection';

const processBoundary = vi.hoisted(() => ({ spawn: vi.fn(), calls: [] as string[][] }));
// Native processes are the system boundary; provider admission and both adapters stay real.
vi.mock('node:child_process', async original => ({ ...await original<typeof import('node:child_process')>(), spawn: processBoundary.spawn }));

const agentContext = { authority: 'account_automation' as const, surface: 'agent' as const,
  defaultSessionId: 'session', defaultSessionMachineId: 'machine', serverId: 'home', actionRequestId: 'computer-policy' };

function policyExecutor(routes: ReturnType<typeof createComputerRoutes>, decisionBoundary: Partial<Pick<ActionExecutorDeps, 'approvalsWaitForDecision'>> = {}) {
  const requests: ApprovalRequest[] = [];
  const effects: string[] = [];
  const runtimeActionExecute = createDaemonRuntimeActionExecutor({ env: { NODE_ENV: 'test' },
    resolveRouteOwners: () => ({ computer: routes }), resolveServerFeaturesSnapshot: () => undefined });
  const executor = createActionExecutor({
    runtimeActionExecute: async args => { effects.push(args.actionId); return runtimeActionExecute(args); },
    // Approval persistence and the person's decision are the external boundaries.
    approvalsCreate: async ({ request }) => { requests.push(request); return { artifactId: 'computer-approval' }; },
    prepareApprovalExecutionOriginContext: async () => ({ serverIdentityId: 'stable-home' }),
    approvalsGet: async () => requests[0] ?? null,
    approvalsUpdate: async ({ request }) => {
      const current = requests[0];
      if (!current) throw new Error('Missing Computer approval');
      const transition = decideApprovalRequestTransition(current, request);
      if (!transition.ok) return transition;
      requests[0] = request;
      return { ok: true };
    },
    isApprovalExecutionOriginCurrent: createDaemonApprovalExecutionOriginCurrentness({
      accountId: 'account', machineId: 'machine', serverId: 'home',
      resolveTarget: createDaemonExternalActionTargetResolver({ credentials: { token: 'fixture-account-token', encryption: null } }),
      // Home identity and Account eligibility are authenticated remote boundaries.
      resolveCurrentMachineExecutionOriginContext: async () => ({ serverIdentityId: 'stable-home', machineId: 'machine' }),
      isAccountCurrent: async () => true,
      resolveCurrentSessionAgentSpawnPolicyV1: async () => accountSettingsParse({}).sessionAgentSpawnPolicyV1,
      listAccountApiTokens: async () => { throw new Error('Unsigned host approval has no API-token lookup'); },
    }),
    ...decisionBoundary,
  });
  const decide = (decision: 'approve' | 'reject') => executor.execute('approval.request.decide', {
    artifactId: 'computer-approval', decision,
  }, { ...agentContext, surface: 'ui', authority: 'present_user' });
  return { executor, requests, effects, decide };
}

function selectUnsupportedTarget(registry: ReturnType<typeof createMachineLiveStreamCaptureRegistry>) {
  const source = createComputerCaptureSource({ sessionId: 'session',
    target: { kind: 'window', displayId: ':not-an-x11-display', pid: 42, windowId: 7 }, executablePath: '/managed/cua-driver' });
  registry.register({ sourceId: source.sourceId, streamFamily: 'screen', computer: source, adapter: source.adapter,
    capabilities: { v: 1, sourceId: source.sourceId, sourceKind: 'screen', supportedCodecs: ['image.frame.v1'], inputMode: 'shared', sidebands: [], health: { status: 'available' } } });
}

describe('native computer route authority', () => {
  it('retains a private diagnostic for an uncoded picker failure without disclosing native content', async () => {
    const diagnostic = vi.spyOn(logger, 'warnLocalFile').mockImplementation(() => undefined);
    processBoundary.spawn.mockImplementation(() => {
      const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough(), stdin: new PassThrough() });
      queueMicrotask(() => {
        // A malformed native response reaches the real adapter's schema parser.
        child.stdout.end(JSON.stringify({ version: '2.5', ok: true, data: [{ title: 'PRIVATE_WINDOW_CONTENT', pid: null }] }));
        child.emit('close', 0, null);
      });
      return child;
    });
    const routes = createComputerRoutes({ machineId: 'machine', registry: createMachineLiveStreamCaptureRegistry(),
      executablePath: '/managed/agent-desktop', defaultDisplayId: ':73',
      resolveProviderSettings: () => ({ v: 1, defaultProvider: 'agent-desktop', enabledProviders: ['agent-desktop'] }) });
    try {
      const result = await routes.dispatch('computer.targets.list', { machineId: 'machine', provider: 'agent-desktop' },
        { ...agentContext, authority: 'present_user' });
      expect(result).toMatchObject({ ok: false, errorCode: 'action_failed',
        failureCause: { phase: 'computer.targets.list' } });
      expect(diagnostic).toHaveBeenCalledWith('[Computer] Native operation failed', expect.objectContaining({
        phase: 'computer.targets.list', errorCode: 'action_failed',
      }));
      expect(JSON.stringify([result, diagnostic.mock.calls])).not.toContain('PRIVATE_WINDOW_CONTENT');
    } finally { await routes.dispose(); diagnostic.mockRestore(); }
  });
  it.each([false, true])('settles Stop sharing despite historical input uncertainty (capture already ended: %s)', async alreadyEnded => {
    native.call.mockImplementation(async ({ name }) => {
      if (name === 'list_windows') return { structuredContent: { windows: [{ pid: cuaTarget.pid, window_id: cuaTarget.windowId, title: 'Fixture' }] } };
      if (name === 'get_window_state') return captureResult();
      if (name === 'drag') throw new Error('lost native drag acknowledgement');
      return { structuredContent: { x11: true, xsend_event: true } };
    });
    const registry = createMachineLiveStreamCaptureRegistry();
    const routes = createComputerRoutes({ machineId: 'machine', registry, executablePath: '/managed/cua-driver', defaultDisplayId: ':73' });
    const human = { ...agentContext, authority: 'present_user' as const };
    const request = { machineId: 'machine' };
    try {
      await routes.dispatch('computer.target.select', { ...request, target: cuaTarget }, human);
      const source = registry.list()[0]!.computer!;
      const retirement = registry.list()[0]!.retirementSignal!;
      const capture = await source.observe('human');
      expect(await routes.dispatch('computer.input', { ...request, captureId: capture.captureId,
        operation: { kind: 'drag', fromX: 1, fromY: 1, toX: 5, toY: 5 } }, human))
        .toMatchObject({ status: 'interrupted', completion: 'unknown' });
      if (alreadyEnded) await source.close();
      expect(await routes.dispatch('computer.target.close', request, human)).toMatchObject({ status: 'dispatched' });
      expect(source.isClosed()).toBe(true);
      expect(retirement.aborted).toBe(true);
      expect(registry.list()).toEqual([]);
      expect(await routes.dispatch('computer.target.get', request, human)).not.toHaveProperty('selectedTarget');
    } finally { await routes.dispose(); }
  });

  it.skipIf(process.platform !== 'linux').each(['uncertain', 'switch', 'reconnect'] as const)(
    'retains the human hold until Hand back after %s selection', async recovery => {
      const nextTarget = { ...cuaTarget, windowId: 456 };
      native.call.mockImplementation(async ({ name, arguments: args }) => {
        if (name === 'list_windows') return { structuredContent: { windows: [cuaTarget, nextTarget].map(target => ({
          pid: target.pid, window_id: target.windowId, title: 'Fixture',
        })) } };
        if (name === 'get_window_state') {
          const capture = captureResult();
          return { ...capture, structuredContent: { ...capture.structuredContent, window_id: args.window_id } };
        }
        if (name === 'drag') throw new Error('lost native drag acknowledgement');
        return { structuredContent: { x11: true, xsend_event: true } };
      });
      const registry = createMachineLiveStreamCaptureRegistry();
      const routes = createComputerRoutes({ machineId: 'machine', registry, executablePath: '/managed/cua-driver', defaultDisplayId: ':73' });
      const human = { ...agentContext, authority: 'present_user' as const };
      const request = { machineId: 'machine' };
      try {
        await routes.dispatch('computer.target.select', { ...request, target: cuaTarget }, human);
        await routes.dispatch('computer.control.interrupt', request, human);
        if (recovery === 'uncertain') {
          const before = await registry.list()[0]!.computer!.observe('human');
          expect(await routes.dispatch('computer.input', { ...request, captureId: before.captureId,
            operation: { kind: 'drag', fromX: 1, fromY: 1, toX: 5, toY: 5 } }, human))
            .toMatchObject({ status: 'interrupted', completion: 'unknown' });
          expect(await routes.dispatch('computer.control.status', request, human)).toMatchObject({ controller: 'human', uncertain: true });
        }
        const originalId = registry.list()[0]!.sourceId;
        // Reconnect resolves the retained registry; it must not recreate control.
        if (recovery === 'reconnect') await routes.dispatch('computer.target.get', request, human);
        await routes.dispatch('computer.target.select', { ...request, target: recovery === 'switch' ? nextTarget : cuaTarget }, human);
        const source = registry.list()[0]!.computer!;
        expect(source.sourceId === originalId).toBe(recovery === 'reconnect');
        expect(await routes.dispatch('computer.control.status', request, human)).toMatchObject({ controller: 'human', uncertain: false });
        // Observe the new target, then prove agent admission still honors the hold.
        const capture = await source.observe();
        expect(await routes.dispatch('computer.input', { ...request, captureId: capture.captureId,
          operation: { kind: 'click', x: 1, y: 1 } }, { ...agentContext, bypassApprovals: true }))
          .toMatchObject({ status: 'failed', code: 'human_interrupted' });
        expect(await routes.dispatch('computer.control.handBack', request, human)).toMatchObject({ status: 'dispatched' });
        expect(await routes.dispatch('computer.control.status', request, human)).toMatchObject({ controller: 'idle' });
      } finally { await routes.dispose(); }
    });

  it.each([false, true])('binds the approval picture to its persisted capture when a newer media write fails (%s)', async failNextWrite => {
    const home = await mkdtemp(join(tmpdir(), 'computer-approval-capture-'));
    const homeDescriptor = Object.getOwnPropertyDescriptor(configuration, 'happyHomeDir')!;
    // The host's storage-root configuration and native subprocess are system boundaries.
    Object.defineProperty(configuration, 'happyHomeDir', { ...homeDescriptor, value: home });
    const registry = createMachineLiveStreamCaptureRegistry();
    const source = createComputerCaptureSource({ sessionId: 'session', target: cuaTarget, executablePath: '/managed/cua-driver' });
    registry.register({ sourceId: source.sourceId, streamFamily: 'screen', computer: source, adapter: source.adapter,
      capabilities: { v: 1, sourceId: source.sourceId, sourceKind: 'screen', supportedCodecs: ['image.frame.v1'], inputMode: 'shared', sidebands: [], health: { status: 'available' } } });
    let captureNumber = 0;
    native.call.mockImplementation(async ({ name }) => {
      if (name === 'list_windows') return { structuredContent: { windows: [{ pid: cuaTarget.pid, window_id: cuaTarget.windowId, title: 'Canary' }] } };
      if (name !== 'get_window_state') return { structuredContent: { x11: true, xsend_event: true } };
      const result = captureResult();
      return { ...result,
        content: [{ type: 'image', mimeType: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=' }],
        structuredContent: { ...result.structuredContent, capture_id: `capture-${++captureNumber}`, screenshot_width: 1, screenshot_height: 1 } };
    });
    const routes = createComputerRoutes({ machineId: 'machine', registry, executablePath: '/managed/cua-driver' });
    try {
      expect(await routes.dispatch('computer.capture', { machineId: 'machine' },
        { ...agentContext, authority: 'present_user' })).toMatchObject({ status: 'captured', captureId: 'capture-1' });
      if (failNextWrite) {
        // A file occupying the next capture's directory makes real persistence fail.
        const blocked = join(home, '.happier/uploads/artifacts/session/capture-2');
        await mkdir(dirname(blocked), { recursive: true });
        await writeFile(blocked, 'occupied');
        expect(await routes.dispatch('computer.query', { machineId: 'machine' },
          { ...agentContext, authority: 'present_user' })).toMatchObject({ status: 'queried', captureId: 'capture-2' });
      }
      const { executor, requests, decide } = policyExecutor(routes);
      const asked = await executor.execute('computer.input', { machineId: 'machine',
        captureId: failNextWrite ? 'capture-2' : 'capture-1', operation: { kind: 'click', x: 0, y: 0 } },
      { ...agentContext, surface: 'mcp' });
      expect(asked, JSON.stringify(asked)).toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
      expect(requests[0]).toMatchObject({ preview: { computerApprovalDisplay: {
        captureId: 'capture-1', captureMedia: { width: 1, height: 1,
          file: { path: expect.stringContaining('/capture-1/') } } } } });
      expect(await decide('reject')).toMatchObject({ ok: true, result: { status: 'rejected' } });
    } finally {
      await routes.dispose();
      Object.defineProperty(configuration, 'happyHomeDir', homeDescriptor);
      await rm(home, { recursive: true, force: true });
    }
  });
  it.each(['pick', 'approval'] as const)('takes the person’s %s of the window as consent for this Session’s agent, unless a saved Ask says otherwise', async how => {
    native.call.mockImplementation(async ({ name }) => name === 'list_windows'
      ? { structuredContent: { windows: [{ pid: cuaTarget.pid, window_id: cuaTarget.windowId, title: 'Fixture' }] } }
      : name === 'get_window_state' ? { ...captureResult(),
        content: [{ type: 'image', mimeType: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=' }],
        structuredContent: { ...captureResult().structuredContent, screenshot_width: 1, screenshot_height: 1 } }
        : { structuredContent: { x11: true, xsend_event: true } });
    const registry = createMachineLiveStreamCaptureRegistry();
    const routes = createComputerRoutes({ machineId: 'machine', registry, executablePath: '/managed/cua-driver', defaultDisplayId: ':73' });
    const request = { machineId: 'machine' };
    const choice = { ...request, target: cuaTarget, access: 'see' as const };
    const context = { ...agentContext, surface: 'mcp' as const };
    const { executor, requests, decide } = policyExecutor(routes);
    try {
      if (how === 'pick') {
        // A plugin's own selection isn't the person sharing the window with the agent.
        expect(await routes.dispatch('computer.target.select', choice, { ...agentContext, surface: 'plugin', authority: 'present_user' }))
          .toMatchObject({ consentGranted: false });
        expect(await routes.dispatch('computer.target.select', choice, { ...agentContext, surface: 'ui', authority: 'present_user' }))
          .toMatchObject({ consentGranted: true });
      } else {
        expect(await executor.execute('computer.target.select', choice, context))
          .toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
        expect(await decide('approve')).toMatchObject({ ok: true });
      }
      const asked = requests.length;
      expect(await executor.execute('computer.capture', request, context)).toMatchObject({ ok: true, result: { status: 'captured' } });
      expect(requests).toHaveLength(asked);
      const actionsSettings = ActionsSettingsV1Schema.parse({ v: 1, actions: { 'computer.capture': { approvalRequiredSurfaces: ['mcp'] } } });
      expect(await executor.execute('computer.capture', request, { ...context, actionsSettings }))
        .toMatchObject({ ok: true, result: { kind: 'approval_request_created' } });
    } finally { await routes.dispose(); }
  });
  it.each(['see', 'control'] as const)('replays an unchanged MCP clipboard Ask on its admitted Machine with %s access', async access => {
    const registry = createMachineLiveStreamCaptureRegistry();
    const source = createComputerCaptureSource({ sessionId: 'session', target: cuaTarget, access: access === 'see' ? 'see' : 'use', executablePath: '/managed/cua-driver' });
    registry.register({ sourceId: source.sourceId, streamFamily: 'screen', computer: source, adapter: source.adapter,
      capabilities: { v: 1, sourceId: source.sourceId, sourceKind: 'screen', supportedCodecs: ['image.frame.v1'], inputMode: 'shared', sidebands: [], health: { status: 'available' } } });
    const routes = createComputerRoutes({ machineId: 'machine', registry, executablePath: '/managed/cua-driver' });
    try {
      const controllersAtWrite: string[] = [];
      native.call.mockImplementation(async ({ name }) => {
        if (name === 'get_window_state') return captureResult();
        if (name === 'clipboard_write') {
          controllersAtWrite.push(source.status().controller);
          return { structuredContent: { supported: true, written_type: 'text' } };
        }
        return { structuredContent: { x11: true, xsend_event: true } };
      });
      await source.observe();
      native.tools.length = 0;
      let created!: () => void;
      const waiting = new Promise<void>(resolve => { created = resolve; });
      let approve!: () => void;
      const decision = new Promise<void>(resolve => { approve = resolve; });
      const { executor, requests } = policyExecutor(routes, { approvalsWaitForDecision: async ({ request }) => {
        created();
        await decision;
        return { decision: 'approve', request };
      } });
      const pending = executor.execute('computer.clipboard.write', { machineId: 'machine', text: 'COMPUTER-FIX-1107-canary' },
        { ...agentContext, surface: 'mcp' });
      await waiting;
      approve();
      const replay = await pending;
      // Successful clipboard results remain in live-only custody; approval
      // permits the native effect without disclosing its result to automation.
      expect(replay, JSON.stringify(replay)).toMatchObject(access === 'see'
        ? { ok: false, errorCode: 'computer_access_read_only' }
        : { ok: false, errorCode: 'approval_result_held' });
      expect(requests[0]).toMatchObject({ executionOriginV1: { target: { kind: 'machine', machineId: 'machine' } } });
      if (access === 'see') expect(native.tools).toEqual([]);
      else {
        expect(native.tools).toContainEqual({ name: 'clipboard_write', arguments: { text: 'COMPUTER-FIX-1107-canary' } });
        expect(controllersAtWrite).toEqual(['agent']);
        expect(source.status()).toMatchObject({ controller: 'idle', stopping: false, uncertain: false });
        expect(requests[0]).toMatchObject({ status: 'executed', execution: { ok: true } });
      }
    } finally {
      await routes.dispose();
    }
  });
  it.each(['agent', 'mcp'] as const)('executes private clipboard transfers on %s after the user waives default Ask', async surface => {
    const registry = createMachineLiveStreamCaptureRegistry();
    const source = createComputerCaptureSource({ sessionId: 'session', target: cuaTarget, executablePath: '/managed/cua-driver' });
    registry.register({ sourceId: source.sourceId, streamFamily: 'screen', computer: source, adapter: source.adapter,
      capabilities: { v: 1, sourceId: source.sourceId, sourceKind: 'screen', supportedCodecs: ['image.frame.v1'], inputMode: 'shared', sidebands: [], health: { status: 'available' } } });
    let text = 'private-fixture';
    // Native subprocess transport is the sole mocked effect boundary.
    native.call.mockImplementation(async ({ name, arguments: args }) => {
      if (name === 'clipboard_read') return { structuredContent: { supported: true, types: ['text/plain'], text } };
      if (name === 'clipboard_write') {
        text = args.text;
        return { structuredContent: { supported: true, written_type: 'text' } };
      }
      if (name === 'get_window_state') return captureResult();
      return { structuredContent: { x11: true, xsend_event: true } };
    });
    const routes = createComputerRoutes({ machineId: 'machine', registry, executablePath: '/managed/cua-driver' });
    const runtimeActionExecute = createDaemonRuntimeActionExecutor({ env: { NODE_ENV: 'test' },
      resolveRouteOwners: () => ({ computer: routes }), resolveServerFeaturesSnapshot: () => undefined });
    const executor = createActionExecutor({ runtimeActionExecute });
    const context = { ...agentContext, surface };
    try {
      for (const actionId of ['computer.clipboard.read', 'computer.clipboard.write'] as const) {
        const input = { machineId: 'machine', ...(actionId === 'computer.clipboard.write' ? { text: '' } : {}) };
        expect(await executor.execute(actionId, input, context)).toMatchObject({ ok: false, errorCode: 'approvals_not_supported' });
        expect(native.tools).toEqual([]);
      }
      const actionsSettings = ActionsSettingsV1Schema.parse({ v: 1, approvalWaivedSurfaces: {
        'computer.clipboard.read': [surface], 'computer.clipboard.write': [surface],
      } });
      expect(await executor.execute('computer.clipboard.read', { machineId: 'machine' }, { ...context, actionsSettings }))
        .toMatchObject({ ok: false, errorCode: 'computer_consent_required' });
      await source.observe();
      // A source's first admitted invocation grants its existing per-source consent.
      expect(await routes.dispatch('computer.clipboard.read', { machineId: 'machine' }, { ...context, bypassApprovals: true }))
        .toMatchObject({ ok: true, text });
      expect(await executor.execute('computer.clipboard.read', { machineId: 'machine' }, { ...context, actionsSettings }))
        .toMatchObject({ ok: true, result: { ok: true, text } });
      expect(source.status()).toMatchObject({ controller: 'idle' });
      expect(await executor.execute('computer.clipboard.write', { machineId: 'machine', text: '' }, { ...context, actionsSettings }))
        .toMatchObject({ ok: true, result: { ok: true } });
      expect(source.status()).toMatchObject({ controller: 'idle' });
      expect(text).toBe('');
      expect(await routes.dispatch('computer.clipboard.read', { machineId: 'machine' }, { ...context, defaultSessionId: 'other-session' }))
        .toMatchObject({ ok: false, errorCode: 'computer_target_not_open' });
    } finally { await routes.dispose(); }
  });
  it.each(['agent', 'mcp'] as const)('enforces selected-source clipboard consent and See access for %s while preserving human writes', async surface => {
    const registry = createMachineLiveStreamCaptureRegistry();
    const source = createComputerCaptureSource({ sessionId: 'session', target: cuaTarget, access: 'see', executablePath: '/managed/cua-driver' });
    registry.register({ sourceId: source.sourceId, streamFamily: 'screen', computer: source, adapter: source.adapter,
      capabilities: { v: 1, sourceId: source.sourceId, sourceKind: 'screen', supportedCodecs: ['image.frame.v1'], inputMode: 'shared', sidebands: [], health: { status: 'available' } } });
    native.call.mockImplementation(async ({ name }) => name === 'clipboard_read'
      ? { structuredContent: { supported: true, types: ['text/plain'], text: 'fixture' } }
      : name === 'get_window_state' ? captureResult()
        : name === 'clipboard_write' ? { structuredContent: { supported: true, written_type: 'text' } }
          : { structuredContent: { x11: true, xsend_event: true } });
    const routes = createComputerRoutes({ machineId: 'machine', registry, executablePath: '/managed/cua-driver' });
    const context = { ...agentContext, surface };
    try {
      expect(await routes.dispatch('computer.clipboard.read', { machineId: 'machine' }, context))
        .toMatchObject({ ok: false, errorCode: 'computer_consent_required' });
      expect(await routes.dispatch('computer.clipboard.write', { machineId: 'machine', text: 'fixture' }, { ...context, bypassApprovals: true }))
        .toMatchObject({ ok: false, code: 'computer_access_read_only' });
      expect(await routes.dispatch('computer.input', { machineId: 'machine', captureId: 'capture-1',
        operation: { kind: 'click', x: 1, y: 1 } }, { ...context, bypassApprovals: true }))
        .toMatchObject({ ok: false, errorCode: 'computer_access_read_only', error: expect.stringMatching(/allow control/i) });
      expect(native.tools).toEqual([]);
      await source.observe();
      expect(await routes.dispatch('computer.clipboard.read', { machineId: 'machine' }, { ...context, bypassApprovals: true }))
        .toMatchObject({ ok: true, text: 'fixture' });
      expect(source.consentGranted()).toBe(true);
      expect(await routes.dispatch('computer.clipboard.write', { machineId: 'machine', text: 'fixture' },
        { ...context, surface: 'ui', authority: 'present_user' }))
        .toMatchObject({ ok: true });
      expect(source.status()).toMatchObject({ controller: 'human' });
    } finally { await routes.dispose(); }
  });
  it('refuses unknown provider and input contracts before any native effect', async () => {
    const routes = createComputerRoutes({ machineId: 'machine', registry: createMachineLiveStreamCaptureRegistry() });
    const workBefore = [native.instances.length, processBoundary.calls.length];
    try {
      for (const request of [
        { machineId: 'machine', captureId: 'capture-1', operation: { kind: 'unsupported_future_kind' } },
        { machineId: 'machine', provider: 'future-provider', captureId: 'capture-1', operation: { kind: 'press', key: 'Return' } },
        { machineId: 'machine', provider: { id: 'cua' }, captureId: 'capture-1', operation: { kind: 'press', key: 'Return' } },
      ]) expect(await routes.dispatch('computer.input', request, agentContext)).toMatchObject({ ok: false, errorCode: 'invalid_parameters' });
      expect([native.instances.length, processBoundary.calls.length]).toEqual(workBefore);
    } finally { await routes.dispose(); }
  });

  it.skipIf(process.platform !== 'linux')('selects and queries both providers in one Session and refuses elements bound to the other provider', async () => {
    const agentTarget = { ...cuaTarget, windowId: 'atspi:1.42:/window/1' };
    const window = { id: agentTarget.windowId, pid: 42, title: 'Fixture', app_name: 'Fixture', bounds: { x: 20, y: 30, width: 200, height: 100 } };
    native.call.mockImplementation(async ({ name }) => name === 'list_windows' ? { structuredContent: { windows: [{ pid: 42, window_id: 123, title: 'Fixture' }] } }
      : name === 'get_screen_size' ? { structuredContent: { width: 800, height: 600, scale_factor: 1 } }
        : name === 'get_window_state' ? { ...captureResult(), structuredContent: { ...captureResult().structuredContent,
          elements: [{ element_index: 0, element_token: 's12345678:0', role: 'button' }] } }
          : name === 'check_permissions' ? { structuredContent: { x11: true, xsend_event: true } }
            : { structuredContent: { effect: 'unverifiable' } });
    processBoundary.calls.length = 0;
    processBoundary.spawn.mockImplementation((_path: string, args: string[]) => {
      processBoundary.calls.push(args);
      const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough(), stdin: new PassThrough(), kill: vi.fn(), exitCode: null });
      queueMicrotask(() => {
        const data = args.includes('list-windows') ? [window]
          : args.includes('list-displays') ? [{ id: '0', bounds: { x: 0, y: 0, width: 800, height: 600 }, is_primary: true, scale: 1 }]
            : args.includes('snapshot') ? { snapshot_id: 's1', window, complete: true, tree: { ref_id: '@s1:e1', role: 'button', name: 'Apply' } }
              : args.includes('screenshot') ? { data: png, format: 'png', width: 200, height: 100, scale_factor: 1 }
                : { disposition: { delivery: 'delivered_unverified', retry: 'unsafe' } };
        child.stdout.end(JSON.stringify({ version: '2.5', ok: true, data }));
        child.emit('close', 0, null);
      });
      return child;
    });
    const registry = createMachineLiveStreamCaptureRegistry();
    const routes = createComputerRoutes({ machineId: 'machine', executablePath: '/managed/provider', registry,
      resolveProviderSettings: () => ({ enabledProviders: ['cua', 'agent-desktop'], defaultProvider: 'cua' }) });
    const context = { ...agentContext, bypassApprovals: true };
    try {
      const cua = await routes.dispatch('computer.target.select', { machineId: 'machine', target: cuaTarget }, context);
      const agent = await routes.dispatch('computer.target.select', { machineId: 'machine', provider: 'agent-desktop', target: agentTarget }, context);
      expect(cua).toMatchObject({ provider: 'cua', selectedTarget: cuaTarget });
      expect(agent).toMatchObject({ provider: 'agent-desktop', selectedTarget: agentTarget });
      expect(registry.list()).toHaveLength(2);
      const cuaCapture = ComputerQueryResponseV1Schema.parse(await routes.dispatch('computer.query', { machineId: 'machine' }, context));
      const agentCapture = ComputerQueryResponseV1Schema.parse(await routes.dispatch('computer.query', { machineId: 'machine', provider: 'agent-desktop' }, context));
      expect(cuaCapture).toMatchObject({ provider: 'cua', status: 'queried', captureId: 'capture-1' });
      expect(agentCapture).toMatchObject({ provider: 'agent-desktop', status: 'queried', captureId: expect.any(String), accessibility: { nodes: [{ id: '@s1:e1' }] } });
      if (!('sourceId' in cuaCapture) || !('sourceId' in agentCapture) || !('captureId' in agentCapture)) throw new Error('Missing queried source identity');
      const workBefore = [native.tools.length, processBoundary.calls.length];
      expect(await routes.dispatch('computer.input', { machineId: 'machine', provider: 'cua', sourceId: agentCapture.sourceId,
        captureId: agentCapture.captureId, operation: { kind: 'element', elementId: '@s1:e1', action: 'click' } }, context))
        .toMatchObject({ ok: false, errorCode: 'computer_element_stale' });
      expect(await routes.dispatch('computer.input', { machineId: 'machine', provider: 'cua', sourceId: cuaCapture.sourceId,
        captureId: agentCapture.captureId, operation: { kind: 'element', elementId: '0', action: 'click' } }, context))
        .toMatchObject({ status: 'failed', code: 'computer_element_stale' });
      expect([native.tools.length, processBoundary.calls.length]).toEqual(workBefore);
      expect(await routes.dispatch('computer.input', { machineId: 'machine', sourceId: cuaCapture.sourceId,
        captureId: 'capture-1', operation: { kind: 'element', elementId: '0', action: 'click' } }, context))
        .toMatchObject({ status: 'dispatched', provider: 'cua' });
      expect(await routes.dispatch('computer.input', { machineId: 'machine', provider: 'agent-desktop', sourceId: agentCapture.sourceId,
        captureId: agentCapture.captureId, operation: { kind: 'element', elementId: '@s1:e1', action: 'click' } }, context))
        .toMatchObject({ status: 'dispatched', provider: 'agent-desktop' });
      expect(await routes.dispatch('computer.target.select', { machineId: 'machine', target: { ...cuaTarget, windowId: 999 } },
        { ...context, defaultSessionId: 'another-session' })).toMatchObject({ ok: false, errorCode: 'computer_target_in_use' });
    } finally { await routes.dispose(); }
  });

  it('keeps both provider selections in one Session and recovers each source after provider withdrawal', async () => {
    const registry = createMachineLiveStreamCaptureRegistry();
    const sources = (['cua', 'agent-desktop'] as const).map(provider => createComputerCaptureSource({ sessionId: 'session', provider,
      target: { kind: 'display', displayId: ':fixture' }, executablePath: '/managed/provider' }));
    for (const source of sources) registry.register({ sourceId: source.sourceId, streamFamily: 'screen', computer: source, adapter: source.adapter,
      capabilities: { v: 1, sourceId: source.sourceId, sourceKind: 'screen', supportedCodecs: ['image.frame.v1'], inputMode: 'shared', sidebands: [], health: { status: 'available' } } });
    const routes = createComputerRoutes({ machineId: 'machine', executablePath: '/managed/cua-driver', registry,
      resolveProviderSettings: () => ({ enabledProviders: ['cua'], defaultProvider: 'cua' }) });
    try {
      expect(await routes.dispatch('computer.control.interrupt', { machineId: 'machine', provider: 'agent-desktop', sourceId: sources[1].sourceId }, agentContext))
        .toMatchObject({ status: 'interrupted', provider: 'agent-desktop', sourceId: sources[1].sourceId });
      expect(await routes.dispatch('computer.target.close', { machineId: 'machine', sourceId: sources[1].sourceId }, agentContext))
        .toMatchObject({ status: 'dispatched', provider: 'agent-desktop' });
      expect(registry.list().map(entry => entry.sourceId)).toEqual([sources[0].sourceId]);
      expect(await routes.dispatch('computer.control.interrupt', { machineId: 'machine', sourceId: sources[0].sourceId }, agentContext))
        .toMatchObject({ status: 'interrupted', provider: 'cua' });
    } finally { await routes.dispose(); }
  });

  it('lets policy-admitted automation close its selected target without bypassing Session or Machine admission', async () => {
    const registry = createMachineLiveStreamCaptureRegistry();
    selectUnsupportedTarget(registry);
    const routes = createComputerRoutes({ machineId: 'machine', executablePath: '/managed/cua-driver', registry });
    try {
      const { executor, requests, effects, decide } = policyExecutor(routes);
      expect(await executor.execute('computer.target.close', { machineId: 'machine' }, agentContext))
        .toMatchObject({ ok: true, result: { kind: 'approval_request_created', artifactId: 'computer-approval' } });
      expect(requests).toMatchObject([{ actionId: 'computer.target.close' }]);
      expect(registry.list()).toHaveLength(1);
      expect(effects).toEqual([]);
      expect(await decide('approve')).toMatchObject({ ok: true, result: { status: 'executed' } });
      expect(effects).toEqual(['computer.target.close']);
      expect(registry.list()).toHaveLength(0);
      selectUnsupportedTarget(registry);
      expect(await routes.dispatch('computer.target.close', { machineId: 'other' },
        { authority: 'account_automation', defaultSessionId: 'session' }))
        .toMatchObject({ ok: false, errorCode: 'computer_machine_mismatch' });
      expect(await routes.dispatch('computer.target.close', { machineId: 'machine' },
        { authority: 'account_automation' })).toMatchObject({ ok: false, errorCode: 'computer_session_required' });
      expect(registry.list()).toHaveLength(1);
      expect(await executor.execute('computer.target.close', { machineId: 'machine' }, {
        ...agentContext, actionsSettings: ActionsSettingsV1Schema.parse({ v: 1,
          approvalWaivedSurfaces: { 'computer.target.close': ['agent'] } }),
      })).toMatchObject({ ok: true, result: { status: 'dispatched' } });
      expect(registry.list()).toHaveLength(0);
    } finally { await routes.dispose(); }
  });
  it('refuses an old approved source after selection was revoked or replaced', async () => {
    const registry = createMachineLiveStreamCaptureRegistry();
    selectUnsupportedTarget(registry);
    const routes = createComputerRoutes({ machineId: 'machine', executablePath: '/managed/cua-driver', registry });
    expect(await routes.dispatch('computer.capture', { machineId: 'machine', sourceId: 'old-approved-source' },
      { authority: 'account_automation', defaultSessionId: 'session', bypassApprovals: true }))
      .toMatchObject({ ok: false, errorCode: 'computer_target_selection_changed' });
    await routes.dispose();
  });
  it('refuses agent window enumeration before starting any native process', async () => {
    const routes = createComputerRoutes({ machineId: 'machine', executablePath: '/managed/cua-driver', registry: createMachineLiveStreamCaptureRegistry() });
    const { executor, requests, effects, decide } = policyExecutor(routes);
    expect(await executor.execute('computer.targets.list', { machineId: 'machine', displayId: ':73' }, agentContext))
      .toMatchObject({ ok: true, result: { kind: 'approval_request_created', artifactId: 'computer-approval' } });
    expect(requests).toMatchObject([{ actionId: 'computer.targets.list', status: 'open' }]);
    expect(effects).toEqual([]);
    expect(await decide('reject')).toMatchObject({ ok: true, result: { status: 'rejected' } });
    expect(effects).toEqual([]);
    await routes.dispose();
  });

  it('keeps a headless selection read passive and explains missing picker prerequisites', async () => {
    // Missing optional OS packages settle with the recipe remedy; discovery never installs them.
    vi.stubEnv('PATH', '');
    vi.stubEnv('WAYLAND_DISPLAY', '');
    const headless = createComputerRoutes({ machineId: 'machine', executablePath: '/managed/cua-driver', registry: createMachineLiveStreamCaptureRegistry() });
    const spawnsBeforeRead = processBoundary.spawn.mock.calls.length;
    expect(await headless.dispatch('computer.target.get', { machineId: 'machine' },
      { authority: 'present_user', defaultSessionId: 'session' }))
      .toMatchObject({ consentGranted: false, approvalDisplay: { requiresTargetSelection: true } });
    expect(processBoundary.spawn.mock.calls.length - spawnsBeforeRead).toBe(0);
    expect(await headless.dispatch('computer.targets.list', { machineId: 'machine' },
      { authority: 'present_user', defaultSessionId: 'session' }))
      .toMatchObject({ ok: false, errorCode: 'computer_display_unavailable', error: expect.stringContaining('virtual-display') });
    await headless.dispose();
    vi.unstubAllEnvs();
  });
  it('retains the unsupported desktop refusal for the picker', async () => {
    // An unsupported desktop is a typed refusal the picker can explain, never a thrown RPC.
    const unsupported = createComputerRoutes({ machineId: 'machine', executablePath: '/managed/cua-driver', defaultDisplayId: 'not-an-x11-display',
      registry: createMachineLiveStreamCaptureRegistry() });
    expect(await unsupported.dispatch('computer.target.get', { machineId: 'machine' },
      { authority: 'present_user', defaultSessionId: 'session' }))
      .toMatchObject({ consentGranted: false, approvalDisplay: { requiresTargetSelection: true } });
    expect(await unsupported.dispatch('computer.targets.list', { machineId: 'machine' },
      { authority: 'present_user', defaultSessionId: 'session' }))
      .toEqual({ ok: false, errorCode: 'target_unsupported', error: 'target_unsupported',
        failureCause: { phase: 'computer.targets.list', errorClass: 'Error', errorCode: null, httpStatus: null } });
    await unsupported.dispose();
  });

  it('requires a user-selected target instead of accepting an agent-chosen native identity', async () => {
    const registry = createMachineLiveStreamCaptureRegistry();
    const routes = createComputerRoutes({ machineId: 'machine', executablePath: '/managed/cua-driver', registry });
    expect(await routes.dispatch('computer.capture', { machineId: 'machine',
      target: { kind: 'window', displayId: ':73', pid: 42, windowId: 7 } },
      { authority: 'account_automation', defaultSessionId: 'session' }))
      .toMatchObject({ status: 'target_selection_required', approvalDisplay: { requiresTargetSelection: true } });
    expect(registry.list()).toHaveLength(0);
    await routes.dispose();
  });

  it('rejects an unbound Session and a different machine before native disclosure', async () => {
    const routes = createComputerRoutes({ machineId: 'machine', executablePath: '/managed/cua-driver', registry: createMachineLiveStreamCaptureRegistry() });
    const target = { kind: 'window', displayId: ':fixture', pid: 42, windowId: 7 };
    expect(await routes.dispatch('computer.capture', { machineId: 'machine', target }, { authority: 'account_automation' })).toMatchObject({ ok: false, errorCode: 'computer_session_required' });
    expect(await routes.dispatch('computer.capture', { machineId: 'other', target }, { authority: 'account_automation', defaultSessionId: 'session' })).toMatchObject({ ok: false, errorCode: 'computer_machine_mismatch' });
    const { executor, requests, effects, decide } = policyExecutor(routes);
    expect(await executor.execute('computer.control.interrupt', { machineId: 'machine' }, agentContext))
      .toMatchObject({ ok: true, result: { kind: 'approval_request_created', artifactId: 'computer-approval' } });
    expect(requests).toMatchObject([{ actionId: 'computer.control.interrupt', status: 'open' }]);
    expect(effects).toEqual([]);
    expect(await decide('reject')).toMatchObject({ ok: true, result: { status: 'rejected' } });
    expect(effects).toEqual([]);
    await routes.dispose();
  });
  it.each(['see', 'use'] as const)('binds standalone Voice with %s access to the admitted person and exact share', async access => {
    native.call.mockImplementation(async ({ name }) => {
      if (name === 'list_windows') return { structuredContent: { windows: [{ pid: cuaTarget.pid, window_id: cuaTarget.windowId, title: 'Fixture' },
        { pid: cuaTarget.pid, window_id: 77, title: 'Session window' }] } };
      if (name === 'get_window_state') return captureResult();
      if (name === 'check_permissions') return { structuredContent: { x11: true, xsend_event: true } };
      return { structuredContent: { effect: 'unverifiable' } };
    });
    const registry = createMachineLiveStreamCaptureRegistry();
    const routes = createComputerRoutes({ machineId: 'machine', registry, executablePath: '/managed/cua-driver', defaultDisplayId: ':73',
      requesterHost: { custodianAccountId: 'owner', installationId: 'installation',
        readHomeServerIdentityId: async () => 'home', prepareNativeOperation: async () => { throw new Error('Unneeded'); } } });
    const machineAdmission = { actorAccountId: 'requester', custodianAccountId: 'owner', role: 'manage' as const,
      machineId: 'machine', installationId: 'installation', encryptionMode: 'plain' as const };
    const human = { authority: 'present_user' as const, machineAdmission };
    const voice = { ...human, authority: 'account_automation' as const, surface: 'voice' as const };
    const other = { ...voice, machineAdmission: { ...machineAdmission, actorAccountId: 'another-manager' } };
    const request = { machineId: 'machine' };
    try {
      expect(await routes.dispatch('computer.target.select', { ...request, target: cuaTarget, access }, human))
        .toMatchObject({ selectedTarget: cuaTarget, access });
      const sourceId = registry.list()[0]!.sourceId;
      const share = { ...request, sourceId };
      const view = { streamFamily: 'screen', sourceId };
      expect(await routes.admitSourceViewing(view, human)).toMatchObject({ ok: true });
      expect(ComputerCaptureResponseV1Schema.parse(await routes.dispatch('computer.capture', share, human)))
        .toMatchObject({ status: 'captured', sourceId });
      const nativeCalls = native.tools.length;
      expect(await routes.dispatch('computer.capture', share, voice)).toMatchObject({ errorCode: 'computer_consent_required' });
      expect(await routes.dispatch('computer.capture', request, { ...voice, bypassApprovals: true }))
        .toMatchObject({ errorCode: 'computer_target_selection_required' });
      expect(await routes.dispatch('computer.capture', share, { ...other, bypassApprovals: true }))
        .toMatchObject({ errorCode: 'computer_target_not_open' });
      expect(await routes.admitSourceViewing(view, other)).toEqual({ ok: false, reasonCode: 'capture_source_denied' });
      expect(await routes.dispatch('computer.target.select', { ...request, target: cuaTarget }, voice))
        .toMatchObject({ errorCode: 'present_user_required' });
      expect(await routes.dispatch('computer.target.get', request, voice))
        .toMatchObject({ errorCode: 'present_user_required' });
      expect(native.tools).toHaveLength(nativeCalls);
      expect(await routes.dispatch('computer.target.select', { ...request, target: { ...cuaTarget, windowId: 77 }, agentConsent: true },
        { authority: 'account_automation', bypassApprovals: true, defaultSessionId: 'session' })).toMatchObject({ consentGranted: false });
      expect(await routes.dispatch('computer.target.select', { ...request, target: cuaTarget, access, agentConsent: true }, human))
        .toMatchObject({ sourceId, access, consentGranted: true });
      const { executor } = policyExecutor(routes);
      const mounted = { ...voice, voiceActionTransport: 'mounted_client',
        externalActionTarget: { kind: 'machine', machineId: 'machine' } } as const;
      const capture = await executor.execute('computer.capture', share, mounted);
      expect(capture).toMatchObject({ ok: true, result: { status: 'captured', sourceId } });
      if (!capture.ok) throw new Error('Expected a captured picture');
      const observation = ComputerCaptureResponseV1Schema.parse(capture.result);
      if (observation.status !== 'captured') throw new Error('Expected a captured picture');
      expect(await executor.execute('computer.target.get', request, mounted)).toMatchObject({
        ok: false, errorCode: 'action_disabled', details: { reason: 'unsupported_surface' },
      });
      expect(await executor.execute('computer.input', { ...share, captureId: observation.captureId,
        operation: { kind: 'click', x: 1, y: 1 } }, mounted))
        .toMatchObject({ ok: true, result: access === 'see'
          ? { status: 'failed', code: 'computer_access_read_only' } : { status: 'dispatched' } });
      await routes.dispatch('computer.target.close', share, human);
      expect(await routes.dispatch('computer.capture', share, { ...voice, bypassApprovals: true }))
        .toMatchObject({ errorCode: 'computer_target_not_open' });
    } finally { await routes.dispose(); }
  });
  it('resolves the native route owner at dispatch without unrelated feature refresh', async () => {
    const routes = createComputerRoutes({ machineId: 'machine', executablePath: '/managed/cua-driver', registry: createMachineLiveStreamCaptureRegistry() });
    const execute = createDaemonRuntimeActionExecutor({ env: { NODE_ENV: 'test' }, resolveRouteOwners: () => ({ computer: routes }), resolveServerFeaturesSnapshot: () => undefined });
    expect(await execute({ actionId: 'computer.capture', input: { machineId: 'machine', target: { kind: 'window', displayId: ':fixture', pid: 42, windowId: 7 } }, context: { authority: 'account_automation' } })).toMatchObject({ ok: false, errorCode: 'computer_session_required' });
    await routes.dispose();
  });
  it('does not publish a failed native target as an available stream source', async () => {
    const registry = createMachineLiveStreamCaptureRegistry();
    selectUnsupportedTarget(registry);
    const routes = createComputerRoutes({ machineId: 'machine', executablePath: '/managed/cua-driver', registry });
    const result = await routes.dispatch('computer.capture', { machineId: 'machine',
      target: { kind: 'window', displayId: ':not-an-x11-display', pid: 42, windowId: 7 } },
    { authority: 'account_automation', defaultSessionId: 'session', bypassApprovals: true });
    expect(result).toMatchObject({ ok: false, errorCode: 'target_unsupported' });
    expect(registry.list()[0]?.computer?.captureMedia()).toBeUndefined();
    await routes.dispose();
  });
  it('retains the native cause through capture and public Action settlement', async () => {
    const actionId = 'computer.capture';
    const registry = createMachineLiveStreamCaptureRegistry();
    selectUnsupportedTarget(registry);
    const routes = createComputerRoutes({ machineId: 'machine', executablePath: '/managed/cua-driver', registry });
    const execute = createDaemonRuntimeActionExecutor({ env: { NODE_ENV: 'test' }, resolveRouteOwners: () => ({ computer: routes }), resolveServerFeaturesSnapshot: () => undefined });
    const result = await execute({ actionId, input: { machineId: 'machine',
      target: { kind: 'window', displayId: ':not-an-x11-display', pid: 42, windowId: 7 } },
    context: { authority: 'account_automation', defaultSessionId: 'session', bypassApprovals: true } });
    if (!isActionExecuteFailure(result)) throw new Error('Expected the native operation refusal');
    expect(settleActionOutput(actionId, result, 'native-request')).toMatchObject({
      ok: false, errorCode: 'target_unsupported', requestId: 'native-request',
      failureCause: { phase: actionId, errorClass: 'Error', errorCode: null, httpStatus: null },
    });
    expect(registry.list()[0]?.computer?.captureMedia()).toBeUndefined();
    await routes.dispose();
  });
});
