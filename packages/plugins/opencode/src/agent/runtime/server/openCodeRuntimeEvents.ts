import { projectPluginFailureText } from '@happier-dev/plugin-sdk';
import { projectSessionRuntimeFailureCause, projectProviderSessionFailureCause, readProviderErrorDiagnosticFacts } from '@happier-dev/plugin-sdk/sessions';
import { classifyProviderLimitEvidence, parseProviderResetAt } from '@happier-dev/plugin-sdk/connected-accounts';
import { asRecord, normalizeString, readNonBlankOpaqueIdentifier } from './openCodeParsing.js';
import { formatOpenCodeServerPromptErrorMessage } from './formatOpenCodeServerPromptErrorMessage.js';
import { isOpenCodeServerAuthFailure, OpenCodeServerHttpError } from './openCodeServerClient.js';
import { AgentRuntimeJsonValueSchema, type AgentSessionRuntimeEvent } from '@happier-dev/plugin-sdk/agents/runtime';
import type {
  OpenCodeRuntimeEvent,
  OpenCodeRuntimeIssue,
  OpenCodeRuntimeScope,
} from './runtimeEvents.js';

export type OpenCodeNativeEventInput = AgentSessionRuntimeEvent extends infer Event
  ? Event extends AgentSessionRuntimeEvent
    ? Omit<Event, 'sequence' | 'sessionId' | 'emittedAtMs'>
    : never
  : never;

export function projectOpenCodeTurnCancellationCause(
  reason: string | undefined,
): Extract<AgentSessionRuntimeEvent, { kind: 'turn-cancelled' }>['cause'] {
  return reason === 'host_shutdown'
    ? 'hostShutdown'
    : reason === 'session_dispose'
      ? 'sessionDispose'
      : reason === 'runtime_recovery'
        ? 'runtimeRecovery'
        : reason === 'user'
          ? 'user'
          : 'providerCancelled';
}

export function projectOpenCodeRuntimeScope(scope: OpenCodeRuntimeScope) {
  return scope.kind === 'session'
    ? { sessionId: scope.sessionId }
    : { executionRunId: scope.executionRunId };
}

export function buildOpenCodeRuntimeIssue(params: Readonly<{
  code: string;
  source: string;
  message?: string | null;
  occurredAt: number;
  usageLimit?: OpenCodeRuntimeIssue['usageLimit'];
  usageLimitEvidence?: OpenCodeRuntimeIssue['usageLimitEvidence'];
  nativeProviderFailure?: OpenCodeRuntimeIssue['nativeProviderFailure'];
  failureCause?: OpenCodeRuntimeIssue['failureCause'];
}>): OpenCodeRuntimeIssue {
  return {
    v: 1,
    code: params.code,
    source: params.source,
    occurredAt: params.occurredAt,
    agentId: 'opencode',
    sanitizedPreview: params.message ?? null,
    ...(params.usageLimit ? { usageLimit: params.usageLimit } : {}),
    ...(params.usageLimitEvidence ? { usageLimitEvidence: params.usageLimitEvidence } : {}),
    ...(params.nativeProviderFailure ? { nativeProviderFailure: params.nativeProviderFailure } : {}),
    ...(params.failureCause ? { failureCause: params.failureCause } : {}),
  };
}

export function projectOpenCodeLimitEvidence(
  input: unknown,
  timing: ReturnType<typeof parseProviderResetAt>,
): Pick<OpenCodeRuntimeIssue, 'usageLimit' | 'usageLimitEvidence'> {
  const { category, quotaScope, provenance, resetsNever } = classifyProviderLimitEvidence(input);
  if (category !== 'usage_limit' && category !== 'rate_limit') return {};
  return {
    usageLimit: {
      v: 1,
      ...(resetsNever ? { recoveryDecision: 'manual_intervention', resetAtMs: null, retryAfterMs: null } : timing),
      quotaScope: quotaScope === 'project' ? 'workspace' : quotaScope,
      recoverability: resetsNever ? 'manual' : 'wait',
      limitCategory: category,
    },
    ...(provenance.kind === 'stableProviderMessage' ? { usageLimitEvidence: 'terminal_text' } : {}),
  };
}

