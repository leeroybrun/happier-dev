import { describe, expect, it, vi } from 'vitest';
import { materializeActionRequestAttributionV1 } from '@happier-dev/protocol/actions/actionRequestAttributionV1';

import { buildExecutionRunProfileCatalog } from '@/agent/executionRuns/profiles/intentRegistry';
import type { ExecutionRunHostRuntime, ExecutionRunHostRuntimeEvent } from '@/agent/runtime/bridges/executionRun/executionRunHostRuntime';
import {
  createTestExecutionRunHostRuntime,
  type TestExecutionRunHostRuntimeActions,
} from '@/agent/runtime/bridges/executionRun/testkit/runtime';
import type { ExecutionRunState } from '@/agent/runtime/bridges/executionRun/executionRunTypes';
import { sendBackendLongLivedRun } from '@/agent/runtime/bridges/executionRun/send/backendLongLivedPrompt';
import type { ExecutionRunBackendController } from '@/agent/executionRuns/controllers/types';
import { failureSignal } from '@/agent/executionRuns/controllers/failureSignal';
import { createExecutionRunCodedError } from '@/agent/runtime/bridges/executionRun/errors';
import { createExactTurnUsageAccumulator } from '@/usage/exactTurnUsage';
import { createRuntimeTurnFailureAlreadySurfacedError } from '@happier-dev/agent-session-host/runtimeTurnOperations';
import { settleExecutionRunController } from '../settleExecutionRunController';
import { projectExecutionRunPublicState } from '../publicState';
import { observeWorkflowDetachedExecutionRunInput } from '@/daemon/workflows/stepExecution';
import { createNativeAgentExecutionRunHostRuntime } from '../nativeAgentExecutionRun';
import { createUnavailablePluginServices } from '@/plugins/runtime/invocation/services/unavailable';
import type { AgentConversationOpener } from '@happier-dev/plugin-sdk/agents/runtime';
import { createOpenCodeAgentRuntime } from '../../../../../../../../packages/plugins/opencode/src/agent/runtime/nativeRuntime';
import { managedServiceHandle, withUnsetAccountSettings } from '../../../../../../../../packages/plugins/opencode/src/agent/runtime/server/assembly.managedServices.testkit';

function createResumableBackendHarness(): Readonly<{
  runtime: ExecutionRunHostRuntime;
  setSendPrompt: (
    sendPrompt: (runtimeId: string, prompt: string, actions: TestExecutionRunHostRuntimeActions) => Promise<void> | void,
  ) => void;
}> {
  let sendPromptImpl: (runtimeId: string, prompt: string, actions: TestExecutionRunHostRuntimeActions) => Promise<void> | void = () => undefined;
  const harness = createTestExecutionRunHostRuntime({
    async provisionRuntime(opts) {
      return { runtimeId: opts?.resumeRuntimeId ? 'child_runtime_loaded' : 'child_runtime_started' };
    },
    sendPrompt: async (runtimeId, prompt, actions) => {
      await sendPromptImpl(runtimeId, prompt, actions);
    },
  });

  return {
    runtime: harness.runtime,
    setSendPrompt(next) {
      sendPromptImpl = next;
    },
  };
}

function createLongLivedResumableRun(overrides?: Partial<ExecutionRunState>): ExecutionRunState {
  return {
    runId: 'run_1',
    callId: 'call_1',
    sidechainId: 'sidechain_1',
    sessionId: 'parent_session_1',
    depth: 0,
    intent: 'delegate',
    backendTarget: { kind: 'builtInAgent', agentId: 'acme.runtime.backend' as never },
    backendId: 'acme.runtime.backend',
    instructions: '',
    permissionMode: 'read_only',
    retentionPolicy: 'resumable',
    runClass: 'long_lived',
    ioMode: 'request_response',
    status: 'cancelled',
    startedAtMs: 1_700_000_000_000,
    resumeHandle: {
      kind: 'provider_session.v1',
      backendTarget: { kind: 'backend', backendId: 'acme.runtime.backend', sourceKind: 'built_in' },
      providerSessionId: 'vendor_session_1',
    },
    ...(overrides ?? {}),
  };
}

