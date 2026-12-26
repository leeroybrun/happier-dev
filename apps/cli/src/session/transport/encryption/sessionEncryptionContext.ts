import { admitReportedSessionMode } from '@happier-dev/sync-client/account/accountEncryptionCurrentnessObservation';
import { deriveSessionMutationEqualityTagV1, SESSION_INPUT_EQUALITY_HKDF_LABEL_V1 } from '@happier-dev/protocol/sessions/mutations/sessionMutationEqualityV1';
import { ENCRYPTED_DATA_KEY_V1_BYTES } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeFormatV1';
import { PairingContentRelinkRequiredError } from '@happier-dev/protocol/crypto/pairingProvisioning';
import { openAdmittedSessionOwnerMetadataEnvelopeV1 } from '@happier-dev/protocol/sessions/metadata/sessionMetadataEnvelopesV1';
import type { RecoverySelectedResealHistory } from '@happier-dev/protocol/auth/recoveryHistoryV1';
import { projectSessionOwnerCompatibilityViewV1, resolveSessionOwnerMetadataModeV1, SESSION_METADATA_LAYOUT_VERSION_V1, SessionSharedMetadataV1Schema, StoredSessionOwnerMetadataEnvelopeV1Schema, type SessionOwnerMetadataEnvelopeV1, type SessionSharedMetadataV1 } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import type { V2SessionRecord } from '@happier-dev/protocol/sessions/control/contract';
import { readSessionAccessProjectionRoleV1 } from '@happier-dev/protocol/sessions/access/sessionEffectiveAccessV1';
import { resolveUnavailableSessionEnvelopeCause } from '@happier-dev/protocol/sessions/awareness/availability';
import { serializeSessionInputRequestEqualityIntentV1 } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import type { PendingRequestedActionV1, AccountRecipientEnvelopeReadiness, SessionContentAvailabilityInputV1, SessionOwnerMetadataV1 } from '@happier-dev/protocol';
import type { StoredCredentials } from '../../../persistence';
import type { SessionMessageContent } from '../../../api/types';
import {
  decodeBase64,
  decrypt,
  decryptResult,
  encodeBase64,
  encrypt,
} from '../../../api/encryption';
import { openHeldWorkflowStepSessionKey, openServedSessionDataEncryptionKey, openSessionDataEncryptionKey, readProtectedSessionDataKeyScope, type AdmittedSessionDataKey, type SessionKeyCustody } from '../../../api/client/openSessionDataEncryptionKey';
import { assertAccountContentKeysAvailable, type ResourceDataKeyHistory } from '../../../api/encryption/resourceDataKey';
import { tryParseJsonRecord } from '../../../utils/tryParseJsonRecord';
import { resolveSessionOwnerContentReadScope, withSessionOwnerContentMaterial } from '../../metadata/sessionOwnerContentMaterial';
import {
  readSessionMetadataLayoutVersion,
  tryReadSessionMetadataRecordForLayout,
} from '../../metadata/sessionMetadataLayout';
import {
  decryptSessionPayload,
  encryptSessionPayload,
  encryptSessionMessagePayload,
  openSessionStoredContent,
  sealSessionStoredContent,
  sealSessionMessageContent,
  SessionStoredContentError,
  type SessionEncryptionContext,
  type SessionStoredContentCryptoContext,
  type SessionStoredContentEncryptionMode,
} from './sessionStoredContentCodec';

export {
  decryptSessionPayload,
  encryptSessionPayload,
  encryptSessionMessagePayload,
  openSessionStoredContent,
  sealSessionStoredContent,
  sealSessionMessageContent,
  SessionStoredContentError,
};
export type {
  SessionEncryptionContext,
  SessionStoredContentCryptoContext,
  SessionStoredContentEncryptionMode,
};

type AccountEncryptionMode = 'e2ee' | 'plain';

// The transcript-facing name remains an alias of the one stored-content error
// owner while its callers migrate independently.
export { SessionStoredContentError as SessionMessageContentError };

/** Opens an already parsed envelope only under its established Session mode. */
export function openSessionMessageContent(
  params: SessionStoredContentCryptoContext & Readonly<{ content: SessionMessageContent }>,
): unknown {
  return openSessionStoredContent(params);
}

export type SessionTransportEncryptionMaterial =
  | Readonly<{ mode: 'plain' }>
  | Readonly<{ mode: 'e2ee'; dataEncryptionKey: Uint8Array }>;

export type ResolveSessionTransportContextFromMaterialResult =
  | (Readonly<{ ok: true }> & SessionStoredContentCryptoContext)
  | Readonly<{ ok: false; code: 'encryption_material_unavailable' }>;

type SessionEncryptionContextSource = Readonly<{
  id?: unknown;
  metadata?: unknown;
  encryptionMode?: unknown;
  dataEncryptionKey?: unknown;
  effectiveAccess?: unknown;
  share?: unknown;
  metadataLayoutVersion?: unknown;
}>;

type SessionMetadataSource = SessionEncryptionContextSource & Readonly<{
  metadata?: unknown;
  metadataLayoutVersion?: unknown;
  ownerMetadata?: unknown;
}> & Pick<V2SessionRecord, 'runtimePlacement'>;

