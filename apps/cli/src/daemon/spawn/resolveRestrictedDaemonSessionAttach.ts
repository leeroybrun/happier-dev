import { PluginError } from '@happier-dev/plugin-sdk/errors';
import type { ExternalActionExecutionAuthorizationBindingV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { bindRestrictedSessionSocketSigningPathV1 } from '@happier-dev/protocol/sessions/creation/sessionCreationAuthorizationV1';
import { resolveSessionAutoResumeAdmissionV1, SESSION_EXPLICIT_STOP_METADATA_KEY } from '@happier-dev/protocol/sessions/metadata/sessionExplicitStopV1';

import { classifyServerEndpointError } from '@/api/client/classifyServerEndpointError';
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { openInstallationSealedDataKey } from '@/api/machine/openMachineInstallationDataKey';
import { digestScopedSessionKey } from '@happier-dev/protocol/crypto/scopedSessionKeyDigestV1';
import { readConfirmedRestrictedMachineInstallation } from '@/daemon/machineIdentity/pairedInstallationBinding';
import { REQUESTER_HOME_READ_UNAVAILABLE_MESSAGE } from '@/daemon/sessionEncryption/requesterCurrentness';
import { buildExistingSessionAttachContext } from '@/daemon/sessionEncryption/resolveExistingSessionAttachContext';
import { opensWaitingSessionMessage } from '@/session/transport/encryption/openWaitingSessionMessage';
import { resolveSessionTransportContextFromMaterial, type SessionTransportEncryptionMaterial } from '@/session/transport/encryption/sessionEncryptionContext';
import { fetchRestrictedSessionAttachDetail, type RawSessionRecord } from '@/session/transport/http/sessionsHttp';

import { readKeptScopedSession, type StoppedScopedSession } from '../sessionRegistry';
import { buildScopedMoveRecap, SessionMoveRecapUnavailableError } from '../sessions/moveRecap';
import type { readRestrictedSessionHttpAuthority } from './commitRestrictedDaemonSessionBirth';
import type { StartProjectV1 } from '@happier-dev/protocol/projects/projectAccountRowsV1';
import { resolveSessionProjectKeyV1, type SessionProjectKeyResolutionV1 } from '@happier-dev/protocol/workspaces/workspaceRefResolutionV1';
import { readScopedSessionHomeAuthority } from './scopedSessionHomeCalls';
import type { ScopedSessionRequester } from './scopedSessionLaunch';

type RestrictedDaemonSessionRead = Readonly<{
  sessionId: string;
  binding: ExternalActionExecutionAuthorizationBindingV1;
  authority: NonNullable<ReturnType<typeof readRestrictedSessionHttpAuthority>>;
  token: string;
  /** Which key the person's sealed start brought. An encrypted Session under any other key does not open. */
  sessionKeyDigest: string | undefined;
  signal?: AbortSignal;
  reportHomeReadFailure?: true;
}>;

/**
 * Reads the Session another person's signed Start created on this Machine, with the key their device
 * sealed to this installation. The Machine owner's Account keys never take part. The caller clears the key.
 */
export async function openRestrictedDaemonSession(input: RestrictedDaemonSessionRead): Promise<Readonly<{
  rawSession: RawSessionRecord;
  material: SessionTransportEncryptionMaterial;
}> | null> {
  const { sessionId, binding, authority, token, signal } = input;
  const { machineId, installationId, serverIdentityId: homeId } = binding;
  const path = `/v2/sessions/${encodeURIComponent(sessionId)}`;
  const recipientPromise = binding.accountEncryptionMode === 'e2ee'
    ? readConfirmedRestrictedMachineInstallation({
        scope: { v: 1, homeId, machineId, installationId }, token, serverId: authority.projection.serverId,
      }).then(
        value => ({ ok: true as const, value }),
        error => ({ ok: false as const, error }),
      )
    : null;
  const headers = await authority.authorizeRequest({ method: 'GET', path }, signal).catch(() => {
    signal?.throwIfAborted();
    return null;
  });
  if (!headers) return null;
  const detail = await runWithServerHttpBaseUrl(authority.projection.serverHttpBaseUrl, () =>
    fetchRestrictedSessionAttachDetail({ token, sessionId, reason: 'manual-recovery', signal,
      resolveAuthorizationHeaders: request => request.method === 'GET' && request.path === path ? headers : null })).catch(error => {
    signal?.throwIfAborted();
    if (input.reportHomeReadFailure && classifyServerEndpointError(error).retryable) {
      throw new PluginError({ code: 'server_unreachable', retryable: true, message: REQUESTER_HOME_READ_UNAVAILABLE_MESSAGE }, { cause: error });
    }
    return null;
  });
  if (!detail?.runtimeAdmitted || detail.session.id !== sessionId || detail.session.encryptionMode !== binding.accountEncryptionMode) return null;
  const rawSession = detail.session;
  try {
    if (binding.accountEncryptionMode === 'plain' && detail.machineEnvelope === null) {
      return { rawSession, material: { mode: 'plain' } };
    }
    if (binding.accountEncryptionMode !== 'e2ee' || !detail.machineEnvelope) return null;
    const recipientResult = recipientPromise ? await recipientPromise : null;
    if (recipientResult && !recipientResult.ok) throw recipientResult.error;
    const recipient = recipientResult?.value ?? null;
    if (!recipient || recipient.accountId !== binding.custodianAccountId) return null;
    const key = await openInstallationSealedDataKey({ envelope: detail.machineEnvelope, scope: { purpose: 'session', sessionId },
      homeServerIdentityId: homeId, machineId, ...recipient });
    // Anyone can seal a key to this installation, so the Home's answer alone doesn't say whose key it is.
    if (key && digestScopedSessionKey(sessionId, key) !== input.sessionKeyDigest) {
      key.fill(0);
      return null;
    }
    return key ? { rawSession, material: { mode: 'e2ee', dataEncryptionKey: key } } : null;
  } catch {
    signal?.throwIfAborted();
    return null;
  }
}

/** Opens a scoped Session this Machine runs, or can run again, with that Session's own kept start. The caller clears the key. */
export async function openKeptScopedSession(kept: StoppedScopedSession, home: Parameters<typeof readScopedSessionHomeAuthority>[0], signal?: AbortSignal) {
  const { sessionId, scopedSessionRequester: requester } = kept;
  const signed = await readScopedSessionHomeAuthority(home, requester);
  if (!signed) return null;
  const { authorization: { binding }, authority } = signed;
  return { authority, opened: await openRestrictedDaemonSession({ sessionId, binding, authority, token: home.token,
    sessionKeyDigest: requester.sessionKeyDigest, signal }) };
}

export type OwnSessionHere = Readonly<{
  material: Extract<SessionTransportEncryptionMaterial, { mode: 'e2ee' }>;
  stoppedByPerson: boolean;
  readProjectWorkspace: () => Promise<Readonly<{
    resolution: SessionProjectKeyResolutionV1<StartProjectV1['rows']['workspaceRefs'][number]>;
    rows: StartProjectV1['rows'];
  }>>;
}>;

/**
 * The key of another encrypted Session that runs here for the same person, for a message their Agent sends to it.
 * It opens as that Session's own start here opens it. Undefined for everybody else's Session, and for one that isn't here.
 * The person's Stop stands in what doesn't open here, so the Machine's own mark says it.
 */
export async function openOwnSessionHere(input: Readonly<{
  sessionId: string;
  person: Pick<ScopedSessionRequester, 'attribution' | 'homeServerIdentityId'>;
  home: Parameters<typeof readScopedSessionHomeAuthority>[0];
  signal?: AbortSignal;
}>): Promise<OwnSessionHere | undefined> {
  const { sessionId, person, home, signal } = input;
  const kept = await readKeptScopedSession(sessionId);
  const runsFor = kept?.scopedSessionRequester;
  if (!kept || !runsFor || runsFor.homeServerIdentityId !== person.homeServerIdentityId
    || runsFor.attribution.accountId !== person.attribution.accountId || runsFor.attribution.machineId !== person.attribution.machineId
    || runsFor.attribution.installationId !== person.attribution.installationId) return undefined;
  const opened = (await openKeptScopedSession(kept, home, signal))?.opened;
  if (opened?.material.mode !== 'e2ee') return undefined;
  return { material: opened.material, stoppedByPerson: kept.personStoppedAt !== undefined, readProjectWorkspace: async () => {
    const { directory, directoryKind } = kept.respawn;
    const project = runsFor.startValues?.project === true
      ? (await (await import('./readScopedSessionStartProject')).readScopedSessionStartProject(home, sessionId, runsFor, signal)).project
      : undefined;
    const placement = { path: directory, machineId: runsFor.attribution.machineId,
      ...(directoryKind === 'managed' ? { sessionDirectoryV1: { v: 1, kind: 'managed' } } : {}) };
    const rows = project?.rows ?? { workspaceRefs: [] };
    return { rows, resolution: resolveSessionProjectKeyV1(placement, runsFor.homeServerIdentityId, rows.workspaceRefs) };
  } };
}

/** With `waitingMessageId` an encrypted Session attaches only when that message, or the person's Resume without one, opens with its key. */
export async function resolveRestrictedDaemonSessionAttach(input: RestrictedDaemonSessionRead & Readonly<{ waitingMessageId?: string; localPersonStopAt?: number;
  /** The Agent goes on from this Session's messages: it has no conversation of its own here yet. */
  goesOnFromRecap?: Pick<Parameters<typeof buildScopedMoveRecap>[0], 'directory' | 'recap'>;
}>) {
  const opened = await openRestrictedDaemonSession(input);
  if (!opened) return null;
  const { rawSession, material } = opened;
  try {
    const crypto = resolveSessionTransportContextFromMaterial({ rawSession, material });
    if (!crypto.ok) return null;
    const { authority, sessionId, token, signal } = input;
    const signRuntimeCall = () => authority.authorizeRequest({ method: 'GET', path: bindRestrictedSessionSocketSigningPathV1(sessionId) }, signal);
    const attach: Awaited<ReturnType<typeof buildExistingSessionAttachContext>>
      & Readonly<{ replaySeedV1?: NonNullable<Awaited<ReturnType<typeof buildScopedMoveRecap>>> }> = await buildExistingSessionAttachContext({ rawSession, credentials: null, restrictedRuntimeAdmission: true,
      ...(crypto.mode === 'plain' ? { accountEncryptionMode: 'plain' as const } : { sessionCrypto: crypto.ctx }) });
    const metadata = attach.ok ? attach.attachPayload.snapshot?.metadata : undefined;
    if (input.waitingMessageId !== undefined && attach.ok) {
      const controlMetadata = attach.ownerMetadata?.runtime ?? metadata;
      const { localPersonStopAt } = input;
      let personMessageAt: number | undefined;
      if (crypto.mode === 'e2ee' || localPersonStopAt !== undefined || controlMetadata?.[SESSION_EXPLICIT_STOP_METADATA_KEY] !== undefined) {
        const { waitingMessageId: localId } = input;
        const proof = await signRuntimeCall();
        const waiting = proof && await runWithServerHttpBaseUrl(authority.projection.serverHttpBaseUrl, () => opensWaitingSessionMessage({
          crypto, token, sessionId, localId, signal, resolveAuthorizationHeaders: () => ({ ...proof, Authorization: `Bearer ${token}` }) }));
        if (crypto.mode === 'e2ee' && !waiting) return { ok: false as const, unopenedMessage: true as const };
        personMessageAt = waiting?.personMessageAt;
      }
      const admission = resolveSessionAutoResumeAdmissionV1({ metadata: controlMetadata, archivedAt: rawSession.archivedAt,
        machineAvailable: true, authorityAvailable: controlMetadata != null, personMessageAt, localPersonStopAt });
      if (admission !== 'eligible') return { ok: false as const, resumeRefusal: admission };
    }
    if (!input.goesOnFromRecap || !attach.ok || !metadata) return attach;
    const proof = await signRuntimeCall();
    if (!proof) return null;
    const replaySeedV1 = await runWithServerHttpBaseUrl(authority.projection.serverHttpBaseUrl, () => buildScopedMoveRecap({ ...input.goesOnFromRecap!,
      sessionId, token, headers: { ...proof, Authorization: `Bearer ${token}` }, session: { rawSession, metadata, crypto } }));
    return { ...attach, ...(replaySeedV1 ? { replaySeedV1 } : {}) };
  } catch (error) {
    if (error instanceof SessionMoveRecapUnavailableError) throw error;
    input.signal?.throwIfAborted();
    return null;
  } finally {
    if (material.mode === 'e2ee') material.dataEncryptionKey.fill(0);
  }
}

/**
 * The conversation a new Session is a copy of. This Machine already runs that other Session for the same person, so it
 * reads it with that Session's own kept start. The copy's start names that Session's key, and nobody else's is read.
 */
export async function readCopiedSessionRecap(input: Readonly<{
  requester: ScopedSessionRequester;
  directory: string;
  token: string;
  authority: RestrictedDaemonSessionRead['authority'];
  signal?: AbortSignal;
}>) {
  const { requester: { attribution, startValues }, directory, token, signal } = input;
  const recap = startValues?.recap;
  if (!recap?.copies) return undefined;
  const { sessionId, sessionKeyDigest } = recap.copies;
  const source = (await readKeptScopedSession(sessionId))?.scopedSessionRequester;
  if (!source || source.attribution.serverId !== attribution.serverId || source.attribution.accountId !== attribution.accountId
    || source.attribution.machineId !== attribution.machineId || source.attribution.installationId !== attribution.installationId
    || source.sessionKeyDigest !== sessionKeyDigest) {
    throw new SessionMoveRecapUnavailableError();
  }
  const { serverId, serverHttpBaseUrl } = input.authority.projection;
  const signed = await readScopedSessionHomeAuthority({ token, serverId, serverHttpBaseUrl }, source);
  const read = signed && await resolveRestrictedDaemonSessionAttach({ sessionId, binding: signed.authorization.binding, authority: signed.authority,
    token, signal, sessionKeyDigest: source.sessionKeyDigest, goesOnFromRecap: { directory, recap } });
  if (!read || !read.ok) throw new SessionMoveRecapUnavailableError();
  return 'replaySeedV1' in read ? read.replaySeedV1 : undefined;
}
