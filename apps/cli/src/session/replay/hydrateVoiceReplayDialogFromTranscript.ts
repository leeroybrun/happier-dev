import { normalizeVoiceAgentTurnTranscriptText, type HappierReplayDialogItem } from '@happier-dev/agents';
import type { BackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { SessionSynopsisV1Schema } from '@happier-dev/protocol/messages/structured/sessionSynopsisV1';
import { VoiceAgentTurnV1Schema } from '@happier-dev/protocol/messages/structured/voiceAgentTurnV1';

import { isAuthenticationError } from '@/api/client/httpStatusError';
import { resolveServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { readServerFeaturesSnapshotForRead } from '@/features/serverFeaturesSnapshotStore';
import type { StoredCredentials } from '@/persistence';
import { fetchSessionById } from '@/session/transport/http/sessionsHttp';
import { decryptTranscriptRows } from '@/session/replay/decryptTranscriptRows';
import { fetchEncryptedTranscriptMessages } from '@/session/replay/fetchEncryptedTranscriptMessages';
import { extractSemanticTranscriptItemFromDecryptedPayload } from '@/session/services/transcript/extractSemanticTranscriptItem';
import { fetchLatestMemorySynopsisSystemRecord } from '@/session/systemRecords/memory/fetchMemorySystemRecords';
import {
  resolveSessionEncryptionContextFromCredentials,
  resolveSessionStoredContentEncryptionMode,
  tryDecryptSessionMetadata,
  type SessionEncryptionContext,
  type SessionStoredContentCryptoContext,
  type SessionStoredContentEncryptionMode,
} from '@/session/transport/encryption/sessionEncryptionContext';

import { readReplaySourceAgentTargetKey } from './readReplaySourceAgentTargetKey';

function truncateReplayText(text: string, maxTextChars?: number): string {
  const normalizedMax =
    typeof maxTextChars === 'number' && Number.isFinite(maxTextChars) && maxTextChars > 0
      ? Math.max(1, Math.min(50_000, Math.floor(maxTextChars)))
      : 50_000;
  if (text.length <= normalizedMax) return text;
  const suffix = '...[truncated]';
  if (normalizedMax <= suffix.length) {
    return text.slice(0, normalizedMax);
  }
  return text.slice(0, normalizedMax - suffix.length) + suffix;
}

async function tryHydrateSynopsisFromSystemRecord(params: Readonly<{
  credentials: StoredCredentials;
  sessionId: string;
  encryptionMode: SessionStoredContentEncryptionMode;
  ctx: SessionEncryptionContext | null;
}>): Promise<string | null> {
  const synopsis = await fetchLatestMemorySynopsisSystemRecord({
    token: params.credentials.token,
    sessionId: params.sessionId,
    mode: params.encryptionMode,
    ...(params.encryptionMode === 'e2ee' && params.ctx ? { ctx: params.ctx } : {}),
  }).catch(() => null);
  const text = typeof synopsis?.synopsis === 'string' ? synopsis.synopsis.trim() : '';
  return text.length > 0 ? text : null;
}

export async function hydrateVoiceReplayDialogFromTranscript(params: Readonly<{
  credentials: StoredCredentials;
  previousSessionId: string;
  transcriptEpoch: number;
  limit: number;
  maxTextChars?: number;
}>): Promise<{
  dialog: HappierReplayDialogItem[];
  sourceCutoffSeqInclusive: number;
  sourceAgentTargetKey: BackendTargetKeyV2 | null;
  synopsisText?: string | null;
  historyIncomplete: boolean;
} | null> {
  const serverUrl = resolveServerHttpBaseUrl();
  const serverFeaturesSnapshot = await readServerFeaturesSnapshotForRead({ serverUrl });
  const session = await fetchSessionById({
    reason: 'session-replay',
    token: params.credentials.token,
    sessionId: params.previousSessionId,
    serverUrl,
    serverFeaturesSnapshot,
  }).catch((error) => {
    if (isAuthenticationError(error)) throw error;
    return null;
  });
  if (!session) return null;

  const sessionSeq =
    typeof (session as any)?.seq === 'number' && Number.isFinite((session as any).seq) ? Math.max(0, Math.floor((session as any).seq)) : 0;

  const rows = await fetchEncryptedTranscriptMessages({
    token: params.credentials.token,
    sessionId: params.previousSessionId,
    limit: params.limit,
  }).catch((error) => {
    if (isAuthenticationError(error)) throw error;
    return null;
  });
  if (!rows) return null;

  const ctx = resolveSessionEncryptionContextFromCredentials(params.credentials, session as any);
  const encryptionMode = resolveSessionStoredContentEncryptionMode(session as any);
  if (encryptionMode === 'e2ee' && !ctx) return null;
  const sourceAgentTargetKey = readReplaySourceAgentTargetKey(tryDecryptSessionMetadata({
    credentials: params.credentials,
    rawSession: session,
    ...(ctx ? { ctx } : {}),
  }));
  // The established mode travels with the key, so the canonical opener can refuse a
  // row stored in the wrong envelope kind instead of replaying it as Voice context.
  const crypto: SessionStoredContentCryptoContext = encryptionMode === 'e2ee' && ctx
    ? { mode: 'e2ee', ctx }
    : { mode: 'plain', ctx: null };
  let historyIncomplete = false;
  const decryptedRows = decryptTranscriptRows({ crypto, rows, onUnreadableRow: () => { historyIncomplete = true; } });
  if (decryptedRows.length === 0) {
    return {
      dialog: [],
      historyIncomplete,
      sourceCutoffSeqInclusive: sessionSeq,
      sourceAgentTargetKey,
      synopsisText: await tryHydrateSynopsisFromSystemRecord({
        credentials: params.credentials,
        sessionId: params.previousSessionId,
        encryptionMode,
        ctx,
      }),
    };
  }

  const transcriptEpoch = Number.isFinite(params.transcriptEpoch) && params.transcriptEpoch >= 0
    ? Math.floor(params.transcriptEpoch)
    : 0;

  let bestSynopsis: { synopsis: string; updatedAtMs: number; seqTo: number } | null = null;
  const dialog: HappierReplayDialogItem[] = [];

  for (const row of decryptedRows) {
    const happier = row.meta && typeof row.meta === 'object' ? (row.meta as any).happier : null;
    if (happier?.kind === 'session_synopsis.v1') {
      const parsedSynopsis = SessionSynopsisV1Schema.safeParse(happier.payload);
      if (parsedSynopsis.success) {
        const candidate = parsedSynopsis.data;
        if (
          !bestSynopsis
          || candidate.updatedAtMs > bestSynopsis.updatedAtMs
          || (candidate.updatedAtMs === bestSynopsis.updatedAtMs && candidate.seqTo > bestSynopsis.seqTo)
        ) {
          bestSynopsis = candidate;
        }
      }
    }

    if (happier?.kind !== 'voice_agent_turn.v1') continue;
    const parsedTurn = VoiceAgentTurnV1Schema.safeParse(happier.payload);
    if (!parsedTurn.success || parsedTurn.data.epoch !== transcriptEpoch) continue;

    const extracted = extractSemanticTranscriptItemFromDecryptedPayload({
      decrypted: {
        role: row.role,
        content: row.content,
      },
      row: {
        seq: row.seq,
        createdAt: row.createdAtMs,
        messageRole: row.role,
      },
      index: dialog.length,
      options: {
        mode: 'transcript',
        transcriptRoles: ['user', 'assistant'],
        includeTools: false,
        includeReasoning: false,
        includeEvents: false,
        maxTextChars: params.maxTextChars,
      },
    });
    const text = normalizeVoiceAgentTurnTranscriptText(extracted.item?.text);
    if (!text) continue;

    dialog.push({
      role: parsedTurn.data.role === 'assistant' ? 'Assistant' : 'User',
      createdAt: row.createdAtMs,
      text: truncateReplayText(text, params.maxTextChars),
    });
  }

  dialog.sort((left, right) => left.createdAt - right.createdAt);
  const synopsisFromSystemRecord = await tryHydrateSynopsisFromSystemRecord({
    credentials: params.credentials,
    sessionId: params.previousSessionId,
    encryptionMode,
    ctx,
  });

  return {
    dialog,
    historyIncomplete,
    sourceCutoffSeqInclusive: sessionSeq,
    sourceAgentTargetKey,
    synopsisText: synopsisFromSystemRecord ?? (typeof bestSynopsis?.synopsis === 'string' && bestSynopsis.synopsis.trim().length > 0
      ? bestSynopsis.synopsis.trim()
      : null),
  };
}
