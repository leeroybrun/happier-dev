import axios from '@/api/client/credentialAxios';
import { bindSessionAccessActionHttpRequestV1 } from '@happier-dev/protocol/actions/sessionAccessActionFamily';
import { SessionAccessGrantSetActionInputV1Schema } from '@happier-dev/protocol/sessions/access/sessionAccessActionsV1';
import {
  PrepareSessionGrantRecipientRequestV1Schema,
  SessionAccessErrorCodeV1Schema,
  SessionAccessGrantsListResponseV1Schema,
} from '@happier-dev/protocol/sessions/access/sessionAccessOperationsV1';
import { readSessionMetadataMutationFailureCodeV1, updateSessionShareStatementV1, SESSION_METADATA_LAYOUT_VERSION_V1, type SessionMetadataMutationFailureCodeV1, type SessionShareStatementChangeV1 } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import type { SessionAccessErrorCodeV1, SetSessionAccessGrantRequestV1 } from '@happier-dev/protocol';

import { getRandomBytes } from '@/api/encryption';
import { openSessionDataEncryptionKeyForReseal } from '@/api/client/openSessionDataEncryptionKey';
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { fetchSessionById, type RawSessionRecord } from '@/session/transport/http/sessionsHttp';
import type { StoredCredentials } from '@/persistence';
import { configuration } from '@/configuration';
import { logger } from '@/ui/logger';
import type { CliServerFeaturesSnapshot } from '@/features/serverFeaturesClient';
import { sealPreparedSessionGrantRecipientV1, SessionRecipientEnvelopeBindingError } from '@happier-dev/protocol/sessions/access/sessionRecipientEnvelopeBindingV1';
import { runSessionRecipientEnvelopePass } from '@/api/session/sessionCreationInitialAccess';

export class SessionAccessGrantEnvelopeHostError extends Error {
  constructor(
    readonly code: SessionAccessErrorCodeV1
      | SessionMetadataMutationFailureCodeV1
      | 'session_data_key_unavailable'
      | 'session_access_request_failed'
      | 'session_access_stale_scope'
      | 'not_authenticated'
      | 'unsupported_action',
    readonly status?: number,
  ) {
    super(code);
    this.name = 'SessionAccessGrantEnvelopeHostError';
  }
}

