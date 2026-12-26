import {
  readSessionRuntimeIssueNativeAuthAgentId,
  readSessionStartupFailurePreview,
  TEAM_CREDENTIAL_FAILURE_PREVIEW,
  type SessionRuntimeIssueSourceV1,
  type SessionRuntimeIssueV1,
  type SessionRuntimeTeamCredentialDenialDetailsV1,
} from '@happier-dev/protocol/sessions/control/runtimeIssueV1';

import { resolveAgentDisplayTitle } from '@/agent/catalog/agentDisplayTitle';

export function presentNativeSessionSignInPreview(issue: Pick<SessionRuntimeIssueV1, 'code' | 'source' | 'agentId'>): string | null {
  const agentId = readSessionRuntimeIssueNativeAuthAgentId(issue);
  if (!agentId) return null;
  const title = resolveAgentDisplayTitle(agentId);
  return title ? `Sign in to ${title} or choose a ${title} account.` : 'Sign in to the Agent or choose an account.';
}

/** CLI and transcript readers without a model picker still need a recovery step. */
export function presentSessionTeamCredentialRefusalPreview(
  reason: SessionRuntimeTeamCredentialDenialDetailsV1['reasonCode'],
  resetsAtUtc?: string,
): string {
  if (reason === 'team_credential_usage_limit') {
    return `${SESSION_RUNTIME_ISSUE_PREVIEW_BY_SOURCE.usage_limit}.${resetsAtUtc ? ` Resets ${resetsAtUtc}.` : ''}`;
  }
  if (reason === 'request_constraint_unsupported') {
    return 'This shared connection can’t apply its reasoning limits to the request’s reasoning settings.';
  }
  const preview = readSessionStartupFailurePreview(reason);
  return preview && preview !== TEAM_CREDENTIAL_FAILURE_PREVIEW
    ? preview
    : `${TEAM_CREDENTIAL_FAILURE_PREVIEW} (${reason}). Choose another model.`;
}

/** Closed source summaries are safe for both private issues and server-readable status. */
export const SESSION_RUNTIME_ISSUE_PREVIEW_BY_SOURCE = {
  agent_status_error: 'Provider reported an error',
  agent_process_exit: 'Provider process exited',
  agent_process_exit_after_switch: 'Provider process exited after connected-service switch',
  agent_session_error: 'Provider session failed',
  usage_limit: 'Usage limit reached',
  team_credential: TEAM_CREDENTIAL_FAILURE_PREVIEW,
  auth_error: 'Authentication failed',
  dependency_failure: 'Provider dependency failed',
  stream_error: 'Provider stream failed',
  permission_blocked: 'Permission blocked',
  unknown: 'Session runtime failed',
} as const satisfies Record<SessionRuntimeIssueSourceV1, string>;

/** What a refused message says when nothing more specific is known. */
export const INPUT_REFUSED_PREVIEW = 'This message was not accepted. Change it, then send again.';
/** The same line with the Agent's own reason, for the sender only. */
export function presentRefusedInput(reason: string): string {
  return `This message was not accepted: ${reason.replace(/[.\s]+$/u, '')}. Change it, then send again.`;
}
/** What a message says when the person stopped the turn before the Agent read it. */
export const INPUT_STOPPED_PREVIEW = 'Not sent: the turn was stopped';

/** The way on after a refused model switch, when the Session's Team account only opens new Sessions. */
export const SESSION_TEAM_ACCOUNT_NOT_RESTORED_PREVIEW =
  'This session can’t go back to its Team model. Choose another model, or start a new session with the Team model.';

export const PROVIDER_REQUEST_REFUSED_PREVIEW = 'The provider refused this request. Check what your plan and region allow there, or choose another model.';

const ACP_TERMINAL_PREVIEWS: Readonly<Record<string, string>> = Object.freeze({
  acp_stop_refusal: 'The agent refused to answer.',
  acp_stop_max_tokens: 'The agent stopped at its output limit.',
  acp_stop_max_turn_requests: 'The agent stopped at its request limit.',
});

export function readAcpTerminalPreview(code: string | undefined): string | undefined {
  return code && Object.hasOwn(ACP_TERMINAL_PREVIEWS, code) ? ACP_TERMINAL_PREVIEWS[code] : undefined;
}

/** The closed line for an issue without a more specific one. */
export function presentSessionRuntimeIssueSourcePreview(
  source: SessionRuntimeIssueSourceV1,
  failureCause?: Pick<NonNullable<SessionRuntimeIssueV1['failureCause']>, 'httpStatus' | 'phase' | 'providerErrorCode' | 'failureReason'>,
  inputRejected?: true,
  usageLimit?: SessionRuntimeIssueV1['usageLimit'],
): string {
  if (failureCause?.failureReason === 'capacity' || usageLimit?.limitCategory === 'capacity') {
    return 'The provider is at capacity. Try again shortly.';
  }
  if (source === 'agent_session_error' || source === 'agent_status_error') {
    const terminalPreview = failureCause?.phase === 'turn' && readAcpTerminalPreview(failureCause.providerErrorCode);
    if (terminalPreview) return terminalPreview;
    if (failureCause?.failureReason === 'plan') {
      return 'Check whether your provider plan has ended or a payment is overdue.';
    }
    if (failureCause?.httpStatus === 429 && failureCause.failureReason === 'rate_limit') {
      return 'Too many requests. Try again shortly.';
    }
    if (failureCause?.httpStatus === 402) {
      return 'The provider refused this for billing. Add credit there, or choose another model.';
    }
    if (failureCause?.phase === 'turn' && failureCause.providerErrorCode === 'CyberPolicy') {
      return 'This content was flagged for possible cybersecurity risk.';
    }
    // A sign-in fault has its own source, so this one is about what the provider allows.
    if (failureCause?.httpStatus === 403) {
      return PROVIDER_REQUEST_REFUSED_PREVIEW;
    }
  }
  if (source === 'usage_limit' && failureCause?.providerErrorCode === 'FreeUsageLimitError') {
    return 'The free models have reached their limit. Sign in or add a key for this Agent in Settings → Agents, or choose another model.';
  }
  if (inputRejected && (source === 'agent_session_error' || source === 'agent_status_error' || source === 'unknown')) {
    return INPUT_REFUSED_PREVIEW;
  }
  return SESSION_RUNTIME_ISSUE_PREVIEW_BY_SOURCE[source];
}
