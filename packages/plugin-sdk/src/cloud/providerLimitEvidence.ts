import type {
  ConnectedServiceLimitCategoryV1,
} from '@happier-dev/protocol/connect/connected-service-limit-category';
import type {
  ProviderAccountUsageQuotaScopeV1,
} from '@happier-dev/protocol/connect/account-usage-primitives';

export type ProviderLimitCategory = ConnectedServiceLimitCategoryV1;
export type ProviderLimitEvidenceConfidence = 'high' | 'diagnostic' | 'none';
export type ProviderLimitEvidenceProvenance =
  | Readonly<{
      kind: 'structured';
      httpStatus?: number;
      providerCode?: string;
    }>
  | Readonly<{ kind: 'stableProviderMessage' }>
  | Readonly<{ kind: 'unknown' }>;
export type ProviderLimitEvidenceClassification = Readonly<{
  category: ProviderLimitCategory;
  confidence: ProviderLimitEvidenceConfidence;
  quotaScope: ProviderAccountUsageQuotaScopeV1;
  resetsNever?: true;
  provenance: ProviderLimitEvidenceProvenance;
}>;

// The first-party Codex HTTP response (rust-v0.162.1 api_bridge.rs and rate_limits.rs).
// The refusal names a limit of one model in the active-limit header, and Codex then asks for another model.
// Without one, or with `codex`, the limit is the account's own plan unless the workspace set it.
export const CODEX_SUBSCRIPTION_HTTP_LIMIT_EVIDENCE = {
  destination: 'https://chatgpt.com/backend-api/codex/responses',
  category: 'usage_limit',
  providerCode: 'usage_limit_reached',
  scopeHeader: 'x-codex-rate-limit-reached-type',
  activeLimitHeader: 'x-codex-active-limit',
  accountLimit: 'codex',
  workspaceLimits: [
    'workspace_owner_credits_depleted',
    'workspace_member_credits_depleted',
    'workspace_owner_usage_limit_reached',
    'workspace_member_usage_limit_reached',
  ],
} as const;

/**
 * Generic structured response rules available to self-contained plugin transports.
 */
export const PROVIDER_LIMIT_EVIDENCE_CLASSIFIER_PROJECTION_V1 = Object.freeze({
  structuredResponseStatuses: Object.freeze([
    Object.freeze({
      statuses: Object.freeze([400]),
      category: 'validation_failed' as const,
      quotaScope: 'unknown' as const,
    }),
    Object.freeze({
      statuses: Object.freeze([401]),
      category: 'auth_invalid' as const,
      quotaScope: 'unknown' as const,
    }),
    Object.freeze({
      statuses: Object.freeze([402]),
      category: 'plan_invalid' as const,
      quotaScope: 'unknown' as const,
    }),
    Object.freeze({
      statuses: Object.freeze([429]),
      category: 'rate_limit' as const,
      quotaScope: 'unknown' as const,
    }),
    Object.freeze({
      range: Object.freeze({ min: 500, max: 599 }),
      category: 'capacity' as const,
      quotaScope: 'unknown' as const,
    }),
  ]),
  structuredProviderCodes: Object.freeze([
    Object.freeze({
      pattern:
        '^(authentication_error|invalid_api_key|invalid_token|token_refresh_failed)$',
      category: 'auth_invalid' as const,
      quotaScope: 'unknown' as const,
    }),
    Object.freeze({
      pattern: '^(account_disabled|user_disabled|account_suspended)$',
      category: 'disabled' as const,
      quotaScope: 'unknown' as const,
    }),
    Object.freeze({
      // OpenAI reports spent credits or a reached billing budget with this code.
      pattern: '^insufficient_quota$',
      category: 'usage_limit' as const,
      quotaScope: 'account' as const,
    }),
    Object.freeze({
      pattern:
        '^(usage_limit_reached|usage_limit_exceeded|usagelimitreached|usagelimitexceeded|freeusagelimiterror|go_usage_limit|gousagelimiterror|exceeded_current_quota_error|api_key_spend_limit_exceeded|quota_exhausted|subscription_sharing_(workplace_individual_)?usage_limit_exceeded)$',
      category: 'usage_limit' as const,
      quotaScope: 'unknown' as const,
    }),
    Object.freeze({
      // Spent credits, the key's own limit, or the account's free requests of the UTC day
      // (openrouter.ai/docs/api_reference/limits). A request larger than the remaining credit
      // counts too unless its code names that reason.
      pattern: '^openrouter_(credits(?!:weight_exceeds_budget$)|key_limit|free_tier_daily)(:.+)?$',
      category: 'usage_limit' as const,
      quotaScope: 'account' as const,
    }),
    Object.freeze({
      // A spent team, project or key budget (vercel.com/docs/ai-gateway/observability-and-spend/budgets).
      pattern: '^quota_for_entity_exceeded$',
      category: 'usage_limit' as const,
      quotaScope: 'account' as const,
    }),
    Object.freeze({
      // Z.ai plan windows (5 hours, week, month) and an empty balance (docs.z.ai/api-reference/api-code).
      pattern: '^(1113|1308|1310|131[6-9]|132[01])$',
      category: 'usage_limit' as const,
      quotaScope: 'account' as const,
    }),
    Object.freeze({
      pattern: '^(organization_usage_limit_exceeded|organization_spend_limit_exceeded|credit_balance_exhausted)$',
      category: 'usage_limit' as const,
      quotaScope: 'organization' as const,
    }),
    Object.freeze({
      pattern: '^project_spend_limit_exceeded$',
      category: 'usage_limit' as const,
      quotaScope: 'project' as const,
    }),
    Object.freeze({
      pattern:
        '^(account_rate_limit|rate_limit|rate_limit_error|rate_limit_reached_error|rate_limit_exceeded|ratelimit|ratelimiterror)$',
      category: 'rate_limit' as const,
      quotaScope: 'unknown' as const,
    }),
    Object.freeze({
      pattern:
        '^(overloaded_error|engine_overloaded_error|server_overloaded|capacity_exceeded|capacity_unavailable)$',
      category: 'capacity' as const,
      quotaScope: 'unknown' as const,
    }),
    Object.freeze({
      pattern:
        '^(billing_error|payment_required|plan_invalid|permission_error|not_entitled)$',
      category: 'plan_invalid' as const,
      quotaScope: 'unknown' as const,
    }),
    Object.freeze({
      pattern: '^(invalid_request_error|validation_error|bad_request)$',
      category: 'validation_failed' as const,
      quotaScope: 'unknown' as const,
    }),
  ]),

});

