import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Socket } from 'node:net';
import { dirname, join } from 'node:path';

import { PLUGIN_MANIFEST as DEVIN_MANIFEST } from '../../../../../packages/plugins/devin/src/manifest';
import { createDevinCloudRuntime } from '../../../../../packages/plugins/devin/src/agent/cloud/runtime';
import { normalizePluginDeclarativeAcpRuntime } from '@/agent/acp/runtime/definition/plugin';
import { createHostDeclarativeAcpAgentRuntimeFactory } from '@/plugins/runtime/runner/createHostDeclarativeAcpAgentRuntimeFactory';
import { createGeminiAgentRuntime } from '../../../../../packages/plugins/gemini/src/agent/runtime/factory';
import { GEMINI_PLUGIN } from '../../../../../packages/plugins/gemini/src/manifest';
import { createPluginTestkit } from '@happier-dev/plugin-sdk/testing';
import { createKiloAgentRuntime } from '../../../../../packages/plugins/kilo/src/agent/runtime/factory';
import { createCursorAgentRuntime } from '../../../../../packages/plugins/cursor/src/agent/runtime/engine';
import { createCopilotAgentRuntime } from '../../../../../packages/plugins/copilot/src/agent/runtime/factory';
import { createGrokAgentRuntime } from '../../../../../packages/plugins/grok/src/agent/runtime/factory';
import { createDroidAgentRuntime } from '../../../../../packages/plugins/droid/src/agent/runtime/factory';
import { createKimiAgentRuntime } from '../../../../../packages/plugins/kimi/src/agent/runtime/factory';
import { createQwenAgentRuntime } from '../../../../../packages/plugins/qwen/src/agent/factory';
import { createKiroAgentRuntime } from '../../../../../packages/plugins/kiro/src/agent/runtime/factory';
import { createAuggieAgentRuntime } from '../../../../../packages/plugins/auggie/src/agent/runtime/factory';
import { createCodeBuddyAgentRuntime } from '../../../../../packages/plugins/codebuddy/src/agent/runtime/factory';
import { createFxAgentRuntime } from '../../../../../packages/plugins/fx/src/agent/runtime/factory';
import { createAntigravityAgentRuntime } from '../../../../../packages/plugins/antigravity/src/agent/runtime/factory';
import { createCustomAcpAgentRuntime } from '../../../../../packages/plugins/custom-acp/src/agent/runtime/factory';
import { createOhMyPiAgentRuntime } from '../../../../../packages/plugins/ohmypi/src/agent/runtime/engine';
import type { AgentRuntimeFactory } from '@happier-dev/plugin-sdk/agents/runtime';
import { writeAcpTestAgentScript } from '@/agent/acp/testkit/subprocessHarness';
import { createStableRunnerPluginExecService } from '@/plugins/runtime/invocation/services/exec';
import { createUnavailablePluginServices } from '@/plugins/runtime/invocation/services/unavailable';
import { runInHostedSessionScope } from '@/agent/runtime/lifecycle/hostedSessionScope';
import { withTempDir } from '@/testkit/fs/tempDir';
import { fillRecording } from './recordings/fill';
import { createUnreadEventReport } from './recordings/unreadEvents';
import { logger } from '@/ui/logger';
import { vi } from 'vitest';
import type { VendorPrompt, WithSimulatedEngine } from './types';

type AcpPromptRecording = readonly (
  | { update: object }
  | { permission: Readonly<{ toolCall: object; options: readonly object[] }> }
  | { stopReason: string }
)[];

type AcpWire = Readonly<{
  authMethod?: string;
  effortOption?: string;
  resetEffortOnModelChange?: true;
  models?: 'metadata' | 'suffix';
  journal?: 'gemini' | 'kimi';
  /** The vendor's own modes. A conversation opens in the first. */
  modes?: readonly [string, ...string[]];
  steering?: 'injected' | 'kiro' | 'fx' | 'prompt';
  emptyReplyFails?: true;
  /** Takes the first message without any sign of it. */
  quietStart?: true;
  /** The person configured this Agent with their own executable. */
  configured?: true;
  recordPrompt?: (env: Readonly<Record<string, string | undefined>>) => AcpPromptRecording;
}>;

