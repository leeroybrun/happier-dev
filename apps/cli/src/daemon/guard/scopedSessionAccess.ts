import { isDeepStrictEqual } from 'node:util';
import { bindRestrictedSessionSocketSigningPathV1 } from '@happier-dev/protocol/sessions/creation/sessionCreationAuthorizationV1';
import { SESSION_DRAFT_PRESENCE_ROUTE, SessionDraftPresenceResponseSchema } from '@happier-dev/protocol/drafts/sessionDraftsV2';
import type { SessionStopRecordV1 } from '@happier-dev/protocol/machines/guard/sessionGuardStateV1';
import axios from '@/api/client/credentialAxios';
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { configuration } from '@/configuration';
import { createSessionSystemRecordPayloadService } from '@/session/systemRecords/sessionSystemRecordPayloadService';
import { fetchSessionSystemRecord, upsertSessionSystemRecord } from '@/session/transport/http/sessionSystemRecordsHttp';
import { fetchRestrictedSessionAttachDetail, fetchSessionById } from '@/session/transport/http/sessionsHttp';
import { isCustodianTrackedSession, readRetainedTrackedSessionRpcContext, readTrackedSessionRequesterAttribution, runAdmittedTrackedSession,
  type withTrackedSessionRpc } from '../sessionEncryption/withTrackedSessionRpc';
import { readScopedSessionHomeAuthority } from '../spawn/scopedSessionHomeCalls';
import { createGuardSessionStopReceipt } from './sessionStopReceipt';

type GuardAccess = Parameters<typeof withTrackedSessionRpc>[0];

export async function openGuestGuardSession(access: GuardAccess) {
  const { tracked, signal, serverHttpBaseUrl, serverId } = access;
  const sessionId = tracked.happySessionId;
  const accountId = readTrackedSessionRequesterAttribution(tracked)?.accountId;
  const requester = tracked.scopedSessionRequester;
  if (!sessionId || !accountId || isCustodianTrackedSession(access) || !access.isTrackedCurrent()
    || (requester?.start ?? tracked.spawnOptions?.spawnActionContext?.externalActionExecutionAuthorization)
      ?.binding.enrolledWorkflowRunStep) return null;

  const transport = requester?.start
    ? await readSignedTransport(requester)
    : await runAdmittedTrackedSession(access, async admitted => {
      if (!access.requesterBootstrap) return null;
      const { token } = admitted.credentials;
      const crypto = await readRetainedTrackedSessionRpcContext({ tracked, sessionId, token, serverHttpBaseUrl: admitted.serverHttpBaseUrl, signal });
      if (crypto?.mode !== 'plain') return null;
      const attribution = access.requesterBootstrap.attribution;
      return {
        token, crypto, home: admitted.serverHttpBaseUrl, authorize: async (_signal?: AbortSignal) => {
          if (!isDeepStrictEqual(tracked.requesterWorkAttributionV1, attribution)) return null;
          return { Authorization: `Bearer ${token}` };
        },
        readSession: async () => {
          const session = await fetchSessionById({ token, sessionId, reason: 'session-control', signal });
          return session?.encryptionMode === 'plain' ? session : null;
        },
      };
    });
  if (!transport || !access.isTrackedCurrent()) return null;

  const { token, crypto, home, authorize, readSession } = transport;
  return {
    sessionId, accountId, home,
    async readSession() {
      return await runWithServerHttpBaseUrl(home, readSession);
    },
    async readDraft() {
      const headers = await authorize(signal);
      if (!headers || !access.isTrackedCurrent()) return { status: 'unknown' } as const;
      const path = SESSION_DRAFT_PRESENCE_ROUTE.replace(':sessionId', encodeURIComponent(sessionId));
      try {
        const response = await axios.get<unknown>(`${home}${path}`, {
          headers: { ...headers, Authorization: `Bearer ${token}` }, signal,
          timeout: configuration.sessionControlHttpTimeoutMs, maxRedirects: 0,
        });
        return SessionDraftPresenceResponseSchema.parse(response.data).present
          ? { status: 'present' } as const : { status: 'absent' } as const;
      } catch {
        signal?.throwIfAborted();
        return { status: 'unknown' } as const;
      }
    },
    stopReceipt(at: number, onStopped: (record: SessionStopRecordV1) => void) {
      // The exact runner can be gone when its exit owner settles the same record.
      const exitSignal = access.retainedRecordSignal;
      const withRecordTransport = async <T>(effect: (http: {
        token: string; sessionId: string; signal?: AbortSignal; authorizationHeaders: Readonly<Record<string, string>>;
      }) => Promise<T>) => {
        const authorizationHeaders = await authorize(exitSignal);
        if (!authorizationHeaders) throw new Error('guard_stop_receipt_unavailable');
        return await runWithServerHttpBaseUrl(home, () => effect({ token, sessionId, signal: exitSignal, authorizationHeaders }));
      };
      const records = createSessionSystemRecordPayloadService({
        sessionId,
        getStoredContentEncryptionContext: () => crypto,
        fetchSessionSystemRecord: input => withRecordTransport(http => fetchSessionSystemRecord({ ...http, ...input })),
        upsertSessionSystemRecord: async input => {
          await withRecordTransport(http => upsertSessionSystemRecord({ ...http, ...input }));
        },
      });
      return createGuardSessionStopReceipt({ at, withAccess: settle => settle({ records, onStopped }) });
    },
  };

  async function readSignedTransport(requester: NonNullable<typeof tracked.scopedSessionRequester>) {
    if (!sessionId || requester.attribution.accountId !== accountId) return null;
    const token = access.credentials.token;
    const crypto = await readRetainedTrackedSessionRpcContext({ tracked, sessionId, token, serverHttpBaseUrl, signal });
    if (!crypto) return null;
    const signed = await readScopedSessionHomeAuthority({ token, serverId, serverHttpBaseUrl }, requester);
    if (!signed) return null;
    return {
      token, crypto, home: serverHttpBaseUrl,
      authorize: (requestSignal?: AbortSignal) => signed.authority.authorizeRequest({
        method: 'GET', path: bindRestrictedSessionSocketSigningPathV1(sessionId),
      }, requestSignal),
      async readSession() {
        const detail = await fetchRestrictedSessionAttachDetail({
          token, sessionId, reason: 'session-control', signal,
          resolveAuthorizationHeaders: request => signed.authority.authorizeRequest(request, signal),
        });
        return detail?.runtimeAdmitted ? detail.session : null;
      },
    };
  }
}
