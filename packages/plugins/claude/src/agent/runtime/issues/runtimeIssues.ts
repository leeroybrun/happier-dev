import { enum as zEnum, int as zInt, literal as zLiteral, maxLength as zMaxLength, minLength as zMinLength, nonnegative as zNonnegative, nullable as zNullable, number as zNumber, object as zObject, optional as zOptional, readonly as zReadonly, refine as zRefine, strictObject as zStrictObject, string as zString, trim as zTrim, type infer as ZodInfer } from 'zod/mini';
import { SessionRuntimeFailureCauseV1Schema, SessionRuntimeIssueSourceV1Schema, projectSessionRuntimeFailureCause } from '@happier-dev/plugin-sdk/sessions';
import {
  ClaudeSessionRuntimeUsageLimitDetailsSchema,
  ClaudeSessionRuntimeTemporaryThrottleDetailsSchema,
} from './providerFailureDetails.js';
import { runtimeMeterToQuotaMeter } from '../../auth/services/usage/snapshot.js';
import { readClaudeSignInFailure } from '../../auth/services/runtime/failure.js';
import { resolveClaudeRuntimeQuotaWindows, type NormalizedClaudeRuntimeRateLimitMeter } from '../../auth/services/runtime/usage.js';
import { mapClaudeProviderFailureToUsageDetails as mapProviderFailure } from '../../auth/services/runtime/usage.js';

// Home projects Team credential refusals through its own typed failure cause.
const ClaudeSessionRuntimeIssueSourceSchema = zEnum(
  Object.values(SessionRuntimeIssueSourceV1Schema.def.entries).filter(source => source !== 'team_credential'),
);

export const ClaudeSessionRuntimeIssueSchema = zReadonly(zObject({
  v: zLiteral(1),
  scope: zLiteral('primary_session'),
  status: zLiteral('failed'),
  code: zString().check(zTrim(), zMinLength(1), zMaxLength(256)),
  source: ClaudeSessionRuntimeIssueSourceSchema,
  occurredAt: zNumber().check(zInt(), zNonnegative()),
  sessionSeq: zOptional(zNumber().check(zInt(), zNonnegative())),
  agentId: zOptional(zString().check(zTrim(), zMinLength(1), zMaxLength(128))),
  agentTurnId: zOptional(zString().check(zTrim(), zMinLength(1), zMaxLength(256))),
  sanitizedPreview: zOptional(zString().check(zTrim(), zMinLength(1), zMaxLength(2_000))),
  failureCause: zOptional(SessionRuntimeFailureCauseV1Schema),
  usageLimit: zOptional(ClaudeSessionRuntimeUsageLimitDetailsSchema),
  temporaryThrottle: zOptional(ClaudeSessionRuntimeTemporaryThrottleDetailsSchema),
  agentProcessExitAfterSwitch: zOptional(zStrictObject({
    exitCode: zNullable(zNumber().check(zInt())),
    signal: zNullable(zString().check(zTrim(), zMinLength(1), zMaxLength(128))),
    lastStderrLine: zNullable(zString().check(zTrim(), zMinLength(1), zMaxLength(2_000))),
    // Claude minted this id: presence-validated, never renormalized.
    vendorResumeId: zNullable(zString().check(zRefine((value) => value.trim().length > 0, 'Opaque identifiers must contain a non-whitespace character'), zMaxLength(512))),
    materializationRoot: zNullable(zString().check(zTrim(), zMinLength(1), zMaxLength(2_000))),
    effectiveStateMode: zNullable(zEnum(['shared', 'isolated'])),
  })),
}));

export type ClaudeSessionRuntimeIssue = ZodInfer<typeof ClaudeSessionRuntimeIssueSchema>;
export type ClaudeSessionRuntimeIssueSource = ClaudeSessionRuntimeIssue['source'];
export type ClaudeSessionRuntimeTemporaryThrottleDetails = NonNullable<
  ClaudeSessionRuntimeIssue['temporaryThrottle']
