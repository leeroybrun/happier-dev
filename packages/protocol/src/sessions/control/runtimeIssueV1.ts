import { classifyProviderOutputFailure } from '../../providers/outputFailure.js';
export { classifyProviderOutputFailure, type ProviderOutputFailureClassification } from '../../providers/outputFailure.js';
import { isPluginErrorData } from '../../plugins/errors.js';
import { REASONING_EFFORT_NOT_ALLOWED, presentTeamReasoningEffortRefusal } from '../../providers/catalog/reasoningEffort.js';
import { ActionFailureCauseV1Schema, projectActionFailureCauseV1 } from '../../actions/actionExecutionResult.js';
import { ProviderErrorCodeV1Schema } from '../../providers/errors.js';
import { lazyZodSchema } from '../../lazyZodSchema.js';
import { z } from '../../zodRuntimePolicy.js';

import { isUnsafeTelemetryDataKey } from '../../common/sensitiveKeys.js';
import {
  ConnectedServiceAuthGroupIdSchema,
  ConnectedServiceProfileIdSchema,
} from '../../connect/connectedServiceSchemas.js';
import { ConnectedAccountServiceKeyIngressSchema } from '../../connect/connectedServiceBindings.js';
import { ConnectedServiceLimitCategoryV1Schema } from '../../connect/connectedServiceLimitCategory.js';
import { AgentIdV1Schema } from '../../agents/agentIdV1.js';
import { NonBlankOpaqueIdentifierSchema } from '../../strings/opaqueIdentifier.js';
import { ProviderBrokerAdmissionFailureCodeV1Schema, type ProviderBrokerAdmissionFailureCodeV1 } from '../../providers/brokerAdmissionFailureCodeV1.js';
import { TeamCredentialBrokerApplicationFailureCodeV1Schema } from '../../providers/brokerApplicationFailureCodeV1.js';
import { TeamCredentialUsageLimitDenialV1Schema } from '../../teams/credentials/usageV1.js';
import { ConnectedServicesDefaultUnavailableDetailsV1Schema } from '../../connect/connectedServiceUxDiagnostics.js';

export const TurnTerminalStatusV1Schema = lazyZodSchema(() => z.enum(['completed', 'cancelled', 'failed']));
export type TurnTerminalStatusV1 = z.infer<typeof TurnTerminalStatusV1Schema>;

export const PrimaryTurnStatusV1Schema = lazyZodSchema(() => z.union([
  z.literal('in_progress'),
  z.literal('waiting'),
  TurnTerminalStatusV1Schema,
]));
export type PrimaryTurnStatusV1 = z.infer<typeof PrimaryTurnStatusV1Schema>;

export const SessionRuntimeIssueSourceV1Schema = lazyZodSchema(() => z.enum([
  'agent_status_error',
  'agent_process_exit',
  'agent_process_exit_after_switch',
  'agent_session_error',
  'usage_limit',
  /** A shared Team credential refused the request at the Home broker. */
  'team_credential',
  'auth_error',
  'dependency_failure',
  'stream_error',
  'permission_blocked',
  'unknown',
]));
export type SessionRuntimeIssueSourceV1 = z.infer<typeof SessionRuntimeIssueSourceV1Schema>;

/** Closed startup diagnostics shared by Agent adapters and the host issue projector. */
export const AGENT_STARTUP_FAILURE_PREVIEWS = {
  agent_startup_rpc_rejected: 'Agent startup was rejected by its native API',
  agent_startup_transport_failed: 'Agent startup transport failed',
  agent_startup_invalid_state: 'Agent startup encountered invalid local runtime state',
  agent_startup_model_reconciliation_failed: 'The selected model could not be applied during startup. Review the model selection, then retry the session.',
  agent_startup_failed: 'Agent startup failed',
  agent_own_model_unavailable: 'The Agent has no model it can use without a sign-in or a Provider. Sign in to the Agent on its computer, or choose a model from a Provider.',
  agent_conversation_stays_with_provider: 'This Agent can’t take the conversation from a Provider to its own sign-in. Choose a model from a Provider, or start a new Session.',
  agent_cli_update_required: 'The Agent CLI is too old for this Session. Update the Agent CLI, then try again.',
  agent_session_fork_unavailable: 'The requested native session fork is unavailable.',
  plugin_exec_system_tool_resolution_unavailable: 'Agent system-tool executable resolution is unavailable',
  plugin_exec_managed_dependency_resolution_unavailable: 'Agent managed-dependency executable resolution is unavailable',
  native_adapter_invocation_unavailable: 'Agent native runtime invocation is unavailable',
  AGENT_RESUME_PROVIDER_STATE_MISSING: 'The native agent state needed to resume is missing. Start a new Session to continue.',
  agent_resume_session_in_use: 'This conversation is still open in another program. Close it there and try again.',
  codex_continuation_unreachable: 'The saved conversation is unavailable. Continue from this Session’s history.',
  cursor_workspace_trust_required: 'Cursor needs you to trust this folder first. On the machine, run cursor-agent in the folder and trust it, then start the session again.',
  gemini_workspace_trust_required: 'Gemini can’t approve edits by itself in a folder you haven’t trusted. On the machine, run gemini in the folder and trust it, then start the session again. Or choose a permission mode that asks first.',
  codex_refresh_free_auth_unsupported: 'Agent startup authentication is unavailable',
  cloud_permission_policy_unsupported: 'This cloud Agent cannot follow the permission chosen for this message. Choose another permission and edit the message to send it again, or start a new Session on your own computer.',
  cloud_agent_unreachable: 'This Agent’s cloud can’t be reached, so your message wasn’t sent. Send it again once the cloud can be reached.',
  agent_tool_list_unsupported: 'This Agent can’t keep to a tool list with these settings. Choose another permission mode or another Agent, or start without the list.',
  acp_permission_intent_unsupported: 'This Agent can’t work in this permission mode. Choose another mode or another Agent.',
  role_policy_unenforceable: 'This Agent can’t be limited to reading files. Choose another Agent.',
  codex_cloud_github_origin_required: 'The Agent cannot use the selected checkout for Cloud startup.',
  cloud_target_not_found: 'The saved Cloud environment or computer was not found. Check its ID, then start a new Session.',
  plugin_services_managed_provider_authority_unavailable: 'Access to the shared provider is unavailable. Check the Gateway and its machine connection, then retry the session.',
  provider_endpoint_unavailable: 'The provider endpoint is unavailable. Check the Gateway and its machine connection, then retry the session.',
  session_holder_unavailable: 'This Happier installation is missing its Session holder. Reinstall Happier on this machine, then retry the session.',
} as const;
export type AgentStartupFailureCode = keyof typeof AGENT_STARTUP_FAILURE_PREVIEWS;

