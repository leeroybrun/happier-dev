import type { ActionExecuteResult } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { ActionExecutorContext, ActionOperationDomainRefV1 } from '@happier-dev/protocol';
import { ACTION_OPERATION_PROGRESS_LABEL_MAX_LENGTH_V1, type FiniteCommandFailureDetailsV1 } from '@happier-dev/protocol/actions/operations/v1';
import { isAcceptedCommandExitCodeV1 } from '@happier-dev/protocol/workflows/commandOutputV1';
import type { TerminalPtyCustody, TerminalPtyEnsureInput, TerminalPtySessionManager } from './sessions';

export type HostFiniteTerminalOperation = Pick<ActionExecutorContext,
  'actionRequestId' | 'operationAcceptance' | 'operationCancellation' | 'operationProgress' | 'operationOwnerUpdate'> & Readonly<{ signal: AbortSignal }>;
export type HostFiniteTerminalOutcome = Readonly<{
  kind: 'no_launch' | 'process_settled' | 'outcome_uncertain';
  result: ActionExecuteResult;
  terminalId?: string;
}>;

/** Shared finite launch/cancellation/output lifetime. Domain admission and
 * attachment projection remain with the calling machine or Project owner. */
export async function executeHostFiniteTerminalProcess(input: Readonly<{
  operation: HostFiniteTerminalOperation;
  terminalSessions: Pick<TerminalPtySessionManager, 'ensure' | 'waitForExit' | 'requestStop' | 'observeOutput'>;
  requesterAccountId: string;
  terminalCustody?: TerminalPtyCustody;
  terminalKey: string;
  launch: Readonly<{ command: string; args: readonly string[]; cwd: string; env: Readonly<Record<string, string>>; windowsVerbatimArguments?: boolean }>;
  authorizedNativeLaunch?: TerminalPtyEnsureInput['authorizedNativeLaunch'];
  nativeExecutionIdentity?: TerminalPtyEnsureInput['nativeExecutionIdentity'];
  signal?: AbortSignal;
  progress: Readonly<{ phase: string; label: string; current?: number; total?: number }>;
  failureCode: string;
  failureStep?: number;
  successExitCodes?: readonly number[];
  attachment(observation: Readonly<{ terminalId: string; exitCode?: number }>): ActionOperationDomainRefV1;
}>): Promise<HostFiniteTerminalOutcome> {
  const signal = input.signal ?? input.operation.signal;
  const failure = (kind: HostFiniteTerminalOutcome['kind'], code: string, terminalId?: string, details?: unknown): HostFiniteTerminalOutcome => ({
    kind, result: { ok: false, errorCode: code, error: code,
      ...(input.operation.actionRequestId ? { requestId: input.operation.actionRequestId } : {}),
      ...(details === undefined ? {} : { details }) }, ...(terminalId ? { terminalId } : {}),
  });
  if (signal.aborted) return failure('no_launch', 'cancelled');
  let terminal: Awaited<ReturnType<TerminalPtySessionManager['ensure']>>;
  try {
    if (signal.aborted) return failure('no_launch', 'cancelled');
    terminal = await input.terminalSessions.ensure({ terminalKey: input.terminalKey, cwd: input.launch.cwd,
      requesterAccountId: input.requesterAccountId, holdUntilExit: true, signal,
      ...(input.terminalCustody ? { custody: input.terminalCustody } : {}),
      ...(input.authorizedNativeLaunch ? { authorizedNativeLaunch: input.authorizedNativeLaunch } : {}),
      ...(input.nativeExecutionIdentity ? { nativeExecutionIdentity: input.nativeExecutionIdentity } : {}),
      launchProcess: { file: input.launch.command, args: input.launch.args, env: input.launch.env,
        ...(input.launch.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}) },
    });
  } catch { return failure('outcome_uncertain', 'outcome_uncertain'); }
  if (!terminal.ok) {
    // Native PTY startup already distinguishes failure before its accepted
    // marker. An accepted payload's ordinary nonzero exit needs no new probe.
    const nativeRefusal = terminal.errorCode === 'terminal_spawn_failed' && !signal.aborted
      ? await input.authorizedNativeLaunch?.onNativeLaunchFailure?.() : undefined;
    return failure('no_launch', nativeRefusal ?? terminal.errorCode);
  }
  input.operation.operationOwnerUpdate?.update({ state: 'running', progress: input.progress,
    domainRef: input.attachment({ terminalId: terminal.terminalId }) });
  const unsubscribeOutput = input.terminalSessions.observeOutput({ terminalId: terminal.terminalId,
    maxLength: ACTION_OPERATION_PROGRESS_LABEL_MAX_LENGTH_V1,
    onOutput: label => {
      if (!signal.aborted) input.operation.operationProgress?.update({ label });
    },
  });
  const stop = () => {
    input.operation.operationProgress?.update({ phase: 'stopping', label: 'Stopping command' });
    void input.terminalSessions.requestStop({ terminalId: terminal.terminalId }).then(observation => {
      if (observation.kind === 'unconfirmed' || observation.kind === 'unavailable') {
        input.operation.operationOwnerUpdate?.update({ observation: {
          kind: observation.kind === 'unconfirmed' ? 'stop_unconfirmed' : 'outcome_uncertain',
          code: observation.kind === 'unconfirmed' ? 'stop_unconfirmed' : 'outcome_uncertain',
        } });
      }
    }).catch(() => input.operation.operationOwnerUpdate?.update({ observation: { kind: 'stop_unconfirmed', code: 'stop_unconfirmed' } }));
  };
  const cancellation = input.operation.operationCancellation;
  const unsubscribe = cancellation?.onRequest(stop);
  const onAbort = () => { if (!cancellation || !input.operation.signal.aborted) stop(); };
  signal.addEventListener('abort', onAbort, { once: true });
  if (signal.aborted) stop();
  let observation: Awaited<ReturnType<TerminalPtySessionManager['waitForExit']>>;
  try {
    // Stop is a request. Only this same terminal's physical settlement can
    // release the accepted operation; caller abort does not cancel this wait.
    observation = await input.terminalSessions.waitForExit({ terminalId: terminal.terminalId,
      onOutcomeUncertain: () => input.operation.operationOwnerUpdate?.update({ observation: { kind: 'outcome_uncertain', code: 'outcome_uncertain' } }) });
  } catch { return failure('outcome_uncertain', signal.aborted ? 'stop_unconfirmed' : 'outcome_uncertain', terminal.terminalId); }
  finally { signal.removeEventListener('abort', onAbort); unsubscribe?.(); unsubscribeOutput(); }
  if (observation.kind === 'unavailable') return failure('outcome_uncertain', signal.aborted ? 'stop_unconfirmed' : 'outcome_uncertain', terminal.terminalId);
  const exitSignal = observation.exit.signal;
  // A PTY may report a placeholder code alongside an actual signal.
  const exitCode = exitSignal ? null : observation.exit.exitCode;
  input.operation.operationOwnerUpdate?.update({ domainRef: input.attachment({ terminalId: terminal.terminalId,
    ...(exitCode !== null ? { exitCode } : {}) }) });
  if (signal.aborted || observation.terminationCause === 'stop_requested') return failure('process_settled', 'cancelled', terminal.terminalId);
  if (exitCode === null || !isAcceptedCommandExitCodeV1(exitCode, input.successExitCodes)) {
    const details: FiniteCommandFailureDetailsV1 = { kind: 'finiteCommand', phase: input.progress.phase,
      ...(input.failureStep === undefined ? {} : { step: input.failureStep }),
      exitCode, signal: exitSignal };
    return failure('process_settled', input.failureCode, terminal.terminalId, details);
  }
  return { kind: 'process_settled', terminalId: terminal.terminalId, result: { ok: true, result: { kind: 'success' } } };
}
