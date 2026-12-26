import { buildLinkedExternalSessionMetadataV1, normalizeLinkedExternalSessionMetadataV1, resolveExternalHistoryImportV1FromMetadata, readNonAuthoritativeLinkedExternalSessionV1FromMetadata, resolveLinkedExternalSessionMetadataV1 } from '@happier-dev/protocol/sessions/external/linked-metadata';
import { readRuntimeDescriptorV1FromMetadata } from '@happier-dev/protocol/sessions/metadata/runtime-descriptor-compat';
import type { LinkedExternalSessionV1, RuntimeDescriptorV1, ExternalSessionsAgentId, ExternalSessionsSource, PluginAgentExternalSessionLinkData } from '@happier-dev/protocol';
import { PluginAgentExternalSessionLinkDataSchema } from '@happier-dev/protocol/plugins/contributions/agentExternalSessions';
import { applyRuntimeDescriptorSessionMetadata } from '@happier-dev/agents/session/state/metadataWriters';
import { deriveLinkFromHostedMetadata } from '@happier-dev/agents';
import { areSameAgentRoutingIdentity } from '@happier-dev/agents/runtime/identity/routing';
import { isDeepStrictEqual } from 'node:util';

import type { StoredCredentials } from '@/persistence';
import type { AccountEncryptionCurrentnessResponse } from '@happier-dev/protocol';
import { readAccountEncryptionCurrentnessForRead } from '@/api/client/accountEncryptionCurrentnessObservation';
import { withCliReadRecoveryHistory } from '@/api/client/accountKvJsonTransport';
import { readHttpStatus } from '@/api/client/httpStatusError';
import { fetchSessionById, type RawSessionRecord } from '@/session/transport/http/sessionsHttp';
import {
  openSessionForRead,
  tryDecryptSessionOwnerMetadataView,
} from '@/session/transport/encryption/sessionEncryptionContext';
import {
  canonicalizeLinkedExternalSessionSource,
  readExternalAgentSurfaceRuntimeDescriptorV1,
  resolveExternalSessionLinkIdentity,
} from '@/agent/runtime/bridges/session/externalSessionSourceCanonicalization';
import {
  metadataProvesHostedExternalSessionIdentity,
} from '@/api/session/external/linking/hostedExternalSessionIdentity';
import {
  resolveExternalSessionSourceKeyOwner,
} from '@/session/external/resolveExternalSessionSourceKeyOwner';
import type { ExternalSessionExecutionSurface } from '@/session/external/providerOps';
import type { ExternalSessionSourceKeyOwner } from '@/plugins/projection/registry/externalSessionSources';
import { externalSessionSourcesAgree } from '@/session/external/sourceIdentity';
import { refreshExistingExternalSessionMetadataIfNeeded } from '@/api/session/external/linking/linkedMetadata';
import { resolveLinkedExternalSessionQualifiedIdentity } from '@/api/session/external/linking/qualifiedLinkIdentity';
import { resolveCurrentExternalSessionAgentIdentity } from '@/api/session/external/linking/qualifiedLinkIdentityRegistry';

type LoadLinkedExternalSessionDeps = Readonly<{
  resolveExternalSessionProviderOps?: (
    agentId: ExternalSessionsAgentId,
  ) => Promise<ExternalSessionExecutionSurface | null>;
  resolveExternalSessionSourceKeyOwner?: (
    agentId: ExternalSessionsAgentId,
    source: ExternalSessionsSource,
  ) => Promise<Pick<ExternalSessionSourceKeyOwner, 'sourceKey' | 'resolveSourceKey'> | null>;
  admitPersistedSourceBeforeCanonicalization?: (input: Readonly<{
    agentId: ExternalSessionsAgentId;
    machineId: string;
    remoteSessionId: string;
    source: ExternalSessionsSource;
  }>) => Promise<Readonly<{
    source: ExternalSessionsSource;
  }> | null>;
}>;

function applyRuntimeDescriptorSessionStateBinding(
  metadata: Readonly<Record<string, unknown>>,
  runtimeDescriptor: RuntimeDescriptorV1 | null,
): Record<string, unknown> {
  return applyRuntimeDescriptorSessionMetadata(
    metadata as Record<string, unknown>,
    runtimeDescriptor,
  );
}