type OpenCodeFailureCause = ReturnType<typeof projectSessionRuntimeFailureCause>;

/** Events carry the model provider's own sentence, redacted, never the text of a local connection or sign-in error. */
export function withOpenCodeReason(cause: OpenCodeFailureCause, reason: string | undefined): OpenCodeFailureCause {
  if (!cause) return undefined;
  const { providerErrorMessage: _privateMessage, ...safeCause } = cause;
  return reason ? { ...safeCause, providerErrorMessage: projectPluginFailureText(new Error(reason)) } : safeCause;
}

/** The sentence in OpenCode's answer to a refused request; its JSON envelope is for logs. */
function readOpenCodeRefusalReason(error: unknown): string | undefined {
  if (!(error instanceof OpenCodeServerHttpError)) return undefined;
  const answer = (error.responseBodyPreview ?? '').replace(/^error: /iu, '');
  if (!/^[[{]/u.test(answer)) return answer || undefined;
  try {
    const body = asRecord(JSON.parse(answer) as unknown);
    return normalizeString(asRecord(body?.data)?.message) || normalizeString(body?.message) || undefined;
  } catch {
    return undefined;
  }
}

/** One diagnostic projection for Session and Execution Run input failures. */
export function createOpenCodeRuntimeDiagnostic(code: string, message?: string | null, error?: unknown,
  reason = readOpenCodeRefusalReason(error)) {
  const failureCause = withOpenCodeReason(projectSessionRuntimeFailureCause(error, 'turn_start', 'agent.turn'), reason);
  return {
    code,
    severity: 'error' as const,
    ...(message ? { message } : {}),
    ...(failureCause ? { details: { failureCause } } : {}),
  };
}

/** Normalize native history, event and prompt failures before either runtime scope projects them. */
export function buildOpenCodeProviderErrorIssue(params: Readonly<{
  code: string;
  error: unknown;
  occurredAt: number;
  phase?: NonNullable<OpenCodeRuntimeIssue['failureCause']>['phase'];
  providerId?: string | null;
}>): OpenCodeRuntimeIssue {
  const record = asRecord(params.error);
  const nativeType = typeof record?.type === 'string' ? record.type : undefined;
  const data = asRecord(record?.data);
  const rawStatus = record?.status ?? data?.status ?? record?.statusCode ?? data?.statusCode;
  const status = typeof rawStatus === 'number' ? rawStatus : Number.parseInt(normalizeString(rawStatus), 10);
  const httpStatus = Number.isInteger(status) && status >= 100 && status <= 599 ? status : null;
  let body: unknown = data?.responseBody ?? asRecord(record?.response)?.body
    ?? record?.responseBodyPreview ?? record?.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = null; }
  }
  const response = asRecord(body);
  const responseError = asRecord(response?.error);
  const vendorFacts = readProviderErrorDiagnosticFacts(response);
  const message = formatOpenCodeServerPromptErrorMessage(
    record && !(params.error instanceof Error)
      ? normalizeString(record.message) || normalizeString(data?.message) || 'OpenCode provider request failed.'
      : params.error,
  );
  // What the person reads about a failed turn: the model provider's own sentence, where OpenCode passes one on.
  const wrapperReason = (params.phase ?? 'turn') === 'turn' && !(params.error instanceof Error)
    && (normalizeString(record?.message) || normalizeString(data?.message)) ? message.replace(/^error: /iu, '')
    : readOpenCodeRefusalReason(params.error);
  const nativeAuthEvidence = nativeType === 'provider.auth' && httpStatus !== 403
    || isOpenCodeServerAuthFailure(params.error) || record?.name === 'ProviderAuthError'
    ? 'Authentication failed' : '';
  // V2 tags these allowance refusals with the equivalent V1 provider error names.
  const allowanceCode = nativeType === 'provider.go-limit' ? 'GoUsageLimitError'
    : nativeType === 'provider.free-limit' ? 'FreeUsageLimitError' : undefined;
  const failureCause = projectProviderSessionFailureCause(params.error, params.phase ?? 'turn', {
    code: allowanceCode ?? vendorFacts.code ?? (normalizeString(record?.code ?? data?.code ?? response?.code ?? responseError?.type) || nativeType),
    httpStatus: httpStatus ?? vendorFacts.httpStatus,
    ...(typeof data?.isRetryable === 'boolean' ? { retryable: data.isRetryable } : {}),
    authenticationEvidence: [nativeAuthEvidence, record?.name, data?.name, data?.message, message]
      .map(normalizeString).join('\n'),
  }) ?? projectSessionRuntimeFailureCause(params.error, params.phase ?? 'turn', 'agent.turn');
  const authFailure = failureCause?.failureReason === 'authentication_required'
    || failureCause?.code === 'client_attestation_denied';
  // Provider attribution retains the native wire evidence contract; generic host HTTP errors are separate.
  const nativeHttpStatus = typeof record?.type === 'string' ? record.status
    : record?.name === 'APIError' ? data?.statusCode : undefined;
  const nativeProviderFailure = params.providerId && (nativeType || record?.name === 'APIError')
    ? {
      providerId: params.providerId,
      ...(typeof nativeHttpStatus === 'number' && nativeHttpStatus === httpStatus ? { httpStatus: nativeHttpStatus } : {}),
    } : null;
  const limit = authFailure ? {} : projectOpenCodeLimitEvidence({
    code: allowanceCode ?? vendorFacts.code,
    status: httpStatus,
    error: response,
    data: params.error,
  }, parseProviderResetAt({
    nowMs: params.occurredAt,
    timestampEvidence: [asRecord(responseError?.metadata)?.resets_at],
    headers: data?.responseHeaders ?? asRecord(record?.response)?.headers ?? record?.headers,
    body: { ...response, ...(record?.retryAfterMs === undefined ? {} : { retryAfterMs: record.retryAfterMs }) },
  }));
  const reason = (limit.usageLimit?.limitCategory === 'usage_limit' && normalizeString(responseError?.message))
    || wrapperReason;
  // OpenCode V2 cannot route the selected model or variant: the selection failed, and retrying it fails again.
  const typedFailureCause = nativeType === 'provider.no-route'
    ? { ...(failureCause ?? { phase: params.phase ?? 'turn', providerErrorCode: nativeType }),
      failureReason: 'model_selection_invalid' as const, retryable: false }
    : failureCause;
  return buildOpenCodeRuntimeIssue({
    code: params.code,
    source: authFailure ? 'auth_error' : limit.usageLimit?.limitCategory === 'usage_limit' ? 'usage_limit' : 'agent_session_error',
    message,
    occurredAt: params.occurredAt,
    ...limit,
    ...(nativeProviderFailure ? { nativeProviderFailure } : {}),
    // A sign-in failure has its own line.
    failureCause: withOpenCodeReason(typedFailureCause
      ?? (reason ? { phase: params.phase ?? 'turn', failureReason: 'unclassified_provider_error' } : undefined),
    authFailure ? undefined : reason),
  });
}