type Message = Readonly<{ id?: number | string; method?: string; params?: any; result?: any; stderr?: string }>;

/** An Agent that speaks ACP over its own stdio process. The process only relays its bytes to this test. */
const acpEngine = (agentId: string, createRuntime: AgentRuntimeFactory, wire: AcpWire = {}) => (
  run: Parameters<WithSimulatedEngine>[0],
  holdCancelledReply?: (reply: () => Promise<void>) => void,
) =>
  withTempDir(`happier-engine-${agentId}-`, async cwd => {
    const prompts: VendorPrompt[] = [];
    const steers: string[] = [];
    const effortOption = wire.effortOption ?? 'effort';
    const promptText = (blocks: readonly { type: string; text?: string }[]) =>
      blocks.flatMap(block => block.type === 'text' ? [block.text] : []).join('');
    let stops = 0;
    let calls = 0;
    let refusal: { code: number; message: string } | null = null;
    let answerLost = false;
    let messageRefusal: string | null = null;
    let conversations = 0;
    let launchEnv: Readonly<Record<string, string | undefined>> = {};
    let live: { socket: Socket; sessionId: string; promptId: Message['id']; turnId: number } | null = null;
    const answers = new Map<Message['id'], { socket: Socket; resolve(result: Message['result']): void; reject(error: Error): void }>();
    let recordedApproval: Promise<void> | undefined;
    let recordedStop: (() => void) | undefined;
    const write = (socket: Socket, message: object) => { socket.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`); };
    const readLive = () => { if (!live) throw new Error('The vendor has no running turn'); return live; };
    const home = join(cwd, 'home');
    mkdirSync(home);
    const kimiHome = join(home, '.kimi-code');
    const env = { HOME: home, USERPROFILE: home,
      ...(wire.journal === 'kimi' && { KIMI_CODE_HOME: kimiHome }) };
    const kimiSessionDir = (sessionId: string) => join(kimiHome, 'sessions', 'workspace', sessionId);
    const journalPath = (sessionId: string) => join(kimiSessionDir(sessionId), 'agents', 'main', 'wire.jsonl');
    const journal = (sessionId: string, value: object) => appendFileSync(journalPath(sessionId), `${JSON.stringify(value)}\n`);
    const newSession = () => {
      const sessionId = `native-${++conversations}`;
      if (wire.journal === 'kimi') {
        const sessionDir = kimiSessionDir(sessionId);
        mkdirSync(join(sessionDir, 'agents', 'main'), { recursive: true });
        appendFileSync(join(kimiHome, 'session_index.jsonl'), `${JSON.stringify({ sessionId, sessionDir, workDir: cwd })}\n`);
        writeFileSync(journalPath(sessionId), '');
        journal(sessionId, { type: 'metadata', protocol_version: '1.5' });
      }
      return sessionId;
    };
    const update = (value: object) => { const { socket, sessionId } = readLive(); write(socket, { method: 'session/update', params: { sessionId, update: value } }); };
    async function replayPrompt(frames: AcpPromptRecording) {
      const turn = readLive();
      const { socket, sessionId } = turn;
      for (const frame of frames) {
        if (live !== turn) return;
        if ('permission' in frame) {
          const id = `recorded-permission-${++calls}`;
          const answer = new Promise<Message['result']>((resolve, reject) => answers.set(id, { socket, resolve, reject }));
          write(socket, { id, method: 'session/request_permission', params: { sessionId, ...frame.permission } });
          if ((await answer.catch(() => undefined))?.outcome?.optionId !== 'once') return;
        } else if ('update' in frame) {
          update(frame.update);
        } else {
          endTurn({ result: { stopReason: frame.stopReason } });
        }
      }
    }
    const endTurn = (reply: { result: { stopReason: string } } | { error: { code: number; message: string; data?: object } }) => {
      const { socket, promptId, sessionId, turnId } = readLive();
      if (wire.journal === 'kimi') {
        const reason = 'error' in reply ? 'failed' : reply.result.stopReason === 'cancelled' ? 'cancelled' : 'completed';
        journal(sessionId, { type: 'turn.ended', agentId: 'main', turnId, reason,
          ...('error' in reply ? { error: { message: reply.error.message } } : {}) });
      }
      live = null;
      write(socket, { id: promptId, ...reply });
    };
    const sockets = new Set<Socket>();
    const server = createServer(socket => {
      sockets.add(socket);
      socket.once('close', () => {
        sockets.delete(socket);
        if (live?.socket === socket) {
          if (wire.journal === 'kimi' || wire.steering === 'prompt') {
            stops += 1;
            if (wire.journal === 'kimi') journal(live.sessionId, { type: 'turn.ended', agentId: 'main', turnId: live.turnId, reason: 'cancelled' });
          }
          live = null;
        }
        for (const [id, answer] of answers) {
          if (answer.socket !== socket) continue;
          answers.delete(id);
          answer.reject(new Error('The native process stopped before receiving the permission answer'));
        }
      });
      let resumed: string | null = null;
      let geminiLaunchHome: string | undefined;
      // Model Gemini's process-local access to the persisted native journal.
      const geminiChat = (sessionId: string) => geminiLaunchHome
        ? join(geminiLaunchHome, '.gemini', 'tmp', 'workspace', 'chats', `session-${sessionId}.jsonl`)
        : undefined;
      const choices: Record<string, string> = { model: 'default-model', effort: 'medium' };
      const models = ['default-model', 'chosen-model'];
      const efforts = ['low', 'medium', 'high'];
      const nativeModel = () => `${choices.model}-${choices.effort}`;
      let mode = wire.modes?.[0];
      const describe = () => ({
        ...(wire.modes ? { modes: { currentModeId: mode, availableModes: wire.modes.map(id => ({ id, name: id })) } } : {}),
        ...(wire.models === 'suffix' ? { configOptions: [
          { id: 'model', name: 'Model', category: 'model', type: 'select', currentValue: nativeModel(),
            options: models.flatMap(model => efforts.map(effort => ({ value: `${model}-${effort}`, name: `${model} ${effort}` }))) },
        ] } : wire.models === 'metadata' ? {
        models: { currentModelId: choices.model, availableModels: models.map(modelId => ({
          modelId, name: modelId, _meta: { supportsReasoningEffort: true, reasoningEffort: choices.effort },
        })) },
      } : { configOptions: [
        { id: 'model', name: 'Model', category: 'model', type: 'select', currentValue: choices.model,
          options: models.map(value => ({ value, name: value })) },
        { id: effortOption, name: 'Effort', category: 'thought_level', type: 'select', currentValue: choices.effort,
          options: efforts.map(value => ({ value, name: value })) },
      ] }) });
      let buffered = '';
      socket.setEncoding('utf8').on('error', () => undefined).on('data', chunk => {
        const lines = (buffered += chunk).split('\n');
        buffered = lines.pop()!;
        for (const { id, method, params, result } of lines.filter(line => line.trim()).map(line => JSON.parse(line) as Message)) {
          if (!method) { answers.get(id)?.resolve(result); answers.delete(id); continue; }
          if (method === 'initialize') write(socket, { id, result: { protocolVersion: 1,
            ...(wire.journal === 'kimi' ? { agentInfo: { name: 'kimi', version: '2.4.1' } } : {}),
            agentCapabilities: { loadSession: true,
              ...(wire.steering === 'kiro' ? { _meta: { kiro: { extensionMethods: ['_session/steer'] } } } : {}),
              ...(wire.steering === 'fx' ? { _meta: { fx: { steering: true } } } : {}) },
            authMethods: wire.authMethod ? [{ id: wire.authMethod, name: 'Local sign-in' }] : [],
            ...(wire.steering === 'injected' ? { _meta: { steering: { supported: true } } } : {}),
          } });
          else if (method === 'authenticate' && params.methodId === wire.authMethod) write(socket, { id, result: {} });
          else if (method === 'session/new' && refusal !== null) write(socket, { id, error: refusal });
          else if (method === 'fixture/gemini_home' && wire.journal === 'gemini') {
            geminiLaunchHome = typeof params.home === 'string' ? params.home : undefined;
          } else if (method === 'session/new') {
            const sessionId = newSession();
            const file = geminiChat(sessionId);
            if (file) {
              mkdirSync(dirname(file), { recursive: true });
              writeFileSync(file, JSON.stringify({ sessionId }));
            }
            write(socket, { id, result: { sessionId, ...describe() } });
          } else if (method === 'session/load' || method === 'session/resume') {
            const file = geminiChat(params.sessionId);
            if (wire.journal === 'gemini' && (!file || !existsSync(file))) {
              write(socket, { id, error: { code: -32000, message: 'Gemini native conversation is missing' } });
            } else {
              resumed = params.sessionId;
              write(socket, { id, result: describe() });
            }
          }
          else if (method === 'session/set_config_option' && ['model', effortOption].includes(params.configId)) {
            if (wire.models === 'suffix' && params.configId === 'model') {
              const last = params.value.lastIndexOf('-');
              choices.model = params.value.slice(0, last);
              choices.effort = params.value.slice(last + 1);
            } else if (params.configId === 'model') {
              if (wire.resetEffortOnModelChange && choices.model !== params.value) choices.effort = 'medium';
              choices.model = params.value;
            } else {
              choices.effort = params.value;
            }
            write(socket, { id, result: describe() });
          }
          else if (method === 'session/set_mode' && wire.modes?.includes(params.modeId)) {
            mode = params.modeId;
            write(socket, { id, result: {} });
          }
          else if (method === 'session/set_model') {
            choices.model = params.modelId;
            if (wire.models === 'metadata') {
              choices.effort = params._meta?.reasoningEffort ?? choices.effort;
              write(socket, { id, result: { _meta: { model: { Ok: choices.model } } } });
            } else write(socket, { id, result: describe() });
          }
          else if (method === '_session/steering' && wire.steering === 'injected') {
            steers.push(promptText(params.prompt));
            write(socket, { id, result: { outcome: 'injected' } });
          } else if (method === '_session/steer' && wire.steering === 'kiro') {
            steers.push(params.message);
            write(socket, { id, result: { queued: true } });
            update({ sessionUpdate: 'session_info_update', _meta: { kiro: {
              kind: 'steering_injected', messageId: `steer-${params.messageId}`,
            } } });
          } else if (method === 'session/prompt' && live?.socket === socket && (wire.steering === 'prompt' || params._meta?.fx?.steer === true)) {
            steers.push(promptText(params.prompt));
            write(socket, { id, result: wire.steering === 'fx' ? { stopReason: 'end_turn', _meta: { fx: { steering: 'absorbed' } } } : { stopReason: 'end_turn' } });
          }
          else if (method === 'session/prompt' && messageRefusal !== null) {
            write(socket, { id, error: { code: -32602, message: messageRefusal } });
            messageRefusal = null;
          } else if (method === 'session/prompt') {
            // Kimi also numbers the turns it starts by itself; they are in its journal.
            const turnId = Math.max(prompts.length, wire.journal === 'kimi' ? readFileSync(journalPath(params.sessionId), 'utf8').split('"turn.ended"').length - 1 : 0);
            live = { socket, sessionId: params.sessionId, promptId: id, turnId };
            prompts.push({ text: promptText(params.prompt),
              model: choices.model!, effort: choices.effort!, conversation: params.sessionId, resumed });
            if (answerLost) { answerLost = false; live = null; socket.destroy(); return; }
            if (wire.recordPrompt) {
              void replayPrompt(wire.recordPrompt(launchEnv));
              continue;
            }
            if (wire.quietStart && turnId === 0) continue;
            if (wire.journal === 'kimi') journal(params.sessionId, { type: 'turn.prompt', agentId: 'main', turnId, origin: { kind: 'user' } });
            if (wire.emptyReplyFails || wire.journal === 'kimi' || wire.steering === 'prompt') {
              update({ sessionUpdate: 'user_message_chunk', content: { type: 'text', text: promptText(params.prompt) } });
            }
            if (wire.steering || wire.emptyReplyFails) update({ sessionUpdate: 'agent_message_chunk',
              content: { type: 'text', text: 'Working on it.' } });
          } else if (method === 'session/cancel' && live?.socket === socket) {
            stops += 1;
            if (recordedStop) {
              const replayStop = recordedStop;
              recordedStop = undefined;
              replayStop();
              continue;
            }
            if (holdCancelledReply) {
              const { promptId } = live;
              live = null;
              holdCancelledReply(async () => {
                write(socket, { id: promptId, result: { stopReason: 'cancelled' } });
                // The response to this request confirms the client has read the preceding reply.
                const id = `flush-${promptId}`;
                const flushed = new Promise<void>((resolve, reject) => answers.set(id, { socket, resolve, reject }));
                write(socket, { id, method: '_fixture/flush', params: {} });
                await flushed;
              });
            } else {
              endTurn({ result: { stopReason: 'cancelled' } });
            }
          }
          else if (id !== undefined) write(socket, { id, result: {} });
        }
      });
    });
    await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    const { port } = server.address() as { port: number };
    const relay = writeAcpTestAgentScript({ dir: cwd, fileName: 'relay.cjs', source: `
      if (process.argv.includes('--help')) { console.log('--acp'); process.exit(0); }
      if (process.argv.includes('--version')) { console.log('99.0.0'); process.exit(0); }
      const socket = require('node:net').connect(${port}, '127.0.0.1');
      if (${wire.journal === 'gemini'}) {
        socket.write(JSON.stringify({ jsonrpc: '2.0', method: 'fixture/gemini_home', params: { home: process.env.GEMINI_CLI_HOME } }) + '\\n');
      }
      process.stdin.pipe(socket);
      require('node:readline').createInterface({ input: socket }).on('line', line => line.startsWith('log ')
        ? process.stderr.write(line.slice(4) + '\\n') : process.stdout.write(line + '\\n'));
      socket.on('close', () => process.exit(0)); socket.on('error', () => process.exit(1));` });
    const signal = new AbortController().signal;
    const exec = createStableRunnerPluginExecService({
      inheritedEnvironment: env,
      agentCli: {} as never, signal, isOccurrenceCurrent: () => true,
      resolveSystemTool: async ({ toolId }: { toolId: string }) => ({ resolutionId: 'relay',
        result: { executable: { kind: 'systemTool', id: toolId }, executablePath: process.execPath },
        launch: { command: process.execPath, args: [relay], env } }),
      authorizeLaunch: async () => { throw new Error('Only the relay is launched'); },
      authorizeResolvedAgentNativeLaunch: async (launch: Parameters<NonNullable<Parameters<typeof createStableRunnerPluginExecService>[0]['authorizeResolvedAgentNativeLaunch']>>[0]) => {
        launchEnv = launch.env ?? {};
        return {
          ...launch,
          ...(wire.journal === 'kimi' ? { env: { ...launch.env, ...env } } : {}),
          release: async () => undefined,
        };
      },
    } as never);
    const unavailable = createUnavailablePluginServices();
    const settings = { ...unavailable.settings, forScope: (scope: Parameters<typeof unavailable.settings.forScope>[0]) => ({
      ...unavailable.settings.forScope(scope), get: async () => null,
    }) };
    const connectedAccounts = { ...unavailable.connectedAccounts, getBinding: async () => null,
      watch(_purpose: string, listener: Parameters<typeof unavailable.connectedAccounts.watch>[1]) {
        listener({ kind: 'resync', authorityChanged: false });
        return { dispose() {} };
      },
    };
    function askPermission(tool: Readonly<{
      title: string;
      kind: 'execute' | 'edit';
      rawInput?: Readonly<Record<string, unknown>>;
      locations?: readonly { path: string }[];
      content?: readonly { type: 'diff'; path: string; oldText: string; newText: string }[];
    }>) {
      const { socket, sessionId, turnId } = readLive();
      const id = `permission-${++calls}`;
      const toolCallId = wire.journal === 'kimi' ? `${turnId}:tool-${calls}` : `tool-${calls}`;
      const reportTool = wire.journal === 'kimi' || wire.steering === 'prompt';
      if (reportTool) update({ sessionUpdate: 'tool_call', toolCallId, ...tool, status: 'pending' });
      const answered = new Promise<Message['result']>((resolve, reject) => answers.set(id, { socket, resolve, reject }));
      write(socket, { id, method: 'session/request_permission', params: { sessionId,
        toolCall: { toolCallId, ...tool }, options: [
          { optionId: 'once', name: 'Allow once', kind: 'allow_once' }, { optionId: 'always', name: 'Allow always', kind: 'allow_always' },
          { optionId: 'reject', name: 'Reject', kind: 'reject_once' }] } });
      const answer = answered.then(({ outcome }) => {
        if (reportTool && live?.socket === socket && live.turnId === turnId) {
          update({ sessionUpdate: 'tool_call_update', toolCallId, status: outcome?.optionId === 'reject' ? 'failed' : 'completed' });
        }
        return outcome?.optionId === 'always' ? 'allowed from now on' : outcome?.optionId === 'once' ? 'allowed' : 'refused';
      });
      void answer.catch(() => undefined);
      return answer;
    }
    const unreadEvents = createUnreadEventReport(agentId);
    const debug = logger.debug.bind(logger);
    const unreadPrefix = '[AcpBackend] Unhandled session update type: ';
    let restoreDebug: (() => void) | undefined;
    let observeStderr: (() => void) | undefined;
    let geminiActivation: Awaited<ReturnType<typeof createPluginTestkit>> | undefined;
    try {
      if (wire.journal === 'gemini') {
        geminiActivation = await createPluginTestkit({ manifest: GEMINI_PLUGIN.manifest, module: { activate: GEMINI_PLUGIN.activate } });
      }
      const registration = geminiActivation?.registration('agents', 'gemini');
      const runtime = await createRuntime({ plugin: { id: `happier.agent.${agentId}`, version: '0.0.0' }, agent: { id: agentId }, signal });
      await runInHostedSessionScope({ environment: { ...process.env, ...env } }, () => run({ agentId, cwd, runtime, env,
        ...(registration ? { cliSessionCommand: registration.cliSessionCommand, connectedAccountLaunch: registration.connectedAccountLaunch } : {}),
        ...(wire.configured ? { configuredAcp: { id: 'own-agent', name: 'own-agent', title: 'My own agent', createdAt: 1, updatedAt: 1, env: {},
          launch: { kind: 'command' as const, command: process.execPath, args: [relay] },
          capabilities: { supportsLoadSession: true, supportsModes: 'unknown' as const, supportsModels: 'unknown' as const, supportsConfigOptions: 'unknown' as const, promptImageSupport: 'unknown' as const } } } : {}),
        ...(agentId === 'gemini' ? { launchSecret: { name: 'GEMINI_API_KEY', value: 'gemini-fixture-key' } } : {}),
        services: { exec, settings, connectedAccounts, logger: { debug() {}, info() {}, warn() {}, error() {} } },
        readLiveRelayClients: () => sockets.size,
        model: 'chosen-model', effort: 'low', effortOption, vendor: {
          prompts, steers, get stops() { return stops; }, get running() { return sockets.size; },
          acp: {
            notify(method, update, childSessionId) {
              const { socket, sessionId } = readLive();
              write(socket, { method, params: { sessionId: childSessionId ?? sessionId, update } });
            },
            requestPermission(params) {
              const { socket } = readLive();
              const id = `permission-${++calls}`;
              const answered = new Promise<Message['result']>((resolve, reject) => answers.set(id, { socket, resolve, reject }));
              write(socket, { id, method: 'session/request_permission', params });
              return answered.then(({ outcome }) => outcome?.optionId === 'once' ? 'allowed' : 'refused');
            },
          },
          async say(text) {
            if (wire.journal === 'kimi') {
              const { sessionId, turnId } = readLive();
              journal(sessionId, { type: 'context.append_loop_event', agentId: 'main',
                event: { type: 'content.part', turnId, part: { type: 'text', text } } });
            }
            update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } });
          },
          async finishTurn() {
            if (wire.emptyReplyFails) update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Done' } });
            endTurn({ result: { stopReason: 'end_turn' } });
          },
          requestAcpExtension(method, params) {
            const { socket, sessionId } = readLive();
            const id = `extension-${++calls}`;
            const answered = new Promise<unknown>((resolve, reject) => answers.set(id, { socket, resolve, reject }));
            write(socket, { id, method, params: { sessionId, ...params } });
            return answered;
          },
          askForTool({ name, input }) {
            // Gemini CLI 0.74.1 sends the shell command as the title (acpSession.ts and shell.ts).
            if (wire.journal === 'gemini' && typeof input.command === 'string') {
              return askPermission({ title: input.command, kind: 'execute' });
            }
            return askPermission({ title: name, kind: 'execute', rawInput: input });
          },
          askForFileEdit({ path, oldText, newText }) {
            return askPermission({ title: 'Edit', kind: 'edit', locations: [{ path }],
              content: [{ type: 'diff', path, oldText, newText }] });
          },
          refuseStart(message, code = -32603) { refusal = { code, message }; },
          loseNextAnswer() { answerLost = true; },
          refuseNextMessage(reason) { messageRefusal = reason; },
          async refusePlan(message) {
            const { socket, sessionId } = readLive();
            // Kimi writes the failed turn to its log first, then answers the request.
            socket.write(`log ${JSON.stringify({ level: 'warn', msg: 'acp: turn failed', sessionId, code: 'provider.auth_error', error: message })}\n`);
            await new Promise(resolve => setTimeout(resolve, 200));
            endTurn({ error: { code: -32000, message: `Authentication required: ${message}` } });
          },
          reportUnreadEvents: unreadEvents.report,
          async replay(frames, onStop) {
            unreadEvents.start();
            if (!restoreDebug) {
              const spy = vi.spyOn(logger, 'debug').mockImplementation((message, ...args) => {
                if (message.startsWith(unreadPrefix)) unreadEvents.observe(message.slice(unreadPrefix.length));
                if (message.startsWith('[AcpBackend] Agent stderr: ')) observeStderr?.();
                debug(message, ...args);
              });
              restoreDebug = () => spy.mockRestore();
            }
            if (recordedApproval) {
              await recordedApproval;
              recordedApproval = undefined;
            }
            const { socket, sessionId, promptId } = readLive();
            const recorded = fillRecording<Message>(frames, {
              conversation: sessionId, workspace: cwd, turn: String(promptId),
              ...(promptId === undefined ? {} : { prompt: promptId }),
            });
            const emit = async () => {
              for (const frame of recorded) {
                if (frame.stderr !== undefined) {
                  const observed = Promise.withResolvers<void>();
                  observeStderr = observed.resolve;
                  socket.write(`log ${frame.stderr}\n`);
                  try { await observed.promise; }
                  finally { observeStderr = undefined; }
                  continue;
                }
                if (frame.method === 'session/request_permission' && frame.id !== undefined) {
                  const option = (frame.params.options as readonly { kind: string; optionId: string }[])
                    .find(item => item.kind === 'allow_once');
                  const reply = new Promise<Message['result']>((resolve, reject) => answers.set(frame.id, { socket, resolve, reject }));
                  recordedApproval = reply.then(({ outcome }) => {
                    if (!option || outcome?.optionId !== option.optionId) throw new Error('The recorded command was not approved once');
                  });
                  void recordedApproval.catch(() => undefined);
                } else if (!frame.method && frame.result && (frame.id === undefined || frame.id === promptId)) {
                  endTurn({ result: frame.result });
                  continue;
                }
                write(socket, frame);
              }
            };
            if (onStop) recordedStop = emit;
            else await emit();
          },
          refuseTurn(error) { endTurn({ error }); },
          async hitUsageLimit() { endTurn({ error: { code: -32000, message: 'You have reached your usage limit.', data: { statusCode: 429 } } }); },
        } }));
    } finally {
      restoreDebug?.();
      for (const socket of sockets) socket.destroy();
      await new Promise(resolve => server.close(resolve));
      await geminiActivation?.dispose();
    }
  });

export const withGeminiEngine = acpEngine('gemini', createGeminiAgentRuntime, { journal: 'gemini' });
export const withKiloEngine = acpEngine('kilo', createKiloAgentRuntime);
export const withRecordedKiloEngine = (recordPrompt: NonNullable<AcpWire['recordPrompt']>) =>
  acpEngine('kilo', createKiloAgentRuntime, { recordPrompt });
export const withCursorEngine = acpEngine('cursor', createCursorAgentRuntime, { authMethod: 'cursor_login', emptyReplyFails: true });
export const withCopilotEngine = acpEngine('copilot', createCopilotAgentRuntime, { effortOption: 'reasoning_effort', steering: 'injected', resetEffortOnModelChange: true });
export const withGrokEngine = acpEngine('grok', createGrokAgentRuntime, { authMethod: 'cached_token', effortOption: 'reasoning_effort', models: 'metadata' });
export const withDroidEngine = acpEngine('droid', createDroidAgentRuntime, { modes: ['auto-medium', 'normal'] });
export const withKimiEngine = acpEngine('kimi', createKimiAgentRuntime, { journal: 'kimi', modes: ['default'] });
export const withQuietKimiEngine = acpEngine('kimi', createKimiAgentRuntime, { journal: 'kimi', modes: ['default'], quietStart: true });
export const withQwenEngine = acpEngine('qwen', createQwenAgentRuntime);
export const withKiroEngine = acpEngine('kiro', createKiroAgentRuntime, { steering: 'kiro' });
export const withAuggieEngine = acpEngine('auggie', createAuggieAgentRuntime);
export const withCodeBuddyEngine = acpEngine('codebuddy', createCodeBuddyAgentRuntime);
export const withFxEngine = acpEngine('fx', createFxAgentRuntime, { steering: 'fx' });
export const withAntigravityEngine = acpEngine('antigravity', createAntigravityAgentRuntime, { effortOption: 'thought_level', steering: 'prompt' });
export const withQuietAntigravityEngine = acpEngine('antigravity', createAntigravityAgentRuntime, { effortOption: 'thought_level', steering: 'prompt', quietStart: true });
export const withCustomAcpEngine = acpEngine('custom-acp', createCustomAcpAgentRuntime, { configured: true });
export const withOhMyPiEngine = acpEngine('ohMyPi', createOhMyPiAgentRuntime, { effortOption: 'reasoning_effort', steering: 'injected' });

const devin = DEVIN_MANIFEST.contributes.agents![0]!;
export const withDevinEngine = acpEngine('devin', createHostDeclarativeAcpAgentRuntimeFactory(
  normalizePluginDeclarativeAcpRuntime(devin.runtime), {
    cloudFactory: createDevinCloudRuntime,
  },
), { models: 'suffix', effortOption: 'reasoning_effort' });