function readRecord(value: unknown): Readonly<Record<string, unknown>> | null {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
    ? value as Readonly<Record<string, unknown>>
    : null;
}

function normalizeString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function normalizeStatusCode(value: unknown): number | null {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 100 && value <= 599) return value;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!/^[1-5]\d{2}$/u.test(trimmed)) return null;
  return Number(trimmed);
}

function isStatusCodeKey(key: string): boolean {
  return ['code', 'errorcode', 'httpstatus', 'status', 'statuscode'].includes(
    key.replace(/[_-]/gu, '').toLowerCase(),
  );
}

const PROVIDER_ERROR_EVIDENCE_FIELDS = [
  'name',
  'code',
  'type',
  'reason',
  'status',
  'message',
  'errorMessage',
  'error_message',
  'detail',
  'details',
  'additionalDetails',
  'additional_details',
  'error',
  'errors',
  'data',
  'body',
  'response',
  'violations',
  'cause',
  'innerError',
  'turn',
] as const;

function readStatusCode(value: unknown, seen = new Set<object>()): number | null {
  if (!value || typeof value !== 'object') return null;
  if (seen.has(value)) return null;
  seen.add(value);

  let fallback: number | null = null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const status = readStatusCode(item, seen);
      if (status === 429) return status;
      fallback ??= status;
    }
    return fallback;
  }

  const record = readRecord(value);
  if (!record) return null;
  for (const [key, nested] of Object.entries(record)) {
    if (!isStatusCodeKey(key)) continue;
    const status = normalizeStatusCode(nested);
    if (status === 429) return status;
    fallback ??= status;
  }
  for (const field of PROVIDER_ERROR_EVIDENCE_FIELDS) {
    const status = readStatusCode(record[field], seen);
    if (status === 429) return status;
    fallback ??= status;
  }
  return fallback;
}

type CollectedEvidence = {
  text: string[];
  codes: string[];
  openRouterKeyCapNeverResets?: true;
  /** Whose allowance a vendor field beside the general error code says is used up. */
  spentAllowance: 'account' | 'model' | null;
};

/**
 * Google names the exceeded window in `quotaId` (a day is spent, a minute is a throttle; gemini-cli
 * googleQuotaErrors.ts). Anthropic's body says `rate_limit_error` for every 429; `rejected` in this
 * header is its subscription limiter's word for a spent window (Claude Code 2.1.353).
 */
