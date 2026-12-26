import { randomUUID } from 'node:crypto';

import {
  resolveExecutionRunIntentProfile,
  resolveExecutionRunIntentProfileFromCatalog,
  type ExecutionRunProfileContributionCatalog,
} from '@/agent/executionRuns/profiles/intentRegistry';
import type { ACPMessageData, ACPProvider } from '@/api/session/sessionMessageTypes';
import type { ExecutionRunManagerStartParams } from '../executionRunTypes';
import type { ExecutionRunState } from '../executionRunTypes';
import type { ExecutionRunController, ExecutionRunBackendController, ExecutionRunLiveIntervention } from '@/agent/executionRuns/controllers/types';
import { beginExecutionRunTurn } from '@/agent/executionRuns/controllers/beginTurn';
import {
  readExecutionRunControllerHostBarrier,
  readExecutionRunControllerHeldChildTerminal,
  raceExecutionRunControllerFailure,
  throwIfExecutionRunControllerFailed,
} from '@/agent/executionRuns/controllers/failureSignal';
import type { FinishExecutionRun } from '../executionRunFinishRun';
import { createRunSteerUnavailable, resolveInFlightDeliveryAction } from '../turnDelivery';
import { resolveExecutionRunRuntimeBackendId } from '../backendTargets';
import {
  createExecutionRunCodedError,
  createExecutionRunDiagnosticError,
  createExecutionRunTimeoutError,
  ExecutionRunTurnCancelledError,
  isExecutionRunTimeoutError,
  projectExecutionRunError,
  type ExecutionRunTimeoutError,
} from '../errors';
import { logger } from '@/ui/logger';
import { isCommittedTranscriptAdmissionSatisfied } from '@happier-dev/agent-session-host/transcriptPort';
import { createExecutionRunTranscriptCustodyError, awaitHomeUntilExecutionRunEnds, readExecutionRunAnswerAdmission, projectSideQuestionTranscriptMeta, type ExecutionRunTranscriptPublisher } from '../executionRunTranscriptPublisher';
import { isExecutionRunControllerCurrent, settleExecutionRunController } from '../settleExecutionRunController';
import type { ExecutionRunTurnResultV1, JsonValue } from '@happier-dev/protocol';
import { normalizeStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import type { AgentSessionInput } from '@happier-dev/plugin-sdk/agents/runtime';
import { isRecordOutput, redactTerminalProse } from '../finishExecutionRun';
import { readExecutionRunWorkflowReviewContext, writesOwnReviewResult } from '../materializeReviewFindings';
import { dispatchExecutionRunInput } from '../takeExecutionRunInput';
import type { ExecutionRunNativeInputContext } from '../executionRunHostRuntime';
import { projectExecutionRunInputTurn } from '../runOccurrenceWitness';
import { buildExecutionRunTurnResult } from '../turnResult';
import { readRuntimeTurnFailureAlreadySurfacedEvent } from '@happier-dev/agent-session-host/runtimeTurnOperations';
import { stopExecutionRunTurnForReplacement, waitForPublishedExecutionRunTurn } from '../pending/retainedExecutionRunInputDelivery';

export async function executeBoundedBackendRun(args: Readonly<{
  runId: string;
  callId: string;
  sidechainId: string;
  startedAtMs: number;
  params: ExecutionRunManagerStartParams;
  profileCatalog?: ExecutionRunProfileContributionCatalog;
  controllers: Map<string, ExecutionRunController>;
  runs?: Map<string, ExecutionRunState>;
  /** The Account this computer is signed in with. */
  installedAccountId?: string;
  sendAcp: ExecutionRunTranscriptPublisher;
  parentProvider: ACPProvider;
  getNowMs: () => number;
  boundedTimeoutMs: number | null;
  finishRun: FinishExecutionRun;
  onPublicStateUpdated?: (runId: string) => void;
  /** This Run takes further messages: connects it to its Session's queue before the first turn. */
  attachFollowUpInput?: () => void;
  /** Answers the sender whose input this turn took, once the host knows the turn's own answer. */
  publishInputReply?: (reply: Readonly<{
    turnId: string;
    finishedAtMs: number;
    result: { kind: 'failed' } | { kind: 'cancelled' } | { kind: 'terminal_no_result' } | { kind: 'streamed'; localId: string; awaitsHome?: true }
      | { kind: 'message'; text: string; meta?: Readonly<Record<string, unknown>> };
  }>) => Promise<void>;
  /** What Home's receipt lets the sender of the first input choose. */
  initialSenderLimits?: ExecutionRunNativeInputContext['senderLimits'];
  /** Admission result for a caller that recovered this bounded Run together with its next input. */
  initialInputAdmission?: Readonly<{
    resolve: () => void;
    reject: (error: Error) => void;
  }>;
}>): Promise<void> {
  const { runId, callId, sidechainId, startedAtMs, params } = args;
  const profile = args.profileCatalog
    ? resolveExecutionRunIntentProfileFromCatalog(
        args.profileCatalog,
        params.intent,
        params.profileId,
        params.profileSourceCustody,
      )
    : resolveExecutionRunIntentProfile(params.intent);
  const shouldMaterializeInTranscript = params.sessionId !== null
    && profile.transcriptMaterialization !== 'none';
  const ctrl = args.controllers.get(runId);
  if (!ctrl) return;
  if (ctrl.kind !== 'backend') return;
  const backendCtrl = ctrl as ExecutionRunBackendController;
  let terminalFailure: Error | undefined;
  let initialInputAdmissionSettled = false;
  const resolveInitialInputAdmission = (): void => {
    if (initialInputAdmissionSettled) return;
    initialInputAdmissionSettled = true;
    args.initialInputAdmission?.resolve();
  };
  const rejectInitialInputAdmission = (error: Error): void => {
    if (initialInputAdmissionSettled) return;
    initialInputAdmissionSettled = true;
    args.initialInputAdmission?.reject(error);
  };

  try {
    if (!backendCtrl.runtimeId) {
      throw new Error('Execution-run session not ready');
    }

    const start = {
      sessionId: params.sessionId,
      runId,
      callId,
      sidechainId,
      intent: params.intent,
      backendId: resolveExecutionRunRuntimeBackendId(params.backendTarget),
      backendTarget: params.backendTarget,
      instructions: params.instructions ?? '',
      sideQuestionReplaySeed: params.sideQuestionReplaySeed,
      intentInput: params.intentInput,
      ...(params.resultContract ? { resultContract: params.resultContract } : {}),
      permissionMode: params.permissionMode,
      retentionPolicy: params.retentionPolicy,
      runClass: params.runClass,
      ioMode: params.ioMode,
      startedAtMs,
      ...(params.structuredOutputRecovery ? { structuredOutputRecovery: params.structuredOutputRecovery } : {}),
    } as const;
    let effectiveInput: Readonly<{
      instructions: typeof start.instructions;
      structuredInput: AgentSessionInput['structuredInput'];
    }> = { instructions: start.instructions, structuredInput: params.structuredInput && normalizeStrictJsonValue(params.structuredInput) };
    const prompt = profile.buildPrompt(start);
    const outputSchema = profile.buildNativeOutputSchema?.(start);

    function waitForLiveIntervention(waiting: ReadonlySet<ExecutionRunLiveIntervention>): Promise<void> {
      if (backendCtrl.admittedLiveInterventions.some(candidate => !waiting.has(candidate))) return Promise.resolve();
      if (!backendCtrl.admittedLiveInterventionsSignal) {
        let resolve!: () => void;
        const promise = new Promise<void>((r) => {
          resolve = r;
        });
        backendCtrl.admittedLiveInterventionsSignal = { promise, resolve };
      }
      return backendCtrl.admittedLiveInterventionsSignal.promise;
    }

    const dispatchTarget = { runs: args.runs, runId, backend: backendCtrl.backend };

    async function sendTurnPrompt(input: AgentSessionInput, context?: ExecutionRunNativeInputContext): Promise<void> {
      beginExecutionRunTurn(backendCtrl, context?.resultContract ?? params.resultContract);
      const result = await dispatchExecutionRunInput({
        ...dispatchTarget,
        operation: 'deliverInput',
        runtimeId: backendCtrl.runtimeId!,
        input: { ...input, ...(outputSchema ? { outputSchema } : {}) },
        context,
      });
      if (result.status !== 'admitted') {
        throw createExecutionRunDiagnosticError(result.diagnostic, args.getNowMs());
      }
      resolveInitialInputAdmission();
    }

    async function waitForTurnComplete(sendPromptPromise: Promise<void>, replacement?: ExecutionRunLiveIntervention): Promise<void> {
      let sendError: unknown;
      try {
        const admission = raceExecutionRunControllerFailure(backendCtrl, sendPromptPromise);
        if (replacement) {
          await Promise.race([admission, backendCtrl.terminalPromise.then(() => {
            throw terminalFailure ?? createExecutionRunCodedError('execution_run_not_allowed', 'Execution run is no longer running');
          })]);
        } else {
          await admission;
        }
      } catch (error) {
        sendError = error;
      }
      try {
        const initialHostBarrier = readExecutionRunControllerHostBarrier(backendCtrl);
        if (initialHostBarrier) await initialHostBarrier;
        if (sendError !== undefined) throw sendError;
        throwIfExecutionRunControllerFailed(backendCtrl);
        replacement?.resolve();
      } catch (error) {
        replacement?.reject(error instanceof Error ? error : new Error('Execution run replacement failed'));
        throw error;
      }
      await waitForPublishedExecutionRunTurn(backendCtrl);
    }

    const allowsFollowUp = profile.permitsBoundedFollowUp?.(start) === true;

    let continuing = false;
    let streamedAnswer: Readonly<{ turnId: string; localId: string | null; awaitsHome?: true }> | undefined;
    // A recovery input belongs to the Session's queue too, so its sender is owed this Run's answer.
    let recoveredTurnOpen = backendCtrl.pendingInputAcceptance !== undefined;
    let repliedTurnId: string | null = null;

    /** The ended turn whose sender is still owed an answer. */
    function readUnansweredTurnId(): string | null {
      if (!args.publishInputReply) return null;
      if (recoveredTurnOpen) return exactTurnId;
      const last = backendCtrl.lastInputTurn;
      return last?.state === 'completed' && last.turnId !== repliedTurnId && last.turnId !== exactTurnId ? last.turnId : null;
    }

    /** The recovery input's turn is this loop's own; the Session queue's delivery closes every later one. */
    function closeInputTurn(turnId: string, state: 'completed' | 'cancelled'): void {
      repliedTurnId = turnId;
      if (recoveredTurnOpen && backendCtrl.currentInputTurn) {
        backendCtrl.lastInputTurn = { ...backendCtrl.currentInputTurn, state };
        backendCtrl.currentInputTurn = undefined;
      }
      recoveredTurnOpen = false;
    }

    /** Another message takes the Run into its next turn, so the ended turn's sender gets that turn's own answer. */
    async function replyToEndedTurn(): Promise<void> {
      const turnId = readUnansweredTurnId();
      if (!turnId) return;
      closeInputTurn(turnId, 'completed');
      const rawText = backendCtrl.buffer.trim();
      // This answer is written here, so an end of the Run has no text left to keep.
      backendCtrl.buffer = '';
      const finishedAtMs = args.getNowMs();
      const streamed = streamedAnswer?.turnId === turnId ? streamedAnswer : null;
      await args.publishInputReply?.({ turnId, finishedAtMs, result: streamed?.localId
        ? { kind: 'streamed', localId: streamed.localId, ...(streamed.awaitsHome ? { awaitsHome: true } : {}) }
        : !shouldMaterializeInTranscript ? { kind: 'terminal_no_result' }
        : { kind: 'message', text: describeAnswer(rawText, profile.onBoundedComplete({ start, rawText, finishedAtMs })) } });
    }

    function completeAnswer(rawText: string, finishedAtMs: number) {
      return profile.onBoundedComplete({ start, rawText, finishedAtMs,
        ...(params.structuredOutputRecovery ? { structuredOutputRecovery: params.structuredOutputRecovery } : {}) });
    }

    function describeAnswer(rawText: string, completion: ReturnType<typeof profile.onBoundedComplete>): string {
      const prose = profile.computeSidechainStreamText?.({ fullText: rawText })?.trim() ?? '';
      if (prose) return prose;
      const summary = String(completion.summary ?? '').trim();
      return summary || (completion.status === 'succeeded' ? 'Completed.' : 'Failed.');
    }

    /** Ends the visible stream of a finished turn and remembers the answer it delivered. */
    async function flushEndedTurn(): Promise<void> {
      const turnId = readUnansweredTurnId();
      const admission = turnId ? readExecutionRunAnswerAdmission(backendCtrl) : undefined;
      const flushed = await backendCtrl.streamWriter?.flushAll({ reason: 'turn-end',
        ...(admission ? { admission } : {}),
      });
      if (!turnId) return;
      const answer = flushed?.segments.findLast(segment => segment.kind === 'assistant' && segment.sidechainId === sidechainId
        && segment.sawText && segment.meta?.runtimeTurnId === turnId);
      // A second look at the same turn finds nothing new to end; it keeps the answer it already delivered.
      if (!answer && streamedAnswer?.turnId === turnId) return;
      const stored = answer !== undefined && isCommittedTranscriptAdmissionSatisfied(admission,
        { persisted: answer.didDurablyFlush, delivered: answer.didDeliver });
      streamedAnswer = answer ? { turnId, localId: stored ? answer.localId : null,
        ...(stored && !answer.didDeliver ? { awaitsHome: true } : {}) } : undefined;
    }

    /** Puts a finished answer into the Run's record before Home is asked for more, so no end of this host loses it. */
    function keepFinishedAnswer(): void {
      const run = args.runs?.get(runId);
      if (params.intent === 'review' && (!run || !writesOwnReviewResult(run, args.installedAccountId) || readExecutionRunWorkflowReviewContext(backendCtrl).workflowRunId)) return;
      if (backendCtrl.cancelled || backendCtrl.heldChildJobs?.hasUnfinished()) return;
      const finishedAtMs = args.getNowMs();
      const completion = completeAnswer(backendCtrl.buffer.trim(), finishedAtMs);
      if (completion.status !== 'succeeded') return;
      const { summary, structuredMeta, toolResultOutput } = completion;
      backendCtrl.finishedAnswer = { settled: Promise.withResolvers<void>(),
        state: redactTerminalProse({ summary, structuredMeta, finishedAtMs,
          latestToolResult: isRecordOutput(toolResultOutput) ? redactTerminalProse(toolResultOutput) : toolResultOutput }) };
      args.onPublicStateUpdated?.(runId);
    }

    /** The Run goes on, so its last answer is no longer the one it ends with. */
    function dropFinishedAnswer(): void {
      if (!backendCtrl.finishedAnswer) return;
      backendCtrl.finishedAnswer.settled.resolve();
      backendCtrl.finishedAnswer = undefined;
      args.onPublicStateUpdated?.(runId);
    }

    async function prepareNextTurn(input: AgentSessionInput, interrupted: boolean): Promise<AgentSessionInput> {
      dropFinishedAnswer();
      if (!interrupted) {
        await flushEndedTurn();
        await replyToEndedTurn();
        return { ...input, text: profile.buildFollowUpPrompt?.(input.text) ?? input.text, ...(outputSchema ? { outputSchema } : {}) };
      }

      await backendCtrl.streamWriter?.flushAll({ reason: 'abort', interruptedReason: 'steer' });
      if (recoveredTurnOpen && exactTurnId) closeInputTurn(exactTurnId, 'cancelled');
      const last = backendCtrl.lastInputTurn;
      if (last?.state === 'cancelled') {
        await args.publishInputReply?.({ turnId: last.turnId, finishedAtMs: args.getNowMs(), result: { kind: 'cancelled' } });
      }
      const update = input.text.trim();
      const instructions = update
        ? [effectiveInput.instructions, `User update:\n${update}`].filter(Boolean).join('\n\n')
        : effectiveInput.instructions;
      const structuredInput = input.structuredInput ?? effectiveInput.structuredInput;
      effectiveInput = { instructions, structuredInput };
      return {
        ...input,
        text: profile.buildPrompt({ ...start, instructions }),
        ...(structuredInput ? { structuredInput } : {}),
        ...(outputSchema ? { outputSchema } : {}),
      };
    }

    async function runTurnWithLiveInterventions(input: AgentSessionInput, managedChildJobWake?: true): Promise<void> {
      dropFinishedAnswer();
      backendCtrl.turnCancelReason = null;
      backendCtrl.turnCancelEpoch = null;
      const localInputId = managedChildJobWake ? `managed-job-wake:${randomUUID()}` : params.localInputId;
      // The host's own later turns go on for the person the Run belongs to by then.
      const latestWork = continuing ? args.runs?.get(runId)?.launch : undefined;
      const actionRequestAttributionV1 = latestWork?.actionRequestAttributionV1 ?? params.actionRequestAttributionV1;
      const causalPermissionAuthority = latestWork?.workPermissionAuthority ?? params.causalPermissionAuthority;
      const senderLimits = continuing ? undefined : args.initialSenderLimits;
      const sendPromptPromise = sendTurnPrompt(input,
        causalPermissionAuthority || localInputId || managedChildJobWake || actionRequestAttributionV1 || senderLimits
          ? { ...(causalPermissionAuthority ? { causalPermissionAuthority } : {}),
              ...(localInputId ? { localId: localInputId } : {}),
              ...(localInputId && !continuing && exactTurnId ? { turnId: exactTurnId } : {}),
              ...(localInputId && params.resultContract ? { resultContract: params.resultContract } : {}),
              ...(managedChildJobWake ? { managedChildJobWake } : {}),
              ...(senderLimits ? { senderLimits } : {}),
              ...(actionRequestAttributionV1 ? { actionRequestAttributionV1 } : {}) }
          : undefined);
      continuing = true;
      let turnEpoch = backendCtrl.turnEpoch;
      let completionPromise = waitForTurnComplete(sendPromptPromise);
      const waitingFollowUps = new Set<ExecutionRunLiveIntervention>();
      const interventions = backendCtrl.admittedLiveInterventions;

      while (true) {
        if (backendCtrl.cancelled) return;
        const raced = await Promise.race([
          completionPromise.then(() => ({ t: 'complete' as const })).catch((e) => ({ t: 'error' as const, e })),
          waitForLiveIntervention(waitingFollowUps).then(() => ({ t: 'external' as const })),
        ]);

        const drainSessionInput = backendCtrl.boundedInput?.attachment?.drain;
        const replacingFailedTurn = raced.t === 'error' && !drainSessionInput
          && readRuntimeTurnFailureAlreadySurfacedEvent(raced.e)
          && interventions.find(message => message.delivery === 'interrupt');
        if (raced.t === 'error' && !replacingFailedTurn
          && !(drainSessionInput && raced.e instanceof ExecutionRunTurnCancelledError)) throw raced.e;
        const completed = raced.t !== 'external' && !replacingFailedTurn;
        if (raced.t === 'complete') keepFinishedAnswer();
        if (completed && drainSessionInput) {
          // Ending the visible answer can wait for the Home. The last look for messages comes after it, so
          // nothing is handed to the Agent between that look and the end of the Run.
          if (raced.t === 'complete') {
            await raceExecutionRunControllerFailure(backendCtrl, Promise.race([flushEndedTurn(), backendCtrl.terminalPromise]));
          }
          // A Run that is being ended takes no further message, so its finished answer doesn't wait for this look.
          await raceExecutionRunControllerFailure(backendCtrl, Promise.race([
            awaitHomeUntilExecutionRunEnds(backendCtrl, drainSessionInput()), backendCtrl.terminalPromise,
          ]));
          if (backendCtrl.cancelled) return;
          if (backendCtrl.turnEpoch !== turnEpoch) {
            turnEpoch = backendCtrl.turnEpoch;
            completionPromise = waitForTurnComplete(Promise.resolve());
            continue;
          }
        }
        if (raced.t === 'error' && !replacingFailedTurn) throw raced.e;
        const candidate = replacingFailedTurn || (completed
          ? (allowsFollowUp ? interventions[0] : undefined)
          : interventions.find(message => !waitingFollowUps.has(message)));
        if (backendCtrl.cancelled) return;
        if (!candidate) {
          if (completed) break;
          continue;
        }
        const next = candidate;
        interventions.splice(interventions.indexOf(next), 1);
        waitingFollowUps.delete(next);
        backendCtrl.activeLiveIntervention = next;
        const { causalPermissionAuthority, actionRequestAttributionV1, effectiveCallerPermissionMode } = next;
        const inputContext = causalPermissionAuthority || actionRequestAttributionV1 || effectiveCallerPermissionMode !== undefined
          ? { ...(causalPermissionAuthority ? { causalPermissionAuthority } : {}),
              ...(actionRequestAttributionV1 ? { actionRequestAttributionV1 } : {}),
              ...(effectiveCallerPermissionMode !== undefined ? { effectiveCallerPermissionMode } : {}) }
          : undefined;
        const retireLiveIntervention = (): void => {
          if (backendCtrl.activeLiveIntervention === next) {
            backendCtrl.activeLiveIntervention = undefined;
          }
        };

        const hasSteer = typeof backendCtrl.backend.steerInput === 'function';
        const delivery = next.delivery;
        const action = resolveInFlightDeliveryAction({ delivery, hasSteer });
        const waitForNextTurn = () => {
          if (!allowsFollowUp) {
            next.reject(createExecutionRunCodedError('execution_run_busy', 'This Run cannot take another waiting message'));
            return;
          }
          // Behind the ones that already wait (at the front), before anything not looked at yet.
          interventions.splice(interventions.filter(message => waitingFollowUps.has(message)).length, 0, next);
          waitingFollowUps.add(next);
        };

        if (!completed && (action === 'wait' || action === 'steer_unavailable')) {
          if (action === 'wait') waitForNextTurn();
          else next.reject(createRunSteerUnavailable());
          retireLiveIntervention();
          continue;
        }

        try {
          await next.authorizeProviderEffect?.();
        } catch (e) {
          next.reject(e instanceof Error ? e : new Error('Connected-service generation check failed'));
          retireLiveIntervention();
          continue;
        }

        if (!completed && action === 'steer') {
          try {
            const result = await dispatchExecutionRunInput({
              ...dispatchTarget,
              operation: 'steerInput',
              runtimeId: backendCtrl.runtimeId!,
              input: {
                text: next.message,
                ...(next.structuredInput ? { structuredInput: normalizeStrictJsonValue(next.structuredInput) } : {}),
              },
              context: inputContext,
            });
            // Refused for now: it asks for a turn of its own, where a lasting refusal is shown.
            if (delivery !== 'steer' && result.status !== 'admitted') {
              waitForNextTurn();
            } else if (result.status !== 'admitted') {
              const error = projectExecutionRunError(createExecutionRunDiagnosticError(
                result.diagnostic, args.getNowMs(), args.runs?.get(runId)?.backendId,
              ), { runId });
              next.reject(Object.assign(createExecutionRunCodedError(error.code, error.message), error));
            } else {
              next.resolve();
            }
          } catch {
            // Invocation began, so an untyped throw cannot prove the provider
            // rejected the steer before effect. Keep this turn exclusive until
            // its existing completion/terminal owner settles it.
            backendCtrl.turnCancelReason = 'outcome_unknown';
            backendCtrl.turnCancelEpoch = backendCtrl.turnEpoch;
            next.reject(createExecutionRunCodedError(
              'execution_run_send_outcome_unknown',
              'The steer may have been accepted before its response failed',
            ));
          } finally {
            retireLiveIntervention();
          }
          continue;
        }

        try {
          if (!completed) {
            try {
              await stopExecutionRunTurnForReplacement(backendCtrl, backendCtrl.runtimeId!,
                backendCtrl.currentInputTurn?.turnId ?? backendCtrl.lastInputTurn?.turnId, completionPromise);
            } catch (error) {
              next.reject(error instanceof Error ? error : new Error('Execution run cancel failed'));
              continue;
            }
          }
          const prepared = await prepareNextTurn({
            text: next.message,
            ...(next.structuredInput ? { structuredInput: normalizeStrictJsonValue(next.structuredInput) } : {}),
          }, !completed);
          if (!isExecutionRunControllerCurrent({ runId, controller: backendCtrl, controllers: args.controllers })) {
            next.reject(createExecutionRunCodedError('execution_run_not_allowed', 'Execution run is no longer running'));
            return;
          }

          const updatedSendPromise = sendTurnPrompt(prepared, inputContext);
          turnEpoch = backendCtrl.turnEpoch;
          completionPromise = waitForTurnComplete(updatedSendPromise, next);
        } catch (error) {
          next.reject(error instanceof Error ? error : new Error('Execution run replacement failed'));
          throw error;
        } finally {
          retireLiveIntervention();
        }
      }

      backendCtrl.turnInFlight = false;
      await flushEndedTurn();
    }

    const occurrenceId = params.localInputId ? (backendCtrl.inputTurnOccurrenceId ??= randomUUID()) : null;
    const exactTurnId = occurrenceId ? `${occurrenceId}-turn-${backendCtrl.turnEpoch + 1}` : null;
    if (params.localInputId && occurrenceId && exactTurnId) {
      backendCtrl.currentInputTurn = {
        turnId: exactTurnId,
        inputIds: [params.localInputId],
        state: 'active',
      };
      const permissionBinding = backendCtrl.currentInputPermissionRequestStore;
      if (permissionBinding) {
        backendCtrl.currentInputPermissionRequestStore = { ...permissionBinding, turnId: exactTurnId };
      }
      const run = args.runs?.get(runId);
      if (run) {
        args.runs!.set(runId, {
          ...run,
          inputTurns: {
            occurrenceId,
            current: projectExecutionRunInputTurn(backendCtrl.currentInputTurn),
            ...(backendCtrl.lastInputTurn ? { last: projectExecutionRunInputTurn(backendCtrl.lastInputTurn) } : {}),
          },
        });
      }
      args.onPublicStateUpdated?.(runId);
    }
    if (allowsFollowUp) {
      backendCtrl.boundedInput = { prepareNextTurn };
      backendCtrl.turnInFlight = true;
      args.attachFollowUpInput?.();
      // The start was told before the Run took messages; a page opened meanwhile gets its message box from this.
      args.onPublicStateUpdated?.(runId);
    }
    const runPromise = runTurnWithLiveInterventions({
      text: prompt,
      ...(params.structuredInput ? { structuredInput: normalizeStrictJsonValue(params.structuredInput) } : {}),
    });

    async function probeTurnLiveness(): Promise<unknown> {
      if (!backendCtrl.runtimeId || typeof backendCtrl.backend.probeTurnLiveness !== 'function') {
        return null;
      }
      try {
        return await backendCtrl.backend.probeTurnLiveness(backendCtrl.runtimeId);
      } catch (error) {
        logger.debug('[ExecutionRuns] backend turn liveness probe failed; continuing bounded wait', error);
        return null;
      }
    }

    async function waitForRunPromise(runPromise: Promise<void>): Promise<void> {
      const timeoutMs = args.boundedTimeoutMs;
      if (typeof timeoutMs !== 'number') {
        await runPromise;
        return;
      }
      const boundedTimeoutMs = timeoutMs;

      async function readRunPromiseOutcomeIfSettled(): Promise<
        | { type: 'complete' }
        | { type: 'error'; error: unknown }
        | { type: 'pending' }
      > {
        return Promise.race([
          runPromise.then(() => ({ type: 'complete' as const })).catch((error) => ({ type: 'error' as const, error })),
          new Promise<{ type: 'pending' }>((resolve) => {
            const timer = setTimeout(() => resolve({ type: 'pending' }), 0);
            timer.unref?.();
          }),
        ]);
      }

      while (true) {
        let timeout: ReturnType<typeof setTimeout> | null = null;
        const outcome = await Promise.race([
          runPromise.then(() => ({ type: 'complete' as const })).catch((error) => ({ type: 'error' as const, error })),
          new Promise<{ type: 'timeout' }>((resolve) => {
            timeout = setTimeout(() => resolve({ type: 'timeout' }), boundedTimeoutMs);
            timeout.unref?.();
          }),
        ]);
        if (timeout) clearTimeout(timeout);

        if (outcome.type === 'complete') return;
        if (outcome.type === 'error') throw outcome.error;

        const livenessProbe = await probeTurnLiveness();
        if (
          livenessProbe
          && typeof livenessProbe === 'object'
          && (livenessProbe as { active?: unknown }).active === true
        ) {
          logger.debug('[ExecutionRuns] bounded timeout elapsed while backend turn is still active', {
            runId,
            callId,
            sidechainId,
            timeoutMs: boundedTimeoutMs,
            livenessProbe,
          });
          continue;
        }

        const finalOutcome = await readRunPromiseOutcomeIfSettled();
        if (finalOutcome.type === 'complete') return;
        if (finalOutcome.type === 'error') throw finalOutcome.error;

        void runPromise.catch(() => {});
        throw createExecutionRunTimeoutError({
          timeoutMs: boundedTimeoutMs,
          errorCode: 'provider_inactivity_timeout',
          livenessProbe,
        });
      }
    }

    async function consumeHeldChildJobs(): Promise<void> {
      // The provider inactivity deadline applies to provider turns. Jobs have their own terminal signal.
      while (backendCtrl.heldChildJobs && !backendCtrl.cancelled) {
        const job = await readExecutionRunControllerHeldChildTerminal(backendCtrl);
        if (!job || !isExecutionRunControllerCurrent({ runId, controller: backendCtrl, controllers: args.controllers })) return;
        await waitForRunPromise(runTurnWithLiveInterventions({
          text: `Managed child job ${job.id} finished with status ${job.status}. Log: ${job.log}`,
        }, true));
      }
    }

    await waitForRunPromise(runPromise);
    await consumeHeldChildJobs();

    if (backendCtrl.cancelled) {
      return;
    }

    // The profile decodes this exact text and masks the prose of its decoded result while the
    // registered secrets are live; the sidechain line below goes through the message writer.
    const rawText = backendCtrl.buffer.trim();
    const finishedAtMs = args.getNowMs();
    let completion = completeAnswer(rawText, finishedAtMs);

    const errorCode = (completion as any)?.toolResultOutput?.error?.code;
    const shouldRepair =
      completion.status === 'failed'
      && errorCode === 'invalid_output'
      && typeof profile.buildInvalidOutputRepairPrompt === 'function';

    if (shouldRepair) {
      const repairPrompt = profile.buildInvalidOutputRepairPrompt?.({ start, rawText }) ?? [
        'Your previous response did not include the required final JSON object.',
        'Do not wrap it in markdown code fences. Do not include any extra text before or after the JSON.',
        '',
        'Content to convert:',
        rawText,
      ].join('\n');

      // Reset buffers so the second pass is parsed deterministically.
      backendCtrl.buffer = '';
      backendCtrl.sidechainStreamBuffer = '';
      backendCtrl.sidechainStreamKey = '';
      backendCtrl.turnInFlight = false;

      await runTurnWithLiveInterventions({ text: repairPrompt });
      await consumeHeldChildJobs();
      if (backendCtrl.cancelled) return;

      const repairedRawText = backendCtrl.buffer.trim();
      completion = completeAnswer(repairedRawText, finishedAtMs);
    }

    // The Run is over from here on: a message that comes now goes back to its sender instead of to the Agent.
    backendCtrl.boundedInput = undefined;

    const sidechainMessage = describeAnswer(rawText, completion);
    // Its last line is written from here, so an end of the Run has no text left to keep.
    backendCtrl.buffer = '';

    const streamed =
      Boolean(backendCtrl.streamWriter)
      && backendCtrl.sidechainStreamBuffer.trim().length > 0;
    const shouldEmitFinalSidechainMessageWhenStreamed = profile.emitFinalSidechainMessageWhenStreamed === true;
    const answeredTurnId = readUnansweredTurnId();
    const publishReply = answeredTurnId ? args.publishInputReply : undefined;
    const publishFinalLine = !streamed || shouldEmitFinalSidechainMessageWhenStreamed;
    let storingError: ReturnType<typeof createExecutionRunTranscriptCustodyError> | undefined;
    /** The work is done: a row this computer can't store is reported beside the result, not instead of it. */
    const storeAnswer = async (store: () => Promise<void>): Promise<void> => {
      try {
        await store();
      } catch (error) {
        if (backendCtrl.cancelled) throw error;
        storingError = createExecutionRunTranscriptCustodyError();
        logger.warn('[ExecutionRuns] A finished answer could not be stored in the transcript', {
          runId, code: projectExecutionRunError(error, { runId }).code,
        });
      }
    };
    if (shouldMaterializeInTranscript && (!publishReply || completion.status === 'failed') && publishFinalLine) {
      const meta = projectSideQuestionTranscriptMeta(args.runs?.get(runId));
      await storeAnswer(() => args.sendAcp(args.parentProvider,
        { type: 'message', message: sidechainMessage, sidechainId }, meta ? { meta } : undefined));
    }

    await backendCtrl.streamWriter?.flushAll({ reason: 'turn-end' });
    const completionOutput = completion.toolResultOutput
      && typeof completion.toolResultOutput === 'object'
      && !Array.isArray(completion.toolResultOutput)
        ? completion.toolResultOutput as Record<string, unknown>
        : null;
    const completionOutputError = completionOutput?.error
      && typeof completionOutput.error === 'object'
      && !Array.isArray(completionOutput.error)
        ? completionOutput.error as Record<string, unknown>
        : null;
    const completionErrorCode = typeof completionOutputError?.code === 'string' && completionOutputError.code.trim()
      ? completionOutputError.code
      : 'execution_run_failed';
    const completionErrorMessage = typeof completionOutputError?.message === 'string' && completionOutputError.message.trim()
      ? completionOutputError.message
      : completion.summary;
    const completionError = completion.status === 'failed'
      ? { code: completionErrorCode, message: completionErrorMessage } : undefined;

    if (params.localInputId && exactTurnId && repliedTurnId !== exactTurnId) {
      const output = completion.toolResultOutput;
      const result: ExecutionRunTurnResultV1 | null = completion.status !== 'succeeded'
        ? null
        : buildExecutionRunTurnResult(params.resultContract, output === undefined ? '' : output as JsonValue);
      backendCtrl.lastInputTurn = {
        turnId: exactTurnId,
        // A message steered into this same turn shares its result.
        inputIds: [backendCtrl.currentInputTurn, backendCtrl.lastInputTurn]
          .find(turn => turn?.turnId === exactTurnId)?.inputIds ?? [params.localInputId],
        state: completion.status === 'succeeded' ? 'completed' : 'failed',
        ...(completionError ? { error: completionError } : {}),
        ...(result ? { result } : {}),
      };
      backendCtrl.currentInputTurn = undefined;
      const run = args.runs?.get(runId);
      if (run && backendCtrl.inputTurnOccurrenceId) {
        args.runs!.set(runId, {
          ...run,
          inputTurns: { occurrenceId: backendCtrl.inputTurnOccurrenceId, last: projectExecutionRunInputTurn(backendCtrl.lastInputTurn) },
        });
      }
      args.onPublicStateUpdated?.(runId);
    }

    if (answeredTurnId && publishReply) {
      await storeAnswer(async () => {
        let result: Parameters<typeof publishReply>[0]['result'];
        if (completion.status === 'failed') {
          result = { kind: 'failed' };
        } else if (!shouldMaterializeInTranscript) {
          result = { kind: 'terminal_no_result' };
        } else if (streamed && (recoveredTurnOpen || streamedAnswer) && (!publishFinalLine || backendCtrl.sidechainStreamBuffer.trim() === sidechainMessage)) {
          if (!streamedAnswer?.localId) throw createExecutionRunTranscriptCustodyError();
          result = { kind: 'streamed', localId: streamedAnswer.localId, ...(streamedAnswer.awaitsHome ? { awaitsHome: true } : {}) };
        } else {
          const meta = projectSideQuestionTranscriptMeta(args.runs?.get(runId));
          result = { kind: 'message', text: sidechainMessage, ...(meta ? { meta } : {}) };
        }
        await publishReply({ turnId: answeredTurnId, finishedAtMs, result });
      });
    }

    await args.finishRun(
      runId,
      {
        status: completion.status,
        summary: completion.summary,
        finishedAtMs,
        ...(completionError ? { error: completionError }
          : storingError ? { error: { code: storingError.code, message: storingError.message } } : {}),
      },
      {
        output: completion.toolResultOutput,
        ...(completion.status === 'failed' ? { isError: true } : {}),
        meta: completion.toolResultMeta,
      },
      completion.structuredMeta,
    );
  } catch (e) {
    if (backendCtrl.cancelled && (!args.initialInputAdmission || initialInputAdmissionSettled)) return;
    const error = projectExecutionRunError(e, { runId: args.runId });
    terminalFailure = Object.assign(createExecutionRunCodedError(error.code, error.message), error);
    rejectInitialInputAdmission(terminalFailure);
    if (backendCtrl.cancelled) return;
    if (params.localInputId && backendCtrl.currentInputTurn) {
      backendCtrl.lastInputTurn = {
        ...backendCtrl.currentInputTurn,
        state: 'failed',
        error,
      };
      backendCtrl.currentInputTurn = undefined;
      const run = args.runs?.get(runId);
      if (run && backendCtrl.inputTurnOccurrenceId) {
        args.runs!.set(runId, {
          ...run,
          inputTurns: { occurrenceId: backendCtrl.inputTurnOccurrenceId, last: projectExecutionRunInputTurn(backendCtrl.lastInputTurn) },
        });
      }
      args.onPublicStateUpdated?.(runId);
    }
    const failedInputTurn = backendCtrl.lastInputTurn;
    if (failedInputTurn?.state === 'failed') {
      try {
        await args.publishInputReply?.({ turnId: failedInputTurn.turnId, finishedAtMs: args.getNowMs(), result: { kind: 'failed' } });
      } catch (replyError) {
        logger.debug('[ExecutionRuns] failed input reply is unavailable', replyError);
      }
    }
    const message = error.message;
    if (isExecutionRunTimeoutError(e)) {
      backendCtrl.cancelled = true;
      // As with explicit Stop, provider cancellation cannot gate host terminal
      // truth or budget retirement after the timeout has already been decided.
      const runtimeId = backendCtrl.runtimeId;
      if (runtimeId) {
        void Promise.resolve()
          .then(() => backendCtrl.backend.cancel(runtimeId))
          .catch(() => undefined);
      }
      await backendCtrl.streamWriter?.flushAll({ reason: 'abort', interruptedReason: message });
      const finishedAtMs = args.getNowMs();
      const livenessProbe = e && typeof e === 'object' ? (e as ExecutionRunTimeoutError).livenessProbe : null;
      await args.finishRun(
        runId,
        { status: 'timeout', summary: message, finishedAtMs, error },
        {
          output: {
            status: 'timeout',
            summary: message,
            runId,
            callId,
            sidechainId,
            finishedAtMs,
            startedAtMs,
            error,
            ...(livenessProbe === undefined ? {} : { livenessProbe }),
          },
          isError: true,
        },
      );
      return;
    }
    await backendCtrl.streamWriter?.flushAll({ reason: 'abort', interruptedReason: message });
    const finishedAtMs = args.getNowMs();
    await args.finishRun(
      runId,
      { status: 'failed', summary: message, finishedAtMs, error },
      {
        output: {
          status: 'failed',
          summary: message,
          runId,
          callId,
          sidechainId,
          finishedAtMs,
          startedAtMs,
          error,
        },
        isError: true,
      },
    );
  } finally {
    backendCtrl.finishedAnswer?.settled.resolve();
    rejectInitialInputAdmission(new Error('Execution run stopped before input admission'));
    await settleExecutionRunController({
      runId,
      controller: backendCtrl,
      controllers: args.controllers,
      failure: terminalFailure,
    });
    // `finishRun` publishes while the terminal controller still owns cleanup,
    // so publish once more after retirement to expose the canonical
    // controller-less recovery lifecycle instead of leaving clients on
    // `recovering` until their next manual fetch.
    args.onPublicStateUpdated?.(runId);
  }
}