/** The Agent won't start until the person changes a setting or does something on the computer; their text says what. */
const PERSON_MUST_ACT_START_REFUSALS: readonly unknown[] = [
  'agent_tool_list_unsupported', 'acp_permission_intent_unsupported', 'role_policy_unenforceable',
  'cursor_workspace_trust_required', 'gemini_workspace_trust_required',
] satisfies readonly AgentStartupFailureCode[];

export function isPersonMustActStartRefusal(code: unknown): boolean {
  return PERSON_MUST_ACT_START_REFUSALS.includes(code);
}

/** The one refusal of a model change that would leave the conversation behind, for a running and a stopped Session. */
export const AGENT_CONVERSATION_STAYS_WITH_PROVIDER_REFUSAL = {
  status: 'unsupported',
  reason: AGENT_STARTUP_FAILURE_PREVIEWS.agent_conversation_stays_with_provider,
  failureCause: { code: 'agent_conversation_stays_with_provider', phase: 'thread_open',
    failureReason: 'session_configuration_invalid', retryable: false },
} as const;

export function readAgentStartupFailureCode(value: unknown): AgentStartupFailureCode | null {
  return typeof value === 'string' && Object.hasOwn(AGENT_STARTUP_FAILURE_PREVIEWS, value)
    ? value as AgentStartupFailureCode
    : null;
}

/**
 * Why a Machine refused to run a requester's Session (a Session started for another Account on a shared
 * Machine): the daemon's lifecycle handler emits these as launch-error codes and clients present them.
 */
export const REQUESTER_SESSION_RUNTIME_REFUSAL_PREVIEWS = {
  requester_session_runtime_owner_unavailable: 'The requester Session runtime owner is unavailable.',
  requester_machine_admission_unavailable: 'The requester Machine admission is unavailable.',
  requester_session_custody_unavailable: 'The requester Session credential custody is unavailable.',
  requester_session_bootstrap_mismatch: 'The recovered requester Session binding does not match this request.',
  requester_session_bootstrap_not_current: 'The recovered requester Session authority is no longer current.',
  connected_account_not_lent: 'Runs of this Session can only use the AI accounts lent to it.',
  lent_accounts_session_restart_required: 'Stop this Session and send a message to continue it.',
} as const;
export type RequesterSessionRuntimeRefusalCode = keyof typeof REQUESTER_SESSION_RUNTIME_REFUSAL_PREVIEWS;

export function readRequesterSessionRuntimeRefusalCode(value: unknown): RequesterSessionRuntimeRefusalCode | null {
  return typeof value === 'string' && Object.hasOwn(REQUESTER_SESSION_RUNTIME_REFUSAL_PREVIEWS, value)
    ? value as RequesterSessionRuntimeRefusalCode
    : null;
}

const CODEX_REFRESH_FREE_AUTH_FAILURE_REASONS = [
  'refresh_bridge_unavailable', 'provider_account_identity_unavailable',
  'experimental_api_unavailable', 'workspace_incompatible',
  'credential_family_mismatch', 'live_hot_auth_failed',
] as const;

export type AgentStartupFailureDetails = Readonly<{
  reason: typeof CODEX_REFRESH_FREE_AUTH_FAILURE_REASONS[number];
}>;

/** Only the known startup code's closed diagnostic may survive error redaction. */
export function readAgentStartupFailureDetails(error: unknown): AgentStartupFailureDetails | null {
  if (!error || typeof error !== 'object' || !('code' in error)
    || error.code !== 'codex_refresh_free_auth_unsupported') return null;
  const details = 'details' in error ? error.details : undefined;
  const reason = 'reason' in error ? error.reason
    : details && typeof details === 'object' && 'reason' in details ? details.reason : undefined;
  for (const known of CODEX_REFRESH_FREE_AUTH_FAILURE_REASONS) {
    if (reason === known) return { reason: known };
  }
  return null;
}

export const TEAM_CREDENTIAL_FAILURE_PREVIEW = 'Shared Team credential refused the request';

/** Closed diagnostics from native Session launch material preparation. */
export const AGENT_ISOLATION_LAUNCH_MATERIAL_FAILURE_PREVIEWS = {
  session_launch_material_missing: 'Session launch material is unavailable. Retry starting the session.',
  managed_binary_missing: 'The managed Happier binary is unavailable for Agent isolation. Review the machine setup, then retry the session.',
  session_mcp_context_missing: 'The Session MCP context is unavailable for Agent isolation. Retry starting the session.',
} as const;
export type AgentIsolationLaunchMaterialFailureCode = keyof typeof AGENT_ISOLATION_LAUNCH_MATERIAL_FAILURE_PREVIEWS;

export function isAgentIsolationLaunchMaterialFailureCode(value: unknown): value is AgentIsolationLaunchMaterialFailureCode {
  return typeof value === 'string' && Object.hasOwn(AGENT_ISOLATION_LAUNCH_MATERIAL_FAILURE_PREVIEWS, value);
}

/** Code-only failures returned by daemon preparation and skill delivery.
 * PluginError accepts arbitrary plugin strings; only these host-owned codes
 * may cross startup diagnostic and launch-result boundaries. Broker codes use
 * their schema at lookup time so cyclic Protocol entry graphs can initialize. */
export const RESTRICTED_SESSION_TRANSPORT_SCOPE_MISMATCH = 'restricted_session_transport_scope_mismatch';

