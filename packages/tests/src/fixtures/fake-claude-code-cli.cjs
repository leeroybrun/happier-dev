/**
 * Fake Claude Code CLI for deterministic Happier e2e tests.
 *
 * This is intentionally minimal and only implements the behaviors our e2e suite needs:
 * - Parses `--plugin-dir`/`--settings` and triggers the SessionStart hook forwarder with JSON on stdin.
 * - Records invocations (argv + parsed --mcp-config) to a JSONL log for assertions.
 * - In SDK mode (`--output-format stream-json --input-format stream-json`), reads user messages from stdin until EOF,
 *   and for each user turn emits a small stream-json transcript (system:init once → assistant → result).
 * - In local/interactive mode, stays alive until SIGTERM (mode-switch abort).
 *
 * This file is used via `HAPPIER_CLAUDE_PATH` so the real user-installed Claude Code is not required.
 */

const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const readline = require('node:readline');
const { createHash, randomUUID } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { resolveClaudeProjectId } = require('../testkit/claudeProjectId.cjs');
const {
  fakeClaudeEchoResponseText,
  findArgValue,
  mergeMcpServers,
  parseHookForwarderCommand,
  parseMcpConfigs,
  runHookForwarder,
  safeAppendJsonl,
} = require('./fake-claude-code-cli.helpers.cjs');

const argv = process.argv.slice(2);
// Answer the native CLI's readiness probes the way Claude Code 2.1.292 does, so the host
// detects an installed, signed-in Claude and never offers to install the real one:
// `-v`/`--version` prints "<semver> (Claude Code)", and `auth status [--json]` prints
// `{"loggedIn":…}` and exits 1 when signed out. HAPPIER_E2E_FAKE_CLAUDE_NATIVE_SIGNED_OUT=1
// models an installed-but-signed-out native CLI independently of the connected profile
// Happier selects for a particular launch.
const versionOnly = argv.length === 1 && (argv[0] === '-v' || argv[0] === '--version');
const snapshotProbe = argv.length === 3 && argv[0] === '--system-prompt-snapshot' && argv[2] === '--version';
if (versionOnly || snapshotProbe) {
  process.stdout.write('2.1.292 (Claude Code)\n');
  process.exit(0);
}
// Model the legacy parser. Scenarios that support hidden launch flags use their own installed vendor shim.
if (argv.length === 1 && argv[0] === '--append-system-prompt-file') {
  process.stderr.write("error: unknown option '--append-system-prompt-file'\n");
  process.exit(1);
}
if (argv[0] === 'auth' && argv[1] === 'status') {
  const loggedIn = process.env.HAPPIER_E2E_FAKE_CLAUDE_NATIVE_SIGNED_OUT !== '1';
  process.stdout.write(JSON.stringify({ loggedIn }));
  process.exit(loggedIn ? 0 : 1);
}
if (argv.includes('--help') || argv.includes('-h')) {
  process.stdout.write([
    'Usage: claude [options] [prompt]',
    '  --output-format <format>',
    '  --input-format <format>',
    '  --permission-mode <mode>',
    '  --effort <level>',
    '',
  ].join('\n'));
  process.exit(0);
}
const invocationId =
  process.env.HAPPIER_E2E_FAKE_CLAUDE_INVOCATION_ID ||
  process.env.HAPPY_E2E_FAKE_CLAUDE_INVOCATION_ID ||
  `fake-claude-${randomUUID()}`;
const resumeSessionId = findArgValue(argv, '--resume');
const sessionId =
  process.env.HAPPIER_E2E_FAKE_CLAUDE_SESSION_ID ||
  process.env.HAPPY_E2E_FAKE_CLAUDE_SESSION_ID ||
  (typeof resumeSessionId === 'string' && resumeSessionId.trim() ? resumeSessionId : null) ||
  randomUUID();
const processNonce = randomUUID();
const logPath = process.env.HAPPIER_E2E_FAKE_CLAUDE_LOG || process.env.HAPPY_E2E_FAKE_CLAUDE_LOG || '';
const shouldLogFullStdin = /^(1|true|yes|on)$/i.test(
  String(process.env.HAPPIER_E2E_FAKE_CLAUDE_LOG_FULL_STDIN || process.env.HAPPY_E2E_FAKE_CLAUDE_LOG_FULL_STDIN || '').trim(),
);

function captureEnvironmentAttestation() {
  const rawKeys = String(process.env.HAPPIER_E2E_FAKE_CLAUDE_CAPTURE_ENV_KEYS || '').trim();
  if (!rawKeys) return undefined;
  const keys = [...new Set(rawKeys.split(',').map((value) => value.trim()).filter(Boolean))]
    .filter((value) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(value))
    .slice(0, 32);
  return Object.fromEntries(keys.map((key) => {
    const value = process.env[key];
    return [key, value === undefined
      ? { present: false }
      : {
          present: true,
          sha256: createHash('sha256').update(value, 'utf8').digest('hex'),
          byteLength: Buffer.byteLength(value, 'utf8'),
        }];
  }));
}

const scenario = process.env.HAPPIER_E2E_FAKE_CLAUDE_SCENARIO || process.env.HAPPY_E2E_FAKE_CLAUDE_SCENARIO || '';
const echoesAndDrivesSessionMcp = scenario === 'echo-user-text-with-session-mcp';
const drivesSessionMcp = scenario === 'session-mcp-tool' || echoesAndDrivesSessionMcp;
const hostedAskTool = scenario === 'permission-prompt-mcp' ? process.env.HAPPIER_E2E_FAKE_CLAUDE_ASK_TOOL : undefined;
const mcpConfigs = parseMcpConfigs(argv, drivesSessionMcp || Boolean(hostedAskTool));
const mergedMcpServers = mergeMcpServers(mcpConfigs);

const outputFormat = findArgValue(argv, '--output-format');
const inputFormat = findArgValue(argv, '--input-format');
// Claude answers with the model it was started with.
const answeringModel = findArgValue(argv, '--model') || 'fake-claude';
const isStreamJson = outputFormat === 'stream-json';
const isSdkStreamJson = isStreamJson && inputFormat === 'stream-json';
const hasPrint = argv.includes('--print');
// Real CLI: with --replay-user-messages each stdin user row is acknowledged (command_lifecycle
// started + the replayed row, same uuid) and its result names it in user_message_uuids.
const replayUserMessages = argv.includes('--replay-user-messages');
const mode = isSdkStreamJson ? 'sdk' : 'local';
const runtimeContinuityReleaseFile =
  process.env.HAPPIER_E2E_FAKE_CLAUDE_RUNTIME_CONTINUITY_RELEASE_FILE || '';

async function waitForRuntimeContinuityReleaseFile() {
  if (!runtimeContinuityReleaseFile) {
    throw new Error('HAPPIER_E2E_FAKE_CLAUDE_RUNTIME_CONTINUITY_RELEASE_FILE is required');
  }
  while (!fs.existsSync(runtimeContinuityReleaseFile)) {
    await new Promise((resolveWait) => setTimeout(resolveWait, 10));
  }
}

function resolveClaudeConfigDir() {
  const explicit = String(process.env.CLAUDE_CONFIG_DIR || '').trim();
  if (explicit) return explicit;
  const happierOverride = String(process.env.HAPPIER_CLAUDE_CONFIG_DIR || '').trim();
  if (happierOverride) return happierOverride;
  return path.join(os.homedir(), '.claude');
}

function readNativeOauthAccessToken() {
  if (process.env.CLAUDE_CODE_OAUTH_TOKEN) return process.env.CLAUDE_CODE_OAUTH_TOKEN;
  try {
    return String(JSON.parse(fs.readFileSync(path.join(resolveClaudeConfigDir(), '.credentials.json'), 'utf8')).claudeAiOauth?.accessToken ?? '');
  } catch {
    return '';
  }
}

function readNativeOauthOrganization() {
  try {
    return JSON.parse(fs.readFileSync(path.join(resolveClaudeConfigDir(), '.claude.json'), 'utf8')).oauthAccount?.organizationUuid ?? null;
  } catch {
    return null;
  }
}

function resolveClaudeProjectDirForCwd(cwd) {
  return path.join(resolveClaudeConfigDir(), 'projects', resolveClaudeProjectId(cwd));
}

const transcriptPath = path.join(resolveClaudeProjectDirForCwd(process.cwd()), `${sessionId}.jsonl`);

function safeAppendTranscriptJsonl(obj) {
  try {
    fs.mkdirSync(path.dirname(transcriptPath), { recursive: true });
    fs.appendFileSync(transcriptPath, `${JSON.stringify(obj)}\n`, 'utf8');
  } catch {
    // Best-effort: a missing transcript will surface as a provider bundle export failure in tests/QA.
  }
}

function extractUserTextFromSdkMessage(msg) {
  if (!msg || typeof msg !== 'object') return null;
  const message = msg.message;
  if (!message || typeof message !== 'object') return null;
  if (message.role !== 'user') return null;

  const content = message.content;
  if (typeof content === 'string') {
    const trimmed = content.trim();
    return trimmed.length > 0 ? trimmed : null;
  }

  if (Array.isArray(content)) {
    const parts = [];
    for (const part of content) {
      if (typeof part === 'string') {
        const trimmed = part.trim();
        if (trimmed) parts.push(trimmed);
        continue;
      }
      if (!part || typeof part !== 'object') continue;
      if (part.type === 'text' && typeof part.text === 'string') {
        const trimmed = part.text.trim();
        if (trimmed) parts.push(trimmed);
      }
    }
    const joined = parts.join('\n').trim();
    return joined.length > 0 ? joined : null;
  }

  return null;
}

