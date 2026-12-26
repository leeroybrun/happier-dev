import { trimBugReportTextHeadToMaxBytes, trimBugReportTextToMaxBytes } from '@happier-dev/protocol/bugs/reports/redaction';
import { projectProviderSessionFailureCause, readSessionPreparationFailureCode, readSessionStartupFailurePreview } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import { isSessionSpawnBrokerUnavailable, SESSION_SPAWN_CHILD_STDERR_MAX_BYTES, type SessionSpawnLaunchErrorV1 } from '@happier-dev/protocol/spawnSession';
import { sanitizeConnectedServiceDiagnosticString } from '../connectedServices/runtimeAuth/sanitizeConnectedServiceDiagnosticString';
import { omitSessionRunnerFailureCauseRecords, readSessionRunnerFailureCause, SPAWN_SESSION_ERROR_CODES } from '@/session/shared/spawnSessionContract';
import type { ChildExit } from '../sessions/onChildExited';

const CHILD_STDERR_CAPTURE_MAX_CHARS = 16_384;

export type CapturedChildStderr = Readonly<{
  head: string;
  tail: string;
  failureCause?: SessionSpawnLaunchErrorV1['failureCause'];
}>;

/** Tail-only consumers such as MCP probing keep their existing capture contract. */
export function appendBoundedStderrTail(current: string, chunk: unknown): string {
  const next = `${current}${String(chunk ?? '')}`;
  return next.length > CHILD_STDERR_CAPTURE_MAX_CHARS
    ? next.slice(-CHILD_STDERR_CAPTURE_MAX_CHARS)
    : next;
}

export function appendBoundedChildStderr(current: CapturedChildStderr, chunk: unknown): CapturedChildStderr {
  // Share the existing capture budget between the startup head and exit-report
  // tail. One stream owner retains both ends; long tracebacks cannot erase the cause.
  const windowMaxChars = CHILD_STDERR_CAPTURE_MAX_CHARS / 2;
  const text = String(chunk ?? '');
  // Retain the validated terminal record even when earlier warnings and a
  // later traceback fill both diagnostic windows. The existing tail joins
  // records split across OS stream chunks without another buffer.
  const failureCause = current.failureCause ?? readSessionRunnerFailureCause(`${current.tail}${text}`);
  return {
    head: current.head.length >= windowMaxChars ? current.head : `${current.head}${text}`.slice(0, windowMaxChars),
    tail: appendBoundedStderrTail(current.tail, text).slice(-windowMaxChars),
    ...(failureCause ? { failureCause } : {}),
  };
}

export function sanitizeChildStderrTail(
  stderrTail: string,
  sanitizeDiagnosticText: (value: string) => string,
): string | null {
  const trimmed = stderrTail.trim();
  if (!trimmed) return null;
  const redacted = sanitizeConnectedServiceDiagnosticString(sanitizeDiagnosticText(trimmed), {
    maxLength: CHILD_STDERR_CAPTURE_MAX_CHARS,
  });
  return trimBugReportTextToMaxBytes(redacted, SESSION_SPAWN_CHILD_STDERR_MAX_BYTES).trim() || null;
}

