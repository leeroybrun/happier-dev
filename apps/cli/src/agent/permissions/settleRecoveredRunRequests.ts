import { isOwnServedSession } from '@/api/session/refreshOwnSessionDataKey';
import type { StoredCredentials } from '@/persistence';
import {
    readSessionMetadataTupleWriterSnapshot,
    updateSessionMetadataEnvelopeTupleWithRetry,
} from '@/session/metadata/updateSessionMetadataWithRetry';
import { resolveSessionTransportContext } from '@/session/services/resolveSessionTransportContext';

import { AgentStateRequestStore } from './agentStateRequestStore';

/** Gives the request owner the persisted Session tuple when the old host and its request store are gone. */
export async function settleRecoveredRunRequests(
    credentials: StoredCredentials,
    sessionId: string,
    runIds: readonly string[],
): Promise<void> {
    const target = await resolveSessionTransportContext({
        credentials, idOrPrefix: sessionId, exact: true, reason: 'session-control', usage: 'read',
    });
    // A guest's reopened Session host recovers retained Runs with its own admitted access.
    if (!target.ok) {
        if (target.code === 'session_not_found') return;
        throw new Error(target.code);
    }
    if (!isOwnServedSession(target.rawSession)) return;

    const { rawSession, accountEncryptionCurrentness, mode, ctx } = target;
    let snapshot = await readSessionMetadataTupleWriterSnapshot({ credentials, rawSession, accountEncryptionCurrentness });
    const store = new AgentStateRequestStore({
        logPrefix: '[LostRunRequests]',
        target: {
            scopeId: sessionId,
            readState: () => snapshot.value.agentState,
            updateState: async update => {
                const next = await updateSessionMetadataEnvelopeTupleWithRetry({
                    sessionId,
                    token: credentials.token,
                    authority: { kind: 'owner', credentials, accountEncryptionCurrentness },
                    initialSnapshot: snapshot,
                    mutation: { kind: 'agentState', update },
                    ...(mode === 'plain' ? { mode, ctx: null } : { mode, ctx }),
                });
                if (next.mode === 'shared_editor') {
                    throw new Error('Owner Session tuple required to settle recovered Run requests');
                }
                snapshot = next;
            },
        },
    });
    try {
        for (const runId of runIds) await store.cancelRunRequests(runId);
    } finally {
        store.dispose();
    }
}
