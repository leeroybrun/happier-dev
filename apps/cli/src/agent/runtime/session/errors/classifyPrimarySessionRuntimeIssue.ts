import { readDeclaredNativeRuntimeIssueSource } from '@happier-dev/agent-session-host/nativeRuntimeDiagnostic';
import { memoizeActionSpecValue } from '@happier-dev/protocol/actions/lazyActionSpecValue';
import { projectProviderSessionFailureCause } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import type {
  SessionRuntimeTeamCredentialDenialDetailsV1,
  SessionRuntimeTemporaryThrottleDetailsV1,
  SessionRuntimeUsageLimitDetailsV1,
  SessionRuntimeIssueSourceV1,
  SessionRuntimeIssueV1,
} from '@happier-dev/protocol';
import { readBuiltInLegacyConnectedAccountServiceKeyIngress } from '@happier-dev/protocol/connect/connected-service-bindings';
import { readConnectedServiceLimitCategoryV1 } from '@happier-dev/protocol/connect/connected-service-limit-category';
import { ProviderBrokerAdmissionFailureCodeV1Schema, type ProviderBrokerAdmissionFailureCodeV1 } from '@happier-dev/protocol/providers/brokerRouteGrantV1';
import { createProviderErrorV1, ProviderErrorCodeV1Schema } from '@happier-dev/protocol/providers/errors';
import { SPAWN_SESSION_ERROR_CODES } from '@happier-dev/protocol/sessions/creation/spawnSessionErrorCode';
import { PromptStackPreparationError } from '@happier-dev/protocol/prompts/library/resolvePromptStackSystemAppendBlocksV1';
import { HomeTargetResolutionError } from '@happier-dev/cli-common/homeTarget';
import { isWithdrawnTeamTurnPublication } from '@/api/session/client/transport/mutations/deliverSessionTurnMutation';
import { AGENT_STARTUP_FAILURE_PREVIEWS, readAgentStartupFailureCode, readRequesterSessionRuntimeRefusalCode, readSessionPreparationFailureCode, REQUESTER_SESSION_RUNTIME_REFUSAL_PREVIEWS, SESSION_PREPARATION_FAILURE_PREVIEWS, SessionRuntimeTeamCredentialDenialDetailsV1Schema, SessionRuntimeUsageLimitDetailsV1Schema } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import { readConnectedServiceRuntimeFailureFromDiagnostic } from '@/daemon/connectedServices/runtimeAuth/sanitizeConnectedServiceRuntimeFailureClassification';
import { decideConnectedServiceRecovery } from '@/daemon/connectedServices/runtimeAuth/ConnectedServiceRecoveryPolicy';
import type { ConnectedServiceRuntimeFailureClassification } from '@/daemon/connectedServices/runtimeAuth/types';
import { hasConnectedServiceRuntimeAuthRecoveryContext } from './connectedServiceRuntimeAuthRecoveryContext';
import { presentNativeSessionSignInPreview, presentSessionTeamCredentialRefusalPreview, presentSessionRuntimeIssueSourcePreview, SESSION_RUNTIME_ISSUE_PREVIEW_BY_SOURCE } from './sessionRuntimeIssuePreview';
import { resolveAgentDisplayTitle } from '@/agent/catalog/agentDisplayTitle';
import { AGENT_CLI_MISSING_PREVIEW } from '@/packagedRuntime/managedTools/agentCliNotFoundError';
import { inspectOwnErrorCodeDataProperty } from '@/agent/runtime/session/process/agentRuntimeBridgeError';
import { presentProviderCliRefusal } from '@/providers/lifecycle/presentProviderCliRefusal';
import { classifyProviderLimitEvidence, parseProviderResetAt } from '@/daemon/connectedServices/quotas/normalization';
import { classifyProviderOutputFailure } from '@/agent/runtime/classifyProviderOutputFailure';
import { AgentRuntimeDiagnosticDataV1Schema } from '@happier-dev/protocol/runtime/agentSessionV1';
import { SESSION_RUNTIME_ISSUE_PREVIEW_MAX_LENGTH, SessionRuntimeFailureCauseV1Schema, readAgentStartupFailureDetails, readSessionStartupFailurePreview } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import { redactBugReportSensitiveText } from '@happier-dev/protocol/bugs/reports/redaction';
import axios from 'axios';
import { readSessionRuntimeFailureCause } from './readSessionRuntimeFailureCause';
import { readNativeStartupFailureDetail } from './nativeStartupFailureDetail';
import { HttpStatusError } from '@/api/client/httpStatusError';
import { PAIRING_CONTENT_RELINK_REQUIRED } from '@happier-dev/protocol/crypto/pairingProvisioning';
import { readStructuredInputPreparationFailure } from '@/agent/runtime/turns/prepareSessionInputForProviderDispatch';
import { classifyServerEndpointError } from '@/api/client/classifyServerEndpointError';
import { resolveServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { isRetryableAccountEncryptionCurrentnessError } from '@/api/client/accountEncryptionCurrentness';
import { isRetryableMcpServerCatalogUnavailableError, McpServerCatalogUnavailableError } from '@/mcp/servers/readMcpServersSettingsFromAccountSettings';
import {
  DAEMON_PLUGIN_TOOL_CATALOG_UNAVAILABLE_CODE,
  DAEMON_PLUGIN_TOOL_CATALOG_UNAVAILABLE_PREVIEW,
} from '@/mcp/pluginToolCatalogError';
import { unwrapTerminalHostCreationError } from '@/integrations/terminal/host/errors';

export type PrimarySessionRuntimeIssueCause =
  | 'status_error'
  | 'process_exit'
  | 'session_error'
  | 'usage_limit'
  | 'auth_error'
  | 'stream_error'
  | 'permission_blocked'
  | 'unknown';

export type ClassifyPrimarySessionRuntimeIssueInput = Readonly<{
  provider?: string | null;
  agentTurnId?: string | null;
  sessionSeq?: number | null;
  cause?: PrimarySessionRuntimeIssueCause | null;
  error?: unknown;
  /** Protocol failures retain Session provenance when native evidence has no more specific category. */
  fallbackSource?: 'agent_session_error';
  /** Positive prompt-preparation evidence; runtime startup alone does not establish a dependency failure. */
  preparingPrompt?: boolean;
  /** Known construction or turn phase; native failure evidence takes precedence. */
  startupPhase?: NonNullable<SessionRuntimeIssueV1['failureCause']>['phase'];
  occurredAt?: number | null;
  /** Closed host evidence from this exact Session turn, independent of Agent error formatting. */
  teamCredentialDenial?: SessionRuntimeTeamCredentialDenialDetailsV1 | null;
}>;

const causeSourceMap = {
  status_error: 'agent_status_error',
  process_exit: 'agent_process_exit',
  session_error: 'agent_session_error',
  usage_limit: 'usage_limit',
  auth_error: 'auth_error',
  stream_error: 'stream_error',
  permission_blocked: 'permission_blocked',
  unknown: 'unknown',
} as const satisfies Record<PrimarySessionRuntimeIssueCause, SessionRuntimeIssueSourceV1>;

function readMcpCatalogStartupFailureCause(error: unknown): NonNullable<SessionRuntimeIssueV1['failureCause']> | undefined {
  if (!(error instanceof McpServerCatalogUnavailableError)) return undefined;
  const reason = error.reason;
  if (reason !== 'scope-retired' && reason !== 'configuration-changed') return undefined;
  return { phase: 'client_start', code: reason, failureReason: 'unknown' };
}

/** File diagnostics retain closed preparation facts before public issue classification.
 * Never copy messages, stacks, references, arbitrary codes or accessor values. */
export function readSessionPreparationFailureDiagnostic(error: unknown): Readonly<{
  originalCode: string; reason: string; contextSource: string;
  failureCause?: NonNullable<SessionRuntimeIssueV1['failureCause']>;
}> {
  error = unwrapTerminalHostCreationError(error);
  const readDataField = (value: unknown, key: string): unknown => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
    try {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      return descriptor && 'value' in descriptor ? descriptor.value : undefined;
    } catch { return undefined; }
  };
  const readClosedField = (value: unknown, key: string, allowed: ReadonlySet<string>) => {
    const field = readDataField(value, key);
    return typeof field === 'string' && allowed.has(field) ? field : 'unknown';
  };
  const mcpCatalogCause = readMcpCatalogStartupFailureCause(error);
  const closedCause = readSessionRuntimeFailureCause(error) ?? mcpCatalogCause;
  const causeReason = mcpCatalogCause?.code ?? (closedCause && closedCause.failureReason !== 'unknown'
    && closedCause.failureReason !== 'unclassified_provider_error' ? closedCause.failureReason
    : closedCause?.code && (ProviderErrorCodeV1Schema.safeParse(closedCause.code).success
      || readAgentStartupFailureCode(closedCause.code)) ? closedCause.code : null);
  const originalCode = readClosedField(error, 'code', preparationDiagnosticCodes());
  const startupDetails = readAgentStartupFailureDetails({ code: originalCode,
    reason: readDataField(error, 'reason') ?? readDataField(readDataField(error, 'details'), 'reason') });
  const directReason = readClosedField(error, 'reason', preparationDiagnosticReasons);
  const reason = directReason !== 'unknown' ? directReason : projectLaunchDiagnosticCodes.has(originalCode)
    ? readClosedField(readDataField(readDataField(error, 'details'), 'cause'), 'code', projectLaunchDiagnosticReasons)
    : 'unknown';
  return {
    originalCode,
    reason: startupDetails?.reason ?? (reason === 'unknown' && causeReason ? causeReason : reason === 'unknown'
      && (providerDiagnosticCodes().has(originalCode) || readAgentStartupFailureCode(originalCode)
        || originalCode === 'agent_isolation_unavailable') ? originalCode : reason),
    contextSource: readClosedField(error, 'contextSource', preparationDiagnosticSources),
    ...(closedCause ? { failureCause: closedCause } : {}),
  };
}