safeAppendJsonl(logPath, {
  type: 'invocation',
  invocationId,
  mode,
  scenario,
  pid: process.pid,
  ts: Date.now(),
  cwd: process.cwd(),
  // The MCP driver reads its Session transport in the vendor process. Keep
  // launch arguments and any advertised relay configuration out of its log.
  argv: drivesSessionMcp || hostedAskTool ? [] : argv,
  claudeConfigDir: resolveClaudeConfigDir(),
  ...(drivesSessionMcp || hostedAskTool ? {} : { mcpConfigs, mergedMcpServers }),
  // The fake vendor uses the Session-issued MCP transport, never a synthetic admission.
  sessionMcpContextFile: process.env.HAPPIER_SESSION_MCP_CONTEXT_FILE,
  environmentAttestation: captureEnvironmentAttestation(),
});

function readSessionMcpToolCommand(prompt) {
  // The driver sends one JSON line. Native delivery may prepend Session context and startup guidance.
  const delivered = prompt.trimEnd();
  try {
    const command = JSON.parse(delivered.slice(delivered.lastIndexOf('\n') + 1));
    return typeof command?.id === 'string' && typeof command.name === 'string' ? command : undefined;
  } catch {
    return undefined;
  }
}

async function importSessionMcpSource(modulePath) {
  // Vendor children may not inherit the test runner's source preload.
  // Register workspace exports before tsx resolves the CLI's path aliases.
  const root = path.resolve(__dirname, '../../../..');
  await import(pathToFileURL(path.join(root, 'packages/cli-common/registerSourceRuntime.mjs')).href);
  const { tsImport } = require('tsx/esm/api');
  return tsImport(path.join(root, 'apps/cli/src', modulePath), {
    parentURL: pathToFileURL(__filename).href,
    tsconfig: path.join(root, 'apps/cli/tsconfig.json'),
  });
}

async function callApprovedManagedTool(wireName, input) {
  const root = path.resolve(__dirname, '../../../..');
  await import(pathToFileURL(path.join(root, 'packages/cli-common/registerSourceRuntime.mjs')).href);
  const { parseMcpToolWireNameV1 } = await import('@happier-dev/protocol/mcp/servers/tools/mcpToolIdentityV1');
  const identity = parseMcpToolWireNameV1(wireName, new Set(Object.keys(mergedMcpServers)));
  const config = identity && mergedMcpServers[identity.server];
  if (!config || typeof config.command !== 'string') throw new Error('The Claude launch did not advertise the approved MCP relay');
  const { tsImport } = require('tsx/esm/api');
  const { connectStdioMcp } = await tsImport(path.join(root, 'packages/tests/src/testkit/externalMcp.ts'), {
    parentURL: pathToFileURL(__filename).href,
  });
  const { client } = await connectStdioMcp({
    command: config.command, args: config.args ?? [], cwd: process.cwd(), env: { ...process.env, ...config.env },
  });
  try {
    return await client.callTool({ name: identity.tool, arguments: input });
  } finally {
    await client.close();
  }
}

/** Calls Happier's own tools, or those of another tool server the Session was started with. */
async function callSessionMcpTool({ id: commandId, server = 'happier', name, arguments: args }) {
  const observation = { type: 'session_mcp_tool_outcome', invocationId, commandId, ts: Date.now() };
  let phase = 'relay_config';
  let client;
  try {
    const relay = mergedMcpServers[server];
    if (!relay || typeof relay.command !== 'string') throw new Error('Session MCP relay unavailable');
    phase = 'initialize';
    const [{ Client }, { StdioClientTransport }] = await Promise.all([
      import('@modelcontextprotocol/client'),
      import('@modelcontextprotocol/client/stdio'),
    ]);
    client = new Client({ name: 'fake-claude', version: '1' }, { supportedProtocolVersions: ['2025-11-25'] });
    await client.connect(new StdioClientTransport({ command: relay.command, args: relay.args ?? [],
      env: relay.env ?? {}, stderr: 'ignore' }));
    phase = 'tool_call';
    const result = await client.callTool({ name, arguments: args });
    safeAppendJsonl(logPath, { ...observation, result });
  } catch (error) {
    safeAppendJsonl(logPath, { ...observation, failure: { phase,
      ...(typeof error?.code === 'number' ? { code: error.code } : {}) } });
  } finally {
    await client?.close();
  }
}

// Ensure the transcript path exists even if this process is terminated before any SDK output is emitted.
safeAppendTranscriptJsonl({
  type: 'system',
  subtype: 'init',
  session_id: sessionId,
  cwd: process.cwd(),
  uuid: randomUUID(),
  timestamp: new Date().toISOString(),
});

const hook = parseHookForwarderCommand(argv);
const sessionStartReported = runHookForwarder({
  hook,
  payload: {
    session_id: sessionId,
    // Match the real Claude transcript location expected by the CLI handoff export path.
    transcript_path: transcriptPath,
    // Claude names how the Session started; Happier accepts a resume only on this proof.
    source: resumeSessionId ? 'resume' : 'startup',
  },
  logPath,
  invocationId,
});

function readSubmittedPromptText(msg) {
  const content = msg?.message?.content;
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return null;
  const parts = content.filter((part) => part && part.type === 'text' && typeof part.text === 'string').map((part) => part.text);
  return parts.length > 0 ? parts.join('') : null;
}

// Stdin lines in arrival order, except control_responses to this CLI's own control_requests, which settle
// the waiting request immediately (the real CLI blocks a turn on its hook callbacks while reading stdin).
function createSdkStdinReader() {
  const rl = readline.createInterface({ input: process.stdin });
  const pendingControlResponses = new Map();
  const queuedLines = [];
  let closed = false;
  let wake = null;
  rl.on('line', (line) => {
    try {
      const parsed = JSON.parse(String(line || '').trim());
      const requestId = parsed?.type === 'control_response' ? parsed.response?.request_id : null;
      const pending = typeof requestId === 'string' ? pendingControlResponses.get(requestId) : undefined;
      if (pending) {
        pendingControlResponses.delete(requestId);
        pending(parsed.response);
        return;
      }
    } catch {
      // Non-JSON lines are skipped by the consumer.
    }
    queuedLines.push(line);
    wake?.();
  });
  rl.on('close', () => {
    closed = true;
    for (const [requestId, pending] of pendingControlResponses) {
      pendingControlResponses.delete(requestId);
      pending(null);
    }
    wake?.();
  });
  return {
    awaitControlResponse(requestId) {
      return new Promise((resolveResponse) => {
        if (closed) resolveResponse(null);
        else pendingControlResponses.set(requestId, resolveResponse);
      });
    },
    async *lines() {
      for (;;) {
        if (queuedLines.length > 0) {
          yield queuedLines.shift();
          continue;
        }
        if (closed) return;
        await new Promise((resolveWake) => { wake = resolveWake; });
        wake = null;
      }
    },
  };
}

