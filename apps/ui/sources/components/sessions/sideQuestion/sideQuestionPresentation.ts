import { isActionOutcomeUnknownErrorCodeV1, type ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { ExecutionRunPublicState } from '@happier-dev/protocol/execution/runs/responseSchemas';
import type { ExecutionRunLifecycleV1 } from '@happier-dev/protocol/execution/runs/executionRunLifecycleV1';
import { LlmTaskRunnerResolutionWireV1Schema } from '@happier-dev/protocol/llm/tasks/llmTaskRunnerSelection';
import { readSessionRuntimeIssueNativeAuthAgentId } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import { SPAWN_SESSION_ERROR_CODES } from '@happier-dev/protocol/spawnSession';

import { presentExecutionRunFailure } from '@/components/sessions/presentation/sessionRuntimeIssuePresentation';
import type {
  SideQuestionFailure,
  SideQuestionPhase,
  SideQuestionStatus,
} from '@/sync/domains/session/subagents/sideQuestions/sideQuestionStatus';
import { resolveActionExecutionErrorMessage } from '@/sync/ops/actions/resolveActionExecutionFailureMessage';
import { t } from '@/text';

/** The one fix a failed side question offers beside its cause line (lab btw-1129 Copy, "Failures"). */
export type SideQuestionFix =
  | 'ask_again'
  | 'try_again'
  | 'sign_in'
  | 'change_runner';

/** Codes the start owner (`SPAWN_SESSION_ERROR_CODES`) uses when the answering Agent cannot run on that Machine. */
const RUNNER_UNAVAILABLE_CODES: ReadonlySet<string> = new Set([
  SPAWN_SESSION_ERROR_CODES.AGENT_CLI_MISSING,
  SPAWN_SESSION_ERROR_CODES.AGENT_CLI_NOT_READY,
  SPAWN_SESSION_ERROR_CODES.BACKEND_DISABLED,
  'LLM_TASK_RUNNER_UNAVAILABLE',
]);

/** Why a question didn't start, in the words of the choice that failed; other causes keep their owner's sentence. */
export function presentSideQuestionRefusal(refusal: ActionExecuteFailure): string {
  if (refusal.errorCode === 'execution_run_target_not_selected') return t('sideQuestion.noComputer');
  const runner = LlmTaskRunnerResolutionWireV1Schema.safeParse(refusal.details);
  if (runner.success && !runner.data.ok) {
    return t(runner.data.reason === 'no_ready_agent' ? 'llmTaskRunner.noReadyAgent' : 'llmTaskRunner.noMatchingModel');
  }
  if (isActionOutcomeUnknownErrorCodeV1(refusal.errorCode)) return t('sideQuestion.failed');
  return resolveActionExecutionErrorMessage(refusal, t('sideQuestion.failed'));
}

/**
 * Why a question that started has no answer; offline has its own line (it names the Machine). A question changes
 * nothing, so one whose end was lost is simply asked again rather than "check before trying again".
 */
export function presentSideQuestionFailure(status: Pick<SideQuestionStatus, 'phase' | 'failure'>): string | null {
  if (status.phase === 'stopped') return t('sideQuestion.stopped');
  if (status.phase !== 'failed') return null;
  if (!status.failure || isActionOutcomeUnknownErrorCodeV1(status.failure.code)) return t('sideQuestion.failed');
  return presentExecutionRunFailure(status.failure)?.message ?? t('sideQuestion.failed');
}

/**
 * Chooses the single fix from the typed cause. `signInAvailable` is the sign-in owner's own answer
 * (`createSessionAgentSignInRoute` resolved a route), so this never offers a sign-in that cannot run.
 * Null while nothing failed.
 */
export function resolveSideQuestionFix(
  input: Readonly<{
    phase: SideQuestionPhase;
    failure: SideQuestionFailure | null;
    refusal: ActionExecuteFailure | null;
    signInAvailable: boolean;
  }>,
): SideQuestionFix | null {
  if (input.refusal)
    return RUNNER_UNAVAILABLE_CODES.has(input.refusal.errorCode)
      ? 'change_runner'
      : 'try_again';
  if (input.phase === 'stopped') return 'ask_again';
  if (input.phase === 'offline') return 'try_again';
  if (input.phase !== 'failed') return null;
  if (input.signInAvailable) return 'sign_in';
  if (input.failure && (RUNNER_UNAVAILABLE_CODES.has(input.failure.code)
    || input.failure.code === SPAWN_SESSION_ERROR_CODES.AGENT_SIGNED_OUT
    || readSessionRuntimeIssueNativeAuthAgentId(input.failure.runtimeIssueV1))) return 'change_runner';
  return 'try_again';
}

/**
 * Whether "Continue as side chat" is offered: an answered question, or a stopped one whose Run host still holds a
 * continuation (`lifecycle` recoverable, the Run owner's own resumable reading). The promote Action decides the rest
 * and its typed refusal is shown as is.
 */
export function canContinueSideQuestionAsSideChat(
  phase: SideQuestionPhase,
  lifecycle: ExecutionRunLifecycleV1 | null | undefined,
): boolean {
  if (phase === 'answered') return true;
  return phase === 'stopped'
    && (lifecycle?.state === 'recoverable' || lifecycle?.state === 'recoverable_with_input');
}

export function presentSideQuestionFix(fix: SideQuestionFix): string {
  switch (fix) {
    case 'ask_again':
      return t('sideQuestion.askAgain');
    case 'try_again':
      return t('sideQuestion.tryAgain');
    case 'sign_in':
      return t('sideQuestion.signIn');
    case 'change_runner':
      return t('sideQuestion.changeRunner');
  }
}

/**
 * The caption's context half: how the Run that answered actually got the conversation, as its owner recorded it
 * (`sideQuestionContextMode`). Absent before context selection settles or on older Runs: no words, never a guess
 * from settings.
 */
export function presentSideQuestionContext(
  mode: ExecutionRunPublicState['sideQuestionContextMode'],
): string | null {
  switch (mode) {
    case 'native_fork':
      return t('sideQuestion.contextNativeFork');
    case 'replay':
      return t('sideQuestion.contextReplay');
    case 'none':
      return t('sideQuestion.contextNone');
    default:
      return null;
  }
}

/** "Opus 5.5 · Forked from this conversation": the answering model, then its context path; either may be absent. */
export function joinSideQuestionCaption(
  model: string | null | undefined,
  context: string | null,
): string | null {
  const parts = [model?.trim() || null, context].filter(
    (part): part is string => Boolean(part),
  );
  return parts.length > 0 ? parts.join(' · ') : null;
}
