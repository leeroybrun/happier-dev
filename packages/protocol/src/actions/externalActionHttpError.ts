import { ExternalActionAuthorizationRefusalPhaseSchema } from './externalActionAuthorizationRefusalPhase.js';
import { ACCOUNT_UPGRADE_REQUIRED_MESSAGE, ACCOUNT_UPGRADE_REQUIRED_REASON, PQ_ACCOUNT_FOREIGN_MACHINE, PQ_ACCOUNT_FOREIGN_MACHINE_MESSAGE,
  PRESET_NEEDS_MANAGING_COMPUTER_MESSAGE, PRESET_NEEDS_MANAGING_COMPUTER_REASON, TEAM_PRESET_ENCRYPTED_ACCOUNT_MESSAGE, TEAM_PRESET_ENCRYPTED_ACCOUNT_REASON } from '../sessions/creation/sessionMachineEncryptionAdmission.js';
import { z } from '../zodRuntimePolicy.js';
import { lazyZodSchema } from '../lazyZodSchema.js';
import { ApiTokenGrantDenialReasonV1Schema, readApiTokenGrantDenialMessageV1 } from '../auth/apiTokenGrantDenialReasonV1.js';
import { ClientActionRpcFailureCodeV1Schema, ActionExecuteFailureSchema, ActionFailureCauseV1Schema, UNEXPECTED_ACTION_FAILURE_CODES_V1, projectUnexpectedActionFailureV1, type ActionExecuteFailure, type ActionFailureCauseV1 } from './actionExecutionResult.js';
import { RPC_ERROR_CODES } from '../rpc/errors.js';
import { ACCOUNT_MODE_DOWNGRADE_UNVERIFIED } from '../account/encryptionMode.js';
import { MACHINE_MANAGE_REQUIRED, MACHINE_MANAGE_REQUIRED_MESSAGE, MACHINE_OWNER_SHARE_REQUIRED, MACHINE_SHARE_SYNC_PENDING, MachineAvailabilityDiagnosticV1Schema, type MachineAvailabilityDiagnosticV1 } from '../machines/machineAccessV1.js';
import { ExternalActionActionIdV1Schema, ExternalActionRequestIdV1Schema } from './externalActionRequestId.js';
import { MachineReachDenialDetailsV1Schema, type MachineReachDenialDetailsV1 } from '../account/settings/sessionAgentSpawnPolicyV1.js';

export { ExternalActionRequestIdV1Schema };

const ExternalActionHttpErrorCodeV1Schema = lazyZodSchema(() => z.enum([
  'invalid_action',
  'invalid_envelope',
  'request_too_large',
  'internal_error',
  ...UNEXPECTED_ACTION_FAILURE_CODES_V1,
  'database_transaction_conflict_exhausted',
  'database_transaction_timeout',
  'database_connection_unavailable',
  'storage_unavailable',
  'project_requester_home_unavailable',
  'invalid_encrypted_envelope',
  'encrypted_action_unsupported',
] as const));
export type ExternalActionHttpErrorCodeV1 = z.infer<typeof ExternalActionHttpErrorCodeV1Schema>;

const EXTERNAL_ACTION_TARGET_REFUSAL_CODES = ['target_not_local', 'requester_account_context_unavailable'] as const;
export const ExternalActionTargetRefusalCodeSchema = lazyZodSchema(() => z.enum(EXTERNAL_ACTION_TARGET_REFUSAL_CODES));
export type ExternalActionTargetRefusalCode = z.infer<typeof ExternalActionTargetRefusalCodeSchema>;

const EXTERNAL_ACTION_HTTP_PLACEMENT_ERROR_CODES = [
  PQ_ACCOUNT_FOREIGN_MACHINE,
  MACHINE_SHARE_SYNC_PENDING,
  MACHINE_OWNER_SHARE_REQUIRED,
  MACHINE_MANAGE_REQUIRED,
  // The computer waits for its person to confirm that encryption was turned off.
  ACCOUNT_MODE_DOWNGRADE_UNVERIFIED,
  'action_forbidden',
  'credential_scope_denied',
  'source_access_denied',
  'source_changed',
  'present_user_required',
  'target_required',
  ...EXTERNAL_ACTION_TARGET_REFUSAL_CODES,
  'target_unavailable',
  'requester_account_material_unavailable',
  'client_required',
  'workflow_requester_confirmation_required',
  'approval_stale',
  'session_input_target_update_required',
  // The owner's typed cap refusal: the requester was admitted to ask, and the answer is about their own Preset.
  'preset_limit_reached',
  'provider_authorization_changed',
] as const;
const EXTERNAL_ACTION_HTTP_AUTHENTICATION_ERROR_CODES = [
  'invalid_token',
  'auth_unavailable',
  'server_unavailable',
] as const;