async function runSdkStreamUntilEof() {
  const stdinReader = createSdkStdinReader();
  // Callback ids the host registered for UserPromptSubmit in initialize.hooks.
  let userPromptSubmitCallbackIds = [];
  let initialized = false;
  let turn = 0;
  let triageCurrentUiPhase = null;
  let stagedTriageCurrentUiCommand = null;
  let turnUserMessageUuids = [];

  function emitSdk(obj) {
    process.stdout.write(`${JSON.stringify(obj)}\n`);
    // Claude's partial SDK packets are live-only. The assembled assistant message is durable.
    if (obj?.type !== 'stream_event') safeAppendTranscriptJsonl(obj);
    safeAppendJsonl(logPath, {
      type: 'sdk_stdout',
      invocationId,
      ts: Date.now(),
      messageType: obj?.type ?? null,
      messageSubtype: obj?.subtype ?? null,
    });
  }

  function createControlResponse(requestId, response) {
    return {
      type: 'control_response',
      response: {
        subtype: 'success',
        request_id: requestId,
        ...(response ? { response } : {}),
      },
    };
  }

  function createCanUseToolControlRequest(toolName, input) {
    return {
      type: 'control_request',
      request_id: `can_use_${randomUUID()}`,
      request: {
        subtype: 'can_use_tool',
        tool_name: toolName,
        input,
      },
    };
  }

  function createRuntimeDescriptorMessage() {
    return {
      type: 'event',
      name: 'runtime.descriptor',
      payload: {
        v: 1,
        agentId: 'fake-claude',
        provider: {
          backendMode: 'sdk',
          providerExtra: {
            owner: 'happier',
            schemaId: 'happier.executionRunRuntimeIdentity',
            v: 1,
            runtimeHandle: {
              backendId: 'claude',
              providerId: 'fake-claude',
              source: 'built_in',
            },
          },
        },
      },
    };
  }

  function createRuntimeCapabilitiesMessage() {
    return {
      type: 'event',
      name: 'runtime.capabilities',
      payload: {
        executionRun: { supported: true },
      },
    };
  }

  const continuityScenario = scenario === 'daemon-runtime-continuity';
  const usageAccounting = scenario === 'usage-accounting';
  const sdkModel = usageAccounting ? 'recap-private-model-witness' : answeringModel;
  // Rules like [{ prompt: 'text the prompt contains', input_tokens, output_tokens }]; the first match names the turn's tokens.
  const turnUsageRules = process.env.HAPPIER_E2E_FAKE_CLAUDE_TURN_USAGE ? JSON.parse(process.env.HAPPIER_E2E_FAKE_CLAUDE_TURN_USAGE) : null;
  const runningUsage = { input: 0, output: 0 };
  let sdkUsage = usageAccounting
    ? { input_tokens: 19, output_tokens: 7, cache_read_input_tokens: 5, cache_creation_input_tokens: 3 }
    : { input_tokens: 1, output_tokens: 1 };

  function createSystemInitMessage() {
    const mcpServers = Object.keys(mergedMcpServers || {}).map((name) => ({
      name,
      status: 'connected',
    }));

    const tools = (() => {
      const base = ['Bash(echo)'];
      if (hostedAskTool) base.push(hostedAskTool);
      if (scenario === 'permission-prompt-write' || scenario === 'permission-redirect-write') {
        base.push('Write');
      }
      if (scenario === 'permission-redirect-plan') base.push('ExitPlanMode');
      if (scenario === 'work-loop-question' || scenario === 'delegate-evidence-json') {
        base.push('AskUserQuestion');
      }
      if (scenario === 'transcript-activity-feed') {
        base.push('Diff', 'Edit', 'Bash(echo)');
      }
      return base;
    })();

    return {
      type: 'system',
      subtype: 'init',
      apiKeySource: 'project',
      claude_code_version: '0.0.0-fake',
      cwd: process.cwd(),
      tools,
      mcp_servers: mcpServers,
      model: sdkModel,
      permissionMode: 'default',
      slash_commands: ['/help'],
      output_style: 'default',
      skills: [],
      plugins: [],
      uuid: randomUUID(),
      session_id: sessionId,
    };
  }

  function createAssistantMessage(content) {
    return {
      type: 'assistant',
      parent_tool_use_id: null,
      uuid: randomUUID(),
      session_id: sessionId,
      message: {
        // Message ids must be unique across *vendor sessions* (separate processes) because the Happier UI
        // can render fork chains that include messages from multiple sessions in a single transcript list.
        // Keep ids stable within a turn so multi-chunk scenarios still update the same logical message.
        id: `fake-assistant-${processNonce}-${turn}`,
        type: 'message',
        role: 'assistant',
        model: sdkModel,
        content,
        stop_reason: 'end_turn',
        stop_sequence: null,
        usage: sdkUsage,
      },
    };
  }

  function createUserMessage(content) {
    return {
      type: 'user',
      parent_tool_use_id: null,
      uuid: randomUUID(),
      session_id: sessionId,
      message: { role: 'user', content },
    };
  }

  function createResultSuccess() {
    return {
      type: 'result',
      subtype: 'success',
      result: `FAKE_CLAUDE_DONE_${turn}`,
      num_turns: turn,
      usage: sdkUsage,
      modelUsage: usageAccounting ? {
        [sdkModel]: {
          inputTokens: sdkUsage.input_tokens,
          outputTokens: sdkUsage.output_tokens,
          cacheReadInputTokens: sdkUsage.cache_read_input_tokens,
          cacheCreationInputTokens: sdkUsage.cache_creation_input_tokens,
        },
      } : turnUsageRules ? {
        // The native result reports running totals for the whole Session.
        [sdkModel]: { inputTokens: runningUsage.input, outputTokens: runningUsage.output,
          cacheReadInputTokens: 0, cacheCreationInputTokens: 0 },
      } : {},
      permission_denials: [],
      total_cost_usd: usageAccounting ? 0.85 : 0,
      duration_ms: 1,
      duration_api_ms: 1,
      is_error: false,
      stop_reason: null,
      ...(turnUserMessageUuids.length
        ? { user_message_uuids: [...turnUserMessageUuids], user_message_uuid: turnUserMessageUuids[turnUserMessageUuids.length - 1] }
        : {}),
      uuid: randomUUID(),
      session_id: sessionId,
    };
  }

  function extractVoiceToolResults(promptText) {
    const marker = 'VOICE_TOOL_RESULTS_JSON:';
    const markerIndex = String(promptText).indexOf(marker);
    if (markerIndex < 0) return null;

    const raw = String(promptText).slice(markerIndex + marker.length).trim();
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed?.toolResults) ? parsed.toolResults : null;
    } catch {
      return null;
    }
  }

  function resolveCurrentUiReadEvidence(toolResults) {
    if (!Array.isArray(toolResults)) return null;
    const readResult = toolResults.find((toolResult) => toolResult?.t === 'readCurrentUiContext')?.result;
    const commands = Array.isArray(readResult?.commands) ? readResult.commands : [];
    const openIssueB = commands.find((command) => command?.title === 'Open issue B');
    const command = openIssueB || commands.find((candidate) => typeof candidate?.id === 'string');
    const commandId = typeof command?.id === 'string' ? command.id : null;
    if (!commandId) return null;
    const commandTitle = typeof command?.title === 'string' ? command.title : commandId;
    const entity = readResult?.entity;
    const entityTitle = typeof entity?.label === 'string'
      ? entity.label
      : typeof entity?.title === 'string'
        ? entity.title
        : null;
    return { commandId, commandTitle, entityTitle };
  }

  function resolveCurrentUiInvocationErrorCode(toolResults) {
    if (!Array.isArray(toolResults)) return null;
    const result = toolResults.find((toolResult) => toolResult?.t === 'invokeCurrentUiCommand')?.result;
    return typeof result?.errorCode === 'string' ? result.errorCode : null;
  }

  function emitVoiceActions(text, actions) {
    emitSdk(createAssistantMessage([
      {
        type: 'text',
        text: [
          text,
          '',
          '<voice_actions>',
          JSON.stringify({ actions }),
          '</voice_actions>',
        ].join('\n'),
      },
    ]));
    emitSdk(createResultSuccess());
  }

  for await (const line of stdinReader.lines()) {
    const trimmed = String(line || '').trim();
    if (!trimmed) continue;
    let msg;
    try {
      msg = JSON.parse(trimmed);
    } catch {
      continue;
    }

    // Respond to Agent SDK control requests (initialize, set_permission_mode, etc).
    if (msg && typeof msg === 'object' && msg.type === 'control_request') {
      const requestId = typeof msg.request_id === 'string' ? msg.request_id : null;
      safeAppendJsonl(logPath, {
        type: 'sdk_stdin',
        invocationId,
        ts: Date.now(),
        messageType: msg?.type ?? null,
        controlSubtype: msg?.request?.subtype ?? null,
        requestId,
        hasUserText: false,
      });
      if (msg.request?.subtype === 'initialize') {
        const matchers = Array.isArray(msg.request?.hooks?.UserPromptSubmit) ? msg.request.hooks.UserPromptSubmit : [];
        userPromptSubmitCallbackIds = matchers.flatMap((matcher) => (
          Array.isArray(matcher?.hookCallbackIds) ? matcher.hookCallbackIds.filter((id) => typeof id === 'string') : []
        ));
      }
      if (requestId) {
        emitSdk(createControlResponse(requestId));
      }
      continue;
    }

    const promptText = extractUserTextFromSdkMessage(msg);
    safeAppendJsonl(logPath, {
      type: 'sdk_stdin',
      invocationId,
      ts: Date.now(),
      messageType: msg?.type ?? null,
      messageRole: msg?.message?.role ?? null,
      hasUserText: Boolean(promptText),
      userTextLength: typeof promptText === 'string' ? promptText.length : null,
      userTextPreview: typeof promptText === 'string' ? promptText.slice(0, 800) : null,
      messageUuid: typeof msg?.uuid === 'string' ? msg.uuid : null,
      ...(shouldLogFullStdin && typeof promptText === 'string' ? { userText: promptText } : {}),
    });
    if (!promptText) continue;

    // Custody is acknowledged before UserPromptSubmit can await the host's
    // accepted Turn publication. Generation and the user replay stay after the hook.
    const submittedUuid = msg && msg.type === 'user' && typeof msg.uuid === 'string' && msg.uuid ? msg.uuid : null;
    turnUserMessageUuids = submittedUuid ? [submittedUuid] : [];
    if (replayUserMessages && submittedUuid) {
      emitSdk({ type: 'command_lifecycle', command_uuid: submittedUuid, state: 'started', uuid: randomUUID(), session_id: sessionId });
    }
    const submittedPrompt = readSubmittedPromptText(msg) ?? promptText;
    const sessionActionMarker = 'SESSION_MCP_ACTION_JSON:';
    const sessionActionIndex = promptText.indexOf(sessionActionMarker);
    // The real CLI finishes SessionStart before it takes the first message.
    if (scenario === 'auth-refused-while-stale-token' || scenario === 'usage-limit-once' || scenario === 'usage-limit-on-pool-account'
        || echoesAndDrivesSessionMcp) await sessionStartReported;
    let promptBlocked = false;
    for (const callbackId of userPromptSubmitCallbackIds) {
      const hookRequestId = `fake-claude-hook-${randomUUID()}`;
      const hookResponse = stdinReader.awaitControlResponse(hookRequestId);
      process.stdout.write(`${JSON.stringify({
        type: 'control_request',
        request_id: hookRequestId,
        request: {
          subtype: 'hook_callback',
          callback_id: callbackId,
          input: {
            session_id: sessionId,
            transcript_path: transcriptPath,
            cwd: process.cwd(),
            permission_mode: 'default',
            hook_event_name: 'UserPromptSubmit',
            prompt: submittedPrompt,
          },
        },
      })}\n`);
      const response = await hookResponse;
      safeAppendJsonl(logPath, { type: 'sdk_hook_callback', invocationId, ts: Date.now(), hookEventName: 'UserPromptSubmit',
        responseSubtype: response?.subtype ?? null });
      if (response?.subtype === 'success' && response.response?.continue === false) promptBlocked = true;
    }

    if (!initialized) {
      initialized = true;
      emitSdk(createSystemInitMessage());
    }

    if (replayUserMessages && submittedUuid) {
      emitSdk({ type: 'user', message: msg.message, parent_tool_use_id: null, session_id: sessionId, uuid: submittedUuid,
        timestamp: new Date().toISOString(), cwd: process.cwd(), isReplay: true });
    } else {
      // The real CLI persists every accepted prompt as a transcript user row, replayed or not.
      safeAppendTranscriptJsonl({ type: 'user', message: msg.message, parent_tool_use_id: null, session_id: sessionId,
        uuid: submittedUuid ?? randomUUID(), timestamp: new Date().toISOString(), cwd: process.cwd() });
    }
    if (promptBlocked) {
      // Assumed shape: a hook that returns continue:false stops this prompt before generation; the turn still settles.
      emitSdk({ ...createResultSuccess(), result: '' });
      continue;
    }

    const now = Date.now();
    turn += 1;
    if (turnUsageRules) {
      const { input_tokens, output_tokens, omitCacheFields } = turnUsageRules.find(rule => String(promptText).includes(rule.prompt));
      // The native Agent reports zeros for unused cache, but passes on a gateway's message that leaves both fields out.
      sdkUsage = { input_tokens, output_tokens, ...(omitCacheFields ? {} : { cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }) };
      runningUsage.input += input_tokens;
      runningUsage.output += output_tokens;
    }

    const sessionTool = drivesSessionMcp ? readSessionMcpToolCommand(submittedPrompt) : undefined;
    if (sessionTool) {
      await callSessionMcpTool(sessionTool);
      emitSdk(createResultSuccess());
      continue;
    }

    const repair = drivesSessionMcp && process.env.HAPPIER_E2E_FAKE_CLAUDE_REPAIR
      ? JSON.parse(process.env.HAPPIER_E2E_FAKE_CLAUDE_REPAIR) : null;
    if (repair && submittedPrompt?.includes(repair.prompt)) {
      const relative = path.relative(process.cwd(), repair.path);
      if (!relative || path.isAbsolute(relative) || relative.split(path.sep)[0] === '..') {
        throw new Error('Configured repair must name a file in the fixture checkout');
      }
      let content = await fs.promises.readFile(repair.path, 'utf8');
      for (const { from, to } of repair.replacements) {
        if (!content.includes(from)) throw new Error('Configured repair did not match the fixture source');
        content = content.replaceAll(from, to);
      }
      const input = { file_path: repair.path, content };
      const toolId = randomUUID();
      emitSdk(createAssistantMessage([{ type: 'tool_use', id: toolId, name: 'Write', input }]));
      const request = createCanUseToolControlRequest('Write', input);
      request.request.tool_use_id = toolId;
      const answer = stdinReader.awaitControlResponse(request.request_id);
      emitSdk(request);
      const response = await answer;
      const allowed = response?.response?.behavior === 'allow';
      if (allowed) await fs.promises.writeFile(repair.path, content, 'utf8');
      emitSdk(createUserMessage([{ type: 'tool_result', tool_use_id: toolId,
        content: allowed ? 'Fixture source updated' : 'File write refused', is_error: !allowed }]));
      emitSdk(createResultSuccess());
      continue;
    }

    // Fake only Claude's SDK transport: the real daemon owns recovery and Pending.
    if (scenario === 'usage-limit-once') {
      const previousEvents = fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : '';
      if (!previousEvents.includes('"type":"sdk_usage_limit"')) {
        const resetAtMs = now + Number(process.env.HAPPIER_E2E_FAKE_CLAUDE_RESET_DELAY_MS || '8000');
        safeAppendJsonl(logPath, { type: 'sdk_usage_limit', invocationId, sessionId, resetAtMs, ts: now });
        emitSdk({
          type: 'rate_limit_event',
          rate_limit_info: { status: 'rejected', rateLimitType: 'five_hour', resetsAt: resetAtMs / 1000, utilization: 1 },
          uuid: randomUUID(),
          session_id: sessionId,
        });
        emitSdk({ ...createResultSuccess(), subtype: 'error_during_execution', is_error: true, errors: ['Usage limit reached'], result: 'Usage limit reached' });
        continue;
      }
      const acceptSignal = process.env.HAPPIER_E2E_FAKE_CLAUDE_CONTINUATION_ACCEPT_SIGNAL;
      const acceptTimeoutMs = Number(process.env.HAPPIER_E2E_FAKE_CLAUDE_CONTINUATION_ACCEPT_TIMEOUT_MS);
      if (acceptSignal && (!Number.isFinite(acceptTimeoutMs) || acceptTimeoutMs <= 0)) {
        throw new Error('continuation_accept_signal_timeout_not_configured');
      }
      const acceptDeadline = Date.now() + acceptTimeoutMs;
      while (acceptSignal && !fs.existsSync(acceptSignal)) {
        const remainingMs = acceptDeadline - Date.now();
        if (remainingMs <= 0) throw new Error('continuation_accept_signal_timeout');
        await new Promise((resolveWait) => setTimeout(resolveWait, Math.min(20, remainingMs)));
      }
      safeAppendJsonl(logPath, { type: 'sdk_continuation_accepted', invocationId, sessionId, ts: Date.now() });
    }

    if (scenario === 'usage-limit-on-pool-account') {
      const accessToken = readNativeOauthAccessToken();
      const account = accessToken === 'pool-continuation-account-a' ? 'a'
        : accessToken === 'pool-continuation-account-b' ? 'b' : 'unexpected';
      const input = submittedPrompt.trimEnd().split('\n').at(-1);
      const refused = account === 'a' && input?.startsWith('pool continuation birch');
      safeAppendJsonl(logPath, { type: 'sdk_pool_input', input, refused, account, model: sdkModel, invocationId, ts: now });
      if (refused) {
        const refusalSignal = process.env.HAPPIER_E2E_FAKE_CLAUDE_POOL_REFUSAL_SIGNAL;
        const refusalDeadline = Date.now() + 30_000;
        while (refusalSignal && !fs.existsSync(refusalSignal)) {
          if (Date.now() >= refusalDeadline) throw new Error('pool_refusal_signal_timeout');
          await new Promise((resolveWait) => setTimeout(resolveWait, 20));
        }
        if (input === 'pool continuation birch after partial output') {
          emitSdk(createAssistantMessage([{ type: 'text', text: 'I started work on birch.' }]));
        }
        emitSdk({
          type: 'rate_limit_event',
          rate_limit_info: { status: 'rejected', rateLimitType: 'five_hour', resetsAt: (now + 3600000) / 1000, utilization: 1 },
          uuid: randomUUID(),
          session_id: sessionId,
        });
        emitSdk({ ...createResultSuccess(), subtype: 'error_during_execution', is_error: true,
          errors: ['Usage limit reached'], result: 'Usage limit reached' });
        continue;
      }
    }

    // Refuses the sign-in it was started with; a renewed one is accepted.
    if (scenario === 'auth-refused-while-stale-token') {
      // The real CLI names the organization of its sign-in after the first message and is refused about two seconds
      // later. Happier decides by that line which account was refused.
      if (turn === 1) {
        safeAppendTranscriptJsonl({ type: 'attachment', attachment: { type: 'credential_org', organizationUuid: readNativeOauthOrganization() },
          isSidechain: false, sessionId, uuid: randomUUID(), timestamp: new Date().toISOString() });
        await new Promise((resolveWait) => setTimeout(resolveWait, 2_000));
      }
      const refused = /\bstale\b/iu.test(readNativeOauthAccessToken());
      safeAppendJsonl(logPath, { type: refused ? 'sdk_auth_refused' : 'sdk_auth_accepted', invocationId, sessionId, userText: submittedPrompt, ts: now });
      if (refused) {
        const text = 'Failed to authenticate. API Error: 401 OAuth token has expired.';
        emitSdk({ ...createAssistantMessage([{ type: 'text', text }]), error: 'authentication_failed',
          api_error_type: 'authentication_error', api_error_status: 401 });
        emitSdk({ ...createResultSuccess(), is_error: true, api_error_status: 401, result: text });
        continue;
      }
    }

    if (scenario === 'memory-hints-json') {
      const match = String(promptText).match(/OPENCLAW_MEMORY_SENTINEL_[A-Za-z0-9_-]+/);
      const sentinel = match ? match[0] : `FAKE_MEMORY_SENTINEL_${turn}`;

      const assistant = createAssistantMessage([
        {
          type: 'text',
          text: JSON.stringify({
            shard: {
              v: 1,
              seqFrom: 0,
              seqTo: 0,
              createdAtFromMs: 0,
              createdAtToMs: 0,
              summary: `Summary shard for ${sentinel}`,
              keywords: ['openclaw', sentinel],
              entities: [],
              decisions: [],
            },
            synopsis: {
              v: 1,
              seqTo: 0,
              updatedAtMs: now,
              synopsis: `Session synopsis including ${sentinel}`,
            },
          }),
        },
      ]);

      emitSdk(assistant);
      emitSdk(createResultSuccess());
      continue;
    }

    if (scenario === 'permission-prompt-write' && submittedPrompt.includes('Ask two independent native questions.')) {
      const input = { questions: [{
        question: 'Which path should the worker take?', header: 'Path', multiSelect: false,
        options: [{ label: 'Direct', description: 'Use the direct path' }, { label: 'Scenic', description: 'Use the scenic path' }],
      }] };
      const requests = [1, 2].map(index => {
        const toolUseId = `tool_parallel_question_${turn}_${index}`;
        const request = createCanUseToolControlRequest('AskUserQuestion', input);
        request.request.tool_use_id = toolUseId;
        return { toolUseId, request };
      });
      const answers = requests.map(async ({ toolUseId, request }, index) => {
        const response = await stdinReader.awaitControlResponse(request.request_id);
        const behavior = response?.response?.behavior;
        const answer = response?.response?.updatedInput?.answers?.[input.questions[0].question];
        safeAppendJsonl(logPath, { type: 'parallel_run_question_answer', invocationId,
          requestId: request.request_id, nativeQuestion: index + 1, behavior, answer });
        return { type: 'tool_result', tool_use_id: toolUseId,
          content: behavior === 'allow' ? (answer ?? 'Answered') : 'Question declined', is_error: behavior !== 'allow' };
      });
      emitSdk(createAssistantMessage(requests.map(({ toolUseId }) => ({
        type: 'tool_use', id: toolUseId, name: 'AskUserQuestion', input,
      }))));
      emitSdk(requests[0].request);
      await waitForRuntimeContinuityReleaseFile();
      emitSdk(requests[1].request);
      emitSdk(createUserMessage(await Promise.all(answers)));
      emitSdk(createAssistantMessage([{ type: 'text', text: 'Both native questions settled.' }]));
      emitSdk(createResultSuccess());
      continue;
    }

    const reportDelegateEvidence = scenario === 'delegate-evidence-json'
      && sessionActionIndex < 0 && submittedPrompt.includes('Work Loop delegate:');
    const reviewQuestion = scenario === 'review-json' && submittedPrompt.includes('Review fixture question:');
    const continueAfterQuestion = reportDelegateEvidence || reviewQuestion;
    if ((scenario === 'work-loop-question' && submittedPrompt.includes('Work Loop Run question:')) || continueAfterQuestion) {
      const toolUseId = `tool_question_${turn}`;
      const input = { questions: [{
        question: 'Which path should the worker take?', header: 'Path', multiSelect: false,
        options: [{ label: 'Direct', description: 'Use the direct path' }, { label: 'Scenic', description: 'Use the scenic path' }],
      }] };
      const request = createCanUseToolControlRequest('AskUserQuestion', input);
      const answer = stdinReader.awaitControlResponse(request.request_id);
      emitSdk(createRuntimeDescriptorMessage());
      emitSdk(createRuntimeCapabilitiesMessage());
      emitSdk(createAssistantMessage([{ type: 'tool_use', id: toolUseId, name: 'AskUserQuestion', input }]));
      emitSdk(request);
      const response = await answer;
      const accepted = response?.response?.behavior === 'allow'
        && response.response.updatedInput?.answers?.[input.questions[0].question] === 'Direct';
      safeAppendJsonl(logPath, { type: 'work_loop_question_answer', invocationId,
        outcome: response?.response?.behavior ?? response?.subtype ?? 'closed',
        accepted });
      if (!continueAfterQuestion || !accepted) {
        emitSdk(createAssistantMessage([{ type: 'text', text: 'The Run question settled.' }]));
        emitSdk(createResultSuccess());
        continue;
      }
    }

    if (scenario === 'permission-redirect-plan' && turn === 1) {
      emitSdk(createRuntimeDescriptorMessage());
      emitSdk(createRuntimeCapabilitiesMessage());
      const toolUseId = 'tool_plan_review';
      const input = { plan: 'Use the existing test fixture.' };
      emitSdk(createAssistantMessage([{ type: 'tool_use', id: toolUseId, name: 'ExitPlanMode', input }]));
      const request = createCanUseToolControlRequest('ExitPlanMode', input);
      request.request.tool_use_id = toolUseId;
      const answer = stdinReader.awaitControlResponse(request.request_id);
      emitSdk(request);
      const response = await answer;
      safeAppendJsonl(logPath, { type: 'permission_plan_answer', invocationId,
        behavior: response?.response?.behavior ?? 'closed',
        feedbackMatches: response?.response?.message === process.env.HAPPIER_E2E_FAKE_CLAUDE_EXPECTED_FEEDBACK });
      emitSdk(createUserMessage([{ type: 'tool_result', tool_use_id: toolUseId, content: 'Plan change requested', is_error: true }]));
      emitSdk(createResultSuccess());
      continue;
    }

    if (hostedAskTool && submittedPrompt.includes('Open the release journal.')) {
      const toolUseId = `tool_release_journal_${turn}`;
      const input = {};
      const request = createCanUseToolControlRequest(hostedAskTool, input);
      request.request.tool_use_id = toolUseId;
      const answer = stdinReader.awaitControlResponse(request.request_id);
      emitSdk(createRuntimeDescriptorMessage());
      emitSdk(createRuntimeCapabilitiesMessage());
      emitSdk(createAssistantMessage([{ type: 'tool_use', id: toolUseId, name: hostedAskTool, input }]));
      emitSdk(request);
      const response = await answer;
      const behavior = response?.response?.behavior ?? 'closed';
      safeAppendJsonl(logPath, { type: 'permission_mcp_answer', invocationId, toolUseId, behavior });
      const outcome = behavior === 'allow'
        ? await callApprovedManagedTool(hostedAskTool, input)
        : { content: [{ type: 'text', text: 'Release journal access refused.' }], isError: true };
      emitSdk(createUserMessage([{ type: 'tool_result', tool_use_id: toolUseId,
        content: outcome.content, is_error: outcome.isError === true }]));
      emitSdk(createResultSuccess());
      continue;
    }

    if (scenario === 'permission-prompt-write' || (scenario === 'permission-redirect-write' && turn === 1)) {
      emitSdk(createRuntimeDescriptorMessage());
      emitSdk(createRuntimeCapabilitiesMessage());
      const writeToolUseId = `tool_write_${turn}`;
      const filePath = process.env.HAPPIER_E2E_FAKE_CLAUDE_PERMISSION_PATH
        || `/tmp/happier-e2e-permission-${turn}.txt`;
      const writeInput = { file_path: filePath, content: `hello from ui e2e ${turn}` };

      const assistant = createAssistantMessage([
        { type: 'text', text: `Attempting to write ${filePath}.` },
        {
          type: 'tool_use',
          id: writeToolUseId,
          name: 'Write',
          input: writeInput,
        },
      ]);

      emitSdk(assistant);
      const request = createCanUseToolControlRequest('Write', writeInput);
      request.request.tool_use_id = writeToolUseId;
      if (scenario === 'permission-redirect-write' || process.env.HAPPIER_E2E_FAKE_CLAUDE_PERMISSION_PATH) {
        const answer = stdinReader.awaitControlResponse(request.request_id);
        emitSdk(request);
        const response = await answer;
        const behavior = response?.response?.behavior ?? 'closed';
        safeAppendJsonl(logPath, { type: 'permission_write_answer', invocationId,
          requestId: request.request_id, behavior });
        if (behavior === 'allow' && process.env.HAPPIER_E2E_FAKE_CLAUDE_PERMISSION_PATH) {
          await fs.promises.writeFile(filePath, writeInput.content, 'utf8');
          emitSdk(createUserMessage([{ type: 'tool_result', tool_use_id: writeToolUseId, content: 'File written' }]));
        }
        emitSdk(createResultSuccess());
        continue;
      }
      emitSdk(request);
      // Intentionally omit the result message: the agent SDK will pause the turn
      // until the client approves/denies the permission and provides a tool_result.
      continue;
    }

    if (scenario === 'transcript-activity-feed') {
      const diffToolUseId = `tool_diff_${turn}`;
      const editToolUseId = `tool_edit_${turn}`;
      const bashToolUseId = `tool_bash_${turn}`;
      const filler = Array.from({ length: 24 }, (_, i) => `• activity ${turn} line ${i + 1}`).join('\n');

      const unifiedDiff = [
        'diff --git a/src/demo.ts b/src/demo.ts',
        '--- a/src/demo.ts',
        '+++ b/src/demo.ts',
        '@@ -1 +1,3 @@',
        '-export function add(a:number,b:number){return a+b}',
        '+export function add(a: number, b: number) {',
        '+  return a + b',
        '+}',
        '',
      ].join('\n');

      emitSdk(
        createAssistantMessage([
          { type: 'text', text: `FAKE_TRANSCRIPT_ACTIVITY_FEED_START_${turn}\n${filler}` },
        ]),
      );

      emitSdk(
        createAssistantMessage([
          {
            type: 'tool_use',
            id: diffToolUseId,
            name: 'Diff',
            input: {
              files: [{ file_path: 'src/demo.ts', unified_diff: unifiedDiff }],
            },
          },
        ]),
      );
      emitSdk(createUserMessage([{ type: 'tool_result', tool_use_id: diffToolUseId, content: 'ok' }]));

      emitSdk(
        createAssistantMessage([
          {
            type: 'tool_use',
            id: editToolUseId,
            name: 'Edit',
            input: {
              file_path: 'src/demo.ts',
              old_string: 'export function add(a:number,b:number){return a+b}',
              new_string: 'export function add(a: number, b: number) {\\n  return a + b\\n}',
            },
          },
        ]),
      );
      emitSdk(createUserMessage([{ type: 'tool_result', tool_use_id: editToolUseId, content: 'ok' }]));

      emitSdk(
        createAssistantMessage([
          {
            type: 'tool_use',
            id: bashToolUseId,
            name: 'Bash',
            input: { command: 'echo hello' },
          },
        ]),
      );
      emitSdk(createUserMessage([{ type: 'tool_result', tool_use_id: bashToolUseId, content: 'hello' }]));

      emitSdk(
        createAssistantMessage([
          { type: 'text', text: `FAKE_TRANSCRIPT_ACTIVITY_FEED_DONE_${turn}\n${filler}` },
        ]),
      );
      emitSdk(createResultSuccess());
      continue;
    }

    if (scenario === 'thinking-markdown-stream') {
      const part1 = [
        '**Considering',
        'Codex',
        'functionalities**',
        '',
        'In',
        'Codex,',
        'I',
        'can',
        'perform',
        '`git',
        'diff`',
        'in',
        'the',
        'terminal.',
        'For',
        'reading,',
        'I',
        'can',
        'use',
        '`ls`',
        'or',
        '`cat`.',
        'For',
        'subagents,',
        "there's",
        'a',
        '`mcp__happier__subagents_delegate_start`',
        'tool',
        '-',
        'we',
        'might',
        'plan',
        'how',
        'to',
        'execute',
        'it.',
      ].join('\n');

      const part2 = [
        '**Exploring',
        'reasoning',
        'options**',
        '',
        'The',
        'user',
        'wants',
        'reasoning,',
        'but',
        'the',
        'system',
        'advises',
        'against',
        'revealing',
        'my',
        'internal',
        'thought',
        'process.',
        'Yet,',
        'they',
        'explicitly',
        'requested',
        'a',
        '"web',
        'fetch".',
      ].join('\n');

      const part3 = [
        '**Considering',
        'commands',
        'and',
        'tools**',
        '',
        'I',
        'think',
        'it',
        'might',
        'be',
        'better',
        'to',
        'use',
        '`curl`',
        'for',
        'the',
        '"web',
        'fetch"',
        'instead',
        'of',
        '`web.run`.',
        '',
        '```sh',
        'curl -I https://example.com',
        '```',
      ].join('\n');

      emitSdk(createAssistantMessage([{ type: 'thinking', thinking: part1 }]));
      emitSdk(createAssistantMessage([{ type: 'thinking', thinking: part2 }]));
      emitSdk(createAssistantMessage([{ type: 'thinking', thinking: part3 }]));
      emitSdk(createAssistantMessage([{
        type: 'text',
        text: [
          `FAKE_CLAUDE_OK_${turn}`,
          '',
          '```mermaid',
          'flowchart LR',
          'A[Collect requirements] --> B[Compare approaches] --> C[Draft implementation]',
          'C --> D[Review the proposal] --> E[Make the changes] --> F[Verify existing behavior]',
          'F --> G[Run validation] --> H[Review the results] --> I[Ready for release]',
          '```',
        ].join('\n'),
      }]));
      emitSdk(createResultSuccess());
      continue;
    }

    if (scenario === 'taskoutput-sidechain') {
      const agentId = `agent_${turn}`;
      const taskToolUseId = `tool_task_${turn}`;
      const taskOutputToolUseId = `tool_taskoutput_${turn}`;

      const assistant = createAssistantMessage([
        {
          type: 'tool_use',
          id: taskToolUseId,
          name: 'Task',
          input: {
            description: `fake task ${turn}`,
            prompt: `do side work ${turn}`,
            subagent_type: 'general',
            run_in_background: true,
          },
        },
        {
          type: 'tool_use',
          id: taskOutputToolUseId,
          name: 'TaskOutput',
          input: { task_id: agentId, block: true, timeout: 2000 },
        },
      ]);

      const taskToolResult = createUserMessage([
        { type: 'tool_result', tool_use_id: taskToolUseId, content: `agentId: ${agentId}` },
      ]);

      const jsonl = [
        // Prompt root (string content) should be filtered out by Happier to avoid duplicate synthetic roots.
        {
          type: 'user',
          uuid: `u_prompt_${turn}`,
          parentUuid: null,
          timestamp: new Date().toISOString(),
          sessionId,
          userType: 'external',
          cwd: process.cwd(),
          version: '0.0.0',
          gitBranch: 'main',
          isSidechain: true,
          agentId,
          message: { role: 'user', content: `do side work ${turn}` },
        },
        {
          type: 'assistant',
          uuid: `u_assistant_${turn}`,
          parentUuid: null,
          timestamp: new Date().toISOString(),
          sessionId,
          userType: 'external',
          cwd: process.cwd(),
          version: '0.0.0',
          gitBranch: 'main',
          isSidechain: true,
          agentId,
          message: { role: 'assistant', content: [{ type: 'text', text: `FAKE_TASKOUTPUT_SIDECHAIN_OK_${turn}` }] },
        },
      ]
        .map((l) => JSON.stringify(l))
        .join('\n')
        .concat('\n');

      const taskOutputToolResult = createUserMessage([
        { type: 'tool_result', tool_use_id: taskOutputToolUseId, content: jsonl },
      ]);

      emitSdk(assistant);
      emitSdk(taskToolResult);
      emitSdk(taskOutputToolResult);
      emitSdk(createResultSuccess());
      continue;
    }

    if (scenario === 'scm-summary-json') {
      const refs = [...new Set(promptText.match(/\bc\d+\b/g) ?? [])];
      emitSdk(createAssistantMessage([{ type: 'text', text: JSON.stringify({
        summaryMarkdown: 'Captured change explained.',
        walkthrough: { title: 'Captured change', intro: '', stops: [{ id: 'change', title: 'Change',
          explanationMarkdown: 'The captured change.', changeRefs: refs }], otherChangeRefs: [] },
        commitPlan: { groups: [{ id: 'change', message: 'fix: captured change', rationale: '', changeRefs: refs }], leftOutChangeRefs: [] },
      }) }]));
      emitSdk(createResultSuccess());
      continue;
    }

    if (scenario === 'review-json') {
      if (promptText.includes('Question for the guest conversation:')) {
        emitSdk(createAssistantMessage([{ type: 'text', text: fakeClaudeEchoResponseText(promptText) }]));
        emitSdk(createResultSuccess());
        continue;
      }
      const hold = process.env.HAPPIER_E2E_FAKE_CLAUDE_REVIEW_HOLD_FILE;
      if (hold && fs.existsSync(hold)) {
        safeAppendJsonl(logPath, { type: 'review_held', invocationId });
        await waitForRuntimeContinuityReleaseFile();
      }
      const findingsJson = process.env.HAPPIER_E2E_FAKE_CLAUDE_REVIEW_FINDINGS;
      const assistant = createAssistantMessage([
        {
          type: 'text',
          text: JSON.stringify({
            reviewOutcome: 'complete',
            summary: `FAKE_REVIEW_SUMMARY_${turn}`,
            overviewMarkdown: 'Synthetic native Review fixture.',
            questions: [],
            assumptions: [],
            findings: findingsJson === undefined ? [
              {
                id: `f_${turn}_1`,
                title: 'Fake finding',
                severity: 'low',
                category: 'style',
                summary: 'Fake finding summary',
                filePath: 'README.md',
                startLine: 1,
                endLine: 1,
                suggestion: 'No-op',
              },
            ] : JSON.parse(findingsJson),
          }),
        },
      ]);

      emitSdk(assistant);
      emitSdk(createResultSuccess());
      continue;
    }

    if (scenario === 'plan-json') {
      const assistant = createAssistantMessage([
        {
          type: 'text',
          text: JSON.stringify({
            summary: `FAKE_PLAN_SUMMARY_${turn}`,
            sections: [{ title: 'Phase 1', items: ['Do the thing', 'Verify'] }],
            risks: ['Fake risk'],
            milestones: [{ title: 'M1', details: 'Fake milestone' }],
            recommendedBackendId: 'claude',
          }),
        },
      ]);

      emitSdk(assistant);
      emitSdk(createResultSuccess());
      continue;
    }

    // Execute from the actual vendor process: Agent-visible contexts intentionally
    // carry no bearer, and the real Session MCP owner admits this Agent tree.
    if (sessionActionIndex >= 0) {
      const request = JSON.parse(promptText.slice(sessionActionIndex + sessionActionMarker.length).trim());
      const toolUseId = randomUUID();
      const proposal = createAssistantMessage([{ type: 'tool_use', id: toolUseId,
        name: 'mcp__happier__action_execute', input: { actionId: request.actionId, input: request.input } }]);
      proposal.message.stop_reason = 'tool_use';
      // Native model readback comes from the causing assistant packet. A tool
      // cannot precede that packet, as it did in this fixture's first MCP turn.
      emitSdk(proposal);
      const { executeSessionMcpAction } = await importSessionMcpSource('cli/commands/toolsSessionMcp.ts');
      const result = await executeSessionMcpAction(request.actionId, request.input, { actionRequestId: request.actionRequestId });
      safeAppendJsonl(logPath, { type: 'session_mcp_action_result', invocationId,
        requestId: request.requestId, result, pid: process.pid, ts: Date.now() });
      emitSdk(createUserMessage([{ type: 'tool_result', tool_use_id: toolUseId,
        content: JSON.stringify(result), is_error: !result.ok }]));
      emitSdk(createAssistantMessage([{ type: 'text', text: `FAKE_CLAUDE_OK_${turn}` }]));
      emitSdk(createResultSuccess());
      continue;
    }

    if (scenario === 'delegate-json' || reportDelegateEvidence) {
      const assistant = createAssistantMessage([
        {
          type: 'text',
          text: JSON.stringify({
            summary: `FAKE_DELEGATE_SUMMARY_${turn}`,
            deliverables: [{ id: `d_${turn}_1`, title: 'Fake deliverable', details: 'Fake details' }],
            ...(reportDelegateEvidence ? {
              evidence: [{ kind: 'check_outcome', name: 'worker verification', outcome: 'passed' }],
            } : {}),
          }),
        },
      ]);

      emitSdk(assistant);
      emitSdk(createResultSuccess());
      continue;
    }

    if (scenario === 'commit-message-json') {
      const assistant = createAssistantMessage([
        {
          type: 'text',
          text: JSON.stringify({
            title: 'feat: ephemeral commit message',
            body: '',
            message: 'feat: ephemeral commit message',
            confidence: 1,
          }),
        },
      ]);

      emitSdk(assistant);
      emitSdk(createResultSuccess());
      continue;
    }

    if (scenario === 'diff-tool') {
      const diffToolUseId = `tool_diff_${turn}`;
      const unifiedDiff = [
        'diff --git a/src/demo.ts b/src/demo.ts',
        '--- a/src/demo.ts',
        '+++ b/src/demo.ts',
        '@@ -1 +1,3 @@',
        '-export function add(a:number,b:number){return a+b}',
        '+export function add(a: number, b: number) {',
        '+  return a + b',
        '+}',
        '',
      ].join('\n');

      const assistant = createAssistantMessage([
        {
          type: 'tool_use',
          id: diffToolUseId,
          name: 'Diff',
          input: {
            files: [
              {
                file_path: 'src/demo.ts',
                unified_diff: unifiedDiff,
              },
            ],
          },
        },
      ]);

      const toolResult = createUserMessage([
        { type: 'tool_result', tool_use_id: diffToolUseId, content: 'ok' },
      ]);

      emitSdk(assistant);
      emitSdk(toolResult);
      emitSdk(createResultSuccess());
      continue;
    }

    if (scenario === 'voice-current-ui-triage') {
      if (promptText.includes('CURRENT UI CONTEXT')) {
        safeAppendJsonl(logPath, {
          type: 'triage_current_ui_automatic_update_received',
          invocationId,
          sessionId,
          turn,
          ts: Date.now(),
        });
        emitSdk(createAssistantMessage([
          { type: 'text', text: 'UCX Voice automatic navigation context received.' },
        ]));
        emitSdk(createResultSuccess());
        continue;
      }

      const toolResults = extractVoiceToolResults(promptText);
      if (toolResults) {
        if (triageCurrentUiPhase?.kind === 'await_stale_command_stage') {
          const evidence = resolveCurrentUiReadEvidence(toolResults);
          triageCurrentUiPhase = null;
          if (!evidence) {
            emitSdk(createAssistantMessage([
              { type: 'text', text: 'UCX Voice could not stage a current UI command.' },
            ]));
            emitSdk(createResultSuccess());
            continue;
          }
          stagedTriageCurrentUiCommand = evidence;
          safeAppendJsonl(logPath, {
            type: 'triage_current_ui_stale_command_staged',
            invocationId,
            sessionId,
            turn,
            ts: Date.now(),
            commandId: evidence.commandId,
            commandTitle: evidence.commandTitle,
            entityTitle: evidence.entityTitle,
          });
          emitSdk(createAssistantMessage([
            {
              type: 'text',
              text: `UCX Voice staged ${evidence.entityTitle ?? 'current UI'} → ${evidence.commandTitle} for stale check.`,
            },
          ]));
          emitSdk(createResultSuccess());
          continue;
        }

        if (triageCurrentUiPhase?.kind === 'await_stale_command_result') {
          const command = triageCurrentUiPhase.command;
          const errorCode = resolveCurrentUiInvocationErrorCode(toolResults);
          triageCurrentUiPhase = null;
          stagedTriageCurrentUiCommand = null;
          if (errorCode === 'stale_surface') {
            safeAppendJsonl(logPath, {
              type: 'triage_current_ui_stale_command_refused',
              invocationId,
              sessionId,
              turn,
              ts: Date.now(),
              commandId: command.commandId,
              commandTitle: command.commandTitle,
              entityTitle: command.entityTitle,
              errorCode,
            });
            emitSdk(createAssistantMessage([
              { type: 'text', text: 'UCX Voice refused stale current UI command: stale_surface.' },
            ]));
            emitSdk(createResultSuccess());
            continue;
          }
          safeAppendJsonl(logPath, {
            type: 'triage_current_ui_stale_command_result_received',
            invocationId,
            sessionId,
            turn,
            ts: Date.now(),
            commandId: command.commandId,
            errorCode,
          });
          emitSdk(createAssistantMessage([
            { type: 'text', text: 'UCX Voice received an unexpected stale current UI command result.' },
          ]));
          emitSdk(createResultSuccess());
          continue;
        }

        if (triageCurrentUiPhase?.kind === 'await_read_result') {
          const evidence = resolveCurrentUiReadEvidence(toolResults);
          const commandId = evidence?.commandId;
          if (!commandId || !evidence) {
            triageCurrentUiPhase = null;
            emitSdk(createAssistantMessage([
              { type: 'text', text: 'UCX Voice could not resolve a current UI command.' },
            ]));
            emitSdk(createResultSuccess());
            continue;
          }

          if (!triageCurrentUiPhase.shouldInvoke) {
            triageCurrentUiPhase = null;
            emitSdk(createAssistantMessage([
              { type: 'text', text: 'UCX Voice read the current UI context.' },
            ]));
            emitSdk(createResultSuccess());
            continue;
          }

          if (triageCurrentUiPhase.delayed) {
            safeAppendJsonl(logPath, {
              type: 'triage_current_ui_delayed_command_ready',
              invocationId,
              sessionId,
              turn,
              ts: Date.now(),
              commandId,
              commandTitle: evidence.commandTitle,
              entityTitle: evidence.entityTitle,
            });
            await waitForRuntimeContinuityReleaseFile();
          }
          safeAppendJsonl(logPath, {
            type: 'triage_current_ui_command_requested',
            invocationId,
            sessionId,
            turn,
            ts: Date.now(),
            commandId,
            commandTitle: evidence.commandTitle,
            entityTitle: evidence.entityTitle,
          });
          triageCurrentUiPhase = { kind: 'await_command_result' };
          emitVoiceActions('UCX Voice is invoking the current UI command.', [
            { t: 'invokeCurrentUiCommand', args: { commandId } },
          ]);
          continue;
        }

        if (triageCurrentUiPhase?.kind === 'await_command_result') {
          safeAppendJsonl(logPath, {
            type: 'triage_current_ui_command_result_received',
            invocationId,
            sessionId,
            turn,
            ts: Date.now(),
          });
          triageCurrentUiPhase = null;
          emitSdk(createAssistantMessage([
            { type: 'text', text: 'UCX Voice current UI command completed.' },
          ]));
          emitSdk(createResultSuccess());
          continue;
        }

        emitSdk(createAssistantMessage([
          { type: 'text', text: 'UCX Voice received an unexpected current UI tool result.' },
        ]));
        emitSdk(createResultSuccess());
        continue;
      }

      if (promptText.includes('UCX_VOICE_OFF')) {
        safeAppendJsonl(logPath, {
          type: 'triage_current_ui_off_received',
          invocationId,
          sessionId,
          turn,
          ts: Date.now(),
        });
        emitSdk(createAssistantMessage([
          { type: 'text', text: 'UCX Voice privacy is off.' },
        ]));
        emitSdk(createResultSuccess());
        continue;
      }

      if (promptText.includes('UCX_VOICE_STAGE_STALE_A')) {
        triageCurrentUiPhase = { kind: 'await_stale_command_stage' };
        safeAppendJsonl(logPath, {
          type: 'triage_current_ui_stale_command_stage_read_requested',
          invocationId,
          sessionId,
          turn,
          ts: Date.now(),
        });
        emitVoiceActions('UCX Voice is reading the current UI context to stage a command.', [
          { t: 'readCurrentUiContext', args: {} },
        ]);
        continue;
      }

      if (promptText.includes('UCX_VOICE_INVOKE_STALE_A')) {
        const command = stagedTriageCurrentUiCommand;
        if (!command) {
          emitSdk(createAssistantMessage([
            { type: 'text', text: 'UCX Voice has no staged current UI command.' },
          ]));
          emitSdk(createResultSuccess());
          continue;
        }
        safeAppendJsonl(logPath, {
          type: 'triage_current_ui_stale_command_requested',
          invocationId,
          sessionId,
          turn,
          ts: Date.now(),
          commandId: command.commandId,
          commandTitle: command.commandTitle,
          entityTitle: command.entityTitle,
        });
        triageCurrentUiPhase = { kind: 'await_stale_command_result', command };
        emitVoiceActions('UCX Voice is invoking the staged current UI command.', [
          { t: 'invokeCurrentUiCommand', args: { commandId: command.commandId } },
        ]);
        continue;
      }

      const delayed = promptText.includes('UCX_VOICE_DELAYED_STALE_A');
      const shouldInvoke = delayed || promptText.includes('UCX_VOICE_OPEN_B');
      if (
        delayed
        || promptText.includes('UCX_VOICE_READ_A')
        || promptText.includes('UCX_VOICE_OPEN_B')
      ) {
        triageCurrentUiPhase = { kind: 'await_read_result', delayed, shouldInvoke };
        safeAppendJsonl(logPath, {
          type: 'triage_current_ui_read_requested',
          invocationId,
          sessionId,
          turn,
          ts: Date.now(),
          delayed,
        });
        emitVoiceActions('UCX Voice is reading the current UI context.', [
          { t: 'readCurrentUiContext', args: {} },
        ]);
        continue;
      }
    }

    const holdMarkerOffset = continuityScenario
      ? promptText.indexOf('DAEMON_RUNTIME_CONTINUITY_HOLD_')
      : -1;
    if (holdMarkerOffset >= 0) {
      safeAppendJsonl(logPath, {
        type: 'runtime_continuity_provider_effect_entered',
        invocationId,
        pid: process.pid,
        sessionId,
        turn,
        ts: Date.now(),
        // Startup context can precede the test marker by several thousand characters.
        userTextPreview: promptText.slice(holdMarkerOffset, holdMarkerOffset + 800),
      });
      await waitForRuntimeContinuityReleaseFile();
    }

    // Long streaming run (P03-LONG-TRANSCRIPT): a prompt "lsl <rounds> <deltas> <deltaMs>" streams N rounds of
    // real stream_event text deltas, each followed by the assembled assistant message and a Bash tool call +
    // result. Selected by the prompt because a scenario env var does not reach a daemon-spawned Session.
    const longStream = /(?:^|\s)lsl\s+(\d+)\s+(\d+)\s+(\d+)(?:\s|$)/.exec(String(promptText));
    if (scenario === 'lsl-stream' || longStream) {
      const rounds = longStream ? Number(longStream[1]) : 5;
      const deltas = longStream ? Number(longStream[2]) : 20;
      const deltaMs = longStream ? Number(longStream[3]) : 100;
      const words = ['alpha', 'beta', 'gamma', 'delta', '`code`', '**bold**', 'epsilon', 'zeta', 'eta', 'theta', 'iota', 'kappa'];
      const sleepMs = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
      for (let round = 0; round < rounds; round += 1) {
        const msgId = `lsl-${processNonce}-${turn}-${round}`;
        const base = { parent_tool_use_id: null, session_id: sessionId };
        const ev = (event) => emitSdk({ type: 'stream_event', uuid: randomUUID(), ...base, event });
        ev({ type: 'message_start', message: { id: msgId, type: 'message', role: 'assistant', model: answeringModel, content: [],
          stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 0 } } });
        ev({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
        let text = '';
        for (let delta = 0; delta < deltas; delta += 1) {
          const chunk = (delta % 12 === 0 ? `\n\n- item ${round}.${delta} ` : ' ') + words[(round * 7 + delta) % words.length];
          text += chunk;
          ev({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: chunk } });
          await sleepMs(deltaMs);
        }
        ev({ type: 'content_block_stop', index: 0 });
        ev({ type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: deltas } });
        ev({ type: 'message_stop' });
        emitSdk({ type: 'assistant', uuid: randomUUID(), ...base, message: { id: msgId, type: 'message', role: 'assistant',
          model: answeringModel, content: [{ type: 'text', text }], stop_reason: 'end_turn', stop_sequence: null,
          usage: { input_tokens: 1, output_tokens: deltas } } });
        const toolId = `toolu_lsl_${processNonce}_${turn}_${round}`;
        emitSdk({ type: 'assistant', uuid: randomUUID(), ...base, message: { id: `${msgId}-tool`, type: 'message', role: 'assistant',
          model: answeringModel, content: [{ type: 'tool_use', id: toolId, name: 'Bash', input: { command: `echo round ${round}` } }],
          stop_reason: 'tool_use', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } });
        await sleepMs(deltaMs);
        emitSdk(createUserMessage([{ type: 'tool_result', tool_use_id: toolId, content: `round ${round}` }]));
      }
      emitSdk(createResultSuccess());
      continue;
    }

    if (scenario === 'echo-user-text' || echoesAndDrivesSessionMcp) {
      // An Agent that says what it was started with, for tests that this never reaches a transcript.
      const said = /say environment (\w+)/u.exec(promptText);
      emitSdk(createAssistantMessage([{ type: 'text', text: said ? `said ${process.env[said[1]]}` : fakeClaudeEchoResponseText(promptText) }]));
      emitSdk(createResultSuccess());
      continue;
    }

    const reply = `FAKE_CLAUDE_OK_${turn}`;
    const replyText = continuityScenario ? `${reply} ${fakeClaudeEchoResponseText(promptText)}` : reply;
    const assistant = createAssistantMessage([{ type: 'text', text: replyText }]);

    emitSdk(assistant);
    emitSdk(createResultSuccess());
  }

  // The stdin reader ends only after stdin closed.
  safeAppendJsonl(logPath, { type: 'sdk_exited', invocationId, ts: Date.now(), turns: turn });
  process.exit(0);
}