function canonicalizeExternalSessionRuntimeDescriptorIngress(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return value;
  }

  const metadata = normalizeLinkedExternalSessionMetadataV1(value, 'stored') ?? value as Record<string, unknown>;
  const externalSession = readNonAuthoritativeLinkedExternalSessionV1FromMetadata(metadata);
  const runtimeDescriptor = readExternalAgentSurfaceRuntimeDescriptorV1(metadata);
  const canonicalMetadata = applyRuntimeDescriptorSessionStateBinding(
    metadata,
    runtimeDescriptor,
  );

  if (!externalSession || !runtimeDescriptor) {
    return canonicalMetadata;
  }

  const externalSessionWithRuntimeDescriptor = readNonAuthoritativeLinkedExternalSessionV1FromMetadata({
    externalSessionV1: applyRuntimeDescriptorSessionStateBinding(
      externalSession,
      runtimeDescriptor,
    ),
  });
  return externalSessionWithRuntimeDescriptor
    ? buildLinkedExternalSessionMetadataV1(canonicalMetadata, externalSessionWithRuntimeDescriptor)
    : canonicalMetadata;
}

export type LoadedLinkedExternalSession = Readonly<{
  rawSession: RawSessionRecord;
  metadata: Record<string, unknown>;
  sessionPath: string | null;
  agentId: ExternalSessionsAgentId;
  machineId: string;
  remoteSessionId: string;
  linkGeneration: string;
  source: ExternalSessionsSource;
  canonicalResolvedSourceKey?: string;
  linkData?: PluginAgentExternalSessionLinkData;
}>;

export type ExpectedCurrentExternalSessionLinkIdentity = Readonly<{
  agentId: ExternalSessionsAgentId;
  machineId: string;
  remoteSessionId: string;
  source: ExternalSessionsSource;
}>;

async function resolveExpectedCurrentLinkSourceKey(params: Readonly<{
  session: Pick<
    LoadedLinkedExternalSession,
    'agentId' | 'machineId' | 'remoteSessionId' | 'source'
  >;
  expected: ExpectedCurrentExternalSessionLinkIdentity;
}>, deps: LoadLinkedExternalSessionDeps = {}): Promise<{ sourceKey: string } | 'mismatch' | 'unavailable'> {
  if (
    !areSameAgentRoutingIdentity(params.session.agentId, params.expected.agentId)
    || params.session.machineId !== params.expected.machineId
    || params.session.remoteSessionId !== params.expected.remoteSessionId
  ) {
    return 'mismatch';
  }

  const resolveSourceKeyOwner = deps.resolveExternalSessionSourceKeyOwner
    ?? resolveExternalSessionSourceKeyOwner;
  try {
    const sourceKeyOwner = await resolveSourceKeyOwner(params.expected.agentId, params.expected.source);
    if (!sourceKeyOwner) return 'unavailable';
    const currentSourceKey = sourceKeyOwner.resolveSourceKey(params.session.source);
    if (currentSourceKey === null) return 'unavailable';
    return currentSourceKey === sourceKeyOwner.sourceKey
      ? { sourceKey: sourceKeyOwner.sourceKey }
      : 'mismatch';
  } catch {
    return 'unavailable';
  }
}

export type PersistedLinkedExternalSession = Readonly<{
  rawSession: RawSessionRecord;
  accountEncryptionMode: AccountEncryptionCurrentnessResponse['mode'];
  metadata: Record<string, unknown>;
  agentId: ExternalSessionsAgentId;
  machineId: string;
  remoteSessionId: string;
  linkGeneration: string;
  source: ExternalSessionsSource;
  linkData?: PluginAgentExternalSessionLinkData;
}>;

type PersistedLinkedExternalSessionReadResult =
  | Readonly<{ ok: true; session: PersistedLinkedExternalSession }>
  | Readonly<{
      ok: false;
      errorCode: 'invalid_request' | 'agent_unavailable';
      error: string;
    }>;

