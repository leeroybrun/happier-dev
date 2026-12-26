import { projectRuntimeIssueForServer, readNativeFailureReason } from '@/api/session/client/transport/mutations/projectRuntimeIssueForServer';
import { redactTranscriptSecrets } from '@/api/session/client/transport/transcriptSecretRedaction';
import { logger } from '@/ui/logger';
import { sanitizeConnectedServiceRuntimeFailureClassification } from '@/daemon/connectedServices/runtimeAuth/sanitizeConnectedServiceRuntimeFailureClassification';
import type { ConnectedServiceRuntimeFailureClassification } from '@/daemon/connectedServices/runtimeAuth/types';
import { SessionTeamCredentialBindingMutationRejectionV1Schema } from '@happier-dev/protocol/teams/credentials/sessionBindingRejectionV1';
import { PAIRING_CONTENT_RELINK_REQUIRED } from '@happier-dev/protocol/crypto/pairingProvisioning';
import { readRpcErrorCode } from '@happier-dev/protocol/rpcErrors';
import { AgentIdV1Schema } from '@happier-dev/protocol/agents/agentIdV1';
import { EXECUTION_RUN_OWN_AGENT_UNAVAILABLE, EXECUTION_RUN_TOOL_REFUSED, ExecutionRunContextRefusalReasonSchema, ExecutionRunRefusedToolSchema, withExecutionRunStartFailureDetails, type ExecutionRunRefusedTool } from '@happier-dev/protocol/execution/runs/responseSchemas';
import { SPAWN_SESSION_ERROR_CODES } from '@happier-dev/protocol/sessions/creation/spawnSessionErrorCode';
import { readAgentStartupFailureDetails, readSessionRuntimeFailureCause, sanitizeSessionRuntimeIssueV1, SessionRuntimeFailureCauseV1Schema } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import { ProviderErrorV1Schema, type ProviderErrorV1 } from '@happier-dev/protocol/providers/errors';
import { classifyPrimarySessionRuntimeIssue } from '@/agent/runtime/session/errors/classifyPrimarySessionRuntimeIssue';
import { PROVIDER_REJECTED_BEFORE_ACCEPTANCE } from '@happier-dev/protocol/sessions/messages/pendingDeliveryBlockedReason';
import { INPUT_REFUSED_PREVIEW } from '@/agent/runtime/session/errors/sessionRuntimeIssuePreview';
import { projectNativeAcpAuthenticationFailureMessage, projectNativeStartupFailureMessage } from '@/agent/runtime/session/errors/nativeStartupFailureDetail';
import { readRuntimeTurnFailureAlreadySurfacedEvent } from '@happier-dev/agent-session-host/runtimeTurnOperations';
import type { ExecutionRunState } from './executionRunTypes';
import type { AgentRuntimeDiagnosticDataV1 } from '@happier-dev/protocol/runtime/agentRuntimeDiagnosticV1';
import { redactDiagnosticsUrl } from '@happier-dev/protocol/browser/diagnostics/egress/headers';
import { isSensitiveUrlPathSegment } from '@happier-dev/protocol/browser/diagnostics/egress/url';
import axios from 'axios';
import { normalizeConnectedServiceUxDiagnosticV1, readConnectedServiceUxDiagnosticFromError } from '@happier-dev/protocol/connect/connectedServiceUxDiagnostics';
import { withActionFailureCauseDiagnostic } from '@happier-dev/protocol/actions/executor/actionFailureDiagnostic';
import { ActionFailureCauseV1Schema, projectActionFailureCauseV1, readActionFailureCauseV1, type ActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { readFiniteCommandFailureDetailsV1 } from '@happier-dev/protocol/actions/operations/finiteCommandFailureV1';
import { AcpCatalogUnavailableError } from '@happier-dev/protocol/acp/catalog/catalogRowsV1';
import { isPluginError } from '@happier-dev/protocol/plugins/errorPredicate';
import { readPluginErrorRequestIdV1 } from '@happier-dev/cli-common/plugins/errors';
import { redactPluginInvocationResultData } from '@happier-dev/cli-common/plugins/registration';

/** Publish the preparation refusal with its closed cause before Run creation. */
/** The accounts a Run was opened with aren't the ones it would get now. */
export const EXECUTION_RUN_ACCOUNTS_CHANGED = 'execution_run_connected_service_generation_refresh_required';

export function markExecutionRunStartPreparationFailure(
  error: unknown,
  fallbackCode: 'execution_run_contribution_snapshot_unavailable' | 'execution_run_profile_preparation_failed',
): Error {
  const failure = error instanceof Error ? error : new Error(fallbackCode);
  const details = 'details' in failure ? failure.details : undefined;
  const code = readRpcErrorCode(error) ?? readExecutionRunErrorCode(error) ?? fallbackCode;
  const phase = 'execution.run.start';
  const cause = projectActionFailureCauseV1(failure, phase);
  // Happier's own refusal says why. Any other error may quote private content, so only its kind is logged.
  logger.warn('[EXECUTION RUN] Start preparation failed', { code,
    reason: 'executionRunErrorCode' in failure ? readExecutionRunErrorMessage(failure) : cause.errorClass });
  return withActionFailureCauseDiagnostic(Object.assign(failure, {
    rpcErrorCode: code,
    details: withExecutionRunStartFailureDetails(details, 'noRunCreated'),
  }), { failureCause: { ...cause, errorCode: cause.errorCode ?? code } }, phase);
}

/** Provider evidence that the initial input was definitively refused before work. */
export class ExecutionRunRejectedStartError extends Error {
  readonly executionRunErrorCode = 'connected_service_model_start_rejected';
  constructor(readonly classification: ConnectedServiceRuntimeFailureClassification) {
    super(`Connected account rejected model '${classification.providerLimitId}' before Run start`);
    this.name = 'ExecutionRunRejectedStartError';
  }
}

export function readExecutionRunRejectedStartDiagnostic(diagnostic: unknown): ExecutionRunRejectedStartError | null {
  if (!diagnostic || typeof diagnostic !== 'object' || !('code' in diagnostic)
    || diagnostic.code !== 'connected_service_model_start_rejected'
    || !('details' in diagnostic) || !diagnostic.details || typeof diagnostic.details !== 'object'
    || !('runtimeAuthClassification' in diagnostic.details)) return null;
  const classification = sanitizeConnectedServiceRuntimeFailureClassification(diagnostic.details.runtimeAuthClassification);
  if (!classification || classification.kind !== 'plan' || classification.limitCategory !== 'plan_invalid'
    || classification.quotaScope !== 'model' || !classification.providerLimitId) return null;
  return new ExecutionRunRejectedStartError(classification);
}

/** The native conversation reported cancellation of the observed turn. */
export class ExecutionRunTurnCancelledError extends Error {
  constructor(cause: Error | undefined) {
    super('Native Agent turn cancelled', { cause });
    this.name = 'AbortError';
  }
}

/** What a turn that ended on a refused tool failed with; the error below is made from it. */
export function createExecutionRunRefusedToolDiagnostic(refusedTool: ExecutionRunRefusedTool): AgentRuntimeDiagnosticDataV1 {
  return {
    code: EXECUTION_RUN_TOOL_REFUSED, severity: 'error',
    message: refusedTool.readOnly
      ? `This Run is read-only, so ${refusedTool.name} was refused. The Agent stopped there without an answer.`
      : `${refusedTool.name} was refused. The Agent stopped there without an answer.`,
    details: { refusedTool: { name: refusedTool.name, readOnly: refusedTool.readOnly } },
  };
}

export function readExecutionRunRefusedTool(error: unknown): ExecutionRunRefusedTool | undefined {
  return ExecutionRunRefusedToolSchema.safeParse(
    error && typeof error === 'object' && 'refusedTool' in error ? error.refusedTool : undefined).data;
}

export type ExecutionRunTimeoutError = Error & Readonly<{
  executionRunErrorCode: string;
  livenessProbe?: unknown;
}>;

export function createExecutionRunTimeoutError(params: Readonly<{
  timeoutMs: number;
  errorCode: string;
  livenessProbe: unknown;
}>): ExecutionRunTimeoutError {
  const error = new Error(`Timed out after ${params.timeoutMs}ms`) as ExecutionRunTimeoutError;
  Object.assign(error, {
    executionRunErrorCode: params.errorCode,
    livenessProbe: params.livenessProbe,
  });
  return error;
}

export function readExecutionRunErrorCode(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null;
  const carrier = error as { executionRunErrorCode?: unknown; code?: unknown };
  for (const code of [carrier.executionRunErrorCode, readRpcErrorCode(error), carrier.code,
    readRuntimeTurnFailureAlreadySurfacedEvent(error)?.diagnostic.code]) {
    if (typeof code === 'string' && code.trim()) return code.trim();
  }
  return null;
}

/** Agent and provider errors can echo a registered secret; every Run error message is redacted here. */
export function readExecutionRunErrorMessage(error: unknown, fallback = 'Execution failed'): string {
  if (error && typeof error === 'object' && 'message' in error
    && typeof error.message === 'string' && error.message.trim()) return redactTranscriptSecrets(error.message);
  return fallback;
}

/** Reuse the runtime's typed failure evidence; untyped errors do not acquire a guessed issue. */
export function readExecutionRunRuntimeIssue(
  error: unknown,
  agentId?: string,
  startupPhase?: 'client_start',
): NonNullable<ExecutionRunState['error']>['runtimeIssueV1'] {
  if (!error || typeof error !== 'object') {
    return startupPhase && agentId ? classifyExecutionRunOpeningFailure(error, agentId) : undefined;
  }
  const issue = sanitizeSessionRuntimeIssueV1('runtimeIssueV1' in error ? error.runtimeIssueV1 : undefined);
  if (issue) return issue;
  if (readExecutionRunErrorCode(error) === PAIRING_CONTENT_RELINK_REQUIRED) {
    return classifyPrimarySessionRuntimeIssue({ cause: 'session_error', error });
  }
  const provider = ProviderErrorV1Schema.safeParse(error);
  if (provider.success && provider.data.failureCause?.phase.startsWith('account_snapshot.')) {
    return classifyPrimarySessionRuntimeIssue({ cause: 'session_error', startupPhase: 'client_start', error: provider.data });
  }
  if (startupPhase && agentId) {
    // The opening context lets the Session classifier retain the Agent's sign-in recovery.
    const openingIssue = classifyExecutionRunOpeningFailure(error, agentId);
    if (openingIssue) return openingIssue;
  }
  const details = 'details' in error && error.details && typeof error.details === 'object' ? error.details : null;
  const diagnosticDetails = details && 'failureCause' in details ? details : null;
  const ownCause: unknown = Object.getOwnPropertyDescriptor(error, 'failureCause')?.value;
  if (diagnosticDetails || (ownCause !== undefined && SessionRuntimeFailureCauseV1Schema.safeParse(ownCause).success)) {
    const agent = AgentIdV1Schema.safeParse(details && 'agentId' in details ? details.agentId : undefined);
    const issue = classifyPrimarySessionRuntimeIssue({
      cause: 'session_error', provider: agent.success ? agent.data : undefined,
      error: diagnosticDetails
        ? { code: readExecutionRunErrorCode(error), severity: 'error', message: 'Agent runtime failed.', details: diagnosticDetails }
        : error,
    });
    if (issue.failureCause) return issue;
  }
  const event = readRuntimeTurnFailureAlreadySurfacedEvent(error);
  return event ? classifyPrimarySessionRuntimeIssue({ cause: 'session_error', provider: agentId, error: event.diagnostic,
    occurredAt: event.emittedAtMs, agentTurnId: event.turnId }) : undefined;
}

/**
 * A Run that never opened fails the way a Session does while it starts, so the Session classifier names its cause.
 * An error it does not recognise stays without an issue. Its text stays the Run's own message, never the cause.
 */
function classifyExecutionRunOpeningFailure(error: unknown, agentId: string): ReturnType<typeof readExecutionRunRuntimeIssue> {
  const issue = classifyPrimarySessionRuntimeIssue({ cause: 'session_error', startupPhase: 'client_start', provider: agentId, error });
  const cause = issue.failureCause;
  if (issue.source === 'agent_session_error' && (!cause || cause.failureReason === 'unknown'
    || cause.failureReason === 'unclassified_provider_error')) return undefined;
  const message = projectNativeStartupFailureMessage(typeof error === 'string' ? error : readExecutionRunErrorMessage(error, ''));
  return cause && message ? { ...issue, failureCause: { providerErrorMessage: message, ...cause } } : issue;
}

export function readExecutionRunProviderRefusal(error: unknown): ProviderErrorV1 | undefined {
  const details = error && typeof error === 'object' && 'details' in error ? error.details : undefined;
  const parsed = ProviderErrorV1Schema.safeParse(details && typeof details === 'object' && 'providerError' in details
    ? details.providerError : error);
  return parsed.success ? parsed.data : undefined;
}

function readExecutionRunFailureCause(error: unknown, providerError?: ProviderErrorV1) {
  return ActionFailureCauseV1Schema.safeParse(error && typeof error === 'object' && 'failureCause' in error
      ? error.failureCause : undefined).data
    ?? providerError?.failureCause
    ?? (isPluginError(error) ? ActionFailureCauseV1Schema.safeParse(error.data.failureCause).data : undefined);
}

export function readTeamCredentialRefusal(error: unknown) {
  if (!error || typeof error !== 'object') return undefined;
  // A refusal the daemon answered carries the reason in its closed cause.
  const cause = readExecutionRunFailureCause(error);
  const parsed = SessionTeamCredentialBindingMutationRejectionV1Schema.safeParse({
    code: readExecutionRunErrorCode(error),
    reason: 'reason' in error ? error.reason : cause && 'nativeErrorReason' in cause ? cause.nativeErrorReason : undefined,
  });
  return parsed.success ? parsed.data : undefined;
}

function readExecutionRunContextRefusalReason(error: unknown) {
  if (readExecutionRunErrorCode(error) !== 'execution_run_context_unavailable'
    || !error || typeof error !== 'object' || !('details' in error)
    || !error.details || typeof error.details !== 'object' || !('reason' in error.details)) return;
  return ExecutionRunContextRefusalReasonSchema.safeParse(error.details.reason).data;
}

function withExecutionRunFailureRequestId(
  cause: ActionFailureCauseV1 | undefined,
  requestId: string | null | undefined,
): ActionFailureCauseV1 | undefined {
  return cause && !('kind' in cause) && !cause.requestId && requestId ? { ...cause, requestId } : cause;
}

function readExecutionRunFiniteCommandFailure(code: string | null, error: unknown) {
  return readFiniteCommandFailureDetailsV1(code, error && typeof error === 'object' && 'details' in error ? error.details : undefined);
}

export function projectExecutionRunError(
  error: unknown,
  context?: Readonly<{ runId: string; requestId?: string | null; inputRejected?: true }>,
): NonNullable<ExecutionRunState['error']> & Readonly<{ message: string }> {
  recordExecutionRunHttpFailure(error, value => value, context);
  // A guest's own Agents stay encrypted on somebody else's computer: trying again can't open them.
  if (error instanceof AcpCatalogUnavailableError && error.reason === 'encryption-material-unavailable') {
    return { code: EXECUTION_RUN_OWN_AGENT_UNAVAILABLE,
      message: 'This computer can’t read the settings of an Agent you set up yourself. Start a new Run, or choose another Agent.' };
  }
  const issue = readExecutionRunRuntimeIssue(error);
  const metadataIssue = issue ? projectRuntimeIssueForServer(context?.inputRejected ? { ...issue, inputRejected: true } : issue) : undefined;
  const authentication = issue?.source === 'auth_error' ? projectNativeAcpAuthenticationFailureMessage(issue.failureCause) : undefined;
  const native = authentication ? { reason: authentication, line: authentication }
    : issue && metadataIssue ? readNativeFailureReason(issue, metadataIssue) : undefined;
  // Run reads are requester-scoped. The Session socket separately projects their metadata-only state.
  const runtimeIssueV1 = native && metadataIssue?.failureCause ? { ...metadataIssue,
    failureCause: { ...metadataIssue.failureCause, providerErrorMessage: native.reason },
  } : metadataIssue;
  const uxDiagnostic = readConnectedServiceUxDiagnosticFromError(error);
  const reason = readTeamCredentialRefusal(error)?.reason ?? readExecutionRunContextRefusalReason(error);
  const providerError = readExecutionRunProviderRefusal(error);
  const cause = readExecutionRunFailureCause(error, providerError);
  const defaultInputRefusal = context?.inputRejected ? INPUT_REFUSED_PREVIEW : undefined;
  const published = runtimeIssueV1?.sanitizedPreview ?? defaultInputRefusal;
  const message = native?.line ?? published
    ?? (runtimeIssueV1 ? 'Execution failed' : readExecutionRunErrorMessage(error));
  // Machine Action responses omit prose. Carry the default refusal through the existing public reason leaf.
  const publicCause = defaultInputRefusal && defaultInputRefusal === published ? {
    ...(cause && !('kind' in cause) ? cause : {
      phase: 'execution.run.send', errorClass: 'Error' as const, errorCode: null,
      httpStatus: runtimeIssueV1?.failureCause?.httpStatus ?? null,
    }),
    nativeErrorReason: PROVIDER_REJECTED_BEFORE_ACCEPTANCE,
  } : cause;
  const failureCause = withExecutionRunFailureRequestId(publicCause, context?.requestId);
  const refusedTool = readExecutionRunRefusedTool(error);
  const ownCode = readExecutionRunErrorCode(error) ?? 'execution_run_failed';
  // The Agent's own missing sign-in shares its code with a Provider's missing credential; a Session names it apart too.
  const code = ownCode === 'provider_endpoint_auth_required' && runtimeIssueV1?.source === 'auth_error'
    ? SPAWN_SESSION_ERROR_CODES.AGENT_SIGNED_OUT : ownCode;
  const finiteCommandFailure = readExecutionRunFiniteCommandFailure(ownCode, error);
  return { code, message,
    ...(finiteCommandFailure ? { finiteCommandFailure } : {}),
    ...(uxDiagnostic ? { uxDiagnostic } : {}),
    ...(reason ? { details: { reason } } : {}),
    ...(providerError ? { providerError } : {}),
    ...(failureCause ? { failureCause } : {}),
    ...(refusedTool ? { refusedTool } : {}),
    ...(runtimeIssueV1 ? { runtimeIssueV1 } : {}) };
}

/** The send answer and the turn settlement can both project one failure; it is one request in the log. */
const recordedHttpFailures = new WeakSet<object>();

/** Both native failures and host publication failures retain request identity before projection. */
function recordExecutionRunHttpFailure(
  error: unknown,
  sanitize: (value: string) => string,
  context?: Readonly<{ runId: string }>,
): void {
  // Record request identity before deliberately discarding Axios's private
  // config, headers and bodies. This serves installed Agents as well as bundled ones.
  if (axios.isAxiosError<unknown>(error) && !recordedHttpFailures.has(error)) {
    recordedHttpFailures.add(error);
    // Query values are never diagnostic. Do not re-run a plugin's serializer
    // while projecting its failure: it can itself throw and replace the cause.
    const url = redactDiagnosticsUrl(axios.getUri({ ...error.config, params: null }));
    const body = error.response?.data;
    const domainError = body && typeof body === 'object' && 'error' in body ? body.error : undefined;
    const domainCode = domainError && typeof domainError === 'object' && 'code' in domainError
      ? domainError.code
      : typeof domainError === 'string' ? domainError
      : body && typeof body === 'object' && 'code' in body ? body.code : undefined;
    logger.warnLocalFile('[EXECUTION RUN] HTTP request failed', {
      ...(context ? { runId: context.runId } : {}),
      method: (error.config?.method ?? 'get').toUpperCase(),
      origin: sanitize(url.origin ?? 'unknown:'),
      path: sanitize(url.path),
      ...(error.response ? { status: error.response.status } : {}),
      // Only a machine identifier is diagnostic metadata; never include prose or the body.
      ...(typeof domainCode === 'string' && /^[a-zA-Z][a-zA-Z0-9_.:-]*$/u.test(domainCode)
        && !isSensitiveUrlPathSegment(domainCode)
        ? { domainCode: sanitize(domainCode) } : {}),
    });
  }
}

/** Keep the typed cause across a redaction boundary without copying private details. */
export function sanitizeExecutionRunError(
  error: unknown,
  sanitize: (value: string) => string,
  context?: Readonly<{ runId: string; openingAgentId?: string }>,
): Error & { code?: string } {
  recordExecutionRunHttpFailure(error, sanitize, context);
  const sanitized = new Error(sanitize(typeof error === 'string' ? error : readExecutionRunErrorMessage(error)));
  if (error instanceof Error) sanitized.name = sanitize(error.name);
  const code = readExecutionRunErrorCode(error);
  const runtimeIssueV1 = context?.openingAgentId
    ? readExecutionRunRuntimeIssue(error, context.openingAgentId, 'client_start')
    : readExecutionRunRuntimeIssue(error);
  const providerError = readExecutionRunProviderRefusal(error);
  const safeProviderError = providerError
    ? ProviderErrorV1Schema.safeParse(redactPluginInvocationResultData(providerError, sanitize)).data : undefined;
  const failureCause = readExecutionRunFailureCause(error, providerError);
  const safeFailureCause = failureCause
    ? ActionFailureCauseV1Schema.safeParse(redactPluginInvocationResultData(failureCause, sanitize)).data : undefined;
  const startupDetails = readAgentStartupFailureDetails(error);
  const contextReason = readExecutionRunContextRefusalReason(error);
  const details = readExecutionRunFiniteCommandFailure(code, error) ?? (safeProviderError || contextReason ? {
    ...startupDetails,
    ...(safeProviderError ? { providerError: safeProviderError } : {}),
    ...(contextReason ? { reason: contextReason } : {}),
  } : startupDetails);
  const teamRefusal = readTeamCredentialRefusal(error);
  const uxDiagnostic = readConnectedServiceUxDiagnosticFromError(error);
  // Redaction can invalidate a typed identifier or enum. Omit that projection
  // rather than retaining the original private diagnostic as a fallback.
  const safeRuntimeIssue = runtimeIssueV1
    ? sanitizeSessionRuntimeIssueV1(redactPluginInvocationResultData(runtimeIssueV1, sanitize)) : null;
  const safeUxDiagnostic = uxDiagnostic
    ? normalizeConnectedServiceUxDiagnosticV1(redactPluginInvocationResultData(uxDiagnostic, sanitize)) : null;
  return Object.assign(sanitized, code ? { code: sanitize(code) } : {}, details ? { details } : {},
    teamRefusal ? { reason: teamRefusal.reason } : {},
    safeRuntimeIssue ? { runtimeIssueV1: safeRuntimeIssue } : {},
    safeFailureCause ? { failureCause: safeFailureCause } : {},
    safeUxDiagnostic ? { uxDiagnostic: safeUxDiagnostic, details: { ...details, uxDiagnostic: safeUxDiagnostic } } : {});
}

export function createExecutionRunProviderRefusal(error: ProviderErrorV1, message: string = error.code): Error & { code: string } {
  return Object.assign(new Error(message), { code: error.code, details: { providerError: error } });
}

export function createExecutionRunCodedError(code: string, message: string): Error {
  const error = new Error(message);
  Object.assign(error, { executionRunErrorCode: code });
  return error;
}

export function createExecutionRunDiagnosticError(diagnostic: AgentRuntimeDiagnosticDataV1, occurredAt: number, agentId?: string): Error {
  const details = diagnostic.details;
  // Happier refused the tool: the Agent itself had no failure that a runtime issue could name.
  const refusedTool = readExecutionRunRefusedTool(details);
  if (refusedTool) return Object.assign(createExecutionRunCodedError(diagnostic.code, diagnostic.message ?? diagnostic.code), { refusedTool });
  const actionCause = ActionFailureCauseV1Schema.safeParse(details && typeof details === 'object' && 'failureCause' in details
    ? details.failureCause : undefined).data;
  const runtimeCause = actionCause ? undefined : readSessionRuntimeFailureCause(diagnostic);
  const nativeCode = runtimeCause?.providerErrorCode ?? runtimeCause?.code;
  const requestId = readPluginErrorRequestIdV1(diagnostic);
  const cause = actionCause ?? runtimeCause?.actionCause ?? (runtimeCause ? readActionFailureCauseV1({
    phase: `agent.${runtimeCause.phase}`,
    errorClass: 'Error',
    errorCode: diagnostic.code,
    httpStatus: runtimeCause.httpStatus ?? null,
    ...(nativeCode === undefined ? {} : { nativeErrorCode: String(nativeCode) }),
    nativeErrorReason: runtimeCause.failureReason,
  }) : requestId ? readActionFailureCauseV1({
    phase: 'dispatch', errorClass: 'Error', errorCode: diagnostic.code, httpStatus: null, requestId,
  }) : undefined);
  const failureCause = withExecutionRunFailureRequestId(cause, requestId);
  return Object.assign(createExecutionRunCodedError(diagnostic.code, diagnostic.message ?? diagnostic.code), {
    ...(failureCause ? { failureCause } : {}),
    // The issue's preview quotes the message; the Error keeps it raw for the one masking projector.
    runtimeIssueV1: classifyPrimarySessionRuntimeIssue({ cause: 'session_error', occurredAt, provider: agentId,
      error: diagnostic.message === undefined ? diagnostic : { ...diagnostic, message: readExecutionRunErrorMessage(diagnostic, '') } }),
  });
}

export function isExecutionRunTimeoutError(error: unknown): error is ExecutionRunTimeoutError {
  const code = readExecutionRunErrorCode(error);
  return code === 'provider_inactivity_timeout';
}
