import { parseActionExecuteFailure, projectActionFailureCauseV1, readActionFailureCauseV1, type ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { PluginError, isPluginError } from '@happier-dev/plugin-sdk/errors';
import { classifyServerEndpointError } from '@/api/client/classifyServerEndpointError';
import { SignedHomeAuthorizationHttpError } from '@/api/client/homeAuthorizationHttpFailure';
import { resolveOfflineReconnectionBackoffDelayMs } from '@/api/offline/serverConnectionErrors';
import { delayUnrefAbortable } from '@/utils/time';
import { AsyncLocalStorage } from 'node:async_hooks';

export const REQUESTER_HOME_READ_UNAVAILABLE_MESSAGE = 'Requester Home is temporarily unavailable. Retry when it is available.';

const REQUESTER_SESSION_CUSTODY_REFUSAL_CODES = [
  // Prior daemons reported all binding and Home refusals under this code.
  'requester_session_custody_binding_mismatch',
  'requester_session_custody_server_profile_mismatch',
  'requester_session_custody_account_mismatch',
  'requester_session_custody_machine_mismatch',
  'requester_session_custody_installation_mismatch',
  'requester_session_custody_installation_unavailable',
  'requester_session_custody_session_mismatch',
  'requester_session_custody_scope_mismatch',
  'requester_session_custody_credential_mismatch',
  'requester_session_custody_bootstrap_mismatch',
  'requester_session_custody_home_mismatch',
  'requester_session_custody_home_unavailable',
  'requester_session_custody_record_read_failed',
  'requester_session_custody_runtime_unavailable',
] as const;
export type RequesterSessionCustodyRefusalCode = typeof REQUESTER_SESSION_CUSTODY_REFUSAL_CODES[number];

export function readRequesterSessionCustodyRefusalCode(value: unknown): RequesterSessionCustodyRefusalCode | undefined {
  return REQUESTER_SESSION_CUSTODY_REFUSAL_CODES.find(code => code === value);
}

/** Labels for existing local decisions, never credentials or another admission check. */
export const REQUESTER_CURRENTNESS_REFUSAL_BRANCHES = [
  'local_abort_signal', 'installation_custody', 'observed_account_encryption_currentness', 'currentness_exception',
  // The admitted carrier declined a purpose it cannot spend.
  'forwarded_child_purpose', 'native_incumbent_source',
  ...REQUESTER_SESSION_CUSTODY_REFUSAL_CODES,
] as const;
export type RequesterCurrentnessRefusalBranch = typeof REQUESTER_CURRENTNESS_REFUSAL_BRANCHES[number];
const currentnessRefusal = new AsyncLocalStorage<{ branch?: RequesterCurrentnessRefusalBranch }>();

export function recordRequesterCurrentnessRefusal(branch: RequesterCurrentnessRefusalBranch): false {
  const diagnostic = currentnessRefusal.getStore();
  if (diagnostic && diagnostic.branch === undefined) diagnostic.branch = branch;
  return false;
}

/** Scope diagnostics to one request while the underlying owner keeps its existing result contract. */
export async function captureRequesterCurrentnessRefusal<T>(read: () => Promise<T>): Promise<Readonly<{
  value: T; branch?: RequesterCurrentnessRefusalBranch;
}>> {
  const diagnostic: { branch?: RequesterCurrentnessRefusalBranch } = {};
  const value = await currentnessRefusal.run(diagnostic, read);
  return { value, ...(diagnostic.branch ? { branch: diagnostic.branch } : {}) };
}

/** Keep named Home refusals typed; unavailable evidence retains the existing
 * runner failure/respawn policy's retryable disposition and safe code. */
export function projectRequesterHomeReadFailure(error: unknown): unknown {
  if (error instanceof SignedHomeAuthorizationHttpError) return error;
  const failure = parseActionExecuteFailure(error);
  if (failure?.errorCode === 'credential_scope_denied' || failure?.errorCode === 'invalid_token') return error;
  if (isPluginError(error) && (error.code === 'project_requester_home_unavailable' || error.code === 'session_not_running')) return error;
  const unavailableActionRead = error !== null && typeof error === 'object'
    && 'ok' in error && error.ok === false
    && 'errorCode' in error && error.errorCode === 'server_unreachable';
  const classification = classifyServerEndpointError(error);
  if (unavailableActionRead || classification.retryable) {
    const code = 'project_requester_home_unavailable';
    const cause = projectActionFailureCauseV1(error, 'requester.home_read');
    return new PluginError({ code, retryable: true,
      message: REQUESTER_HOME_READ_UNAVAILABLE_MESSAGE,
      failureCause: failure?.failureCause ?? {
        ...cause, errorCode: cause.errorCode ?? (unavailableActionRead ? 'server_unreachable' : code),
        httpStatus: cause.httpStatus ?? classification.statusCode ?? null,
        nativeErrorReason: unavailableActionRead && classification.kind === 'protocol_error'
          ? 'server_unreachable' : classification.kind,
      } });
  }
  return undefined;
}

/** Project the authored cause through the existing Action failure envelope. */
export function readRequesterHomeActionFailure(error: unknown): (ActionExecuteFailure & Readonly<{
  errorCode: 'project_requester_home_unavailable';
}>) | undefined {
  if (!isPluginError(error) || error.code !== 'project_requester_home_unavailable') return undefined;
  const cause = error.data.failureCause;
  return { ok: false, errorCode: error.code, error: error.code,
    ...(cause === undefined ? {} : { failureCause: readActionFailureCauseV1(cause) }) };
}

export function rethrowRequesterHomeReadFailure(error: unknown): void {
  const failure = projectRequesterHomeReadFailure(error);
  if (failure !== undefined) throw failure;
}
/** Only preparation reads may re-enter here, never an admitted Action effect.
 * The accepted Action owns the lifetime; the shared backoff supplies pacing,
 * without adding a competing request deadline or attempt ceiling. Callers
 * without that lifetime retain their existing failure/recovery owner.
 */
export async function readRequesterHomeWithinActionLifetime<T>(read: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return await read();
  let failures = 0;
  while (true) {
    signal.throwIfAborted();
    try { return await read(); }
    catch (error) {
      try { rethrowRequesterHomeReadFailure(error); }
      catch (classified) {
        if (!isPluginError(classified) || classified.code !== 'project_requester_home_unavailable'
          || classified.retryable !== true) throw classified;
        await delayUnrefAbortable(resolveOfflineReconnectionBackoffDelayMs(++failures), signal);
        continue;
      }
      // A refusal the Home already gave outlives a later cancellation; an unnamed failure doesn't.
      signal.throwIfAborted();
      throw error;
    }
  }
}