export type SessionPresentationContent = Readonly<{
  metadata: Record<string, unknown> | null;
  content: SessionContentAvailabilityInputV1;
}>;

export type SessionPresentationContentInput = Readonly<{
  credentials: StoredCredentials;
  accountEncryptionMode: AccountEncryptionMode;
  recipientEnvelopeReadiness?: AccountRecipientEnvelopeReadiness;
  rawSession: SessionMetadataSource;
  /** The recovery history this read already holds (see `readSessionRowsPredecessorHistory`); only reads pass it. */
  predecessorHistory?: RecoverySelectedResealHistory;
}>;

type UnopenedSessionEncryptionContext = Readonly<{
  ctx: null;
  failure: 'missing_envelope' | 'unopenable_envelope' | 'legacy_recovery_history_required' | 'unknown';
}>;

type SessionEncryptionContextResolution =
  | Readonly<{ ctx: SessionEncryptionContext }>
  | UnopenedSessionEncryptionContext;

type OpenedSessionEncryptionContextResolution =
  | Readonly<{ ctx: SessionEncryptionContext; custody: SessionKeyCustody; authoredBy?: 'account' }>
  | UnopenedSessionEncryptionContext;

export function resolveSessionStoredContentEncryptionMode(
  rawSession?: Readonly<{ encryptionMode?: unknown; dataEncryptionKey?: unknown }>,
  admittedE2ee = false,
): SessionStoredContentEncryptionMode {
  if (rawSession && Object.prototype.hasOwnProperty.call(rawSession, 'encryptionMode')
    && rawSession.encryptionMode !== undefined
    && rawSession.encryptionMode !== 'plain'
    && rawSession.encryptionMode !== 'e2ee') {
    throw new SessionStoredContentError('session_content_mode_mismatch');
  }
  return admitReportedSessionMode({ reported: rawSession?.encryptionMode === 'plain' ? 'plain' : 'e2ee',
    dataEncryptionKey: rawSession?.dataEncryptionKey, admittedE2ee });
}

function createSessionDataKeyEncryptionContext(dataEncryptionKey: Uint8Array): SessionEncryptionContext | null {
  if (!(dataEncryptionKey instanceof Uint8Array) || dataEncryptionKey.length !== ENCRYPTED_DATA_KEY_V1_BYTES) return null;
  return { encryptionKey: new Uint8Array(dataEncryptionKey), encryptionVariant: 'dataKey' };
}

/**
 * Material only: the caller owns authenticated fetch/admission and the returned
 * context's lifetime. Possession of this key supplies no resource authority.
 * No Account credentials, owner-private metadata, currentness or cache is used.
 */
export function resolveSessionTransportContextFromMaterial(params: Readonly<{
  rawSession: Readonly<{ encryptionMode?: unknown }>;
  material: SessionTransportEncryptionMaterial;
}>): ResolveSessionTransportContextFromMaterialResult {
  const failure = { ok: false, code: 'encryption_material_unavailable' } as const;
  let mode: SessionStoredContentEncryptionMode;
  try {
    mode = resolveSessionStoredContentEncryptionMode(params.rawSession);
  } catch (error) {
    if (error instanceof SessionStoredContentError) return failure;
    throw error;
  }
  if (params.material.mode !== mode) return failure;
  if (params.material.mode === 'plain') {
    if ('dataEncryptionKey' in params.material) return failure;
    return { ok: true, mode: 'plain', ctx: null };
  }
  const ctx = createSessionDataKeyEncryptionContext(params.material.dataEncryptionKey);
  return ctx ? { ok: true, mode: 'e2ee', ctx } : failure;
}

/**
 * The one stored-content decision for an Action serving an exact Session.
 *
 * Two routes reach the same answer and must not drift apart. A composition that
 * already holds this exact Session's material — a Runner, whose Session-scoped
 * runtime principal carries no Account encryption material at all — supplies it
 * and that material decides. Every other caller keeps the released
 * Account-credential resolution. `null` is the fail-closed answer for both; a
 * missing or mode-mismatched key never degrades to plaintext.
 */
export async function resolveExactSessionOrCredentialCryptoContext(
  options: Readonly<{
    credentials: StoredCredentials;
    resolveExactSessionEncryptionMaterial?: (sessionId: string) => SessionTransportEncryptionMaterial | null;
    /** Only a read of a Session that may predate a recovery-key replacement passes the operation's history. */
    history?: ResourceDataKeyHistory;
  }>,
  sessionId: string,
  rawSession: SessionEncryptionContextSource | undefined,
): Promise<SessionStoredContentCryptoContext | null> {
  const material = options.resolveExactSessionEncryptionMaterial?.(sessionId) ?? null;
  if (material) {
    const resolved = resolveSessionTransportContextFromMaterial({ rawSession: rawSession ?? {}, material });
    if (!resolved.ok) return null;
    return resolved.mode === 'e2ee' ? { mode: 'e2ee', ctx: resolved.ctx } : { mode: 'plain', ctx: null };
  }
  try {
    const mode = resolveSessionStoredContentEncryptionMode(rawSession, Boolean(options.credentials.heldWorkflowRun));
    if (mode === 'plain') return { mode, ctx: null };
    const ctx = await openSessionEncryptionContextFromCredentials(options.credentials, rawSession, undefined, options.history);
    return ctx ? { mode, ctx } : null;
  } catch (error) {
    if (error instanceof SessionStoredContentError) return null;
    throw error;
  }
}