/** Final refusals of a message that aren't about a file; every other one is. */
const finalInputRefusalCodes: ReadonlySet<string> = new Set([
  'session_input_rejected', 'composer_reference_unavailable', 'mention_reference_unresolved',
]);
const providerDiagnosticCodes: () => ReadonlySet<string> = memoizeActionSpecValue(() => new Set(ProviderErrorCodeV1Schema.options));
const preparationDiagnosticCodes = memoizeActionSpecValue(() => new Set([
  ...Object.keys(SESSION_PREPARATION_FAILURE_PREVIEWS),
  ...Object.keys(AGENT_STARTUP_FAILURE_PREVIEWS),
  ...providerDiagnosticCodes(),
  ...ProviderBrokerAdmissionFailureCodeV1Schema.options,
  ...finalInputRefusalCodes,
  'account_role_overrides_unavailable',
  'context_source_unavailable', 'role_overrides_unavailable', 'role_source_incomplete',
  'role_target_unavailable', 'role_policy_unenforceable', 'preparation_pending', 'attachment_unavailable',
  'profile_missing', 'invalid_target', 'identity_unobserved', 'identity_mismatch',
  'project_requester_credentials_unavailable', 'project_finite_execution_unavailable',
  'metadata_tuple_ambiguous',
  DAEMON_PLUGIN_TOOL_CATALOG_UNAVAILABLE_CODE,
]));
const preparationDiagnosticSources = new Set([
  'account_lifetime', 'account_prompt_inventory', 'profile_prompt_inventory', 'project_association',
]);
const preparationDiagnosticReasons = new Set([
  'credentials-unavailable', 'account-mismatch', 'not-current',
  'loading', 'account-not-found', 'account-inconsistent', 'source-version-conflict', 'authority-not-confirmed',
  'not_found', 'wrong_kind', 'malformed', 'locked', 'unavailable',
  'scope-unavailable', 'scope-retired', 'catalog-unobserved', 'source-unavailable', 'invalid-stored-content',
  'profile-target-unavailable', 'profile-catalog-incomplete', 'unreachable', 'unauthorized', 'forbidden',
  'unsupported', 'account-mode-mismatch', 'encryption-material-unavailable', 'cancelled',
  'plan-unprepared', 'account-lifetime-changed', 'prepared-settings-changed', 'profile-selection-changed',
  ...['active', 'captured'].flatMap(prefix => ['account-snapshot-unavailable', 'account-scope-changed',
    'account-availability-changed', 'account-settings-changed', 'account-keys-changed', 'account-profile-changed']
    .map(reason => `${prefix}-${reason}`)),
]);

const projectLaunchDiagnosticCodes = new Set([
  'project_requester_credentials_unavailable', 'project_finite_execution_unavailable',
]);
// Closed causal leaf codes emitted by the canonical Project launch refusal owner.
const projectLaunchDiagnosticReasons = new Set([
  'invocation_retired', 'runner_authority_unavailable', 'requester_not_current', 'ingress_missing',
  'settings_context_missing', 'settings_scope_unavailable', 'finite_runtime_unavailable',
]);

