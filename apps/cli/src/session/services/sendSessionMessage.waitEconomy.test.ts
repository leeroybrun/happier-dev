import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import axios from 'axios';
import { createSocketTransportAdapter } from '@happier-dev/sync-client';
import { createAccountEncryptionCurrentnessFixture, createSessionRecordFixture } from '@/testkit/backends/sessionFixtures';
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { HttpStatusError } from '@/api/client/httpStatusError';

type StubSocket = EventEmitter & {
  connected: boolean;
  connect: () => void;
  disconnect: () => void;
  close: () => void;
};

const sockets: StubSocket[] = [];

vi.mock('@/api/session/sockets', () => ({
  createSessionScopedSocketConnection: () => {
    const socket = Object.assign(new EventEmitter(), {
      connected: true,
      connect: () => { socket.connected = true; socket.emit('connect'); },
      disconnect: () => { socket.connected = false; },
      close: () => { socket.connected = false; },
    });
    sockets.push(socket);
    return { socket, transport: createSocketTransportAdapter(socket) };
  },
}));

afterEach(() => {
  sockets.length = 0;
  vi.restoreAllMocks();
});

describe('waitForSessionInputResult wait economy', () => {
  it.each([
    { scenario: 'ordinary input', inputSeq: 1, replyReadFailure: null },
    { scenario: 'steer committed after the incumbent answer', inputSeq: 3, replyReadFailure: null },
    { scenario: 'an authoritative Reply read refusal after delivery', inputSeq: 1, replyReadFailure: 401 },
    { scenario: 'a temporary Reply service failure after delivery', inputSeq: 1, replyReadFailure: 503 },
  ])('reuses one socket and settles the wait for $scenario', async ({ inputSeq, replyReadFailure }) => {
    const { waitForSessionInputResult } = await import('./sendSessionMessage');
    const sessionId = 'c333333333333333333333333';
    const localId = 'reply-wait-economy-1';
    const serverUrl = 'https://wait-economy.test';

    let pendingDiscarded = false;
    let replyErrorStatus: number | null = null;
    let replyOutcome: { kind: 'answer'; result: { sessionId: string; messageId: string } } | undefined;

    const counts = {
      pending: 0,
      reply: 0,
      byLocalId: 0,
      turns: 0,
      messages: 0,
    };

    const session = createSessionRecordFixture({
      id: sessionId,
      active: true,
      encryptionMode: 'plain',
      metadataLayoutVersion: 1,
      metadata: JSON.stringify({ v: 1 }),
      share: null,
      ownerMetadata: { t: 'plain', v: { v: 1, workspace: { path: '/repo', machineId: 'm1' } } },
    });

    vi.spyOn(axios, 'get').mockImplementation(async (url) => {
      const parsed = new URL(String(url));
      const path = parsed.pathname;
      if (path === '/v1/account/encryption/currentness') {
        return { status: 200, data: createAccountEncryptionCurrentnessFixture() };
      }
      if (path === `/v2/sessions/${sessionId}`) {
        return { status: 200, data: { session } };
      }
      if (path === `/v2/sessions/${sessionId}/pending`) {
        counts.pending++;
        return {
          status: 200,
          data: {
            pending: pendingDiscarded ? [] : [{ localId, status: 'pending', updatedAt: 1 }],
            pendingCount: pendingDiscarded ? 0 : 1,
            pendingVersion: pendingDiscarded ? 2 : 1,
          },
        };
      }
      if (path === `/v2/sessions/${sessionId}/messages/by-local-id/${localId}`) {
        counts.byLocalId++;
        return {
          status: 200,
          data: {
            message: {
              id: 'msg-user-1',
              localId,
              seq: inputSeq,
              createdAt: 1000,
              updatedAt: 1000,
              content: { t: 'plain', v: { role: 'user', content: { type: 'text', text: 'hello' } } },
            },
          },
        };
      }
      if (path === `/v2/sessions/${sessionId}/messages/by-local-id/${localId}/reply`) {
        counts.reply++;
        if (replyErrorStatus !== null) throw new HttpStatusError(replyErrorStatus, 'Reply read failed');
        return {
          status: 200,
          data: {
            v: 1,
            status: 'available',
            progress: {
              v: 1,
              mode: 'wait',
              disposition: 'observing',
              acceptedTurnId: 'turn-1',
              ...(replyOutcome ? { outcome: replyOutcome } : {}),
            },
          },
        };
      }
      if (path === `/v1/sessions/${sessionId}/turns`) {
        counts.turns++;
        return {
          status: 200,
          data: {
            turns: replyOutcome
              ? [{ turnId: 'turn-1', status: 'completed', userMessageSeqs: [1], finalAssistantMessageSeq: 2 }]
              : [{ turnId: 'turn-1', status: 'in_progress', userMessageSeqs: [1] }],
          },
        };
      }
      if (path === `/v1/sessions/${sessionId}/messages`) {
        counts.messages++;
        const includesAnswer = parsed.searchParams.get('messageId') === 'msg-assistant-2'
          || (!parsed.searchParams.has('messageId') && Number(parsed.searchParams.get('afterSeq')) < 2);
        return {
          status: 200,
          data: {
            hasMore: false,
            messages: replyOutcome && includesAnswer
              ? [{
                  id: 'msg-assistant-2',
                  localId: 'asst-2',
                  seq: 2,
                  createdAt: 2000,
                  updatedAt: 2000,
                  content: {
                    t: 'plain',
                    v: { role: 'agent', content: { type: 'acp', agentId: 'claude', data: { type: 'text', text: 'Done!' } } },
                  },
                }]
              : [],
          },
        };
      }
      throw new Error(`Unexpected GET ${url}`);
    });

    const waitPromise = runWithServerHttpBaseUrl(serverUrl, () => waitForSessionInputResult({
      credentials: { token: 'wait-token', encryption: null },
      idOrPrefix: sessionId,
      localId,
      observeReply: true,
      observation: { kind: 'absolute_deadline', deadlineMs: Date.now() + 5_000 },
    }));

    // Wait for initial delivery baseline read
    await vi.waitFor(() => expect(counts.pending).toBe(1));
    expect(sockets.length).toBe(1);
    const sock = sockets[0]!;

    // Emit noisy unrelated update-session + activity ephemerals during delivery wait
    for (let i = 0; i < 3; i++) {
      sock.emit('update', { id: `upd-${i}`, seq: i + 10, createdAt: 1000 + i, body: { t: 'update-session', id: sessionId } });
      sock.emit('ephemeral', { type: 'activity', id: sessionId, active: true, activeAt: 1000 + i });
    }
    await new Promise(resolve => setTimeout(resolve, 30));
    expect(counts.pending).toBe(1);
    expect(counts.byLocalId).toBe(1);

    // Now clear pending via pending-changed push
    pendingDiscarded = true;
    sock.emit('update', { id: 'p-1', seq: 20, createdAt: 1100, body: { t: 'pending-changed', sid: sessionId, pendingCount: 0, pendingVersion: 2 } });

    // Delivery finishes and enters completion wait on the SAME socket (still only 1 socket!)
    await vi.waitFor(() => expect(counts.reply).toBe(3));
    expect(sockets.length).toBe(1);
    // While replyOutcome is undefined, ZERO /turns reads should occur!
    expect(counts.turns).toBe(0);

    // Emit noisy unrelated update-session + activity + unrelated reply hint during completion wait
    for (let i = 0; i < 3; i++) {
      sock.emit('update', { id: `upd-c-${i}`, seq: i + 30, createdAt: 1200 + i, body: { t: 'update-session', id: sessionId } });
      sock.emit('ephemeral', { type: 'activity', id: sessionId, active: true, activeAt: 1200 + i });
      sock.emit('ephemeral', { type: 'session-message-reply-pending-v1', v: 1, sessionId, requestLocalId: 'other-local-id' });
    }
    await new Promise(resolve => setTimeout(resolve, 30));
    expect(counts.reply).toBe(3);
    expect(counts.turns).toBe(0);

    // A matching hint may arrive while the exact Reply read is unavailable.
    replyErrorStatus = replyReadFailure;
    if (replyReadFailure === 503) {
      sock.emit('ephemeral', { type: 'session-message-reply-pending-v1', v: 1, sessionId, requestLocalId: localId });
      await vi.waitFor(() => expect(counts.reply).toBe(4));
      replyErrorStatus = null;
    }
    replyOutcome = { kind: 'answer', result: { sessionId, messageId: 'msg-assistant-2' } };
    sock.emit('ephemeral', { type: 'session-message-reply-pending-v1', v: 1, sessionId, requestLocalId: localId });

    const result = await waitPromise;
    if (replyReadFailure === 401) {
      expect(counts.reply).toBe(4);
      expect(result).toMatchObject({ ok: false, code: 'not_authenticated', failureCause: { httpStatus: 401 } });
      return;
    }
    expect(result).toMatchObject({
      ok: true,
      sessionId,
      localId,
      result: { kind: 'final_text', text: 'Done!' },
    });
    expect(sockets.length).toBe(1);
    expect(counts.turns).toBeLessThanOrEqual(1);
    expect(counts.messages).toBe(1);
  });
});