/**
 * Complete bounded pre-open failure vocabulary. These values carry no Action
 * input, execution detail, target metadata, or daemon diagnostics.
 */
export const ExternalActionHttpErrorCodeSchema = lazyZodSchema(() => z.enum([
  ...ExternalActionHttpErrorCodeV1Schema.options,
  ...ClientActionRpcFailureCodeV1Schema.options,
  ...EXTERNAL_ACTION_HTTP_PLACEMENT_ERROR_CODES,
  ...EXTERNAL_ACTION_HTTP_AUTHENTICATION_ERROR_CODES,
]));
export type ExternalActionHttpErrorCode = z.infer<typeof ExternalActionHttpErrorCodeSchema>;

/**
 * One bounded vocabulary for failures that occur before a protected Action
 * request has been opened. HTTP adapters and the reserved daemon relay project
 * the same codes, including a refused root proof's invalid_token. Authentication
 * service availability failures remain at their HTTP boundary.
 */
export const ExternalActionPreOpenFailureCodeSchema = lazyZodSchema(() => (<const Values extends readonly string[], const Excluded extends readonly Values[number][]>(values: Values, excluded: Excluded) => { for (const value of excluded) if (!values.includes(value)) throw new Error(`Key ${value} not found in enum`); return z.enum(values.filter((value): value is Exclude<Values[number], Excluded[number]> => !excluded.some(item => item === value))); })(ExternalActionHttpErrorCodeSchema.options, EXTERNAL_ACTION_HTTP_AUTHENTICATION_ERROR_CODES.filter(code => code !== 'invalid_token')));
export type ExternalActionPreOpenFailureCode = z.infer<
  typeof ExternalActionPreOpenFailureCodeSchema
>;

/** Stable transport failures emitted before an Action execution envelope exists. */
export const ExternalActionHttpErrorV1Schema = lazyZodSchema(() => z.strictObject({
  error: z.literal('invalid_request'),
  code: ExternalActionHttpErrorCodeV1Schema,
}));
export type ExternalActionHttpErrorV1 = z.infer<typeof ExternalActionHttpErrorV1Schema>;

/** Content-free refusal location supplied by the target admission owner. */
export const ExternalActionTargetRefusalPhaseSchema = lazyZodSchema(() => z.enum([
  'target_placement', 'target_cancelled', 'target_custodian', 'target_installation', 'target_requester_context',
]));
export type ExternalActionTargetRefusalPhase = z.infer<typeof ExternalActionTargetRefusalPhaseSchema>;

const ExternalActionInvalidRequestHttpErrorSchema = lazyZodSchema(() => z.strictObject({
  error: z.literal('invalid_request'),
  code: ExternalActionPreOpenFailureCodeSchema,
  requestId: z.optional(ExternalActionRequestIdV1Schema),
  failureCause: z.optional(ActionFailureCauseV1Schema),
}));
const ExternalActionTargetRefusalHttpErrorSchema = lazyZodSchema(() => z.strictObject({
  ...ExternalActionInvalidRequestHttpErrorSchema.shape,
  code: ExternalActionTargetRefusalCodeSchema,
  phase: z.optional(ExternalActionTargetRefusalPhaseSchema),
}));
const ExternalActionMachineReachDeniedHttpErrorSchema = lazyZodSchema(() => z.strictObject({
  error: z.literal('invalid_request'),
  code: z.literal('machine_reach_denied'),
  details: MachineReachDenialDetailsV1Schema,
  requestId: z.optional(ExternalActionRequestIdV1Schema),
}));