function inspectPersistedLinkedExternalSessionMetadata(metadata: Record<string, unknown> | null):
  | Readonly<{
      ok: true;
      metadata: Record<string, unknown>;
      linkedMetadataResolution: ReturnType<
        typeof resolveLinkedExternalSessionMetadataV1
      >;
      historyImportResolution: ReturnType<
        typeof resolveExternalHistoryImportV1FromMetadata
      >;
      direct: ReturnType<typeof readNonAuthoritativeLinkedExternalSessionV1FromMetadata>;
    }>
  | Readonly<{
      ok: false;
      errorCode: 'invalid_request' | 'agent_unavailable';
      error: string;
    }> {
  if (!metadata) {
    return {
      ok: false,
      errorCode: 'agent_unavailable',
      error: 'session_metadata_unavailable',
    };
  }
  const linkedMetadataResolution =
    resolveLinkedExternalSessionMetadataV1(metadata, 'stored');
  const historyImportResolution =
    resolveExternalHistoryImportV1FromMetadata(metadata, 'stored');
  if (historyImportResolution.state === 'invalid') {
    return {
      ok: false,
      errorCode: 'invalid_request',
      error: historyImportResolution.error,
    };
  }
  if (
    !linkedMetadataResolution.ok
    && linkedMetadataResolution.error
      === 'linked_session_reconciliation_required'
  ) {
    return {
      ok: false,
      errorCode: 'invalid_request',
      error: 'linked_session_reconciliation_required',
    };
  }

  const canonicalizedIngress =
    canonicalizeExternalSessionRuntimeDescriptorIngress(metadata);
  if (
    !canonicalizedIngress
    || typeof canonicalizedIngress !== 'object'
    || Array.isArray(canonicalizedIngress)
  ) {
    return {
      ok: false,
      errorCode: 'invalid_request',
      error: 'session_is_not_external',
    };
  }
  const parsedMetadata = canonicalizedIngress as Record<string, unknown>;
  return {
    ok: true,
    metadata: parsedMetadata,
    linkedMetadataResolution,
    historyImportResolution,
    direct: readNonAuthoritativeLinkedExternalSessionV1FromMetadata(parsedMetadata),
  };
}

export function readPersistedLinkedExternalSessionFromAdmission(
  admitted: OwnedExternalSessionRecord,
  machineId?: string,
): PersistedLinkedExternalSessionReadResult {
  const inspected = inspectPersistedLinkedExternalSessionMetadata(admitted.ownerMetadata);
  if (!inspected.ok) return inspected;
  if (!inspected.linkedMetadataResolution.ok) {
    return {
      ok: false,
      errorCode: 'invalid_request',
      error: inspected.linkedMetadataResolution.error
        === 'linked_session_invalid'
        ? 'linked_session_metadata_invalid'
        : 'session_is_not_external',
    };
  }
  const direct = inspected.direct;
  if (!direct || direct.linkedAtMs === undefined) {
    return {
      ok: false,
      errorCode: 'invalid_request',
      error: 'session_is_not_external',
    };
  }
  if (
    typeof machineId === 'string'
    && machineId.trim().length > 0
    && direct.machineId !== machineId
  ) {
    return {
      ok: false,
      errorCode: 'invalid_request',
      error: 'machine_mismatch',
    };
  }
  return {
    ok: true,
    session: {
      rawSession: admitted.rawSession,
      accountEncryptionMode: admitted.accountEncryptionMode,
      metadata: inspected.metadata,
      agentId: direct.agentId,
      machineId: direct.machineId,
      remoteSessionId: direct.remoteSessionId,
      linkGeneration: String(direct.linkedAtMs),
      source: direct.source,
      ...(direct.linkData === undefined
        ? {}
        : { linkData: direct.linkData }),
    },
  };
}

async function fetchSessionRecordWithEncryptionMode(params: Readonly<{
  credentials: StoredCredentials;
  sessionId: string;
  accountEncryptionCurrentness?: AccountEncryptionCurrentnessResponse;
  signal?: AbortSignal;
  deadlineAtMs?: number;
  waitForAccountReconnect?: true;
  treatAccessRefusalAsMissing?: true;
}>): Promise<
  | Readonly<{
      ok: true;
      rawSession: RawSessionRecord;
      accountEncryptionMode: AccountEncryptionCurrentnessResponse['mode'];
      accountEncryptionCurrentness: AccountEncryptionCurrentnessResponse;
    }>
  | Readonly<{ ok: false; errorCode: 'invalid_request' | 'agent_unavailable'; error: string }>
> {
  let rawSession: RawSessionRecord | null;
  let accountEncryptionCurrentness: AccountEncryptionCurrentnessResponse;
  try {
    const fetchSession = () => fetchSessionById({
      reason: 'session-control',
      token: params.credentials.token,
      sessionId: params.sessionId,
      ...(params.signal ? { signal: params.signal } : {}),
      ...(params.deadlineAtMs === undefined
        ? {}
        : { deadlineAtMs: params.deadlineAtMs }),
    }).catch(error => {
      const status = params.treatAccessRefusalAsMissing ? readHttpStatus(error) : null;
      if (status === 401 || status === 403) return null;
      throw error;
    });
    const readCurrentness = () => params.accountEncryptionCurrentness ?? readAccountEncryptionCurrentnessForRead({
      credentials: params.credentials, token: params.credentials.token,
      ...(params.signal ? { signal: params.signal } : {}),
      ...(params.waitForAccountReconnect ? { waitForReconnect: true } : {}),
    });
    if (params.waitForAccountReconnect) {
      // The daemon may still be reconnecting when the runner commits its native identity.
      accountEncryptionCurrentness = await readCurrentness();
      rawSession = await fetchSession();
    } else {
      [rawSession, accountEncryptionCurrentness] = await Promise.all([fetchSession(), readCurrentness()]);
    }
  } catch {
    return {
      ok: false,
      errorCode: 'agent_unavailable',
      error: 'session_load_unavailable',
    };
  }
  if (!rawSession) {
    return {
      ok: false,
      errorCode: 'invalid_request',
      error: 'session_not_found',
    };
  }
  return {
    ok: true,
    rawSession,
    accountEncryptionMode: accountEncryptionCurrentness.mode,
    accountEncryptionCurrentness,
  };
}