function extractErrorTextParts(error: unknown): string[] {
  if (typeof error === 'string') return [error];
  if (error instanceof Error) return [error.message];
  if (!error || typeof error !== 'object') return [];
  const record = error as Record<string, unknown>;
  const data = readRecord(record.data);
  return [record.message, data?.message, record.detail, record.error, record.code, record.status]
    .filter((part): part is string => typeof part === 'string');
}

function extractErrorText(error: unknown): string {
  return extractErrorTextParts(error)
    .join(' ');
}

function readProviderLimitCategory(error: unknown) {
  const data = readRecord(readRecord(error)?.data);
  return readConnectedServiceLimitCategoryV1(data?.limitCategory)
    ?? classifyProviderLimitEvidence([error, data]).category;
}

function refineProviderFailureSource(
  input: ClassifyPrimarySessionRuntimeIssueInput,
  fallback: SessionRuntimeIssueSourceV1,
): SessionRuntimeIssueSourceV1 {
  const text = extractErrorText(input.error).toLowerCase();
  if (/\btemporar(?:y|ily)\s+limiting\s+requests\b/u.test(text) && /\bnot\s+your\s+usage\s+limit\b/u.test(text)) {
    return 'agent_status_error';
  }
  if (classifyProviderOutputFailure(text).authenticationError) return 'auth_error';
  if (/\b(permission denied|permission blocked|blocked by policy|not allowed|access denied)\b/u.test(text)) {
    return 'permission_blocked';
  }
  const category = readProviderLimitCategory(input.error);
  if (category === 'usage_limit' || category === 'rate_limit') return 'usage_limit';
  return category === 'unknown' ? fallback : 'agent_status_error';
}

/** Interpret native construction evidence before prose leaves its owning process. */
function readNativeConstructionFailure(error: unknown): Readonly<{
  code: 'provider_endpoint_auth_required' | 'agent_startup_model_reconciliation_failed';
  failureReason: 'authentication_required' | 'auth_expired' | 'model_selection_required' | 'model_selection_invalid';
  failureCauseCode?: 'native_model_not_selectable';
}> | null {
  const text = extractErrorText(error).toLowerCase();
  const code = inspectOwnErrorCodeDataProperty(error);
  const nativeModelUnavailable = /\bmodel\b[^\n]*(?:\bnot selectable\b|\bunavailable in the native catalog\b)/u.test(text);
  if (code.kind === 'string' && code.value === 'model_selection_required') {
    return { code: 'agent_startup_model_reconciliation_failed', failureReason: 'model_selection_required' };
  }
  if (nativeModelUnavailable) {
    return { code: 'agent_startup_model_reconciliation_failed', failureReason: 'model_selection_invalid',
      failureCauseCode: 'native_model_not_selectable' };
  }
  const expiry = /\baccess token\b[^\n]*\bknown,?\s+current expiry\b/u.test(text);
  if (expiry || classifyProviderOutputFailure(text).authenticationError) {
    return { code: 'provider_endpoint_auth_required',
      failureReason: expiry || /\bexpired\b/u.test(text) ? 'auth_expired' : 'authentication_required' };
  }
  return null;
}

function normalizeNonEmptyString(value: unknown): string | null {
  const normalized = typeof value === 'string' ? value.trim() : '';
  return normalized.length > 0 ? normalized : null;
}

function normalizeNonNegativeInteger(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const normalized = Math.trunc(value);
  return normalized >= 0 ? normalized : null;
}

function normalizeNullableString(value: unknown, maxLength: number): string | null {
  const normalized = normalizeNonEmptyString(value);
  if (!normalized) return null;
  return normalized.length <= maxLength ? normalized : null;
}

function normalizeStateMode(value: unknown): 'shared' | 'isolated' | null {
  if (value === 'shared' || value === 'isolated') return value;
  return null;
}

function readProviderProcessExitAfterSwitchDetails(
  error: unknown,
): SessionRuntimeIssueV1['agentProcessExitAfterSwitch'] {
  const details = readRecord(readRecord(error)?.agentProcessExitAfterSwitch);
  if (!details) return undefined;
  const exitCode = normalizeNonNegativeInteger(details.exitCode);
  const signal = normalizeNullableString(details.signal, 128);
  const lastStderrLine = normalizeNullableString(details.lastStderrLine, 2_000);
  const vendorResumeId = normalizeNullableString(details.vendorResumeId, 512);
  const materializationRoot = normalizeNullableString(details.materializationRoot, 2_000);
  const effectiveStateMode = normalizeStateMode(details.effectiveStateMode);
  if (
    exitCode === null
    && signal === null
    && lastStderrLine === null
    && vendorResumeId === null
    && materializationRoot === null
    && effectiveStateMode === null
  ) {
    return undefined;
  }
  return {
    exitCode,
    signal,
    lastStderrLine,
    vendorResumeId,
    materializationRoot,
    effectiveStateMode,
  };
}

function normalizeRetryAfterMs(value: unknown): number | null {
  const direct = normalizeNonNegativeInteger(value);
  if (direct !== null) return direct;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const numeric = Number(trimmed);
  if (Number.isFinite(numeric) && numeric >= 0) return Math.trunc(numeric);
  const parsedDate = Date.parse(trimmed);
  if (!Number.isFinite(parsedDate)) return null;
  const deltaMs = parsedDate - Date.now();
  return deltaMs >= 0 ? Math.trunc(deltaMs) : null;
}

function readRetryAfterMs(error: unknown): number | null {
  const record = readRecord(error);
  const data = readRecord(record?.data);
  const headers = readRecord(record?.headers);
  const dataHeaders = readRecord(data?.headers);
  return normalizeRetryAfterMs(record?.retryAfterMs)
    ?? normalizeRetryAfterMs(record?.['retry-after-ms'])
    ?? normalizeRetryAfterMs(record?.retryAfter)
    ?? normalizeRetryAfterMs(record?.['retry-after'])
    ?? normalizeRetryAfterMs(headers?.['retry-after-ms'])
    ?? normalizeRetryAfterMs(headers?.['retry-after'])
    ?? normalizeRetryAfterMs(data?.retryAfterMs)
    ?? normalizeRetryAfterMs(data?.['retry-after-ms'])
    ?? normalizeRetryAfterMs(data?.retryAfter)
    ?? normalizeRetryAfterMs(data?.['retry-after'])
    ?? normalizeRetryAfterMs(dataHeaders?.['retry-after-ms'])
    ?? normalizeRetryAfterMs(dataHeaders?.['retry-after']);
}

