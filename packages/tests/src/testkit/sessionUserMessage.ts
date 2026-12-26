import { randomUUID } from 'node:crypto';
import type { PendingRequestedActionV1 } from '@happier-dev/protocol';

import { encryptStoredSessionPayload, openSessionForRead } from '../../../../apps/cli/src/session/transport/encryption/sessionEncryptionContext';
import { enqueuePendingQueueV2 } from './pendingQueueV2';
import { fetchSessionV2 } from './sessions';

/** Sends a message the way the App does: sealed with the Session's own key. */
export async function sendUserMessage(params: Readonly<{
  fixture: Readonly<{ serverBaseUrl: string; auth: Readonly<{ token: string }>; accountSecret: Uint8Array }>;
  sessionId: string;
  text: string;
  localId?: string;
  requestedAction?: PendingRequestedActionV1;
}>): Promise<void> {
  const { fixture, sessionId } = params;
  const { crypto } = await openSessionForRead({
    rawSession: await fetchSessionV2(fixture.serverBaseUrl, fixture.auth.token, sessionId), accountEncryptionMode: 'e2ee',
    credentials: { token: fixture.auth.token, encryption: { type: 'legacy', secret: fixture.accountSecret } },
  });
  if (crypto?.mode !== 'e2ee') throw new Error('Expected an open encrypted Session');
  const localId = params.localId ?? randomUUID();
  const sent = await enqueuePendingQueueV2({
    baseUrl: fixture.serverBaseUrl, token: fixture.auth.token, sessionId,
    localId, messageRole: 'user', requestedAction: params.requestedAction ?? { v: 1, kind: 'send_now' },
    ciphertext: encryptStoredSessionPayload({ ...crypto, payload: { role: 'user', content: { type: 'text', text: params.text }, localId,
      meta: { source: 'ui', sentFrom: 'e2e' } } }),
  });
  if (sent.status !== 200) throw new Error(`Could not send the message (status=${sent.status})`);
}
