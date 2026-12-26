import type { AgentSessionRuntimeContext } from '@happier-dev/plugin-sdk/agents/runtime';
import type { CodexAppServerEventInput } from './core.js';
import { readExactCodexProviderSessionId } from '../../../protocol/runtimeDescriptorV1.js';
import { createCodexAppServerAssistantReasoningProjector } from './projection/assistantReasoning.js';
import { createCodexAppServerToolEventProjector } from './projection/toolEvents.js';
import { readRecord, readProviderEventItemRecord, readProviderEventTurnId, readThreadId, readTurnId, readCodexTerminalOutcome, trimStringValue } from './wire/fields.js';

export type NativeChildProjectionContext = Readonly<{
  sidechainId: string;
  streamScopeId: string;
  projector: ReturnType<typeof createCodexAppServerAssistantReasoningProjector>;
}>;

type NativeChildEvent = Extract<CodexAppServerEventInput, Readonly<{
  kind: 'tool-call' | 'tool-progress' | 'tool-result' | 'message-delta' | 'transcript-agent-message-committed';
}>>;

/** Translate provider-proven child execution into host custody and isolated transcript output. */
export function createCodexNativeChildObserver(params: Readonly<{
  parentThreadId(): string | null;
  subagents?: AgentSessionRuntimeContext['session']['services']['subagents'];
  logger: Readonly<{ warn(message: string, fields?: Readonly<Record<string, unknown>>): void }>;
  publish(event: NativeChildEvent): void;
  observeReasoning(method: string, notificationParams: unknown, context: NativeChildProjectionContext): boolean;
  readFailureMessage(notificationParams: unknown): string;
}>) {
  // Provider lineage admits a child. Foreign threads observed on a shared server do not.
  const nativeChildControl = { stop: true } as const;
  const nativeChildren = new Map<string, { parentThreadId: string; nickname?: string | null }>();
  // The model each child reports for itself, by child thread. It can precede or follow the child's first turn.
  const childModels = new Map<string, string>();
  type NativeChildTurn = {
    key: string;
    threadId: string;
    turnId: string;
    parentThreadId: string;
    nickname?: string;
    terminal: boolean;
    projector: ReturnType<typeof createCodexAppServerAssistantReasoningProjector>;
    tools: ReturnType<typeof createCodexAppServerToolEventProjector>;
  };
  const nativeChildTurns = new Map<string, Map<string, NativeChildTurn>>();
  const childTurnKey = (childThreadId: string, childTurnId: string): string => JSON.stringify([childThreadId, childTurnId]);
  const publishCard = (child: NativeChildTurn): void => {
    const model = childModels.get(child.threadId);
    params.publish({ kind: 'tool-call', toolCallId: child.key, toolName: 'SubAgent',
      toolInput: { sidechainId: child.threadId, threadId: child.threadId, providerTurnId: child.turnId,
        parentThreadId: child.parentThreadId, nativeChildControl,
        ...(child.nickname ? { nickname: child.nickname } : {}), ...(model ? { model } : {}) },
    });
  };
  const observeChildModel = (childThreadId: string, reported: unknown): void => {
    const model = trimStringValue(reported);
    if (!model || childModels.get(childThreadId) === model) return;
    childModels.set(childThreadId, model);
    // The same tool call id updates the card that already stands.
    for (const child of nativeChildTurns.get(childThreadId)?.values() ?? []) {
      if (!child.terminal) publishCard(child);
    }
  };
  const publishNativeChildStatus = async (child: NativeChildTurn, status: 'running' | 'completed' | 'failed' | 'aborted', error?: string): Promise<void> => {
    const toolCallId = child.key;
    const transcript = { sidechainId: child.threadId, threadId: child.threadId, providerTurnId: child.turnId };
    if (status === 'running') {
      const provenance = nativeChildren.get(child.threadId);
      if (provenance?.nickname) child.nickname = provenance.nickname;
      if (provenance) provenance.nickname = null;
      publishCard(child);
    } else {
      params.publish({ kind: 'tool-result', toolCallId,
        output: { ...transcript, status: status === 'aborted' ? 'interrupted' : status, ...(error ? { error } : {}) },
        ...(status === 'failed' ? { isError: true } : {}),
      });
    }
    if (!params.subagents) return;
    try {
      await params.subagents.observe({
        observationId: child.key,
        groupId: child.threadId,
        status,
        nativeChild: { vendorSessionId: child.threadId, sidechainId: child.threadId },
        detail: { parentProviderSessionId: child.parentThreadId, providerTurnId: child.turnId, ...(error ? { error } : {}) },
      });
    } catch (error) {
      // Durable observation is independent of the live child turn on this connection.
      params.logger.warn('Codex native child lifecycle publication failed', {
        threadId: child.threadId, turnId: child.turnId, status,
        errorName: error instanceof Error ? error.name : typeof error,
      });
    }
  };
  const registerProvenance = (method: string, notificationParams: unknown): void => {
    let childThreadId: string | null;
    let parentThreadId: string | null;
    let nickname = '';
    let model: unknown;
    if (method === 'thread/started') {
      const nativeThread = readRecord(readRecord(notificationParams)?.thread);
      childThreadId = readExactCodexProviderSessionId(nativeThread?.id);
      const source = readRecord(readRecord(nativeThread?.source)?.subAgent);
      const spawn = readRecord(source?.thread_spawn);
      parentThreadId = readExactCodexProviderSessionId(nativeThread?.parentThreadId)
        ?? readExactCodexProviderSessionId(spawn?.parent_thread_id);
      model = nativeThread?.model;
      nickname = typeof nativeThread?.agentNickname === 'string' ? nativeThread.agentNickname.trim() : '';
    } else if (method === 'item/started' || method === 'item/completed') {
      const item = readProviderEventItemRecord(notificationParams);
      if (item?.type !== 'subAgentActivity' || item.kind !== 'started') return;
      childThreadId = readExactCodexProviderSessionId(item.agentThreadId);
      parentThreadId = readThreadId(notificationParams);
    } else {
      return;
    }
    if (!childThreadId || !parentThreadId || childThreadId === parentThreadId) return;
    if (parentThreadId !== params.parentThreadId() && !nativeChildren.has(parentThreadId)) return;
    if (method === 'thread/started') observeChildModel(childThreadId, model);
    const existing = nativeChildren.get(childThreadId);
    if (existing && (existing.parentThreadId !== parentThreadId || existing.nickname !== undefined || !nickname)) return;
    nativeChildren.set(childThreadId, { parentThreadId, ...(nickname ? { nickname } : {}) });
  };
  const observe = (method: string, notificationParams: unknown): Promise<void> | null => {
    const item = readProviderEventItemRecord(notificationParams);
    if (item?.type === 'collabAgentToolCall' && item.tool === 'spawnAgent') {
      const sender = readExactCodexProviderSessionId(item.senderThreadId);
      if (sender && (sender === params.parentThreadId() || nativeChildren.has(sender)) && Array.isArray(item.receiverThreadIds)) {
        for (const receiver of item.receiverThreadIds) {
          const childId = readExactCodexProviderSessionId(receiver);
          if (childId && childId !== sender && !nativeChildren.has(childId)) {
            nativeChildren.set(childId, { parentThreadId: sender });
          }
          // Codex completes a spawn with the child's effective model; a started spawn only has the requested one.
          if (childId && childId !== sender && method === 'item/completed') observeChildModel(childId, item.model);
        }
      }
    }
    const childThreadId = readThreadId(notificationParams);
    if (item?.type === 'subAgentActivity' && childThreadId
      && (childThreadId === params.parentThreadId() || nativeChildren.has(childThreadId))) {
      const activeChildId = readExactCodexProviderSessionId(item.agentThreadId);
      if (activeChildId && activeChildId !== childThreadId) observeChildModel(activeChildId, item.model);
    }
    const parentThreadId = childThreadId ? nativeChildren.get(childThreadId)?.parentThreadId : null;
    if (!childThreadId || !parentThreadId) return null;
    return observeOwnedChild(method, notificationParams, childThreadId, parentThreadId);
  };
  const observeOwnedChild = async (method: string, notificationParams: unknown, childThreadId: string, parentThreadId: string): Promise<void> => {
    const childTurnId = readProviderEventTurnId(notificationParams, { allowTopLevelId: true }) ?? readTurnId(notificationParams);
    if (!childTurnId) return;
    let turnsForThread = nativeChildTurns.get(childThreadId);
    let child = turnsForThread?.get(childTurnId);
    if (!child && method === 'error') return;
    if (!child) {
      const key = childTurnKey(childThreadId, childTurnId);
      const textByStream = new Map<string, { text: string; thinking: boolean }>();
      const messageIdForStream = (streamKey: string): string => `codex:${streamKey}`;
      const writeText = (text: string, streamKey: string, thinking: boolean, append: boolean): void => {
        textByStream.set(streamKey, { text: append ? `${textByStream.get(streamKey)?.text ?? ''}${text}` : text, thinking });
        if (append) params.publish({ kind: 'message-delta', sidechainId: childThreadId, messageId: messageIdForStream(streamKey), delta: { text, thinking } });
      };
      const projector = createCodexAppServerAssistantReasoningProjector({ bridge: {
        appendAssistantDelta: ({ deltaText, streamKey }) => writeText(deltaText, streamKey, false, true),
        appendThinkingDelta: ({ deltaText, streamKey }) => writeText(deltaText, streamKey, true, true),
        overrideAssistantText: ({ text, streamKey }) => writeText(text, streamKey, false, false),
        overrideThinkingText: ({ text, streamKey }) => writeText(text, streamKey, true, false),
        flushAll: async () => {
          for (const [streamKey, segment] of textByStream) {
            params.publish({ kind: 'transcript-agent-message-committed', agentId: 'codex',
              localId: messageIdForStream(streamKey), sidechainId: childThreadId,
              body: { type: segment.thinking ? 'reasoning' : 'message', message: segment.text },
              meta: { source: 'codex-app-server-runtime' },
            });
          }
          textByStream.clear();
        },
      } });
      child = { key, threadId: childThreadId, parentThreadId, turnId: childTurnId, terminal: false, projector, tools: createCodexAppServerToolEventProjector() };
      if (!turnsForThread) {
        turnsForThread = new Map();
        nativeChildTurns.set(childThreadId, turnsForThread);
      }
      turnsForThread.set(childTurnId, child);
      await publishNativeChildStatus(child, 'running');
    }
    const key = child.key;
    if (child.terminal) return;
    if (method === 'error') {
      if (readRecord(notificationParams)?.willRetry === true) {
        child.projector.supersedeUnfinishedAssistantMessages({ sidechainId: childThreadId, streamScopeId: key });
      }
      return;
    }
    if (method === 'item/commandExecution/outputDelta') {
      const output = child.tools.observeCommandOutput(notificationParams, key);
      if (output) params.publish({ kind: 'tool-progress', sidechainId: output.sidechainId ?? childThreadId,
        toolCallId: output.callId, progress: output.progress });
      return;
    }
    for (const event of child.tools.project({ method, notificationParams, scopeId: key })) {
      const sidechainId = event.sidechainId ?? childThreadId;
      if (event.type === 'tool-call') params.publish({ kind: 'tool-call', sidechainId, toolCallId: event.callId, toolName: event.name, toolInput: event.input });
      else params.publish({ kind: 'tool-result', sidechainId, toolCallId: event.callId, output: event.output, ...(event.isError === undefined ? {} : { isError: event.isError }) });
    }
    if (method === 'turn/completed' || method === 'turn/interrupted') {
      const outcome = readCodexTerminalOutcome(method, notificationParams);
      child.terminal = true;
      await child.projector.flush(outcome === 'completed' ? 'turn-end' : 'abort');
      await publishNativeChildStatus(child, outcome === 'interrupted' ? 'aborted' : outcome,
        outcome === 'failed' ? params.readFailureMessage(notificationParams) : undefined);
      return;
    }
    params.observeReasoning(method, notificationParams, { sidechainId: childThreadId, streamScopeId: key, projector: child.projector });
    return;
  };

  const readRunningChild = (toolId: string): Readonly<{ threadId: string; turnId: string }> | undefined => {
    // The existing vendor turn map is authoritative for identities and terminal receipts.
    for (const turns of nativeChildTurns.values()) {
      for (const child of turns.values()) {
        if (child.key === toolId && !child.terminal) return child;
      }
    }
    return undefined;
  };

  return { registerProvenance, observe, readRunningChild, isChildThread: (childThreadId: string): boolean => nativeChildren.has(childThreadId) };
}