function isTemporaryThrottleError(error: unknown): boolean {
  const text = extractErrorText(error).toLowerCase();
  return /\btemporar(?:y|ily)\s+limiting\s+requests\b/u.test(text)
    && /\bnot\s+your\s+usage\s+limit\b/u.test(text);
}

function buildTemporaryThrottleDetails(
  error: unknown,
  classification: ConnectedServiceRuntimeFailureClassification | null,
): SessionRuntimeTemporaryThrottleDetailsV1 | null {
  if (classification) {
    if (classification.kind !== 'rate_limit' && classification.kind !== 'temporary_throttle') return null;
    if (!hasConnectedServiceRuntimeAuthRecoveryContext(classification)) return null;
    const decision = decideConnectedServiceRecovery({ actor: 'automatic', issue: classification, selection: null });
    if (decision.action !== 'temporary_retry' || (!decision.profileId && !decision.groupId)) return null;
    return { v: 1, retryAfterMs: decision.retryAfterMs, recoverability: 'retry' };
  }
  if (!isTemporaryThrottleError(error)) return null;
  return {
    v: 1,
    retryAfterMs: readRetryAfterMs(error),
    recoverability: 'retry',
  };
}

function buildSafeModelNotFoundPreview(error: unknown): string | null {
  const match = extractErrorTextParts(error)
    .map((part) => /^model\s+not\s+found:\s*([^/\s]+)\/([^\s]+)\.?$/iu.exec(part.trim()))
    .find((candidate): candidate is RegExpExecArray => candidate !== null);
  if (!match) return null;

  const provider = match[1]?.trim() ?? '';
  const model = (match[2]?.trim() ?? '').replace(/\.+$/u, '');
  if (!/^[a-z0-9_.-]+$/iu.test(provider)) return null;
  if (!/^[a-z0-9_.:@/+~-]+$/iu.test(model)) return null;

  const modelRef = `${provider}/${model}`;
  if (modelRef.length > 180) return null;
  return `Model not found: ${modelRef}`;
}

function normalizeUrl(value: unknown): string | null {
  const raw = normalizeNonEmptyString(value);
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function buildUsageLimitDetailsFromProviderFailure(
  error: unknown,
  nowMs: number,
  resetAtMs?: number,
): SessionRuntimeUsageLimitDetailsV1 {
  const record = readRecord(error);
  const data = readRecord(record?.data);
  const timing = parseProviderResetAt({ body: data ?? error, headers: record?.headers ?? data?.headers, nowMs });
  const limitCategory = readProviderLimitCategory(error);
  return {
    v: 1,
    resetAtMs: resetAtMs ?? normalizeNonNegativeInteger(record?.resetAtMs ?? data?.resetAtMs) ?? timing.resetAtMs,
    retryAfterMs: normalizeNonNegativeInteger(record?.retryAfterMs ?? data?.retryAfterMs) ?? timing.retryAfterMs,
    quotaScope: 'unknown',
    recoverability: 'wait',
    ...(limitCategory === 'usage_limit' || limitCategory === 'rate_limit' ? { limitCategory } : {}),
  };
}

function readRecord(value: unknown): Readonly<Record<string, unknown>> | null {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) ? value as Readonly<Record<string, unknown>> : null;
}

function buildUsageLimitDetailsFromRuntimeAuthClassification(
  classification: Readonly<Record<string, unknown>> | null,
  measured: SessionRuntimeUsageLimitDetailsV1 | null,
): SessionRuntimeUsageLimitDetailsV1 | null {
  if (!classification) return null;
  const kind = normalizeNonEmptyString(classification.kind);
  if (![
    'usage_limit',
    'rate_limit',
    'temporary_throttle',
    'capacity',
    'auth_expired',
    'refresh_failed',
    'plan',
    'validation',
    'account_disabled',
  ].includes(kind ?? '')) return null;
  const serviceId = readBuiltInLegacyConnectedAccountServiceKeyIngress(classification.serviceId);
  if (!serviceId) return null;
  const groupId = normalizeNonEmptyString(classification.groupId);
  const profileId = normalizeNonEmptyString(classification.profileId);
  const hasConnectedServiceRecovery = hasConnectedServiceRuntimeAuthRecoveryContext(classification);
  const rateLimits = readRecord(classification.rateLimits);
  const providerLimitId = normalizeNonEmptyString(classification.providerLimitId ?? rateLimits?.providerLimitId);
  const limitCategory = readConnectedServiceLimitCategoryV1(classification.limitCategory ?? rateLimits?.limitCategory);
  const quotaScope = normalizeNonEmptyString(classification.quotaScope ?? rateLimits?.quotaScope);
  const action = readRecord(classification.action) ?? readRecord(rateLimits?.action);
  const actionKind = normalizeNonEmptyString(action?.kind);
  const actionUrl = actionKind === 'open_url' ? normalizeUrl(action?.url) : null;
  const actionLabelKey = normalizeNonEmptyString(action?.labelKey);
  const requiresManualIntervention = measured?.recoveryDecision === 'manual_intervention';
  return {
    v: 1,
    resetAtMs: requiresManualIntervention ? null : normalizeNonNegativeInteger(classification.resetsAtMs),
    retryAfterMs: requiresManualIntervention ? null : normalizeNonNegativeInteger(classification.retryAfterMs),
    quotaScope: quotaScope === 'workspace' || quotaScope === 'organization' || quotaScope === 'model' || quotaScope === 'provider' || quotaScope === 'unknown'
      ? quotaScope
      : 'account',
    recoverability: groupId && hasConnectedServiceRecovery ? 'switch_account' : requiresManualIntervention ? 'manual' : 'wait',
    ...(requiresManualIntervention ? { recoveryDecision: 'manual_intervention' } : {}),
    ...(limitCategory ? { limitCategory } : {}),
    ...(providerLimitId ? { providerLimitId } : {}),
    // The failed turn owns these observations. Recovery identity comes from the
    // auth classification below, even when the turn had measured quota windows.
    ...(measured?.utilization === undefined ? {} : { utilization: measured.utilization }),
    ...(measured?.effectiveMeterId === undefined ? {} : { effectiveMeterId: measured.effectiveMeterId }),
    ...(measured?.effectiveRemainingPct === undefined ? {} : { effectiveRemainingPct: measured.effectiveRemainingPct }),
    ...(measured?.allWindows === undefined ? {} : { allWindows: measured.allWindows }),
    planType: normalizeNonEmptyString(classification.planType),
    ...(actionKind === 'open_url' && actionUrl ? {
      action: { kind: 'open_url', ...(actionLabelKey ? { labelKey: actionLabelKey } : {}), url: actionUrl },
    } : {}),
    ...(hasConnectedServiceRecovery ? {
      connectedService: {
        serviceId,
        profileId,
        groupId,
      },
    } : {}),
  };
}