export const SESSION_PREPARATION_FAILURE_PREVIEWS = {
  [RESTRICTED_SESSION_TRANSPORT_SCOPE_MISMATCH]: 'This Machine could not connect to the approved Home for this Session. Check the Home and Machine before starting again.',
  ...AGENT_ISOLATION_LAUNCH_MATERIAL_FAILURE_PREVIEWS,
  ACCOUNT_SETTINGS_SCOPE_CHANGED: 'Account Settings changed during startup. Retry starting the session.',
  no_eligible_member: 'No eligible Connected Account is available. Review Connected Accounts, then retry the session.',
  no_eligible_group_member: 'No eligible Connected Account is available. Review Connected Accounts, then retry the session.',
  connected_account_purpose_catalog_unavailable: 'Default Connected Accounts are temporarily unavailable. Retry starting the session.',
  connected_services_default_settings_invalid: 'Default Connected Account settings are invalid. Review Connected Accounts, then retry starting the session.',
  agent_cli_not_runnable: 'This Agent cannot run as this member. Install its Happier-managed runtime.',
  agent_isolation_unavailable: 'Agent isolation is unavailable. Ask the machine owner to review its setup, then retry the session.',
  filesystem_identity_custody_unavailable: 'Agent isolation is unavailable. Ask the machine owner to review its setup, then retry the session.',
  plugin_disabled: 'This Agent plugin is disabled. Re-enable it in Plugins to resume this Session.',
  plugin_mcp_preparation_unavailable: 'Plugin MCP preparation is unavailable. Check the target machine, then retry the session.',
  mcp_tool_catalog_unavailable: 'An MCP tool catalog could not be read before Agent startup. Check the selected MCP servers, then retry the session.',
  mcp_catalog_unavailable: 'MCP catalog access changed during Session startup. Retry starting the Session.',
  project_association_unavailable: 'The Session’s Project association could not be read. Check the Home connection and Account encryption access, then retry the session.',
  project_source_unavailable: 'The selected Project Source could not be read. Check your access to the Source, then retry the session.',
  project_prompt_entry_unavailable: 'A required Project prompt could not be read. Check the Project prompt library, then retry the session.',
  project_environment_binding_unavailable: 'Required Project environment bindings are unavailable. Review the Project variables and selected profile, then retry the session.',
  agent_runtime_daemon_service_generation_not_current: 'The runner agent generation is no longer current. Retry the session on the target machine.',
  native_agent_privileged_effect_authority_unavailable: 'Runner daemon authority is unavailable. Check the target machine, then retry the session.',
  native_agent_privileged_effect_outcome_unknown: 'Runner daemon preparation could not be confirmed. Check the session and target machine before retrying.',
  permission_denied: 'This operation is not permitted. Review your access before retrying.',
  admission_unavailable: 'This operation could not be authorized. Check the target machine before retrying.',
  controller_unavailable: 'The control machine is unavailable. Check its connection before retrying.',
  controller_retired: 'The control machine or its installation is no longer active. Review the selected machine before retrying.',
  credential_unavailable: 'The selected credential is unavailable. Review its configuration and access before retrying.',
  provider_incompatible_with_agent: 'This Agent does not support the selected credential kind or brokered Team source. For a native-only Agent, use your own login or choose an Agent that supports brokered providers.',
  provider_unavailable: 'The selected provider is unavailable. Review its configuration before retrying.',
  request_conflict: 'The request conflicts with the saved operation. Check its current status before retrying.',
  intent_changed: 'The requested operation is no longer current. Review the machine state before retrying.',
  managed_not_found: 'The managed machine could not be found. Review the selected machine before retrying.',
  enrollment_retired: 'The machine enrollment is no longer active. Review the selected machine before retrying.',
  resource_mismatch: 'The request no longer matches the selected resource. Review it before retrying.',
  action_outcome_unknown: 'The external operation could not be confirmed. Check its current status before retrying.',
  daemon_draining: 'The target machine is temporarily pausing new work. Retry the session when it is ready.',
  daemon_shutting_down: 'Happier is shutting down on the target machine. Restart it there, then retry the session.',
  skills_unavailable: 'Skill delivery is unavailable. Check the target machine, then retry the session.',
  broker_unavailable: 'The computer this model connection runs through can’t be reached. Start Happier there, then retry the session.',
  team_credential_provider_selection_not_current: 'The selected Team provider is unavailable. Review the Team model selection, then retry the session.',
  team_credential_model_selection_required: 'Choose a Team model before starting this session.',
  team_credential_binding_not_current: 'The Team model connection on this machine was reset. Send your message again.',
  resource_corrupt: 'The selected Team credential needs repair. Ask its owner to repair it, then retry the session.',
  policy_denied: 'Team policy does not permit this credential use. Review the Team policy before retrying the session.',
} as const;
export type SessionPreparationFailureCode = keyof typeof SESSION_PREPARATION_FAILURE_PREVIEWS
  | ProviderBrokerAdmissionFailureCodeV1 | typeof REASONING_EFFORT_NOT_ALLOWED;

export function readSessionPreparationFailureCode(value: unknown): SessionPreparationFailureCode | null {
  if (typeof value !== 'string') return null;
  if (value === REASONING_EFFORT_NOT_ALLOWED) return value;
  if (Object.hasOwn(SESSION_PREPARATION_FAILURE_PREVIEWS, value)) return value as SessionPreparationFailureCode;
  const brokerCode = ProviderBrokerAdmissionFailureCodeV1Schema.safeParse(value);
  return brokerCode.success ? brokerCode.data : null;
}

/** The person-facing cause of a closed startup failure, or null when the code names no startup failure. */
export function readSessionStartupFailurePreview(
  value: unknown,
  agentTitle?: string | null,
  failureCause?: Pick<z.infer<typeof SessionRuntimeFailureCauseV1Schema>, 'code' | 'failureReason' | 'actionCause'>,
): string | null {
  if (value === REASONING_EFFORT_NOT_ALLOWED) {
    const cause = failureCause?.actionCause;
    return cause && 'reasoningEffort' in cause && cause.reasoningEffort
      ? presentTeamReasoningEffortRefusal(cause.reasoningEffort, agentTitle ?? undefined)
      : 'This Team does not allow the selected reasoning effort for this model.';
  }
  if (value === 'agent_startup_model_reconciliation_failed'
    && failureCause?.failureReason === 'model_selection_required') {
    return 'Choose an explicit model before starting this session. The connected account has no verified default model.';
  }
  if (value === 'preparation_pending' && failureCause?.code === 'encryption-material-unavailable') {
    return 'This Machine needs Account encryption access to open the Prompt Library before starting this Session.';
  }
  // Titles come from the installed Agent catalog, never from the thrown error.
  if (value === 'agent_cli_not_runnable' && agentTitle) {
    return `Agent '${agentTitle}' cannot run as this member. Install its Happier-managed runtime.`;
  }
  const preparation = readSessionPreparationFailureCode(value);
  if (preparation) {
    return Object.hasOwn(SESSION_PREPARATION_FAILURE_PREVIEWS, preparation)
      ? SESSION_PREPARATION_FAILURE_PREVIEWS[preparation as keyof typeof SESSION_PREPARATION_FAILURE_PREVIEWS]
      : TEAM_CREDENTIAL_FAILURE_PREVIEW;
  }
  const startup = readAgentStartupFailureCode(value);
  return startup ? AGENT_STARTUP_FAILURE_PREVIEWS[startup] : null;
}