export function resolveCredentialSessionContentCrypto(
  credentials: StoredCredentials,
  rawSession?: SessionEncryptionContextSource,
  recipientReadiness?: AccountRecipientEnvelopeReadiness,
): Readonly<{ crypto: SessionStoredContentCryptoContext }> | Readonly<{ crypto: null; errorCode: string }> {
  let mode: SessionStoredContentEncryptionMode;
  try {
    mode = resolveSessionStoredContentEncryptionMode(rawSession ?? {}, Boolean(credentials.heldWorkflowRun));
  } catch (error) {
    if (error instanceof SessionStoredContentError) return { crypto: null, errorCode: error.code };
    throw error;
  }
  if (mode === 'plain') return { crypto: { mode: 'plain', ctx: null } };
  const resolved = resolveSessionEncryptionContext(credentials, rawSession);
  if (resolved.ctx) return { crypto: { mode: 'e2ee', ctx: resolved.ctx } };
  const errorCode = resolved.failure === 'missing_envelope' || resolved.failure === 'unopenable_envelope'
    ? resolveUnavailableSessionEnvelopeCause(resolved.failure, recipientReadiness)
    : 'encryption_material_unavailable';
  return { crypto: null, errorCode };
}

export function resolveSessionEncryptionContextFromCredentials(
  credentials: StoredCredentials,
  rawSession?: SessionEncryptionContextSource,
): SessionEncryptionContext | null {
  return resolveSessionEncryptionContext(credentials, rawSession).ctx;
}

/** Opens a served Session owner or recipient envelope, including OTHER's lazy KEM. */
export async function openSessionEncryptionContextFromCredentials(
  credentials: StoredCredentials,
  rawSession?: SessionEncryptionContextSource,
  admittedSessionDataKey?: AdmittedSessionDataKey,
  /** Only a read passes the Account's recovery history. */
  history?: ResourceDataKeyHistory,
): Promise<SessionEncryptionContext | null> {
  return (await openSessionEncryptionResolution(credentials, rawSession, admittedSessionDataKey, history)).ctx;
}

/** The served opener's answer, failing with the classification the synchronous reader gives the same row. */
async function openSessionEncryptionResolution(
  credentials: StoredCredentials,
  rawSession?: SessionEncryptionContextSource,
  admittedSessionDataKey?: AdmittedSessionDataKey,
  history?: ResourceDataKeyHistory,
): Promise<OpenedSessionEncryptionContextResolution> {
  assertAccountContentKeysAvailable(credentials);
  const dataEncryptionKey = rawSession?.dataEncryptionKey;
  if (dataEncryptionKey != null || readProtectedSessionDataKeyScope(credentials)) {
    const opened = await openServedSessionDataEncryptionKey({ credential: credentials, session: rawSession, admittedSessionDataKey,
      ...(history ? { history } : {}) });
    const ctx = opened ? createSessionDataKeyEncryptionContext(opened.key) : null;
    if (ctx && opened) return { ctx, custody: opened.custody,
      ...(opened.authoredBy ? { authoredBy: opened.authoredBy } : {}) };
    return { ctx: null, failure: dataEncryptionKey == null ? 'missing_envelope' : credentials.encryption ? 'unopenable_envelope' : 'unknown' };
  }
  const resolved = resolveSessionEncryptionContext(credentials, rawSession);
  if (resolved.ctx) return { ctx: resolved.ctx, custody: 'current' };
  if (resolved.failure !== 'legacy_recovery_history_required' || !history) return resolved;
  const legacySecretboxKey = (await history.read())?.legacySecretboxKey;
  // The caller can outlive the history lease that owns this memory.
  return legacySecretboxKey
    ? { ctx: { encryptionKey: new Uint8Array(legacySecretboxKey), encryptionVariant: 'legacy' }, custody: 'predecessor' }
    : resolved;
}

/**
 * The served opener tries current custody once, using the read's history only when current custody cannot open the key.
 */
export async function openSessionReadEncryptionContext(
  credentials: StoredCredentials,
  rawSession: SessionEncryptionContextSource | undefined,
  history: ResourceDataKeyHistory | undefined,
): Promise<SessionEncryptionContext | null> {
  return (await openSessionReadResolution(credentials, rawSession, history)).ctx;
}

async function openSessionReadResolution(
  credentials: StoredCredentials,
  rawSession: SessionEncryptionContextSource | undefined,
  history: ResourceDataKeyHistory | undefined,
): Promise<OpenedSessionEncryptionContextResolution> {
  try {
    return await openSessionEncryptionResolution(credentials, rawSession, undefined, history);
  } catch (error) {
    if (!history) throw error;
    return readRelinkAsUnopenableRow(error);
  }
}

export type SessionMetadataCryptoContext = SessionStoredContentCryptoContext | Readonly<{ mode: 'e2ee'; ctx: null }>;

/** A host may have Account E2EE custody without a key for any unbound Session. */
export function resolveSessionMetadataCryptoFromCredentials(credentials: StoredCredentials | null): SessionMetadataCryptoContext {
  return credentials?.encryption || credentials?.encryptionUnavailable
    ? { mode: 'e2ee', ctx: resolveSessionEncryptionContextFromCredentials(credentials) }
    : { mode: 'plain', ctx: null };
}