function readSpentAllowance(record: Readonly<Record<string, unknown>>): CollectedEvidence['spentAllowance'] {
  if (/PerDay|Daily/u.test(normalizeString(record.quotaId) ?? '')) return 'model';
  const headers = readRecord(record.responseHeaders) ?? readRecord(record.headers) ?? {};
  return Object.entries(headers).some(([name, status]) =>
    name.toLowerCase() === 'anthropic-ratelimit-unified-status' && status === 'rejected') ? 'account' : null;
}

function collectEvidence(
  value: unknown,
  output: CollectedEvidence,
  seen = new Set<object>(),
): void {
  if (typeof value === 'string') {
    output.text.push(value);
    return;
  }
  if (!value || typeof value !== 'object') return;
  if (seen.has(value)) return;
  seen.add(value);

  if (Array.isArray(value)) {
    for (const item of value) collectEvidence(item, output, seen);
    return;
  }
  const record = readRecord(value);
  if (!record) return;
  const metadata = readRecord(record.metadata);
  if (typeof metadata?.limit_source === 'string') {
    output.codes.push(metadata.limit_source);
    // OpenRouter's budget refusal uses explicit null for an all-time budget.
    // A refusal that omits the field has no confirmed reset policy.
    if (metadata.limit_source === 'openrouter_key_limit' && metadata.resets_at === null) {
      output.openRouterKeyCapNeverResets = true;
    }
  }
  for (const field of ['code', 'type', 'reason', 'name'] as const) {
    const value = record[field];
    const code = normalizeString(typeof value === 'number' ? String(value) : value);
    if (code) output.codes.push(code);
  }
  output.spentAllowance ??= readSpentAllowance(record);
  for (const field of PROVIDER_ERROR_EVIDENCE_FIELDS) {
    collectEvidence(record[field], output, seen);
  }
}

function structuredClassification(
  category: ProviderLimitCategory,
  params: Readonly<{
    status?: number | null;
    providerCode?: string | null;
    quotaScope?: ProviderAccountUsageQuotaScopeV1;
  }>,
): ProviderLimitEvidenceClassification {
  return {
    category,
    confidence: 'high',
    quotaScope: params.quotaScope ?? 'unknown',
    provenance: {
      kind: 'structured',
      ...(params.status !== null && params.status !== undefined
        ? { httpStatus: params.status }
        : {}),
      ...(params.providerCode ? { providerCode: params.providerCode } : {}),
    },
  };
}

function classifyStructuredResponseStatus(
  status: number | null,
): Readonly<{
  category: ProviderLimitCategory;
  quotaScope: ProviderAccountUsageQuotaScopeV1;
}> | null {
  if (status === null) return null;
  for (
    const rule
    of PROVIDER_LIMIT_EVIDENCE_CLASSIFIER_PROJECTION_V1
      .structuredResponseStatuses
  ) {
    if (
      ('statuses' in rule && rule.statuses.some((candidate) => candidate === status))
      || (
        'range' in rule
        && status >= rule.range.min
        && status <= rule.range.max
      )
    ) {
      return {
        category: rule.category,
        quotaScope: rule.quotaScope,
      };
    }
  }
  return null;
}

function classifyStructuredProviderCode(
  code: string,
): Readonly<{
  category: ProviderLimitCategory;
  quotaScope: ProviderAccountUsageQuotaScopeV1;
}> | null {
  for (
    const rule
    of PROVIDER_LIMIT_EVIDENCE_CLASSIFIER_PROJECTION_V1
      .structuredProviderCodes
  ) {
    if (!new RegExp(rule.pattern, 'u').test(code)) continue;
    return {
      category: rule.category,
      quotaScope: rule.quotaScope,
    };
  }
  return null;
}

function diagnosticClassification(
  category: ProviderLimitCategory,
  hasText: boolean,
): ProviderLimitEvidenceClassification {
  return {
    category,
    confidence: category === 'unknown' && !hasText ? 'none' : 'diagnostic',
    quotaScope: 'unknown',
    provenance: hasText ? { kind: 'stableProviderMessage' } : { kind: 'unknown' },
  };
}