export function projectExternalActionMachineReachDeniedV1(details: MachineReachDenialDetailsV1, requestId?: string) {
  return ExternalActionMachineReachDeniedHttpErrorSchema.parse({
    error: 'invalid_request', code: 'machine_reach_denied', details,
    ...(requestId === undefined ? {} : { requestId }),
  });
}
export const ExternalActionManagedAdmissionReceiptV1Schema = lazyZodSchema(() => z.strictObject({
  managedId: z.string().check(z.minLength(1), z.refine(value => value.trim() === value)),
}));
export type ExternalActionManagedAdmissionReceiptV1 = z.infer<typeof ExternalActionManagedAdmissionReceiptV1Schema>;
const ExternalActionTargetUnavailableHttpErrorSchema = lazyZodSchema(() => z.strictObject({
  error: z.literal('invalid_request'), code: z.literal('target_unavailable'),
  requestId: z.optional(ExternalActionRequestIdV1Schema),
  managedAdmission: z.optional(ExternalActionManagedAdmissionReceiptV1Schema),
  diagnostic: z.optional(MachineAvailabilityDiagnosticV1Schema),
  failureCause: ActionExecuteFailureSchema.shape.failureCause,
}));

export { ExternalActionAuthorizationRefusalPhaseSchema, type ExternalActionAuthorizationRefusalPhase } from './externalActionAuthorizationRefusalPhase.js';

const ExternalActionAuthenticationHttpErrorSchema = lazyZodSchema(() => z.strictObject({
  error: z.enum(EXTERNAL_ACTION_HTTP_AUTHENTICATION_ERROR_CODES),
  authorizationRefusal: z.optional(ExternalActionAuthorizationRefusalPhaseSchema),
  details: ActionExecuteFailureSchema.shape.details,
  failureCause: ActionExecuteFailureSchema.shape.failureCause,
}));
export const ExternalActionCredentialScopeDiagnosticV1Schema = lazyZodSchema(() => z.union([
  z.strictObject({
    admissionStage: z.enum(['action_admission', 'execution_authorization']),
    grantReason: ApiTokenGrantDenialReasonV1Schema,
    actionId: z.optional(ExternalActionActionIdV1Schema),
  }),
  z.strictObject({
    admissionStage: z.literal('daemon_rpc'),
    errorCode: z.literal(RPC_ERROR_CODES.FORBIDDEN),
    failureCause: z.optional(ActionFailureCauseV1Schema),
  }),
]));
export type ExternalActionCredentialScopeDiagnosticV1 = z.infer<typeof ExternalActionCredentialScopeDiagnosticV1Schema>;
const ExternalActionCredentialScopeHttpErrorSchema = lazyZodSchema(() => z.strictObject({
  error: z.literal('credential_scope_denied'),
  requestId: z.optional(ExternalActionRequestIdV1Schema),
  diagnostic: z.optional(ExternalActionCredentialScopeDiagnosticV1Schema),
  authorizationRefusal: z.optional(ExternalActionAuthorizationRefusalPhaseSchema),
  details: ActionExecuteFailureSchema.shape.details,
  failureCause: ActionExecuteFailureSchema.shape.failureCause,
}));

/** Transport evidence only: an RPC refusal is not an authenticated Action settlement. */
export const ExternalActionSubmittedUnknownCauseV1Schema = lazyZodSchema(() => z.union([
  z.strictObject({ reason: z.literal('daemon_rpc_refused'), errorCode: z.enum(Object.values(RPC_ERROR_CODES)) }),
  z.strictObject({ reason: z.enum(['daemon_acknowledgement_lost', 'daemon_response_invalid', 'managed_wake_unconfirmed']) }),
]));
export type ExternalActionSubmittedUnknownCauseV1 = z.infer<typeof ExternalActionSubmittedUnknownCauseV1Schema>;
const ExternalActionSubmittedUnknownHttpErrorSchema = lazyZodSchema(() => z.strictObject({
  error: z.literal('invalid_request'), code: z.literal('action_outcome_unknown'),
  requestId: z.optional(ExternalActionRequestIdV1Schema), diagnostic: ExternalActionSubmittedUnknownCauseV1Schema,
}));

export type ActionCredentialScopeDeniedFailureV1 = Pick<ActionExecuteFailure, 'details' | 'failureCause' | 'requestId'> & Readonly<{
  ok: false;
  errorCode: 'credential_scope_denied';
  error: string;
}>;

/** Authentication can refuse a domain route before its closed result exists. */
export function readActionCredentialScopeDeniedHttpFailureV1(
  status: number,
  payload: unknown,
): ActionCredentialScopeDeniedFailureV1 | null {
  if (status !== 403) return null;
  const parsed = ExternalActionCredentialScopeHttpErrorSchema.safeParse(payload);
  if (!parsed.success) return null;
  return { ...projectExternalActionHttpFailureV1(parsed.data), errorCode: 'credential_scope_denied' };
}