const SessionRuntimeAgentProcessExitAfterSwitchDetailsV1Schema = lazyZodSchema(() => z.strictObject({
    exitCode: z.nullable(z.number().check(z.int())),
    signal: z.nullable(z.string().check(z.trim(), z.minLength(1), z.maxLength(128))),
    lastStderrLine: z.nullable(z.string().check(z.trim(), z.minLength(1), z.maxLength(2_000))),
    vendorResumeId: z.nullable(NonBlankOpaqueIdentifierSchema.check(z.maxLength(512))),
    materializationRoot: z.nullable(z.string().check(z.trim(), z.minLength(1), z.maxLength(2_000))),
    effectiveStateMode: z.nullable(z.enum(['shared', 'isolated'])),
  }));

const LEGACY_RUNTIME_ISSUE_SOURCE_BY_VALUE = {
  provider_status_error: 'agent_status_error',
  provider_process_exit: 'agent_process_exit',
  provider_process_exit_after_switch: 'agent_process_exit_after_switch',
  provider_session_error: 'agent_session_error',
} as const satisfies Readonly<Record<string, SessionRuntimeIssueSourceV1>>;

function normalizeLegacyRuntimeIssueStringField(
  record: Record<string, unknown>,
  legacyKey: string,
  canonicalKey: string,
): Record<string, unknown> | null {
  if (!Object.hasOwn(record, legacyKey)) return record;
  const legacyValue = typeof record[legacyKey] === 'string' ? record[legacyKey].trim() : '';
  const hasCanonicalValue = Object.hasOwn(record, canonicalKey);
  const canonicalValue = typeof record[canonicalKey] === 'string' ? record[canonicalKey].trim() : '';
  if (!legacyValue || (hasCanonicalValue && (!canonicalValue || canonicalValue !== legacyValue))) return null;
  const { [legacyKey]: _legacyValue, ...rest } = record;
  return hasCanonicalValue ? rest : { ...rest, [canonicalKey]: legacyValue };
}

function normalizeLegacyRuntimeIssueV1(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  let record = value as Record<string, unknown>;

  for (const [legacyKey, canonicalKey] of [
    ['provider', 'agentId'],
    ['providerTurnId', 'agentTurnId'],
  ] as const) {
    const normalized = normalizeLegacyRuntimeIssueStringField(record, legacyKey, canonicalKey);
    if (!normalized) return undefined;
    record = normalized;
  }

  if (Object.hasOwn(record, 'providerProcessExitAfterSwitch')) {
    if (Object.hasOwn(record, 'agentProcessExitAfterSwitch')) return undefined;
    const { providerProcessExitAfterSwitch, ...rest } = record;
    record = { ...rest, agentProcessExitAfterSwitch: providerProcessExitAfterSwitch };
  }

  const legacySource = typeof record.source === 'string'
    ? LEGACY_RUNTIME_ISSUE_SOURCE_BY_VALUE[record.source as keyof typeof LEGACY_RUNTIME_ISSUE_SOURCE_BY_VALUE]
    : undefined;
  if (legacySource) record = { ...record, source: legacySource };

  const legacyCode = typeof record.code === 'string'
    ? LEGACY_RUNTIME_ISSUE_SOURCE_BY_VALUE[record.code as keyof typeof LEGACY_RUNTIME_ISSUE_SOURCE_BY_VALUE]
    : undefined;
  if (legacyCode) record = { ...record, code: legacyCode };

  return record;
}

const SessionRuntimeUsageLimitActionV1Schema = lazyZodSchema(() => z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('open_url'),
    labelKey: z.optional(z.string().check(z.trim(), z.minLength(1))),
    url: z.string().check(z.url()),
  }),
  z.strictObject({
    kind: z.literal('settings'),
  }),
  z.strictObject({
    kind: z.literal('none'),
  }),
]));

const SessionRuntimeQuotaSnapshotRefV1Schema = lazyZodSchema(() => z.strictObject({
    serviceId: ConnectedAccountServiceKeyIngressSchema,
    profileId: z.optional(ConnectedServiceProfileIdSchema),
    groupId: z.optional(ConnectedServiceAuthGroupIdSchema),
    fetchedAtMs: z.optional(z.number().check(z.int(), z.nonnegative())),
  }));

const SessionRuntimeUsageLimitWindowV1Schema = lazyZodSchema(() => z.strictObject({
    meterId: z.string().check(z.trim(), z.minLength(1)),
    scope: z.optional(z.string().check(z.trim(), z.minLength(1))),
    remainingPct: z.optional(z.number().check(z.minimum(0), z.maximum(100))),
    resetAtMs: z.optional(z.number().check(z.int(), z.nonnegative())),
    status: z.optional(z.string().check(z.trim(), z.minLength(1))),
  }));

