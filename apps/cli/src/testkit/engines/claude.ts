import { randomUUID } from 'node:crypto';
import { appendFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, vi } from 'vitest';

import { createClaudeAgentRuntime } from '../../../../../packages/plugins/claude/src/agent/runtime/factory';
import { createDetachedClaudeExec, createEventsFixture, createPluginContextFixture, createSdkExecFixture, createTerminalHostFixture } from '../../../../../packages/plugins/claude/src/agent/runtime/engine.testkit';
import type { NativeAgentSessionHostServiceOwners } from '@/agent/runtime/registry/engineRegistry/nativeAgentSession';
import { createSessionHostServiceOwners } from '@/agent/runtime/registry/engineRegistry/nativeAgentSession.composed.testkit';
import { withTempDir } from '@/testkit/fs/tempDir';
import { fillRecording } from './recordings/fill';
import { createUnreadEventReport } from './recordings/unreadEvents';
import type { SimulatedEngine, SimulatedVendor, VendorPrompt } from './types';

export type ClaudeQuestion = Readonly<{ question: string; header: string; multiSelect: boolean; options: readonly Readonly<{ label: string; description: string }>[] }>;
export type ClaudeVendor = SimulatedVendor & {
  /** The model asks the person; resolves with the answers Claude was given, or null for a refusal. */
  askQuestions(questions: readonly ClaudeQuestion[]): Promise<Readonly<Record<string, string>> | null>;
};

type WireRecord = Readonly<{ type?: string; request_id?: string; uuid?: string; message?: { content?: unknown };
  tool_use_result?: { answers?: Readonly<Record<string, string>> };
  request?: { subtype?: string; cancel_queued?: boolean }; response?: { request_id?: string; response?: { behavior?: string; updatedPermissions?: readonly unknown[]; updatedInput?: { answers?: Readonly<Record<string, string>> } } } }>;

const flag = (args: readonly string[], name: string) => {
  const at = args.findIndex(arg => arg === name || arg.startsWith(`${name}=`));
  return at < 0 ? null : args[at]!.includes('=') ? args[at]!.slice(name.length + 1) : args[at + 1] ?? null;
};

const readText = (content: unknown): string => typeof content === 'string' ? content
  : Array.isArray(content) ? content.flatMap((part: { type?: string; text?: string }) => part.type === 'text' ? [part.text ?? ''] : []).join('') : '';