function refineRuntimeAuthClassificationSource(
  classification: Readonly<Record<string, unknown>> | null,
): SessionRuntimeIssueSourceV1 | null {
  const kind = normalizeNonEmptyString(classification?.kind);
  switch (kind) {
    case 'usage_limit':
      return 'usage_limit';
    case 'rate_limit':
    case 'temporary_throttle':
      return 'agent_status_error';
    case 'auth_expired':
    case 'refresh_failed':
      return 'auth_error';
    case 'capacity':
    case 'plan':
    case 'validation':
    case 'account_disabled':
      return 'agent_status_error';
    case 'dependency_failure':
      return 'dependency_failure';
    default:
      return null;
  }
}

/**
 * The Team-credential broker answers a refused request with a typed 403 whose
 * body deliberately mirrors a Provider error envelope, so an Agent relays it
 * either as a structured error object or as text it pasted into its message.
 * Both are read here, and the body is only believed when its admission code is
 * one this protocol defines — an upstream Provider's own `permission_error`
 * stays an ordinary Agent failure.
 */
type TeamCredentialDenial = Readonly<{
  reasonCode: ProviderBrokerAdmissionFailureCodeV1;
  details: SessionRuntimeTeamCredentialDenialDetailsV1 | null;
}>;

function readTeamCredentialDenialEnvelope(value: unknown): TeamCredentialDenial | null {
  const envelope = readRecord(readRecord(value)?.error);
  if (!envelope || envelope.type !== 'permission_error') return null;
  // The admission code is the discriminator: an upstream Provider's own
  // `permission_error` never carries one of these.
  const reason = ProviderBrokerAdmissionFailureCodeV1Schema.safeParse(envelope.code);
  if (!reason.success) return null;
  const parsed = SessionRuntimeTeamCredentialDenialDetailsV1Schema.safeParse({
    v: 1,
    resourceId: envelope.resourceId,
    reasonCode: reason.data,
    ...(envelope.usageLimit === undefined ? {} : { usageLimit: envelope.usageLimit }),
  });
  return { reasonCode: reason.data, details: parsed.success ? parsed.data : null };
}

/** Index just past the object that starts at `start`, or -1 when it never closes. */
function jsonObjectEnd(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < text.length; index += 1) {
    const character = text[index]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') inString = true;
    else if (character === '{') depth += 1;
    else if (character === '}') {
      depth -= 1;
      if (depth === 0) return index + 1;
    }
  }
  return -1;
}

function readEmbeddedTeamCredentialDenial(text: string): TeamCredentialDenial | null {
  const start = text.indexOf('{"type":"error"');
  if (start < 0) return null;
  const end = jsonObjectEnd(text, start);
  if (end < 0) return null;
  try {
    return readTeamCredentialDenialEnvelope(JSON.parse(text.slice(start, end)));
  } catch {
    return null;
  }
}

function readTeamCredentialDenial(error: unknown): TeamCredentialDenial | null {
  const record = readRecord(error);
  const direct = readTeamCredentialDenialEnvelope(record)
    ?? readTeamCredentialDenialEnvelope(readRecord(record?.data))
    ?? readTeamCredentialDenialEnvelope(readRecord(record?.body))
    ?? readTeamCredentialDenialEnvelope(readRecord(record?.details));
  if (direct) return direct;
  for (const part of extractErrorTextParts(error)) {
    const embedded = readEmbeddedTeamCredentialDenial(part);
    if (embedded) return embedded;
  }
  return null;
}