/** Both native scopes preserve the same normalized provider evidence. */
export function projectOpenCodeRuntimeIssueDiagnostic(issue: OpenCodeRuntimeIssue) {
  return {
    code: issue.code,
    severity: 'error' as const,
    ...(issue.sanitizedPreview ? { message: issue.sanitizedPreview } : {}),
    details: {
      v: issue.v,
      source: issue.source,
      agentId: issue.agentId,
      ...(issue.usageLimit ? { usageLimit: issue.usageLimit } : {}),
      ...(issue.usageLimitEvidence ? { usageLimitEvidence: issue.usageLimitEvidence } : {}),
      ...(issue.nativeProviderFailure ? { nativeProviderFailure: issue.nativeProviderFailure } : {}),
      ...(issue.failureCause ? { failureCause: issue.failureCause } : {}),
    },
  };
}

function toRuntimeJson(value: unknown) {
  const parsed = AgentRuntimeJsonValueSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** The one translation of OpenCode's events to Happier's, for a Session and a Run. */
export function mapOpenCodeRuntimeEvent(
  event: Exclude<OpenCodeRuntimeEvent, { kind: 'model-catalog-observed' | 'mode-catalog-observed' }>,
): OpenCodeNativeEventInput | null {
  if (event.kind === 'usage-observed') {
    const { sessionId: _sessionId, executionRunId: _executionRunId, emittedAtMs: _emittedAtMs, ...usage } = event;
    return usage;
  }
  if (event.kind === 'available-commands') {
    return { kind: 'available-commands', commands: event.commands };
  }
  if (event.kind === 'turn-start') {
    return { kind: 'turn-start', turnId: event.turnId, startedBy: event.startedBy ?? 'host' };
  }
  if (event.kind === 'turn-progress') {
    return { kind: 'turn-progress', turnId: event.turnId, ...(event.retry ? { retry: event.retry } : {}) };
  }
  if (event.kind === 'message-delta') {
    return { kind: 'message-delta', turnId: event.turnId, channel: event.channel, text: event.text,
      ...(event.messageId ? { messageId: event.messageId } : {}) };
  }
  if (event.kind === 'turn-complete') {
    return { kind: 'turn-complete', turnId: event.turnId };
  }
  if (event.kind === 'turn-failed') {
    return {
      kind: 'turn-failed',
      turnId: event.turnId,
      diagnostic: projectOpenCodeRuntimeIssueDiagnostic(event.issue),
    };
  }
  if (event.kind === 'turn-cancelled') {
    return {
      kind: 'turn-cancelled',
      turnId: event.turnId,
      cause: projectOpenCodeTurnCancellationCause(event.reason),
    };
  }
  if (event.kind === 'tool-call') {
    return {
      kind: 'tool-call',
      ...(event.turnId ? { turnId: event.turnId } : {}),
      toolCallId: event.toolCallId,
      toolName: event.toolName,
      input: toRuntimeJson(event.toolInput),
    };
  }
  if (event.kind === 'tool-result') {
    return {
      kind: 'tool-result',
      ...(event.turnId ? { turnId: event.turnId } : {}),
      toolCallId: event.toolCallId,
      output: toRuntimeJson(event.output),
      ...(event.isError === undefined ? {} : { isError: event.isError }),
    };
  }
  if (event.kind === 'transcript-user-text') {
    return {
      kind: 'transcript-message-committed',
      messageId: event.localId,
      role: 'user',
      text: event.text,
    };
  }
  if (event.kind === 'context-compaction') {
    if (event.phase === 'started') {
      return {
        kind: 'context-compaction',
        compactionId: event.compactionId,
        phase: 'started',
        trigger: event.trigger,
      };
    }
    if (event.phase === 'progress') {
      return {
        kind: 'context-compaction',
        compactionId: event.compactionId,
        phase: 'progress',
        trigger: event.trigger,
      };
    }
    if (event.phase === 'completed') {
      return {
        kind: 'context-compaction',
        compactionId: event.compactionId,
        phase: 'completed',
        trigger: event.trigger,
      };
    }
    if (event.phase === 'failed') {
      return {
        kind: 'context-compaction',
        compactionId: event.compactionId,
        phase: 'failed',
        trigger: event.trigger,
        diagnostic: event.diagnostic ?? createOpenCodeRuntimeDiagnostic('opencode_compaction_failed'),
      };
    }
    return {
      kind: 'context-compaction',
      compactionId: event.compactionId,
      phase: 'cancelled',
      trigger: event.trigger,
      ...(event.diagnostic ? { diagnostic: event.diagnostic } : {}),
    };
  }
  const body = asRecord(event.body);
  const sidechainId = readNonBlankOpaqueIdentifier(body?.sidechainId);
  const sidechain = sidechainId ? { sidechainId } : {};
  const toolCallId = readNonBlankOpaqueIdentifier(body?.callId);
  if (body?.type === 'tool-call' && toolCallId) {
    const toolName = normalizeString(body.name);
    if (!toolName) return null;
    return { kind: 'tool-call', toolCallId, toolName, input: toRuntimeJson(body.input), ...sidechain };
  }
  if (body?.type === 'tool-result' && toolCallId) {
    return { kind: 'tool-result', toolCallId, output: toRuntimeJson(body.output), ...sidechain,
      ...(typeof body.isError === 'boolean' ? { isError: body.isError } : {}) };
  }
  const message = typeof body?.message === 'string' ? body.message : '';
  if (!message) return null;
  return {
    kind: 'transcript-message-committed',
    messageId: event.localId,
    role: body?.type === 'thinking' ? 'reasoning' : 'assistant',
    text: message,
    ...(event.turnId ? { turnId: event.turnId } : {}),
    ...sidechain,
  };
}

export async function publishOpenCodeRuntimeEvent(
  publishRuntimeEvent: (event: OpenCodeRuntimeEvent) => void,
  event: OpenCodeRuntimeEvent,
): Promise<void> {
  publishRuntimeEvent(event);
}

export async function publishOpenCodeTurnFailed(params: Readonly<{
  publishRuntimeEvent: (event: OpenCodeRuntimeEvent) => void;
  scope: OpenCodeRuntimeScope;
  turnId: string;
  issue: OpenCodeRuntimeIssue;
  emittedAtMs: number;
  unresolvedInputIds?: Extract<OpenCodeRuntimeEvent, { kind: 'turn-failed' }>['unresolvedInputIds'];
  inputRefused?: boolean;
  providerUserMessageId?: string | null;
}>): Promise<void> {
  await publishOpenCodeRuntimeEvent(params.publishRuntimeEvent, {
    kind: 'turn-failed',
    ...projectOpenCodeRuntimeScope(params.scope),
    turnId: params.turnId,
    emittedAtMs: params.emittedAtMs,
    issue: params.issue,
    ...(params.unresolvedInputIds ? { unresolvedInputIds: params.unresolvedInputIds } : {}),
    ...(params.inputRefused ? { inputRefused: true as const } : {}),
    ...(params.providerUserMessageId ? { providerUserMessageId: params.providerUserMessageId } : {}),
  });
  await publishOpenCodeRuntimeEvent(params.publishRuntimeEvent, {
    kind: 'transcript-agent-message-committed',
    ...projectOpenCodeRuntimeScope(params.scope),
    emittedAtMs: params.emittedAtMs,
    agentId: 'opencode',
    localId: `${params.turnId}:turn_failed`,
    body: {
      type: 'turn_failed',
      id: params.turnId,
    },
  });
}

export async function publishOpenCodeTurnCancelled(params: Readonly<{
  publishRuntimeEvent: (event: OpenCodeRuntimeEvent) => void;
  scope: OpenCodeRuntimeScope;
  turnId: string;
  reason?: string;
  emittedAtMs: number;
}>): Promise<void> {
  await publishOpenCodeRuntimeEvent(params.publishRuntimeEvent, {
    kind: 'turn-cancelled',
    ...projectOpenCodeRuntimeScope(params.scope),
    turnId: params.turnId,
    emittedAtMs: params.emittedAtMs,
    ...(params.reason ? { reason: params.reason } : {}),
  });
  await publishOpenCodeRuntimeEvent(params.publishRuntimeEvent, {
    kind: 'transcript-agent-message-committed',
    ...projectOpenCodeRuntimeScope(params.scope),
    emittedAtMs: params.emittedAtMs,
    agentId: 'opencode',
    localId: `${params.turnId}:turn_cancelled`,
    body: {
      type: 'turn_cancelled',
      id: params.turnId,
    },
  });
}