/** Claude Code's stream-json process. */
export const withClaudeEngine = (run: (engine: SimulatedEngine & { vendor: ClaudeVendor }) => Promise<void>) => withTempDir('happier-engine-claude-', async cwd => {
  const sdk = createSdkExecFixture();
  let args: readonly string[] = [];
  let sessionId = '';
  let turnRunning = false;
  let promptUuid: string | undefined;
  let previousPromptUuid: string | undefined;
  let recordedStop: ((requestId: string | undefined) => Promise<void>) | undefined;
  let recordedPermission: string | undefined;
  let started = false;
  let refusal: string | null = null;
  let answerLost = false;
  const prompts: VendorPrompt[] = [];
  const steers: string[] = [];
  /** Messages Claude has taken but not yet read; it reads them at the next tool boundary or the end of the turn. */
  let unread: { uuid: string | undefined; text: string }[] = [];
  let stops = 0;
  let running = 0;
  const owners = createSessionHostServiceOwners();
  let startHook: Parameters<NativeAgentSessionHostServiceOwners['sessionHooks']['startServer']>[0]['onSessionHook'] | undefined;
  let followed: Parameters<NativeAgentSessionHostServiceOwners['transcripts']['fileFollow']['follow']>[0] | undefined;
  let rows = 0;
  // Claude Code runs its start hook, writes the prompt to its own transcript and only then calls the model.
  const acceptPrompt = async (text: string) => {
    if (!startHook) return;
    const event = { session_id: sessionId, cwd, transcript_path: join(cwd, `${sessionId}.jsonl`) };
    if (!started) await startHook(sessionId, { ...event, hook_event_name: 'SessionStart', source: flag(args, '--resume') ? 'resume' : 'startup' });
    started = true;
    await sdk.emitSessionHook(sessionId, { ...event, hook_event_name: 'UserPromptSubmit', prompt: text });
    await followed?.onLine({ sourcePath: event.transcript_path, sequence: ++rows, line: JSON.stringify({ type: 'user', uuid: randomUUID(),
      sessionId, timestamp: new Date().toISOString(), message: { role: 'user', content: text } }) });
  };
  const result = (extra: object) => {
    turnRunning = false;
    unread = [];
    return sdk.emit({ type: 'result', uuid: randomUUID(), subtype: 'success', is_error: false, session_id: sessionId, result: '', ...extra });
  };
  const base = createDetachedClaudeExec(sdk, async value => {
    const record = value as WireRecord;
    if (record.type === 'user') {
      const text = readText(record.message?.content);
      if (turnRunning) { steers.push(text); unread.push({ uuid: record.uuid, text }); return; }
      turnRunning = true;
      previousPromptUuid = promptUuid;
      promptUuid = record.uuid;
      if (refusal !== null) { void sdk.exitWith({ exitCode: 1, signal: null, stderr: refusal }); return; }
      // The hooks answer over the same stdio, so the vendor does not hold its input for them.
      void (async () => {
        await acceptPrompt(text);
        await sdk.emit({ type: 'system', subtype: 'init', session_id: sessionId, uuid: randomUUID(), cwd, tools: [], mcp_servers: [], model: flag(args, '--model') });
        prompts.push({ text, model: flag(args, '--model'), effort: flag(args, '--effort'), conversation: sessionId, resumed: flag(args, '--resume') });
        if (answerLost) { answerLost = false; await sdk.exitWith({ exitCode: null, signal: 'SIGKILL' }); }
      })();
    } else if (record.type === 'control_request' && record.request?.subtype === 'interrupt') {
      stops += 1;
      if (recordedStop) {
        const replayStop = recordedStop;
        recordedStop = undefined;
        await replayStop(record.request_id);
        return;
      }
      const held = unread;
      unread = [];
      if (record.request.cancel_queued) for (const { uuid } of held) {
        await sdk.emit({ type: 'command_lifecycle', command_uuid: uuid, state: 'cancelled', session_id: sessionId });
      }
      await sdk.emit({ type: 'control_response', response: { subtype: 'success', request_id: record.request_id, response: {} } });
      await result({ subtype: 'error_during_execution', is_error: true });
      // Claude Code 2.1.353 goes on by itself with what it has not read yet, unless the Stop cancels that too.
      if (!record.request.cancel_queued && held.length) {
        turnRunning = true;
        prompts.push({ text: held.map(({ text }) => text).join('\n'), model: flag(args, '--model'), effort: flag(args, '--effort'), conversation: sessionId, resumed: flag(args, '--resume') });
      }
    }
  });
  const readPermissionAnswer = async (id: string) => {
    const answer = await vi.waitFor(() => {
      const found = (sdk.written as WireRecord[]).find(record => record.type === 'control_response' && record.response?.request_id === id);
      if (!found) throw new Error('Claude is still waiting for a permission answer');
      return found;
    });
    return answer.response?.response ?? {};
  };
  const askPermission = async (name: string, input: unknown, toolUseId?: string) => {
    const id = randomUUID();
    await sdk.emit({ type: 'control_request', request_id: id, request: { subtype: 'can_use_tool', tool_name: name, tool_use_id: toolUseId ?? `tool-${id}`, input } });
    return await readPermissionAnswer(id);
  };
  const exec = { ...base, clients: { ...base.clients, spawn: (async (request: { launch: { args?: readonly string[] } }) => {
    args = request.launch.args ?? [];
    sessionId = flag(args, '--resume') ?? flag(args, '--session-id') ?? randomUUID();
    turnRunning = started = false;
    const client = await base.clients.spawn(request as never);
    running += 1;
    void client.wait().then(() => { running -= 1; });
    return client;
  }) as typeof base.clients.spawn } };
  const unreadEvents = createUnreadEventReport('Claude');
  const { logger, settings, storage } = createPluginContextFixture(createTerminalHostFixture().service, createEventsFixture().service);
  logger.debug.mockImplementation((message: string, fields?: Readonly<Record<string, unknown>>) => {
    if (message === 'Unread Claude SDK event') unreadEvents.observe(fields?.type);
  });
  const runtime = await createClaudeAgentRuntime({ plugin: { id: 'happier.agent.claude', version: '0.0.0' },
    agent: { id: 'claude' }, signal: new AbortController().signal });
  const sessionOwners = {
    sessionHooks: { ...owners.sessionHooks, startServer: async (request: Parameters<typeof owners.sessionHooks.startServer>[0]) => {
      startHook = request.onSessionHook;
      return await owners.sessionHooks.startServer(request);
    } },
    transcripts: { ...owners.transcripts, fileFollow: { follow: async (input: NonNullable<typeof followed>) => {
      followed = input;
      return await owners.transcripts.fileFollow.follow(input);
    } } },
  };
  if (!runtime.sessions) throw new Error('The Claude fixture expects a Session runtime');
  const sessions = runtime.sessions;
  await run({ agentId: 'claude', cwd, runtime: { ...runtime, sessions: { ...sessions, async open(request, context) {
    if (!context.session) return sessions.open(request, context);
    // The simulated process delivers its startup hook and writes its native transcript to these fixtures.
    const host = context.session.services;
    return await sessions.open(request, { ...context, session: { ...context.session, services: {
      ...host,
      sessionHooks: { ...host.sessionHooks, startServer: async options => {
        startHook = options.onSessionHook;
        return await host.sessionHooks.startServer(options);
      } },
      transcripts: { ...host.transcripts, fileFollow: sessionOwners.transcripts.fileFollow },
    } } });
  } } }, services: { exec, logger, settings, storage }, sessionOwners, model: 'claude-opus-5-5', effort: 'low', effortOption: 'reasoning_effort',
    grantableTool: { name: 'mcp__workspace__read', input: { path: 'README.md' } }, vendor: {
    prompts, steers, get stops() { return stops; }, get running() { return running; },
    async say(text, use) {
      const row = { type: 'assistant', uuid: randomUUID(), session_id: sessionId, parent_tool_use_id: null,
        message: { ...(use?.withoutReplyId ? {} : { id: randomUUID() }), role: 'assistant', type: 'message',
          model: flag(args, '--model'), content: [{ type: 'text', text }],
          ...(use ? { usage: { input_tokens: use.input, output_tokens: use.output,
            cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } } : {}) } };
      if (use) {
        const project = join(cwd, 'projects', 'engine-project');
        await mkdir(project, { recursive: true });
        await appendFile(join(project, `${sessionId}.jsonl`), JSON.stringify({ ...row, cwd, timestamp: new Date().toISOString() }) + '\n');
      }
      await sdk.emit(row);
    },
    finishTurn: () => result({}),
    async askForTool({ name, input }, runAllowedTool) {
      const { behavior, updatedPermissions } = await askPermission(name, input);
      if (behavior === 'allow') await runAllowedTool?.();
      return behavior !== 'allow' ? 'refused' : updatedPermissions?.length ? 'allowed from now on' : 'allowed';
    },
    async askQuestions(questions) {
      const toolUseId = `toolu-${randomUUID()}`;
      const message = (content: object) => sdk.emit({ type: 'assistant', uuid: randomUUID(), session_id: sessionId, parent_tool_use_id: null,
        message: { id: randomUUID(), role: 'assistant', type: 'message', model: flag(args, '--model'), content: [content] } });
      await message({ type: 'tool_use', id: toolUseId, name: 'AskUserQuestion', input: { questions } });
      const { behavior, updatedInput } = await askPermission('AskUserQuestion', { questions }, toolUseId);
      const answers = behavior === 'allow' ? updatedInput?.answers ?? {} : null;
      await sdk.emit({ type: 'user', uuid: randomUUID(), session_id: sessionId, parent_tool_use_id: null,
        message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: toolUseId, ...(answers ? {} : { is_error: true }),
          content: answers ? `Your questions have been answered: ${Object.entries(answers).map(([asked, label]) => `"${asked}"="${label}"`).join(', ')}.` : 'Permission denied' }] },
        ...(answers ? { tool_use_result: { questions, answers } } : {}) });
      return answers;
    },
    refuseStart(reason) { refusal = reason; },
    loseNextAnswer() { answerLost = true; },
    reportUnreadEvents: unreadEvents.report,
    async replay(frames, onStop) {
      unreadEvents.start();
      if (recordedPermission) {
        const answer = await readPermissionAnswer(recordedPermission);
        if (answer.behavior !== 'allow') throw new Error('The recorded tool was not approved');
        const recordedQuestion = (frames as readonly WireRecord[]).find(record => record.tool_use_result?.answers)?.tool_use_result?.answers;
        if (recordedQuestion) expect(answer.updatedInput?.answers).toEqual(recordedQuestion);
        recordedPermission = undefined;
      }
      const emit = async (interrupt?: string) => {
        for (const record of fillRecording<WireRecord>(frames, {
          conversation: sessionId, workspace: cwd, file: join(cwd, 'sample-file'),
          ...(promptUuid === undefined ? {} : { prompt: promptUuid }),
          ...(previousPromptUuid === undefined ? {} : { previousPrompt: previousPromptUuid }),
          ...(interrupt === undefined ? {} : { interrupt }),
        })) {
          if (record.type === 'result') turnRunning = false;
          if (record.type === 'control_request' && record.request?.subtype === 'can_use_tool') recordedPermission = record.request_id;
          await sdk.emit(record);
        }
      };
      if (onStop) recordedStop = emit;
      else await emit();
    },
    hitUsageLimit: () => result({ is_error: true, api_error_status: 429, result: "You've hit your limit · resets 5pm (UTC)" }),
  } });
});
