import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { ExternalSessionTranscriptPageResponseSchema } from '@happier-dev/protocol/sessions/external/daemonRpcV1';

import { callSessionRpc } from '@/session/transport/rpc/sessionRpc';
import { logger } from '@/ui/logger';
import type { ResolvedSessionTransportTarget } from './resolveSessionTransportContext';
import { decodeTranscriptBody } from './transcript/transcriptBodyDecoder';

type ConversationPage = Readonly<{ items: readonly Readonly<{ raw: unknown; createdAtMs?: number }>[]; nextCursor?: string | null; hasMore?: boolean }>;

/**
 * The last thing the Agent said to the message with this id. Happier writes the id into the text it gives the Agent
 * (`renderSessionInputContextBlockV1`), and the Agent keeps that text in its conversation.
 */
export async function selectOutsideReplyText(localId: string, readPage: (cursor: string | null) => Promise<ConversationPage>,
  sentAtMs = 0): Promise<string | null> {
  let answer: string | null = null;
  let cursor: string | null = null;
  for (;;) {
    const page = await readPage(cursor);
    for (const item of [...page.items].reverse()) {
      const said = decodeTranscriptBody(item.raw);
      if (said?.semanticRole === 'user') {
        if (said.text?.includes(localId)) return answer;
        // What came after this message belongs to it, not to an earlier one.
        answer = null;
      } else if (said?.semanticRole === 'assistant' && said.text && !said.sidechainId) {
        answer ??= said.text;
      }
    }
    // The rest of the conversation is from before the message was sent.
    if (page.items.some(item => item.createdAtMs !== undefined && item.createdAtMs < sentAtMs)) return null;
    if (!page.hasMore || !page.nextCursor || page.nextCursor === cursor) return null;
    cursor = page.nextCursor;
  }
}

/** Read the exact running Session through its normal transcript authority. */
export async function readOutsideTranscriptPage(params: Readonly<{
  token: string; target: ResolvedSessionTransportTarget; cursor?: string | null; maxItems?: number; signal?: AbortSignal;
}>) {
  const { target } = params;
  const call = { token: params.token, sessionId: target.sessionId, method: RPC_METHODS.TRANSCRIPT_PAGE,
    ...(params.signal ? { signal: params.signal } : {}) };
  const request = { sessionId: target.sessionId, maxBytes: 1_000_000,
    ...(params.cursor ? { cursor: params.cursor } : {}),
    ...(params.maxItems === undefined ? {} : { maxItems: params.maxItems }) };
  return ExternalSessionTranscriptPageResponseSchema.parse(target.mode === 'plain'
    ? await callSessionRpc({ ...call, request, mode: 'plain' })
    : await callSessionRpc({ ...call, request, mode: 'e2ee', ctx: target.ctx }));
}

/**
 * The reply of a Session whose messages the Home doesn't keep, asked of the running Session itself.
 * Null when it can't be read; the sender then learns only that the turn ended.
 */
export async function readOutsideReplyText(params: Readonly<{
  token: string; target: ResolvedSessionTransportTarget; localId: string; sentAtMs: number; signal?: AbortSignal;
}>): Promise<string | null> {
  try {
    return await selectOutsideReplyText(params.localId, async cursor => {
      const page = await readOutsideTranscriptPage({ ...params, cursor });
      if (!page.ok) throw new Error(`${page.errorCode}: ${page.error}`);
      return page;
    }, params.sentAtMs);
  } catch (error) {
    params.signal?.throwIfAborted();
    logger.debug('[SESSION REPLY] The running Session could not be read', { error: error instanceof Error ? error.message : String(error) });
    return null;
  }
}