type ExternalSessionViewerLink = Readonly<{
  linkedAtMs: number;
  identity: ExpectedCurrentExternalSessionLinkIdentity;
}> | null;

export function admitExternalSessionViewerLink(loaded: LoadedLinkedExternalSession): ExternalSessionViewerLink {
  const direct = readNonAuthoritativeLinkedExternalSessionV1FromMetadata(loaded.metadata);
  if (direct?.linkedAtMs === undefined) return null;
  const { linkedAtMs, agentId, machineId, remoteSessionId, source } = direct;
  return { linkedAtMs, identity: { agentId, machineId, remoteSessionId, source } };
}

/** Checks the admitted link at renewal without reopening its native source. */
export async function readExternalSessionViewerLinkCurrentness(params: Readonly<{
  credentials: StoredCredentials;
  sessionId: string;
  admitted: ExternalSessionViewerLink;
  expectedIdentity: ExpectedCurrentExternalSessionLinkIdentity;
}>): Promise<'current' | 'retired' | 'unavailable'> {
  const { admitted, expectedIdentity, credentials } = params;
  const owned = await authenticateOwnedExternalSessionRecord({
    credentials, sessionId: params.sessionId, treatAccessRefusalAsMissing: true,
  });
  if (!owned.ok) return owned.error === 'session_not_found' ? 'retired' : 'unavailable';
  const inspected = inspectPersistedLinkedExternalSessionMetadata(owned.ownerMetadata);
  if (!inspected.ok) return 'unavailable';

  if (admitted) {
    const current = inspected.direct;
    if (!current || current.linkedAtMs !== admitted.linkedAtMs) return 'retired';
    const source = await resolveExpectedCurrentLinkSourceKey({ session: current, expected: admitted.identity });
    if (source === 'unavailable') return 'unavailable';
    return source === 'mismatch' ? 'retired' : 'current';
  }

  const { rawSession } = owned;
  return metadataProvesHostedExternalSessionIdentity({
    metadata: inspected.metadata,
    currentStorageState: rawSession.currentStorageState,
    currentStorageStateWasOmitted: !Object.hasOwn(rawSession, 'currentStorageState'),
    expected: expectedIdentity,
  }) ? 'current' : 'retired';
}

export type RetainedNativeExternalSession = Readonly<{
  rawSession: RawSessionRecord;
  accountEncryptionCurrentness: AccountEncryptionCurrentnessResponse;
  inspected: Extract<ReturnType<typeof inspectPersistedLinkedExternalSessionMetadata>, { ok: true }>;
  source: ExternalSessionsSource;
}>;

/** Use the owner-private record before a provider can see a retained source. */
export async function readRetainedNativeExternalSession(params: Readonly<{
  credentials: StoredCredentials;
  sessionId: string;
  expectedIdentity: ExpectedCurrentExternalSessionLinkIdentity;
  accountEncryptionCurrentness?: AccountEncryptionCurrentnessResponse;
  signal?: AbortSignal;
  deadlineAtMs?: number;
  requireLinked?: boolean;
}>): Promise<Readonly<{ ok: true; session: RetainedNativeExternalSession }> | Exclude<PersistedLinkedExternalSessionReadResult, { ok: true }>> {
  const fetched = await authenticateOwnedExternalSessionRecord(params);
  if (!fetched.ok) return fetched;
  const inspected = inspectPersistedLinkedExternalSessionMetadata(fetched.ownerMetadata);
  if (!inspected.ok) return inspected;
  const { direct, metadata } = inspected;
  const exact = deriveLinkFromHostedMetadata(metadata, { requireExactSource: true });
  const expected = params.expectedIdentity;
  if (fetched.rawSession.currentStorageState !== 'machine_only' || !exact
      || exact.machineId !== expected.machineId || !areSameAgentRoutingIdentity(exact.agentId, expected.agentId)
      || exact.remoteSessionId !== expected.remoteSessionId) {
    return { ok: false, errorCode: 'invalid_request', error: 'linked_session_identity_mismatch' };
  }
  const linked = direct?.linkedAtMs === undefined ? null : direct;
  if (linked && (linked.machineId !== exact.machineId || !areSameAgentRoutingIdentity(linked.agentId, exact.agentId)
      || linked.remoteSessionId !== exact.remoteSessionId || !externalSessionSourcesAgree(exact.source, linked.source))) {
    return { ok: false, errorCode: 'invalid_request', error: 'linked_session_identity_mismatch' };
  }
  const source = linked?.source ?? exact.source;
  const requestedMatches = isDeepStrictEqual(expected.source, source)
    || (!params.requireLinked && isDeepStrictEqual(expected.source, exact.source));
  if ((params.requireLinked && !linked) || !requestedMatches) {
    return { ok: false, errorCode: 'invalid_request', error: 'linked_session_identity_mismatch' };
  }
  return { ok: true, session: {
    rawSession: fetched.rawSession,
    accountEncryptionCurrentness: fetched.accountEncryptionCurrentness,
    inspected,
    source,
  } };
}