export function classifyProviderLimitEvidence(
  value: unknown,
): ProviderLimitEvidenceClassification {
  const status = readStatusCode(value);
  const evidence: CollectedEvidence = { text: [], codes: [], spentAllowance: null };
  collectEvidence(value, evidence);
  const text = evidence.text.join(' ').toLowerCase();

  if (status === 429 && evidence.spentAllowance) {
    return structuredClassification('usage_limit', { status, quotaScope: evidence.spentAllowance });
  }

  // The free requests of a day, which OpenRouter names only in its sentence once an Agent or a
  // gateway has replaced the body. `free-models-per-min` stays a throttle.
  if ((status === null || status === 429) && /\bfree-models-per-day\b/u.test(text)) {
    return { ...diagnosticClassification('usage_limit', true), quotaScope: 'account' };
  }

  for (const code of evidence.codes) {
    const structuredProviderCode = classifyStructuredProviderCode(code.toLowerCase());
    if (!structuredProviderCode) continue;
    const classification = structuredClassification(structuredProviderCode.category, {
      providerCode: code,
      quotaScope: structuredProviderCode.quotaScope,
    });
    return code === 'openrouter_key_limit' && evidence.openRouterKeyCapNeverResets
      ? { ...classification, resetsNever: true }
      : classification;
  }

  // xAI flattens the subscription allowance code into ACP error detail.
  const xaiFreeUsage = /^(?:api error \(status 429[^)]*\):\s*)?subscription:free-usage-exhausted(?=[:\s]|$)/iu;
  if ((status === null || status === 429) && evidence.text.some(part => xaiFreeUsage.test(part.trim()))) {
    return { ...diagnosticClassification('usage_limit', true), quotaScope: 'account' };
  }

  // A key without credit. Both vendors send only this sentence with a general code:
  // Anthropic (HTTP 400 invalid_request_error) and xAI (HTTP 403).
  if (/\bcredit balance is too low to access the anthropic api\b|\bhas either used all available credits or reached its monthly spending limit\b/u.test(text)) {
    return { ...diagnosticClassification('usage_limit', true), quotaScope: 'account' };
  }

  if (status === 402 && /\bgrok build usage balance exhausted\b/u.test(text)) {
    return diagnosticClassification('usage_limit', true);
  }

  if ((status === null || status === 429) && /\b(?:hit|reached|exceeded) (?:your |the )?[^.!?\n]*\busage limit\b/u.test(text)) {
    return diagnosticClassification('usage_limit', true);
  }

  const structuredResponseStatus = classifyStructuredResponseStatus(status);
  if (structuredResponseStatus) {
    return structuredClassification(structuredResponseStatus.category, {
      status,
      quotaScope: structuredResponseStatus.quotaScope,
    });
  }
  if (status === 403 && /\b(?:(?:invalid|expired|revoked) (?:api key|token|credentials?)|(?:api key|token|credentials?) (?:has |have |is |are )?(?:invalid|expired|revoked)|insufficient scope for (?:this |the )?(?:api key|token))\b/u.test(text)) {
    return structuredClassification('auth_invalid', { status });
  }
  if (/\b(account|user)\s+(disabled|banned|suspended|deactivated)\b/u.test(text)) {
    return diagnosticClassification('disabled', true);
  }
  if (/\b(account_rate_limit|rate_limit_error|ratelimit|ratelimiterror|rate[-_\s]+limit(?:ed)?|too many requests)\b/u.test(text)) {
    return diagnosticClassification('rate_limit', true);
  }
  if (/\b(resource_exhausted|usage limit|weekly\/monthly limit exhausted|limit reached|out of credits|credits exhausted)\b|\bquota(?:[_\s-]*(?:exceeded|exhausted|reached)|[_\s-]*limit[_\s-]*(?:exceeded|exhausted|reached))\b/u.test(text)) {
    return diagnosticClassification('usage_limit', true);
  }
  if (/\b(upgrade|plan|billing|payment required|subscription|permission denied|not entitled|entitlement)\b/u.test(text)) {
    return diagnosticClassification('plan_invalid', true);
  }
  if (/\b(capacity|overloaded|currently experiencing high demand|server[_\s-]*(?:is[_\s-]*)?overloaded|model[_\s-]*(?:is[_\s-]*)?overloaded|capacity[_\s-]*(?:exceeded|unavailable)|(?:model|server|provider|service)[_\s-]*(?:is[_\s-]*)?unavailable)\b/u.test(text)) {
    return diagnosticClassification('capacity', true);
  }
  if (/\b(validation|invalid request|bad request|malformed)\b/u.test(text)) {
    return diagnosticClassification('validation_failed', true);
  }
  return diagnosticClassification('unknown', evidence.text.length > 0);
}