function resolveSessionEncryptionContext(
  credentials: StoredCredentials,
  rawSession?: SessionEncryptionContextSource,
  predecessorHistory?: RecoverySelectedResealHistory,
): SessionEncryptionContextResolution {
  const published = rawSession?.dataEncryptionKey;
  if (published !== null && published !== undefined) {
    const stepSessionKey = openHeldWorkflowStepSessionKey(credentials, rawSession);
    const stepSessionContext = stepSessionKey ? createSessionDataKeyEncryptionContext(stepSessionKey) : null;
    if (stepSessionContext) return { ctx: stepSessionContext };
    if (!credentials.encryption) return { ctx: null, failure: 'unknown' };
    const opened = openSessionDataEncryptionKey({
      credential: credentials,
      ...(predecessorHistory ? { predecessorHistory } : {}),
      encryptedDataEncryptionKeyBase64: published,
    });
    const ctx = opened ? createSessionDataKeyEncryptionContext(opened) : null;
    return ctx
      ? { ctx }
      : { ctx: null, failure: 'unopenable_envelope' };
  }

  // Current access is authoritative. Only a valid owner projection or the
  // released owner marker may use historical Account-key material.
  const accessRole = readSessionAccessProjectionRoleV1(rawSession ?? {});
  if (accessRole === 'unavailable') return { ctx: null, failure: 'unknown' };
  if (accessRole === 'recipient') {
    return { ctx: null, failure: 'missing_envelope' };
  }

  if (!credentials.encryption || credentials.encryption.type === 'rotatedContent') {
    return { ctx: null, failure: 'unknown' };
  }
  if (credentials.encryption.type === 'legacy' && credentials.encryption.recoveryLocator) {
    // The released owner wrote layout 0 with a null DEK and the original SecretBox key.
    if (published !== null || readSessionMetadataLayoutVersion(rawSession?.metadataLayoutVersion) !== 0
      || (rawSession?.encryptionMode !== undefined && rawSession.encryptionMode !== 'e2ee')) {
      return { ctx: null, failure: 'unknown' };
    }
    const legacySecretboxKey = predecessorHistory?.legacySecretboxKey;
    return legacySecretboxKey
      ? { ctx: { encryptionKey: legacySecretboxKey, encryptionVariant: 'legacy' } }
      : { ctx: null, failure: 'legacy_recovery_history_required' };
  }

  // Retain the cli-v0.2.11 owner-only absent-envelope readers. These Account
  // keys are historical content material, never transferable Session DEKs.
  return { ctx: credentials.encryption.type === 'legacy'
    ? { encryptionKey: credentials.encryption.secret, encryptionVariant: 'legacy' }
    : { encryptionKey: credentials.encryption.machineKey, encryptionVariant: 'dataKey' } };
}

export function tryDecryptSessionMetadata(params: Readonly<{
  credentials: StoredCredentials;
  rawSession: SessionMetadataSource;
  ctx?: SessionEncryptionContext;
  predecessorHistory?: RecoverySelectedResealHistory;
}>): Record<string, unknown> | null {
  return readSessionMetadataContent({ ...params, ...(params.ctx ? { resolved: { ctx: params.ctx } } : {}) }).metadata;
}

function readSessionMetadataContent(params: Readonly<{
  credentials: StoredCredentials;
  recipientEnvelopeReadiness?: AccountRecipientEnvelopeReadiness;
  rawSession: SessionMetadataSource;
  predecessorHistory?: RecoverySelectedResealHistory;
  /** The key a read already opened; list and scan reads resolve it here. */
  resolved?: SessionEncryptionContextResolution;
}>): SessionPresentationContent {
  const encodedMetadata =
    typeof params.rawSession.metadata === 'string' ? String(params.rawSession.metadata).trim() : '';
  const mode = resolveSessionStoredContentEncryptionMode(params.rawSession);
  if (mode === 'plain') {
    return {
      metadata: tryReadSessionMetadataRecordForLayout(
        tryParseJsonRecord(encodedMetadata),
        params.rawSession.metadataLayoutVersion,
      ),
      content: { mode },
    };
  }

  let resolved: SessionEncryptionContextResolution;
  try {
    resolved = params.resolved ?? resolveSessionEncryptionContext(params.credentials, params.rawSession, params.predecessorHistory);
  } catch (error) {
    resolved = readRelinkAsUnopenableRow(error);
  }
  if (!resolved.ctx) {
    const readiness = params.recipientEnvelopeReadiness;
    let keyState: Extract<SessionContentAvailabilityInputV1, { mode: 'e2ee' }>['keyState'] = 'unknown';
    if (resolved.failure === 'unopenable_envelope') {
      keyState = 'inconsistent';
    } else if (resolved.failure === 'missing_envelope') {
      if (readiness?.status === 'available') keyState = 'access_pending';
      else if (readiness?.status === 'unavailable') {
        if (readiness.reason === 'encryption_inconsistent') keyState = 'inconsistent';
        else if (readiness.reason === 'plain_account' || readiness.reason === 'encryption_setup_required') keyState = 'setup_required';
      }
    }
    return { metadata: null, content: { mode, keyState } };
  }

  return readEncryptedSessionSharedMetadata({ rawSession: params.rawSession, ctx: resolved.ctx });
}

