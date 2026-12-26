import {
  refuseActionOnSessionWithoutRequesterSignInV1,
  SESSION_WITHOUT_REQUESTER_SIGN_IN_MESSAGE_V1,
  SESSION_WITHOUT_REQUESTER_SIGN_IN_REASON_V1,
} from '@happier-dev/protocol/auth/restrictedMachineCredentialScope';
import { SESSION_OPEN_REQUEST_V1 } from '@happier-dev/protocol/sessions/pending/sessionOpenRequestV1';

import { isRetryableHomeOperationError } from '@/api/client/retryHomeOperation';
import { enqueuePendingQueueV2MessageViaHttp, readPendingQueueV2DeliveryEntryByLocalIdFromServer } from '@/api/session/pendingQueueV2Transport';
import type { InactiveSessionResumeResult } from '@/session/services/requestInactiveSessionResume';
import { sealSessionStoredContent, type SessionStoredContentCryptoContext } from '@/session/transport/encryption/sessionStoredContentCodec';
import { fetchSessionById } from '@/session/transport/http/sessionsHttp';

/** Resume for a Session that runs on someone else's computer: the request waits at the Home, as a message to it would. */
export async function enqueueSessionOpenRequest(params: Readonly<{
  crypto: SessionStoredContentCryptoContext;
  token: string;
  sessionId: string;
  localId: string;
  executionAuthority: NonNullable<Parameters<typeof enqueuePendingQueueV2MessageViaHttp>[0]['executionAuthority']>;
  signal?: AbortSignal;
}>): Promise<void> {
  const { crypto, token, sessionId, localId, executionAuthority, signal } = params;
  // The same request sent twice carries the same bytes, so the Home recognizes it.
  const content = sealSessionStoredContent({ ...crypto, payload: SESSION_OPEN_REQUEST_V1, idempotencyKey: `session-input:v1:${sessionId}:${localId}` });
  await enqueuePendingQueueV2MessageViaHttp({ token, sessionId, executionAuthority, ...(signal ? { signal } : {}),
    body: { localId, ...(content.t === 'encrypted' ? { ciphertext: content.c } : { content }), messageRole: 'user',
      requestedAction: { v: 1, kind: 'enqueue' }, resumeWhenAvailable: true } });
}

/**
 * Waits for the start such a request asked for. The Session's host takes the request once it is up, and the Home records
 * a refused start. If the target goes offline, the caller gets that outcome while Home keeps the pending request.
 * A Home that is briefly out of reach is read again after the reconnect, or with the Session's next change.
 */
export async function waitForRequestedSessionStart(params: Readonly<{
  token: string; sessionId: string; localId: string; machineId: string; describeOffline: () => Promise<string | null>; signal?: AbortSignal;
}>): Promise<InactiveSessionResumeResult> {
  const { openSessionEventSource } = await import('@/session/transport/socket/sessionSocketAgentState');
  const events = openSessionEventSource({ token: params.token, sessionId: params.sessionId, scope: 'user', watch: {
    messages: false,
    ephemerals: event => event.type === 'activity' && event.id === params.sessionId
      || event.type === 'machine-activity' && event.id === params.machineId && !event.active,
  } });
  try {
    for (;;) {
      params.signal?.throwIfAborted();
      const revision = events.currentRevision();
      const read = await (async () => {
        const request = await readPendingQueueV2DeliveryEntryByLocalIdFromServer(params);
        return { request, session: await fetchSessionById({ ...params, reason: 'session-action' }) };
      })().catch((error: unknown) => {
        params.signal?.throwIfAborted();
        if (!isRetryableHomeOperationError(error)) throw error;
        return null;
      });
      if (read) {
        const { request, session } = read;
        if (!session) return { ok: false, code: 'session_not_found', message: 'Session not found' };
        const start = session.pendingActivationAuthorization;
        if (start?.status === 'failed' && start.requestId === params.localId) {
          const failure = session.pendingActivationFailureDetails;
          return { ok: false, code: 'resume_failed', message: 'The computer of this Session could not start it',
            ...(failure ? { details: failure } : {}),
            ...(failure?.spawnErrorCode ? { spawnErrorCode: failure.spawnErrorCode } : {}),
            ...(failure?.runtimeReason ? { runtimeFailureReason: failure.runtimeReason } : {}) };
        }
        if (request === null || request.status === 'discarded') {
          return session.active === true ? { ok: true }
            : { ok: false, code: 'cancelled', message: 'The start of this Session was cancelled' };
        }
        if (request.status === 'queued' && request.activationHoldReason === SESSION_WITHOUT_REQUESTER_SIGN_IN_REASON_V1) {
          const refusal = refuseActionOnSessionWithoutRequesterSignInV1();
          return { ok: false, code: refusal.errorCode, message: SESSION_WITHOUT_REQUESTER_SIGN_IN_MESSAGE_V1,
            failureCause: refusal.failureCause };
        }
        const offline = await params.describeOffline();
        params.signal?.throwIfAborted();
        if (offline) return { ok: false, code: 'machine_offline', message: offline };
      }
      await events.waitForChange(revision, { deadlineMs: null, ...(params.signal ? { signal: params.signal } : {}) });
    }
  } finally {
    await events.close();
  }
}
