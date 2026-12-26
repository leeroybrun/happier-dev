import type { AgentRuntimeDaemonServiceOperationV1, AgentRuntimeDaemonServiceResponseV1 } from '@/agent/runtime/session/process/agentRuntimeDaemonServiceProtocol';
import {
  executeExternalSessionTranscriptPageAction,
  executeExternalSessionTranscriptReadAfterAction,
} from '@/session/actions/externalSessions/transcriptActions';

type OwnConversationOperation = Extract<AgentRuntimeDaemonServiceOperationV1, { kind: 'own_conversation.page' | 'own_conversation.read_after' }>;

/** A running Session reads the conversation its own Agent keeps on this computer. */
export async function readOwnConversation(
  operation: OwnConversationOperation,
  { signal, nativeStoreScope }: Readonly<{
    signal?: AbortSignal;
    nativeStoreScope?: Readonly<{ accountId: string; sessionId: string }>;
  }> = {},
): Promise<AgentRuntimeDaemonServiceResponseV1> {
  const recordedByAgent = { materialization: operation.materialization, nativeStoreScope };
  if (operation.kind === 'own_conversation.page') {
    return { ok: true, result: { kind: 'own_conversation.page',
      answer: await executeExternalSessionTranscriptPageAction(operation.request, { recordedByAgent, ...(signal ? { signal } : {}) }) } };
  }
  const answer = await executeExternalSessionTranscriptReadAfterAction(operation.request, { recordedByAgent });
  if (!('ok' in answer)) throw new Error('The conversation answered a refresh instead of a read');
  return { ok: true, result: { kind: 'own_conversation.read_after', answer } };
}