type SessionOwnerMetadataInput = Readonly<{
  credentials: StoredCredentials;
  accountEncryptionMode: 'plain' | 'e2ee';
  rawSession: Pick<SessionMetadataSource, 'encryptionMode' | 'metadataLayoutVersion' | 'ownerMetadata' | 'runtimePlacement'>;
  /** A read's recovery history, for owner metadata sealed before a recovery-key replacement. */
  predecessorHistory?: RecoverySelectedResealHistory;
}>;

function readOwnerMetadataMode(params: SessionOwnerMetadataInput): AccountEncryptionMode {
  return resolveSessionOwnerMetadataModeV1({ accountMode: params.accountEncryptionMode,
    sessionMode: params.rawSession.encryptionMode === 'plain' ? 'plain' : undefined,
    runtimePlacement: params.rawSession.runtimePlacement });
}

function parseSessionOwnerEnvelope(rawSession: SessionOwnerMetadataInput['rawSession']) {
  if (rawSession.metadataLayoutVersion !== SESSION_METADATA_LAYOUT_VERSION_V1) return null;
  const parsed = StoredSessionOwnerMetadataEnvelopeV1Schema.safeParse(rawSession.ownerMetadata);
  return parsed.success ? parsed.data : null;
}

export function tryOpenSessionOwnerMetadata(params: SessionOwnerMetadataInput) {
  const envelope = parseSessionOwnerEnvelope(params.rawSession);
  return envelope && openParsedSessionOwnerMetadata(params, envelope);
}

function openParsedSessionOwnerMetadata(
  params: SessionOwnerMetadataInput,
  envelope: SessionOwnerMetadataEnvelopeV1,
  currentAlreadyTried = false,
) {
  const accountMode = readOwnerMetadataMode(params);
  const scope = resolveSessionOwnerContentReadScope(accountMode, envelope);
  // The history opens a predecessor root's envelope through current custody.
  const readScope = scope === 'predecessor' && params.predecessorHistory ? 'current' : scope;
  return withSessionOwnerContentMaterial(params.credentials, readScope, material => {
    const opened = openAdmittedSessionOwnerMetadataEnvelopeV1({ accountMode, envelope, material,
      ...(currentAlreadyTried && params.predecessorHistory
        ? { currentAlreadyTried: true, predecessorHistory: params.predecessorHistory }
        : { predecessorHistory: params.predecessorHistory }) });
    return opened.ok ? { ownerMetadata: opened.ownerMetadata, ownerMetadataEnvelope: envelope } : null;
  });
}

export function tryDecryptSessionOwnerMetadata(params: Parameters<typeof tryOpenSessionOwnerMetadata>[0]): SessionOwnerMetadataV1 | null {
  return tryOpenSessionOwnerMetadata(params)?.ownerMetadata ?? null;
}

/** Owner-only reads do not depend on the Session key or shared presentation. */
export async function readSessionOwnerMetadataWithHistory(
  params: SessionPresentationContentInput & Readonly<{ history: ResourceDataKeyHistory }>,
): Promise<SessionOwnerMetadataV1 | null> {
  const envelope = parseSessionOwnerEnvelope(params.rawSession);
  if (!envelope) return null;
  const current = openParsedSessionOwnerMetadata(params, envelope);
  if (current || !ownsSealedOwnerMetadata(params)) return current?.ownerMetadata ?? null;
  const predecessorHistory = await params.history.read();
  return predecessorHistory
    ? openParsedSessionOwnerMetadata({ ...params, predecessorHistory }, envelope)?.ownerMetadata ?? null
    : null;
}

/** Pass `ctx` when the caller already opened this Session's key. */
export function tryDecryptSessionOwnerMetadataView(params: SessionPresentationContentInput & Readonly<{
  ctx?: SessionEncryptionContext;
}>): Record<string, unknown> | null {
  return projectSessionOwnerMetadataView(params,
    readSessionMetadataContent({ ...params, ...(params.ctx ? { resolved: { ctx: params.ctx } } : {}) }).metadata);
}

/** Owner-locality wins; layout-one private fields never fall back to a raw projection. */
export function readSessionOwnerLocality(params: Readonly<{
  metadata: Readonly<Record<string, unknown>> | null;
  rawSession: Readonly<{ metadataLayoutVersion?: unknown; machineId?: unknown; host?: unknown; homeDir?: unknown }>;
}>): Readonly<{ machineId: string | null; host: string | null; homeDir: string | null }> | null {
  const { metadata, rawSession } = params;
  if (!metadata && rawSession.metadataLayoutVersion === SESSION_METADATA_LAYOUT_VERSION_V1) return null;
  const readNonEmptyString = (value: unknown): string | null => {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  };
  const field = (key: 'machineId' | 'host' | 'homeDir') => readNonEmptyString(metadata?.[key])
    ?? (rawSession.metadataLayoutVersion === SESSION_METADATA_LAYOUT_VERSION_V1 ? null : readNonEmptyString(rawSession[key]));
  return { machineId: field('machineId'), host: field('host'), homeDir: field('homeDir') };
}