function authorizationHeaders(token: string): Readonly<Record<string, string>> {
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

function throwReadFailure(params: Readonly<{
  status: number;
  data: unknown;
  missing: 'session_access_subject_not_found' | 'unsupported_action';
}>): never {
  const record = params.data !== null && typeof params.data === 'object'
    ? params.data as Readonly<Record<string, unknown>>
    : null;
  const named = SessionAccessErrorCodeV1Schema.safeParse(record?.error);
  if (named.success) {
    throw new SessionAccessGrantEnvelopeHostError(named.data, params.status);
  }
  if (params.status === 401 || params.status === 403) {
    throw new SessionAccessGrantEnvelopeHostError('not_authenticated', params.status);
  }
  if (params.status === 404) {
    throw new SessionAccessGrantEnvelopeHostError(params.missing, params.status);
  }
  if (params.status === 405 || params.status === 501) {
    throw new SessionAccessGrantEnvelopeHostError('unsupported_action', params.status);
  }
  throw new SessionAccessGrantEnvelopeHostError('session_access_request_failed', params.status);
}

export async function readSessionAccessGrants(params: Readonly<{
  token: string;
  serverHttpBaseUrl: string;
  sessionId: string;
  recipientAccountId?: string;
  signal?: AbortSignal;
}>) {
  const bound = bindSessionAccessActionHttpRequestV1('session.access.grants.list', {
    sessionId: params.sessionId,
    ...(params.recipientAccountId ? { recipientAccountId: params.recipientAccountId } : {}),
  });
  const response = await axios.post<unknown>(`${params.serverHttpBaseUrl}${bound.path}`, bound.body, {
    headers: authorizationHeaders(params.token), timeout: configuration.sessionControlHttpTimeoutMs,
    ...(params.signal ? { signal: params.signal } : {}), validateStatus: () => true,
  });
  if (response.status !== 200) throwReadFailure({ status: response.status, data: response.data, missing: 'unsupported_action' });
  return SessionAccessGrantsListResponseV1Schema.parse(response.data);
}

/**
 * Updates the share statement on a device holding the key. A new name lands before the grant, so
 * the recipient's wake finds it. Withdrawals run after the grant is gone, so the caller
 * reports a statement failure alongside the acknowledged access change.
 */
export async function updateSessionShareStatement(params: Readonly<{
  token: string;
  credentials: StoredCredentials;
  serverHttpBaseUrl: string;
  serverFeaturesSnapshot?: CliServerFeaturesSnapshot;
  sessionId: string;
  change: SessionShareStatementChangeV1 | 'retainTeams';
  /** The caller's own current read of this Session. */
  session?: RawSessionRecord;
  signal?: AbortSignal;
}>): Promise<void> {
  try {
    const session = params.session ?? await fetchSessionById({
      reason: 'session-control',
      token: params.token,
      serverUrl: params.serverHttpBaseUrl,
      sessionId: params.sessionId,
      ...(params.serverFeaturesSnapshot ? { serverFeaturesSnapshot: params.serverFeaturesSnapshot } : {}),
      ...(params.signal ? { signal: params.signal } : {}),
    });
    if (!session || session.encryptionMode === 'plain') return;
    if (!await openSessionDataEncryptionKeyForReseal({ credential: params.credentials, session })) return;
    let change = params.change;
    if (change === 'retainTeams') {
      const access = await readSessionAccessGrants(params);
      if (access.visibility !== 'complete') throw new SessionAccessGrantEnvelopeHostError('session_access_forbidden');
      change = { kind: 'retainTeams', access };
    }
    const update = change;
    const { updateSessionMetadataWithRetry } = await import('@/session/metadata/updateSessionMetadataWithRetry');
    await runWithServerHttpBaseUrl(params.serverHttpBaseUrl, () => updateSessionMetadataWithRetry({
      token: params.token,
      credentials: params.credentials,
      sessionId: params.sessionId,
      rawSession: session,
      updater: metadata => updateSessionShareStatementV1(metadata, update),
      ...(params.signal ? { currentness: { signal: params.signal } } : {}),
    }));
  } catch (error) {
    if (params.signal?.aborted || axios.isCancel(error) || error instanceof SessionAccessGrantEnvelopeHostError) throw error;
    throw new SessionAccessGrantEnvelopeHostError(readSessionMetadataMutationFailureCodeV1(error));
  }
}

/**
 * Delivers one Session's owed recipient keys from this key holder's own envelope.
 *
 * The Home's audience census is the only worklist, so the history horizon, removal and
 * recipient readiness stay its decisions; a wake carries no recipient. Sealed bytes are
 * all the Home receives. Recipients stay pending unless the key opens this Session's own
 * metadata and that metadata holds a key holder's statement naming a Team; one that names only
 * people releases nothing here. This proves key possession only: the Home still decides who is
 * in that Team.
 */
export async function prepareSessionRecipientEnvelopes(params: Readonly<{
  credentials: StoredCredentials;
  serverHttpBaseUrl: string;
  sessionId: string;
  signal: AbortSignal;
  isScopeCurrent: () => boolean;
}>): Promise<void> {
  const result = await runSessionRecipientEnvelopePass({
    credentials: params.credentials,
    sessionId: params.sessionId,
    state: 'owed',
    token: params.credentials.token,
    serverHttpBaseUrl: params.serverHttpBaseUrl,
    signal: params.signal,
    isScopeCurrent: params.isScopeCurrent,
    resolveSessionKey: async () => {
      const session = await fetchSessionById({
        reason: 'session-control',
        token: params.credentials.token,
        serverUrl: params.serverHttpBaseUrl,
        sessionId: params.sessionId,
        signal: params.signal,
      });
      if (!session) return null;
      const opened = await openSessionDataEncryptionKeyForReseal({ credential: params.credentials, session });
      return opened?.sharedMetadata.teamShareStatementV1?.teamIds.length ? opened : null;
    },
  });
  // A recipient without a signed current key stays owed at the Home; record only the count.
  if (result.skippedCount > 0) {
    logger.debug('[SESSION ACCESS] Owed Session keys left for recipients not ready to receive them', {
      status: result.status, preparedCount: result.preparedCount, skippedCount: result.skippedCount });
  }
}

/**
 * Materializes the private physical half of a key-free direct-grant Action.
 *
 * The Home remains the final authorization/currentness owner. This trusted
 * host only opens material already available to its exact Account credential,
 * verifies the recipient binding, and seals the existing Session DEK. Team,
 * Group, Plain, and recipient-setup paths remain key-free, though every E2EE
 * share first records this holder's share statement; an existing grant
 * is not treated as proof that its recipient-envelope tuple is usable.
 */
export async function materializeSessionAccessGrantEnvelope(params: Readonly<{
  token: string;
  credentials: StoredCredentials | undefined;
  serverHttpBaseUrl: string;
  /** Exact Home feature projection; only an explicit current-access decision may widen detail. */
  serverFeaturesSnapshot?: CliServerFeaturesSnapshot;
  /** Verified identity of the captured Home. */
  serverIdentityId?: string;
  input: unknown;
  isCurrent?: () => boolean | Promise<boolean>;
  signal?: AbortSignal;
}>): Promise<Readonly<{
  input: SetSessionAccessGrantRequestV1;
  retainedEnvelopeFallback: boolean;
  /** Set when only the owner's layout update lets this host seal the key. */
  repairActionId?: 'session.access.layout.update';
}>> {
  const logical = SessionAccessGrantSetActionInputV1Schema.parse(params.input);
  if (logical.subject.kind !== 'account') {
    if (params.credentials?.token === params.token) {
      await updateSessionShareStatement({
        token: params.token,
        credentials: params.credentials,
        serverHttpBaseUrl: params.serverHttpBaseUrl,
        ...(params.serverFeaturesSnapshot ? { serverFeaturesSnapshot: params.serverFeaturesSnapshot } : {}),
        sessionId: logical.sessionId,
        change: { kind: 'add', subject: logical.subject },
        ...(params.signal ? { signal: params.signal } : {}),
      });
    }
    return { input: logical, retainedEnvelopeFallback: false };
  }
  const recipientAccountId = logical.subject.accountId;
  const assertCurrent = async (): Promise<void> => {
    if (params.signal?.aborted) {
      throw new SessionAccessGrantEnvelopeHostError('session_access_stale_scope');
    }
    if (params.isCurrent) {
      let current = false;
      try {
        current = await params.isCurrent();
      } catch {
        current = false;
      }
      if (!current) throw new SessionAccessGrantEnvelopeHostError('session_access_stale_scope');
    }
  };

  await assertCurrent();
  const rawSession = await fetchSessionById({
    reason: 'session-control',
    token: params.token,
    serverUrl: params.serverHttpBaseUrl,
    sessionId: logical.sessionId,
    ...(params.serverFeaturesSnapshot
      ? { serverFeaturesSnapshot: params.serverFeaturesSnapshot }
      : {}),
    ...(params.signal ? { signal: params.signal } : {}),
  });
  await assertCurrent();
  if (!rawSession || rawSession.id !== logical.sessionId) {
    throw new SessionAccessGrantEnvelopeHostError('session_access_session_not_found', 404);
  }
  if (rawSession.encryptionMode === 'plain') {
    return { input: logical, retainedEnvelopeFallback: false };
  }

  if (!params.credentials || params.credentials.token !== params.token) {
    return { input: logical, retainedEnvelopeFallback: true };
  }

  // The Home names this key; only one that opens this Session's metadata is sealed onward.
  const opened = await openSessionDataEncryptionKeyForReseal({ credential: params.credentials, session: rawSession });
  const sessionDataKey = opened?.dataKey;
  if (!sessionDataKey) {
    return rawSession.metadataLayoutVersion === SESSION_METADATA_LAYOUT_VERSION_V1
      ? { input: logical, retainedEnvelopeFallback: true }
      : { input: logical, retainedEnvelopeFallback: true, repairActionId: 'session.access.layout.update' };
  }
  await assertCurrent();
  await updateSessionShareStatement({
    token: params.token, credentials: params.credentials, serverHttpBaseUrl: params.serverHttpBaseUrl,
    sessionId: logical.sessionId, change: { kind: 'add', subject: logical.subject }, session: rawSession,
    ...(params.signal ? { signal: params.signal } : {}),
  });
  await assertCurrent();

  const requestConfig = {
    headers: authorizationHeaders(params.token),
    timeout: configuration.sessionControlHttpTimeoutMs,
    ...(params.signal ? { signal: params.signal } : {}),
    validateStatus: () => true,
  };
  const body = PrepareSessionGrantRecipientRequestV1Schema.parse({
    sessionId: logical.sessionId, recipientAccountId, prepareRecipientEnvelope: true,
  });
  const response = await axios.post<unknown>(
    `${params.serverHttpBaseUrl}/v2/sessions/access-grants/list`, body, requestConfig,
  );
  await assertCurrent();
  if (response.status !== 200) {
    throwReadFailure({ status: response.status, data: response.data, missing: 'unsupported_action' });
  }
  try {
    const accountEnvelopeInput = await sealPreparedSessionGrantRecipientV1({
      prepared: response.data, accountId: recipientAccountId, homeId: params.serverIdentityId,
      dataKey: sessionDataKey, randomBytes: getRandomBytes,
    });
    await assertCurrent();
    return { input: accountEnvelopeInput ? { ...logical, accountEnvelopeInput } : logical, retainedEnvelopeFallback: false };
  } catch (error) {
    if (error instanceof SessionRecipientEnvelopeBindingError) throw new SessionAccessGrantEnvelopeHostError(error.code);
    throw error;
  }
}
