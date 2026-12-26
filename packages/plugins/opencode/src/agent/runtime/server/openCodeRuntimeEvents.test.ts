import { describe, expect, it } from 'vitest';

import { buildOpenCodeProviderErrorIssue, projectOpenCodeTurnCancellationCause } from './openCodeRuntimeEvents.js';

describe('projectOpenCodeTurnCancellationCause', () => {
  it.each([
    ['provider.go-limit', 'GoUsageLimitError'], ['provider.free-limit', 'FreeUsageLimitError'],
  ])('projects the native %s without an HTTP status', (type, providerErrorCode) => {
    const issue = buildOpenCodeProviderErrorIssue({ code: 'opencode_provider_error', occurredAt: 1,
      providerId: 'opencode', error: { type, message: 'Provider request failed', retryAfterMs: 90_000 },
    });
    expect(issue).toMatchObject({
      source: 'usage_limit',
      usageLimit: { limitCategory: 'usage_limit', retryAfterMs: 90_000 },
      nativeProviderFailure: { providerId: 'opencode' },
      failureCause: { providerErrorCode },
    });
  });

  it.each([
    { label: 'Z.ai plan window', body: { error: { code: '1308', message: 'Usage limit reached' } }, headers: {}, source: 'usage_limit' },
    { label: 'Claude subscription', body: { type: 'error', error: { type: 'rate_limit_error', message: 'Refused.' } },
      headers: { 'anthropic-ratelimit-unified-status': 'rejected', 'retry-after': '14400' }, source: 'usage_limit' },
    { label: 'request rate', body: { type: 'error', error: { type: 'rate_limit_error', message: 'Refused.' } },
      headers: { 'retry-after': '20' }, source: 'agent_session_error' },
  ])('names an HTTP 429 for $label as $source', ({ body, headers, source }) => {
    expect(buildOpenCodeProviderErrorIssue({ code: 'opencode_provider_error', occurredAt: 1, error: { name: 'APIError',
      data: { statusCode: 429, responseHeaders: headers, responseBody: JSON.stringify(body) } } })).toMatchObject({ source });
  });

  it.each([
    { reset: { resets_at: null }, recoverability: 'manual', recoveryDecision: 'manual_intervention' },
    { reset: {}, recoverability: 'wait', recoveryDecision: undefined },
  ])('keeps the reset policy from a key spending refusal ($recoverability)', ({ reset, recoverability, recoveryDecision }) => {
    const body = { error: { code: 403, message: 'Key limit exceeded (total limit).', metadata: {
      limit_source: 'openrouter_key_limit', scope: 'key_limit', ...reset,
    } } };
    const issue = buildOpenCodeProviderErrorIssue({ code: 'opencode_provider_error', occurredAt: 1,
      error: { name: 'APIError', data: { statusCode: 403, responseBody: JSON.stringify(body) } },
    });
    expect(issue).toMatchObject({ source: 'usage_limit', usageLimit: { recoverability } });
    expect(issue.usageLimit?.recoveryDecision).toBe(recoveryDecision);
  });

  it('retains the free daily refusal reason with its UTC reset', () => {
    const message = 'Rate limit exceeded: free-models-per-day.';
    const reset = Date.UTC(2026, 11, 27);
    const body = { error: { code: 429, message, metadata: { limit_source: 'openrouter_free_tier_daily' } } };
    expect(buildOpenCodeProviderErrorIssue({ code: 'opencode_provider_error', occurredAt: reset - 60_000,
      error: { name: 'APIError', data: { statusCode: 429, responseBody: JSON.stringify(body),
        responseHeaders: { 'x-ratelimit-reset': String(reset) } } },
    })).toMatchObject({ source: 'usage_limit', usageLimit: { resetAtMs: reset, recoverability: 'wait' },
      failureCause: { providerErrorMessage: message } });
  });

  it.each([true, false])('retains the native APIError retryability decision (%s)', (retryable) => {
    const issue = buildOpenCodeProviderErrorIssue({ code: 'opencode_provider_error', occurredAt: 1,
      error: { name: 'APIError', data: { statusCode: 503, isRetryable: retryable,
        responseBody: JSON.stringify({ error: { code: 'overloaded_error' } }),
      } },
    });
    expect(issue.failureCause).toMatchObject({ httpStatus: 503, providerErrorCode: 'overloaded_error', retryable });
  });

  it.each(['invalid_api_key', 'invalid_request_error'])('projects OpenAI code %s without HTTP status', (code) => {
    const issue = buildOpenCodeProviderErrorIssue({ code: 'opencode_provider_error', occurredAt: 1,
      error: { name: 'APIError', data: { responseBody: JSON.stringify({ error: {
        code, type: 'invalid_request_error', message: 'Request rejected',
      } }) } } });
    expect(issue).toMatchObject(code === 'invalid_api_key'
      ? { source: 'auth_error', failureCause: { failureReason: 'authentication_required', providerErrorCode: code } }
      : { source: 'agent_session_error', failureCause: { failureReason: 'unknown', providerErrorCode: code } });
    expect(issue.failureCause).not.toHaveProperty('retryable');
  });

  it('decodes the Google SDK nested HTTP 400 body through the shared owner', () => {
    const body = { error: { code: 400, status: 'Bad Request', message: JSON.stringify({ error: {
      code: 400, status: 'INVALID_ARGUMENT', message: '[REDACTED]', details: [
        { '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'API_KEY_INVALID' },
      ],
    } }) } };
    expect(buildOpenCodeProviderErrorIssue({ code: 'opencode_provider_error', occurredAt: 1,
      error: { name: 'APIError', data: { statusCode: 400, responseBody: JSON.stringify(body) } },
    })).toMatchObject({ source: 'auth_error', failureCause: {
      phase: 'authentication', failureReason: 'authentication_required', providerErrorCode: 'API_KEY_INVALID', httpStatus: 400,
    } });
  });
  it('CC6 already projects a code-less HTTP 401 through the shared owner', () => {
    expect(buildOpenCodeProviderErrorIssue({ code: 'opencode_provider_error', occurredAt: 1,
      error: { name: 'APIError', data: { statusCode: 401 } } })).toMatchObject({
      source: 'auth_error', failureCause: { failureReason: 'authentication_required', httpStatus: 401 },
    });
  });
  it.each([
    { name: 'APIError', data: { statusCode: 403, message: 'Your plan does not include this model.' } },
    { type: 'provider.api', status: 403, message: 'Your plan does not include this model.' },
    // OpenCode V2 names every 403 so, also a key whose spending limit is reached.
    { type: 'provider.auth', status: 403, message: 'Your plan does not include this model.' },
  ])('passes on what the vendor said when it refuses a plan, not a sign-in', error => {
    expect(buildOpenCodeProviderErrorIssue({ code: 'opencode_provider_error', occurredAt: 1, error })).toMatchObject({
      source: 'agent_session_error', sanitizedPreview: 'Error: Your plan does not include this model.',
      failureCause: { phase: 'turn', failureReason: 'unknown', httpStatus: 403 },
    });
  });

  it('preserves the released V2 authentication refusal without an HTTP status or diagnostic wording', () => {
    expect(buildOpenCodeProviderErrorIssue({
      code: 'opencode_provider_session_error',
      occurredAt: 1,
      error: { type: 'provider.auth', message: 'Reconnect the selected source' },
    })).toMatchObject({
      source: 'auth_error',
      failureCause: {
        failureReason: 'authentication_required',
        providerErrorCode: 'provider.auth',
      },
    });
  });

  it.each([
    ['host_shutdown', 'hostShutdown'],
    ['session_dispose', 'sessionDispose'],
    ['runtime_recovery', 'runtimeRecovery'],
    ['user', 'user'],
    ['cancelled', 'providerCancelled'],
    [undefined, 'providerCancelled'],
  ] as const)('maps %s to the canonical Agent cancellation cause', (reason, expected) => {
    expect(projectOpenCodeTurnCancellationCause(reason)).toBe(expected);
  });
});