// Metadata is read for whole lists and scans, where one Session this device cannot open
// stays one unreadable row. Opening that Session's key directly still names the re-link.
function readRelinkAsUnopenableRow(error: unknown): UnopenedSessionEncryptionContext {
  if (!(error instanceof PairingContentRelinkRequiredError)) throw error;
  return { ctx: null, failure: 'unopenable_envelope' };
}

function projectSessionOwnerMetadataView(
  params: SessionPresentationContentInput,
  sharedOrLegacyMetadata: Record<string, unknown> | null,
): Record<string, unknown> | null {
  const base = readSessionOwnerViewBase(params, sharedOrLegacyMetadata);
  if (base.kind === 'view') return base.view;
  return projectSessionOwnerViewOnto(base.sharedMetadata, tryDecryptSessionOwnerMetadata(params));
}

/** Layout 0 is its own owner view; a layout-1 owner view projects onto usable shared metadata or is absent. */
function readSessionOwnerViewBase(
  params: SessionPresentationContentInput,
  sharedOrLegacyMetadata: Record<string, unknown> | null,
): Readonly<{ kind: 'view'; view: Record<string, unknown> | null }> | Readonly<{ kind: 'owner'; sharedMetadata: SessionSharedMetadataV1 }> {
  if (!sharedOrLegacyMetadata) return { kind: 'view', view: null };

  const metadataLayoutVersion = readSessionMetadataLayoutVersion(
    params.rawSession.metadataLayoutVersion,
  );
  if (metadataLayoutVersion === 0) return { kind: 'view', view: sharedOrLegacyMetadata };
  if (metadataLayoutVersion !== SESSION_METADATA_LAYOUT_VERSION_V1) return { kind: 'view', view: null };

  const sharedMetadata = SessionSharedMetadataV1Schema.safeParse(
    sharedOrLegacyMetadata,
  );
  return sharedMetadata.success ? { kind: 'owner', sharedMetadata: sharedMetadata.data } : { kind: 'view', view: null };
}

function projectSessionOwnerViewOnto(
  sharedMetadata: SessionSharedMetadataV1,
  ownerMetadata: SessionOwnerMetadataV1 | null,
): Record<string, unknown> | null {
  if (!ownerMetadata) return null;

  return projectSessionOwnerCompatibilityViewV1({
    sharedMetadata,
    ownerMetadata,
  });
}

export function readSessionPresentationContent(params: SessionPresentationContentInput): SessionPresentationContent {
  return readSessionMetadataViews(params).presentation;
}

/** One metadata opening for callers that consume both presentation and owner facts. Pass `ctx` when the caller already opened this Session's key. */
export function readSessionMetadataViews(params: SessionPresentationContentInput & Readonly<{ ctx?: SessionEncryptionContext }>): Readonly<{
  presentation: SessionPresentationContent;
  ownerMetadata: Record<string, unknown> | null;
}> {
  const { shared, ownerMetadata } = readOpenedSessionMetadataViews(params, params.ctx && { ctx: params.ctx });
  return { presentation: { ...shared, metadata: ownerMetadata ?? shared.metadata }, ownerMetadata };
}

function readOpenedSessionMetadataViews(
  params: SessionPresentationContentInput,
  resolved?: SessionEncryptionContextResolution,
  includeRawOwnerMetadata = false,
) {
  const shared = readSessionMetadataContent({ ...params, ...(resolved ? { resolved } : {}) });
  const base = readSessionOwnerViewBase(params, shared.metadata);
  const ownerEnvelope = base.kind === 'owner' || includeRawOwnerMetadata
    ? parseSessionOwnerEnvelope(params.rawSession)
    : null;
  const rawOwnerMetadata = ownerEnvelope ? openParsedSessionOwnerMetadata(params, ownerEnvelope)?.ownerMetadata ?? null : null;
  const ownerMetadata = base.kind === 'owner' ? projectSessionOwnerViewOnto(base.sharedMetadata, rawOwnerMetadata) : base.view;
  return { shared, base, ownerEnvelope, rawOwnerMetadata, ownerMetadata };
}

async function completeSessionOwnerMetadataView(params: SessionPresentationContentInput & Readonly<{
  history?: ResourceDataKeyHistory;
  includeRawOwnerMetadata?: boolean;
}>, views: ReturnType<typeof readOpenedSessionMetadataViews>) {
  let { rawOwnerMetadata, ownerMetadata } = views;
  if (!rawOwnerMetadata && params.history && (views.base.kind === 'owner' || params.includeRawOwnerMetadata)
    && ownsSealedOwnerMetadata(params) && views.ownerEnvelope) {
    const predecessorHistory = await params.history.read();
    if (predecessorHistory) {
      rawOwnerMetadata = openParsedSessionOwnerMetadata({ ...params, predecessorHistory }, views.ownerEnvelope, true)?.ownerMetadata ?? null;
      if (views.base.kind === 'owner') ownerMetadata = projectSessionOwnerViewOnto(views.base.sharedMetadata, rawOwnerMetadata);
    }
  }
  return { ownerMetadata, rawOwnerMetadata };
}

