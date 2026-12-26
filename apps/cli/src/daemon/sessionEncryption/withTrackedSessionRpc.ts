import { isDeepStrictEqual } from 'node:util';
import { isRpcMethodNotAvailableError, readRpcErrorCode } from '@happier-dev/protocol/rpcErrors';
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { raceWithAbort } from '@happier-dev/cli-common/plugins/http';
import type { StoredCredentials } from '@/persistence';
import { resolveSessionTransportContext } from '@/session/services/resolveSessionTransportContext';
import { callSessionRpc } from '@/session/transport/rpc/sessionRpc';
import type { TrackedSession } from '../types';
import { isPidPlaceholderSessionId } from '../sessions/sessionTrackingKey';
import type { AdmittedRequesterSessionBootstrap } from './requesterSessionCredentials';
import type { RawSessionRecord } from '@/session/transport/http/sessionsHttp';
import { createSessionSystemRecordPayloadService } from '@/session/systemRecords/sessionSystemRecordPayloadService';
import { fetchSessionSystemRecord, upsertSessionSystemRecord } from '@/session/transport/http/sessionSystemRecordsHttp';
import { decodeBase64 } from '@/api/encryption';
import type { SessionAttachFilePayload } from '@/agent/runtime/sessionAttachPayload';

type ResolvedSessionTransport = Extract<Awaited<ReturnType<typeof resolveSessionTransportContext>>, { ok: true }>;
type SessionRpcEncryption = Readonly<{ mode: 'plain' } | { mode: 'e2ee'; ctx: Extract<ResolvedSessionTransport, { mode: 'e2ee' }>['ctx'] }>;
type SessionRpcCall = (method: string, request: unknown) => Promise<unknown>;

type TrackedSessionRpcInput = Readonly<{
  tracked: TrackedSession;
  credentials: StoredCredentials;
  custodianAccountId: string | null;
  serverId: string;
  machineId: string;
  serverHttpBaseUrl: string;
  requesterBootstrap?: Pick<AdmittedRequesterSessionBootstrap,
    'credentials' | 'attribution' | 'serverHttpBaseUrl' | 'getBoundSessionId' | 'isCurrent'>
    & Partial<Pick<AdmittedRequesterSessionBootstrap, 'savedSecretOperationContext'>>;
  isTrackedCurrent(): boolean;
  signal?: AbortSignal;
  /** Omission retains the transport default; null uses the caller's lifetime. */
  timeoutMs?: Parameters<typeof callSessionRpc>[0]['timeoutMs'];
  /** Exit settlement retains the owning Home lifetime after the stop caller retires. */
  retainedRecordSignal?: AbortSignal;
  /** Authenticated network boundary; production uses the incumbent transport. */
  callRpc?: typeof callSessionRpc;
  /**
   * `read`: the operation only opens this Session's content to read it, so the transport borrows
   * the held, push-updated Account observation (`resolveSessionTransportContext`). Operations that
   * seal, write or decide a stop omit it and keep the fresh witness. The Session record stays fresh.
   */
  usage?: 'read';
}>;

/**
 * RPC encryption context the daemon already opened for a tracked runner. It holds no Session
 * record (record facts are always read fresh), lives exactly as long as the tracked object and its
 * credential/Home identity. A failure from a reachable handler can invalidate the context.
 * The entry is the read itself, so callers that arrive while it runs wait for it instead of reading too.
 */
const retainedRpcEncryption = new WeakMap<TrackedSession, Readonly<{
  sessionId: string; token: string; serverHttpBaseUrl: string; encryption: Promise<SessionRpcEncryption | null>;
}>>();

/** A new tracked runner already has exact RPC material from its admitted create reply. */
export function retainCommittedTrackedSessionRpcContext(
  tracked: TrackedSession,
  owner: Readonly<{ sessionId: string; token: string; serverHttpBaseUrl: string }>,
  attach: SessionAttachFilePayload,
): void {
  const encryption: SessionRpcEncryption = attach.encryptionMode === 'plain' ? { mode: 'plain' } : {
    mode: 'e2ee',
    ctx: { encryptionKey: decodeBase64(attach.encryptionKeyBase64), encryptionVariant: attach.encryptionVariant },
  };
  retainedRpcEncryption.set(tracked, {
    sessionId: owner.sessionId, token: owner.token, serverHttpBaseUrl: owner.serverHttpBaseUrl,
    encryption: Promise.resolve(encryption),
  });
}

