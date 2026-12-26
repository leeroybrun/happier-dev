import type { VoiceAgentManager } from '@/agent/voice/agent/VoiceAgentManager';
import type { ExecutionRunStopResponse } from '@happier-dev/protocol/execution/runs/responseSchemas';
import type { ExecutionRunState } from './executionRunTypes';
import type { ExecutionRunBackendController, ExecutionRunController } from '@/agent/executionRuns/controllers/types';
import type { FinishExecutionRun } from './executionRunFinishRun';
import { isExecutionRunControllerCurrent, releaseExecutionRunSessionInput, requestExecutionRunOwnedProcessStop, settleExecutionRunController } from './settleExecutionRunController';
import { projectInterruptedExecutionRun } from './retainedState';
import { endExecutionRunHomeDeliveryWait } from './executionRunTranscriptPublisher';
import { readExecutionRunControllerHostBarrier } from '@/agent/executionRuns/controllers/failureSignal';
import { createExecutionRunOccurrenceWitnessRegistry, projectExecutionRunInputTurn, projectExecutionRunInputTurns } from './runOccurrenceWitness';

type ExecutionRunStopResult = Pick<ExecutionRunStopResponse, 'status' | 'outcome'> & {
  ok: boolean;
  errorCode?: string;
  error?: string;
};

function readStoppedRunResult(run: ExecutionRunState | undefined, outcome?: ExecutionRunStopResponse['outcome']): ExecutionRunStopResult {
  if (!run) return { ok: false, errorCode: 'execution_run_not_found', error: 'Not found' };
  if (run.status === 'running') {
    return { ok: false, errorCode: 'execution_run_not_allowed', error: 'Run changed during Stop' };
  }
  return { ok: true, status: run.status, ...(outcome ? { outcome } : {}) };
}

async function verifyStoppedRunProcesses(result: ExecutionRunStopResult, attempt?: Promise<void>): Promise<ExecutionRunStopResult> {
  try {
    await attempt;
    return result;
  } catch {
    return { ok: false, errorCode: 'execution_run_stop_unavailable', error: 'Run Agent process exit could not be verified' };
  }
}

/**
 * Lets a finished turn publish its answer before its Run ends. The answer waits for Home to confirm
 * the turn's message; without that confirmation there is no answer to join, and Home may never reply.
 * Being stored on this computer is enough here: the outbox sends the answer to Home later.
 */
export async function joinFinishedTurnPublication(controller: ExecutionRunBackendController): Promise<void> {
  endExecutionRunHomeDeliveryWait(controller);
  // The race reads whether the confirmation is already there; it does not wait for it.
  if (await Promise.race([controller.pendingInputAcceptance, 'unknown']) === 'unknown') return;
  await readExecutionRunControllerHostBarrier(controller);
}