/** A transcript already holds its Session key. Reuse it to project the owner view. */
export async function readSessionOwnerMetadataViewFromOpenedContent(params: SessionPresentationContentInput & Readonly<{
  ctx: SessionEncryptionContext;
  history?: ResourceDataKeyHistory;
}>): Promise<Record<string, unknown> | null> {
  const views = readOpenedSessionMetadataViews(params, { ctx: params.ctx });
  return (await completeSessionOwnerMetadataView(params, views)).ownerMetadata;
}

/**
 * One Session as a read that may meet content written before a recovery-key replacement opens it: the key through
 * the served opener and owner metadata from current custody, each reading the operation's history only when current
 * custody cannot open it. Layout and presentation are `readSessionMetadataViews`'s. Nothing opened here writes.
 */
export async function openSessionForRead(params: SessionPresentationContentInput & Readonly<{
  history?: ResourceDataKeyHistory;
  /** Inventory uses the independently sealed attestation even when shared metadata cannot be projected. */
  includeRawOwnerMetadata?: boolean;
}>): Promise<Readonly<{
  /** The content key for this Session's rows; null when it could not be opened. */
  crypto: SessionStoredContentCryptoContext | null;
  keyCustody: SessionKeyCustody | null;
  /** The installed Account itself made the opened Session key. */
  keyAuthorship?: 'account';
  /** Shared (or legacy) metadata, as `tryDecryptSessionMetadata` answers. */
  metadata: Record<string, unknown> | null;
  /** The owner view, as `readSessionMetadataViews` answers. */
  ownerMetadata: Record<string, unknown> | null;
  presentation: SessionPresentationContent;
  rawOwnerMetadata: SessionOwnerMetadataV1 | null;
}>> {
  let mode: SessionStoredContentEncryptionMode | null;
  try {
    mode = resolveSessionStoredContentEncryptionMode(params.rawSession);
  } catch (error) {
    if (!(error instanceof SessionStoredContentError)) throw error;
    mode = null;
  }
  const resolved = mode === 'e2ee'
    ? await openSessionEncryptionResolution(params.credentials, params.rawSession, undefined, params.history).catch(readRelinkAsUnopenableRow)
    : undefined;
  const views = readOpenedSessionMetadataViews(params, resolved, params.includeRawOwnerMetadata);
  const { rawOwnerMetadata, ownerMetadata } = await completeSessionOwnerMetadataView(params, views);
  const crypto: SessionStoredContentCryptoContext | null = mode === 'plain' ? { mode, ctx: null }
    : mode === 'e2ee' && resolved?.ctx ? { mode, ctx: resolved.ctx } : null;
  return { crypto, keyCustody: resolved?.ctx ? resolved.custody : null,
    ...(resolved?.ctx && resolved.authoredBy ? { keyAuthorship: resolved.authoredBy } : {}),
    metadata: views.shared.metadata, ownerMetadata, rawOwnerMetadata,
    presentation: { ...views.shared, metadata: ownerMetadata ?? views.shared.metadata } };
}

/**
 * The recovery history one read of these rows needs. It is read once, and only when current custody cannot open a
 * row's Session key or the owner view of its usable shared metadata; the read passes the answer to every row reader.
 */
export async function readSessionRowsPredecessorHistory(params: Readonly<{
  credentials: StoredCredentials;
  accountEncryptionMode: AccountEncryptionMode;
  rows: readonly SessionMetadataSource[];
  history?: ResourceDataKeyHistory;
}>): Promise<RecoverySelectedResealHistory | undefined> {
  const { history, rows, ...input } = params;
  if (!history || !rows.some(rawSession => sessionRowNeedsPredecessorHistory({ ...input, rawSession }))) return undefined;
  return await history.read() ?? undefined;
}

export const RETIRED_SESSION_KEY_REASON =
  'This session was written before your recovery key was replaced, so it can only be read. Fork it to continue in a new session.';

/** Whether this sign-in's current keys open a Session's own key. One only the recovery history opens is read, never written. */
export function currentCustodyOpensSessionKey(credentials: StoredCredentials, rawSession: SessionEncryptionContextSource): boolean {
  try {
    return resolveSessionEncryptionContext(credentials, rawSession).ctx !== null;
  } catch (error) {
    return readRelinkAsUnopenableRow(error).ctx !== null;
  }
}

function sessionRowNeedsPredecessorHistory(params: SessionPresentationContentInput): boolean {
  let mode: SessionStoredContentEncryptionMode;
  try {
    mode = resolveSessionStoredContentEncryptionMode(params.rawSession);
  } catch (error) {
    if (error instanceof SessionStoredContentError) return false;
    throw error;
  }
  let resolved: SessionEncryptionContextResolution | undefined;
  if (mode === 'e2ee') {
    try {
      resolved = resolveSessionEncryptionContext(params.credentials, params.rawSession);
    } catch (error) {
      resolved = readRelinkAsUnopenableRow(error);
    }
    if (!resolved.ctx && (resolved.failure === 'unopenable_envelope' || resolved.failure === 'legacy_recovery_history_required')) {
      return true;
    }
  }
  const views = readOpenedSessionMetadataViews(params, resolved);
  return !views.ownerMetadata && views.base.kind === 'owner'
    && ownsSealedOwnerMetadata(params);
}