>;
export type ClaudeSessionRuntimeUsageLimitDetails = NonNullable<
  ClaudeSessionRuntimeIssue['usageLimit']
>;

export type ClaudeSessionRuntimeIssueInput = Readonly<{
  code: string;
  source: ClaudeSessionRuntimeIssueSource;
  occurredAt: number;
  sessionSeq?: number | null;
  agentId?: string | null;
  agentTurnId?: string | null;
  sanitizedPreview?: string | null;
  failureCause?: ClaudeSessionRuntimeIssue['failureCause'] | null;
  usageLimit?: ClaudeSessionRuntimeUsageLimitDetails | null;
  temporaryThrottle?: ClaudeSessionRuntimeTemporaryThrottleDetails | null;
  agentProcessExitAfterSwitch?: ClaudeSessionRuntimeIssue['agentProcessExitAfterSwitch'] | null;
}>;

function normalizeNonNegativeInteger(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const normalized = Math.trunc(value);
  return normalized >= 0 ? normalized : null;
}

function normalizeBoundedString(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim();
  return normalized ? normalized.slice(0, maxLength) : null;
}

export function buildClaudeSessionRuntimeIssue(
  input: ClaudeSessionRuntimeIssueInput,
): ClaudeSessionRuntimeIssue {
  const code = normalizeBoundedString(input.code, 256) ?? input.source;
  const occurredAt = normalizeNonNegativeInteger(input.occurredAt) ?? Date.now();
  const sessionSeq = normalizeNonNegativeInteger(input.sessionSeq);
  const agentId = normalizeBoundedString(input.agentId, 128);
  const agentTurnId = normalizeBoundedString(input.agentTurnId, 256);
  const sanitizedPreview = normalizeBoundedString(input.sanitizedPreview, 2_000);

  return {
    v: 1,
    scope: 'primary_session',
    status: 'failed',
    code,
    source: input.source,
    occurredAt,
    ...(sessionSeq === null ? {} : { sessionSeq }),
    ...(agentId === null ? {} : { agentId }),
    ...(agentTurnId === null ? {} : { agentTurnId }),
    ...(sanitizedPreview === null ? {} : { sanitizedPreview }),
    ...(input.failureCause ? { failureCause: input.failureCause } : {}),
    ...(input.usageLimit ? { usageLimit: input.usageLimit } : {}),
    ...(input.temporaryThrottle ? { temporaryThrottle: input.temporaryThrottle } : {}),
    ...(input.agentProcessExitAfterSwitch
      ? { agentProcessExitAfterSwitch: input.agentProcessExitAfterSwitch }
      : {}),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function collectEvidenceParts(value: unknown, output: string[]): void {
  if (typeof value === 'string') {
    output.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectEvidenceParts(item, output);
    return;
  }
  if (!isRecord(value)) return;
  for (const key of [
    'type',
    'code',
    'kind',
    'error',
    'message',
    'detail',
    'description',
    'text',
    'content',
    'last_assistant_message',
    'lastAssistantMessage',
  ]) {
    collectEvidenceParts(value[key], output);
  }
}

function readPreview(value: unknown, fallback?: string | null): string | undefined {
  const parts: string[] = [];
  collectEvidenceParts(value, parts);
  const preview = parts.join(' ').replace(/\s+/gu, ' ').trim() || fallback?.trim() || '';
  return preview ? preview.slice(0, 2_000) : undefined;
}

function buildClaudeIssue(
  issue: ClaudeSessionRuntimeIssueInput,
  evidence: unknown,
  fallbackMessage?: string | null,
): ClaudeSessionRuntimeIssue {
  return buildClaudeSessionRuntimeIssue({
    ...issue,
    failureCause: issue.failureCause ?? projectSessionRuntimeFailureCause(evidence, 'turn', 'agent.turn'),
    sanitizedPreview: issue.sanitizedPreview ?? readPreview(evidence, fallbackMessage),
  });
}

export function mapClaudeProviderFailureToUsageDetails(
  evidence: unknown,
): ClaudeSessionRuntimeUsageLimitDetails | null {
  const usage = mapProviderFailure(evidence);
  return usage;
}

/** Projects the same request windows as the account snapshot without inventing unknown percentages. */
export function projectClaudeRuntimeIssueQuotaWindows(
  issue: ClaudeSessionRuntimeIssue,
  observedWindows: readonly NormalizedClaudeRuntimeRateLimitMeter[],
): ClaudeSessionRuntimeIssue {
  if (!issue.usageLimit) return issue;
  if (issue.usageLimit.limitCategory === 'rate_limit' && !issue.usageLimit.providerLimitId) {
    return { ...issue, ...(issue.code === 'provider_endpoint_rate_limited'
      ? {} : { code: 'claude.provider.rate_limit', source: 'agent_status_error' as const }),
      usageLimit: { ...issue.usageLimit, utilization: null, resetAtMs: null } };
  }
  const resolved = resolveClaudeRuntimeQuotaWindows(issue.usageLimit, observedWindows);
  const allWindows = resolved.windows.map(runtimeMeterToQuotaMeter).flatMap(meter =>
    typeof meter.remainingPct === 'number' ? [{
      meterId: meter.meterId,
      scope: meter.label,
      remainingPct: meter.remainingPct,
      ...(typeof meter.resetAtMs === 'number' ? { resetAtMs: meter.resetAtMs } : {}),
      status: meter.status,
    }] : []);
  return { ...issue, usageLimit: {
    ...issue.usageLimit, utilization: resolved.utilization, resetAtMs: resolved.resetAtMs,
    ...(resolved.utilization === null ? {} : { effectiveMeterId: resolved.primaryMeterId,
      effectiveRemainingPct: Math.max(0, Math.min(100, 100 - resolved.utilization)) }),
    ...(allWindows.length > 0 ? { allWindows } : {}),
  } };
}

export function buildClaudeRuntimeIssue(params: Readonly<{
  evidence: unknown;
  occurredAt: number;
  fallbackMessage?: string | null;
  usesConfiguredProvider?: boolean;
}>): ClaudeSessionRuntimeIssue {
  const usageLimit = mapClaudeProviderFailureToUsageDetails(params.evidence);
  if (usageLimit?.limitCategory === 'capacity') {
    return buildClaudeIssue({
      code: 'claude.provider.capacity',
      source: 'agent_status_error',
      occurredAt: params.occurredAt,
      agentId: 'claude',
      usageLimit,
    }, params.evidence, params.fallbackMessage);
  }
  if (usageLimit) {
    return projectClaudeRuntimeIssueQuotaWindows(buildClaudeIssue({
      code: 'claude.usage_limit',
      source: 'usage_limit',
      occurredAt: params.occurredAt,
      agentId: 'claude',
      usageLimit,
    }, params.evidence, params.fallbackMessage), []);
  }
  const failure = readClaudeSignInFailure(params.evidence, params.usesConfiguredProvider);
  return buildClaudeIssue({
    ...(failure ?? { code: 'claude.provider.failure', source: 'agent_session_error' }),
    occurredAt: params.occurredAt,
    agentId: 'claude',
  }, params.evidence, params.fallbackMessage);
}

export function buildClaudeProcessExitRuntimeIssue(params: Readonly<{
  occurredAt: number;
  exitCode: number | null;
  signal: string | null;
  turnWasInFlight: boolean;
}>): ClaudeSessionRuntimeIssue {
  const exitCode = params.exitCode === null ? '' : ` code ${params.exitCode}`;
  const signal = params.signal ? ` signal ${params.signal}` : '';
  const fallbackMessage = params.turnWasInFlight
    ? `Claude unified terminal process exited while a turn was in flight${exitCode}${signal}`
    : `Claude unified terminal process exited while the session was idle${exitCode}${signal}`;
  return buildClaudeIssue({
    code: 'claude.process_exited',
    source: 'agent_process_exit',
    occurredAt: params.occurredAt,
    agentId: 'claude',
  }, {
    message: fallbackMessage,
    exitCode: params.exitCode,
    signal: params.signal,
  }, fallbackMessage);
}