async function runPrintStreamJsonAndExit() {
  const systemInit = {
    type: 'system',
    subtype: 'init',
    apiKeySource: 'project',
    claude_code_version: '0.0.0-fake',
    cwd: process.cwd(),
    tools: ['Bash(echo)'],
    mcp_servers: [],
    model: answeringModel,
    permissionMode: 'default',
    slash_commands: ['/help'],
    output_style: 'default',
    skills: [],
    plugins: [],
    uuid: randomUUID(),
    session_id: sessionId,
  };
  const assistant = {
    type: 'assistant',
    parent_tool_use_id: null,
    uuid: randomUUID(),
    session_id: sessionId,
    message: {
      id: 'fake-print-assistant-1',
      type: 'message',
      role: 'assistant',
      model: answeringModel,
      content: [{ type: 'text', text: 'FAKE_CLAUDE_PRINT_OK' }],
      stop_reason: 'end_turn',
      stop_sequence: null,
      usage: { input_tokens: 1, output_tokens: 1 },
    },
  };
  const result = {
    type: 'result',
    subtype: 'success',
    result: 'FAKE_CLAUDE_PRINT_DONE',
    num_turns: 1,
    usage: { input_tokens: 1, output_tokens: 1 },
    modelUsage: {},
    permission_denials: [],
    total_cost_usd: 0,
    duration_ms: 1,
    duration_api_ms: 1,
    is_error: false,
    stop_reason: null,
    uuid: randomUUID(),
    session_id: sessionId,
  };

  process.stdout.write(`${JSON.stringify(systemInit)}\n`);
  process.stdout.write(`${JSON.stringify(assistant)}\n`);
  process.stdout.write(`${JSON.stringify(result)}\n`);
  process.exit(0);
}

function renderLocalIdleComposer() {
  try {
    process.stdout.write('\n> Try "refactor <filepath>"\n');
    safeAppendJsonl(logPath, {
      type: 'local_idle_composer_rendered',
      invocationId,
      ts: Date.now(),
    });
  } catch {
    // Best-effort fixture readiness output.
  }
}

if (isSdkStreamJson) {
  void runSdkStreamUntilEof();
} else if (isStreamJson && hasPrint) {
  void runPrintStreamJsonAndExit();
} else {
  // Local/interactive: keep the process alive until the parent aborts us (SIGTERM on mode switch).
  renderLocalIdleComposer();
  const interval = setInterval(() => {}, 1000);
  const stop = () => {
    clearInterval(interval);
    safeAppendJsonl(logPath, { type: 'local_exited', invocationId, ts: Date.now() });
    process.exit(0);
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