/** One projection for the process observer and startup-custody settlement. */
export function buildChildExitBeforeWebhookFailure(
  input: Readonly<{ pid: number; reason?: string; stderrHead?: string } & Omit<ChildExit, 'reason'>>,
  sanitizeDiagnosticText: (value: string) => string = value => value,
) {
  const captured = sanitizeDiagnosticText(omitSessionRunnerFailureCauseRecords(input.stderrHead ?? input.stderrTail ?? ''));
  const stderrHead = trimBugReportTextHeadToMaxBytes(
    sanitizeConnectedServiceDiagnosticString(captured, { maxLength: CHILD_STDERR_CAPTURE_MAX_CHARS }),
    SESSION_SPAWN_CHILD_STDERR_MAX_BYTES,
  ).trim();
  const missing = /\b(?:ERR_MODULE_NOT_FOUND|MODULE_NOT_FOUND)\b/u.test(captured)
    ? /Cannot find (?:module|package)\s+['"]([^'"\r\n]+)['"]/u.exec(captured)?.[1]
    : undefined;
  const basename = missing?.split(/[/\\]/u).at(-1);
  const safeBasename = basename ? sanitizeConnectedServiceDiagnosticString(basename, {
    maxLength: CHILD_STDERR_CAPTURE_MAX_CHARS,
  }) : '';
  const cause = safeBasename && !safeBasename.includes('[REDACTED]')
    && trimBugReportTextHeadToMaxBytes(safeBasename, SESSION_SPAWN_CHILD_STDERR_MAX_BYTES) === safeBasename
    && /^[^/\\\u0000-\u001f\u007f]+$/u.test(safeBasename)
    ? { kind: 'module_not_found' as const, specifierBasename: safeBasename } : undefined;
  const childExit = input.childExit ?? {
    code: input.code,
    signal: input.signal,
    ...(stderrHead ? { stderrHead } : {}),
    ...(cause ? { cause } : {}),
  };
  let failureCause = input.failureCause;
  if ((input.code === null ? input.signal !== null : input.code !== 0)
    && !failureCause?.providerErrorMessage
    && (!failureCause || failureCause.phase === 'client_start' || failureCause.phase === 'authentication')) {
    const tail = sanitizeChildStderrTail(omitSessionRunnerFailureCauseRecords(input.stderrTail ?? ''), sanitizeDiagnosticText);
    if (tail) {
      const cause = {
        phase: 'client_start', failureReason: 'unclassified_provider_error', ...failureCause,
        providerErrorCode: failureCause?.providerErrorCode ?? input.code ?? input.signal ?? undefined,
        providerErrorMessage: tail,
      } as const;
      failureCause = projectProviderSessionFailureCause({ failureCause: cause }, cause.phase, { authenticationEvidence: tail }) ?? cause;
    }
  }
  const launchRefusal = failureCause?.failureReason === 'account_changed'
    || readSessionPreparationFailureCode(failureCause?.code)
    ? readSessionStartupFailurePreview(failureCause?.code)
    : null;
  const message = launchRefusal ?? (formatChildExitBeforeWebhookMessage({ ...input, stderrTail: childExit.stderrHead })
    + (childExit.cause ? `; ${childExit.cause.kind}: ${childExit.cause.specifierBasename}` : ''));
  const errorDetail = {
    kind: 'launch_error',
    code: (launchRefusal && failureCause?.code) || SPAWN_SESSION_ERROR_CODES.CHILD_EXITED_BEFORE_WEBHOOK,
    message, childExit,
    ...(failureCause ? { failureCause } : {}),
  } satisfies SessionSpawnLaunchErrorV1;
  const failureWithTypedCause = { type: 'error' as const, errorCode: SPAWN_SESSION_ERROR_CODES.SPAWN_FAILED,
    errorMessage: message, errorDetail: { ...errorDetail, code: input.failureCause?.code ?? errorDetail.code } };
  // Keep the existing broker classifier authoritative for Pending recovery,
  // including a runner that could not register its webhook before construction failed.
  return isSessionSpawnBrokerUnavailable(failureWithTypedCause) ? failureWithTypedCause
    : { type: 'error' as const, errorCode: SPAWN_SESSION_ERROR_CODES.CHILD_EXITED_BEFORE_WEBHOOK,
      errorMessage: message, errorDetail };
}

export function formatChildExitBeforeWebhookMessage(input: Readonly<{
  pid: number;
  reason?: string;
  code: number | null;
  signal: string | null;
  stderrTail?: string | null;
}>): string {
  const stderrTail = sanitizeChildStderrTail(input.stderrTail ?? '', value => value);
  const message = `Child process exited before session webhook (pid=${input.pid}, code=${input.code ?? 'null'}, signal=${input.signal ?? 'null'}${input.reason ? `, reason=${input.reason}` : ''})`;
  return stderrTail ? `${message}; recent stderr: ${stderrTail}` : message;
}