/** One strict redacted outer error union shared by both Action HTTP origins. */
export const ExternalActionHttpErrorSchema = lazyZodSchema(() => z.union([
  ExternalActionSubmittedUnknownHttpErrorSchema,
  ExternalActionMachineReachDeniedHttpErrorSchema,
  ExternalActionInvalidRequestHttpErrorSchema,
  ExternalActionTargetRefusalHttpErrorSchema,
  ExternalActionTargetUnavailableHttpErrorSchema,
  ExternalActionAuthenticationHttpErrorSchema,
  ExternalActionCredentialScopeHttpErrorSchema,
  z.strictObject({ error: z.literal('present_user_required') }),
]));
export type ExternalActionHttpError = z.infer<typeof ExternalActionHttpErrorSchema>;

/** Projects only the validated, closed HTTP refusal metadata onto an Action failure. */
export function projectExternalActionHttpFailureV1(refusal: ExternalActionHttpError): ActionExecuteFailure {
  const code = 'code' in refusal ? refusal.code : refusal.error;
  const requestId = 'requestId' in refusal ? refusal.requestId : undefined;
  const failureCause = 'failureCause' in refusal && refusal.failureCause !== undefined ? refusal.failureCause
    : 'diagnostic' in refusal && refusal.diagnostic !== undefined && 'failureCause' in refusal.diagnostic
      ? refusal.diagnostic.failureCause : undefined;
  const nativeErrorReason = failureCause && 'nativeErrorReason' in failureCause ? failureCause.nativeErrorReason : undefined;
  const failure: ActionExecuteFailure = code === 'action_not_admitted' || code === 'action_outcome_unknown'
    ? projectUnexpectedActionFailureV1(code === 'action_not_admitted' ? false : null, requestId)
    : { ok: false, errorCode: code, error: code === MACHINE_MANAGE_REQUIRED ? MACHINE_MANAGE_REQUIRED_MESSAGE
          : nativeErrorReason === PRESET_NEEDS_MANAGING_COMPUTER_REASON ? PRESET_NEEDS_MANAGING_COMPUTER_MESSAGE : code !== PQ_ACCOUNT_FOREIGN_MACHINE ? code
          : nativeErrorReason === ACCOUNT_UPGRADE_REQUIRED_REASON ? ACCOUNT_UPGRADE_REQUIRED_MESSAGE
            : nativeErrorReason === TEAM_PRESET_ENCRYPTED_ACCOUNT_REASON ? TEAM_PRESET_ENCRYPTED_ACCOUNT_MESSAGE
              : PQ_ACCOUNT_FOREIGN_MACHINE_MESSAGE,
        ...(code === 'requester_account_material_unavailable' || code === 'workflow_requester_confirmation_required'
            || code === 'provider_authorization_changed'
            || code === 'approval_stale' || code === PQ_ACCOUNT_FOREIGN_MACHINE || code === MACHINE_SHARE_SYNC_PENDING
            || code === MACHINE_OWNER_SHARE_REQUIRED || code === MACHINE_MANAGE_REQUIRED
            || code === ACCOUNT_MODE_DOWNGRADE_UNVERIFIED ? { effectAttempted: false } : {}) };
  const details = 'details' in refusal && refusal.details !== undefined ? refusal.details
    : code === 'target_unavailable' && 'diagnostic' in refusal && refusal.diagnostic !== undefined && !('managedAdmission' in refusal)
      ? refusal.diagnostic
      : 'phase' in refusal || 'managedAdmission' in refusal || 'diagnostic' in refusal || 'authorizationRefusal' in refusal
        ? refusal : failure.details;
  const grantMessage = refusal.error === 'credential_scope_denied' && refusal.diagnostic && 'grantReason' in refusal.diagnostic
    ? readApiTokenGrantDenialMessageV1(refusal.diagnostic.grantReason, refusal.diagnostic.actionId) : undefined;
  const tokenMessage = grantMessage ?? (code === 'invalid_token' && details && typeof details === 'object'
    && 'message' in details && typeof details.message === 'string' ? details.message : undefined);
  return { ...failure,
    ...(tokenMessage === undefined ? {} : { error: tokenMessage }),
    ...(requestId === undefined ? {} : { requestId }),
    ...(failureCause === undefined ? {} : { failureCause }),
    ...(details === undefined ? {} : { details }),
  };
}