export function classifyPrimarySessionRuntimeIssue(
  input: ClassifyPrimarySessionRuntimeIssueInput,
): SessionRuntimeIssueV1 & Readonly<{ sanitizedPreview: string }> {
  const unwrapped = input.cause === 'session_error' ? unwrapTerminalHostCreationError(input.error) : input.error;
  if (unwrapped !== input.error) {
    return classifyPrimarySessionRuntimeIssue({ ...input, error: unwrapped });
  }
  const attachedDiagnostic = input.cause === 'session_error'
    ? AgentRuntimeDiagnosticDataV1Schema.safeParse(readRecord(input.error)?.diagnostic) : null;
  if (attachedDiagnostic?.success) {
    // Native open carries the same strict diagnostic on its Error. Normalize
    // once so source, recovery, privacy and preview use the ordinary owner path.
    return classifyPrimarySessionRuntimeIssue({ ...input, error: attachedDiagnostic.data });
  }
  const diagnostic = input.cause === 'session_error'
    ? AgentRuntimeDiagnosticDataV1Schema.safeParse(input.error)
    : null;
  const typedDiagnostic = diagnostic?.success ? diagnostic.data : null;
  const diagnosticDetails = readRecord(typedDiagnostic?.details);
  const structuredInputFailure = readStructuredInputPreparationFailure(input.error);
  const reportedCause = (typedDiagnostic
    ? projectProviderSessionFailureCause(typedDiagnostic, input.startupPhase ?? 'turn', { diagnosticCode: typedDiagnostic.code })
    : readSessionRuntimeFailureCause(input.error, input.startupPhase))
    ?? (input.startupPhase === 'client_start' ? readMcpCatalogStartupFailureCause(input.error) : undefined)
    ?? (structuredInputFailure?.preparationCause ? {
      phase: 'turn_start', failureReason: 'unknown', preparationCause: structuredInputFailure.preparationCause,
    } : undefined);
  // No turn exists yet while the Agent is being opened, so a cause reported as a turn's belongs to the start.
  const privateCause = input.startupPhase === 'client_start' && reportedCause?.phase === 'turn'
    ? { ...reportedCause, phase: input.startupPhase } : reportedCause;
  // The startup response addresses the requester. Runtime issues can reach Session viewers.
  const actionCause = privateCause?.actionCause;
  const failureCause = SessionRuntimeFailureCauseV1Schema.safeParse(actionCause && 'reasoningEffort' in actionCause
    ? { ...privateCause, actionCause: { ...actionCause, reasoningEffort: undefined } }
    : privateCause);
  const requestErrorCode = typeof diagnosticDetails?.requestErrorCode === 'number'
    && Number.isSafeInteger(diagnosticDetails.requestErrorCode) ? diagnosticDetails.requestErrorCode : null;
  // Reuse SessionRuntimeIssueV1.sanitizedPreview's existing 2,000-code-unit boundary.
  const diagnosticPreview = typedDiagnostic?.message?.trim()
    ? redactBugReportSensitiveText(`${requestErrorCode === null ? '' : `ACP ${requestErrorCode}: `}${typedDiagnostic.message}`).slice(0, SESSION_RUNTIME_ISSUE_PREVIEW_MAX_LENGTH)
    : null;
  const nativeFailureMessage = failureCause.success && failureCause.data.providerErrorMessage !== undefined
    ? redactBugReportSensitiveText(failureCause.data.providerErrorMessage) : undefined;
  const nativeFailurePreview = nativeFailureMessage?.trim()
    ? nativeFailureMessage.slice(0, SESSION_RUNTIME_ISSUE_PREVIEW_MAX_LENGTH)
    : null;
  const errorCode = inspectOwnErrorCodeDataProperty(input.error);
  // Home adapters preserve only their status; machine bootstrap can also throw
  // Axios' original error. Require Home provenance before applying its existing
  // endpoint policy, so an Agent's own HTTP failure stays an Agent failure.
  const homeError = input.error instanceof Error && input.error.cause instanceof HttpStatusError
    ? input.error.cause : input.error;
  const homeHttpFailure = input.cause === 'session_error' && (isRetryableAccountEncryptionCurrentnessError(input.error)
    || isRetryableMcpServerCatalogUnavailableError(input.error) || (() => {
    if (homeError instanceof HttpStatusError) return true;
    if (!axios.isAxiosError(homeError) || !homeError.config?.url) return false;
    try {
      const homeBase = `${resolveServerHttpBaseUrl()}/`;
      return new URL(homeError.config.url, homeError.config.baseURL ?? homeBase).href.startsWith(homeBase);
    } catch { return false; }
  })() && ['server_error', 'timeout', 'network'].includes(classifyServerEndpointError(homeError).kind));
  const runtimeAuthClassification = readConnectedServiceRuntimeFailureFromDiagnostic(input.error);
  const runtimeAuthSource = refineRuntimeAuthClassificationSource(runtimeAuthClassification);
  const declaredSource = input.cause === 'session_error'
    ? readDeclaredNativeRuntimeIssueSource(readRecord(input.error)?.details)
    : null;
  const unclassifiedFailureCause = !failureCause.success
    || failureCause.data.failureReason === 'unknown'
    || failureCause.data.failureReason === 'unclassified_provider_error';
  // The shared projection owns semantics; publication consumes its typed result.
  const diagnosticAuthenticationFailure = failureCause.success
    && failureCause.data.failureReason === 'authentication_required';
  const brokerCode = errorCode.kind === 'string'
    ? ProviderBrokerAdmissionFailureCodeV1Schema.safeParse(errorCode.value) : null;
  const brokerStartupCode = brokerCode?.success && declaredSource === 'team_credential' ? brokerCode.data : null;
  const agentProcessExitAfterSwitch = readProviderProcessExitAfterSwitchDetails(input.error);
  // A shared Team credential refusing the request is the fact the member has to
  // act on, so it outranks the Agent-shaped cause that carried it.
  const teamCredentialDenial = input.teamCredentialDenial
    ? { reasonCode: input.teamCredentialDenial.reasonCode, details: input.teamCredentialDenial }
    : readTeamCredentialDenial(input.error);
  const teamTurnPublicationWithdrawal = input.cause === 'session_error' && isWithdrawnTeamTurnPublication(failureCause.data)
    ? failureCause.data : undefined;
  const teamCredentialReason = teamCredentialDenial?.reasonCode
    ?? (declaredSource === 'team_credential' && failureCause.success
      ? ProviderBrokerAdmissionFailureCodeV1Schema.safeParse(failureCause.data.code).data
      : undefined)
    ?? (teamTurnPublicationWithdrawal ? 'access_removed' : undefined);
  const teamCredential = teamCredentialDenial?.details ?? null;
  const providerCode = !teamCredentialDenial && input.cause === 'session_error' && errorCode.kind === 'string'
    ? ProviderErrorCodeV1Schema.safeParse(errorCode.value) : null;
  // Closed Provider refusals use their static policy; native prose is not a structured cause.
  const nativeStartupDetail = input.startupPhase === 'client_start' && !teamCredentialDenial && !providerCode?.success
    ? readNativeStartupFailureDetail(input.error) : {};
  const nativeAuthFailureReason = declaredSource === 'auth_error' && failureCause.success
    && failureCause.data.phase === 'authentication' ? failureCause.data.failureReason : null;
  const nativeConstructionFailure = !teamCredentialDenial && errorCode.kind === 'string'
    && errorCode.value === SPAWN_SESSION_ERROR_CODES.AGENT_SIGNED_OUT
    ? { code: 'provider_endpoint_auth_required' as const, failureReason: 'authentication_required' as const }
    : input.startupPhase === 'client_start' && !teamCredentialDenial
    && !providerCode?.success && !(errorCode.kind === 'string' && readAgentStartupFailureCode(errorCode.value))
    ? nativeAuthFailureReason === 'authentication_required' || nativeAuthFailureReason === 'auth_expired'
      ? { code: 'provider_endpoint_auth_required' as const, failureReason: nativeAuthFailureReason }
      : !failureCause.success || failureCause.data.failureReason === 'unclassified_provider_error'
        ? readNativeConstructionFailure(input.error) : null
    : null;
  // Reconstruct only the closed code's policy; binding context and upstream prose stay private.
  // Keep the native status and allowance reports distinct from a Provider endpoint refusal.
  const nativeRateLimit = input.cause === 'session_error' && !teamCredentialDenial && failureCause.success
    && failureCause.data.failureReason === 'rate_limit' && declaredSource !== 'agent_status_error'
    && declaredSource !== 'usage_limit';
  const providerFailure = providerCode?.success ? createProviderErrorV1(providerCode.data)
    : nativeConstructionFailure?.code === 'provider_endpoint_auth_required'
      ? createProviderErrorV1(nativeConstructionFailure.code)
      : nativeRateLimit ? createProviderErrorV1('provider_endpoint_rate_limited') : null;
  const startupFailureCode = (!teamCredentialDenial && input.cause === 'session_error'
    && errorCode.kind === 'string' ? readAgentStartupFailureCode(errorCode.value) : null)
    ?? (nativeConstructionFailure?.code === 'agent_startup_model_reconciliation_failed' ? nativeConstructionFailure.code : null);
  // The effect-boundary code only says a refusal came before any effect; a
  // closed cause it carries is what the person can act on.
  const carriedPreparationCode = errorCode.kind === 'string'
    && errorCode.value === 'native_agent_privileged_effect_authority_unavailable' && failureCause.success
    ? readSessionPreparationFailureCode(failureCause.data.code) : null;
  const preparationFailureCode = !teamCredentialDenial && input.cause === 'session_error'
    && errorCode.kind === 'string' ? brokerStartupCode ?? carriedPreparationCode
      ?? failureCause.data?.connectedServicesDefault?.reason
      ?? (brokerCode?.success ? null : readSessionPreparationFailureCode(errorCode.value)) : null;
  const sessionPreparationFailureCode = preparationFailureCode === 'mcp_catalog_unavailable'
    && (!failureCause.success || failureCause.data.phase !== 'client_start') ? null : preparationFailureCode;
  const requesterRefusalCode = !teamCredentialDenial && input.cause === 'session_error' && errorCode.kind === 'string'
    ? readRequesterSessionRuntimeRefusalCode(errorCode.value) : null;
  const missingCli = !teamCredentialDenial
    && errorCode.kind === 'string'
    && errorCode.value === SPAWN_SESSION_ERROR_CODES.AGENT_CLI_MISSING;
  const catalogUnavailable = !teamCredentialDenial
    && errorCode.kind === 'string'
    && errorCode.value === DAEMON_PLUGIN_TOOL_CATALOG_UNAVAILABLE_CODE;
  const metadataPrivacyUpgradeRequired = !teamCredentialDenial
    && errorCode.kind === 'string'
    && errorCode.value === 'metadata_privacy_upgrade_required';
  // This Machine's sign-in can't open the Account's content: the cause is known, not a provider failure.
  const reLinkRequired = !teamCredentialDenial
    && errorCode.kind === 'string'
    && errorCode.value === PAIRING_CONTENT_RELINK_REQUIRED;
  // Host turn publication reclassifies its typed diagnostic, not the original Error instance.
  const promptPreparationCode = teamCredentialDenial ? null
    : homeHttpFailure ? 'preparation_pending'
    : structuredInputFailure ? structuredInputFailure.retryable ? 'preparation_pending'
      : finalInputRefusalCodes.has(structuredInputFailure.code) ? structuredInputFailure.code : 'attachment_unavailable'
    : input.error instanceof PromptStackPreparationError
      ? input.error.cause instanceof HomeTargetResolutionError ? input.error.cause.code : input.error.code
    : input.cause === 'session_error' && errorCode.kind === 'string'
      && (errorCode.value === 'context_source_unavailable' || errorCode.value === 'role_overrides_unavailable'
        || errorCode.value === 'role_source_incomplete'
        || errorCode.value === 'metadata_tuple_ambiguous'
        || errorCode.value === 'project_requester_credentials_unavailable') ? 'preparation_pending'
    : declaredSource === 'dependency_failure' && errorCode.kind === 'string'
      && (errorCode.value === 'preparation_pending' || errorCode.value === 'attachment_unavailable'
        || finalInputRefusalCodes.has(errorCode.value)
        || errorCode.value === 'profile_missing' || errorCode.value === 'invalid_target'
        || errorCode.value === 'identity_unobserved' || errorCode.value === 'identity_mismatch')
    ? errorCode.value
    : input.preparingPrompt === true && !typedDiagnostic && !providerFailure
      && !startupFailureCode && !sessionPreparationFailureCode && !runtimeAuthSource && !declaredSource
    ? 'preparation_pending' : null;
  const source = missingCli || catalogUnavailable || metadataPrivacyUpgradeRequired || reLinkRequired || promptPreparationCode
    || startupFailureCode === 'agent_cli_update_required'
    || sessionPreparationFailureCode === 'agent_isolation_unavailable'
    || sessionPreparationFailureCode === 'agent_cli_not_runnable'
    || sessionPreparationFailureCode === 'mcp_catalog_unavailable'
    ? 'dependency_failure' as const
    : teamCredentialReason || brokerStartupCode
    ? 'team_credential' as const
    : nativeConstructionFailure?.code === 'provider_endpoint_auth_required'
    ? 'auth_error' as const
    : failureCause.data?.code === 'usage_limit' && failureCause.data.phase === 'client_start'
    ? 'usage_limit' as const
    : runtimeAuthSource
    ? runtimeAuthSource
    : declaredSource
    ? declaredSource
    : input.cause === 'process_exit' && agentProcessExitAfterSwitch
    ? 'agent_process_exit_after_switch'
    : diagnosticAuthenticationFailure
    ? 'auth_error' as const
    : input.cause === 'status_error'
    ? refineProviderFailureSource(input, input.fallbackSource ?? causeSourceMap[input.cause])
    : causeSourceMap[input.cause ?? 'unknown'] ?? 'unknown';
  const occurredAt = normalizeNonNegativeInteger(input.occurredAt) ?? Date.now();
  const declaredUsageLimit = declaredSource || source === 'usage_limit'
    ? SessionRuntimeUsageLimitDetailsV1Schema.safeParse(readRecord(readRecord(input.error)?.details)?.usageLimit).data ?? null
    : null;
  const usageLimit = buildUsageLimitDetailsFromRuntimeAuthClassification(runtimeAuthClassification, declaredUsageLimit)
    ?? declaredUsageLimit
    ?? (source === 'usage_limit'
      ? buildUsageLimitDetailsFromProviderFailure(input.error, occurredAt, failureCause.data?.resetAtMs) : null);
  const temporaryThrottle = source === 'agent_status_error'
    ? buildTemporaryThrottleDetails(input.error, runtimeAuthClassification)
    : null;
  const agentId = normalizeNonEmptyString(input.provider);
  const agentTurnId = normalizeNonEmptyString(input.agentTurnId);
  const sessionSeq = normalizeNonNegativeInteger(input.sessionSeq);
  const code = missingCli ? SPAWN_SESSION_ERROR_CODES.AGENT_CLI_MISSING
    : catalogUnavailable ? DAEMON_PLUGIN_TOOL_CATALOG_UNAVAILABLE_CODE
    : metadataPrivacyUpgradeRequired ? 'metadata_privacy_upgrade_required'
    : reLinkRequired ? PAIRING_CONTENT_RELINK_REQUIRED
    : promptPreparationCode ?? startupFailureCode ?? sessionPreparationFailureCode ?? requesterRefusalCode ?? providerFailure?.code ?? (temporaryThrottle && !runtimeAuthClassification ? 'provider_temporary_throttle'
      : source === 'agent_session_error' || source === 'agent_status_error'
        || (source === 'auth_error' && diagnosticAuthenticationFailure)
        ? typedDiagnostic?.code ?? source : source);
  const nativeAuthPreview = presentNativeSessionSignInPreview({ code, source, ...(agentId ? { agentId } : {}) });

  return {
    v: 1,
    scope: 'primary_session',
    status: 'failed',
    code,
    source,
    occurredAt,
    ...(sessionSeq === null ? {} : { sessionSeq }),
    ...(agentId === null ? {} : { agentId }),
    ...(agentTurnId === null ? {} : { agentTurnId }),
    sanitizedPreview: (missingCli ? AGENT_CLI_MISSING_PREVIEW : null)
      ?? (catalogUnavailable ? DAEMON_PLUGIN_TOOL_CATALOG_UNAVAILABLE_PREVIEW : null)
      ?? (metadataPrivacyUpgradeRequired ? 'Session startup needs a compatible Home. Update or reconnect, then retry the Session.' : null)
      ?? (reLinkRequired ? "This Machine can't open your Account's encrypted content. If the Machine is yours, sign it in again, then retry the Session." : null)
      ?? (errorCode.kind === 'string' && errorCode.value === 'metadata_tuple_ambiguous'
        ? 'Session state could not be confirmed. Check the Home connection, then retry the Session.' : null)
      ?? (homeHttpFailure ? 'Session startup could not reach a ready Home. Check the Home connection, then retry the Session.' : null)
      ?? (promptPreparationCode ? 'Prompt context could not be prepared. Check the selected documents and Home connection, then retry the Session.' : null)
      ?? (sessionPreparationFailureCode === 'agent_cli_not_runnable'
        ? readSessionStartupFailurePreview(sessionPreparationFailureCode, agentId ? resolveAgentDisplayTitle(agentId) : null) : null)
      // Only the Agent knows which version is missing and how to update it.
      ?? (startupFailureCode === 'agent_cli_update_required' ? nativeFailurePreview ?? diagnosticPreview : null)
      ?? (startupFailureCode ? nativeFailurePreview
        ?? readSessionStartupFailurePreview(startupFailureCode, null, nativeConstructionFailure ?? (failureCause.success ? failureCause.data : undefined)) : null)
      ?? (teamCredentialReason ? presentSessionTeamCredentialRefusalPreview(teamCredentialReason, teamCredential?.usageLimit?.resetsAtUtc) : null)
      ?? (sessionPreparationFailureCode ? readSessionStartupFailurePreview(sessionPreparationFailureCode) : null)
      ?? (requesterRefusalCode ? REQUESTER_SESSION_RUNTIME_REFUSAL_PREVIEWS[requesterRefusalCode] : null)
      ?? nativeAuthPreview
      ?? (providerFailure ? presentProviderCliRefusal(providerFailure).slice(0, 2).join(' ') : null)
      ?? buildSafeModelNotFoundPreview(input.error)
      ?? (temporaryThrottle ? 'Provider is temporarily limiting requests'
        : failureCause.success && (failureCause.data.httpStatus === 402 || failureCause.data.httpStatus === 429)
          ? presentSessionRuntimeIssueSourcePreview(source, failureCause.data)
        : source === 'agent_session_error' || source === 'agent_status_error' ? nativeFailurePreview ?? diagnosticPreview ?? SESSION_RUNTIME_ISSUE_PREVIEW_BY_SOURCE[source]
          : presentSessionRuntimeIssueSourcePreview(source, failureCause.data)),
    ...(usageLimit === null ? {} : { usageLimit }),
    ...(teamCredential === null ? {} : { teamCredential }),
    ...(temporaryThrottle === null ? {} : { temporaryThrottle }),
    ...(teamCredentialReason && !teamCredential ? { failureCause: {
      phase: input.startupPhase ?? 'turn' as const,
      failureReason: 'unknown' as const,
      ...(failureCause.success ? failureCause.data : {}),
      code: teamTurnPublicationWithdrawal?.code ?? teamCredentialReason,
      ...(nativeFailureMessage === undefined ? {} : { providerErrorMessage: nativeFailureMessage }),
    } } : reLinkRequired ? { failureCause: { phase: input.startupPhase ?? 'turn' as const,
      code: PAIRING_CONTENT_RELINK_REQUIRED, failureReason: 'unknown' as const } }
    : nativeConstructionFailure ? { failureCause: { phase: 'client_start' as const,
      ...(nativeConstructionFailure.failureCauseCode ? { code: nativeConstructionFailure.failureCauseCode } : {}),
      ...(requestErrorCode === null ? {} : { providerErrorCode: requestErrorCode }),
      ...(failureCause.success ? failureCause.data : {}),
      failureReason: nativeConstructionFailure.failureReason,
      ...(nativeFailureMessage === undefined ? {} : { providerErrorMessage: nativeFailureMessage }) } }
      : input.cause === 'status_error' && source === 'auth_error'
        && unclassifiedFailureCause ? {
      failureCause: { ...readNativeStartupFailureDetail(input.error),
        ...(failureCause.success ? failureCause.data : {}),
        phase: 'authentication', failureReason: 'authentication_required' },
    } : failureCause.success ? { failureCause: {
      ...((failureCause.data.launchKind !== undefined || (failureCause.data.failureReason === 'unclassified_provider_error'
        && source === 'agent_session_error' && !startupFailureCode)) ? nativeStartupDetail : {}),
      ...failureCause.data,
      ...(nativeFailureMessage === undefined ? {} : { providerErrorMessage: nativeFailureMessage }) } } : input.startupPhase ? {
      failureCause: { phase: input.startupPhase,
        failureReason: source === 'dependency_failure' ? 'unknown' : 'unclassified_provider_error',
        ...(source === 'agent_session_error' && (!startupFailureCode || (input.error instanceof Error && input.error.cause !== undefined)) ? nativeStartupDetail : {}),
        ...(requestErrorCode === null ? {} : { providerErrorCode: requestErrorCode }) },
    } : typedDiagnostic && source === 'agent_session_error' ? {
      failureCause: { phase: 'turn', failureReason: 'unclassified_provider_error',
        providerErrorCode: typedDiagnostic.code },
    } : {}),
    ...(agentProcessExitAfterSwitch === undefined ? {} : { agentProcessExitAfterSwitch }),
  };
}
