import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import WebSocket, { WebSocketServer } from 'ws';
import { defaultHappierVoicePersonaId, defaultHostedVoicePurpose, voiceHeartbeatGraceMs, voiceHeartbeatIntervalMs, type HappierVoicePersonaId, type HostedVoiceConversationStopCause, type HostedVoiceDeadlineCause, type HostedVoicePurpose } from '@happier-dev/protocol/voice/hostedVoice';
import type { Tts, TtsSession } from './adapters.js';
import { openVoiceSession, type Providers } from './session.js';
import { defaultVoiceBridgeLimits, type VoiceBridgeLimits } from './limits.js';
import { createProviderUsage, validateProviderBudget, type VoiceProviderBudget, type VoiceProviderUsage } from './usage.js';

export { createAssemblyAiStt, createCartesiaTts, createDeepgramStt, createGeminiLlm, createKokoroTts, createOpenAiCompatibleLlm, createOpenAiTts } from './adapters.js';
export type { Llm, LlmEvent, Message, Stt, SttEvent, Tool, ToolCall, Tts, VoiceInputPart } from './adapters.js';
export type { VoiceBridgeLimits } from './limits.js';
export type { VoiceProviderBudget, VoiceProviderUsage } from './usage.js';

// exp is the admitted budget deadline, in Unix seconds.
export type VerifiedVoiceLease = Readonly<{ leaseId: string; exp: number; personaId?: HappierVoicePersonaId; purpose?: HostedVoicePurpose; deadlineCause?: HostedVoiceDeadlineCause }>;
export type VoiceSessionAttestation = Readonly<{
  sessionId: string; leaseId: string; startedAtMs: number; endedAtMs: number; durationSeconds: number;
  providerUsage?: VoiceProviderUsage;
}>;
type LeaseSession = Pick<VoiceSessionAttestation, 'sessionId' | 'leaseId'>;
type LeaseUsage = LeaseSession & Pick<VoiceSessionAttestation, 'durationSeconds' | 'providerUsage'>;
export type VoiceLeaseCallbacks = {
  claimLease: (session: LeaseSession) => Promise<
    { ok: true; reservedSeconds: number; attestedDurationSeconds?: number; providerUsage?: VoiceProviderUsage; supportsImageInput?: true } |
    { ok: false; reason: 'not_found' | 'already_claimed' }
  >;
  heartbeatLease: (usage: LeaseUsage) => Promise<void | 'not_found'>;
  closeLease: (attestation: VoiceSessionAttestation) => Promise<void>;
};

const bearer = (header: string | undefined) => header?.match(/^Bearer (\S+)$/i)?.[1];
const realtimeProtocol = 'realtime';
const tokenProtocolPrefix = 'openai-insecure-api-key.';
export { voiceHeartbeatIntervalMs };