/**
 * A closed Action family can also receive public refusals before its operation
 * was opened. Admit the HTTP producer's projected shape without accepting
 * arbitrary family details or exception text.
 */
export function readProjectedExternalActionHttpFailureV1(failure: ActionExecuteFailure): ActionExecuteFailure | null {
  const { details, ...envelope } = failure;
  const { errorCode, error } = envelope;
  const http = ExternalActionHttpErrorSchema.safeParse(details);
  if (http.success) {
    const projected = projectExternalActionHttpFailureV1(http.data);
    // Only the HTTP variants whose whole redacted envelope is the diagnostic.
    // The authentication envelopes' opaque details are never echoed here.
    if (projected.details === http.data && projected.errorCode === errorCode && projected.error === error) {
      return { ...failure, details: projected.details };
    }
  }
  if (ExternalActionMachineReachDeniedHttpErrorSchema.shape.code.safeParse(errorCode).success && error === errorCode) {
    const denial = MachineReachDenialDetailsV1Schema.safeParse(details);
    return denial.success ? { ...envelope, details: denial.data } : envelope;
  }
  const code = ExternalActionHttpErrorCodeSchema.safeParse(errorCode);
  if (!code.success) return null;
  const projected = projectExternalActionHttpFailureV1(projectExternalActionHttpError(code.data).payload);
  if (projected.error !== error) return null;
  if (details === undefined) return failure;
  if (code.data === 'credential_scope_denied') {
    const denial = z.strictObject({ reason: ApiTokenGrantDenialReasonV1Schema }).safeParse(details);
    if (denial.success) return { ...envelope, details: denial.data };
  }
  if (code.data === 'target_unavailable') {
    const availability = MachineAvailabilityDiagnosticV1Schema.safeParse(details);
    if (availability.success) return { ...failure, details: availability.data };
  }
  if (code.data === 'action_not_admitted' || code.data === 'action_outcome_unknown') {
    const attributed = ExternalActionRequestIdV1Schema.safeParse(failure.requestId);
    if (!attributed.success) return envelope;
    const diagnostic = z.strictObject({ requestId: z.literal(attributed.data) }).safeParse(details);
    if (diagnostic.success) return { ...failure, details: diagnostic.data };
  }
  // Keep the declared public code and settlement when its details lack a
  // public shape. Family-private payloads stay at the producer.
  return envelope;
}

function isExternalActionHttpAuthenticationErrorCode(
  code: ExternalActionHttpErrorCode,
): code is typeof EXTERNAL_ACTION_HTTP_AUTHENTICATION_ERROR_CODES[number] {
  return EXTERNAL_ACTION_HTTP_AUTHENTICATION_ERROR_CODES.some((candidate) => candidate === code);
}

/** Maps a protocol transport failure to its complete HTTP representation. */
function externalActionHttpErrorStatus(code: ExternalActionHttpErrorCode): 400 | 401 | 403 | 409 | 413 | 500 | 503 {
  if (code === 'action_forbidden' || code === 'credential_scope_denied' || code === 'source_access_denied' || code === 'present_user_required'
    || code === MACHINE_OWNER_SHARE_REQUIRED || code === MACHINE_MANAGE_REQUIRED) return 403;
  if (code === 'invalid_token') return 401;
  if (code === MACHINE_SHARE_SYNC_PENDING || code === 'auth_unavailable' || code === 'server_unavailable'
    || code === 'database_transaction_conflict_exhausted' || code === 'database_transaction_timeout' || code === 'database_connection_unavailable'
    || code === 'storage_unavailable' || code === 'project_requester_home_unavailable') return 503;
  if (code === 'request_too_large') return 413;
  if (code === 'internal_error' || UNEXPECTED_ACTION_FAILURE_CODES_V1.some(value => value === code)) return 500;
  if (
    code === 'encrypted_action_unsupported'
    || code === 'source_changed'
    || ExternalActionTargetRefusalCodeSchema.safeParse(code).success
    || code === 'target_unavailable'
    || code === 'requester_account_material_unavailable'
    || code === 'client_required'
    || code === 'workflow_requester_confirmation_required'
    || code === 'approval_stale'
    || code === 'session_input_target_update_required'
    || code === 'preset_limit_reached'
    || code === 'provider_authorization_changed'
    || code === ACCOUNT_MODE_DOWNGRADE_UNVERIFIED
  ) return 409;
  return 400;
}