type OwnedExternalSessionRecord = Readonly<{
  rawSession: RawSessionRecord;
  accountEncryptionMode: AccountEncryptionCurrentnessResponse['mode'];
  accountEncryptionCurrentness: AccountEncryptionCurrentnessResponse;
  ownerMetadata: Record<string, unknown>;
}>;

/**
 * Narrow operation-admission authentication: prove only that the caller can
 * read the Session and its owner metadata — the same authorization gate the
 * full link load applies — without parsing or requiring the mutable current
 * external link. Durable operation replay/conflict may run against this gate
 * before link resolution without becoming an idempotency oracle.
 */
export async function authenticateOwnedExternalSessionRecord(params: Readonly<{
  credentials: StoredCredentials;
  sessionId: string;
  accountEncryptionCurrentness?: AccountEncryptionCurrentnessResponse;
  signal?: AbortSignal;
  deadlineAtMs?: number;
  waitForAccountReconnect?: true;
  treatAccessRefusalAsMissing?: true;
}>): Promise<
  | (Readonly<{ ok: true }> & OwnedExternalSessionRecord)
  | Readonly<{ ok: false; errorCode: 'invalid_request' | 'agent_unavailable'; error: string }>
> {
  const fetched = await fetchSessionRecordWithEncryptionMode(params);
  if (!fetched.ok) return fetched;
  const input = { ...fetched, credentials: params.credentials };
  let ownerMetadata: Record<string, unknown> | null;
  try {
    params.signal?.throwIfAborted();
    ownerMetadata = fetched.accountEncryptionCurrentness.rotatedContentKeyFingerprint
      ? await withCliReadRecoveryHistory({
          credentials: params.credentials,
          admittedCurrentness: fetched.accountEncryptionCurrentness,
          ...(params.signal ? { signal: params.signal } : {}),
        }, async history => (await openSessionForRead({ ...input, history })).ownerMetadata)
      : tryDecryptSessionOwnerMetadataView(input);
    params.signal?.throwIfAborted();
  } catch {
    return { ok: false, errorCode: 'agent_unavailable', error: 'session_load_unavailable' };
  }
  if (!ownerMetadata) {
    return {
      ok: false,
      errorCode: 'agent_unavailable',
      error: 'session_metadata_unavailable',
    };
  }
  return { ...fetched, ownerMetadata };
}

export async function loadPersistedLinkedExternalSession(params: Readonly<{
  credentials: StoredCredentials;
  sessionId: string;
  machineId?: string;
  expectedIdentity?: ExpectedCurrentExternalSessionLinkIdentity;
  signal?: AbortSignal;
  deadlineAtMs?: number;
}>): Promise<PersistedLinkedExternalSessionReadResult> {
  const admitted = await authenticateOwnedExternalSessionRecord(params);
  if (!admitted.ok) return admitted;
  const loaded = readPersistedLinkedExternalSessionFromAdmission(admitted, params.machineId);
  if (
    !loaded.ok
    || !params.expectedIdentity
    || typeof await resolveExpectedCurrentLinkSourceKey({
      session: loaded.session,
      expected: params.expectedIdentity,
    }) === 'object'
  ) {
    return loaded;
  }
  return {
    ok: false,
    errorCode: 'invalid_request',
    error: 'linked_session_identity_mismatch',
  };
}