/** Whether the owner's own sealed owner metadata is there but current custody can't open it. */
export function hasRetiredSessionOwnerMetadata(params: SessionPresentationContentInput): boolean {
  const envelope = parseSessionOwnerEnvelope(params.rawSession);
  return envelope !== null && ownsSealedOwnerMetadata(params) && !openParsedSessionOwnerMetadata(params, envelope);
}

/** A shared-in Session has no owner view for this Account; only its owner's own sealed owner metadata has a history. */
function ownsSealedOwnerMetadata(params: SessionPresentationContentInput): boolean {
  const envelope = params.rawSession.ownerMetadata;
  return readOwnerMetadataMode(params) === 'e2ee' && typeof envelope === 'object' && envelope !== null
    && (envelope as Readonly<{ t?: unknown }>).t === 'encrypted'
    && readSessionAccessProjectionRoleV1(params.rawSession) !== 'recipient';
}

/** Opens shared Session presentation metadata from already-authorized material. */
export function readSessionPresentationContentFromMaterial(params: Readonly<{
  rawSession: SessionMetadataSource;
  material: SessionTransportEncryptionMaterial;
}>): SessionPresentationContent {
  const mode = resolveSessionStoredContentEncryptionMode(params.rawSession);
  if (mode === 'plain') {
    const encodedMetadata = typeof params.rawSession.metadata === 'string' ? params.rawSession.metadata.trim() : '';
    return {
      metadata: tryReadSessionMetadataRecordForLayout(
        tryParseJsonRecord(encodedMetadata),
        params.rawSession.metadataLayoutVersion,
      ),
      content: { mode: 'plain' },
    };
  }
  const resolved = resolveSessionTransportContextFromMaterial({ rawSession: params.rawSession, material: params.material });
  if (!resolved.ok || resolved.mode !== 'e2ee') {
    return { metadata: null, content: { mode: 'e2ee', keyState: 'unknown' } };
  }
  return readEncryptedSessionSharedMetadata({ rawSession: params.rawSession, ctx: resolved.ctx });
}

/** Authenticate stored shared metadata using the already-opened exact Session context. */
export function readEncryptedSessionSharedMetadata(params: Readonly<{
  rawSession: SessionMetadataSource;
  ctx: SessionEncryptionContext;
}>): SessionPresentationContent {
  const encodedMetadata = typeof params.rawSession.metadata === 'string' ? params.rawSession.metadata.trim() : '';
  if (!encodedMetadata) return { metadata: null, content: { mode: 'e2ee', keyState: 'unknown' } };
  try {
    const decrypted = decryptResult(
      params.ctx.encryptionKey,
      params.ctx.encryptionVariant,
      decodeBase64(encodedMetadata, 'base64'),
    );
    if (decrypted.status === 'authentication_failed') {
      return { metadata: null, content: { mode: 'e2ee', keyState: 'content_unavailable' } };
    }
    if (decrypted.status !== 'authenticated') {
      return { metadata: null, content: { mode: 'e2ee', keyState: 'unknown' } };
    }
    const metadata = tryReadSessionMetadataRecordForLayout(decrypted.value, params.rawSession.metadataLayoutVersion);
    return metadata
      ? { metadata, content: { mode: 'e2ee', keyState: 'opened' } }
      : { metadata: null, content: { mode: 'e2ee', keyState: 'unknown' } };
  } catch {
    return { metadata: null, content: { mode: 'e2ee', keyState: 'unknown' } };
  }
}

export function tryDecryptSessionPresentationMetadataView(params: SessionPresentationContentInput): Record<string, unknown> | null {
  return readSessionPresentationContent(params).metadata;
}

export function encryptStoredSessionPayload(
  params: SessionStoredContentCryptoContext & Readonly<{ payload: unknown }>,
): string {
  if (params.mode === 'plain') {
    return JSON.stringify(params.payload);
  }
  return encodeBase64(encrypt(params.ctx.encryptionKey, params.ctx.encryptionVariant, params.payload), 'base64');
}

export function decryptStoredSessionPayload(
  params: SessionStoredContentCryptoContext & Readonly<{ value: string }>,
): unknown {
  const raw = params.value.trim();
  if (params.mode === 'plain') {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
  return decrypt(
    params.ctx.encryptionKey,
    params.ctx.encryptionVariant,
    decodeBase64(raw, 'base64'),
  );
}

/**
 * Derives the server-opaque equality fact used only to reconcile an E2EE
 * Session input after its randomized request ciphertext has been replaced.
 *
 * The derivation itself belongs to the shared Protocol Session-mutation
 * equality primitive, which the UI owner consumes through the same purpose
 * label; this remains the CLI-side convenience that knows the Session cipher.
 */
export function deriveSessionInputEqualityTagV1(params: Readonly<{
  ctx: SessionEncryptionContext;
  sessionId: string;
  requestEnvelope: unknown;
  requestedAction: PendingRequestedActionV1;
}>): string {
  return deriveSessionMutationEqualityTagV1({
    keyMaterial: params.ctx.encryptionKey,
    sessionId: params.sessionId,
    purpose: SESSION_INPUT_EQUALITY_HKDF_LABEL_V1,
    canonicalIntent: serializeSessionInputRequestEqualityIntentV1({
      requestEnvelope: params.requestEnvelope,
      requestedAction: params.requestedAction,
    }),
  });
}
