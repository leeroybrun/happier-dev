import { readClaudeJsonlRowTimestampMs } from '../../../transcripts/jsonlReplaySuppression.js';
import { randomUUID } from 'node:crypto';

import {
  buildClaudeSessionRuntimeIssue,
  buildClaudeProcessExitRuntimeIssue,
  buildClaudeRuntimeIssue,
  projectClaudeRuntimeIssueQuotaWindows,
  type ClaudeSessionRuntimeIssue,
} from '../../issues/runtimeIssues.js';
import {
  CLAUDE_UNIFIED_RUNTIME_ISSUE_TURN_STARTED_BY,
  publishClaudeUnifiedTurnFailed,
  publishClaudeUnifiedTurnStart,
  type ClaudeUnifiedRuntimeEventHandler,
} from './runtimeEvents.js';
import type { NormalizedClaudeRuntimeRateLimitMeter } from '../../../auth/services/runtime/usage.js';
import type { ClaudeRuntimeLogger } from '../../dependencies.js';

/**
 * Classified terminal-injection failure (failed_terminal exit contract, incident pid-82626):
 * the error a turn rejects with when prompt injection/provider acceptance terminally failed.
 * The stable `code` + `failureState` let host loops park-and-await-the-next-message instead of
 * treating the rejection as an opaque process-killing fatal.
 */
export class ClaudeUnifiedTerminalInjectionFailureError extends Error {
  readonly code = 'claude_unified_terminal_injection_failed';
  readonly failureState: 'failed_terminal' | 'failed_ambiguous';

  constructor(message: string, failureState: 'failed_terminal' | 'failed_ambiguous') {
    super(message);
    this.name = 'ClaudeUnifiedTerminalInjectionFailureError';
    this.failureState = failureState;
  }
}

export class ClaudeUnifiedTerminalHookActivationError extends Error {
  readonly code = 'claude_unified_terminal_hook_activation_missing';

  constructor() {
    super(
      'Claude accepted terminal input without activating Happier session hooks. '
      + 'The turn failed because permissions and lifecycle events could not be routed safely.',
    );
    this.name = 'ClaudeUnifiedTerminalHookActivationError';
  }
}

export class ClaudeUnifiedResumeIdentityMismatchError extends Error {
  readonly code = 'claude_unified_resume_identity_mismatch';
  readonly happierNativeResumeIdentityMismatch = true;

  constructor() {
    super(
      'Claude resumed a different provider session than requested. '
      + 'Prompt delivery was blocked to protect conversation continuity.',
    );
    this.name = 'ClaudeUnifiedResumeIdentityMismatchError';
  }
}

type ClaudeUnifiedFailurePublicationParams = Readonly<{
  handlers: ReadonlySet<ClaudeUnifiedRuntimeEventHandler>;
  logger: Pick<ClaudeRuntimeLogger, 'warn'>;
  publishedFailureTurnIds: Set<string>;
  sessionId: string;
  turnId: string | null;
  /**
   * Opt-in for SESSION-SCOPED failures (idle host death, readiness timeout): when no turn is
   * active, allocate one so the failure surfaces as a structured failed turn instead of a
   * silent no-op, and publish begin+fail (`turn-start` then `turn-failed`) so the session-turn
   * lifecycle — which only commits failures for turns it has seen begin — records it. Without
   * the opt-in a null/unknown turnId stays a no-op, so late or duplicate failure reports
   * cannot fabricate turns.
   */
  allocateTurnWhenIdle?: boolean;
}>;

export function publishClaudeUnifiedRecordedFailure(
  params: ClaudeUnifiedFailurePublicationParams,
  issue: ClaudeSessionRuntimeIssue,
  fallbackMessage: string,
): Error {
  const error = new Error(issue.sanitizedPreview ?? fallbackMessage);
  const allocate = params.allocateTurnWhenIdle === true;
  const turnId = params.turnId
    ?? (allocate ? `${params.sessionId}:claude-unified-idle-failure-${randomUUID()}` : null);
  if (turnId && !params.publishedFailureTurnIds.has(turnId)) {
    params.publishedFailureTurnIds.add(turnId);
    if (allocate) {
      publishClaudeUnifiedTurnStart({
        handlers: params.handlers,
        logger: params.logger,
        sessionId: params.sessionId,
        turnId,
        emittedAtMs: issue.occurredAt,
        startedBy: CLAUDE_UNIFIED_RUNTIME_ISSUE_TURN_STARTED_BY,
      });
    }
    publishClaudeUnifiedTurnFailed({
      handlers: params.handlers,
      logger: params.logger,
      sessionId: params.sessionId,
      turnId,
      issue,
    });
  }
  return error;
}

type ClaudeUnifiedTurnFailureEvidence = Readonly<{
  evidence: unknown;
  usesConfiguredProvider?: boolean;
  quotaWindows?: readonly NormalizedClaudeRuntimeRateLimitMeter[];
  fallbackMessage: string;
}>;

export function buildClaudeUnifiedTurnFailureIssue(params: ClaudeUnifiedTurnFailureEvidence): ClaudeSessionRuntimeIssue {
  return projectClaudeRuntimeIssueQuotaWindows(buildClaudeRuntimeIssue({
    evidence: params.evidence,
    usesConfiguredProvider: params.usesConfiguredProvider,
    occurredAt: params.evidence !== null && typeof params.evidence === 'object' && !Array.isArray(params.evidence)
      ? readClaudeJsonlRowTimestampMs(params.evidence as Readonly<Record<string, unknown>>) ?? Date.now() : Date.now(),
    fallbackMessage: params.fallbackMessage,
  }), params.quotaWindows ?? []);
}

export function recordClaudeUnifiedTurnFailure(params: ClaudeUnifiedFailurePublicationParams & ClaudeUnifiedTurnFailureEvidence): Error {
  return publishClaudeUnifiedRecordedFailure(params, buildClaudeUnifiedTurnFailureIssue(params), params.fallbackMessage);
}

export function recordClaudeUnifiedHookActivationFailure(
  params: ClaudeUnifiedFailurePublicationParams,
): ClaudeUnifiedTerminalHookActivationError {
  const error = new ClaudeUnifiedTerminalHookActivationError();
  publishClaudeUnifiedRecordedFailure(params, buildClaudeSessionRuntimeIssue({
    code: error.code,
    source: 'agent_session_error',
    occurredAt: Date.now(),
    agentId: 'claude',
    sanitizedPreview: error.message,
  }), error.message);
  return error;
}

export function recordClaudeUnifiedResumeIdentityMismatchFailure(
  params: ClaudeUnifiedFailurePublicationParams,
): ClaudeUnifiedResumeIdentityMismatchError {
  const error = new ClaudeUnifiedResumeIdentityMismatchError();
  publishClaudeUnifiedRecordedFailure(params, buildClaudeSessionRuntimeIssue({
    code: error.code,
    source: 'agent_session_error',
    occurredAt: Date.now(),
    agentId: 'claude',
    sanitizedPreview: error.message,
  }), error.message);
  return error;
}

export function recordClaudeUnifiedProcessExitFailure(params: ClaudeUnifiedFailurePublicationParams & Readonly<{
  exitCode: number | null;
  signal: string | null;
}>): Error {
  const issue = buildClaudeProcessExitRuntimeIssue({
    occurredAt: Date.now(),
    exitCode: params.exitCode,
    signal: params.signal,
    turnWasInFlight: params.allocateTurnWhenIdle !== true,
  });
  return publishClaudeUnifiedRecordedFailure(
    params,
    issue,
    issue.sanitizedPreview ?? 'Claude unified terminal process exited',
  );
}
