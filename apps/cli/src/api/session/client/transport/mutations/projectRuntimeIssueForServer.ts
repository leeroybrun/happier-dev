import {
    readSessionStartupFailurePreview,
    type SessionRuntimeIssueV1,
} from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import { readSessionModelTransitionFailureStatus } from '@happier-dev/protocol/sessions/control/modelTransitionV1';
import { INPUT_STOPPED_BEFORE_READ } from '@happier-dev/protocol/sessions/messages/pendingDeliveryBlockedReason';
import { createProviderErrorV1, ProviderErrorCodeV1Schema } from '@happier-dev/protocol/providers/errors';
import { classifyProviderLimitEvidence } from '@happier-dev/plugin-sdk/connected-accounts';

import { projectNativeStartupFailureCauseMessage, projectNativeTurnFailureReason } from '@/agent/runtime/session/errors/nativeStartupFailureDetail';
import {
    INPUT_REFUSED_PREVIEW,
    INPUT_STOPPED_PREVIEW,
    PROVIDER_REQUEST_REFUSED_PREVIEW,
    presentRefusedInput,
    SESSION_RUNTIME_ISSUE_PREVIEW_BY_SOURCE,
    presentNativeSessionSignInPreview,
    presentSessionTeamCredentialRefusalPreview,
    presentSessionRuntimeIssueSourcePreview,
    SESSION_TEAM_ACCOUNT_NOT_RESTORED_PREVIEW,
} from '@/agent/runtime/session/errors/sessionRuntimeIssuePreview';
import { presentProviderCliRefusal } from '@/providers/lifecycle/presentProviderCliRefusal';

/** Sources whose published line says only that something failed. */
const REASON_SOURCES: ReadonlySet<SessionRuntimeIssueV1['source']> = new Set(
    ['agent_session_error', 'agent_status_error', 'usage_limit', 'stream_error', 'agent_process_exit'] as const);

/**
 * What the Agent itself said, redacted, for the person's transcript or Run read: why it could not start, or why it
 * failed a turn or refused a message where the published line names no cause. `line` is the sentence to show; it keeps
 * what the published line adds. `published` is this issue's projection below, which never carries the reason.
 */
export function readNativeFailureReason(
    issue: SessionRuntimeIssueV1, published: SessionRuntimeIssueV1,
): Readonly<{ reason: string; line: string }> | undefined {
    const startup = projectNativeStartupFailureCauseMessage(issue.failureCause);
    if (startup) return { reason: startup, line: startup };
    const isRefusal = published.inputRejected === true || published.sanitizedPreview === PROVIDER_REQUEST_REFUSED_PREVIEW;
    const unexplained = isRefusal || (REASON_SOURCES.has(issue.source)
            && published.sanitizedPreview === SESSION_RUNTIME_ISSUE_PREVIEW_BY_SOURCE[published.source]);
    const reason = unexplained ? projectNativeTurnFailureReason(issue.failureCause) : undefined;
    if (!reason) return undefined;
    // The Agent's words may not name the limit.
    return { reason, line: published.inputRejected ? presentRefusedInput(reason)
        : published.source === 'usage_limit' ? `${published.sanitizedPreview}: ${reason}` : reason };
}

/** Publish recovery facts and host-authored guidance without forwarding native diagnostics. */
export function projectRuntimeIssueForServer({ inputRejected: refused, ...issue }: SessionRuntimeIssueV1): SessionRuntimeIssueV1 {
    // A known start reason explains a refused message; only its own reader sees that text.
    const inputRejected = projectNativeStartupFailureCauseMessage(issue.failureCause) ? undefined : refused;
    const providerCode = ProviderErrorCodeV1Schema.safeParse(issue.code);
    const providerCause = providerCode.success ? providerCode : ProviderErrorCodeV1Schema.safeParse(issue.failureCause?.code);
    const limit = issue.source === 'agent_session_error' ? classifyProviderLimitEvidence({ code: issue.code }) : null;
    const source = limit?.category === 'usage_limit' && limit.provenance.kind === 'structured' ? 'usage_limit' : issue.source;
    // Rebuild only the closed code's presentation: no native prose or binding context crosses this boundary.
    const teamReason = issue.teamCredential?.reasonCode
        ?? (source === 'team_credential' && issue.failureCause?.code === 'team_credential_usage_limit' ? issue.failureCause.code : undefined);
    const staticPreview = (teamReason ? presentSessionTeamCredentialRefusalPreview(teamReason, issue.teamCredential?.usageLimit?.resetsAtUtc) : null)
        ?? (readSessionModelTransitionFailureStatus(issue.code) === 'team_account_not_restored' ? SESSION_TEAM_ACCOUNT_NOT_RESTORED_PREVIEW : null)
        ?? (issue.code === INPUT_STOPPED_BEFORE_READ ? INPUT_STOPPED_PREVIEW : null)
        ?? readSessionStartupFailurePreview(issue.code, null, issue.failureCause)
        ?? presentNativeSessionSignInPreview(issue)
        ?? (providerCause.success ? presentProviderCliRefusal(createProviderErrorV1(providerCause.data)).slice(0, 2).join(' ') : null)
        ?? presentSessionRuntimeIssueSourcePreview(source, issue.failureCause, inputRejected, issue.usageLimit);
    // Readers localize the closed line from this fact, so it travels only with that line.
    const refusal = inputRejected && staticPreview === INPUT_REFUSED_PREVIEW ? { inputRejected } : {};
    if (source === issue.source && !issue.agentProcessExitAfterSwitch && !issue.failureCause?.providerErrorMessage
        && (issue.sanitizedPreview === staticPreview || (!inputRejected && !issue.sanitizedPreview))) return { ...issue, ...refusal };
    const { agentProcessExitAfterSwitch: _nativeExit, failureCause, ...publicIssue } = issue;
    const projected = {
        ...publicIssue,
        source,
        ...refusal,
        ...(inputRejected || issue.sanitizedPreview || source !== issue.source ? { sanitizedPreview: staticPreview } : {}),
    };
    if (!failureCause) return projected;
    const { providerErrorMessage: _nativeMessage, ...publicCause } = failureCause;
    return { ...projected, failureCause: publicCause };
}