/** The live runner's exact admitted material, with no Account-envelope recovery. */
export async function readRetainedTrackedSessionRpcContext(input: Readonly<{
  tracked: TrackedSession; sessionId: string; token: string; serverHttpBaseUrl: string; signal?: AbortSignal;
}>): Promise<SessionRpcEncryption | null> {
  const held = retainedRpcEncryption.get(input.tracked);
  if (!held || held.sessionId !== input.sessionId || held.token !== input.token
    || held.serverHttpBaseUrl !== input.serverHttpBaseUrl) return null;
  return await raceWithAbort(held.encryption, input.signal);
}

type AdmittedTrackedSession = Readonly<{
  sessionId: string;
  credentials: StoredCredentials;
  serverHttpBaseUrl: string;
  isCurrent(): Promise<boolean>;
  isRecordCurrent(): Promise<boolean>;
}>;

/** A scoped Session can carry its requester in the admitted start alone. */
export function readTrackedSessionRequesterAttribution(tracked: TrackedSession) {
  return tracked.requesterWorkAttributionV1 ?? tracked.scopedSessionRequester?.attribution;
}

/** Without the requester's own context, the daemon's sign-in serves only its own Account's Sessions here. */
export function isCustodianTrackedSession(input: Pick<TrackedSessionRpcInput,
  'tracked' | 'custodianAccountId' | 'serverId' | 'machineId'>): boolean {
  const stamp = readTrackedSessionRequesterAttribution(input.tracked);
  return !!input.custodianAccountId && (!stamp || stamp.accountId === input.custodianAccountId
    && stamp.serverId === input.serverId && stamp.machineId === input.machineId);
}

export async function runAdmittedTrackedSession<T>(input: TrackedSessionRpcInput,
  run: (admitted: AdmittedTrackedSession) => Promise<T | null>): Promise<T | null> {
  const sessionId = input.tracked.happySessionId;
  if (!sessionId || isPidPlaceholderSessionId(sessionId)) return null;
  const requester = input.requesterBootstrap;
  const stamp = input.tracked.requesterWorkAttributionV1;
  if (!requester && !isCustodianTrackedSession(input)) return null;
  const authorityCurrent = async (signal: AbortSignal | undefined) => !signal?.aborted && input.isTrackedCurrent()
    && input.tracked.happySessionId === sessionId && (!requester
      || requester.getBoundSessionId() === sessionId && stamp !== undefined
        && isDeepStrictEqual(stamp, requester.attribution)
        && stamp.serverId === input.serverId && stamp.machineId === input.machineId
        && await requester.isCurrent());
  const isCurrent = () => authorityCurrent(input.signal);
  const isRecordCurrent = () => authorityCurrent(input.retainedRecordSignal ?? input.signal);
  if (!await isCurrent()) return null;
  const credentials = requester?.credentials ?? input.credentials;
  const serverHttpBaseUrl = requester?.serverHttpBaseUrl ?? input.serverHttpBaseUrl;
  return await runWithServerHttpBaseUrl(serverHttpBaseUrl,
    () => run({ sessionId, credentials, serverHttpBaseUrl, isCurrent, isRecordCurrent }));
}

function createTrackedSessionRpcCall(input: TrackedSessionRpcInput, admitted: AdmittedTrackedSession,
  encryption: SessionRpcEncryption, onFailure?: (error: unknown) => void): SessionRpcCall {
  return async (method, request) => {
    if (!await admitted.isCurrent()) throw new Error('requester_session_not_current');
    const rpc = { token: admitted.credentials.token, sessionId: admitted.sessionId, method, request,
      ...(input.timeoutMs === undefined ? {} : { timeoutMs: input.timeoutMs }),
      ...(input.signal ? { signal: input.signal } : {}) };
    const call = input.callRpc ?? callSessionRpc;
    try {
      return encryption.mode === 'plain'
        ? await call({ ...rpc, mode: 'plain' })
        : await call({ ...rpc, mode: 'e2ee', ctx: encryption.ctx });
    } catch (error) {
      onFailure?.(error);
      throw error;
    }
  };
}

const resolveTrackedSessionTransport = async (input: TrackedSessionRpcInput, admitted: AdmittedTrackedSession) => {
  const transport = await resolveSessionTransportContext({ reason: 'session-control', credentials: admitted.credentials,
    idOrPrefix: admitted.sessionId, exact: true, ...(input.signal ? { signal: input.signal } : {}),
    ...(input.usage ? { usage: input.usage } : {}) });
  return transport.ok && transport.sessionId === admitted.sessionId && await admitted.isCurrent() ? transport : null;
};