export const SessionRuntimeUsageLimitDetailsV1Schema = lazyZodSchema(() => z.strictObject({
    v: z.literal(1),
    resetAtMs: z.nullable(z.number().check(z.int(), z.nonnegative())),
    retryAfterMs: z.nullable(z.number().check(z.int(), z.nonnegative())),
    quotaScope: z.enum(['account', 'workspace', 'organization', 'model', 'provider', 'unknown']),
    recoverability: z.enum(['wait', 'switch_account', 'manual', 'unknown']),
    providerLimitId: z.optional(z.string().check(z.trim(), z.minLength(1))),
    planType: z.optional(z.nullable(z.string().check(z.trim(), z.minLength(1)))),
    utilization: z.optional(z.nullable(z.number().check(z.minimum(0), z.maximum(100)))),
    limitCategory: z.optional(ConnectedServiceLimitCategoryV1Schema),
    quotaSnapshotRef: z.optional(SessionRuntimeQuotaSnapshotRefV1Schema),
    effectiveMeterId: z.optional(z.string().check(z.trim(), z.minLength(1))),
    effectiveRemainingPct: z.optional(z.number().check(z.minimum(0), z.maximum(100))),
    allWindows: z.optional(z.array(SessionRuntimeUsageLimitWindowV1Schema)),
    recoveryDecision: z.optional(z
      .enum(['switching', 'waiting_for_reset', 'manual_intervention', 'not_recoverable'])),
    overage: z.optional(z.nullable(z.strictObject({
        status: z.enum(['allowed', 'allowed_warning', 'rejected', 'unknown']),
        resetAtMs: z.nullable(z.number().check(z.int(), z.nonnegative())),
        disabledReason: z.optional(z.nullable(z.string().check(z.trim(), z.minLength(1)))),
      }))),
    action: z.optional(z.nullable(SessionRuntimeUsageLimitActionV1Schema)),
    connectedService: z.optional(z.nullable(z.strictObject({
        serviceId: ConnectedAccountServiceKeyIngressSchema,
        profileId: z.nullable(ConnectedServiceProfileIdSchema),
        groupId: z.nullable(ConnectedServiceAuthGroupIdSchema),
        groupExhausted: z.optional(z.boolean()),
      }))),
  }));

export type SessionRuntimeUsageLimitDetailsV1 = z.infer<typeof SessionRuntimeUsageLimitDetailsV1Schema>;

/**
 * Recipient-safe facts of a Team credential broker refusal: the closed
 * application refusal code, the resource the requester selected, and, for an exhausted
 * ceiling, the metric and reset needed to recover. Limit identity, audience
 * and other members' use stay manager-private.
 */
export const SessionRuntimeTeamCredentialDenialDetailsV1Schema = lazyZodSchema(() => z.strictObject({
    v: z.literal(1),
    resourceId: z.string().check(z.trim(), z.minLength(1), z.maxLength(256)),
    reasonCode: TeamCredentialBrokerApplicationFailureCodeV1Schema,
    usageLimit: z.optional(TeamCredentialUsageLimitDenialV1Schema),
  }));

export type SessionRuntimeTeamCredentialDenialDetailsV1 =
  z.infer<typeof SessionRuntimeTeamCredentialDenialDetailsV1Schema>;

export const SessionRuntimeTemporaryThrottleDetailsV1Schema = lazyZodSchema(() => z.strictObject({
    v: z.literal(1),
    retryAfterMs: z.nullable(z.number().check(z.int(), z.nonnegative())),
    recoverability: z.enum(['retry', 'manual', 'wait', 'unknown']),
  }));

export type SessionRuntimeTemporaryThrottleDetailsV1 =
  z.infer<typeof SessionRuntimeTemporaryThrottleDetailsV1Schema>;

const SessionRuntimeIssueCodeV1Schema = lazyZodSchema(() => z.string().check(z.trim(), z.minLength(1), z.maxLength(256)));
const SessionRuntimeFailureCauseCodeV1Schema = lazyZodSchema(() => SessionRuntimeIssueCodeV1Schema.check(
  z.regex(/^[A-Za-z0-9][A-Za-z0-9_.-]*$/u),
));

