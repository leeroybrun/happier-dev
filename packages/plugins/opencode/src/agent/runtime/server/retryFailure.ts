import { parseProviderResetAt } from '@happier-dev/plugin-sdk/connected-accounts';
import { buildOpenCodeRuntimeIssue, projectOpenCodeLimitEvidence, publishOpenCodeTurnFailed, withOpenCodeReason } from './openCodeRuntimeEvents.js';
import { buildOpenCodeRetryStatusError } from './openCodeRetryStatus.js';
import {
  claimOpenCodeActiveTurnForTerminalEvent,
  type OpenCodeServerRuntimeState,
} from './state.js';
import type { OpenCodeRuntimeContext } from './runtimeContext.js';
import type { OpenCodeRuntimeEvent, OpenCodeRuntimeScope } from './runtimeEvents.js';

export async function maybeFailOnOpenCodeRetryStatus(params: Readonly<{
  ctx: OpenCodeRuntimeContext;
  publishRuntimeEvent: (event: OpenCodeRuntimeEvent) => void;
  status: unknown;
  state: OpenCodeServerRuntimeState;
  scope: OpenCodeRuntimeScope;
  stopNativeRetry: () => Promise<void>;
}>): Promise<boolean> {
  const retryError = buildOpenCodeRetryStatusError(params.status);
  if (!retryError || !params.state.activeTurnId) return false;

  const endpointUnreachable = retryError.code === 'provider_endpoint_unreachable';
  // The refusal can name when the allowance returns; OpenCode's own next attempt says nothing about it.
  const named = parseProviderResetAt({ body: { message: retryError.message }, nowMs: Date.now() });
  const limit = projectOpenCodeLimitEvidence({ code: retryError.allowanceCode, message: retryError.message },
    named.resetAtMs === null ? { resetAtMs: null, retryAfterMs: retryError.retryAfterMs ?? null } : named);
  const isUsageLimitRetry = limit.usageLimit?.limitCategory === 'usage_limit';
  const genericRetryWaitMs = retryError.retryAfterMs ?? 0;
  if (!endpointUnreachable && !isUsageLimitRetry && genericRetryWaitMs < 120_000) {
    return false;
  }

  const issue = buildOpenCodeRuntimeIssue({
    code: retryError.code,
    source: isUsageLimitRetry ? 'usage_limit' : 'agent_status_error',
    message: retryError.message,
    occurredAt: Date.now(),
    ...(endpointUnreachable ? { failureCause: {
      phase: 'turn',
      code: retryError.code,
      failureReason: 'unclassified_provider_error',
    } } : isUsageLimitRetry ? { failureCause: withOpenCodeReason({
      phase: 'turn', failureReason: 'usage_limit',
      ...(retryError.allowanceCode ? { providerErrorCode: retryError.allowanceCode } : {}),
    }, retryError.message) } : {}),
    ...(isUsageLimitRetry ? limit : {}),
    ...(isUsageLimitRetry && retryError.providerId ? { nativeProviderFailure: { providerId: retryError.providerId } } : {}),
  });
  const turnId = claimOpenCodeActiveTurnForTerminalEvent(params.state);
  if (!turnId) return false;
  params.state.currentTurnObservedMessageIds.clear();
  params.state.currentTurnObservedToolCallKeys.clear();
  await params.stopNativeRetry();
  await publishOpenCodeTurnFailed({
    publishRuntimeEvent: params.publishRuntimeEvent,
    scope: params.scope,
    turnId,
    issue,
    emittedAtMs: issue.occurredAt,
  });
  throw retryError;
}