/** Existing exact-Session transport admission shared by observers and freshness hints; reads the Session record fresh. */
export async function withTrackedSessionRpc<T>(input: TrackedSessionRpcInput, operation: (callRpc: SessionRpcCall, access: Readonly<{
  credentials: StoredCredentials;
  serverHttpBaseUrl: string;
  sessionId: string;
  rawSession: RawSessionRecord;
  accountEncryptionMode: 'plain' | 'e2ee';
  /** The Account currentness this Session read admitted; a read's recovery-history lease is admitted from it. */
  accountEncryptionCurrentness: ResolvedSessionTransport['accountEncryptionCurrentness'];
  systemRecords: ReturnType<typeof createSessionSystemRecordPayloadService>;
  isRecordCurrent(): Promise<boolean>;
  isCurrent(): Promise<boolean>;
}>) => Promise<T>): Promise<T | null> {
  return await runAdmittedTrackedSession(input, async admitted => {
    const transport = await resolveTrackedSessionTransport(input, admitted);
    if (!transport) return null;
    const { credentials, sessionId, isRecordCurrent } = admitted;
    const systemRecords = createSessionSystemRecordPayloadService({ sessionId,
      getStoredContentEncryptionContext: () => transport.mode === 'plain' ? { mode: 'plain' } : transport,
      fetchSessionSystemRecord: async request => {
        if (!await isRecordCurrent()) throw new Error('requester_session_not_current');
        return await runWithServerHttpBaseUrl(admitted.serverHttpBaseUrl,
          () => fetchSessionSystemRecord({ token: credentials.token, sessionId, ...request }));
      },
      upsertSessionSystemRecord: async request => {
        if (!await isRecordCurrent()) throw new Error('requester_session_not_current');
        await runWithServerHttpBaseUrl(admitted.serverHttpBaseUrl,
          () => upsertSessionSystemRecord({ token: credentials.token, sessionId, ...request }));
      },
    });
    return await operation(createTrackedSessionRpcCall(input, admitted, transport), { credentials,
      serverHttpBaseUrl: admitted.serverHttpBaseUrl, sessionId, isCurrent: admitted.isCurrent,
      rawSession: transport.rawSession, accountEncryptionMode: transport.accountEncryptionCurrentness.mode,
      accountEncryptionCurrentness: transport.accountEncryptionCurrentness, systemRecords, isRecordCurrent });
  });
}

/**
 * Passive RPC observations that consume no Session record facts: reuse the RPC encryption context
 * held for this tracked runner instead of reading the Session record on every call.
 */
export async function withTrackedSessionRpcContext<T>(input: TrackedSessionRpcInput,
  operation: (callRpc: SessionRpcCall) => Promise<T>): Promise<T | null> {
  return await runAdmittedTrackedSession(input, async admitted => {
    const held = retainedRpcEncryption.get(input.tracked);
    let encryption = held && held.sessionId === admitted.sessionId && held.token === admitted.credentials.token
      && held.serverHttpBaseUrl === admitted.serverHttpBaseUrl ? held.encryption : null;
    if (!encryption) {
      // Shared with whoever asks meanwhile, so one caller leaving does not end it.
      encryption = resolveSessionTransportContext({ reason: 'session-control', credentials: admitted.credentials,
        idOrPrefix: admitted.sessionId, exact: true, ...(input.usage ? { usage: input.usage } : {}) })
        .then(transport => !transport.ok || transport.sessionId !== admitted.sessionId ? null
          : transport.mode === 'plain' ? { mode: 'plain' } : { mode: 'e2ee', ctx: transport.ctx });
      // A guest's separately lent bearer must never displace the signed runner's admission.
      if (!held || !input.tracked.scopedSessionRequester?.start) {
        retainedRpcEncryption.set(input.tracked, { sessionId: admitted.sessionId, token: admitted.credentials.token,
          serverHttpBaseUrl: admitted.serverHttpBaseUrl, encryption });
      }
    }
    const entry = encryption;
    const drop = () => { if (retainedRpcEncryption.get(input.tracked)?.encryption === entry) retainedRpcEncryption.delete(input.tracked); };
    void entry.then(value => { if (!value) drop(); }, drop);
    const opened = await raceWithAbort(entry, input.signal);
    if (!opened || !await admitted.isCurrent()) return null;
    return await operation(createTrackedSessionRpcCall(input, admitted, opened, error => {
      // The key is in question only when the runner could have used it. It could not when the caller left, when
      // the local connection failed, or when the runner isn't connected or hasn't registered its handler yet.
      if (input.signal?.aborted || (error as NodeJS.ErrnoException | null)?.syscall === 'connect'
        || readRpcErrorCode(error) === 'target_unavailable' || isRpcMethodNotAvailableError(error)) return;
      drop();
    }));
  });
}