/** Non-content cause identifiers reuse the existing issue-code boundary. */
export function readSessionRuntimeIssueCode(value: unknown): string | null {
  const parsed = SessionRuntimeFailureCauseCodeV1Schema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** Diagnostic identifiers shared by daemon preparation and public runtime issues. */
export const RunnerDaemonPluginServicesPreparationCauseV1Schema = lazyZodSchema(() => z.strictObject({
  code: z.string().check(z.regex(/^[A-Za-z][A-Za-z0-9_-]{0,127}$/u)),
  /** Existing Runner request identity; diagnostic correlation only. */
  requestId: z.optional(NonBlankOpaqueIdentifierSchema),
  stage: z.enum([
    'dispatch', 'runner_authority', 'invocation_context', 'registry_acquisition',
    'current_registration', 'turn_authority', 'managed_provider',
    'retained_agent_services', 'invocation_projection',
  ]),
}));

export type RunnerDaemonPluginServicesPreparationCauseV1 =
  z.infer<typeof RunnerDaemonPluginServicesPreparationCauseV1Schema>;

/** Content-free native carrier diagnostics; never a credential refusal or authority fact. */
export const SessionRuntimeCarrierFailureV1Schema = lazyZodSchema(() => z.strictObject({
  closingSide: z.enum(['initiator', 'broker', 'peer_or_transport', 'unknown']),
  closingStage: z.enum(['local_http_head', 'local_capability', 'stream_decision',
    'stream_admission', 'pre_application_custody', 'transport', 'unknown']),
}));
export type SessionRuntimeCarrierFailureV1 = z.infer<typeof SessionRuntimeCarrierFailureV1Schema>;

const MCP_STDIO_STARTUP_REFUSAL_REASONS = [
  'agent_launch_kind_unavailable', 'requester_authority_unavailable', 'session_requester_unavailable',
] as const;
const McpStdioStartupRefusalReasonSchema = lazyZodSchema(() => z.enum(MCP_STDIO_STARTUP_REFUSAL_REASONS));

/** Closed, path-free diagnostics for workspace preparation on the execution host. */
export const SESSION_WORKSPACE_FAILURE_PREVIEWS = {
  workspace_path_invalid: 'The working directory path is invalid. Choose another folder.',
  workspace_not_directory: 'A file already exists at this path or in the parent path. Cannot create a directory here. Please choose a different location.',
  workspace_access_denied: 'The Agent does not have permission to enter or create this working directory. Choose an accessible folder.',
  workspace_unavailable: 'The Agent cannot enter this working directory. Choose an accessible folder.',
  workspace_read_only: 'The working directory is on a read-only file system. Choose a writable location.',
  workspace_disk_full: 'There is not enough disk space to create the working directory. Free up some space and try again.',
  workspace_create_failed: 'The working directory could not be created. Check the target folder and try again.',
  workspace_managed_missing: 'The private Session directory is missing. Confirm creation of a new directory to resume.',
  workspace_seed_source_missing: 'The source private Session directory is missing. Its files could not be copied.',
} as const;
export type SessionWorkspaceFailureCodeV1 = keyof typeof SESSION_WORKSPACE_FAILURE_PREVIEWS;

/** The scoped launch has no credential selected for the requester. */
export const REQUESTER_AGENT_CREDENTIAL_REQUIRED = 'requester_agent_credential_required';

/** Failure diagnostics, never an authority/retry decision. Provider messages are redacted by their producer. */
export const SessionRuntimeFailureCauseV1Schema = lazyZodSchema(() => z.strictObject({
  actionCause: z.optional(ActionFailureCauseV1Schema),
  code: z.optional(SessionRuntimeFailureCauseCodeV1Schema),
  retryable: z.optional(z.boolean()),
  resetAtMs: z.optional(z.number().check(z.int(), z.nonnegative())),
  requestId: z.optional(NonBlankOpaqueIdentifierSchema),
  phase: z.enum(['authentication', 'client_start', 'thread_open', 'turn_start', 'turn', 'workspace']),
  launchKind: z.optional(z.literal('mcp_stdio')),
  preparationCause: z.optional(RunnerDaemonPluginServicesPreparationCauseV1Schema),
  carrierFailure: z.optional(SessionRuntimeCarrierFailureV1Schema),
  connectedServicesDefault: z.optional(ConnectedServicesDefaultUnavailableDetailsV1Schema),
  reason: z.optional(z.enum(CODEX_REFRESH_FREE_AUTH_FAILURE_REASONS)),
  failureReason: z.enum([
    'usage_limit', 'rate_limit', 'temporary_throttle', 'capacity', 'auth_expired',
    'account_changed', 'refresh_failed', 'permission_denied', 'plan', 'unknown',
    'authentication_required', 'workspace_routing_unauthorized', 'context_window_exceeded',
    'auth_account_changed', 'unclassified_provider_error', 'model_selection_required',
    'model_selection_invalid', 'session_configuration_invalid', 'workspace_preparation_failed',
    ...MCP_STDIO_STARTUP_REFUSAL_REASONS,
  ]),
  providerErrorCode: z.optional(z.union([
    // Native codes are presentation evidence, never an authority or retry decision.
    z.string().check(z.trim(), z.minLength(1)),
    z.number().check(z.int()),
  ])),
  httpStatus: z.optional(z.number().check(z.int(), z.minimum(100), z.maximum(599))),
  providerErrorMessage: z.optional(z.string().check(z.trim(), z.minLength(1))),
}).check(z.refine(cause => cause.phase === 'workspace'
  ? cause.failureReason === 'workspace_preparation_failed'
    && Object.hasOwn(SESSION_WORKSPACE_FAILURE_PREVIEWS, cause.code ?? '')
    && cause.providerErrorMessage === undefined && cause.providerErrorCode === undefined
  : cause.failureReason !== 'workspace_preparation_failed')));

export const SESSION_RUNTIME_ISSUE_PREVIEW_MAX_LENGTH = 2_000;

export const CONNECTED_SERVICE_BINDING_UNSUPPORTED = 'connected_service_binding_unsupported';

export const SessionRuntimeIssueV1Schema = lazyZodSchema(() => {
  const output = z.readonly(z.object({
    v: z.literal(1),
    scope: z.literal('primary_session'),
    status: z.literal('failed'),
    code: SessionRuntimeIssueCodeV1Schema,
    source: SessionRuntimeIssueSourceV1Schema,
    occurredAt: z.number().check(z.int(), z.nonnegative()),
    sessionSeq: z.optional(z.number().check(z.int(), z.nonnegative())),
    agentId: z.optional(AgentIdV1Schema),
    agentTurnId: z.optional(z.string().check(z.trim(), z.minLength(1), z.maxLength(256))),
    sanitizedPreview: z.optional(z.string().check(z.trim(), z.minLength(1), z.maxLength(SESSION_RUNTIME_ISSUE_PREVIEW_MAX_LENGTH))),
    usageLimit: z.optional(SessionRuntimeUsageLimitDetailsV1Schema),
    teamCredential: z.optional(SessionRuntimeTeamCredentialDenialDetailsV1Schema),
    temporaryThrottle: z.optional(SessionRuntimeTemporaryThrottleDetailsV1Schema),
    inputRejected: z.optional(z.literal(true)),
    failureCause: z.optional(SessionRuntimeFailureCauseV1Schema),
    agentProcessExitAfterSwitch: z.optional(SessionRuntimeAgentProcessExitAfterSwitchDetailsV1Schema),
  }));
  return z.codec(z.unknown(), output, {
    decode: value => normalizeLegacyRuntimeIssueV1(value) as z.output<typeof output>,
    encode: value => value,
  });
});
export type SessionRuntimeIssueV1 = z.infer<typeof SessionRuntimeIssueV1Schema>;

function readDataField(value: unknown, key: string): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return descriptor && 'value' in descriptor ? descriptor.value : undefined;
  } catch { return undefined; }
}

function readDataRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  try {
    const descriptors = Object.getOwnPropertyDescriptors(value);
    if (Object.values(descriptors).some(descriptor => !('value' in descriptor))) return undefined;
    return Object.fromEntries(Object.entries(descriptors).map(([key, descriptor]) => [key, descriptor.value]));
  } catch { return undefined; }
}

/** Read only the closed native preparation operands under their owning refusal code. */
export function readAgentIsolationLaunchMaterialFailureCode(error: unknown): AgentIsolationLaunchMaterialFailureCode | null {
  const data = readDataRecord(readDataField(error, 'data'));
  const pluginData = isPluginErrorData(data) ? data : undefined;
  if ((readDataField(error, 'code') ?? readDataField(pluginData, 'code')) !== 'agent_isolation_unavailable') return null;
  const details = readDataField(error, 'details') ?? readDataField(pluginData, 'details');
  const cause = readDataField(details, 'cause');
  const retained = readDataField(error, 'failureCause') ?? readDataField(pluginData, 'failureCause');
  const code = typeof cause === 'string' ? cause : readDataField(cause, 'code') ?? readDataField(retained, 'errorCode');
  return isAgentIsolationLaunchMaterialFailureCode(code) ? code : null;
}