export async function stopExecutionRun(args: Readonly<{
  runId: string;
  intent?: 'explicit_stop' | 'dispose';
  runs: Map<string, ExecutionRunState>;
  controllers: Map<string, ExecutionRunController>;
  terminalMarkerWritePromises?: ReadonlyMap<string, Promise<void>>;
  voiceAgentManager: VoiceAgentManager;
  getNowMs: () => number;
  finishRun: FinishExecutionRun;
  onPublicStateUpdated?: (runId: string) => void;
  onStopped?: (run: ExecutionRunState) => Promise<void>;
}>): Promise<ExecutionRunStopResult> {
  const ctrl = args.controllers.get(args.runId);
  const stopOwnedProcesses = (controller?: ExecutionRunController) => controller
    ? requestExecutionRunOwnedProcessStop({ runId: args.runId, controller, controllers: args.controllers })
    : undefined;
  if (ctrl?.kind === 'backend') {
    endExecutionRunHomeDeliveryWait(ctrl);
    if (ctrl.finishedAnswer) {
      // The Agent is done: the Run ends with its answer, not as cancelled.
      ctrl.heldChildJobs?.close();
      await ctrl.finishedAnswer.settled.promise;
    }
  }
  const waitingForHost = args.runs.get(args.runId)?.status === 'running'
    && ctrl?.kind === 'backend' && ctrl.hostWorkPending && !ctrl.turnInFlight && ctrl.lastInputTurn !== undefined;
  if (waitingForHost) {
    // Publication of an ended turn, its answer or the reason it failed, still owns the transcript until its host barrier drains.
    await joinFinishedTurnPublication(ctrl).catch(() => undefined);
  }
  // Finalization can start while the completed input's host work drains.
  const finalization = args.terminalMarkerWritePromises?.get(args.runId);
  if (finalization) await finalization;
  const run = args.runs.get(args.runId);
  if (!run) return readStoppedRunResult(run);
  if (run.status !== 'running' || ((waitingForHost || finalization) && ctrl
    && !isExecutionRunControllerCurrent({ runId: args.runId, controller: ctrl, controllers: args.controllers }))) {
    return await verifyStoppedRunProcesses(readStoppedRunResult(run, 'already_finished'),
      args.controllers.get(args.runId) === ctrl ? stopOwnedProcesses(ctrl) : undefined);
  }
  const interrupted = args.intent === 'dispose' ? projectInterruptedExecutionRun(run, args.getNowMs()) : null;
  const turnState = interrupted ? 'failed' : 'cancelled';
  if (ctrl) {
    // Read the exact-input occurrence before cancellation revokes a retained
    // Run's live witness; it labels the terminal turn retained below.
    const occurrenceId = projectExecutionRunInputTurns({
      runId: args.runId,
      retained: run.inputTurns,
      controller: ctrl,
      // The canonical reader is a pure projection over this same controller map.
      reader: createExecutionRunOccurrenceWitnessRegistry(args.controllers).reader,
    })?.occurrenceId;
    ctrl.cancelled = true;
    if (ctrl.kind === 'backend') ctrl.heldChildJobs?.close();
    if (ctrl.kind === 'backend' && ctrl.currentInputTurn) {
      ctrl.lastInputTurn = { ...ctrl.currentInputTurn, state: turnState, ...(interrupted ? { error: interrupted.error } : {}) };
      // Retain the exact interaction binding until controller settlement
      // unregisters its responder and aborts the runtime's pending permissions.
      // Native detached runtimes resolve the durable store through this field.
      ctrl.currentInputTurn = undefined;
      if (occurrenceId) {
        args.runs.set(args.runId, {
          ...run,
          inputTurns: { occurrenceId, last: projectExecutionRunInputTurn(ctrl.lastInputTurn) },
        });
      }
    }
    // Leaf cancellation is a best-effort notification, never a gate on host-owned
    // terminal truth: a plugin/backend cancel or Voice stop that throws or never
    // settles must not block the cancelled terminal publication below, the
    // terminal waiter, or bridge disposal. Cleanup/disposal still settles exactly
    // once through settleExecutionRunController in the finally block.
    void (async (): Promise<void> => {
      if (ctrl.kind === 'backend') {
        if (ctrl.runtimeId) {
          await ctrl.backend.cancel(ctrl.runtimeId);
        }
        return;
      }
      await args.voiceAgentManager.stop({ voiceAgentId: ctrl.voiceAgentId });
    })().catch(() => {
      // Best effort: synchronous throws and async rejections are absorbed here.
    });
  } else if (run.inputTurns?.current?.state === 'active') {
    // A retained Run can outlive its controller. Settle the saved active input
    // so its Workflow does not keep waiting for a turn that cannot run.
    const { current, ...turns } = run.inputTurns;
    args.runs.set(args.runId, { ...run, inputTurns: {
      ...turns, last: { ...current, state: turnState, ...(interrupted ? { error: interrupted.error } : {}) },
    } });
  }

  const finishedAtMs = interrupted?.finishedAtMs ?? args.getNowMs();
  const output = {
    status: 'cancelled',
    summary: 'Cancelled',
    runId: run.runId,
    callId: run.callId,
    sidechainId: run.sidechainId,
    backendTarget: run.backendTarget,
    intent: run.intent,
    startedAtMs: run.startedAtMs,
    finishedAtMs,
  };

  let processStop: Promise<void> | undefined;
  try {
    if (ctrl?.kind === 'backend') {
      // Output behind a message Home has not confirmed waits on this same barrier.
      await releaseExecutionRunSessionInput(ctrl);
      const pendingWorkflowFacts = readExecutionRunControllerHostBarrier(ctrl);
      // What an ended turn could not store is told where it failed. The Run ends all the same.
      if (pendingWorkflowFacts) await pendingWorkflowFacts.catch(() => undefined);
    }
    if (interrupted) {
      const { latestToolResult, ...next } = interrupted;
      await args.finishRun(args.runId, next, { output: latestToolResult, isError: true });
    } else {
      await args.finishRun(args.runId, { status: 'cancelled', summary: 'Cancelled', finishedAtMs }, { output });
    }
  } finally {
    if (ctrl) {
      const settlement = settleExecutionRunController({
        runId: args.runId,
        controller: ctrl,
        controllers: args.controllers,
      });
      processStop = stopOwnedProcesses(ctrl);
      await settlement;
      args.onPublicStateUpdated?.(args.runId);
    }
  }
  const result = readStoppedRunResult(args.runs.get(args.runId));
  if (result.status === 'cancelled') await args.onStopped?.(run);
  return await verifyStoppedRunProcesses(result, processStop);
}
