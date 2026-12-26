import { appendFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { WebSocket } from 'ws';
import { vi } from 'vitest';

import { withCodexNativeAttachFixture } from '../../../../../packages/plugins/codex/src/agent/runtime/appServer/runtime.nativeAttach.test-support';
import { createCodexAgentRuntime } from '../../../../../packages/plugins/codex/src/agent/runtime/engine';
import { fillRecording } from './recordings/fill';
import { createUnreadEventReport } from './recordings/unreadEvents';
import type { SimulatedEngine, VendorPrompt, WithSimulatedEngine } from './types';

const MODEL = 'gpt-6.2-sol';
const DEFAULT_EFFORT = 'medium';
const readText = (input: unknown) => (Array.isArray(input) ? input : [])
  .flatMap((item: { type?: string; text?: string }) => item.type === 'text' ? [item.text ?? ''] : []).join('');

type CodexEngine = SimulatedEngine & {
  vendor: {
    requestCommandApproval(params: Record<string, unknown>): Promise<unknown>;
    finishWithoutTerminal(): void;
  };
};

/** Codex's app server, its default route, over its own JSON-RPC socket. */
export const withCodexEngine = (async (run: (engine: CodexEngine) => Promise<void>, observeThreadStart?: (params: Record<string, unknown>) => void) => {
  let native: { socket: WebSocket; threadId: string; turnId: string } | null = null;
  let calls = 0;
  let refusal: string | null = null;
  let answerLost = false;
  let activityBeforeRefusalAt = -1;
  let readTurnStarts: () => readonly Record<string, unknown>[] = () => [];
  let publishBeforeRefusal: () => void = () => {};
  let running = 0;
  let recordedApproval: { reply?: unknown } | undefined;
  const unreadEvents = createUnreadEventReport('Codex');
  let recordedStop: (() => void) | undefined;
  let completedBeforeInterrupt = false;
  const recordedThreads = new Set<string>();
  await withCodexNativeAttachFixture(async ({ exec, launchEnvironment, directory, requests, emitNotification }) => {
    const runtime = await createCodexAgentRuntime({ plugin: { id: 'happier.agent.codex', version: '0.0.0' },
      agent: { id: 'codex' }, signal: new AbortController().signal });
    const sent = (method: string) => requests.filter(request => request.method === method).map(request => request.params);
    readTurnStarts = () => sent('turn/start');
    publishBeforeRefusal = () => emitNotification('turn/completed', {
      threadId: readTurnStarts().at(-1)?.threadId, turn: { id: 'unacknowledged-turn', status: 'completed' },
    });
    const readNative = () => { if (!native) throw new Error('Codex has not started a turn'); return native; };
    const requestApproval = (method: string, params: Record<string, unknown>): Promise<unknown> => {
      const { socket } = readNative();
      const id = `approval-${++calls}`;
      return new Promise(resolve => {
        const listen = (payload: unknown) => {
          const reply = JSON.parse(String(payload)) as { id?: unknown; result?: { decision?: unknown } };
          if (reply.id !== id) return;
          socket.off('message', listen);
          resolve(reply.result?.decision);
        };
        socket.on('message', listen);
        socket.send(JSON.stringify({ id, method, params }));
      });
    };
    const endTurn = (turn: object) => {
      const [threadStart] = sent('thread/start');
      if (threadStart) observeThreadStart?.(threadStart);
      const { threadId, turnId } = readNative();
      emitNotification('turn/completed', { threadId, turn: { id: turnId, ...turn } });
    };
    const follow = <Start extends (...input: never[]) => Promise<{ wait(): Promise<unknown> }>>(start: Start) => (async (...input) => {
      const process = await start(...input);
      running += 1;
      void process.wait().then(() => { running -= 1; });
      return process;
    }) as Start;
    const processes: typeof exec = { ...exec, spawn: follow(exec.spawn), clients: { ...exec.clients, spawn: follow(exec.clients.spawn) } };
    await run({ agentId: 'codex', cwd: directory, runtime, env: launchEnvironment.values, model: MODEL, effort: 'high', effortOption: 'reasoning_effort',
      // Codex commands offer no lasting answer; a file change does.
      grantableTool: { name: 'Patch', input: { path: '/work/a.txt' } },
      services: { exec: processes, logger: {
        debug(message: string, fields?: Readonly<Record<string, unknown>>) {
          if (message === 'Unread Codex app-server event') unreadEvents.observe(fields?.type);
        },
        info() {}, warn() {}, error() {},
      } }, vendor: {
        get prompts() {
          let resumed: string | null = null;
          return requests.flatMap(({ method, params }): VendorPrompt[] => {
            if (method === 'thread/resume') resumed = String(params.threadId);
            return method !== 'turn/start' ? [] : [{ text: readText(params.input), model: params.model as string ?? null,
              effort: params.effort as string ?? DEFAULT_EFFORT, conversation: String(params.threadId), resumed }];
          });
        },
        get steers() { return sent('turn/steer').map(params => readText(params.input)); },
        get stops() { return sent('turn/interrupt').length; }, get running() { return running; },
        finishWithoutTerminal() { completedBeforeInterrupt = true; },
        async say(text, use) {
          const { threadId, turnId } = readNative();
          const item = { id: `message-${++calls}`, type: 'agentMessage', text };
          emitNotification('item/started', { threadId, turnId, item: { ...item, text: '' } });
          emitNotification('item/agentMessage/delta', { threadId, turnId, itemId: item.id, delta: text });
          emitNotification('item/completed', { threadId, turnId, item });
          if (!use) return;
          const usage = { inputTokens: use.input, cachedInputTokens: 0, outputTokens: use.output, reasoningOutputTokens: 0, totalTokens: use.input + use.output };
          const responseId = `response-${calls}`;
          if (!sent('thread/start').at(-1)?.ephemeral) {
            const rollout = join(directory, 'sessions');
            await mkdir(rollout, { recursive: true });
            const counters = { input_tokens: use.input, cached_input_tokens: 0, output_tokens: use.output,
              reasoning_output_tokens: 0, total_tokens: use.input + use.output };
            const records = [
              ...(!recordedThreads.has(threadId) ? [{ type: 'session_meta', payload: { id: threadId, cwd: directory } }] : []),
              { type: 'turn_context', payload: { turn_id: turnId, model: MODEL } },
              use.cumulativeOnly
                ? { type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: counters } } }
                : { type: 'token_usage_record', payload: { thread_id: threadId, turn_id: turnId, response_id: responseId, usage: counters } },
            ];
            await appendFile(join(rollout, `rollout-${threadId}.jsonl`),
              records.map(record => JSON.stringify({ ...record, timestamp: new Date().toISOString() }) + '\n').join(''));
            recordedThreads.add(threadId);
          }
          if (!use.cumulativeOnly) emitNotification('rawResponse/completed', { threadId, turnId, responseId, usage });
          emitNotification('thread/tokenUsage/updated', { threadId, turnId, tokenUsage: { total: usage, last: usage, modelContextWindow: 200_000 } });
        },
        async finishTurn() { endTurn({ status: 'completed' }); },
        async askForTool({ name, input }, runAllowedTool) {
          const { threadId, turnId } = readNative();
          const itemId = `${name === 'Patch' ? 'change' : 'command'}-${calls + 1}`;
          if (name === 'Patch') {
            emitNotification('item/started', { threadId, turnId, item: { id: itemId, type: 'fileChange', status: 'inProgress',
              changes: [{ path: input.path, kind: { type: 'update' }, diff: itemId }] } });
          }
          const decision = await (name === 'Patch'
            ? requestApproval('item/fileChange/requestApproval', { threadId, turnId, itemId })
            : requestApproval('item/commandExecution/requestApproval', { threadId, turnId, itemId,
              command: input.command, cwd: directory,
              // What Codex 0.180.0 lists for a command; it takes `decline` all the same.
              availableDecisions: ['accept', 'cancel'] }));
          // `decline` leaves the turn running; `cancel` interrupts it.
          if (decision === 'cancel') endTurn({ status: 'interrupted' });
          if (decision === 'accept' || decision === 'acceptForSession') await runAllowedTool?.();
          return decision === 'acceptForSession' ? 'allowed from now on' : decision === 'accept' ? 'allowed' : 'refused';
        },
        requestCommandApproval(params) {
          return requestApproval('item/commandExecution/requestApproval', params);
        },
        refuseStart(reason) { refusal = reason || null; },
        loseNextAnswer(activityBeforeRefusal) {
          if (activityBeforeRefusal) activityBeforeRefusalAt = readTurnStarts().length + 1;
          else answerLost = true;
        },
        async replay(frames, onStop) {
          unreadEvents.start();
          if (recordedApproval) {
            const approval = recordedApproval;
            await vi.waitFor(() => { if (approval.reply !== 'accept') throw new Error('The recorded command was not approved'); });
            recordedApproval = undefined;
          }
          const { socket, threadId, turnId } = readNative();
          const recorded = fillRecording<{ id?: number | string; method: string; params: Record<string, unknown> }>(
            frames, { conversation: threadId, turn: turnId, workspace: directory },
          );
          if (onStop) {
            recordedStop = () => {
              for (const { method, params } of recorded) emitNotification(method, params);
            };
            return;
          }
          for (const frame of recorded) {
            if (frame.id === undefined) {
              emitNotification(frame.method, frame.params);
              continue;
            }
            const approval: { reply?: unknown } = {};
            recordedApproval = approval;
            const listen = (payload: unknown) => {
              const reply = JSON.parse(String(payload)) as { id?: unknown; result?: { decision?: unknown } };
              if (reply.id !== frame.id) return;
              socket.off('message', listen);
              approval.reply = reply.result?.decision;
            };
            socket.on('message', listen);
            socket.send(JSON.stringify(frame));
          }
        },
        reportUnreadEvents: unreadEvents.report,
        async hitUsageLimit() {
          endTurn({ status: 'failed', error: { message: 'You have hit your usage limit.', codexErrorInfo: 'usageLimitExceeded' } });
        },
      } });
  }, {
    threadStartModel: MODEL, threadResumeModel: MODEL,
    modelListResponse: { data: [{ id: MODEL, model: MODEL, displayName: 'GPT-6.2 Sol', isDefault: true, defaultReasoningEffort: DEFAULT_EFFORT,
      supportedReasoningEfforts: ['low', 'medium', 'high'].map(reasoningEffort => ({ reasoningEffort, description: '' })) }], nextCursor: null },
    get threadStartFailure() { return refusal === null ? undefined : { code: -32000, message: refusal }; },
    get disconnectBeforeTurnStartResponse() { const lost = answerLost; answerLost = false; return lost; },
    async beforeTurnStartResponse() {
      if (readTurnStarts().length === activityBeforeRefusalAt) publishBeforeRefusal();
    },
    get turnStartFailure() {
      // The pre-ack frame and RPC error pair from runtime.temporaryRecoverable.test.ts.
      if (readTurnStarts().length === activityBeforeRefusalAt) {
        return { code: -32000, message: "model 'gpt-6.1-sol' is not enabled in rustponsesapi" };
      }
      return undefined;
    },
    // The app server confirms a steer with the message it added to the turn.
    beforeTurnSteerResponse: ({ socket, params }) => { socket.send(JSON.stringify({ method: 'item/completed', params: {
      threadId: params.threadId, turnId: params.expectedTurnId, item: { id: `steer-${++calls}`, type: 'userMessage',
        clientId: params.clientUserMessageId, content: params.input } } })); },
    onTurnStart: ({ socket, params, turnId }) => { native = { socket, threadId: String(params.threadId), turnId }; },
    turnCompletedBeforeInterrupt: () => {
      const completed = completedBeforeInterrupt;
      completedBeforeInterrupt = false;
      return completed;
    },
    onTurnInterrupt: () => {
      const replay = recordedStop;
      recordedStop = undefined;
      replay?.();
      return replay !== undefined;
    },
  });
}) satisfies (run: Parameters<WithSimulatedEngine>[0], observeThreadStart?: (params: Record<string, unknown>) => void) => Promise<void>;