/** Read the existing runtime cause envelopes without evaluating foreign accessors. */
export function readSessionRuntimeFailureCause(
  error: unknown,
  phase?: NonNullable<SessionRuntimeIssueV1['failureCause']>['phase'],
): SessionRuntimeIssueV1['failureCause'] {
  const materialFailure = readAgentIsolationLaunchMaterialFailureCode(error);
  if (materialFailure) return {
    code: materialFailure, phase: 'client_start', failureReason: 'unknown', retryable: false,
    providerErrorCode: 'agent_isolation_unavailable', actionCause: {
      ...projectActionFailureCauseV1(error, 'agent_isolation.native_execution_preparation'), errorCode: materialFailure,
    },
  };
  const details = readDataField(error, 'details');
  const providerError = readDataField(details, 'providerError') ?? error;
  const pluginData = readDataRecord(readDataField(providerError, 'data'));
  const cause = readDataRecord(readDataField(details, 'failureCause')
    ?? readDataField(error, 'failureCause') ?? readDataField(providerError, 'failureCause')
    ?? (isPluginErrorData(pluginData) ? readDataField(pluginData, 'failureCause') : undefined));
  const parsed = SessionRuntimeFailureCauseV1Schema.safeParse(cause && {
    ...cause,
    ...(Object.hasOwn(cause, 'preparationCause')
      ? { preparationCause: readDataRecord(cause.preparationCause) ?? null }
      : {}),
    ...(Object.hasOwn(cause, 'carrierFailure')
      ? { carrierFailure: readDataRecord(cause.carrierFailure) ?? null }
      : {}),
  });
  if (parsed.success) return parsed.data;
  const privacyFailure = phase && readDataField(error, 'code') === 'metadata_privacy_upgrade_required'
    ? { code: 'metadata_privacy_upgrade_required', phase, failureReason: 'session_configuration_invalid', retryable: false } as const
    : undefined;
  if (phase === 'client_start' && readDataField(error, 'code') === 'agent_isolation_unavailable'
    && readDataField(details, 'launchKind') === 'mcp_stdio') {
    const reason = McpStdioStartupRefusalReasonSchema.safeParse(readDataField(details, 'reason'));
    if (reason.success) return {
      phase, code: reason.data, failureReason: reason.data, launchKind: 'mcp_stdio',
    };
  }
  // Provider launch/turn admission uses Action diagnostics; translate once at the runtime envelope owner.
  const action = ActionFailureCauseV1Schema.safeParse(cause);
  const code = (phase ? z.optional(SessionRuntimeFailureCauseCodeV1Schema) : ProviderErrorCodeV1Schema)
    .safeParse(readDataField(providerError, 'code'));
  if (!action.success || (!code.success && !privacyFailure) || (!phase && action.data.phase !== 'providers.catalog')) {
    return privacyFailure;
  }
  return {
    ...(code.data === undefined ? {} : { code: code.data }),
    phase: phase ?? 'client_start', failureReason: 'unknown', actionCause: action.data,
    ...(action.data.errorCode === null ? {} : { providerErrorCode: action.data.errorCode }),
    ...(action.data.httpStatus === null ? {} : { httpStatus: action.data.httpStatus }),
    ...privacyFailure,
  };
}

/** Retain typed runtime evidence before projecting a raw launch or turn exception. */
export function projectSessionRuntimeFailureCause(
  error: unknown,
  phase: NonNullable<SessionRuntimeIssueV1['failureCause']>['phase'],
  actionPhase?: string,
): SessionRuntimeIssueV1['failureCause'] {
  if (error === undefined) return undefined;
  return readSessionRuntimeFailureCause(error, phase)
    ?? readSessionRuntimeFailureCause({ failureCause: projectActionFailureCauseV1(error, actionPhase, { allowUnknownErrorCode: false }) }, phase);
}

/** Decode vendor codes without carrying provider prose into public causes. */
export function readProviderErrorDiagnosticFacts(value: unknown): Readonly<{ code?: string; httpStatus?: number }> {
  let error = readDataField(value, 'error') ?? value;
  const status = readDataField(error, 'code');
  const message = readDataField(error, 'message');
  // The Google SDK wraps non-JSON HTTP responses in error.message, even when
  // that response text is itself a JSON error body. Decode that one envelope.
  if (typeof status === 'number' && typeof message === 'string' && message.trimStart().startsWith('{')) {
    try {
      error = readDataRecord(readDataField(JSON.parse(message), 'error')) ?? error;
    } catch { /* Ordinary provider prose is not structured diagnostic evidence. */ }
  }
  const details = readDataField(error, 'details');
  const reasons = Array.isArray(details) ? details.flatMap(detail =>
    readDataField(detail, '@type') === 'type.googleapis.com/google.rpc.ErrorInfo'
      ? [readDataField(detail, 'reason')] : []) : [];
  const code = [...reasons, readDataField(error, 'code')].find((candidate): candidate is string =>
    typeof candidate === 'string' && /^[A-Za-z][A-Za-z0-9_.:-]*$/u.test(candidate));
  return {
    ...(code === undefined ? {} : { code }),
    ...(typeof status === 'number' && Number.isInteger(status) && status >= 100 && status <= 599
      ? { httpStatus: status } : {}),
  };
}