export function projectExternalActionHttpErrorV1(code: ExternalActionHttpErrorCodeV1): Readonly<{
  statusCode: 400 | 409 | 413 | 500 | 503;
  payload: ExternalActionHttpErrorV1;
}> {
  return {
    statusCode: externalActionHttpErrorStatus(code) as 400 | 409 | 413 | 500 | 503,
    payload: { error: 'invalid_request', code },
  };
}

/** Maps a bounded pre-open failure to its complete redacted HTTP representation. */
export function projectExternalActionHttpError(
  code: ExternalActionHttpErrorCode,
  requestId?: string,
  managedAdmission?: ExternalActionManagedAdmissionReceiptV1,
  credentialScopeDiagnostic?: ExternalActionCredentialScopeDiagnosticV1,
  phase?: ExternalActionTargetRefusalPhase,
  machineAvailabilityDiagnostic?: MachineAvailabilityDiagnosticV1,
  failureCause?: ActionFailureCauseV1,
  origin: 'home' | 'daemon' = 'home',
): Readonly<{
  statusCode: 400 | 401 | 403 | 409 | 413 | 500 | 503;
  payload: ExternalActionHttpError;
}> {
  if (phase !== undefined && !ExternalActionTargetRefusalCodeSchema.safeParse(code).success) {
    throw new TypeError('Target refusal phase requires a target admission refusal');
  }
  if (managedAdmission !== undefined && code !== 'target_unavailable') {
    throw new TypeError('Managed admission receipt requires target unavailability');
  }
  if (machineAvailabilityDiagnostic !== undefined && code !== 'target_unavailable') {
    throw new TypeError('Machine availability diagnostic requires target unavailability');
  }
  if (credentialScopeDiagnostic !== undefined && code !== 'credential_scope_denied') {
    throw new TypeError('Credential scope diagnostic requires credential scope denial');
  }
  // Home has already authenticated and admitted the requester before relay.
  // A target's refusal cannot describe that requester's Home credential or grant.
  const statusCode = externalActionHttpErrorStatus(code);
  const daemonAuthorizationRefusal = (origin === 'daemon' || credentialScopeDiagnostic?.admissionStage === 'daemon_rpc')
    && (statusCode === 401 || statusCode === 403);
  if (daemonAuthorizationRefusal && credentialScopeDiagnostic === undefined) {
    return { statusCode: 400, payload: ExternalActionInvalidRequestHttpErrorSchema.parse({
      error: 'invalid_request', code,
      ...(requestId === undefined ? {} : { requestId }),
      ...(failureCause === undefined ? {} : { failureCause }),
    }) };
  }
  if (code === 'target_unavailable') return { statusCode: 409, payload: ExternalActionTargetUnavailableHttpErrorSchema.parse({
    error: 'invalid_request', code, ...(requestId === undefined ? {} : { requestId }),
    ...(managedAdmission === undefined ? {} : { managedAdmission }),
    ...(machineAvailabilityDiagnostic === undefined ? {} : { diagnostic: machineAvailabilityDiagnostic }),
    ...(failureCause === undefined ? {} : { failureCause }),
  }) };
  if (phase !== undefined) return { statusCode: 409, payload: ExternalActionTargetRefusalHttpErrorSchema.parse({
    error: 'invalid_request', code, ...(requestId === undefined ? {} : { requestId }), phase,
    ...(failureCause === undefined ? {} : { failureCause }),
  }) };
  if (code === 'present_user_required') return { statusCode: 403, payload: { error: code } };
  if (code === 'credential_scope_denied') return {
    statusCode: daemonAuthorizationRefusal ? 400 : 403,
    payload: ExternalActionCredentialScopeHttpErrorSchema.parse({
      error: code,
      ...(requestId === undefined ? {} : { requestId }),
      ...(credentialScopeDiagnostic === undefined ? {} : { diagnostic: credentialScopeDiagnostic }),
      ...(failureCause === undefined ? {} : { failureCause }),
    }),
  };
  return isExternalActionHttpAuthenticationErrorCode(code)
    ? { statusCode: externalActionHttpErrorStatus(code), payload: {
        error: code, ...(failureCause === undefined ? {} : { failureCause }),
      } }
    : {
        statusCode: externalActionHttpErrorStatus(code),
        payload: {
          error: 'invalid_request',
          code,
          ...(requestId === undefined ? {} : { requestId }),
          ...(failureCause === undefined ? {} : { failureCause: ActionFailureCauseV1Schema.parse(failureCause) }),
        },
      };
}