export async function loadLinkedExternalSession(params: Readonly<{
  credentials: StoredCredentials;
  sessionId: string;
  accountEncryptionCurrentness?: AccountEncryptionCurrentnessResponse;
  machineId?: string;
  expectedIdentity?: ExpectedCurrentExternalSessionLinkIdentity;
  signal?: AbortSignal;
  deadlineAtMs?: number;
  waitForAccountReconnect?: true;
}>, deps: LoadLinkedExternalSessionDeps = {}): Promise<
  | Readonly<{ ok: true; session: LoadedLinkedExternalSession }>
  | Readonly<{ ok: false; errorCode: 'invalid_request' | 'agent_unavailable'; error: string }>
> {
  const admitted = await authenticateOwnedExternalSessionRecord(params);
  if (!admitted.ok) return admitted;
  return await loadInspectedLinkedExternalSession(
    admitted.rawSession, inspectPersistedLinkedExternalSessionMetadata(admitted.ownerMetadata), params, deps,
  );
}

export async function loadLinkedExternalSessionFromRaw(params: Readonly<{
  credentials: StoredCredentials;
  rawSession: RawSessionRecord;
  accountEncryptionMode: AccountEncryptionCurrentnessResponse['mode'];
  machineId?: string;
  expectedIdentity?: ExpectedCurrentExternalSessionLinkIdentity;
  signal?: AbortSignal;
  persistedSession?: PersistedLinkedExternalSession;
  retainedNativeSession?: RetainedNativeExternalSession;
}>, deps: LoadLinkedExternalSessionDeps = {}): Promise<
  | Readonly<{ ok: true; session: LoadedLinkedExternalSession }>
  | Readonly<{ ok: false; errorCode: 'invalid_request' | 'agent_unavailable'; error: string }>
> {
  const rawSession = params.rawSession;
  const inspected = params.retainedNativeSession?.rawSession === rawSession
    ? params.retainedNativeSession.inspected
    : params.persistedSession && params.persistedSession.rawSession === rawSession
    ? {
        ok: true as const,
        metadata: params.persistedSession.metadata,
        linkedMetadataResolution: { ok: true as const } as ReturnType<typeof resolveLinkedExternalSessionMetadataV1>,
        historyImportResolution: { state: 'absent' as const } as ReturnType<typeof resolveExternalHistoryImportV1FromMetadata>,
        direct: readNonAuthoritativeLinkedExternalSessionV1FromMetadata(params.persistedSession.metadata),
      }
    : inspectPersistedLinkedExternalSessionMetadata(tryDecryptSessionOwnerMetadataView(params));
  return await loadInspectedLinkedExternalSession(rawSession, inspected, params, deps);
}

/**
 * Links made in release 0.2 name neither the Agent's plugin nor every detail of the source, which reading,
 * Take over, Import and Continue need. Opening such a link completes it exactly as linking it again from the
 * list does. A link no installed Agent answers for stays as it is.
 */
async function completeReleasedLink(params: Readonly<{
  credentials: StoredCredentials;
  sessionId: string;
  metadata: Record<string, unknown>;
  link: LinkedExternalSessionV1;
  source: ExternalSessionsSource;
  signal?: AbortSignal;
}>, deps: LoadLinkedExternalSessionDeps): Promise<Extract<Awaited<ReturnType<typeof authenticateOwnedExternalSessionRecord>>, { ok: true }> | null> {
  const { credentials, link, sessionId, signal } = params;
  const { agentId, machineId, remoteSessionId } = link;
  const named = await resolveLinkedExternalSessionQualifiedIdentity(link, {
    resolveCurrentAgent: resolveCurrentExternalSessionAgentIdentity,
  });
  if (!named.ok || !named.link.qualifiedIdentity) return null;
  const runtimeDescriptor = readExternalAgentSurfaceRuntimeDescriptorV1(params.metadata);
  const identity = await resolveExternalSessionLinkIdentity({
    agentId, remoteSessionId, source: params.source, runtimeDescriptor, metadata: params.metadata,
    ...(signal ? { signal } : {}),
  }, deps.resolveExternalSessionProviderOps
    ? { resolveExternalSessionProviderOps: deps.resolveExternalSessionProviderOps }
    : {});
  const sourceKeyOwner = await resolveExternalSessionSourceKeyOwner(agentId, identity.source);
  if (!sourceKeyOwner) return null;
  const accountEncryptionCurrentness = await readAccountEncryptionCurrentnessForRead({
    credentials, token: credentials.token, ...(signal ? { signal } : {}),
  });
  await refreshExistingExternalSessionMetadataIfNeeded({
    credentials,
    accountEncryptionCurrentness,
    sessionId,
    tag: typeof params.metadata.tag === 'string' ? params.metadata.tag : '',
    machineId,
    agentId,
    remoteSessionId,
    source: identity.source,
    qualifiedIdentity: named.link.qualifiedIdentity,
    runtimeDescriptor: identity.runtimeDescriptor ?? runtimeDescriptor,
    sessionStateUpdates: identity.sessionStateUpdates,
    vendorMetadata: identity.vendorMetadata,
    externalSessionMetadata: identity.externalSessionMetadata,
    resolveSourceKey: sourceKeyOwner.resolveSourceKey,
    expectedCurrentLink: link,
    nowMs: Date.now(),
    ...(signal ? { signal } : {}),
  });
  const completed = await authenticateOwnedExternalSessionRecord({
    credentials, sessionId, accountEncryptionCurrentness, ...(signal ? { signal } : {}),
  });
  return completed.ok ? completed : null;
}