/** Shared vendor-code projection for native adapters; known typed refusals remain authoritative. */
export function projectProviderSessionFailureCause(
  error: unknown,
  phase: NonNullable<SessionRuntimeIssueV1['failureCause']>['phase'],
  facts: Readonly<{ code?: string | null; diagnosticCode?: string; httpStatus?: number | null; retryable?: boolean; authenticationEvidence?: string }>,
): SessionRuntimeIssueV1['failureCause'] {
  const decoded = readSessionRuntimeFailureCause(error, phase)
    ?? (facts.code || facts.httpStatus != null || facts.retryable !== undefined
      ? projectSessionRuntimeFailureCause(error, phase, 'agent.turn') : undefined);
  const requestId = NonBlankOpaqueIdentifierSchema.safeParse(readDataField(readDataField(error, 'details'), 'requestId')).data;
  const classificationCode = facts.code ?? facts.diagnosticCode;
  const retained = requestId === undefined || decoded?.requestId !== undefined ? decoded : {
    ...(decoded ?? {
      phase, failureReason: 'unclassified_provider_error' as const,
      ...(classificationCode ? { providerErrorCode: classificationCode } : {}),
    }),
    requestId,
  };
  if (retained && retained.failureReason !== 'unknown' && retained.failureReason !== 'unclassified_provider_error') return retained;
  // Native adapters already decoded these facts at their wire boundary. Keep
  // them even when they do not establish a classified refusal.
  const projected = facts.code || facts.httpStatus != null || facts.retryable !== undefined ? {
    phase, failureReason: 'unknown' as const, ...retained,
    ...(facts.code && retained?.providerErrorCode === undefined ? { providerErrorCode: facts.code } : {}),
    ...(facts.httpStatus == null || retained?.httpStatus !== undefined ? {} : { httpStatus: facts.httpStatus }),
    ...(facts.retryable === undefined || retained?.retryable !== undefined ? {} : { retryable: facts.retryable }),
  } : retained;
  // An outer runtime diagnostic code can classify a refusal, but is not a decoded vendor fact.
  const attestationDenied = classificationCode === 'client_attestation_denied';
  const codeAuthenticationFailure = Boolean(classificationCode && classifyProviderOutputFailure(classificationCode).authenticationError);
  // HTTP 403 alone is no sign-in fault: vendors also answer it for a plan, a model or a region.
  if (attestationDenied || codeAuthenticationFailure || facts.httpStatus === 401
    || classifyProviderOutputFailure(facts.authenticationEvidence ?? '').authenticationError) {
    return { ...projected, phase: attestationDenied ? phase : 'authentication',
      failureReason: attestationDenied ? 'permission_denied' : 'authentication_required',
      ...(attestationDenied ? { code: 'client_attestation_denied' as const } : {}),
      ...(codeAuthenticationFailure && classificationCode ? { providerErrorCode: classificationCode } : {}),
      ...(facts.httpStatus == null ? {} : { httpStatus: facts.httpStatus }) };
  }
  // HTTP 429 is the provider limiting requests; say so instead of an unknown failure.
  if (facts.httpStatus === 429 && projected) return { ...projected, failureReason: 'rate_limit' };
  return projected;
}

/** The source distinguishes native Agent sign-in refusals from Provider endpoint credentials. */
export function readSessionRuntimeIssueNativeAuthAgentId(
  issue: Pick<SessionRuntimeIssueV1, 'code' | 'source' | 'agentId'> | null | undefined,
): string | null {
  return issue?.source === 'auth_error'
    && (issue.code === 'provider_endpoint_auth_required' || issue.code === 'codex_refresh_free_auth_unsupported')
    ? issue.agentId || null : null;
}

export type SessionRuntimeIssueSignInRecovery = Readonly<{
  kind: 'agent_sign_in'; machineId: string; agentId: string;
}>;

/** A client-side recovery projection; persisted runtime issue shapes stay unchanged. */
export function resolveSessionRuntimeIssueSignInRecovery(
  issue: SessionRuntimeIssueV1 | null | undefined,
  machineId: string | null | undefined,
): SessionRuntimeIssueSignInRecovery | null {
  const agentId = readSessionRuntimeIssueNativeAuthAgentId(issue);
  if (!agentId || !machineId?.trim()) return null;
  return { kind: 'agent_sign_in', machineId: machineId.trim(), agentId };
}

const SAFE_USAGE_LIMIT_STRING_MAX_LENGTH = 512;
const SAFE_USAGE_LIMIT_ACTION_URL_MAX_LENGTH = 2_048;
const SECRETISH_DIAGNOSTIC_VALUE_PATTERN =
  /\b(access[_-]?token|refresh[_-]?token|id[_-]?token|api[_-]?key|authorization|bearer|secret|password|credential)\b/i;

function isUnsafeUsageLimitDiagnosticValue(value: string): boolean {
  if (SECRETISH_DIAGNOSTIC_VALUE_PATTERN.test(value)) return true;
  if (isUnsafeTelemetryDataKey(value)) return true;
  return value
    .split(/[^a-zA-Z0-9_-]+/u)
    .filter(Boolean)
    .some((part) => isUnsafeTelemetryDataKey(part));
}

function sanitizeProviderDiagnosticString(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const normalized = value.trim();
  if (normalized.length === 0 || normalized.length > SAFE_USAGE_LIMIT_STRING_MAX_LENGTH) return null;
  return isUnsafeUsageLimitDiagnosticValue(normalized) ? null : normalized;
}

function sanitizeUsageLimitAction(
  action: SessionRuntimeUsageLimitDetailsV1['action'],
): SessionRuntimeUsageLimitDetailsV1['action'] {
  if (!action) return action;
  if (action.kind !== 'open_url') return action;
  if (action.url.length > SAFE_USAGE_LIMIT_ACTION_URL_MAX_LENGTH) return undefined;
  if (isUnsafeUsageLimitDiagnosticValue(action.url)) return undefined;

  let parsed: URL;
  try {
    parsed = new URL(action.url);
  } catch {
    return undefined;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined;
  if (parsed.username || parsed.password || parsed.search || parsed.hash) return undefined;

  return {
    kind: 'open_url',
    ...(action.labelKey ? { labelKey: action.labelKey } : {}),
    url: parsed.toString(),
  };
}

function sanitizeUsageLimitDetails(
  details: SessionRuntimeUsageLimitDetailsV1,
): SessionRuntimeUsageLimitDetailsV1 {
  const {
    providerLimitId: _providerLimitId,
    planType: _planType,
    action: _action,
    ...rest
  } = details;
  const providerLimitId = sanitizeProviderDiagnosticString(details.providerLimitId);
  const planType = details.planType === undefined
    ? undefined
    : details.planType === null
      ? null
      : sanitizeProviderDiagnosticString(details.planType);
  const action = sanitizeUsageLimitAction(details.action);

  return {
    ...rest,
    ...(details.providerLimitId === undefined ? {} : providerLimitId ? { providerLimitId } : {}),
    ...(details.planType === undefined ? {} : { planType }),
    ...(details.action === undefined ? {} : action ? { action } : {}),
  };
}

export function sanitizeSessionRuntimeIssueV1(value: unknown): SessionRuntimeIssueV1 | null {
  const parsed = SessionRuntimeIssueV1Schema.safeParse(value);
  if (!parsed.success) return null;
  const issue = parsed.data;
  return {
    ...issue,
    ...(issue.usageLimit ? { usageLimit: sanitizeUsageLimitDetails(issue.usageLimit) } : {}),
  };
}
