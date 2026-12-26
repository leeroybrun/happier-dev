import { isDeepStrictEqual } from 'node:util';
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { updateSessionMetadataForTarget } from '@/session/services/updateSessionMetadataForTarget';
import { logger } from '@/ui/logger';
import { SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { readSessionMemoryCeilingOverride, SessionGuardNoticeResponseV1Schema, type SessionGuardNoticeStateV1 } from '@happier-dev/protocol/machines/guard/sessionGuardStateV1';
import type { TrackedSession } from '../types';
import type { ResolveRequesterSessionRuntimeContext, ReleaseRequesterSessionRuntimeContext } from '../sessionEncryption/requesterSessionCredentials';
import { isCustodianTrackedSession, withTrackedSessionRpc } from '../sessionEncryption/withTrackedSessionRpc';
import { createGuardSessionStopReceipt } from './sessionStopReceipt';
import { readAccountIdFromToken } from '@/cloud/decodeJwtPayload';
import type { SessionStopRecordV1 } from '@happier-dev/protocol/machines/guard/sessionGuardStateV1';

type GuardAccess = Parameters<typeof withTrackedSessionRpc>[0];

/** Guard operations borrow requester custody only for their actual transport operation. */
export function createGuardSessionAccess(input: Readonly<{
  readAccess(): Omit<GuardAccess, 'tracked' | 'requesterBootstrap' | 'isTrackedCurrent' | 'signal' | 'timeoutMs'>;
  resolveRequesterSessionRuntimeContext: ResolveRequesterSessionRuntimeContext;
  releaseRequesterSessionRuntimeContext: ReleaseRequesterSessionRuntimeContext;
  isTrackedCurrent(tracked: TrackedSession): boolean;
  onStopped?(input: Readonly<{ record: SessionStopRecordV1; sessionId: string;
    accountId: string | null; serverHttpBaseUrl: string }>): void;
}>) {
  const withAccess = async <T>(tracked: TrackedSession,
    operation: (access: GuardAccess) => Promise<T>, signal?: AbortSignal): Promise<T> => {
    const requester = tracked.happySessionId
      ? await input.resolveRequesterSessionRuntimeContext(tracked.happySessionId, tracked.requesterWorkAttributionV1) : null;
    try {
      return await operation({ ...input.readAccess(), tracked,
        ...(requester ? { requesterBootstrap: requester.bootstrap } : {}),
        isTrackedCurrent: () => input.isTrackedCurrent(tracked), ...(signal ? { signal } : {}) });
    } finally {
      if (requester) {
        try {
          await input.releaseRequesterSessionRuntimeContext(requester);
        } catch {
          logger.warn('[DAEMON GUARD] Requester retirement incomplete');
        }
      }
    }
  };
  const withEligibilityAccess = async <T>(tracked: TrackedSession,
    operation: (access: GuardAccess) => Promise<T>, signal?: AbortSignal): Promise<T> => {
    const base = { ...input.readAccess(), tracked, isTrackedCurrent: () => input.isTrackedCurrent(tracked), signal };
    if (isCustodianTrackedSession(base)) return await withAccess(tracked, operation, signal);
    const held = tracked.scopedSessionRequester?.start ? undefined : tracked.requesterSessionRuntimeContext?.bootstrap;
    return await operation({ ...base, ...(held ? { requesterBootstrap: held } : {}) });
  };
  const sendNotice = async (tracked: TrackedSession, state: SessionGuardNoticeStateV1, signal?: AbortSignal) => {
    if (state.kind === 'clear') await tracked.guardStopReceipt?.settle('cancelled');
    const response = await withEligibilityAccess(tracked, async guardAccess => {
      if (!isCustodianTrackedSession(guardAccess)) {
        if (state.kind === 'clear') return { ok: true };
        if (state.kind !== 'stopped' || state.rule !== 'idle_sessions') return { ok: false };
        const { openGuestGuardSession } = await import('./scopedSessionAccess');
        const guest = await openGuestGuardSession(guardAccess);
        if (!guest) return { ok: false };
        const { sessionId, accountId, home: serverHttpBaseUrl } = guest;
        const { publishLocalIdleSessionStopNotice } = await import('@/session/transport/rpc/localSessionRpcChannel');
        tracked.guardStopReceipt = guest.stopReceipt(state.at, record => input.onStopped?.({ record, sessionId, accountId, serverHttpBaseUrl }));
        return { ok: await publishLocalIdleSessionStopNotice({
          notice: { sessionId, state }, expectedHostPid: tracked.sessionRunnerPid ?? tracked.pid, signal: guardAccess.signal,
        }) };
      }
      return await withTrackedSessionRpc({ ...guardAccess, timeoutMs: null }, async (callRpc, access) => {
        if (state.kind === 'stopped') {
          const receiptAccess = (recordAccess: typeof access) => ({
            records: recordAccess.systemRecords,
            onStopped: (record: SessionStopRecordV1) => input.onStopped?.({ record, sessionId: recordAccess.sessionId,
              accountId: readAccountIdFromToken(recordAccess.credentials.token), serverHttpBaseUrl: recordAccess.serverHttpBaseUrl }),
            onSettled: async (record: SessionStopRecordV1) => {
              const written = await runWithServerHttpBaseUrl(recordAccess.serverHttpBaseUrl, () => updateSessionMetadataForTarget({
                credentials: recordAccess.credentials, idOrPrefix: recordAccess.sessionId, expectedSessionId: recordAccess.sessionId,
                currentness: { verifyCurrent: recordAccess.isRecordCurrent },
                updater: metadata => {
                  const current = metadata.sessionGuardStateV1;
                  if (!current || typeof current !== 'object' || !('at' in current) || current.at !== record.at
                    || !('kind' in current) || current.kind !== 'requested') return metadata;
                  if (record.status === 'stopped') return { ...metadata, sessionGuardStateV1: { ...current, kind: 'stopped' } };
                  const { sessionGuardStateV1: _previous, ...rest } = metadata;
                  const ceilingBytes = readSessionMemoryCeilingOverride(metadata);
                  return ceilingBytes === undefined ? rest : { ...rest, sessionGuardStateV1: { v: 1, kind: 'configured', ceilingBytes } };
                },
              }));
              if (!written.ok) throw new Error('guard_stop_metadata_settlement_unavailable');
            },
          });
          // A lost acknowledgement can still leave a durable intent. Attach its address before sending.
          tracked.guardStopReceipt = createGuardSessionStopReceipt({
            at: state.at,
            withAccess: async settle => {
              const admittedRequester = guardAccess.requesterBootstrap;
              const retainedRequester = tracked.requesterSessionRuntimeContext?.bootstrap;
              if (!admittedRequester || !retainedRequester || retainedRequester === admittedRequester) {
                await settle(receiptAccess(access));
                return;
              }
              // The PID's exit custody still holds its requester before resource retirement. Recovery may
              // have replaced the notice's borrower, so consume the held borrower for this same receipt.
              if (!isDeepStrictEqual(retainedRequester.attribution, admittedRequester.attribution)
                || retainedRequester.getBoundSessionId() !== access.sessionId
                || retainedRequester.serverHttpBaseUrl !== access.serverHttpBaseUrl) {
                throw new Error('requester_session_not_current');
              }
              const { signal: _noticeSignal, retainedRecordSignal, ...retainedAccess } = guardAccess;
              const settled = await withTrackedSessionRpc({
                ...retainedAccess, requesterBootstrap: retainedRequester,
                ...(retainedRecordSignal ? { signal: retainedRecordSignal } : {}),
              }, async (_callRpc, currentAccess) => {
                await settle(receiptAccess(currentAccess));
                return true;
              });
              if (settled !== true) throw new Error('requester_session_not_current');
            },
          });
        }
        return await callRpc(SESSION_RPC_METHODS.SESSION_GUARD_NOTICE, { sessionId: tracked.happySessionId, state });
      });
    }, signal ?? input.readAccess().retainedRecordSignal);
    const result = SessionGuardNoticeResponseV1Schema.safeParse(response);
    return result.success && result.data.ok;
  };
  return { withAccess, withEligibilityAccess, sendNotice };
}