async function loadInspectedLinkedExternalSession(
  rawSession: RawSessionRecord,
  inspected: ReturnType<typeof inspectPersistedLinkedExternalSessionMetadata>,
  params: Readonly<{ credentials: StoredCredentials; machineId?: string; expectedIdentity?: ExpectedCurrentExternalSessionLinkIdentity; signal?: AbortSignal }>,
  deps: LoadLinkedExternalSessionDeps,
): Promise<
  | Readonly<{ ok: true; session: LoadedLinkedExternalSession }>
  | Readonly<{ ok: false; errorCode: 'invalid_request' | 'agent_unavailable'; error: string }>
> {
  if (!inspected.ok) return inspected;
  const {
    direct,
    historyImportResolution,
    linkedMetadataResolution,
    metadata: parsedMetadata,
  } = inspected;
  if (!direct || direct.linkedAtMs === undefined) {
    const hostedIdentity = params.expectedIdentity;
    if (
      !hostedIdentity
      || linkedMetadataResolution.ok
      || linkedMetadataResolution.error !== 'linked_session_not_found'
      || historyImportResolution.state === 'valid'
      || !metadataProvesHostedExternalSessionIdentity({
        metadata: parsedMetadata,
        currentStorageState: rawSession.currentStorageState,
        currentStorageStateWasOmitted:
          !Object.prototype.hasOwnProperty.call(
            rawSession,
            'currentStorageState',
          ),
        expected: hostedIdentity,
      })
    ) {
      return { ok: false, errorCode: 'invalid_request', error: 'session_is_not_external' };
    }

    const runtimeDescriptorV1 =
      readRuntimeDescriptorV1FromMetadata(parsedMetadata);
    const admitted = deps.admitPersistedSourceBeforeCanonicalization
      ? await deps.admitPersistedSourceBeforeCanonicalization({
          agentId: hostedIdentity.agentId,
          machineId: hostedIdentity.machineId,
          remoteSessionId: hostedIdentity.remoteSessionId,
          source: hostedIdentity.source,
        })
      : null;
    if (deps.admitPersistedSourceBeforeCanonicalization && !admitted) {
      return {
        ok: false,
        errorCode: 'invalid_request',
        error: 'linked_session_source_not_current',
      };
    }
    // A hosted native Session has no persisted external-link bag. Resolve its
    // current native identity before synthesizing a private follow projection;
    // the linked normalizer below is only for an actual persisted link.
    const canonicalized = await resolveExternalSessionLinkIdentity({
      agentId: hostedIdentity.agentId,
      metadata: rawSession.currentStorageState === 'machine_only' && runtimeDescriptorV1
        ? { ...parsedMetadata, linkData: { runtimeDescriptorV1 } }
        : parsedMetadata,
      remoteSessionId: hostedIdentity.remoteSessionId,
      source: admitted?.source ?? hostedIdentity.source,
      signal: params.signal,
      ...(rawSession.currentStorageState === 'machine_only' ? {
        runtimeDescriptor: runtimeDescriptorV1,
        requireNativeProof: true,
      } : {}),
    }, deps.resolveExternalSessionProviderOps
      ? { resolveExternalSessionProviderOps: deps.resolveExternalSessionProviderOps }
      : {});
    const linkData = canonicalized.externalSessionMetadata?.linkData === undefined ? undefined
      : PluginAgentExternalSessionLinkDataSchema.parse(canonicalized.externalSessionMetadata.linkData);
    const hostedMetadata = buildLinkedExternalSessionMetadataV1(parsedMetadata, {
      v: 1,
      agentId: hostedIdentity.agentId,
      machineId: hostedIdentity.machineId,
      remoteSessionId: canonicalized.remoteSessionId,
      source: canonicalized.source,
      ...(runtimeDescriptorV1 ? { runtimeDescriptorV1 } : {}),
      ...(linkData === undefined ? {} : { linkData }),
    });
    const sessionPath =
      typeof parsedMetadata.path === 'string'
      && parsedMetadata.path.trim().length > 0
        ? parsedMetadata.path.trim()
        : null;
    const loadedSession: LoadedLinkedExternalSession = {
      rawSession,
      metadata: hostedMetadata,
      sessionPath,
      agentId: hostedIdentity.agentId,
      machineId: hostedIdentity.machineId,
      remoteSessionId: canonicalized.remoteSessionId,
      linkGeneration: rawSession.id,
      source: canonicalized.source,
      ...(linkData === undefined ? {} : { linkData }),
    };
    const source = await resolveExpectedCurrentLinkSourceKey({
      session: loadedSession,
      expected: hostedIdentity,
    }, deps);
    if (typeof source !== 'object') {
      return {
        ok: false,
        errorCode: 'invalid_request',
        error: 'linked_session_identity_mismatch',
      };
    }
    return {
      ok: true,
      session: { ...loadedSession, canonicalResolvedSourceKey: source.sourceKey },
    };
  }
  const normalizedMetadata = parsedMetadata;
  if (typeof params.machineId === 'string' && params.machineId.trim().length > 0 && direct.machineId !== params.machineId) {
    return { ok: false, errorCode: 'invalid_request', error: 'machine_mismatch' };
  }

  const sessionPath = typeof parsedMetadata.path === 'string' && parsedMetadata.path.trim().length > 0
    ? parsedMetadata.path.trim()
    : null;
  const admitted = deps.admitPersistedSourceBeforeCanonicalization
    ? await deps.admitPersistedSourceBeforeCanonicalization({
        agentId: direct.agentId,
        machineId: direct.machineId,
        remoteSessionId: direct.remoteSessionId,
        source: direct.source,
      })
    : null;
  if (deps.admitPersistedSourceBeforeCanonicalization && !admitted) {
    return {
      ok: false,
      errorCode: 'invalid_request',
      error: 'linked_session_source_not_current',
    };
  }
  let completionRefusal: unknown = null;
  if (!direct.qualifiedIdentity) {
    const completed = await completeReleasedLink({
      credentials: params.credentials,
      sessionId: rawSession.id,
      metadata: parsedMetadata,
      link: direct,
      source: admitted?.source ?? direct.source,
      ...(params.signal ? { signal: params.signal } : {}),
    }, deps).catch((error: unknown) => {
      // A link that is readable as it stands still opens; otherwise this is why it can't be opened.
      completionRefusal = error;
      return null;
    });
    const next = completed ? inspectPersistedLinkedExternalSessionMetadata(completed.ownerMetadata) : null;
    if (completed && next?.ok && next.direct?.qualifiedIdentity) {
      const expected = params.expectedIdentity;
      // The caller still holds the link as it was before this opening completed it.
      const expectsReleasedLink = expected
        && typeof await resolveExpectedCurrentLinkSourceKey({ session: direct, expected }, deps) === 'object';
      return await loadInspectedLinkedExternalSession(completed.rawSession, next, {
        ...params,
        ...(expectsReleasedLink ? { expectedIdentity: { ...expected, source: next.direct.source } } : {}),
      }, deps);
    }
  }
  const canonicalized = await canonicalizeLinkedExternalSessionSource({
    agentId: direct.agentId,
    metadata: normalizedMetadata,
    remoteSessionId: direct.remoteSessionId,
    source: admitted?.source ?? direct.source,
  }, deps.resolveExternalSessionProviderOps
    ? { resolveExternalSessionProviderOps: deps.resolveExternalSessionProviderOps }
    : {}).catch((error: unknown) => { throw completionRefusal ?? error; });
  const loadedSession: LoadedLinkedExternalSession = {
    rawSession,
    metadata: normalizedMetadata,
    sessionPath,
    agentId: direct.agentId,
    machineId: direct.machineId,
    remoteSessionId: canonicalized.remoteSessionId,
    linkGeneration: String(direct.linkedAtMs),
    source: canonicalized.source,
    ...(direct.linkData === undefined
      ? {}
      : { linkData: direct.linkData }),
  };
  if (!params.expectedIdentity) return { ok: true, session: loadedSession };
  const source = await resolveExpectedCurrentLinkSourceKey({
    session: loadedSession,
    expected: params.expectedIdentity,
  }, deps);
  if (typeof source !== 'object') {
    return {
      ok: false,
      errorCode: 'invalid_request',
      error: 'linked_session_identity_mismatch',
    };
  }
  return { ok: true, session: { ...loadedSession, canonicalResolvedSourceKey: source.sourceKey } };
}
