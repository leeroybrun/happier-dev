import { SessionTeamCredentialBindingRejectionV1Schema, type SessionTeamCredentialBindingRejectionV1 } from '@happier-dev/protocol/teams/credentials/sessionBindingV1';
import { SessionInitialAccessEnvelopeHostError, materializeSessionInitialAccessCreateFields as materializeSessionInitialAccessCreateFieldsV1 } from '@happier-dev/protocol/sessions/access/sessionInitialAccessCreateV1';
export { SessionInitialAccessEnvelopeHostError, addSessionInitialAccessShareStatement } from '@happier-dev/protocol/sessions/access/sessionInitialAccessCreateV1';
import { readActionCredentialScopeDeniedHttpFailureV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { ENCRYPTED_DATA_KEY_V1_BYTES } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeFormatV1';
import { PatchSessionDataKeyEnvelopesResultV1Schema, PatchSessionDataKeyEnvelopesV1Schema, SessionDataKeyEnvelopePageV1Schema } from '@happier-dev/protocol/sessions/encryption/sessionDataKeyEnvelopes';
import { SessionInitialAccessDraftV1Schema } from '@happier-dev/protocol/sessions/access/sessionInitialAccessDraftV1';
import { PREPARE_INITIAL_SESSION_GRANT_RECIPIENT_PATH_V1, SessionAccessErrorCodeV1Schema } from '@happier-dev/protocol/sessions/access/sessionAccessOperationsV1';
import { fetchServerFeaturesSnapshot, readServerIdentityIdFromFeaturesSnapshot } from '@/features/serverFeaturesClient';
import { shareStatementAdmitsAudienceAccountV1 } from '@happier-dev/protocol/teams/shareStatementV1';
import { sealSessionDataKeyEnvelopeItemV1 } from '@happier-dev/protocol/sessions/encryption/prepareSessionDataKeyEnvelopeItemV1';
import { runSessionDataKeyPreparationPass } from '@happier-dev/protocol/sessions/encryption/sessionDataKeyPreparationPass';
import type { PatchSessionDataKeyEnvelopesV1, SessionDataKeyEnvelopeItemV1, SessionDataKeyPreparationPassResult, OperationUpdateRequiredV1, SessionAccessErrorCodeV1, SessionInitialAccessDraftV1, SessionInitialAccessMaterializedV1 } from '@happier-dev/protocol';
import { OperationUpdateRequiredV1Schema } from '@happier-dev/protocol/compat/operationUpdateRequiredV1';
import { SessionSpawnNewInputV2Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2';
import axios from '@/api/client/credentialAxios';
import { setImmediate } from 'node:timers/promises';

import { getRandomBytes } from '@/api/encryption';
import { readOwnAccountXWingPublicKey } from '@/api/encryption/resourceDataKey';
import { readAccountIdFromToken } from '@/cloud/decodeJwtPayload';
import { openSessionDataEncryptionKeyForReseal } from '@/api/client/openSessionDataEncryptionKey';
import type { StoredCredentials } from '@/persistence';
import { configuration } from '@/configuration';
import { resolveCliFeatureDecision } from '@/features/featureDecisionService';
import type { CliServerFeaturesSnapshot } from '@/features/serverFeaturesClient';

/**
 * Collective grants commit with the row. The physical creator then prepares
 * their authorized audience using the returned row's opened standalone key,
 * never a new proposed key on create-or-rejoin. The Home names that key, so it
 * is sealed only when it opens the returned row's shared metadata. Plain
 * Sessions need no work.
 */
export async function prepareSessionInitialAccessDataKeyEnvelopes(params: Readonly<{
  fields: Readonly<{ initialAccess?: SessionInitialAccessDraftV1; primaryTeamId?: string | null }>;
  sessionId: string;
  sessionEncryptionMode: 'plain' | 'e2ee';
  credentials: StoredCredentials;
  /** The create-or-load response row. */
  session: Parameters<typeof openSessionDataEncryptionKeyForReseal>[0]['session'];
  token: string;
  serverHttpBaseUrl: string;
  signal?: AbortSignal;
  isScopeCurrent?: () => boolean;
}>): Promise<SessionDataKeyPreparationPassResult | undefined> {
  const collective = params.fields.initialAccess?.grants.some(grant => grant.subject.kind !== 'account')
    || Boolean(params.fields.primaryTeamId);
  if (!collective || params.sessionEncryptionMode === 'plain') return;
  params.signal?.throwIfAborted();
  const opened = await openSessionDataEncryptionKeyForReseal({ credential: params.credentials, session: params.session });
  if (opened?.dataKey.byteLength !== ENCRYPTED_DATA_KEY_V1_BYTES) {
    throw new SessionInitialAccessEnvelopeHostError('session_data_key_unavailable');
  }
  const result = await runSessionRecipientEnvelopePass({
    sessionId: params.sessionId, credentials: params.credentials, token: params.token, serverHttpBaseUrl: params.serverHttpBaseUrl,
    ...(params.signal ? { signal: params.signal } : {}),
    ...(params.isScopeCurrent ? { isScopeCurrent: params.isScopeCurrent } : {}),
    resolveSessionKey: () => opened,
  });
  if (result.status === 'scope_changed') throw new SessionInitialAccessEnvelopeHostError('session_access_request_failed');
  return result;
}

type ServedSessionKey = NonNullable<Awaited<ReturnType<typeof openSessionDataEncryptionKeyForReseal>>>;

/**
 * The CLI's one page → seal → commit pass over a Session's Home-owned audience.
 * The Home decides who is owed; the key is read only once a page holds real work. The Session's
 * own share statement decides who may receive it.
 */
export async function runSessionRecipientEnvelopePass(params: Readonly<{
  sessionId: string;
  credentials: StoredCredentials;
  resolveSessionKey: () => ServedSessionKey | null | Promise<ServedSessionKey | null>;
  state?: 'owed';
  token: string;
  serverHttpBaseUrl: string;
  signal?: AbortSignal;
  isScopeCurrent?: () => boolean;
}>): Promise<SessionDataKeyPreparationPassResult> {
  const url = `${params.serverHttpBaseUrl}/v2/sessions/${encodeURIComponent(params.sessionId)}/data-key/envelopes`;
  const accountId = readAccountIdFromToken(params.credentials.token);
  const actor = accountId ? { accountId, readXWingPublicKey: () => readOwnAccountXWingPublicKey(params.credentials) } : null;
  let openedKey: Promise<ServedSessionKey | null> | null = null;
  let home: Promise<string | null | undefined> | undefined;
  const options = {
    headers: { Authorization: `Bearer ${params.token}`, 'Content-Type': 'application/json' },
    timeout: configuration.sessionControlHttpTimeoutMs,
    ...(params.signal ? { signal: params.signal } : {}),
    validateStatus: () => true,
  };
  const assertResponse = (status: number, payload: unknown) => {
    const scopeDenial = readActionCredentialScopeDeniedHttpFailureV1(status, payload);
    if (scopeDenial) throw new SessionInitialAccessEnvelopeHostError(scopeDenial.errorCode, status);
    if (status === 401 || status === 403) throw new SessionInitialAccessEnvelopeHostError('not_authenticated', status);
    if (status !== 200) throw new SessionInitialAccessEnvelopeHostError('session_access_request_failed', status);
  };
  const result = await runSessionDataKeyPreparationPass<SessionDataKeyEnvelopeItemV1, PatchSessionDataKeyEnvelopesV1['entries'][number]>({
    fetchPage: async cursor => {
      const response = await axios.get<unknown>(url, { ...options,
        params: { state: params.state ?? 'action_required', ...(cursor ? { cursor } : {}) } });
      assertResponse(response.status, response.data);
      const page = SessionDataKeyEnvelopePageV1Schema.parse(response.data);
      return page.status === 'not_required' ? { items: [], nextCursor: null } : page;
    },
    itemKey: item => item.recipientAccountId,
    prepareEntries: async items => {
      const key = await (openedKey ??= Promise.resolve(params.resolveSessionKey()));
      if (!key) return { entries: [], failedItemKeys: items.map(item => item.recipientAccountId) };
      const homeId = items.some(item => item.currentRecipient)
        ? await (home ??= fetchServerFeaturesSnapshot({ serverUrl: params.serverHttpBaseUrl, signal: params.signal })
          .then(readServerIdentityIdFromFeaturesSnapshot)) : undefined;
      const entries: Array<PatchSessionDataKeyEnvelopesV1['entries'][number]> = [];
      const failedItemKeys: string[] = [];
      for (const item of items) {
        params.signal?.throwIfAborted();
        if (params.isScopeCurrent?.() === false) break;
        if (!shareStatementAdmitsAudienceAccountV1(key.sharedMetadata.teamShareStatementV1, item.recipientAccountId)) {
          failedItemKeys.push(item.recipientAccountId);
          continue;
        }
        const prepared = await sealSessionDataKeyEnvelopeItemV1({
          item, sessionDataKey: key.dataKey, actor, homeId: homeId ?? undefined, randomBytes: getRandomBytes,
        });
        if (prepared.kind === 'prepared') entries.push(prepared.entry);
        else failedItemKeys.push(item.recipientAccountId);
        // The daemon stays steerable during fan-out; paging is not a crypto slice.
        await setImmediate();
      }
      return { entries, failedItemKeys };
    },
    commitEntries: async entries => {
      const response = await axios.patch<unknown>(url, PatchSessionDataKeyEnvelopesV1Schema.parse({ entries }), options);
      assertResponse(response.status, response.data);
      return PatchSessionDataKeyEnvelopesResultV1Schema.parse(response.data).appliedCount;
    },
    settleOnEmptyFirstPage: params.state === 'owed',
    isScopeCurrent: () => !params.signal?.aborted && (params.isScopeCurrent?.() ?? true),
  });
  params.signal?.throwIfAborted();
  return result;
}

/**
 * A genuinely older component: the target daemon cannot carry initial access,
 * or the Home cannot project recipient readiness. Session sharing being off on
 * this Home is not this error; it is the typed `SessionInitialAccessServerError`
 * `session_access_sharing_unavailable`.
 */
export class SessionInitialAccessUpdateRequiredError extends Error implements OperationUpdateRequiredV1 {
  readonly kind = 'update_required' as const;
  readonly code = 'update_required' as const;
  readonly operation = 'session.spawn_new' as const;
  readonly reason = 'session_initial_access_update_required' as const;
  readonly retryable = false;
  readonly details: OperationUpdateRequiredV1;

  constructor(readonly component: OperationUpdateRequiredV1['component'] = 'server') {
    super('Session initial access requires updated collaboration support');
    this.name = 'SessionInitialAccessUpdateRequiredError';
    this.details = { kind: this.kind, operation: this.operation, reason: this.reason, component };
  }
}

/**
 * Operation-scoped downgrade for a credential-bound create against a Home
 * without the Team-credential feature. The server creates no Session with a
 * lost binding; the caller refuses only this operation and keeps ordinary
 * Session/Home/Provider flows usable. Never strips the binding and retries
 * as a private Session.
 */
export class SessionTeamCredentialBindingUpdateRequiredError extends Error implements OperationUpdateRequiredV1 {
  readonly kind = 'update_required' as const;
  readonly code = 'update_required' as const;
  readonly operation = 'session.spawn_new' as const;
  readonly reason = 'session_team_credential_binding_update_required' as const;
  readonly retryable = false;
  readonly details: OperationUpdateRequiredV1;

  constructor(readonly component: OperationUpdateRequiredV1['component'] = 'server') {
    super('Session Team-credential binding requires updated Team credential support');
    this.name = 'SessionTeamCredentialBindingUpdateRequiredError';
    this.details = { kind: this.kind, operation: this.operation, reason: this.reason, component };
  }
}

/**
 * A strict access rejection returned by the atomic Session-create boundary, or
 * the same answer read from the Home's own `sharing.session` decision before POST.
 */
export class SessionInitialAccessServerError extends Error {
  readonly retryable = false;

  constructor(
    readonly code: SessionAccessErrorCodeV1,
    readonly status: number,
  ) {
    super(code);
    this.name = 'SessionInitialAccessServerError';
  }
}

/** Both HTTP creators preserve authority as top-level fresh-create fields. */
export function buildSessionInitialAccessCreateFields(
  input: Readonly<{ initialAccess?: SessionInitialAccessDraftV1; primaryTeamId?: string | null }>,
  serverSnapshot: CliServerFeaturesSnapshot,
): Readonly<{ initialAccess?: SessionInitialAccessDraftV1; primaryTeamId?: string | null }> {
  const initialAccess = input.initialAccess === undefined
    ? undefined
    : SessionInitialAccessDraftV1Schema.parse(input.initialAccess);
  const primaryTeamId = SessionSpawnNewInputV2Schema.shape.primaryTeamId.parse(input.primaryTeamId);
  if (initialAccess === undefined && primaryTeamId === undefined) return {};
  const decision = resolveCliFeatureDecision({
    featureId: 'sharing.session',
    serverSnapshot,
  });
  // The Home's decision is the same one its atomic create enforces, so the
  // refusal is that create's typed answer rather than an update requirement.
  if (decision.state !== 'enabled') {
    throw new SessionInitialAccessServerError('session_access_sharing_unavailable', 409);
  }
  return {
    ...(initialAccess !== undefined ? { initialAccess } : {}),
    ...(primaryTeamId !== undefined ? { primaryTeamId } : {}),
  };
}

/**
 * Adds direct-recipient envelopes only to the private physical create body.
 * The authoring draft remains key-free; collective/Plain grants bypass crypto,
 * and canonical setup-pending readiness remains a valid pending grant.
 */
export async function materializeSessionInitialAccessCreateFields(params: Readonly<{
  fields: Readonly<{ initialAccess?: SessionInitialAccessDraftV1; primaryTeamId?: string | null }>;
  sessionEncryptionMode: 'e2ee' | 'plain';
  sessionDataKey: Uint8Array | null;
  recipientHomeId?: string | null;
  token: string;
  serverHttpBaseUrl: string;
  signal?: AbortSignal;
}>): Promise<Readonly<{ initialAccess?: SessionInitialAccessMaterializedV1; primaryTeamId?: string | null }>> {
  const readRecipient = async (accountId: string): Promise<unknown> => {
    const response = await axios.post<unknown>(`${params.serverHttpBaseUrl}${PREPARE_INITIAL_SESSION_GRANT_RECIPIENT_PATH_V1}`, {
      recipientAccountId: accountId, primaryTeamId: params.fields.primaryTeamId,
    }, {
      headers: { Authorization: `Bearer ${params.token}`, 'Content-Type': 'application/json' },
      timeout: configuration.sessionControlHttpTimeoutMs,
      signal: params.signal,
      validateStatus: () => true,
    });
    params.signal?.throwIfAborted();
    if (response.status === 200) return response.data;
    const scopeDenial = readActionCredentialScopeDeniedHttpFailureV1(response.status, response.data);
    if (scopeDenial) throw new SessionInitialAccessEnvelopeHostError(scopeDenial.errorCode, response.status);
    const rejection = readSessionInitialAccessServerError(response.data, response.status);
    if (rejection) throw rejection;
    if (response.status === 404) throw new SessionInitialAccessUpdateRequiredError('server');
    if (response.status === 401 || response.status === 403) throw new SessionInitialAccessEnvelopeHostError('not_authenticated', response.status);
    throw new SessionInitialAccessEnvelopeHostError('session_access_request_failed', response.status);
  };
  return materializeSessionInitialAccessCreateFieldsV1({ ...params, randomBytes: getRandomBytes,
    homeId: params.recipientHomeId, readRecipient });
}

/**
 * Maps only the canonical Team-credential binding refusal to a typed
 * no-effect downgrade. Every other transport failure remains indeterminate
 * rather than a false "nothing happened"; unrelated Session operations stay
 * usable and no Session is created with a stripped binding.
 */
export function readSessionTeamCredentialBindingUpdateRequiredError(body: unknown): SessionTeamCredentialBindingUpdateRequiredError | null {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return null;
  const { error, ...details } = body as Record<string, unknown>;
  if (error !== 'update_required') return null;
  const parsed = OperationUpdateRequiredV1Schema.safeParse(details);
  if (
    !parsed.success
    || parsed.data.operation !== 'session.spawn_new'
    || parsed.data.reason !== 'session_team_credential_binding_update_required'
    || parsed.data.component !== 'server'
  ) return null;
  return new SessionTeamCredentialBindingUpdateRequiredError(parsed.data.component);
}

/** The existing Session-birth HTTP route returns the bare, closed Team policy reason. */
export class SessionTeamCredentialBindingRejectedError extends Error {
  readonly code = 'session_team_credential_binding_rejected' as const;

  constructor(readonly reason: SessionTeamCredentialBindingRejectionV1) {
    super('Team credential binding refused during Session creation');
  }
}

export function readSessionTeamCredentialBindingRejectedError(
  body: unknown,
  status: number,
): SessionTeamCredentialBindingRejectedError | null {
  if (status !== 400 && status !== 403 && status !== 409 && status !== 503) return null;
  if (!body || typeof body !== 'object' || !('error' in body) || Object.keys(body).length !== 1) return null;
  const parsed = SessionTeamCredentialBindingRejectionV1Schema.safeParse(body.error);
  return parsed.success ? new SessionTeamCredentialBindingRejectedError(parsed.data) : null;
}

/** Preserve only the protocol-owned, secret-free Session access error code. */
export function readSessionInitialAccessServerError(
  body: unknown,
  status: number,
): SessionInitialAccessServerError | null {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return null;
  const parsed = SessionAccessErrorCodeV1Schema.safeParse(
    (body as Readonly<Record<string, unknown>>).error,
  );
  return parsed.success ? new SessionInitialAccessServerError(parsed.data, status) : null;
}