export function createVoiceRealtimeBridge(options: Omit<Providers, 'tts'> & VoiceLeaseCallbacks & {
  verifyLease: (bearerToken: string) => VerifiedVoiceLease | null | Promise<VerifiedVoiceLease | null>;
  limits?: Partial<VoiceBridgeLimits>;
  providerBudget?: VoiceProviderBudget;
  nativeGemini?: { pricedMedia: boolean };
} & ({ ttsForPersona: (personaId: HappierVoicePersonaId) => TtsSession; tts?: never }
  | { tts: Tts; ttsForPersona?: never })) {
  const limits = { ...defaultVoiceBridgeLimits, ...options.limits };
  validateProviderBudget(options.providerBudget ?? {});
  for (const [name, value] of Object.entries(limits)) {
    if (name === 'maxTtsCharsPerTurn' && value === undefined) continue;
    if (value === undefined || !Number.isSafeInteger(value) || value <= 0) {
      throw new Error(`${name} must be a positive integer`);
    }
  }
  const sockets = new WebSocketServer({
    noServer: true,
    maxPayload: limits.maxPayloadBytes,
    handleProtocols: protocols => protocols.has(realtimeProtocol) ? realtimeProtocol : false,
  });
  // Each lease's call here, until the Home knows its end: ends it and waits for that.
  const held = new Map<string, () => Promise<void>>();
  let closing = false;
  let pendingClaims = 0;
  const server = createServer((request, response) => {
    if (request.method === 'GET' && request.url === '/healthz') {
      response.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
      return;
    }
    response.writeHead(404).end();
  });

  server.on('upgrade', async (request, connection, head) => {
    const onError = () => connection.destroy();
    connection.on('error', onError);
    const reject = (status: string) => connection.end('HTTP/1.1 ' + status + '\r\nConnection: close\r\n\r\n');
    if (request.url?.split('?')[0] !== '/v1/realtime') { reject('404 Not Found'); return; }
    if (closing || sockets.clients.size + pendingClaims >= limits.maxConcurrentSessions) {
      reject('503 Service Unavailable');
      return;
    }
    const protocols = request.headers['sec-websocket-protocol']?.split(',').map(protocol => protocol.trim()) ?? [];
    const browserTokens = protocols.filter(protocol => protocol.startsWith(tokenProtocolPrefix));
    const token = bearer(request.headers.authorization) ?? (protocols.includes(realtimeProtocol) && browserTokens.length === 1
      ? browserTokens[0]!.slice(tokenProtocolPrefix.length) : undefined);
    pendingClaims++;
    let claim: Awaited<ReturnType<VoiceLeaseCallbacks['claimLease']>>;
    let deadline: number;
    let claimSentAt: number;
    let lease: LeaseSession;
    let purpose: HostedVoicePurpose;
    let personaId: HappierVoicePersonaId;
    let deadlineCause: HostedVoiceDeadlineCause | undefined;
    try {
      let claims: VerifiedVoiceLease | null = null;
      try { if (token) claims = await options.verifyLease(token); } catch { /* Invalid lease. */ }
      if (closing || connection.destroyed || !connection.writable) { connection.destroy(); return; }
      deadline = Math.floor((claims?.exp ?? 0) * 1000);
      if (!claims?.leaseId || !Number.isSafeInteger(deadline) || deadline <= Date.now()) { reject('401 Unauthorized'); return; }
      purpose = claims.purpose ?? defaultHostedVoicePurpose;
      personaId = claims.personaId ?? defaultHappierVoicePersonaId;
      deadlineCause = claims.deadlineCause;
      lease = { sessionId: randomUUID(), leaseId: claims.leaseId };
      // The token is the proof: this is the same call coming back, and its old network may never say goodbye.
      await held.get(lease.leaseId)?.();
      claimSentAt = Date.now();
      claim = await options.claimLease(lease);
    } catch {
      reject('503 Service Unavailable');
      return;
    } finally {
      pendingClaims--;
    }
    if (!claim.ok) {
      reject(claim.reason === 'already_claimed' ? '409 Conflict' : '404 Not Found');
      return;
    }
    const alreadyAttested = claim.attestedDurationSeconds ?? 0;
    const providerUsage = createProviderUsage(claim.providerUsage);
    const startedAtMs = Math.min(Date.now(), deadline);
    deadline = Math.min(deadline, startedAtMs + (claim.reservedSeconds - alreadyAttested) * 1000);
    const closeLease = (endedAtMs: number) => {
      const durationSeconds = Math.min(claim.reservedSeconds, alreadyAttested + Math.ceil((endedAtMs - startedAtMs) / 1000));
      return options.closeLease({ ...lease, startedAtMs, endedAtMs, durationSeconds, providerUsage: { ...providerUsage } }).catch(() => {});
    };
    if (closing || connection.destroyed || !connection.writable || Date.now() >= Math.min(deadline, claimSentAt + voiceHeartbeatGraceMs)) {
      void closeLease(startedAtMs);
      if (connection.writable) reject('503 Service Unavailable');
      return;
    }

    let upgraded = false;
    sockets.handleUpgrade(request, connection, head, socket => {
      upgraded = true;
      connection.removeListener('error', onError);
      let timer: ReturnType<typeof setTimeout>;
      let finished = false;
      let dispose: (() => void) | undefined;
      let heartbeat: Promise<void> | undefined;
      let heartbeatConfirmedAt = claimSentAt;
      let heardAt = startedAtMs;
      let checkedAt = startedAtMs;
      let settled = Promise.resolve();
      const liveDeadline = () => Math.min(deadline, heartbeatConfirmedAt + voiceHeartbeatGraceMs);
      const heartbeatTimer = setInterval(() => {
        if (!stillAdmitted()) return;
        const sentAt = Date.now();
        if (heardAt < checkedAt) {
          // Not even a pong since the last report: the App's network is gone. It has its time to come back from now on.
          finish(sentAt);
          socket.terminate();
          return;
        }
        checkedAt = sentAt;
        socket.ping();
        if (heartbeat) return;
        const durationSeconds = Math.min(claim.reservedSeconds, alreadyAttested + Math.max(0, Math.floor((sentAt - startedAtMs) / 1000)));
        heartbeat = options.heartbeatLease({ ...lease, durationSeconds, providerUsage: { ...providerUsage } }).then(result => {
          if (finished) return;
          if (result === 'not_found') stop('voice_lease_expired', sentAt, 4001);
          else {
            // The request starts before Home updates the fence. Using its send time
            // also stops a partitioned replica before Home can accept a new socket.
            heartbeatConfirmedAt = sentAt;
            scheduleExpiry();
          }
        }).catch(() => {}).finally(() => { heartbeat = undefined; });
      }, voiceHeartbeatIntervalMs);
      const finish = (endedAt: number) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        clearInterval(heartbeatTimer);
        try { dispose?.(); } finally {
          // A call counts until it ends. Two reports without a sign of life end it, also when this process was late to look.
          const latestEnd = Math.min(deadline, heardAt + 2 * voiceHeartbeatIntervalMs);
          settled = closeLease(Math.max(startedAtMs, Math.min(endedAt, latestEnd))).finally(() => {
            if (held.get(lease.leaseId) === end) held.delete(lease.leaseId);
          });
        }
      };
      const sendFrame = (type: string, fields?: object) => {
        if (socket.readyState !== WebSocket.OPEN) return;
        const frame = JSON.stringify({ ...fields, type, event_id: randomUUID() });
        if (socket.bufferedAmount + Buffer.byteLength(frame) > limits.maxSocketBufferedBytes) {
          finish(Date.now());
          socket.terminate();
          return;
        }
        socket.send(frame);
      };
      const stop = (code: HostedVoiceConversationStopCause, endedAt: number, closeCode: number, diagnostic?: { status: number }) => {
        if (finished) return;
        console.warn('[voice-bridge] call ended:', code, ...(diagnostic ? [diagnostic] : []));
        try {
          finish(endedAt);
        } finally {
          sendFrame('error', { error: { code } });
          socket.close(closeCode, code);
        }
      };
      // An App still listening takes this close as final, so two of them can't take the call from each other in turns.
      const end = () => {
        stop('voice_lease_expired', Date.now(), 4001);
        return settled;
      };
      held.set(lease.leaseId, end);
      const expire = (expiredAt: number) => stop(
        expiredAt === deadline ? deadlineCause ?? 'voice_lease_expired' : 'voice_lease_expired',
        expiredAt,
        4001,
      );
      const stillAdmitted = () => {
        if (Date.now() >= liveDeadline()) expire(liveDeadline());
        return !finished;
      };
      const scheduleExpiry = () => {
        clearTimeout(timer);
        const remaining = liveDeadline() - Date.now();
        if (remaining <= 0) expire(liveDeadline());
        else timer = setTimeout(scheduleExpiry, Math.min(remaining, 2_147_483_647)); // Node's maximum timer delay.
      };
      socket.once('close', () => finish(Date.now()));
      socket.once('error', () => socket.terminate());
      socket.on('message', () => { if (stillAdmitted()) heardAt = Date.now(); });
      socket.on('pong', () => { heardAt = Date.now(); });
      const { stt, llm } = options;
      const tts = purpose === 'dictation' ? null : options.ttsForPersona
        ? options.ttsForPersona(personaId) : { synthesize: options.tts };
      const providers = { stt, llm, tts };
      dispose = openVoiceSession(socket, lease.sessionId, purpose, providers, limits, (type, fields) => {
        if (stillAdmitted()) sendFrame(type, fields);
      }, (code, diagnostic) => {
        if (stillAdmitted()) stop(code, Date.now(), 1008, diagnostic);
      }, providerUsage, options.providerBudget, options.nativeGemini && {
        imageInput: options.nativeGemini.pricedMedia && claim.supportsImageInput === true,
        audioInput: options.nativeGemini.pricedMedia,
      });
      if (finished) dispose();
      else scheduleExpiry();
    });
    if (!upgraded) void closeLease(startedAtMs);
  });
  return {
    server,
    close() {
      closing = true;
      for (const socket of sockets.clients) socket.terminate();
      sockets.close();
      server.close();
    },
  };
}