describe('sendBackendLongLivedRun (resume)', () => {
  it.each(['matching', 'other'] as const)('settles detached continuation activity with a %s input claim', async (claim) => {
    let finishTurn!: () => void;
    const completed = new Promise<void>(resolve => { finishTurn = resolve; });
    const { runtime } = createTestExecutionRunHostRuntime({
      deliverInput: async () => ({ status: 'admitted' }),
      waitForTurnCompletion: async () => await completed,
    });
    const run = createLongLivedResumableRun({ sessionId: null, status: 'running' });
    const controller: ExecutionRunBackendController = {
      kind: 'backend', controllerOccurrenceId: 'detached-continuation', backend: runtime, backendSupportsResume: true,
      runtimeId: 'native', buffer: '', sidechainStreamBuffer: '', sidechainStreamKey: '', streamWriter: null,
      cancelled: false, turnCount: 1, turnEpoch: 1, turnInFlight: false, turnCancelReason: null, turnCancelEpoch: null,
      admittedLiveInterventions: [], admittedLiveInterventionsSignal: null, lastMarkerWriteAtMs: 0,
      pendingHostBarrier: Promise.resolve(), terminalPromise: Promise.resolve(), resolveTerminal: () => {},
      // The profile publisher retains this exact input across continuation preparation/admission.
      pendingHostInput: claim === 'matching' ? 'walkthrough-input' : 'another-input',
    };
    const runs = new Map([[run.runId, run]]);
    try {
      await expect(sendBackendLongLivedRun({ runId: run.runId,
        params: { message: 'Continue', localInputId: 'walkthrough-input' }, runs,
        controllers: new Map([[run.runId, controller]]), budgetRegistry: null,
        createRuntime: () => runtime, maxTurns: null, getNowMs: () => 9_000, finishRun: async () => {},
        sendAcp: async () => {}, parentProvider: 'codex', streamedTranscriptSession: null, writeActivityMarker: async () => {},
      })).resolves.toEqual({ ok: true });
      expect(projectExecutionRunPublicState(runs.get(run.runId)!, controller)).toMatchObject({
        status: 'running', runClass: 'long_lived', turnInFlight: true,
      });
      finishTurn();
      await vi.waitFor(() => expect(controller.lastInputTurn).toMatchObject({ state: 'completed' }));
      expect(projectExecutionRunPublicState(runs.get(run.runId)!, controller)).toMatchObject({
        status: 'running', runClass: 'long_lived', turnInFlight: claim !== 'matching', lifecycle: { state: 'current' },
      });
      expect(controller.pendingHostInput).toBe(claim === 'matching' ? undefined : 'another-input');
    } finally {
      finishTurn();
      await runtime.dispose();
    }
  });

  it('resumes a terminal Run through a new occurrence while the previous controller is settling', async () => {
    let releaseMarker!: () => void;
    const terminalMarker = new Promise<void>((resolve) => { releaseMarker = resolve; });
    const oldInputs: string[] = [];
    const { runtime: oldRuntime } = createTestExecutionRunHostRuntime({
      sendPrompt: (_id, prompt) => { oldInputs.push(prompt); },
    });
    let resolveTerminal!: () => void;
    const terminalPromise = new Promise<void>((resolve) => { resolveTerminal = resolve; });
    const run = createLongLivedResumableRun({ status: 'succeeded' });
    const oldController: ExecutionRunBackendController = {
      kind: 'backend', controllerOccurrenceId: 'terminal-occurrence', backend: oldRuntime,
      backendSupportsResume: true, runtimeId: 'old-runtime', buffer: '', sidechainStreamBuffer: '',
      sidechainStreamKey: '', streamWriter: null, cancelled: false, turnCount: 1, turnEpoch: 1,
      turnInFlight: false, turnCancelReason: null, turnCancelEpoch: null,
      admittedLiveInterventions: [], admittedLiveInterventionsSignal: null, lastMarkerWriteAtMs: 0,
      failureSignal: failureSignal(), pendingHostBarrier: Promise.resolve(),
      terminalMarkerWritePromise: terminalMarker, terminalPromise, resolveTerminal,
    };
    const controllers = new Map([[run.runId, oldController]]);
    const settling = settleExecutionRunController({ runId: run.runId, controller: oldController, controllers });
    const newInputs: string[] = [];
    const { runtime } = createTestExecutionRunHostRuntime({
      runtimeId: 'resumed-runtime', sendPrompt: (_id, prompt) => { newInputs.push(prompt); },
    });
    const runs = new Map([[run.runId, run]]);
    try {
      const sending = sendBackendLongLivedRun({
        runId: run.runId, params: { message: 'Continue', resume: true }, runs, controllers,
        budgetRegistry: null, createRuntime: () => runtime, maxTurns: null, getNowMs: () => 123,
        finishRun: async () => {}, sendAcp: async () => {}, parentProvider: 'codex',
        streamedTranscriptSession: null, writeActivityMarker: async () => {},
      });
      // The native occurrence cannot be replaced before its terminal marker settles.
      await Promise.resolve();
      expect(oldInputs).toEqual([]);
      expect(newInputs).toEqual([]);
      releaseMarker();
      await expect(sending).resolves.toEqual({ ok: true });
      expect(newInputs).toEqual(['Continue']);
      expect(oldInputs).toEqual([]);
      expect(runs.get(run.runId)?.status).toBe('running');
      const resumedController = controllers.get(run.runId);
      expect(resumedController).not.toBe(oldController);
      await settling;
      expect(controllers.get(run.runId)).toBe(resumedController);
    } finally {
      releaseMarker();
      await settling;
      await runtime.dispose();
    }
  });

  it('admits a new public retained input with its own Run ceiling instead of reusing an opener authority', async () => {
    const deliverInput = vi.fn<ExecutionRunHostRuntime['deliverInput']>(async () => ({ status: 'admitted' as const }));
    const { runtime } = createTestExecutionRunHostRuntime({ deliverInput });
    const run = createLongLivedResumableRun({ sessionId: null });
    await expect(sendBackendLongLivedRun({ runId: run.runId, params: { message: 'Read the workspace', resume: true },
      runs: new Map([[run.runId, run]]), controllers: new Map(), budgetRegistry: null, createRuntime: () => runtime,
      maxTurns: null, getNowMs: () => 123, finishRun: async () => {}, sendAcp: async () => {}, parentProvider: 'codex',
      streamedTranscriptSession: null, writeActivityMarker: async () => {},
    })).resolves.toEqual({ ok: true });
    expect(deliverInput.mock.calls[0]?.[2]).toMatchObject({
      causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'read-only' },
    });
  });

  it.each(['initial', 'retained'])('projects native acceptance of a detached %s Workflow input before acknowledging send', async (inputKind) => {
    type RuntimeEvent = Parameters<NonNullable<ExecutionRunHostRuntime['subscribeRuntimeEvents']>>[0] extends (event: infer E) => void ? E : never;
    const listeners = new Set<(event: RuntimeEvent) => void>();
    const observations: unknown[] = [];
    const sink = { commit: async (observation: unknown) => { observations.push(observation); } };
    const { runtime: baseRuntime } = createTestExecutionRunHostRuntime({
      deliverInput: async (_id, _input, meta) => {
        for (const listener of listeners) listener({ kind: 'input-accepted', sessionId: 'native', sequence: 1,
          emittedAtMs: 2_000, inputIds: [meta!.localId!], delivery: { kind: 'newTurn', turnId: 'native-turn' } });
        return { status: 'admitted' };
      },
      waitForTurnCompletion: async () => await new Promise<void>(() => {}),
    });
    const runtime: ExecutionRunHostRuntime = { ...baseRuntime,
      subscribeRuntimeEvents: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; } };
    const run = createLongLivedResumableRun({ sessionId: null, status: 'running' });
    const localInputId = `workflow-${inputKind}`;
    const controller: ExecutionRunBackendController = {
      kind: 'backend', controllerOccurrenceId: 'detached-acceptance', backend: runtime, backendSupportsResume: true,
      runtimeId: 'native', buffer: '', sidechainStreamBuffer: '', sidechainStreamKey: '', streamWriter: null,
      cancelled: false, turnCount: 0, turnEpoch: 0, turnInFlight: false, turnCancelReason: null, turnCancelEpoch: null,
      admittedLiveInterventions: [], admittedLiveInterventionsSignal: null, lastMarkerWriteAtMs: 0,
      pendingHostBarrier: Promise.resolve(), terminalPromise: Promise.resolve(), resolveTerminal: () => {},
      ...(inputKind === 'initial' ? { workflowObservation: { localInputId, sink, usage: createExactTurnUsageAccumulator() } } : {}),
    };
    await expect(sendBackendLongLivedRun({ runId: run.runId,
      params: { message: 'Generate', localInputId, ...(inputKind === 'retained' ? { workflowObservationSink: sink } : {}) },
      runs: new Map([[run.runId, run]]), controllers: new Map([[run.runId, controller]]), budgetRegistry: null,
      createRuntime: () => runtime, maxTurns: null, getNowMs: () => 9_000, finishRun: async () => {},
      sendAcp: async () => {}, parentProvider: 'codex', streamedTranscriptSession: null, writeActivityMarker: async () => {},
    })).resolves.toEqual({ ok: true });
    expect(observations).toEqual([{ kind: 'input_accepted', runId: run.runId, localInputId, acceptedAtMs: 2_000 }]);
    // A prior turn's listener may still be settling when the next binding appears.
    controller.workflowObservation = { localInputId: 'next-input', sink, usage: createExactTurnUsageAccumulator() };
    for (const listener of listeners) listener({ kind: 'input-accepted', sessionId: 'native', sequence: 2,
      emittedAtMs: 3_000, inputIds: ['next-input'], delivery: { kind: 'newTurn', turnId: 'next-turn' } });
    await controller.pendingHostBarrier;
    expect(observations).toHaveLength(1);
    await runtime.dispose();
    expect(listeners.size).toBe(0);
  });

  it.each(['interaction_capacity', 'usage_limit'] as const)('preserves a typed %s failure in the Run terminal witness', async kind => {
    const errorCode = kind === 'interaction_capacity' ? 'workflow_interaction_capacity_exceeded' : 'provider_usage_exhausted';
    const completionError = kind === 'interaction_capacity' ? Object.assign(
      createExecutionRunCodedError(
        'workflow_interaction_capacity_exceeded',
        'Workflow interaction exceeds durable capacity',
      ),
      { code: 'workflow_interaction_capacity_exceeded', recoverable: true as const },
    ) : createRuntimeTurnFailureAlreadySurfacedError({ message: 'Usage limit reached', event: {
      kind: 'turn-failed', sessionId: 'native', sequence: 3, emittedAtMs: 100, turnId: 'native-turn',
      diagnostic: { code: errorCode, severity: 'error', details: { runtimeAuthClassification: {
        kind: 'usage_limit', serviceId: 'openai-codex', source: 'structured_provider_error', resetsAtMs: 42_000,
      } } },
    } });
    const { runtime } = createTestExecutionRunHostRuntime({
      deliverInput: async () => ({ status: 'admitted' as const }),
      waitForTurnCompletion: async () => { throw completionError; },
    });
    const run = createLongLivedResumableRun({ status: 'running' });
    const runs = new Map([[run.runId, run]]);
    let resolveFinish!: () => void;
    const finishPending = new Promise<void>(resolve => { resolveFinish = resolve; });
    const finishRun = vi.fn(async (_runId: string, _next: unknown) => await finishPending);
    const controller: ExecutionRunBackendController = {
      kind: 'backend', controllerOccurrenceId: 'long-lived-capacity', backend: runtime, backendSupportsResume: true,
      runtimeId: 'child_runtime_active', buffer: '', sidechainStreamBuffer: '', sidechainStreamKey: '',
      streamWriter: null, cancelled: false, turnCount: 0, turnEpoch: 0, turnInFlight: false,
      turnCancelReason: null, turnCancelEpoch: null, admittedLiveInterventions: [], admittedLiveInterventionsSignal: null,
      lastMarkerWriteAtMs: 0, failureSignal: failureSignal(), pendingHostBarrier: Promise.resolve(),
      terminalPromise: new Promise<void>(() => {}), resolveTerminal: () => undefined,
    };
    const failedTurnBusyStates: boolean[] = [];
    try {
      await expect(sendBackendLongLivedRun({
        runId: run.runId,
        params: { message: 'Continue', localInputId: 'workflow-input-1' },
        runs,
        controllers: new Map([[run.runId, controller]]),
        budgetRegistry: null,
        createRuntime: () => runtime,
        maxTurns: null,
        getNowMs: () => 123,
        finishRun,
        sendAcp: async () => {},
        parentProvider: 'codex',
        streamedTranscriptSession: null,
        writeActivityMarker: async () => undefined,
        onPublicStateUpdated: () => {
          if (controller.lastInputTurn?.state === 'failed') failedTurnBusyStates.push(controller.turnInFlight);
        },
      })).resolves.toEqual({ ok: true });
      await vi.waitFor(() => expect(finishRun).toHaveBeenCalledOnce());
      expect(finishRun.mock.calls[0]?.[1]).toMatchObject({
        status: 'failed',
        error: { code: errorCode, ...(kind === 'usage_limit' ? {
          runtimeIssueV1: { source: 'usage_limit', usageLimit: { resetAtMs: 42_000 } },
        } : {}) },
      });
      expect(controller.currentInputTurn).toBeUndefined();
      expect(controller.lastInputTurn).toMatchObject({ inputIds: ['workflow-input-1'], state: 'failed' });
      expect(controller.turnInFlight).toBe(false);
      expect(failedTurnBusyStates).toContain(false);
      expect(failedTurnBusyStates).not.toContain(true);
      expect(runs.get(run.runId)?.error).toMatchObject({ code: errorCode,
        ...(kind === 'usage_limit' ? { runtimeIssueV1: { usageLimit: { resetAtMs: 42_000 } } } : {}) });
    } finally { resolveFinish(); }
  });

  it.each(['accepted', 'unknown'] as const)('delivers an immediate follow-up once the retained initial Pending admission is %s', async (outcome) => {
    const deliveryOrder: string[] = [];
    let resolveInitialAdmission!: (value: 'accepted' | 'unknown') => void;
    const initialPendingInputAdmission = new Promise<'accepted' | 'unknown'>((resolve) => {
      resolveInitialAdmission = resolve;
    });
    const deliverInput = vi.fn(async () => {
      deliveryOrder.push('follow-up');
      return { status: 'admitted' as const };
    });
    const { runtime } = createTestExecutionRunHostRuntime({
      deliverInput,
      waitForTurnCompletion: async () => undefined,
    });
    const note = outcome === 'unknown'
      ? { code: 'execution_run_initial_input_outcome_unknown', message: 'The first message was not confirmed' } : undefined;
    const run = { ...createLongLivedResumableRun({ status: 'running' }), ...(note ? { error: note } : {}) };
    const runs = new Map([[run.runId, run]]);
    const controller: ExecutionRunBackendController = {
      kind: 'backend', controllerOccurrenceId: 'long-lived-controller-1', backend: runtime, backendSupportsResume: true,
      runtimeId: 'child_runtime_active', buffer: '', sidechainStreamBuffer: '', sidechainStreamKey: '',
      streamWriter: null, cancelled: false, turnCount: 0, turnEpoch: 0, turnInFlight: false,
      turnCancelReason: null, turnCancelEpoch: null, admittedLiveInterventions: [], admittedLiveInterventionsSignal: null,
      lastMarkerWriteAtMs: 0, failureSignal: failureSignal(), pendingHostBarrier: Promise.resolve(),
      initialPendingInputAdmission,
      terminalPromise: new Promise<void>(() => {}), resolveTerminal: () => {},
    };
    const controllers = new Map([[run.runId, controller]]);

    const sending = sendBackendLongLivedRun({
      runId: run.runId,
      params: { message: 'Follow-up work.' },
      runs,
      controllers,
      budgetRegistry: null,
      createRuntime: () => runtime,
      maxTurns: null,
      getNowMs: () => 123,
      finishRun: async () => undefined,
      sendAcp: async () => {},
      parentProvider: 'codex',
      streamedTranscriptSession: null,
      writeActivityMarker: async () => undefined,
    });

    await Promise.resolve();
    await Promise.resolve();
    expect(deliverInput).not.toHaveBeenCalled();

    deliveryOrder.push('initial');
    resolveInitialAdmission(outcome);
    await expect(sending).resolves.toEqual({ ok: true });
    // An unconfirmed first message keeps its note; it does not hold the next one back.
    expect(runs.get(run.runId)?.error).toEqual(note);
    expect(deliveryOrder).toEqual(['initial', 'follow-up']);
    expect(deliverInput).toHaveBeenCalledExactlyOnceWith(
      'child_runtime_active',
      { text: 'Follow-up work.' },
      undefined,
    );
  });

  it.each(['raw', 'fenced'])('keeps the authored input identity and validated %s result on the exact settled turn', async encoding => {
    let controller!: ExecutionRunBackendController;
    const deliverInput = vi.fn(async () => {
      controller.buffer = encoding === 'fenced' ? '```json\n{"changed":true}\n```' : '{"changed":true}';
      return { status: 'admitted' as const };
    });
    const { runtime } = createTestExecutionRunHostRuntime({
      deliverInput,
      waitForTurnCompletion: async () => undefined,
    });
    const run = createLongLivedResumableRun({ status: 'running', intent: 'agent' });
    const runs = new Map([[run.runId, run]]);
    controller = {
      kind: 'backend', controllerOccurrenceId: 'long-lived-result-turn', backend: runtime, backendSupportsResume: true,
      runtimeId: 'child_runtime_active', buffer: '', sidechainStreamBuffer: '', sidechainStreamKey: '',
      streamWriter: null, cancelled: false, turnCount: 0, turnEpoch: 0, turnInFlight: false,
      turnCancelReason: null, turnCancelEpoch: null, admittedLiveInterventions: [], admittedLiveInterventionsSignal: null,
      lastMarkerWriteAtMs: 0, failureSignal: failureSignal(), pendingHostBarrier: Promise.resolve(),
      terminalPromise: new Promise<void>(() => {}), resolveTerminal: () => {},
    };
    const controllers = new Map([[run.runId, controller]]);
    const resultContract = {
      kind: 'json' as const,
      schema: { type: 'object' as const, properties: { changed: { type: 'boolean' as const } } },
    };

    await expect(sendBackendLongLivedRun({
      runId: run.runId,
      params: { message: 'Implement it.', localInputId: 'workflow-input-1', resultContract },
      runs,
      controllers,
      budgetRegistry: null,
      createRuntime: () => runtime,
      maxTurns: null,
      getNowMs: () => 123,
      finishRun: async () => undefined,
      sendAcp: async () => {},
      parentProvider: 'codex',
      streamedTranscriptSession: null,
      writeActivityMarker: async () => undefined,
    })).resolves.toEqual({ ok: true });

    await vi.waitFor(() => expect(controller.lastInputTurn).toMatchObject({
      turnId: expect.any(String),
      inputIds: ['workflow-input-1'],
      state: 'completed',
      result: { kind: 'json', value: { changed: true } },
    }));
    expect(runs.get(run.runId)?.inputTurns).toMatchObject({
      last: {
        inputIds: ['workflow-input-1'],
        state: 'completed',
        result: { kind: 'json', value: { changed: true } },
      },
    });
    expect(deliverInput).toHaveBeenCalledWith(
      'child_runtime_active',
      { text: expect.stringContaining('required result schema') },
      { localId: 'workflow-input-1', turnId: controller.lastInputTurn?.turnId, resultContract },
    );
  });

  it.each(['workflow-input-1', undefined])('keeps the Run working until its answer is stored (input %s)', async localInputId => {
    let controller!: ExecutionRunBackendController;
    const { runtime } = createTestExecutionRunHostRuntime({
      deliverInput: async () => {
        controller.buffer = 'Final turn text';
        return { status: 'admitted' as const };
      },
      waitForTurnCompletion: async () => undefined,
    });
    const run = createLongLivedResumableRun({ status: 'running', intent: 'agent' });
    const runs = new Map([[run.runId, run]]);
    controller = {
      kind: 'backend', controllerOccurrenceId: 'long-lived-stored-turn', backend: runtime, backendSupportsResume: true,
      runtimeId: 'child_runtime_active', buffer: '', sidechainStreamBuffer: '', sidechainStreamKey: '',
      streamWriter: null, cancelled: false, turnCount: 0, turnEpoch: 0, turnInFlight: false,
      turnCancelReason: null, turnCancelEpoch: null, admittedLiveInterventions: [], admittedLiveInterventionsSignal: null,
      lastMarkerWriteAtMs: 0, failureSignal: failureSignal(), pendingHostBarrier: Promise.resolve(),
      terminalPromise: new Promise<void>(() => {}), resolveTerminal: () => {},
    };
    const readWorking = () => projectExecutionRunPublicState(runs.get(run.runId)!, controller).turnInFlight;
    const storing = Promise.withResolvers<void>();
    let answerStored = false;
    const sendAcp = vi.fn(async () => {
      await storing.promise;
      answerStored = true;
    });
    const announced: Array<Readonly<{ working: boolean | undefined; answerStored: boolean }>> = [];

    await expect(sendBackendLongLivedRun({
      runId: run.runId, params: { message: 'Implement it.', ...(localInputId ? { localInputId } : {}) }, runs,
      controllers: new Map([[run.runId, controller]]), budgetRegistry: null, createRuntime: () => runtime, maxTurns: null,
      getNowMs: () => 123, finishRun: async () => undefined, sendAcp, parentProvider: 'codex',
      streamedTranscriptSession: null, writeActivityMarker: async () => undefined,
      onPublicStateUpdated: () => { announced.push({ working: readWorking(), answerStored }); },
    })).resolves.toEqual({ ok: true });
    await vi.waitFor(() => expect(sendAcp).toHaveBeenCalledOnce());

    // An update or another planned end of the host starts as soon as no Run works.
    expect(readWorking()).toBe(true);
    storing.resolve();
    await vi.waitFor(() => expect(announced.at(-1)).toEqual({ working: false, answerStored: true }));
    expect(announced).not.toContainEqual({ working: false, answerStored: false });
  });

  it('leaves the settled turn\'s text on the public read the daemon observes', async () => {
    let controller!: ExecutionRunBackendController;
    const { runtime } = createTestExecutionRunHostRuntime({
      deliverInput: async () => {
        controller.buffer = 'Final turn text';
        return { status: 'admitted' as const };
      },
      waitForTurnCompletion: async () => undefined,
    });
    const run = createLongLivedResumableRun({ status: 'running', intent: 'agent' });
    const runs = new Map([[run.runId, run]]);
    controller = {
      kind: 'backend', controllerOccurrenceId: 'long-lived-text-turn', backend: runtime, backendSupportsResume: true,
      runtimeId: 'child_runtime_active', buffer: '', sidechainStreamBuffer: '', sidechainStreamKey: '',
      streamWriter: null, cancelled: false, turnCount: 0, turnEpoch: 0, turnInFlight: false,
      turnCancelReason: null, turnCancelEpoch: null, admittedLiveInterventions: [], admittedLiveInterventionsSignal: null,
      lastMarkerWriteAtMs: 0, failureSignal: failureSignal(), pendingHostBarrier: Promise.resolve(),
      terminalPromise: new Promise<void>(() => {}), resolveTerminal: () => {},
    };

    await expect(sendBackendLongLivedRun({
      runId: run.runId, params: { message: 'Implement it.', localInputId: 'workflow-input-1' }, runs,
      controllers: new Map([[run.runId, controller]]), budgetRegistry: null, createRuntime: () => runtime, maxTurns: null,
      getNowMs: () => 123, finishRun: async () => undefined, sendAcp: async () => {}, parentProvider: 'codex',
      streamedTranscriptSession: null, writeActivityMarker: async () => undefined,
    })).resolves.toEqual({ ok: true });
    await vi.waitFor(() => expect(controller.lastInputTurn?.state).toBe('completed'));

    await expect(observeWorkflowDetachedExecutionRunInput({
      runId: run.runId, localInputId: 'workflow-input-1',
      get: async () => ({ run: projectExecutionRunPublicState(runs.get(run.runId)!, controller) }),
    })).resolves.toEqual({ kind: 'completed', result: 'Final turn text' });
  });

  it('binds a fresh Workflow interaction store only to the exact active input turn and releases it at retirement', async () => {
    let controller!: ExecutionRunBackendController;
    const releaseResponseTarget = vi.fn();
    const store = {
      publishRequest: vi.fn(),
      registerResponseTargetHandler: vi.fn(() => releaseResponseTarget),
    };
    const { runtime } = createTestExecutionRunHostRuntime({
      deliverInput: async () => {
        expect(controller.currentInputPermissionRequestStore).toMatchObject({
          localInputId: 'workflow-input-b',
          store,
        });
        return { status: 'admitted' as const };
      },
      waitForTurnCompletion: async () => undefined,
    });
    const run = createLongLivedResumableRun({ status: 'running', sessionId: null, intent: 'agent' });
    const runs = new Map([[run.runId, run]]);
    controller = {
      kind: 'backend', controllerOccurrenceId: 'controller-reconstructed-b', backend: runtime, backendSupportsResume: true,
      runtimeId: 'child_runtime_active', buffer: '', sidechainStreamBuffer: '', sidechainStreamKey: '',
      streamWriter: null, cancelled: false, turnCount: 1, turnEpoch: 1, turnInFlight: false,
      turnCancelReason: null, turnCancelEpoch: null, admittedLiveInterventions: [], admittedLiveInterventionsSignal: null,
      lastMarkerWriteAtMs: 0, failureSignal: failureSignal(), pendingHostBarrier: Promise.resolve(),
      terminalPromise: new Promise<void>(() => {}), resolveTerminal: () => {},
    };

    await expect(sendBackendLongLivedRun({
      runId: run.runId,
      params: { message: 'Second step', localInputId: 'workflow-input-b' },
      runs,
      controllers: new Map([[run.runId, controller]]),
      budgetRegistry: null,
      createRuntime: () => runtime,
      maxTurns: null,
      getNowMs: () => 123,
      finishRun: async () => undefined,
      sendAcp: async () => {},
      parentProvider: 'codex',
      streamedTranscriptSession: null,
      writeActivityMarker: async () => undefined,
      permissionRequestStore: store as never,
      handlePermissionResponseTarget: async () => true,
    })).resolves.toEqual({ ok: true });

    expect(store.registerResponseTargetHandler).toHaveBeenCalledTimes(1);
    expect(releaseResponseTarget).toHaveBeenCalledTimes(1);
    expect(controller.currentInputPermissionRequestStore).toBeUndefined();
  });

  it('preserves a typed non-admission without reporting success or ending a resumable Run', async () => {
    const failureCause = { phase: 'provider.input', errorClass: 'TypeError', errorCode: 'provider_refused', httpStatus: 429 };
    const deliverInput = vi.fn(async () => ({
      status: 'unavailable' as const,
      diagnostic: { code: 'provider_busy', message: 'PRIVATE_NATIVE_ADMISSION_BODY', severity: 'error' as const,
        details: { failureCause } },
      retryable: true,
    }));
    const steerInput = vi.fn(async () => ({
      status: 'unsupported' as const,
      diagnostic: { code: 'steer_unavailable', message: 'PRIVATE_NATIVE_STEER_BODY', severity: 'error' as const },
      retryable: false,
    }));
    const { runtime } = createTestExecutionRunHostRuntime({ deliverInput, steerInput });
    const run = createLongLivedResumableRun();
    const runs = new Map([[run.runId, run]]);
    const controllers = new Map<string, ExecutionRunBackendController>();
    const finishRun = vi.fn(async () => undefined);
    const causalPermissionAuthority = { kind: 'admittedSessionInputV1' as const, admittedPermissionCeiling: 'read-only' as const };
    const actionRequestAttributionV1 = materializeActionRequestAttributionV1({ requestRef: 'resumed-request',
      requester: { serverId: 'home', accountId: 'bob' }, persona: { serverId: 'home', sessionId: 'bot-session' }, origin: null });
    const args = {
      runId: run.runId, params: { message: 'try this', resume: true, causalPermissionAuthority, actionRequestAttributionV1, effectiveCallerPermissionMode: 'read-only' }, runs, controllers,
      budgetRegistry: null, createRuntime: () => runtime, maxTurns: null, getNowMs: () => 123,
      finishRun, sendAcp: async () => {}, parentProvider: 'codex' as const, streamedTranscriptSession: null,
      writeActivityMarker: async () => {},
    };
    const result = await sendBackendLongLivedRun(args);
    expect(deliverInput).toHaveBeenCalledWith('test_runtime_1', { text: 'try this' }, { causalPermissionAuthority, actionRequestAttributionV1, effectiveCallerPermissionMode: 'read-only' });
    expect(result).toMatchObject({ ok: false, errorCode: 'provider_busy', failureCause: {
      ...failureCause, requestId: 'resumed-request',
    } });
    expect(JSON.stringify(result)).not.toContain('PRIVATE_NATIVE_ADMISSION_BODY');
    expect(finishRun).not.toHaveBeenCalled();
    expect(controllers.get(run.runId)?.turnInFlight).toBe(false);
    expect(controllers.get(run.runId)?.turnCount).toBe(0);
    const controller = controllers.get(run.runId)!;
    controller.turnInFlight = true;
    const steer = await sendBackendLongLivedRun({ ...args, params: { ...args.params, delivery: 'steer_if_supported' } });
    expect(steer).toMatchObject({ ok: false, errorCode: 'steer_unavailable' });
    expect(JSON.stringify(steer)).not.toContain('PRIVATE_NATIVE_STEER_BODY');
    expect(steerInput).toHaveBeenCalledWith('test_runtime_1', { text: 'try this' }, { causalPermissionAuthority, actionRequestAttributionV1, effectiveCallerPermissionMode: 'read-only' });
    expect(controller.turnInFlight).toBe(true);
    expect(finishRun).not.toHaveBeenCalled();
  });
  it('returns the retained profile refusal before invoking the provider', async () => {
    const deliverInput = vi.fn(async () => ({ status: 'admitted' as const }));
    const { runtime } = createTestExecutionRunHostRuntime({ deliverInput });
    const run = createLongLivedResumableRun({ status: 'running', profileId: 'retired-profile' });
    const controller: ExecutionRunBackendController = {
      kind: 'backend', controllerOccurrenceId: 'profile-refusal', backend: runtime, backendSupportsResume: true,
      runtimeId: 'native', buffer: '', sidechainStreamBuffer: '', sidechainStreamKey: '', streamWriter: null,
      cancelled: false, turnCount: 0, turnEpoch: 0, turnInFlight: false, turnCancelReason: null, turnCancelEpoch: null,
      admittedLiveInterventions: [], admittedLiveInterventionsSignal: null, lastMarkerWriteAtMs: 0,
      pendingHostBarrier: Promise.resolve(), terminalPromise: Promise.resolve(), resolveTerminal: () => {},
    };
    const result = await sendBackendLongLivedRun({
      runId: run.runId,
      params: { message: 'Continue' },
      runs: new Map([[run.runId, run]]),
      controllers: new Map([[run.runId, controller]]),
      budgetRegistry: null,
      createRuntime: () => runtime,
      profileCatalog: buildExecutionRunProfileCatalog(),
      maxTurns: null,
      getNowMs: () => 123,
      finishRun: async () => {},
      sendAcp: async () => {},
      parentProvider: 'codex',
      streamedTranscriptSession: null,
      writeActivityMarker: async () => {},
    });

    expect(result).toMatchObject({ ok: false, errorCode: 'execution_run_profile_stale' });
    expect(deliverInput).not.toHaveBeenCalled();
  });

  it('forwards tool-call events after resuming a long-lived run (no fresh-vs-resume divergence)', async () => {
    const sendAcp = vi.fn(async (..._args: unknown[]) => {});
    const { runtime, setSendPrompt } = createResumableBackendHarness();
    setSendPrompt((_runtimeId, _prompt, actions) => {
      actions.emit({ type: 'tool-call', toolName: 'bash', callId: 'call_123', args: { command: 'ls' } });
    });

    const run = createLongLivedResumableRun();
    const runs = new Map([[run.runId, run]]);
    const controllers = new Map();

    const res = await sendBackendLongLivedRun({
      runId: run.runId,
      params: { message: 'hi', resume: true },
      runs,
      controllers,
      budgetRegistry: null,
      createRuntime: () => runtime,
      maxTurns: null,
      getNowMs: () => 123,
      finishRun: async () => undefined,
      sendAcp,
      parentProvider: 'acme.runtime.provider' as any,
      streamedTranscriptSession: null,
      writeActivityMarker: async () => undefined,
    });

    expect(res).toEqual({ ok: true });
    expect(sendAcp.mock.calls.some((call) => (call[1] as any)?.type === 'tool-call')).toBe(true);
  });

  it('does not allow bypassing maxTurns by resuming (turnCount must be cumulative)', async () => {
    const { runtime } = createResumableBackendHarness();

    const run = createLongLivedResumableRun({ turnCount: 2 });
    const runs = new Map([[run.runId, run]]);
    const controllers = new Map();

    const res = await sendBackendLongLivedRun({
      runId: run.runId,
      params: { message: 'hi', resume: true },
      runs,
      controllers,
      budgetRegistry: null,
      createRuntime: () => runtime,
      maxTurns: 2,
      getNowMs: () => 123,
      finishRun: async () => undefined,
      sendAcp: async () => {},
      parentProvider: 'acme.runtime.provider' as any,
      streamedTranscriptSession: null,
      writeActivityMarker: async () => undefined,
    });

    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe('execution_run_not_allowed');
    expect(res.error).toBe('Turn limit exceeded');
  });

  it('checks connected-service generation after resume and before sending to the provider', async () => {
    const { runtime, setSendPrompt } = createResumableBackendHarness();
    const sendPrompt = vi.fn();
    setSendPrompt(sendPrompt);
    const run = createLongLivedResumableRun();
    const runs = new Map([[run.runId, run]]);
    const controllers = new Map();

    const res = await sendBackendLongLivedRun({
      runId: run.runId,
      params: { message: 'hi', resume: true },
      runs,
      controllers,
      budgetRegistry: null,
      createRuntime: () => runtime,
      maxTurns: null,
      getNowMs: () => 123,
      finishRun: async () => undefined,
      sendAcp: async () => {},
      parentProvider: 'acme.runtime.provider' as any,
      streamedTranscriptSession: null,
      writeActivityMarker: async () => undefined,
      authorizeProviderEffect: async () => {
        expect(controllers.has(run.runId)).toBe(true);
        return {
          ok: false,
          errorCode: 'execution_run_connected_service_generation_refresh_required',
          error: 'Connected-service credentials changed. Restart or resume this execution run before sending.',
        };
      },
    });

    expect(res).toEqual({
      ok: false,
      errorCode: 'execution_run_connected_service_generation_refresh_required',
      error: 'Connected-service credentials changed. Restart or resume this execution run before sending.',
    });
    expect(sendPrompt).not.toHaveBeenCalled();
  });

  it('keeps custody after an effectful send has an ambiguous AbortError until canonical completion', async () => {
    let resolveCompletion!: () => void;
    const completion = new Promise<void>((resolve) => {
      resolveCompletion = resolve;
    });
    const providerEffects: string[] = [];
    const sendPrompt = vi.fn(async (_runtimeId: string, prompt: string) => {
      providerEffects.push(prompt);
      if (providerEffects.length === 1) {
        throw Object.assign(new Error('prompt outcome is ambiguous'), { name: 'AbortError' });
      }
    });
    const sendSteerPrompt = vi.fn(async () => undefined);
    const { runtime } = createTestExecutionRunHostRuntime({
      sendPrompt,
      sendSteerPrompt,
      waitForTurnCompletion: async () => await completion,
    });
    const run = createLongLivedResumableRun({ status: 'running' });
    const runs = new Map([[run.runId, run]]);
    const controller: ExecutionRunBackendController = {
      kind: 'backend',
      controllerOccurrenceId: 'long-lived-controller-2',
      backend: runtime,
      backendSupportsResume: true,
      runtimeId: 'child_runtime_active',
      buffer: '',
      sidechainStreamBuffer: '',
      sidechainStreamKey: '',
      streamWriter: null,
      cancelled: false,
      turnCount: 0,
      turnEpoch: 0,
      turnInFlight: false,
      turnCancelReason: null,
      turnCancelEpoch: null,
      admittedLiveInterventions: [],
      admittedLiveInterventionsSignal: null,
      lastMarkerWriteAtMs: 0,
      failureSignal: failureSignal(),
      pendingHostBarrier: Promise.resolve(),
      terminalPromise: new Promise<void>(() => {}),
      resolveTerminal: () => undefined,
    };
    const controllers = new Map([[run.runId, controller]]);

    const sendArgs = {
      runId: run.runId,
      runs,
      controllers,
      budgetRegistry: null,
      createRuntime: () => runtime,
      maxTurns: null,
      getNowMs: () => 123,
      finishRun: async () => undefined,
      sendAcp: async () => {},
      parentProvider: 'acme.runtime.provider' as any,
      streamedTranscriptSession: null,
      writeActivityMarker: async () => undefined,
    } as const;

    const result = await sendBackendLongLivedRun({
      ...sendArgs,
      params: { message: 'first', delivery: 'steer_if_supported' },
    });

    expect(result).toMatchObject({ ok: false, errorCode: 'execution_run_send_outcome_unknown' });
    expect(providerEffects).toEqual(['first']);
    expect(sendPrompt).toHaveBeenCalledOnce();
    expect(controller.turnInFlight).toBe(true);
    expect(controller.turnCancelReason).toBe('outcome_unknown');

    await expect(sendBackendLongLivedRun({
      ...sendArgs,
      params: { message: 'must not overlap', delivery: 'steer_if_supported' },
    })).resolves.toMatchObject({ ok: false, errorCode: 'execution_run_busy' });
    expect(sendPrompt).toHaveBeenCalledOnce();
    expect(sendSteerPrompt).not.toHaveBeenCalled();

    resolveCompletion();
    await vi.waitFor(() => {
      expect(controller.turnInFlight).toBe(false);
      expect(controller.turnCancelReason).toBeNull();
    });

    await expect(sendBackendLongLivedRun({
      ...sendArgs,
      params: { message: 'after completion', delivery: 'steer_if_supported' },
    })).resolves.toEqual({ ok: true });
    expect(providerEffects).toEqual(['first', 'after completion']);
  });

  it.each(['unavailable', 'turn ending'] as const)('waits after implicit steer when %s, but immediately refuses an explicit steer', async (reason) => {
    let completeFirstTurn!: () => void;
    const firstTurn = new Promise<void>(resolve => { completeFirstTurn = resolve; });
    const cancel = vi.fn(async () => {});
    const deliverInput = vi.fn<ExecutionRunHostRuntime['deliverInput']>(async () => ({ status: 'admitted' }));
    const waitForTurnCompletion = vi.fn(async () => {}).mockReturnValueOnce(firstTurn);
    type Steer = NonNullable<ExecutionRunHostRuntime['steerInput']>;
    const unsupported = { status: 'unsupported', diagnostic: { code: 'execution_run_steer_unsupported', severity: 'warning' }, retryable: false } as const;
    const steer = vi.fn<Steer>().mockResolvedValue(unsupported);
    const pendingSteer = Promise.withResolvers<Awaited<ReturnType<Steer>>>();
    const { runtime } = createTestExecutionRunHostRuntime({ deliverInput, waitForTurnCompletion, cancel,
      ...(reason === 'turn ending' ? { steerInput: steer } : {}) });
    const run = createLongLivedResumableRun({ status: 'running' });
    const controller: ExecutionRunBackendController = {
      kind: 'backend', controllerOccurrenceId: 'wait-for-turn', backend: runtime, backendSupportsResume: true,
      runtimeId: 'run-runtime', buffer: '', sidechainStreamBuffer: '', sidechainStreamKey: '',
      streamWriter: null, cancelled: false, turnCount: 0, turnEpoch: 0, turnInFlight: false,
      turnCancelReason: null, turnCancelEpoch: null, admittedLiveInterventions: [], admittedLiveInterventionsSignal: null,
      lastMarkerWriteAtMs: 0, failureSignal: failureSignal(), pendingHostBarrier: Promise.resolve(),
      terminalPromise: new Promise(() => {}), resolveTerminal: () => {},
    };
    const send = (params: Parameters<typeof sendBackendLongLivedRun>[0]['params']) => sendBackendLongLivedRun({
      runId: run.runId, params, runs: new Map([[run.runId, run]]), controllers: new Map([[run.runId, controller]]),
      budgetRegistry: null, createRuntime: () => runtime, maxTurns: null, getNowMs: () => 1,
      finishRun: async () => {}, sendAcp: async () => {}, parentProvider: 'codex',
      streamedTranscriptSession: null, writeActivityMarker: async () => {},
    });
    const stopWaiting = new AbortController();
    try {
      await expect(send({ message: 'first' })).resolves.toEqual({ ok: true });
      const explicit = send({ message: 'steer only', delivery: 'steer', signal: stopWaiting.signal });
      // Leaving this decision until the first turn finishes would block the sender.
      queueMicrotask(() => stopWaiting.abort());
      await expect(explicit).resolves.toMatchObject({ ok: false, errorCode: 'execution_run_steer_unsupported' });
      steer.mockReturnValueOnce(pendingSteer.promise);
      const waiting = send({ message: 'after first' });
      if (reason === 'turn ending') await vi.waitFor(() => expect(steer).toHaveBeenCalledTimes(2));
      expect(deliverInput).toHaveBeenCalledOnce();
      expect(cancel).not.toHaveBeenCalled();
      completeFirstTurn();
      if (reason === 'turn ending') await vi.waitFor(() => expect(controller.turnInFlight).toBe(false));
      pendingSteer.resolve(unsupported);
      await expect(waiting).resolves.toEqual({ ok: true });
      expect(deliverInput.mock.calls.map(([, input]) => input.text)).toEqual(['first', 'after first']);
    } finally {
      completeFirstTurn();
      pendingSteer.resolve(unsupported);
    }
  });

  it('keeps a message that arrives while the Agent is still taking the previous one', async () => {
    let admitFirst!: () => void;
    const firstAdmission = new Promise<void>(resolve => { admitFirst = resolve; });
    let completeFirstTurn!: () => void;
    const firstTurn = new Promise<void>(resolve => { completeFirstTurn = resolve; });
    const cancel = vi.fn(async () => {});
    const deliverInput = vi.fn<ExecutionRunHostRuntime['deliverInput']>(async () => ({ status: 'admitted' }));
    deliverInput.mockImplementationOnce(async () => { await firstAdmission; return { status: 'admitted' }; });
    const waitForTurnCompletion = vi.fn(async () => {}).mockReturnValueOnce(firstTurn);
    const { runtime } = createTestExecutionRunHostRuntime({ deliverInput, waitForTurnCompletion, cancel });
    const run = createLongLivedResumableRun({ status: 'running' });
    const controller: ExecutionRunBackendController = {
      kind: 'backend', controllerOccurrenceId: 'wait-for-admission', backend: runtime, backendSupportsResume: true,
      runtimeId: 'run-runtime', buffer: '', sidechainStreamBuffer: '', sidechainStreamKey: '',
      streamWriter: null, cancelled: false, turnCount: 0, turnEpoch: 0, turnInFlight: false,
      turnCancelReason: null, turnCancelEpoch: null, admittedLiveInterventions: [], admittedLiveInterventionsSignal: null,
      lastMarkerWriteAtMs: 0, failureSignal: failureSignal(), pendingHostBarrier: Promise.resolve(),
      terminalPromise: new Promise(() => {}), resolveTerminal: () => {},
    };
    const send = (message: string) => sendBackendLongLivedRun({
      runId: run.runId, params: { message }, runs: new Map([[run.runId, run]]), controllers: new Map([[run.runId, controller]]),
      budgetRegistry: null, createRuntime: () => runtime, maxTurns: null, getNowMs: () => 1,
      finishRun: async () => {}, sendAcp: async () => {}, parentProvider: 'codex',
      streamedTranscriptSession: null, writeActivityMarker: async () => {},
    });
    try {
      const first = send('first');
      await vi.waitFor(() => expect(deliverInput).toHaveBeenCalledOnce());
      const second = send('second');
      admitFirst();
      await expect(first).resolves.toEqual({ ok: true });
      expect(deliverInput).toHaveBeenCalledOnce();
      completeFirstTurn();
      await expect(second).resolves.toEqual({ ok: true });
      expect(cancel).not.toHaveBeenCalled();
      expect(deliverInput.mock.calls.map(([, input]) => input.text)).toEqual(['first', 'second']);
    } finally {
      admitFirst();
      completeFirstTurn();
    }
  });

  it('does not release ambiguous send custody when the completion observer also aborts', async () => {
    const sendPrompt = vi.fn(async () => {
      throw Object.assign(new Error('send outcome is ambiguous'), { name: 'AbortError' });
    });
    const { runtime } = createTestExecutionRunHostRuntime({
      sendPrompt,
      waitForTurnCompletion: async () => {
        throw Object.assign(new Error('completion observation was cancelled'), { name: 'AbortError' });
      },
    });
    const run = createLongLivedResumableRun({ status: 'running' });
    const runs = new Map([[run.runId, run]]);
    const controller: ExecutionRunBackendController = {
      kind: 'backend',
      controllerOccurrenceId: 'long-lived-controller-3',
      backend: runtime,
      backendSupportsResume: true,
      runtimeId: 'child_runtime_active',
      buffer: '',
      sidechainStreamBuffer: '',
      sidechainStreamKey: '',
      streamWriter: null,
      cancelled: false,
      turnCount: 0,
      turnEpoch: 0,
      turnInFlight: false,
      turnCancelReason: null,
      turnCancelEpoch: null,
      admittedLiveInterventions: [],
      admittedLiveInterventionsSignal: null,
      lastMarkerWriteAtMs: 0,
      failureSignal: failureSignal(),
      pendingHostBarrier: Promise.resolve(),
      terminalPromise: new Promise<void>(() => {}),
      resolveTerminal: () => undefined,
    };
    const controllers = new Map([[run.runId, controller]]);
    const sendArgs = {
      runId: run.runId,
      runs,
      controllers,
      budgetRegistry: null,
      createRuntime: () => runtime,
      maxTurns: null,
      getNowMs: () => 123,
      finishRun: async () => undefined,
      sendAcp: async () => {},
      parentProvider: 'acme.runtime.provider' as any,
      streamedTranscriptSession: null,
      writeActivityMarker: async () => undefined,
    } as const;

    await expect(sendBackendLongLivedRun({
      ...sendArgs,
      params: { message: 'first' },
    })).resolves.toMatchObject({ ok: false, errorCode: 'execution_run_send_outcome_unknown' });

    await vi.waitFor(() => {
      expect(controller.turnCancelReason).toBe('outcome_unknown');
    });
    expect(controller.turnInFlight).toBe(true);
    await expect(sendBackendLongLivedRun({
      ...sendArgs,
      params: { message: 'must remain blocked' },
    })).resolves.toMatchObject({ ok: false, errorCode: 'execution_run_busy' });
    expect(sendPrompt).toHaveBeenCalledOnce();
  });

  it('keeps custody and the typed cause when an accepted send loses its provider response', async () => {
    const failureCause = { phase: 'provider.input', errorClass: 'Error', errorCode: 'ECONNRESET', httpStatus: null };
    const deliverInput = vi.fn(async () => {
      throw Object.assign(new Error('PRIVATE_LOST_PROVIDER_RESPONSE'), { failureCause });
    });
    const { runtime } = createTestExecutionRunHostRuntime({ deliverInput });
    const run = createLongLivedResumableRun({ status: 'running' });
    const runs = new Map([[run.runId, run]]);
    const finishRun = vi.fn(async () => undefined);
    const controller: ExecutionRunBackendController = {
      kind: 'backend', controllerOccurrenceId: 'long-lived-controller-4', backend: runtime, backendSupportsResume: true,
      runtimeId: 'child_runtime_active', buffer: '', sidechainStreamBuffer: '', sidechainStreamKey: '',
      streamWriter: null, cancelled: false, turnCount: 0, turnEpoch: 0, turnInFlight: false,
      turnCancelReason: null, turnCancelEpoch: null, admittedLiveInterventions: [], admittedLiveInterventionsSignal: null,
      lastMarkerWriteAtMs: 0, failureSignal: failureSignal(), pendingHostBarrier: Promise.resolve(),
      terminalPromise: new Promise<void>(() => {}), resolveTerminal: () => undefined,
    };
    const controllers = new Map([[run.runId, controller]]);
    const sendArgs = {
      runId: run.runId,
      runs,
      controllers,
      budgetRegistry: null,
      createRuntime: () => runtime,
      maxTurns: null,
      getNowMs: () => 123,
      finishRun,
      sendAcp: async () => {},
      parentProvider: 'codex' as const,
      streamedTranscriptSession: null,
      writeActivityMarker: async () => undefined,
    } as const;

    await expect(sendBackendLongLivedRun({
      ...sendArgs,
      params: { message: 'perform once', actionRequestAttributionV1: materializeActionRequestAttributionV1({
        requestRef: 'accepted-input-request', requester: null,
        persona: { serverId: 'home', sessionId: 'bot-session' }, origin: null,
      }) },
    })).resolves.toEqual({
      ok: false,
      errorCode: 'execution_run_send_outcome_unknown',
      error: 'The prompt may have been accepted before the provider response failed',
      failureCause: { ...failureCause, requestId: 'accepted-input-request' },
    });

    expect(deliverInput).toHaveBeenCalledOnce();
    expect(finishRun).not.toHaveBeenCalled();
    expect(runs.get(run.runId)?.status).toBe('running');
    expect(controller.turnInFlight).toBe(true);
    expect(controller.turnCancelReason).toBe('outcome_unknown');
    await expect(sendBackendLongLivedRun({
      ...sendArgs,
      params: { message: 'must not redrive' },
    })).resolves.toMatchObject({ ok: false, errorCode: 'execution_run_busy' });
    expect(deliverInput).toHaveBeenCalledOnce();
  });

  it.each([
    { status: 'rejected', event: 'input-rejected', code: 'provider_request_rejected', providerErrorCode: -32602,
      outcome: 'provider_request_rejected' },
    { status: 'unavailable', event: 'input-custody-unknown', code: 'codex_send_outcome_unknown', providerErrorCode: 'CODEX_APP_SERVER_CLOSED',
      outcome: 'execution_run_send_outcome_unknown' },
  ] as const)('settles native $event with its original typed cause and input custody', async scenario => {
    const localInputId = 'retained-native-input';
    const actionRequestId = 'retained-native-send';
    const diagnostic = { code: scenario.code, severity: 'error' as const, details: { failureCause: {
      phase: 'turn_start', failureReason: 'unclassified_provider_error', providerErrorCode: scenario.providerErrorCode,
      providerErrorMessage: 'PRIVATE_NATIVE_DIAGNOSTIC_BODY',
    } } };
    const events = new Set<(event: ExecutionRunHostRuntimeEvent) => void>();
    const deliverInput = vi.fn(async () => {
      for (const receive of events) {
        const base = { sessionId: 'native-conversation', sequence: 1, emittedAtMs: 1, inputIds: [localInputId] as [string] };
        receive(scenario.event === 'input-rejected' ? { ...base, kind: scenario.event, diagnostic, retryable: false }
          : { ...base, kind: scenario.event, issue: diagnostic });
      }
      return { status: scenario.status, diagnostic, retryable: scenario.status === 'unavailable' };
    });
    const boundary = createTestExecutionRunHostRuntime({ deliverInput });
    const runtime: ExecutionRunHostRuntime = { ...boundary.runtime, subscribeRuntimeEvents: receive => {
      events.add(receive);
      return () => { events.delete(receive); };
    } };
    const run = createLongLivedResumableRun();
    const controllers = new Map<string, ExecutionRunBackendController>();
    const send = { runId: run.runId, params: { message: 'Submit this input once', localInputId, actionRequestId, resume: true },
      runs: new Map([[run.runId, run]]), controllers, budgetRegistry: null, createRuntime: () => runtime,
      maxTurns: null, getNowMs: () => 1, finishRun: async () => {}, sendAcp: async () => {}, parentProvider: 'codex' as const,
      streamedTranscriptSession: null, writeActivityMarker: async () => {}, };
    const result = await sendBackendLongLivedRun(send);
    expect(result).toMatchObject({ ok: false, errorCode: scenario.outcome, failureCause: { phase: 'agent.turn_start',
      errorCode: scenario.code, nativeErrorCode: String(scenario.providerErrorCode), httpStatus: null, requestId: actionRequestId } });
    // The sender reads why the Agent refused; an unknown outcome names no refusal.
    if (scenario.event === 'input-rejected') {
      expect(result).toMatchObject({ error: 'This message was not accepted: PRIVATE_NATIVE_DIAGNOSTIC_BODY. Change it, then send again.' });
    } else expect(JSON.stringify(result)).not.toContain('PRIVATE_NATIVE_DIAGNOSTIC_BODY');
    expect(controllers.get(run.runId)?.turnInFlight).toBe(scenario.event === 'input-custody-unknown');
    if (scenario.event === 'input-custody-unknown') {
      await expect(sendBackendLongLivedRun(send)).resolves.toMatchObject({ ok: false, errorCode: 'execution_run_not_allowed' });
    }
    expect(deliverInput).toHaveBeenCalledOnce();
  });

  it.each([
    { scenario: 'caller input ID', localInputId: 'original-open-code-input' },
    { scenario: 'no caller input ID', localInputId: undefined },
  ])('preserves one HTTP-accepted OpenCode input when inventory cannot prove custody ($scenario)', async ({ localInputId }) => {
    const lifetime = new AbortController();
    const native = await createOpenCodeAgentRuntime({ plugin: { id: 'happier.agent.opencode', version: '0.0.0' },
      agent: { id: 'opencode' }, signal: lifetime.signal });
    const run = createLongLivedResumableRun({ sessionId: null, backendId: 'opencode',
      backendTarget: { kind: 'builtInAgent', agentId: 'opencode' }, resumeHandle: {
        kind: 'provider_session.v1', backendTarget: { kind: 'backend', backendId: 'opencode', sourceKind: 'built_in' },
        providerSessionId: 'native-open-code',
      } });
    const baseUrl = 'http://opencode.test';
    const submitted: unknown[] = [];
    let failedInventory = 0;
    const handle = managedServiceHandle({ baseUrl, async request({ method, pathAndQuery, body, signal }) {
      const path = new URL(pathAndQuery, baseUrl).pathname;
      if (path === '/event') {
        return { ok: true, status: 200, statusText: 'OK', headers: { 'content-type': 'text/event-stream' },
          body: new ReadableStream<Uint8Array>({ start(controller) {
            controller.enqueue(new TextEncoder().encode('data: {"type":"server.connected","properties":{}}\n\n'));
            signal?.addEventListener('abort', () => controller.close(), { once: true });
          } }) };
      }
      let response = Response.json({});
      if (path === '/global/health') response = Response.json({ healthy: true, version: '1.18.25' });
      if (path === '/session/native-open-code') response = Response.json({ id: 'native-open-code' });
      if (path === '/session/native-open-code/message') {
        if (method === 'POST') {
          submitted.push(JSON.parse(new TextDecoder().decode(body)));
          response = new Response(null, { status: 204 });
        } else if (submitted.length > 0) {
          failedInventory += 1;
          response = Response.json({ message: 'PRIVATE_NATIVE_INVENTORY_FAILURE' }, { status: 503 });
        } else {
          response = Response.json([]);
        }
      }
      return { ok: response.ok, status: response.status, statusText: response.statusText,
        headers: Object.fromEntries(response.headers), body: response.body };
    } });
    const services = withUnsetAccountSettings(createUnavailablePluginServices());
    const lease = { pluginId: 'happier.agent.opencode', pluginVersion: '0.0.0', agentId: 'opencode', localAgentId: 'opencode',
      occurrenceId: 'open-code-custody', isCurrent: () => true };
    const host = createNativeAgentExecutionRunHostRuntime({ runtime: native,
      openRun: (native.sessions?.open as AgentConversationOpener | undefined), lease,
      generationSignal: lifetime.signal, supportsResume: true, options: {
        cwd: '/repo', runId: run.runId, scope: 'detached', backendId: 'opencode', permissionMode: 'read_only',
        isolation: { env: { HAPPIER_OPENCODE_BACKEND_MODE: 'server' } },
        configuration: { model: { value: null, updatedAtMs: 0 }, mode: { value: null, updatedAtMs: 0 },
          permissionIntent: { value: 'read-only', updatedAtMs: 1 }, options: { opencodeServerBaseUrl: { value: baseUrl, updatedAtMs: 1 } } },
        start: { intent: 'delegate', runClass: 'long_lived', retentionPolicy: 'resumable' },
      },
      services: Promise.resolve<typeof services>({ ...services, logger: { debug() {}, info() {}, warn() {}, error() {}, diagnostic() {} },
        connectedAccounts: { ...services.connectedAccounts, async getBinding() { return null; },
          watch(_purpose, listen) { listen({ kind: 'resync', authorityChanged: false }); return { dispose() {} }; } },
        managedServices: { ...services.managedServices, supervise: async () => handle },
      }),
    });
    const runtimeEvents: ExecutionRunHostRuntimeEvent[] = [];
    const unsubscribe = host.subscribeRuntimeEvents?.(event => runtimeEvents.push(event));
    const runs = new Map([[run.runId, run]]);
    const controllers = new Map<string, ExecutionRunBackendController>();
    const actionRequestId = 'original-open-code-request';
    const send = { runId: run.runId, params: { message: 'Apply the change once', actionRequestId, resume: true,
      ...(localInputId ? { localInputId } : {}) },
      runs, controllers, budgetRegistry: null, createRuntime: () => host, maxTurns: null, getNowMs: Date.now,
      finishRun: async () => {}, sendAcp: async () => {}, parentProvider: 'opencode' as const,
      streamedTranscriptSession: null, writeActivityMarker: async () => {}, };
    try {
      await host.provisionRuntime({ resumeRuntimeId: 'native-open-code' });
      await expect(host.deliverInput(run.runId, { text: ' ' }, { localId: 'missing-prompt' })).resolves.toMatchObject({
        status: 'rejected', diagnostic: { code: 'opencode_input_missing_text' },
      });
      expect(submitted).toEqual([]);
      const result = await sendBackendLongLivedRun(send);
      expect(submitted).toEqual([expect.objectContaining({ parts: expect.arrayContaining([
        { type: 'text', text: 'Apply the change once' },
      ]) })]);
      expect(failedInventory).toBeGreaterThan(0);
      expect(result).toMatchObject({ ok: false, errorCode: 'execution_run_send_outcome_unknown',
        failureCause: { requestId: actionRequestId, httpStatus: 503 } });
      const custodyEvents = runtimeEvents.filter(event => event.kind === 'input-custody-unknown');
      expect(custodyEvents).toEqual([
        expect.objectContaining({ inputIds: [localInputId ?? expect.any(String)] }),
      ]);
      const projectRun = () => projectExecutionRunPublicState(runs.get(run.runId)!, controllers.get(run.runId));
      expect(JSON.stringify([result, runtimeEvents])).not.toContain('PRIVATE_NATIVE_INVENTORY_FAILURE');
      if (localInputId) {
        await vi.waitFor(() => expect(projectRun().inputTurns?.last).toMatchObject({ state: 'failed', inputIds: [localInputId] }));
        const observe = () => observeWorkflowDetachedExecutionRunInput({ runId: run.runId, localInputId,
          get: async () => ({ run: projectRun() }) });
        const uncertainty = await observe();
        expect(uncertainty).toMatchObject({ kind: 'outcome_uncertain', code: 'execution_run_send_outcome_unknown',
          failureCause: { requestId: actionRequestId, httpStatus: 503 } });
        expect(await observe()).toEqual(uncertainty);
        expect(JSON.stringify(uncertainty)).not.toContain('PRIVATE_NATIVE_INVENTORY_FAILURE');
      } else {
        expect(projectRun().inputTurns).toBeUndefined();
        expect(JSON.stringify(result)).not.toContain(custodyEvents[0]?.inputIds[0]);
      }
      expect(submitted).toHaveLength(1);
    } finally { unsubscribe?.(); await host.dispose(); lifetime.abort(); }
  });

  it('keeps existing turn custody when an effectful steer throws an untyped error', async () => {
    const steerInput = vi.fn(async () => {
      throw new Error('steer response was lost');
    });
    const { runtime } = createTestExecutionRunHostRuntime({ steerInput });
    const run = createLongLivedResumableRun({ status: 'running' });
    const runs = new Map([[run.runId, run]]);
    const finishRun = vi.fn(async () => undefined);
    const controller: ExecutionRunBackendController = {
      kind: 'backend', controllerOccurrenceId: 'long-lived-controller-5', backend: runtime, backendSupportsResume: true,
      runtimeId: 'child_runtime_active', buffer: '', sidechainStreamBuffer: '', sidechainStreamKey: '',
      streamWriter: null, cancelled: false, turnCount: 1, turnEpoch: 1, turnInFlight: true,
      turnCancelReason: null, turnCancelEpoch: null, admittedLiveInterventions: [], admittedLiveInterventionsSignal: null,
      lastMarkerWriteAtMs: 0, failureSignal: failureSignal(), pendingHostBarrier: Promise.resolve(),
      terminalPromise: new Promise<void>(() => {}), resolveTerminal: () => undefined,
    };
    const controllers = new Map([[run.runId, controller]]);
    const sendArgs = {
      runId: run.runId,
      runs,
      controllers,
      budgetRegistry: null,
      createRuntime: () => runtime,
      maxTurns: null,
      getNowMs: () => 123,
      finishRun,
      sendAcp: async () => {},
      parentProvider: 'codex' as const,
      streamedTranscriptSession: null,
      writeActivityMarker: async () => undefined,
    } as const;

    await expect(sendBackendLongLivedRun({
      ...sendArgs,
      params: { message: 'steer once', delivery: 'steer_if_supported' },
    })).resolves.toEqual({
      ok: false,
      errorCode: 'execution_run_send_outcome_unknown',
      error: 'The steer may have been accepted before the provider response failed',
    });

    expect(steerInput).toHaveBeenCalledOnce();
    expect(finishRun).not.toHaveBeenCalled();
    expect(runs.get(run.runId)?.status).toBe('running');
    expect(controller.turnInFlight).toBe(true);
    expect(controller.turnCancelReason).toBe('outcome_unknown');
    expect(controller.turnCancelEpoch).toBe(1);
    await expect(sendBackendLongLivedRun({
      ...sendArgs,
      params: { message: 'must not resteer', delivery: 'steer_if_supported' },
    })).resolves.toMatchObject({ ok: false, errorCode: 'execution_run_busy' });
    expect(steerInput).toHaveBeenCalledOnce();
  });

  it('keeps an owner-proven pre-effect rejection retryable without acquiring turn custody', async () => {
    const sendPrompt = vi.fn(async () => undefined);
    const { runtime } = createTestExecutionRunHostRuntime({ sendPrompt });
    const run = createLongLivedResumableRun({ status: 'running' });
    const runs = new Map([[run.runId, run]]);
    const controller: ExecutionRunBackendController = {
      kind: 'backend',
      controllerOccurrenceId: 'long-lived-controller-6',
      backend: runtime,
      backendSupportsResume: true,
      runtimeId: 'child_runtime_active',
      buffer: '',
      sidechainStreamBuffer: '',
      sidechainStreamKey: '',
      streamWriter: null,
      cancelled: false,
      turnCount: 0,
      turnEpoch: 0,
      turnInFlight: false,
      turnCancelReason: null,
      turnCancelEpoch: null,
      admittedLiveInterventions: [],
      admittedLiveInterventionsSignal: null,
      lastMarkerWriteAtMs: 0,
      failureSignal: failureSignal(),
      pendingHostBarrier: Promise.resolve(),
      terminalPromise: new Promise<void>(() => {}),
      resolveTerminal: () => undefined,
    };
    const controllers = new Map([[run.runId, controller]]);
    const authorizeProviderEffect = vi.fn()
      .mockResolvedValueOnce({ ok: false, errorCode: 'permission_denied', error: 'Denied before effect' })
      .mockResolvedValueOnce({ ok: true });
    const sendArgs = {
      runId: run.runId,
      params: { message: 'retryable' },
      runs,
      controllers,
      budgetRegistry: null,
      createRuntime: () => runtime,
      maxTurns: null,
      getNowMs: () => 123,
      finishRun: async () => undefined,
      sendAcp: async () => {},
      parentProvider: 'acme.runtime.provider' as any,
      streamedTranscriptSession: null,
      writeActivityMarker: async () => undefined,
      authorizeProviderEffect,
    } as const;

    await expect(sendBackendLongLivedRun(sendArgs)).resolves.toEqual({
      ok: false,
      errorCode: 'permission_denied',
      error: 'Denied before effect',
    });
    expect(controller.turnInFlight).toBe(false);
    expect(sendPrompt).not.toHaveBeenCalled();

    await expect(sendBackendLongLivedRun(sendArgs)).resolves.toEqual({ ok: true });
    expect(sendPrompt).toHaveBeenCalledOnce();
  });
});
