import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { ProviderConnectionIdSchema } from '@happier-dev/protocol';
import type { AgentSessionRuntimeEvent } from '@happier-dev/protocol/runtime';
import type { JsonValue } from '@happier-dev/plugin-sdk';
import type { AgentSessionRuntimeContext } from '@happier-dev/plugin-sdk/agents/runtime';
import type { ClaudeProviderEvent } from '../../providerEvents.js';

import {
  createEventsFixture,
  createPluginContextFixture,
  createSessionHooksFixture,
  createTerminalHostFixture,
  expectRuntimeEnvelope,
  withPermissionDecisionApplication,
  createManualTranscriptFollowFixture,
} from '../../engine.testkit.js';
import { createClaudeLegacyActiveInputStatusPublisher } from './bindSession.testkit.js';
import { createClaudeUnifiedTerminalTurnOperations } from './turnOperations.testkit.js';
import {
  createClaudeUnifiedTerminalTurnOperations as createClaudeUnifiedTerminalProviderOperations,
  type ClaudeUnifiedTerminalNativeRuntime,
} from './turnOperations.js';
import { createClaudeNativeSessionRuntimeFromOperations } from '../../nativeRuntime.js';
import { createClaudeConnectedServiceRuntimeAuthAdapter } from '../../../auth/services/runtime/index.js';
import { createFakeControlPort } from './tuiControls/fakeControlPort.js';
import {
  CLAUDE_HANDBACK_REPORT,
  claudeAsyncAgentLaunchAck,
  claudeHandbackPointerNotification,
  claudeHandbackQueuedAttachment,
  claudeHandbackUserRow,
} from '../../../transcripts/peerMessage.testkit.js';
import { CLAUDE_UNIFIED_TUI_RUNTIME_CONTROL_FEATURE_ID } from './tuiControls/types.js';

const RESUME_CHOICE_DIALOG = [
  'This session is 18h 2m old and 560.4k tokens.',
  '',
  '❯ 1. Resume from summary',
  '  2. Resume full session',
].join('\n');

const IDLE_COMPOSER = [
  '──────────────────────────────',
  '❯ ',
  '──────────────────────────────',
].join('\n');

const EFFORT_HIGH_DIALOG = [
  'Change effort level?',
  'Switching to high means the full history will be processed with high effort.',
  '',
  '❯ 1. Yes, switch to high',
  '  2. No, go back',
].join('\n');

const USAGE_LIMIT_DIALOG = [
  "You've hit your session limit",
  '/rate-limit-options',
  '',
  'What do you want to do?',
  '❯ 1. Stop and wait for limit to reset',
  '  2. Upgrade your plan',
].join('\n');

const SAFEGUARD_PAUSE_DIALOG = [
  'Session paused',
  "Fable 5's safeguards flagged this message.",
  '',
  '❯ 1. Switch to Opus 4.8',
  '  2. Edit prompt and retry with Fable 5',
].join('\n');

const LSP_RECOMMENDATION_DIALOG = [
  'LSP plugin recommendation',
  '',
  'LSP provides code intelligence like go-to-definition and error checking',
  '',
  'Plugin: swift-lsp',
  'Swift language server (SourceKit-LSP) for code intelligence',
  'Triggered by: .swift files',
  '',
  'Would you like to install this LSP plugin?',
  '❯ 1. Yes, install swift-lsp',
  '  2. No, not now',
  '  3. Never for swift-lsp',
  '  4. Disable all LSP recommendations',
].join('\n');

const GENERIC_CONFIRMATION_DIALOG = [
  'This session is 18h 2m old and 560.4k tokens.',
  '',
  '❯ 1. Delete history',
  '  2. Continue anyway',
].join('\n');

const RESUME_CHOICE_QUESTION = 'How should Claude resume this session?';
const SAFEGUARD_CHOICE_QUESTION = 'How should Claude continue?';

describe('createClaudeUnifiedTerminalTurnOperations', () => {
  it.each([false, true])('holds brokered UserPromptSubmit for Home publication and explicitly stops a failed publication (%s)', async fails => {
    const terminalHost = createTerminalHostFixture();
    const hooks = createSessionHooksFixture();
    let release!: () => void;
    const publication = new Promise<void>(resolve => { release = resolve; });
    const awaitTurnPublication = vi.fn(async (_turnId: string, _signal?: AbortSignal) => {
      await publication;
      if (fails) throw new Error('fixture-private-publication-failure');
    });
    const fixture = createPluginContextFixture(terminalHost.service, createEventsFixture().service, { sessionHooks: hooks.service });
    const ctx = { ...fixture, agentRuntime: { ...fixture.agentRuntime, awaitTurnPublication } };
    const operations = createClaudeUnifiedTerminalProviderOperations({ ctx, directory: '/tmp/claude-project',
      happierSessionId: 'terminal-home-publication', hostPreference: 'zellij', launchEnv: {}, permissionMode: 'default' });
    let completed = false;
    try {
      await operations.startProviderSession();
      const server = hooks.service.startServer.mock.calls[0]?.[0];
      if (!server?.onSessionHook || !server.onPermissionHook) throw new Error('native prompt hook was not registered');
      await server.onSessionHook('native-terminal', { hook_event_name: 'SessionStart', session_id: 'native-terminal', source: 'startup' });
      const response = server.onPermissionHook({ hook_event_name: 'UserPromptSubmit', session_id: 'native-terminal', prompt: 'brokered prompt' },
        { signal: new AbortController().signal }).then((value: unknown) => { completed = true; return value; });
      await vi.waitFor(() => expect(awaitTurnPublication).toHaveBeenCalledWith(expect.any(String), expect.any(AbortSignal)));
      expect(completed).toBe(false);
      const pluginFiles = hooks.service.createPluginDir.mock.calls[0]?.[0].files;
      const hookFile = pluginFiles.find((entry: { path: string }) => entry.path === 'hooks/hooks.json');
      expect(hookFile.json.hooks.UserPromptSubmit[0].hooks[0].command).toContain('/app/permission_hook_forwarder.cjs');
      release();
      await expect(response).resolves.toMatchObject({ continue: !fails });
      expect(JSON.stringify(await response)).not.toContain('fixture-private-publication-failure');
    } finally { release(); await operations.disposeProviderSession(); }
  });

  it('admits manual compact through the native command owner and preserves instructions and request identity', async () => {
    const terminalHost = createTerminalHostFixture();
    const transcripts = createManualTranscriptFollowFixture();
    const ctx = createPluginContextFixture(terminalHost.service, createEventsFixture().service, {
      transcripts: { ...transcripts.service, followSource: vi.fn(async () => ({ dispose: vi.fn(async () => undefined) })) },
    });
    const operations = createClaudeUnifiedTerminalProviderOperations({ ctx, directory: '/tmp/claude-project',
      happierSessionId: 'manual-native', hostPreference: 'zellij', launchEnv: {}, permissionMode: 'default' });
    const session = createClaudeNativeSessionRuntimeFromOperations(operations, {
      kind: 'create', sessionId: 'manual-native', cwd: '/tmp/claude-project',
    }, { session: { services: {
      activeInput: { bind: () => ({ dispose() {} }) }, models: { bind: () => ({ dispose() {} }) },
    } } } as unknown as AgentSessionRuntimeContext);
    const events: AgentSessionRuntimeEvent[] = [];
    const subscription = session.watch(event => events.push(event));
    try {
      await operations.startProviderSession();
      const hook = vi.mocked(ctx.agentRuntime.sessionHooks.startServer).mock.calls[0]?.[0].onSessionHook;
      if (!hook || !session.observeSourceTranscript || !session.compact) throw new Error('native compact was not exposed');
      await hook('native-manual-session', { hook_event_name: 'SessionStart', session_id: 'native-manual-session',
        source: 'resume', transcript_path: '/tmp/native-manual-session.jsonl' });
      await expect(session.compact({ compactionId: 'host-manual-operation', trigger: 'manual', instructions: 'Keep current decisions' }))
        .resolves.toMatchObject({ status: 'admitted' });
      await expect(session.compact({ compactionId: 'overlapping-manual-operation', trigger: 'manual' }))
        .resolves.toMatchObject({ status: 'rejected', retryable: true });
      const injections = vi.mocked(terminalHost.service.injectUserPrompt).mock.calls;
      expect(injections).toHaveLength(1);
      expect(injections[0]?.[1]).toMatchObject({ text: '/compact Keep current decisions' });
      await session.observeSourceTranscript({ providerSessionId: 'native-manual-session', sourceId: 'manual:boundary', row: {
        type: 'system', subtype: 'compact_boundary', uuid: 'manual-boundary', sessionId: 'native-manual-session',
        compactMetadata: { trigger: 'manual', preTokens: 240_000, postTokens: 40_000 },
      } });
      expect(events.filter(event => event.kind === 'context-compaction')).toMatchObject([
        { compactionId: 'host-manual-operation', trigger: 'manual', tokenCountBefore: 240_000, tokenCountAfter: 40_000, tokenCountSource: 'providerReported' },
      ]);
      await expect(session.compact({ compactionId: 'host-idle-operation', trigger: 'idle' })).resolves.toMatchObject({ status: 'unsupported' });
      expect(injections).toHaveLength(1);
    } finally { subscription.dispose(); await session.dispose(); }
  });

  it.each([
    { noticeFirst: false, summaryAdoption: false, replay: false },
    { noticeFirst: true, summaryAdoption: false, replay: false },
    { noticeFirst: false, summaryAdoption: true, replay: true },
  ])('publishes canonical idle compaction once across raw, ordered and replay ingress ($noticeFirst/$summaryAdoption/$replay)', async ({ noticeFirst, summaryAdoption, replay }) => {
    const terminalHost = createTerminalHostFixture();
    const transcripts = createManualTranscriptFollowFixture();
    const ctx = createPluginContextFixture(terminalHost.service, createEventsFixture().service, {
      transcripts: { ...transcripts.service, followSource: vi.fn(async () => ({ dispose: vi.fn(async () => undefined) })) },
    });
    const operations = createClaudeUnifiedTerminalProviderOperations({ ctx, directory: '/tmp/claude-project',
      happierSessionId: 'idle-native', hostPreference: 'zellij', launchEnv: {}, permissionMode: 'default' });
    const session = createClaudeNativeSessionRuntimeFromOperations(operations, {
      kind: 'create', sessionId: 'idle-native', cwd: '/tmp/claude-project',
    }, { session: { services: {
      activeInput: { bind: () => ({ dispose() {} }) }, models: { bind: () => ({ dispose() {} }) },
    } } } as unknown as AgentSessionRuntimeContext);
    const events: AgentSessionRuntimeEvent[] = [];
    const subscription = session.watch(event => events.push(event));
    const providerSessionId = 'native-idle-session';
    const boundary = { type: 'system', subtype: 'compact_boundary', uuid: 'native-idle-boundary',
      sessionId: providerSessionId, timestamp: '2026-11-01T10:00:00.000Z',
      compactMetadata: { trigger: 'auto', preTokens: 240_000, postTokens: 40_000 } };
    const summary = { type: 'user', uuid: 'native-idle-summary', sessionId: providerSessionId,
      isCompactSummary: true, message: { role: 'user', content: 'Native compact summary' } };
    const notice = { type: 'system', subtype: 'informational', level: 'notice', uuid: 'native-idle-notice',
      sessionId: providerSessionId, timestamp: '2026-11-01T10:00:01.000Z',
      content: `${summaryAdoption ? 'Compacted using a summary written while you were away' : 'Compacted while idle, before the prompt cache expired'} · turn off with "idleCompaction": false in settings.json` };
    try {
      await operations.startProviderSession();
      const hook = vi.mocked(ctx.agentRuntime.sessionHooks.startServer).mock.calls[0]?.[0].onSessionHook;
      if (!hook || !session.observeSourceTranscript) throw new Error('native transcript transport was not registered');
      await hook(providerSessionId, { hook_event_name: 'SessionStart', session_id: providerSessionId,
        source: 'resume', transcript_path: '/tmp/native-idle-session.jsonl' });
      const foregroundActivity = events.filter(event => event.kind === 'runtime-activity-snapshot');
      expect(operations.isTurnInFlight()).toBe(false);
      await hook(providerSessionId, { hook_event_name: 'PreCompact', session_id: providerSessionId, trigger: 'auto' });
      expect(operations.isTurnInFlight()).toBe(false);
      await hook(providerSessionId, { hook_event_name: 'PostCompact', session_id: providerSessionId, trigger: 'auto' });
      expect(operations.isTurnInFlight()).toBe(false);
      expect(events.filter(event => event.kind === 'context-compaction')).toEqual([]);
      const rows = noticeFirst ? [notice, boundary, summary] : [boundary, summary, notice];
      for (const row of rows) await transcripts.emitRow(row);
      expect(events.filter(event => event.kind === 'context-compaction')).toEqual([]);
      for (const row of rows) {
        const input = { providerSessionId, sourceId: `native:${row.uuid}`, row, ...(replay ? { phase: 'initial_replay' as const } : {}) };
        await session.observeSourceTranscript(input);
        await session.observeSourceTranscript(input);
      }
      const compactions = events.filter(event => event.kind === 'context-compaction');
      expect(compactions).toHaveLength(noticeFirst ? 2 : 1);
      expect(new Set(compactions.map(event => event.compactionId)).size).toBe(1);
      expect(compactions.every(event => event.trigger === 'idle')).toBe(true);
      expect(compactions.at(-1)).toMatchObject({ tokenCountBefore: 240_000, tokenCountAfter: 40_000, tokenCountSource: 'providerReported' });
      expect(events.filter(event => event.kind === 'turn-start' || event.kind === 'turn-complete')).toEqual([]);
      expect(events.filter(event => event.kind === 'runtime-activity-snapshot')).toEqual(foregroundActivity);
      expect(operations.isTurnInFlight()).toBe(false);
      const rawPublications = vi.mocked(ctx.agentRuntime.sessionHooks.publishProviderTranscript).mock.calls;
      expect(rawPublications.some(([payload]) => payload.kind === 'compact_boundary')).toBe(false);
      expect(JSON.stringify(rawPublications)).not.toContain('settings.json');
    } finally { subscription.dispose(); await session.dispose(); }
  });

  it.each([false, true])('prepares native onboarding before launching the isolated terminal without granting workspace trust (existing=%s)', async (existing) => {
    const configDir = await mkdtemp(join(tmpdir(), 'claudeterm-onboarding-'));
    const configPath = join(configDir, '.claude.json');
    const credentialPath = join(configDir, '.credentials.json');
    const credentialBytes = JSON.stringify({ claudeAiOauth: { accessToken: 'fixture-access-token' } });
    await writeFile(credentialPath, credentialBytes);
    const original = { theme: 'light', unknownNativeField: { preserved: true },
      projects: { '/already-trusted': { hasTrustDialogAccepted: true } } };
    if (existing) await writeFile(configPath, JSON.stringify(original));
    const terminalHost = createTerminalHostFixture();
    const spawn = vi.mocked(terminalHost.service.createOrAttachHost);
    spawn.mockImplementation(async () => {
      const bytes = await readFile(configPath, 'utf8').catch(() => null);
      const config = bytes === null ? null : JSON.parse(bytes);
      expect(config).toMatchObject({ hasCompletedOnboarding: true, theme: existing ? 'light' : 'dark' });
      expect(config.projects).toEqual(existing ? original.projects : undefined);
      if (existing) expect(config.unknownNativeField).toEqual(original.unknownNativeField);
      expect(await readFile(credentialPath, 'utf8')).toBe(credentialBytes);
      return terminalHost.handle;
    });
    const operations = createClaudeUnifiedTerminalProviderOperations({
      ctx: createPluginContextFixture(terminalHost.service, createEventsFixture().service),
      directory: '/tmp/claudeterm-untrusted-workspace', happierSessionId: 'claudeterm-onboarding',
      hostPreference: 'zellij', launchEnv: { CLAUDE_CONFIG_DIR: configDir }, permissionMode: 'default',
    });
    try {
      await operations.startProviderSession();
      expect(spawn).toHaveBeenCalled();
    } finally {
      await operations.disposeProviderSession();
      await rm(configDir, { recursive: true, force: true });
    }
  });

  it('refuses malformed native configuration before terminal launch and preserves the original file', async () => {
    const configDir = await mkdtemp(join(tmpdir(), 'claudeterm-invalid-config-'));
    const configPath = join(configDir, '.claude.json');
    const original = '{"theme":"light",';
    await writeFile(configPath, original);
    const terminalHost = createTerminalHostFixture();
    const operations = createClaudeUnifiedTerminalProviderOperations({
      ctx: createPluginContextFixture(terminalHost.service, createEventsFixture().service),
      directory: '/tmp/claudeterm-workspace', happierSessionId: 'claudeterm-invalid-config',
      hostPreference: 'zellij', launchEnv: { HAPPIER_CLAUDE_CONFIG_DIR: configDir }, permissionMode: 'default',
    });
    try {
      await expect(operations.startProviderSession()).rejects.toMatchObject({ code: 'claude_terminal_config_unavailable', cause: expect.any(SyntaxError), details: { failureCause: { phase: 'client_start', actionCause: expect.objectContaining({ errorClass: 'SyntaxError' }) } } });
      expect(terminalHost.service.createOrAttachHost).not.toHaveBeenCalled();
      expect(await readFile(configPath, 'utf8')).toBe(original);
    } finally {
      await operations.disposeProviderSession();
      await rm(configDir, { recursive: true, force: true });
    }
  });

  it('confines unified native tools and installs permission enforcement before every call', async () => {
    const terminalHost = createTerminalHostFixture();
    const hooks = createSessionHooksFixture();
    const params = {
      ctx: createPluginContextFixture(terminalHost.service, createEventsFixture().service, { sessionHooks: hooks.service }),
      directory: '/tmp/claude-project', happierSessionId: 'unified-confined',
      hostPreference: 'zellij' as const, launchEnv: {}, permissionMode: 'yolo',
      allowedTools: ['websearch', 'REPL', 'mcp__wilson__*'], unlistedTools: 'deny' as const,
    };
    const operations = createClaudeUnifiedTerminalProviderOperations(params);
    try {
      await operations.startProviderSession();
      const args = vi.mocked(terminalHost.service.createOrAttachHost).mock.calls[0]?.[0].launch?.args ?? [];
      expect(args[args.indexOf('--tools') + 1]).toBe('WebSearch');
      expect(args[args.indexOf('--allowedTools') + 1]).toBe('WebSearch,mcp__wilson__*');
      const settingsPath = args[args.indexOf('--settings') + 1]!;
      const settings = JSON.parse(await readFile(settingsPath, 'utf8'));
      expect(settings.permissions.deny).toContain('REPL');
      expect(args[args.indexOf('--permission-mode') + 1]).toBe('dontAsk');
      expect(args).toContain('--strict-mcp-config');
      expect(args).not.toContain('--allow-dangerously-skip-permissions');
      const pluginFiles = hooks.service.createPluginDir.mock.calls[0]?.[0].files ?? [];
      const installedHooks = pluginFiles.find((file: { path: string }) => file.path === 'hooks/hooks.json')?.json;
      expect(installedHooks.hooks.PreToolUse[0].matcher).toBe('*');
      const fallback = hooks.service.startServer.mock.calls[0]?.[0].defaultPermissionHookResponse;
      expect(fallback({ hook_event_name: 'PreToolUse', tool_name: 'Read' }).hookSpecificOutput.permissionDecision).toBe('deny');
    } finally { await operations.disposeProviderSession(); }
  });

  it.each(['completed', 'failed', 'stopped'] as const)('issue506 publishes cold native task %s only after ordered source delivery', async (status) => {
    const terminalHost = createTerminalHostFixture();
    const transcripts = createManualTranscriptFollowFixture();
    let replayBaseline: (() => Promise<void>) | undefined;
    const ctx = createPluginContextFixture(terminalHost.service, createEventsFixture().service, {
      transcripts: { ...transcripts.service, followSource: vi.fn(async () => {
        await replayBaseline?.();
        return { dispose: vi.fn(async () => undefined) };
      }) },
    });
    const operations = createClaudeUnifiedTerminalProviderOperations({
      ctx, directory: '/tmp/claude-project', happierSessionId: 'unified-task-outcome',
      hostPreference: 'zellij', launchEnv: {}, permissionMode: 'default',
    });
    const session = createClaudeNativeSessionRuntimeFromOperations(operations, {
      kind: 'create', sessionId: 'unified-task-outcome', cwd: '/tmp/claude-project',
    }, { session: { services: {
      activeInput: { bind: () => ({ dispose() {} }) }, models: { bind: () => ({ dispose() {} }) },
    } } } as unknown as AgentSessionRuntimeContext);
    const events: AgentSessionRuntimeEvent[] = [];
    const subscription = session.watch(event => events.push(event));
    const providerSessionId = 'claude-provider-session-1';
    const ack = { type: 'user', uuid: 'cold-native-ack', session_id: providerSessionId,
      toolUseResult: { status: 'async_launched', agentId: 'cold-native-child' },
      message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'cold-agent-tool', content: 'Async agent launched successfully.' }] },
    };
    replayBaseline = async () => {
      await session.observeSourceTranscript?.({ providerSessionId, sourceId: 'history:ack', row: ack, phase: 'initial_replay' });
      expect(events.filter(event => event.kind === 'tool-result')).toEqual([]);
    };
    try {
      await operations.startProviderSession();
      const hook = vi.mocked(ctx.agentRuntime.sessionHooks.startServer).mock.calls[0]?.[0].onSessionHook;
      if (!hook || !session.observeSourceTranscript) throw new Error('native transcript transport was not registered');
      await hook(providerSessionId, { hook_event_name: 'SessionStart', session_id: providerSessionId,
        source: 'resume', transcript_path: '/tmp/claude-provider-session-1.jsonl' });
      const summary = 'Cold native child findings';
      const xml = `<task-notification><task-id>cold-native-child</task-id><status>${status}</status><summary>${summary}</summary></task-notification>`;
      const native = { type: 'attachment', uuid: 'ordered-native-terminal', sessionId: providerSessionId,
        attachment: { type: 'queued_command', commandMode: 'task-notification', prompt: xml } };
      const copied = { type: 'user', uuid: 'copied-native-terminal', sessionId: providerSessionId, message: { role: 'user', content: xml } };
      const queue = { type: 'queue-operation', operation: 'enqueue', content: xml, sessionId: providerSessionId };
      for (const row of [copied, queue, native]) await transcripts.emitRow(row);
      expect(events.filter(event => event.kind === 'tool-result')).toEqual([]);
      await session.observeSourceTranscript({ providerSessionId, sourceId: 'live:copied', row: copied });
      await session.observeSourceTranscript({ providerSessionId, sourceId: 'live:queue', row: queue });
      expect(events.filter(event => event.kind === 'tool-result')).toEqual([]);
      await session.observeSourceTranscript({ providerSessionId, sourceId: 'live:native', row: native });
      const expected = expect.objectContaining({ kind: 'tool-result', toolCallId: 'cold-agent-tool',
        output: status === 'completed' ? summary : expect.objectContaining({ tool_use_result: expect.objectContaining({ status: status === 'stopped' ? 'cancelled' : 'failed', result: summary }) }),
        ...(status === 'completed' ? {} : { isError: true }),
      });
      expect(events.filter(event => event.kind === 'tool-result')).toEqual([expected]);
      await session.observeSourceTranscript({ providerSessionId, sourceId: 'live:native', row: native });
      expect(events.filter(event => event.kind === 'tool-result')).toEqual([expected]);
      if (status === 'completed') {
        const ordinaryResult = {
          type: 'user',
          uuid: 'ordinary-tool-result',
          session_id: providerSessionId,
          message: { role: 'user', content: [{
            type: 'tool_result', tool_use_id: 'ordinary-action-tool',
            content: JSON.stringify({ ok: true, result: { items: ['visible'] } }),
          }] },
        };
        await session.observeSourceTranscript({
          providerSessionId,
          sourceId: 'live:ordinary-tool-result',
          row: ordinaryResult,
        });
        expect(events.filter(event => event.kind === 'tool-result')).toContainEqual(expect.objectContaining({
          toolCallId: 'ordinary-action-tool',
          output: JSON.stringify({ ok: true, result: { items: ['visible'] } }),
        }));
        await session.observeSourceTranscript({
          providerSessionId, sourceId: 'live:ordinary-tool-result', row: ordinaryResult,
        });
        expect(events.filter(event => event.kind === 'tool-result' && event.toolCallId === 'ordinary-action-tool')).toHaveLength(1);
      }
    } finally {
      subscription.dispose();
      await session.dispose();
    }
  });

  it.each([
    ['live', 'completed'], ['initial_replay', 'completed'],
    ['live', 'task_status'], ['initial_replay', 'stopped-send'],
  ] as const)('settles a background Agent from its ordered %s %s outcome and publishes an unlinked hand-back as peer text', async (phase, outcome) => {
    const transcripts = createManualTranscriptFollowFixture();
    let replayBaseline: (() => Promise<void>) | undefined;
    const ctx = createPluginContextFixture(createTerminalHostFixture().service, createEventsFixture().service, {
      transcripts: { ...transcripts.service, followSource: vi.fn(async () => {
        await replayBaseline?.();
        return { dispose: vi.fn(async () => undefined) };
      }) },
    });
    const operations = createClaudeUnifiedTerminalProviderOperations({
      ctx, directory: '/tmp/claude-project', happierSessionId: 'unified-handback',
      hostPreference: 'zellij', launchEnv: {}, permissionMode: 'default',
    });
    const session = createClaudeNativeSessionRuntimeFromOperations(operations, {
      kind: 'create', sessionId: 'unified-handback', cwd: '/tmp/claude-project',
    }, { session: { services: {
      activeInput: { bind: () => ({ dispose() {} }) }, models: { bind: () => ({ dispose() {} }) },
    } } } as unknown as AgentSessionRuntimeContext);
    const events: AgentSessionRuntimeEvent[] = [];
    const subscription = session.watch(event => events.push(event));
    const providerSessionId = 'claude-provider-session-1';
    replayBaseline = async () => {
      await session.observeSourceTranscript?.({ providerSessionId, sourceId: 'history:ack', phase: 'initial_replay',
        row: { ...claudeAsyncAgentLaunchAck({ toolUseId: 'toolu_a1' }), session_id: providerSessionId } });
    };
    try {
      await operations.startProviderSession();
      const hook = vi.mocked(ctx.agentRuntime.sessionHooks.startServer).mock.calls[0]?.[0].onSessionHook;
      if (!hook || !session.observeSourceTranscript) throw new Error('native transcript transport was not registered');
      await hook(providerSessionId, { hook_event_name: 'SessionStart', session_id: providerSessionId,
        source: 'resume', transcript_path: '/tmp/claude-provider-session-1.jsonl' });
      const stoppedResponse = { success: false, message: "Agent a1 was stopped by the user and won't be resumed." };
      const terminal = outcome === 'task_status'
        ? { type: 'attachment', uuid: 'terminal-status', attachment: { type: 'task_status', taskId: 'a1', status: 'failed' } }
        : outcome === 'stopped-send'
          ? { type: 'user', uuid: 'stopped-send', toolUseResult: stoppedResponse, message: { role: 'user',
            content: [{ type: 'tool_result', tool_use_id: 'send-message', content: stoppedResponse.message, is_error: true }] } }
          : claudeHandbackPointerNotification({ toolUseId: 'toolu_a1' });
      const rows = [
        { ...claudeHandbackQueuedAttachment(), sessionId: providerSessionId },
        { ...terminal, sessionId: providerSessionId },
        { ...claudeHandbackUserRow({ withReportText: true, taskId: 'unlinked', uuid: 'handback-unlinked' }), sessionId: providerSessionId },
        ...(phase === 'initial_replay' && outcome === 'completed' ? [
          { type: 'system', subtype: 'task_notification', task_id: 'early', status: 'completed', summary: 'Early findings',
            uuid: 'early-terminal', sessionId: providerSessionId, timestamp: '2026-09-30T00:00:00.000Z' },
          { ...claudeAsyncAgentLaunchAck({ taskId: 'early', toolUseId: 'early-tool', uuid: 'late-ack' }),
            sessionId: providerSessionId, timestamp: '2026-10-02T00:00:00.000Z' },
        ] : []),
      ];
      // The file follower observes each row too; only the ordered source reader publishes it.
      if (phase === 'live') for (const row of rows) await transcripts.emitRow(row);
      for (const [index, row] of rows.entries()) {
        await session.observeSourceTranscript({ providerSessionId, sourceId: `${phase}:${index}`, row,
          ...(phase === 'initial_replay' ? { phase } : {}) });
        if (index === 0) {
          expect(events.filter(event => event.kind === 'tool-result')).toEqual([]);
          expect(events.filter(event => event.kind === 'transcript-message-committed')).toEqual([]);
        }
      }
      expect(events.filter(event => event.kind === 'tool-result')).toEqual([
        ...(outcome === 'stopped-send' ? [expect.objectContaining({ toolCallId: 'send-message', isError: true,
          output: { content: stoppedResponse.message, tool_use_result: stoppedResponse } })] : []),
        expect.objectContaining({ toolCallId: 'toolu_a1',
          output: outcome === 'completed' ? CLAUDE_HANDBACK_REPORT : outcome === 'task_status'
            ? expect.objectContaining({ tool_use_result: { status: 'failed', result: CLAUDE_HANDBACK_REPORT } })
            : { status: 'cancelled', result: CLAUDE_HANDBACK_REPORT },
          ...(outcome === 'completed' ? {} : { isError: true }) }),
        ...(phase === 'initial_replay' && outcome === 'completed' ? [
          expect.objectContaining({ toolCallId: 'early-tool', output: 'Early findings', emittedAtMs: Date.parse('2026-09-30T00:00:00.000Z') }),
        ] : []),
      ]);
      expect(events.filter(event => event.kind === 'transcript-message-committed')).toEqual([
        expect.objectContaining({ role: 'assistant', text: CLAUDE_HANDBACK_REPORT,
          messageId: 'claude-jsonl:main:user:handback-unlinked', peer: { name: 'general-purpose', handback: true } }),
      ]);
      expect(events.find(event => event.kind === 'transcript-message-committed')).not.toHaveProperty('turnId');
    } finally {
      subscription.dispose();
      await session.dispose();
    }
  });

  it('preserves historical source custody for raw facts released after the live cutoff', async () => {
    const transcripts = createManualTranscriptFollowFixture();
    let replayBaseline: (() => Promise<void>) | undefined;
    const ctx = createPluginContextFixture(createTerminalHostFixture().service, createEventsFixture().service, {
      transcripts: { ...transcripts.service, followSource: vi.fn(async () => {
        await replayBaseline?.();
        return { dispose: vi.fn(async () => undefined) };
      }) },
    });
    const operations = createClaudeUnifiedTerminalProviderOperations({
      ctx, directory: '/tmp/claude-project', happierSessionId: 'unified-historical-source',
      hostPreference: 'zellij', launchEnv: {}, permissionMode: 'default',
    });
    const session = createClaudeNativeSessionRuntimeFromOperations(operations, {
      kind: 'create', sessionId: 'unified-historical-source', cwd: '/tmp/claude-project',
    }, { session: { services: {
      activeInput: { bind: () => ({ dispose() {} }) }, models: { bind: () => ({ dispose() {} }) },
    } } } as unknown as AgentSessionRuntimeContext);
    const events: AgentSessionRuntimeEvent[] = [];
    const subscription = session.watch(event => events.push(event));
    const publishHistorical = vi.fn(async (_event: unknown) => undefined);
    const providerSessionId = 'claude-provider-session-1';
    const historicalTimestamp = '2026-09-30T00:00:00.000Z';
    const liveTimestamp = '2026-10-02T00:00:00.000Z';
    replayBaseline = async () => {
      const historicalRows = [
        { type: 'system', subtype: 'task_notification', task_id: 'early', status: 'completed',
          summary: 'Early findings', uuid: 'early-terminal' },
        claudeHandbackUserRow({ withReportText: true, taskId: 'old-peer', uuid: 'old-peer' }),
        { type: 'system', subtype: 'compact_boundary', uuid: 'old-boundary',
          compactMetadata: { trigger: 'auto', preTokens: 220_000 } },
      ];
      for (const [index, raw] of historicalRows.entries()) {
        const row = { ...raw, sessionId: providerSessionId, timestamp: historicalTimestamp };
        const observation = { providerSessionId, sourceId: `history:${index}`, phase: 'initial_replay' as const, row, publishHistorical };
        await session.observeSourceTranscript?.(observation);
      }
    };
    try {
      await operations.startProviderSession();
      const hook = vi.mocked(ctx.agentRuntime.sessionHooks.startServer).mock.calls[0]?.[0].onSessionHook;
      if (!hook || !session.observeSourceTranscript) throw new Error('native transcript transport was not registered');
      await hook(providerSessionId, { hook_event_name: 'SessionStart', session_id: providerSessionId,
        source: 'resume', transcript_path: '/tmp/claude-provider-session-1.jsonl' });

      const liveRows = [
        claudeAsyncAgentLaunchAck({ taskId: 'early', toolUseId: 'early-tool', uuid: 'late-ack' }),
        claudeHandbackUserRow({ withReportText: true, taskId: 'live-peer', uuid: 'live-peer' }),
      ];
      for (const [index, raw] of liveRows.entries()) {
        const row = { ...raw, sessionId: providerSessionId, timestamp: liveTimestamp };
        const observation = { providerSessionId, sourceId: `live:${index}`, row, publishHistorical };
        await session.observeSourceTranscript(observation);
      }

      expect(publishHistorical.mock.calls.map(([event]) => event)).toEqual([
        expect.objectContaining({ kind: 'transcript-message-committed', messageId: 'claude-jsonl:main:user:old-peer',
          emittedAtMs: Date.parse(historicalTimestamp) }),
        expect.objectContaining({ kind: 'context-compaction', compactionId: 'claude:compact_boundary:claude-provider-session-1:old-boundary',
          phase: 'completed', trigger: 'automatic', tokenCountBefore: 220_000, emittedAtMs: Date.parse(historicalTimestamp) }),
        expect.objectContaining({ kind: 'tool-result', toolCallId: 'early-tool', output: 'Early findings',
          emittedAtMs: Date.parse(historicalTimestamp) }),
      ]);
      expect(events.filter(event => event.kind === 'tool-result' || event.kind === 'transcript-message-committed'
        || event.kind === 'context-compaction')).toEqual([
        expect.objectContaining({ kind: 'transcript-message-committed', messageId: 'claude-jsonl:main:user:live-peer' }),
      ]);
    } finally {
      subscription.dispose();
      await session.dispose();
    }
  });

  it.each([
    ['I will rename both.', true],
    ['I will rename both. Do you want to proceed?', true],
    ['It needs the permission rules in settings.json.', true],
    ['I will rename both. Do you want to proceed?', false],
  ] as const)('delivers the next message after Claude says %s (cursor available: %s)', async (answer, hasCursor) => {
    // The audit's terminal capture probe, with and without cursor coordinates.
    const rule = '─'.repeat(60);
    const terminalHost = createTerminalHostFixture();
    terminalHost.service.captureInputState = vi.fn(async () => ({
      stable: true,
      currentInput: ['❯ rename the module', '', `⏺ ${answer}`, '', rule, '❯ ', rule].join('\n'),
      ...(hasCursor ? { cursor: { x: 2, y: 5 } } : {}),
      observedAt: Date.now(),
    }));
    const operations = createClaudeUnifiedTerminalProviderOperations({
      ctx: createPluginContextFixture(terminalHost.service, createEventsFixture().service),
      directory: '/tmp/claude-project', happierSessionId: 'claude-quoted-dialog',
      hostPreference: 'tmux', launchEnv: {}, permissionMode: 'default',
    });
    try {
      await operations.startProviderSession();
      const delivery = operations.sendProviderTurnPrompt('yes, go on', { localId: 'follow-up' });
      void delivery.catch(() => undefined);
      await vi.waitFor(() => expect(terminalHost.service.injectUserPrompt).toHaveBeenCalledTimes(1));
      await delivery;
    } finally {
      await operations.disposeProviderSession();
    }
  });

  it('recognizes native generation without turn-start hooks and queues input without interruption', async () => {
    const terminalHost = createTerminalHostFixture();
    terminalHost.service.captureInputState = vi.fn(async () => ({
      stable: true,
      currentInput: '● Reading files\n✻ Pondering… (esc to interrupt)',
      observedAt: Date.now(),
    }));
    const operations = createClaudeUnifiedTerminalProviderOperations({
      ctx: createPluginContextFixture(terminalHost.service, createEventsFixture().service),
      directory: '/tmp/claude-project', happierSessionId: 'happy-lost-turn-start',
      hostPreference: 'zellij', launchEnv: {}, permissionMode: 'default',
    });
    const accepted = vi.fn();
    operations.setOnPromptAcceptedByProvider(accepted);
    try {
      await operations.startProviderSession();
      expect(operations.isTurnInFlight()).toBe(true);
      await operations.sendProviderTurnPrompt('continue without interruption', { localId: 'lost-turn-start-input' });
      expect(terminalHost.service.injectUserPrompt).toHaveBeenCalledTimes(1);
      expect(terminalHost.service.interruptTurn).not.toHaveBeenCalled();
      await operations.observeTerminalLifecycle({
        agentId: 'claude', type: 'prompt_submitted', promptText: 'continue without interruption',
        observedAtMs: Date.now(), source: 'hook',
      });
      expect(accepted).not.toHaveBeenCalled();
    } finally {
      await operations.disposeProviderSession();
    }
  });

  it('delivers the startup plan through a private file on native resume and removes it on shutdown', async () => {
    const terminalHost = createTerminalHostFixture();
    const instructions = `ROLE\n${'雪 " $ \\'.repeat(8_000)}`;
    const mcpServers = { fixture: { type: 'stdio', command: '/fixture/mcp', env: { TOKEN: 'synthetic-terminal-config' } } };
    const operations = createClaudeUnifiedTerminalProviderOperations({
      ctx: createPluginContextFixture(terminalHost.service, createEventsFixture().service),
      directory: '/tmp/claude-project', happierSessionId: 'happy-native-plan',
      hostPreference: 'zellij', launchEnv: {}, permissionMode: 'default',
      startupInstructions: instructions,
      mcpServers,
      launchIntent: { kind: 'resume_native', providerSessionId: 'claude-native-plan' },
      supportsSystemPromptSnapshotOff: true,
    });
    let path = '';
    try {
      await operations.startProviderSession();
      const args = readLaunchArgs(terminalHost);
      expect(args).not.toContain(instructions);
      expect(args).toEqual(expect.arrayContaining(['--system-prompt-snapshot', 'off', '--resume', 'claude-native-plan']));
      path = args[args.indexOf('--append-system-prompt-file') + 1];
      expect(await readFile(path, 'utf8')).toBe(instructions);
      const configPath = args[args.indexOf('--mcp-config') + 1];
      const launch = terminalHost.service.createOrAttachHost.mock.calls[0]?.[0].launch;
      expect(launch?.requiredFiles).toEqual(expect.arrayContaining([path, configPath]));
      expect(await readFile(configPath, 'utf8')).toBe(JSON.stringify({ mcpServers }));
      expect(JSON.stringify(args)).not.toContain('synthetic-terminal-config');
    } finally { await operations.disposeProviderSession(); }
    await expect(stat(path)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('passes the merged launch settings through a private file, not the command line', async () => {
    // Windows caps a command line at 32,767 characters; merged hook and permission settings exceed it.
    const terminalHost = createTerminalHostFixture();
    const operations = createClaudeUnifiedTerminalProviderOperations({
      ctx: createPluginContextFixture(terminalHost.service, createEventsFixture().service),
      directory: '/tmp/claude-project', happierSessionId: 'happy-settings-file',
      hostPreference: 'zellij', launchEnv: {}, permissionMode: 'default',
    });
    let settingsPath = '';
    try {
      await operations.startProviderSession();
      const args = readLaunchArgs(terminalHost);
      settingsPath = args[args.indexOf('--settings') + 1] ?? '';
      expect(settingsPath.trim().startsWith('{')).toBe(false);
      expect(JSON.parse(await readFile(settingsPath, 'utf8'))).toEqual(expect.objectContaining({ permissions: expect.any(Object) }));
      const launch = terminalHost.service.createOrAttachHost.mock.calls[0]?.[0].launch;
      expect(launch?.requiredFiles).toEqual(expect.arrayContaining([settingsPath]));
    } finally { await operations.disposeProviderSession(); }
    await expect(stat(settingsPath)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('injects goal controls without opening provider-acceptance custody for the next prompt', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const operations = createClaudeUnifiedTerminalProviderOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-turn-neutral-goal',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    });

    try {
      await operations.startProviderSession();
      await expect(operations.clearGoal()).resolves.toBeUndefined();
      await operations.sendProviderTurnPrompt('the next real prompt');

      expect(terminalHost.service.injectUserPrompt).toHaveBeenCalledTimes(2);
      expect(terminalHost.service.injectUserPrompt).toHaveBeenNthCalledWith(
        1,
        terminalHost.handle,
        expect.objectContaining({
          text: '/goal clear',
          origin: expect.objectContaining({ kind: 'rpc' }),
        }),
      );
      expect(terminalHost.service.injectUserPrompt).toHaveBeenNthCalledWith(
        2,
        terminalHost.handle,
        expect.objectContaining({
          text: 'the next real prompt',
          origin: expect.objectContaining({ kind: 'ui_pending' }),
        }),
      );
    } finally {
      await operations.disposeProviderSession();
    }
  });

  function readLaunchArgs(terminalHost: ReturnType<typeof createTerminalHostFixture>): string[] {
    return (terminalHost.service.createOrAttachHost as ReturnType<typeof vi.fn>)
      .mock.calls[0]?.[0]?.launch?.args as string[];
  }

  /** The launch's merged settings: the terminal launch passes them as a private file. */
  function readLaunchSettings(args: readonly string[]): unknown {
    return JSON.parse(readFileSync(args[args.indexOf('--settings') + 1]!, 'utf8'));
  }

  function countArg(args: readonly string[], flag: string): number {
    return args.filter((arg) => arg === flag).length;
  }

  it('stops an acquired host before its initial readiness probe settles', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    let releaseProbe!: () => void;
    let noteProbeStarted!: () => void;
    const probePending = new Promise<void>((resolve) => { releaseProbe = resolve; });
    const probeStarted = new Promise<void>((resolve) => { noteProbeStarted = resolve; });
    terminalHost.service.evaluateLiveness = vi.fn(async () => {
      noteProbeStarted();
      await probePending;
      return { paneAlive: false, paneDead: true, observedAt: Date.now() };
    });
    const operations = createClaudeUnifiedTerminalProviderOperations({
      ctx, directory: '/tmp/claude-project', happierSessionId: 'happy-startup-stop',
      hostPreference: 'zellij', launchEnv: {}, permissionMode: 'default',
    });
    const starting = operations.startProviderSession();
    try {
      await probeStarted;
      await operations.disposeProviderSession('session_closed');
      expect(terminalHost.service.dispose).toHaveBeenCalledWith(terminalHost.handle, {
        kind: 'destroy_owned_host', reason: 'session_closed',
      });
      expect(terminalHost.service.injectUserPrompt).not.toHaveBeenCalled();
    } finally {
      releaseProbe();
      await starting;
    }
  });

  it('returns the provider operation owner directly without a public runtime envelope', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const operations = createClaudeUnifiedTerminalProviderOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-native-operations',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    });

    expect(operations.subscribeProviderEvents).toBeTypeOf('function');
    expect(operations.sendProviderTurnPrompt).toBeTypeOf('function');
    expect(operations.startProviderSession).toBeTypeOf('function');
    expect('resetOrDisposeRuntime' in operations).toBe(false);
    expect('events' in operations).toBe(false);
    expect('send' in operations).toBe(false);
    expect('identity' in operations).toBe(false);

    await operations.disposeProviderSession();
  });

  it('retires exact host input custody without reinjection, acceptance, or interrupting accepted work', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const operations = createClaudeUnifiedTerminalProviderOperations({
      ctx, directory: '/tmp/claude-project', happierSessionId: 'retired-custody',
      hostPreference: 'zellij', launchEnv: {}, permissionMode: 'default',
    });
    let binding: { onInputRetired?: (inputId: string) => void } | null = null;
    const session = createClaudeNativeSessionRuntimeFromOperations(operations, {
      kind: 'create', sessionId: 'retired-custody', cwd: '/tmp/claude-project',
    }, {
      session: { services: {
        activeInput: { bind: (value: object) => { binding = value; return { dispose() { binding = null; } }; } },
        models: { bind: () => ({ dispose() {} }) },
      } },
    } as unknown as AgentSessionRuntimeContext);
    const observed: AgentSessionRuntimeEvent[] = [];
    session.watch((event) => observed.push(event));
    const retire = (inputId: string) => { binding?.onInputRetired?.(inputId); };
    try {
      await session.send({ inputIds: ['retired-input'], input: { text: 'first prompt' },
        delivery: { kind: 'newTurn', turnId: 'first-turn' } });
      retire('unrelated-input');
      expect(terminalHost.service.injectUserPrompt).toHaveBeenCalledTimes(1);
      retire('retired-input');
      await session.send({ inputIds: ['next-input'], input: { text: 'next prompt' },
        delivery: { kind: 'newTurn', turnId: 'next-turn' } });
      expect(terminalHost.service.injectUserPrompt).toHaveBeenCalledTimes(2);
      expect(observed.filter((event) => event.kind === 'input-accepted' || event.kind === 'turn-cancelled')).toEqual([]);
      expect(terminalHost.service.interruptTurn).not.toHaveBeenCalled();
      await operations.observeTerminalLifecycle({ agentId: 'claude', type: 'prompt_submitted',
        promptText: 'next prompt', observedAtMs: 100, source: 'hook' });
      retire('next-input');
      expect(operations.isTurnInFlight()).toBe(true);
      expect(observed.filter((event) => event.kind === 'input-accepted')).toEqual([
        expect.objectContaining({ inputIds: ['next-input'] }),
      ]);
    } finally {
      await session.dispose();
    }
    expect(binding).toBeNull();
  });

  it('settles the captured reviewer input on its detached Agent continuation', async () => {
    const transcripts = createManualTranscriptFollowFixture();
    const ctx = createPluginContextFixture(createTerminalHostFixture().service, createEventsFixture().service, {
      transcripts: transcripts.service,
    });
    const sessionId = 'cut-54-reviewer-replay';
    const providerSessionId = 'claude-provider-session-1';
    const operations = createClaudeUnifiedTerminalProviderOperations({
      ctx, directory: '/tmp/claude-project', happierSessionId: sessionId,
      hostPreference: 'zellij', launchEnv: {}, permissionMode: 'default',
    });
    const session = createClaudeNativeSessionRuntimeFromOperations(operations, {
      kind: 'create', sessionId, cwd: '/tmp/claude-project',
    }, { session: { services: {
      activeInput: { bind: () => ({ dispose() {} }) }, models: { bind: () => ({ dispose() {} }) },
    } } } as unknown as AgentSessionRuntimeContext);
    const events: AgentSessionRuntimeEvent[] = [];
    const subscription = session.watch(event => events.push(event));
    const turnId = 'review-turn';
    const prompt = 'Review and return the structured result.';
    const interim = 'The background Agent is running. I will review its findings.';
    const reply = '{"verdict":"ready"}';
    const completed = () => events.filter(event => event.kind === 'turn-complete');
    const emit = async (row: Readonly<Record<string, JsonValue>> & { uuid: string }) => {
      const scoped = { ...row, sessionId: providerSessionId };
      await transcripts.emitRow(scoped);
      await session.observeSourceTranscript!({ providerSessionId, sourceId: row.uuid, row: scoped });
    };
    const assistant = (
      uuid: string, parentUuid: string, content: JsonValue, stop_reason: 'tool_use' | 'end_turn',
    ) => emit({ type: 'assistant', uuid, parentUuid, message: { role: 'assistant', content, stop_reason } });
    try {
      await operations.startProviderSession();
      const hook = vi.mocked(ctx.agentRuntime.sessionHooks.startServer).mock.calls[0]?.[0].onSessionHook;
      if (!hook || !session.observeSourceTranscript) throw new Error('native transcript transport was not registered');
      await hook(providerSessionId, { hook_event_name: 'SessionStart', session_id: providerSessionId,
        source: 'startup', transcript_path: '/tmp/claude-provider-session-1.jsonl' });
      await expect(session.send({ inputIds: ['review-input'], input: { text: prompt },
        delivery: { kind: 'newTurn', turnId } })).resolves.toEqual({ status: 'admitted' });
      await hook(providerSessionId, { hook_event_name: 'UserPromptSubmit', session_id: providerSessionId,
        prompt_id: 'reviewer-prompt', prompt });

      // Cut 54 replay-reviewer-native.redacted.jsonl rows 67–86. Keep the parent
      // links and native async result shape, substituting IDs and private text.
      await emit({ type: 'user', uuid: 'input', parentUuid: 'warmup-stop', promptId: 'reviewer-prompt',
        message: { role: 'user', content: prompt } });
      await assistant('launch', 'input', [
        { type: 'tool_use', id: 'agent-call', name: 'Agent', input: { run_in_background: true } },
      ], 'tool_use');
      await emit({ ...claudeAsyncAgentLaunchAck({ taskId: 'review-agent', toolUseId: 'agent-call', uuid: 'launch-ack' }),
        parentUuid: 'launch' });
      await assistant('interim-thinking', 'launch-ack', [{ type: 'thinking', thinking: 'waiting' }], 'end_turn');
      await assistant('interim', 'interim-thinking', [{ type: 'text', text: interim }], 'end_turn');
      await hook(providerSessionId, { hook_event_name: 'Stop', session_id: providerSessionId, last_assistant_message: interim });
      await emit({ type: 'system', subtype: 'stop_hook_summary', uuid: 'interim-stop', parentUuid: 'interim' });
      expect(completed(), 'foreground Stop must leave the exact input pending').toEqual([]);

      await emit({ type: 'user', uuid: 'unrelated-notification', parentUuid: 'interim-stop',
        origin: { kind: 'task-notification' }, message: { role: 'user',
          content: '<task-notification><task-id>other-agent</task-id><status>stopped</status></task-notification>' } });
      await assistant('unrelated-reply', 'unrelated-notification', [{ type: 'text', text: 'Unrelated task' }], 'end_turn');
      expect(completed(), 'an earlier task must not settle the reviewer').toEqual([]);

      const notice = '<task-notification><task-id>review-agent</task-id><tool-use-id>agent-call</tool-use-id><status>completed</status></task-notification>';
      await hook(providerSessionId, { hook_event_name: 'UserPromptSubmit', session_id: providerSessionId, prompt: notice });
      await emit({ type: 'user', uuid: 'notification', parentUuid: 'unrelated-reply', promptId: 'notification-prompt',
        origin: { kind: 'task-notification', producer: 'session-task' }, message: { role: 'user', content: notice } });
      expect(completed(), 'notification must leave the input pending for the reply').toEqual([]);
      await assistant('review-thinking', 'notification', [{ type: 'thinking', thinking: 'reviewing' }], 'end_turn');
      await hook(providerSessionId, { hook_event_name: 'Stop', session_id: providerSessionId,
        prompt_id: 'notification-prompt', last_assistant_message: reply });
      expect(completed(), 'Stop must wait for the ordered reply').toEqual([]);
      await assistant('review', 'review-thinking', [{ type: 'text', text: reply }], 'end_turn');
      await emit({ type: 'system', subtype: 'stop_hook_summary', uuid: 'review-stop', parentUuid: 'review' });

      expect(events.filter(event => event.kind === 'input-accepted')).toMatchObject([
        { inputIds: ['review-input'], delivery: { kind: 'newTurn', turnId } },
      ]);
      expect(events.filter(event => event.kind === 'transcript-message-committed' || event.kind === 'turn-complete')).toMatchObject([
        { kind: 'transcript-message-committed', turnId, role: 'assistant', text: interim },
        { kind: 'transcript-message-committed', turnId, role: 'assistant', text: reply },
        { kind: 'turn-complete', turnId },
      ]);
      expect(ctx.logger.info).toHaveBeenCalledWith('[ClaudeUnifiedTerminal] turn completion provenance', {
        sessionId, turnId, providerSessionId, emittedAtMs: expect.any(Number), source: 'hook',
        nativeBoundaryId: null, hookPromptId: 'notification-prompt', acceptedNativePromptId: 'prompt:reviewer-prompt',
        lastNativeReplyId: 'review', providerAccepted: true, dispatchAttemptInFlight: false,
      });
    } finally {
      subscription.dispose();
      await session.dispose();
    }
  });

  describe('a turn Claude opens when background commands end', () => {
    const providerSessionId = 'claude-provider-session-1';
    const notice = (...taskIds: string[]) => taskIds.map(id => `<task-notification>\n<task-id>${id}</task-id>\n<status>completed</status>\n</task-notification>`).join('\n');
    const generating = ['● working', '✶ Forging… (10s · esc to interrupt)', '  ⏸ manual'].join('\n');

    async function openTerminal(reopened?: Readonly<{ storage: ReturnType<typeof createPluginContextFixture>['storage'] }>) {
      const transcripts = createManualTranscriptFollowFixture();
      const host = createTerminalHostFixture();
      let screen: string | null = null;
      const idleScreen = host.service.captureInputState!;
      host.service.captureInputState = vi.fn(async (...input: Parameters<typeof idleScreen>) =>
        screen === null ? await idleScreen(...input) : { stable: true, currentInput: screen, observedAt: Date.now(), cursor: { x: 7, y: 0 } });
      const fixture = createPluginContextFixture(host.service, createEventsFixture().service, { transcripts: transcripts.service });
      const ctx = { ...fixture, storage: reopened?.storage ?? fixture.storage };
      const operations = createClaudeUnifiedTerminalProviderOperations({
        ctx, directory: '/tmp/claude-project', happierSessionId: 'background-causes', hostPreference: 'zellij', launchEnv: {}, permissionMode: 'default',
        staleTurnRecovery: { windowMs: 10, pollIntervalMs: 5 },
      });
      const session = createClaudeNativeSessionRuntimeFromOperations(operations, { kind: 'create', sessionId: 'background-causes', cwd: '/tmp/claude-project' },
        { session: { services: { activeInput: { bind: () => ({ dispose() {} }) }, models: { bind: () => ({ dispose() {} }) } } } } as unknown as AgentSessionRuntimeContext);
      onTestFinished(() => session.dispose());
      const events: AgentSessionRuntimeEvent[] = [];
      session.watch(event => events.push(event));
      const shownAsWritten: string[] = [];
      await operations.startProviderSession();
      const onSessionHook = vi.mocked(ctx.agentRuntime.sessionHooks.startServer).mock.calls[0]![0].onSessionHook!;
      const hook = (payload: Record<string, unknown>) => onSessionHook(providerSessionId, { session_id: providerSessionId,
        transcript_path: '/tmp/claude-provider-session-1.jsonl', ...payload });
      // Two readers follow the same file; either can be first.
      const row = async (value: Record<string, unknown> & { uuid: string }, first: 'follow' | 'source' = 'follow') => {
        const scoped = { sessionId: providerSessionId, ...value };
        const source = () => session.observeSourceTranscript!({ providerSessionId, sourceId: value.uuid, row: scoped as never,
          publishHistorical: async event => { if (event.kind === 'transcript-message-committed' && event.role === 'user') shownAsWritten.push(event.text); } });
        if (first === 'source') await source();
        await transcripts.emitRow(scoped);
        if (first === 'follow') await source();
      };
      await hook({ hook_event_name: 'SessionStart', source: 'startup' });
      return {
        hook, row, storage: ctx.storage,
        stopsInApp: (turnId: string) => operations.cancelProviderTurn(turnId),
        escapes: () => vi.mocked(ctx.agentRuntime.terminalHost.interruptTurn).mock.calls.length,
        shows: (next: string | null) => { screen = next; },
        /** The person interrupts a turn; Claude puts its message back into the input. */
        async putsBack(turnId: string) {
          screen = `❯ ${turnId}\n  ⏵⏵ accept edits on (shift+tab to cycle)`;
          operations.notifyPromptQueuedDuringTurn?.();
          await vi.waitFor(() => expect(events).toContainEqual(expect.objectContaining({ kind: 'turn-cancelled', turnId })));
          screen = null;
        },
        sends: (turnId: string, text = turnId) => session.send({ inputIds: [turnId], input: { text }, delivery: { kind: 'newTurn', turnId } }),
        async asks(turnId: string) {
          await this.sends(turnId);
          await this.reads(turnId);
        },
        async reads(turnId: string) {
          await hook({ hook_event_name: 'UserPromptSubmit', prompt_id: turnId, prompt: turnId });
          await row({ type: 'user', uuid: turnId, promptId: turnId, message: { role: 'user', content: turnId } });
        },
        starts: (taskId: string) => hook({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: `call-${taskId}`, tool_response: { backgroundTaskId: taskId } }),
        launchesAgent: (agentId: string, toolCallId: string) => hook({ hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: toolCallId,
          tool_response: { isAsync: true, status: 'async_launched', agentId } }),
        stops: (reply?: string) => hook({ hook_event_name: 'Stop', ...(reply ? { last_assistant_message: reply } : {}) }),
        notified: (...taskIds: string[]) => hook({ hook_event_name: 'UserPromptSubmit', prompt_id: `notified-${taskIds}`, prompt: notice(...taskIds) }),
        noticeRow: (taskId: string) => row({ type: 'user', uuid: `notice-${taskId}`, promptId: `notified-${taskId}`,
          origin: { kind: 'task-notification' }, message: { role: 'user', content: notice(taskId) } }),
        /** A task ends while Claude works: Claude reads the notice in the running turn, without a hook. */
        toldMeanwhile: (taskId: string, parentUuid: string) => row({ type: 'attachment', uuid: `told-${taskId}`, parentUuid,
          attachment: { type: 'queued_command', commandMode: 'task-notification', origin: { kind: 'task-notification' }, prompt: notice(taskId) } }),
        /** Somebody types while Claude works: Claude reads the text in the running turn. A Claude started inside another one leaves out `origin`. */
        typedMeanwhile: (text: string) => row({ type: 'attachment', uuid: `meanwhile-${text}`,
          attachment: { type: 'queued_command', commandMode: 'prompt', humanTurn: true, prompt: text } }),
        /** The same, as an ordinary Claude writes it: the text leaves the queue before its row. */
        async takesFromQueue(text: string, id: string) {
          const timestamp = new Date().toISOString();
          for (const operation of ['enqueue', 'remove']) {
            await row({ type: 'queue-operation', uuid: `${operation}-${id}`, operation, content: text, timestamp });
          }
          await row({ type: 'attachment', uuid: `queued-${id}`, parentUuid: 'parent', isSidechain: false, timestamp,
            attachment: { type: 'queued_command', commandMode: 'prompt', humanTurn: true, origin: { kind: 'human' }, prompt: text } });
        },
        /** What the App shows as written by a person. */
        shownAsWritten,
        /** Somebody types in Claude's terminal. Claude marks text the host pasted there the same way. A Claude started inside another one leaves out `origin`. */
        typedHook: (text: string, id = text) => hook({ hook_event_name: 'UserPromptSubmit', prompt_id: `typed-${id}`, prompt: text }),
        typedRow: (text: string, id = text, turnOrigin = 'human') => row({ type: 'user', uuid: `typed-${id}`, promptId: `typed-${id}`,
          promptSource: 'typed', turnOrigin, message: { role: 'user', content: text } }),
        typed: () => events.flatMap(event => event.kind === 'turn-progress' && event.typedInTerminal ? [event.turnId] : []),
        failsToPaste: () => vi.mocked(ctx.agentRuntime.terminalHost.injectUserPrompt).mockResolvedValueOnce({ status: 'failed', reason: 'host_unavailable',
          phase: 'during_write', duplicateRisk: 'possible', recoverable: true } as never),
        /** The terminal isn't ready for the next paste, so the host tries again. */
        defersPaste: () => vi.mocked(ctx.agentRuntime.terminalHost.injectUserPrompt).mockResolvedValueOnce({ status: 'failed', reason: 'host_unavailable',
          phase: 'before_write', duplicateRisk: 'none', recoverable: true } as never),
        pastes: () => vi.mocked(ctx.agentRuntime.terminalHost.injectUserPrompt).mock.calls.length,
        /** Claude says that a command asks for input. It still runs, so this notice has no status. */
        async asksForInput(taskId: string) {
          const content = `<task-notification>\n<task-id>${taskId}</task-id>\n<summary>Background command appears to be waiting for interactive input</summary>\n</task-notification>`;
          await hook({ hook_event_name: 'UserPromptSubmit', prompt_id: `asks-${taskId}`, prompt: content });
          await row({ type: 'user', uuid: `asks-${taskId}`, promptId: `asks-${taskId}`, origin: { kind: 'task-notification' }, message: { role: 'user', content } });
        },
        /** A turn that started a command and an Agent, and waits for the Agent. */
        async waitsForAgent(turnId: string, command: string) {
          await this.asks(turnId);
          await row({ type: 'assistant', uuid: 'launch', message: { role: 'assistant', stop_reason: 'tool_use',
            content: [{ type: 'tool_use', id: 'agent-call', name: 'Agent', input: { run_in_background: true } }] } });
          await row({ ...claudeAsyncAgentLaunchAck({ taskId: 'agent', toolUseId: 'agent-call', uuid: 'launch-ack' }), parentUuid: 'launch' } as never);
          await this.launchesAgent('agent', 'agent-call');
          await this.starts(command);
          await this.stops('Started');
          await this.replies('Started', 'launch-ack');
        },
        replies: (text: string, parentUuid: string, first?: 'follow' | 'source') => row({ type: 'assistant', uuid: `row-${text}`, parentUuid,
          message: { role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text }] } }, first),
        said: (text: string) => events.flatMap(event => event.kind === 'transcript-message-committed' && event.text === text ? [event.turnId] : []),
        uses: () => hook({ hook_event_name: 'PostToolUse', tool_name: 'Read', tool_use_id: 'call-read', tool_response: {} }),
        own: () => events.filter(event => event.kind === 'turn-start' && event.startedBy === 'provider'),
        completed: () => events.flatMap(event => event.kind === 'turn-complete' ? [event.turnId] : []),
        released: () => events.flatMap(event => event.kind === 'provider-continuation-released' ? [event.continuationId] : []),
      };
    }

    it('names the turn of the command, also when a message is sent before the first row of the answer', async () => {
      const claude = await openTerminal();
      await claude.asks('turn-a');
      await claude.starts('command');
      await claude.stops();
      claude.shows(generating);
      await claude.notified('command');
      const sent = claude.sends('turn-b');
      await vi.waitFor(() => expect(claude.own()).toHaveLength(1));
      await sent;
      expect(claude.own()).toMatchObject([{ causedByTurnId: 'turn-a', continuationId: 'command' }]);
      expect(claude.released()).toEqual(['command']);
    });

    it('names nobody when commands of two turns end together, or one it never saw start', async () => {
      const claude = await openTerminal();
      await claude.asks('turn-a');
      await claude.starts('command-a');
      await claude.stops();
      await claude.asks('turn-b');
      await claude.starts('command-b');
      await claude.starts('command-c');
      await claude.stops();
      await claude.notified('command-a');
      await claude.notified('command-b');
      await claude.uses();
      await claude.stops();
      await claude.notified('command-c', 'unseen');
      await claude.uses();
      expect(claude.own()).toHaveLength(2);
      for (const turn of claude.own()) expect(turn).not.toHaveProperty('causedByTurnId');
      expect(claude.released().sort()).toEqual(['command-a', 'command-b', 'command-c']);
    });

    it.each([['of another turn', 'command', 'turn-a'], ['it never saw start', 'unseen', undefined]])(
      'ends the turn that waits for its own Agent before it answers a command %s', async (_case, ended, causedByTurnId) => {
      const claude = await openTerminal();
      await claude.asks('turn-a');
      await claude.starts('command');
      await claude.stops();
      await claude.asks('turn-b');
      await claude.row({ type: 'assistant', uuid: 'launch', message: { role: 'assistant', stop_reason: 'tool_use',
        content: [{ type: 'tool_use', id: 'agent-call', name: 'Agent', input: { run_in_background: true } }] } });
      await claude.row({ ...claudeAsyncAgentLaunchAck({ taskId: 'agent', toolUseId: 'agent-call', uuid: 'launch-ack' }), parentUuid: 'launch' } as never);
      await claude.launchesAgent('agent', 'agent-call');
      await claude.starts('own-command');
      await claude.stops('Started');
      await claude.replies('Started', 'launch-ack');
      await claude.notified('own-command');
      await claude.noticeRow('own-command');
      await claude.uses();
      expect(claude.own(), 'its own command').toEqual([]);
      await claude.stops('Own command done');
      await claude.replies('Own command done', 'notice-own-command');
      expect(claude.said('Own command done')).toEqual(['turn-b']);
      expect(claude.completed(), 'its Agent still runs').toEqual(['turn-a']);
      await claude.notified(ended);
      await claude.uses();
      expect(claude.own()).toHaveLength(1);
      expect(claude.own()[0]?.causedByTurnId).toBe(causedByTurnId);
      expect(claude.completed()).toEqual(['turn-a', 'turn-b']);
      await claude.stops();
      await claude.notified('agent');
      await claude.uses();
      expect(claude.own()[1]).toMatchObject({ causedByTurnId: 'turn-b', continuationId: 'agent' });
    });

    it('names nobody when a waiting turn\'s own command and one of another turn end before Claude answers', async () => {
      const claude = await openTerminal();
      await claude.asks('turn-a');
      await claude.starts('command');
      await claude.stops();
      await claude.waitsForAgent('turn-b', 'own-command');
      await claude.notified('own-command');
      await claude.noticeRow('own-command');
      await claude.notified('command');
      await claude.noticeRow('command');
      await claude.stops('Both done');
      await claude.replies('Both done', 'notice-command');
      expect(claude.own()).toHaveLength(1);
      expect(claude.own()[0]).not.toHaveProperty('causedByTurnId');
      expect(claude.said('Both done')).toEqual([claude.own()[0]!.turnId]);
      expect(claude.completed()).toEqual(['turn-a', 'turn-b', claude.own()[0]!.turnId]);
    });

    it.each([['before', true], ['after', false]] as const)(
      'answers its Agent and its own command in the waiting turn (rows %s the next notice)', async (_case, rowsBetween) => {
      const claude = await openTerminal();
      await claude.waitsForAgent('turn-b', 'own-command');
      await claude.notified('agent');
      if (rowsBetween) await claude.noticeRow('agent');
      await claude.notified('own-command');
      if (!rowsBetween) await claude.noticeRow('agent');
      await claude.noticeRow('own-command');
      await claude.stops('All done');
      await claude.replies('All done', 'notice-own-command');
      expect(claude.own()).toEqual([]);
      expect(claude.said('All done')).toEqual(['turn-b']);
      expect(claude.completed()).toEqual(['turn-b']);
      expect(claude.released().sort()).toEqual(['agent', 'own-command']);
    });

    it('answers a command that asks for input in the waiting turn, and does not wait for its end', async () => {
      const claude = await openTerminal();
      await claude.waitsForAgent('turn-b', 'own-command');
      await claude.asksForInput('own-command');
      await claude.stops('It asks for input');
      await claude.replies('It asks for input', 'asks-own-command');
      expect(claude.said('It asks for input')).toEqual(['turn-b']);
      await claude.notified('agent');
      await claude.noticeRow('agent');
      await claude.stops('Agent done');
      await claude.replies('Agent done', 'notice-agent');
      expect(claude.completed()).toEqual(['turn-b']);
      await claude.notified('own-command');
      await claude.uses();
      expect(claude.own()).toMatchObject([{ causedByTurnId: 'turn-b', continuationId: 'own-command' }]);
    });

    it('ends the turn whose Agent finishes while Claude still works in it', async () => {
      const claude = await openTerminal();
      await claude.asks('turn-b');
      await claude.row({ type: 'assistant', uuid: 'launch', message: { role: 'assistant', stop_reason: 'tool_use',
        content: [{ type: 'tool_use', id: 'agent-call', name: 'Agent', input: { run_in_background: true } }] } });
      await claude.row({ ...claudeAsyncAgentLaunchAck({ taskId: 'agent', toolUseId: 'agent-call', uuid: 'launch-ack' }), parentUuid: 'launch' } as never);
      await claude.launchesAgent('agent', 'agent-call');
      await claude.toldMeanwhile('agent', 'launch-ack');
      await claude.stops('All done');
      await claude.replies('All done', 'told-agent');
      expect(claude.said('All done')).toEqual(['turn-b']);
      expect(claude.completed()).toEqual(['turn-b']);
      expect(claude.released()).toEqual(['agent']);
    });

    it.each(['agent', 'unseen'])('ends the waiting turn when Claude reads a notice while it answers another one (%s)', async meanwhile => {
      const claude = await openTerminal();
      await claude.waitsForAgent('turn-b', 'own-command');
      const first = meanwhile === 'agent' ? 'own-command' : 'agent';
      await claude.notified(first);
      await claude.noticeRow(first);
      await claude.uses();
      await claude.toldMeanwhile(meanwhile, `notice-${first}`);
      await claude.stops('All done');
      await claude.replies('All done', `told-${meanwhile}`);
      expect(claude.said('All done')).toEqual(['turn-b']);
      expect(claude.completed()).toEqual(['turn-b']);
    });

    it('ends the waiting turn when Claude reads the result of its Agent itself while it answers its command', async () => {
      const claude = await openTerminal();
      await claude.waitsForAgent('turn-b', 'own-command');
      await claude.notified('own-command');
      await claude.noticeRow('own-command');
      await claude.hook({ hook_event_name: 'PostToolUse', tool_name: 'TaskOutput', tool_use_id: 'read-agent', tool_input: { task_id: 'agent' },
        tool_response: { retrieval_status: 'success', task: { task_id: 'agent', status: 'completed' } } });
      await claude.stops('Both done');
      await claude.replies('Both done', 'notice-own-command');
      expect(claude.completed()).toEqual(['turn-b']);
    });

    it.each(['hook', 'row'])('says which turn somebody typed in the terminal, whether its %s comes first', async first => {
      const claude = await openTerminal();
      await claude.asks('turn-a');
      await claude.stops();
      if (first === 'hook') await claude.typedHook('typed here');
      await claude.typedRow('typed here');
      if (first === 'row') await claude.typedHook('typed here');
      expect(claude.own()).toHaveLength(1);
      expect(claude.typed()).toEqual([claude.own()[0]!.turnId]);
      // Work it starts is answered with that turn's person.
      await claude.starts('command');
      await claude.stops();
      await claude.notified('command');
      await claude.uses();
      expect(claude.own()[1]).toMatchObject({ causedByTurnId: claude.own()[0]!.turnId });
      expect(claude.typed()).toHaveLength(1);
      // The App shows it once, and neither its own message nor Claude's notice.
      await claude.noticeRow('command');
      expect(claude.shownAsWritten).toEqual(['typed here']);
    });

    it('answers a finished command for its person when somebody types before Claude\'s answer', async () => {
      const claude = await openTerminal();
      await claude.asks('turn-a');
      await claude.starts('command');
      await claude.stops();
      await claude.notified('command');
      await claude.noticeRow('command');
      await claude.typedHook('typed meanwhile');
      await claude.uses();
      await claude.typedMeanwhile('typed meanwhile');
      expect(claude.own()).toMatchObject([{ causedByTurnId: 'turn-a', continuationId: 'command' }]);
      expect(claude.typed()).toEqual([]);
      expect(claude.shownAsWritten).toEqual(['typed meanwhile']);
    });

    it('doesn\'t take a message of the App for typed text, also when it reaches Claude after its delivery failed', async () => {
      const claude = await openTerminal();
      await claude.sends('turn-a');
      await claude.typedHook('turn-a');
      await claude.typedRow('turn-a');
      await claude.stops();
      claude.failsToPaste();
      await claude.sends('turn-b').catch(() => undefined);
      await claude.typedHook('turn-b');
      await claude.typedRow('turn-b');
      expect(claude.typed()).toEqual([]);
      expect(claude.shownAsWritten).toEqual([]);
    });

    it('shows a message of the App once when somebody submits it again after an interruption', async () => {
      const claude = await openTerminal();
      await claude.asks('turn-a');
      await claude.putsBack('turn-a');
      await claude.typedHook('turn-a', 'again');
      await claude.typedRow('turn-a', 'again');
      expect(claude.typed()).toEqual([]);
      expect(claude.shownAsWritten).toEqual([]);
    });

    it('shows and counts typed text that equals an earlier message of the App', async () => {
      const claude = await openTerminal();
      await claude.sends('turn-a', 'continue');
      await claude.typedHook('continue', 'app');
      await claude.typedRow('continue', 'app');
      await claude.stops();
      expect(claude.shownAsWritten).toEqual([]);
      await claude.typedHook('continue', 'person');
      await claude.typedRow('continue', 'person');
      expect(claude.shownAsWritten).toEqual(['continue']);
      expect(claude.typed()).toEqual([claude.own()[0]!.turnId]);
    });

    it('shows text typed into a running turn once, also when it equals a message the App sent into it', async () => {
      const claude = await openTerminal();
      await claude.asks('turn-a');
      claude.failsToPaste();
      await claude.sends('turn-b', 'continue').catch(() => undefined);
      await claude.takesFromQueue('continue', 'app');
      expect(claude.shownAsWritten).toEqual([]);
      await claude.takesFromQueue('continue', 'person');
      expect(claude.shownAsWritten).toEqual(['continue']);
    });

    it.each([['has its row already', true], ['is still on its way', false]])(
      'keeps the App\'s message apart from equal typed text after reopening, when it %s', async (_case, echoed) => {
      const before = await openTerminal();
      await before.sends('turn-a', 'continue');
      await before.typedHook('continue', 'app');
      if (echoed) await before.typedRow('continue', 'app');
      const claude = await openTerminal(before);
      if (!echoed) await claude.typedRow('continue', 'app');
      expect(claude.shownAsWritten).toEqual([]);
      await claude.typedHook('continue', 'person');
      await claude.typedRow('continue', 'person');
      expect(claude.shownAsWritten).toEqual(['continue']);
    });

    it('clears a message Claude puts back after the App stopped it, so the next one goes out', async () => {
      const claude = await openTerminal();
      await claude.sends('turn-a', 'continue');
      await claude.typedHook('continue', 'app');
      await claude.typedRow('continue', 'app');
      await claude.stopsInApp('turn-a');
      claude.shows('❯ continue\n  ⏵⏵ accept edits on (shift+tab to cycle)');
      const pressed = claude.escapes();
      const sent = claude.sends('turn-b');
      await vi.waitFor(() => expect(claude.escapes()).toBeGreaterThan(pressed));
      claude.shows(null);
      await sent;
      await vi.waitFor(() => expect(claude.pastes()).toBe(2));
    });

    it('explains only one row by a message of the App that needed a second try', async () => {
      const claude = await openTerminal();
      claude.defersPaste();
      await claude.sends('turn-a', 'continue');
      await vi.waitFor(() => expect(claude.pastes()).toBe(2));
      await claude.typedHook('continue', 'app');
      await claude.typedRow('continue', 'app');
      await claude.stops();
      await claude.typedHook('continue', 'person');
      await claude.typedRow('continue', 'person');
      expect(claude.shownAsWritten).toEqual(['continue']);
    });

    it('names nobody for a message whose delivery failed when it reaches Claude before the answer to a finished command', async () => {
      const claude = await openTerminal();
      await claude.asks('turn-a');
      await claude.stops();
      claude.failsToPaste();
      await claude.sends('turn-b').catch(() => undefined);
      await claude.asks('turn-c');
      await claude.starts('command');
      await claude.stops();
      await claude.notified('command');
      await claude.typedHook('turn-b');
      await claude.uses();
      expect(claude.own()).toHaveLength(1);
      expect(claude.own()[0]).not.toHaveProperty('causedByTurnId');
      expect(claude.typed()).toEqual([]);
    });

    it('doesn\'t take a message of the App for typed text when its row arrives after its turn failed', async () => {
      const claude = await openTerminal();
      await claude.sends('turn-a');
      await claude.typedHook('turn-a');
      await claude.hook({ hook_event_name: 'StopFailure', error: 'rate_limit', last_assistant_message: 'Usage limit reached' });
      await claude.typedRow('turn-a');
      expect(claude.typed()).toEqual([]);
    });

    it('doesn\'t take the second of two equal messages of the App for typed text', async () => {
      const claude = await openTerminal();
      await claude.asks('turn-a');
      await claude.stops();
      claude.failsToPaste();
      await claude.sends('turn-b', 'go on').catch(() => undefined);
      await claude.sends('turn-c', 'go on');
      await claude.typedHook('go on', 'first');
      await claude.typedRow('go on', 'first');
      await claude.stops();
      await claude.typedHook('go on', 'second');
      await claude.typedRow('go on', 'second');
      expect(claude.typed()).toEqual([]);
    });

    it('doesn\'t take a prompt of Claude\'s own scheduler for typed text', async () => {
      const claude = await openTerminal();
      await claude.asks('turn-a');
      await claude.stops();
      await claude.typedHook('check the build');
      await claude.typedRow('check the build', 'check the build', 'scheduled');
      expect(claude.own()).toHaveLength(1);
      expect(claude.typed()).toEqual([]);
    });

    it('doesn\'t take text typed into a turn of unknown cause for its start', async () => {
      const claude = await openTerminal();
      await claude.asks('turn-a');
      await claude.stops();
      await claude.notified('unseen');
      await claude.uses();
      await claude.typedHook('typed meanwhile');
      await claude.typedRow('typed meanwhile');
      expect(claude.own()).toHaveLength(1);
      expect(claude.typed()).toEqual([]);
    });

    it('names nobody for a command that asks for input, and still names its turn at its end', async () => {
      const claude = await openTerminal();
      await claude.asks('turn-a');
      await claude.starts('command');
      await claude.stops();
      await claude.asksForInput('command');
      await claude.uses();
      await claude.stops();
      await claude.notified('command');
      await claude.uses();
      expect(claude.own()).toHaveLength(2);
      expect(claude.own()[0]).not.toHaveProperty('causedByTurnId');
      expect(claude.own()[1]).toMatchObject({ causedByTurnId: 'turn-a', continuationId: 'command' });
    });

    it('names the command when a message typed into the terminal waits for Claude', async () => {
      const claude = await openTerminal();
      await claude.asks('turn-a');
      await claude.starts('command');
      await claude.stops();
      await claude.sends('turn-b');
      await claude.notified('command');
      await claude.uses();
      expect(claude.own()).toMatchObject([{ causedByTurnId: 'turn-a', continuationId: 'command' }]);
      expect(claude.own()[0]?.turnId).not.toBe('turn-b');
      await claude.stops();
      await claude.reads('turn-b');
      await claude.stops();
      expect(claude.completed()).toEqual(['turn-a', claude.own()[0]?.turnId, 'turn-b']);
    });

    it.each(['follow', 'source', 'stop'] as const)('gives an answer of text only its own turn while a message waits (%s first)', async first => {
      const claude = await openTerminal();
      await claude.asks('turn-a');
      await claude.starts('command');
      await claude.stops();
      await claude.sends('turn-b');
      await claude.notified('command');
      await claude.noticeRow('command');
      if (first !== 'stop') await claude.replies('Tests passed', 'notice-command', first);
      await claude.stops('Tests passed');
      if (first === 'stop') await claude.replies('Tests passed', 'notice-command');
      expect(claude.own()).toMatchObject([{ causedByTurnId: 'turn-a', continuationId: 'command' }]);
      const answer = claude.own()[0]!.turnId;
      expect(answer).not.toBe('turn-b');
      expect(claude.said('Tests passed')).toEqual([answer]);
      expect(claude.completed()).toEqual(['turn-a', answer]);
      await claude.reads('turn-b');
      await claude.stops();
      expect(claude.completed()).toEqual(['turn-a', answer, 'turn-b']);
    });

    it('does not name the turn before for a command that starts while its last reply is still on its way', async () => {
      const claude = await openTerminal();
      await claude.asks('turn-a');
      await claude.starts('command');
      await claude.stops('Late reply');
      await claude.notified('command');
      await claude.starts('command-of-answer');
      await claude.row({ type: 'assistant', uuid: 'late', message: { role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text: 'Late reply' }] } });
      await claude.stops();
      await claude.notified('command-of-answer');
      await claude.uses();
      expect(claude.own().at(-1)).not.toHaveProperty('causedByTurnId');
    });

    it('forgets the command when somebody interrupts its answer', async () => {
      const claude = await openTerminal();
      await claude.asks('turn-a');
      await claude.starts('command');
      await claude.stops();
      await claude.notified('command');
      await claude.row({ type: 'user', uuid: 'interrupted', message: { role: 'user', content: [{ type: 'text', text: '[Request interrupted by user]' }] } });
      await claude.uses();
      for (const turn of claude.own()) expect(turn).not.toHaveProperty('causedByTurnId');
      expect(claude.released()).toEqual(['command']);
    });
  });

  it.each(['before', 'after', 'no task'] as const)(
    'commits the admitted turn reply before completion (detached notification: %s)',
    async (notificationTiming) => {
      const transcripts = createManualTranscriptFollowFixture();
      const ctx = createPluginContextFixture(createTerminalHostFixture().service, createEventsFixture().service, {
        transcripts: transcripts.service,
      });
      const sessionId = 'detached-task-turn-settlement';
      const operations = createClaudeUnifiedTerminalProviderOperations({
        ctx, directory: '/tmp/claude-project', happierSessionId: sessionId,
        hostPreference: 'zellij', launchEnv: {}, permissionMode: 'default',
      });
      const session = createClaudeNativeSessionRuntimeFromOperations(operations, {
        kind: 'create', sessionId, cwd: '/tmp/claude-project',
      }, { session: { services: {
        activeInput: { bind: () => ({ dispose() {} }) }, models: { bind: () => ({ dispose() {} }) },
      } } } as unknown as AgentSessionRuntimeContext);
      const observed: AgentSessionRuntimeEvent[] = [];
      const subscription = session.watch(event => observed.push(event));
      const providerSessionId = 'claude-provider-session-1';
      const turnId = 'host-review-turn';
      const prompt = 'Review the proposed change';
      const reply = 'The proposed change is ready.';
      const activity = () => observed.filter(event => event.kind === 'runtime-activity-snapshot').at(-1);
      const turnOutput = () => observed.filter(event => event.kind === 'turn-complete' || event.kind === 'transcript-message-committed');
      try {
        await operations.startProviderSession();
        const hook = vi.mocked(ctx.agentRuntime.sessionHooks.startServer).mock.calls[0]?.[0].onSessionHook;
        const observeSourceTranscript = session.observeSourceTranscript;
        if (!hook || !observeSourceTranscript) throw new Error('native transcript transport was not registered');
        await hook(providerSessionId, { hook_event_name: 'SessionStart', session_id: providerSessionId,
          source: 'startup', transcript_path: '/tmp/claude-provider-session-1.jsonl' });
        const emit = async (row: Readonly<Record<string, JsonValue>> & { uuid: string }) => {
          const scopedRow = { ...row, sessionId: providerSessionId };
          await transcripts.emitRow(scopedRow);
          await observeSourceTranscript({ providerSessionId, sourceId: row.uuid, row: scopedRow });
        };
        const detachedTaskIds = ['detached-context', 'detached-review'];
        if (notificationTiming !== 'no task') {
          // Two Agents form an activity Run. Its last notification used to close the foreground turn.
          for (const taskId of detachedTaskIds) {
            const toolUseId = `tool-for-${taskId}`;
            await emit({ type: 'assistant', uuid: toolUseId, message: { role: 'assistant', content: [
              { type: 'tool_use', id: toolUseId, name: 'Agent', input: { description: taskId, run_in_background: true } },
            ] } });
            await emit(claudeAsyncAgentLaunchAck({ taskId, toolUseId, uuid: `ack-${taskId}` }));
          }
          await vi.waitFor(() => expect(activity()).toMatchObject({ activeCount: 2 }));
        }
        const notify = async () => {
          for (const taskId of detachedTaskIds) {
            await emit({
              type: 'user', uuid: `notify-${taskId}`, origin: { kind: 'task-notification' },
              message: { role: 'user', content: `<task-notification><task-id>${taskId}</task-id><status>completed</status></task-notification>` },
            });
          }
        };

        await expect(session.send({ inputIds: ['review-input'], input: { text: prompt },
          delivery: { kind: 'newTurn', turnId } })).resolves.toEqual({ status: 'admitted' });
        await hook(providerSessionId, { hook_event_name: 'UserPromptSubmit', session_id: providerSessionId, prompt });
        expect(observed.filter(event => event.kind === 'input-accepted')).toMatchObject([
          { inputIds: ['review-input'], delivery: { kind: 'newTurn', turnId } },
        ]);

        if (notificationTiming === 'before') {
          await notify();
          expect(turnOutput()).toEqual([]);
          await vi.waitFor(() => expect(activity()).toMatchObject({ activeCount: 0 }));
        }

        await hook(providerSessionId, { hook_event_name: 'Stop', session_id: providerSessionId, last_assistant_message: reply });
        expect(turnOutput()).toEqual([]);
        await emit({ type: 'assistant', uuid: 'review-reply', message: {
          role: 'assistant', content: [{ type: 'text', text: reply }], stop_reason: 'end_turn',
        } });
        if (notificationTiming === 'after') {
          expect(activity()).toMatchObject({ activeCount: 2 });
          await notify();
          await vi.waitFor(() => expect(activity()).toMatchObject({ activeCount: 0 }));
        }
        expect(turnOutput()).toMatchObject([
          { kind: 'transcript-message-committed', turnId, role: 'assistant', text: reply },
          { kind: 'turn-complete', turnId },
        ]);
      } finally {
        subscription.dispose();
        await session.dispose();
      }
    },
  );

  it('preserves queued host custody when a different native prompt runs before injection', async () => {
    const terminalHost = createTerminalHostFixture();
    // The real terminal can remain unready after folder trust, before any queued bytes are written.
    let screen = 'Starting Claude…';
    const captureInputState = vi.fn(async () => ({
      stable: true, currentInput: screen, observedAt: Date.now(),
    }));
    const ctx = createPluginContextFixture({ ...terminalHost.service, captureInputState }, createEventsFixture().service);
    const operations = createClaudeUnifiedTerminalProviderOperations({
      ctx, directory: '/tmp/claude-project', happierSessionId: 'queued-native-overlap',
      hostPreference: 'zellij', launchEnv: {}, permissionMode: 'default',
    });
    const session = createClaudeNativeSessionRuntimeFromOperations(operations, {
      kind: 'create', sessionId: 'queued-native-overlap', cwd: '/tmp/claude-project',
    }, { session: { services: {
      activeInput: { bind: () => ({ dispose() {} }) }, models: { bind: () => ({ dispose() {} }) },
    } } } as unknown as AgentSessionRuntimeContext);
    const observed: AgentSessionRuntimeEvent[] = [];
    const subscription = session.watch(event => observed.push(event));
    try {
      await session.send({ inputIds: ['queued-input'], input: { text: 'queued prompt' },
        delivery: { kind: 'newTurn', turnId: 'queued-host-turn' } });
      expect(terminalHost.service.injectUserPrompt).not.toHaveBeenCalled();
      const hook = vi.mocked(ctx.agentRuntime.sessionHooks.startServer).mock.calls[0]?.[0].onSessionHook;
      if (!hook) throw new Error('native hook transport was not registered');
      const nativeSessionId = 'queued-overlap-provider-session';
      await hook(nativeSessionId, { hook_event_name: 'SessionStart', session_id: nativeSessionId,
        source: 'startup', transcript_path: '/tmp/queued-overlap.jsonl' });
      await hook(nativeSessionId, { hook_event_name: 'UserPromptSubmit', session_id: nativeSessionId,
        prompt: 'different native prompt' });
      screen = IDLE_COMPOSER;
      await hook(nativeSessionId, { hook_event_name: 'Stop', session_id: nativeSessionId });
      await vi.waitFor(() => expect(terminalHost.service.injectUserPrompt).toHaveBeenCalled(), { timeout: 3_000 });
      await hook(nativeSessionId, { hook_event_name: 'UserPromptSubmit', session_id: nativeSessionId,
        prompt: 'queued prompt' });
      await hook(nativeSessionId, { hook_event_name: 'Stop', session_id: nativeSessionId });
      const starts = observed.filter(event => event.kind === 'turn-start');
      expect(starts).toHaveLength(2);
      expect(starts[0]).toMatchObject({ startedBy: 'provider' });
      expect(starts[0]?.turnId).not.toBe('queued-host-turn');
      expect(observed.filter(event => event.kind === 'input-accepted')).toMatchObject([
        { inputIds: ['queued-input'], delivery: { kind: 'newTurn', turnId: 'queued-host-turn' } },
      ]);
      expect(starts[1]).toMatchObject({ startedBy: 'host', turnId: 'queued-host-turn' });
      expect(observed.filter(event => event.kind === 'turn-complete')).toMatchObject([
        { turnId: starts[0]?.turnId }, { turnId: 'queued-host-turn' },
      ]);
    } finally {
      subscription.dispose();
      await session.dispose();
    }
  });

  it('keeps host turn identity through acceptance, completion, follow-up, and cancellation', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const operations = createClaudeUnifiedTerminalProviderOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-host-turns',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    });
    const session = createClaudeNativeSessionRuntimeFromOperations(operations, {
      kind: 'create',
      sessionId: 'happy-host-turns',
      cwd: '/tmp/claude-project',
    }, {
      session: {
        services: {
          activeInput: { bind: () => ({ dispose() {} }) },
          models: { bind: () => ({ dispose() {} }) },
        },
      },
    } as unknown as AgentSessionRuntimeContext);
    const observed: AgentSessionRuntimeEvent[] = [];
    session.watch((event) => observed.push(event));

    try {
      await expect(session.send({
        inputIds: ['input-1'],
        input: { text: 'first prompt' },
        delivery: { kind: 'newTurn', turnId: 'host-turn-1' },
      })).resolves.toEqual({ status: 'admitted' });
      await operations.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'prompt_submitted',
        promptText: 'first prompt',
        observedAtMs: 100,
        source: 'hook',
      });
      await operations.observeTerminalLifecycle({ agentId: 'claude', type: 'completion_candidate' });

      await expect(session.send({
        inputIds: ['input-2'],
        input: { text: 'second prompt' },
        delivery: { kind: 'followUp', turnId: 'host-turn-2' },
      })).resolves.toEqual({ status: 'admitted' });
      await operations.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'prompt_submitted',
        promptText: 'second prompt',
        observedAtMs: 200,
        source: 'hook',
      });

      expect(observed.filter((event) => event.kind === 'input-accepted' || event.kind === 'turn-start'))
        .toEqual([
          expect.objectContaining({ kind: 'input-accepted', delivery: { kind: 'newTurn', turnId: 'host-turn-1' } }),
          expect.objectContaining({ kind: 'turn-start', turnId: 'host-turn-1', startedBy: 'host' }),
          expect.objectContaining({ kind: 'input-accepted', delivery: { kind: 'followUp', turnId: 'host-turn-2' } }),
          expect.objectContaining({ kind: 'turn-start', turnId: 'host-turn-2', startedBy: 'host' }),
        ]);
      await expect(session.cancel({ turnId: 'host-turn-2' })).resolves.toEqual({
        status: 'requested',
        turnId: 'host-turn-2',
      });
      expect(terminalHost.service.interruptTurn).toHaveBeenCalledOnce();
    } finally {
      await session.dispose();
    }
  });

  it.each(['', 'Private reasoning'])('keeps a split native thinking block pending until its final text arrives (thinking=%j)', async (thinking) => {
    const terminalHost = createTerminalHostFixture();
    const transcripts = createManualTranscriptFollowFixture();
    const ctx = createPluginContextFixture(terminalHost.service, createEventsFixture().service, {
      transcripts: transcripts.service,
    });
    const operations = createClaudeUnifiedTerminalProviderOperations({
      ctx, directory: '/tmp/claude-project', happierSessionId: 'split-native-result',
      hostPreference: 'zellij', launchEnv: {}, permissionMode: 'default',
    });
    const session = createClaudeNativeSessionRuntimeFromOperations(operations, {
      kind: 'create', sessionId: 'split-native-result', cwd: '/tmp/claude-project',
    }, { session: { services: {
      activeInput: { bind: () => ({ dispose() {} }) }, models: { bind: () => ({ dispose() {} }) },
    } } } as unknown as AgentSessionRuntimeContext);
    const observed: AgentSessionRuntimeEvent[] = [];
    session.watch(event => observed.push(event));
    const providerSessionId = 'claude-provider-session-1';
    const finalText = 'QA-FIN41E BACKGROUND DONE. No tools or files.';
    // R41e native JSONL lines 20/21: one message id, separate thinking/text records,
    // each already carrying end_turn. The first record is not the complete reply.
    const thinkingRow = {
      type: 'assistant', uuid: 'split-thinking', sessionId: providerSessionId,
      timestamp: '2026-10-16T01:10:14.132Z',
      message: { id: 'split-message', role: 'assistant', stop_reason: 'end_turn',
        content: [{ type: 'thinking', thinking, signature: 'native-signature' }] },
    };
    const finalRow = {
      type: 'assistant', uuid: 'split-final-text', parentUuid: thinkingRow.uuid, sessionId: providerSessionId,
      timestamp: '2026-10-16T01:10:14.202Z',
      message: { id: thinkingRow.message.id, role: 'assistant', stop_reason: 'end_turn',
        content: [{ type: 'text', text: finalText }] },
    };
    try {
      await session.send({ inputIds: ['background-input'], input: { text: 'Return the background result' },
        delivery: { kind: 'newTurn', turnId: 'background-turn' } });
      const hook = vi.mocked(ctx.agentRuntime.sessionHooks.startServer).mock.calls[0]?.[0].onSessionHook;
      if (!hook || !session.observeSourceTranscript) throw new Error('native transcript transport was not registered');
      await hook(providerSessionId, { hook_event_name: 'SessionStart', session_id: providerSessionId,
        source: 'startup', transcript_path: '/tmp/claude-provider-session-1.jsonl' });
      await hook(providerSessionId, { hook_event_name: 'UserPromptSubmit', session_id: providerSessionId,
        prompt: 'Return the background result' });
      for (const row of [thinkingRow, finalRow]) {
        await transcripts.emitRow(row);
        await session.observeSourceTranscript({ providerSessionId, sourceId: `source:${row.uuid}`, row });
        if (row === thinkingRow) {
          expect(observed.filter(event => event.kind === 'turn-complete')).toEqual([]);
          expect(operations.isTurnInFlight()).toBe(true);
        }
      }
      expect(observed.filter(event => event.kind === 'turn-complete')).toEqual([
        expect.objectContaining({ turnId: 'background-turn' }),
      ]);
      expect(ctx.agentRuntime.sessionHooks.publishProviderTranscript).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'assistant_stop', providerPayload: finalRow }),
      );
    } finally {
      await session.dispose();
    }
  });

  it('settles a native steer once from exact transcript consumption, not a submit hook', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const transcripts = createManualTranscriptFollowFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    vi.mocked(ctx.agentRuntime.transcripts.fileFollow.follow)
      .mockImplementation(transcripts.service.fileFollow.follow);
    const operations = createClaudeUnifiedTerminalProviderOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-steer-settlement',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    });
    const session = createClaudeNativeSessionRuntimeFromOperations(operations, {
      kind: 'create',
      sessionId: 'happy-steer-settlement',
      cwd: '/tmp/claude-project',
    }, {
      session: {
        services: {
          activeInput: { bind: () => ({ dispose() {} }) },
          models: { bind: () => ({ dispose() {} }) },
        },
      },
    } as unknown as AgentSessionRuntimeContext);
    const observed: AgentSessionRuntimeEvent[] = [];
    session.watch((event) => observed.push(event));

    try {
      await session.send({
        inputIds: ['input-1'],
        input: { text: 'start' },
        delivery: { kind: 'newTurn', turnId: 'host-turn-1' },
      });
      const hookRequest = vi.mocked(ctx.agentRuntime.sessionHooks.startServer).mock.calls[0]?.[0];
      if (!hookRequest?.onSessionHook) throw new Error('session hook server was not started');
      await hookRequest.onSessionHook('claude-provider-session-1', {
        hook_event_name: 'SessionStart',
        session_id: 'claude-provider-session-1',
        source: 'startup',
        transcript_path: '/tmp/claude-provider-session-1.jsonl',
      });
      await operations.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'prompt_submitted',
        promptText: 'start',
        observedAtMs: 100,
        source: 'hook',
      });
      let steerSettled = false;
      const steer = session.send({
        inputIds: ['steer-1'],
        input: { text: 'steer now' },
        delivery: { kind: 'steer', turnId: 'host-turn-1' },
      }).then((result) => {
        steerSettled = true;
        return result;
      });
      await vi.waitFor(() => expect(terminalHost.service.injectUserPrompt).toHaveBeenCalledTimes(2));
      await operations.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'prompt_submitted',
        promptText: 'steer now',
        observedAtMs: 200,
        source: 'hook',
      });
      expect(steerSettled).toBe(false);

      const enqueuedAt = new Date(Date.now() + 1_000).toISOString();
      const enqueue = {
        type: 'queue-operation', operation: 'enqueue', sessionId: 'claude-provider-session-1',
        content: 'steer now', timestamp: enqueuedAt,
      } as const;
      const remove = {
        type: 'queue-operation', operation: 'remove', sessionId: 'claude-provider-session-1',
        content: 'steer now', timestamp: new Date(Date.parse(enqueuedAt) + 1_000).toISOString(),
      } as const;
      await transcripts.emitRow(enqueue);
      await transcripts.emitRow(remove);
      expect(steerSettled).toBe(false);
      const consumption = {
        type: 'attachment', uuid: 'native-steer-consumed-1', parentUuid: 'native-steer-parent-1',
        isSidechain: false, sessionId: 'claude-provider-session-1', timestamp: enqueuedAt,
        attachment: {
          type: 'queued_command', prompt: 'steer now', commandMode: 'prompt',
          origin: { kind: 'human' }, timestamp: enqueuedAt,
        },
      } as const;
      await transcripts.emitRow(consumption);
      await transcripts.emitRow(consumption);
      expect(steerSettled).toBe(false);

      // Raw file following is not custody. The host delivers these rows through this
      // public source observer only after prior transcript output has durable custody.
      const observeSourceTranscript = session.observeSourceTranscript;
      if (!observeSourceTranscript) throw new Error('native source transcript observer was not bound');
      await observeSourceTranscript({
        providerSessionId: 'claude-provider-session-1', sourceId: 'steer-enqueue-1', row: enqueue,
      });
      await observeSourceTranscript({
        providerSessionId: 'claude-provider-session-1', sourceId: 'steer-remove-1', row: remove,
      });
      expect(steerSettled).toBe(false);
      await observeSourceTranscript({
        providerSessionId: 'claude-provider-session-1', sourceId: 'native-steer-consumed-1', row: consumption,
      });
      await observeSourceTranscript({
        providerSessionId: 'claude-provider-session-1', sourceId: 'native-steer-consumed-1', row: consumption,
      });

      await vi.waitFor(() => expect(steerSettled).toBe(true), { timeout: 250 });
      await expect(steer).resolves.toEqual({ status: 'admitted' });
      expect(observed.filter((event) => event.kind === 'input-accepted'
        && event.inputIds.includes('steer-1'))).toEqual([
        expect.objectContaining({ inputIds: ['steer-1'], delivery: { kind: 'steer', turnId: 'host-turn-1' } }),
      ]);
    } finally {
      await session.dispose();
    }
  });

  function hasSplitFlagValue(args: readonly string[], flag: string, value: string): boolean {
    return args.some((arg, index) => arg === flag && args[index + 1] === value);
  }

  it.each([
    { label: 'nonempty', advertised: ['/Review'], commands: [{ name: 'review' }] },
    { label: 'empty', advertised: [], commands: [] },
  ])('publishes the $label terminal native command catalog and empty settings-source selection', async ({ advertised, commands }) => {
    const terminalHost = createTerminalHostFixture();
    const transcripts = createManualTranscriptFollowFixture();
    const ctx = createPluginContextFixture(terminalHost.service, createEventsFixture().service, { transcripts: transcripts.service });
    const operations = createClaudeUnifiedTerminalProviderOperations({
      ctx, directory: '/tmp/claude-project', happierSessionId: 'terminal-native-catalog',
      hostPreference: 'zellij', launchEnv: {}, permissionMode: 'default', settingSources: [],
      knownProviderSession: { providerSessionId: 'terminal-native', transcriptPath: '/tmp/terminal-native.jsonl' },
    });
    const events: ClaudeProviderEvent[] = [];
    const unsubscribe = operations.subscribeProviderEvents((event) => events.push(event));
    try {
      await operations.startProviderSession();
      await transcripts.emitRow({ type: 'system', subtype: 'init', uuid: 'native-init', sessionId: 'terminal-native', slash_commands: advertised });
      expect(events).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'available-commands', commands })]));
      expect((terminalHost.service.createOrAttachHost as ReturnType<typeof vi.fn>).mock.calls[0]?.[0].launch.args).toEqual(expect.arrayContaining(['--setting-sources', '']));
    } finally {
      unsubscribe();
      await operations.disposeProviderSession();
    }
  });

  it('attributes sidechain paid usage to its observed model and preserves a failed whole-call summary', async () => {
    const transcripts = createManualTranscriptFollowFixture();
    const ctx = createPluginContextFixture(createTerminalHostFixture().service, createEventsFixture().service, { transcripts: transcripts.service });
    const operations = createClaudeUnifiedTerminalProviderOperations({ ctx, directory: '/tmp/claude-project', happierSessionId: 'happy-sidechain-usage',
      hostPreference: 'zellij', launchEnv: {}, permissionMode: 'default', initialModelId: 'claude-haiku-4-5',
      knownProviderSession: { providerSessionId: 'native-session', transcriptPath: '/tmp/claude-sidechain-usage.jsonl' } });
    const observations: Array<Readonly<{ source: string; modelId: string | null }>> = [];
    const effectiveModels: string[] = [];
    operations.subscribeUsageObservation(observation => {
      if (observation.source !== 'claude-statusline-context') observations.push(observation);
    });
    operations.subscribeEffectiveModel(evidence => effectiveModels.push(evidence.modelId));
    try {
      await operations.startProviderSession();
      operations.beginProviderTurn('host-paid-turn');
      await transcripts.emitRow({ type: 'assistant', uuid: 'main-record', sessionId: 'native-session',
        message: { id: 'main-request', model: 'claude-sonnet-4-6', usage: { input_tokens: 10, output_tokens: 2 } } });
      await transcripts.emitRow({ type: 'assistant', uuid: 'child-record', sessionId: 'native-session', isSidechain: true, parent_tool_use_id: 'task-tool',
        message: { id: 'child-request', model: 'claude-haiku-4-5', usage: { input_tokens: 20, output_tokens: 3 } } });
      await transcripts.emitRow({ type: 'assistant', uuid: 'unknown-child-record', sessionId: 'native-session', isSidechain: true, parent_tool_use_id: 'task-tool',
        message: { id: 'unknown-child-request', usage: { input_tokens: 5, output_tokens: 1 } } });
      await transcripts.emitRow({ type: 'result', subtype: 'error_max_turns', uuid: 'failed-summary', session_id: 'native-session', total_cost_usd: 0.2,
        usage: { input_tokens: 1, iterations: [{ type: 'message', input_tokens: 10, output_tokens: 2 }] }, modelUsage: {
          'claude-sonnet-4-6': { inputTokens: 10, outputTokens: 2, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, contextWindow: 200_000 },
          'claude-haiku-4-5': { inputTokens: 20, outputTokens: 3, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, contextWindow: 100_000 },
        } });
      expect(observations).toEqual([
        expect.objectContaining({ nativeRecordId: 'main-record', modelId: 'claude-sonnet-4-6', turnId: 'host-paid-turn' }),
        expect.objectContaining({ nativeRecordId: 'child-record', inferenceId: 'child-request', modelId: 'claude-haiku-4-5',
          tokens: expect.objectContaining({ input: 20, output: 3, total: null }) }),
        expect.objectContaining({ nativeRecordId: 'unknown-child-record', modelId: null }),
        expect.objectContaining({ source: 'claude-sdk-result', nativeRecordId: 'failed-summary', modelId: null, tokens: expect.objectContaining({ total: 35 }),
          cost: expect.objectContaining({ reportedUsd: 0.2, costSource: 'provider_reported_api_equivalent' }),
          contextWindowTokens: null, contextSnapshot: expect.objectContaining({ modelId: null, windowTokens: null }) }),
      ]);
      // Sidechain rows have no proven foreground-turn ownership; whole-Session
      // summaries cannot allocate their residual cost to the current turn.
      for (const observation of observations.slice(1)) expect(observation).not.toHaveProperty('turnId');
      expect(effectiveModels).not.toContain('claude-haiku-4-5');
    } finally { await operations.disposeProviderSession(); }
  });

  it('keeps Provider-bound terminal usage cost unavailable without billing provenance', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const transcripts = createManualTranscriptFollowFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service, {
      transcripts: transcripts.service,
    });
    const operations = createClaudeUnifiedTerminalProviderOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-provider-terminal-usage',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
      providerModel: {
        id: 'deepseek-ai/DeepSeek-V3.1',
        name: 'DeepSeek V3.1',
        capabilities: { reasoningControls: 'unknown' },
      },
      initialModelId: 'deepseek-ai/DeepSeek-V3.1',
      knownProviderSession: {
        providerSessionId: 'provider-session-usage',
        transcriptPath: '/tmp/claude-provider-session-usage.jsonl',
      },
    });
    const observations: Array<{
      source: string;
      cost: Readonly<Record<string, unknown>> | null;
    }> = [];
    operations.subscribeUsageObservation(observation => {
      if (observation.source !== 'claude-statusline-context') observations.push(observation);
    });

    try {
      await operations.startProviderSession();
      await transcripts.emitRow({
        type: 'assistant',
        uuid: 'assistant-provider-usage',
        sessionId: 'provider-session-usage',
        message: {
          id: 'shared-provider-request',
          model: 'deepseek-ai/DeepSeek-V3.1',
          usage: {
            input_tokens: 100,
            output_tokens: 20,
          },
        },
      });
      await transcripts.emitRow({
        type: 'assistant', uuid: 'assistant-provider-usage-sibling', sessionId: 'provider-session-usage',
        message: { id: 'shared-provider-request', model: 'deepseek-ai/DeepSeek-V3.1',
          usage: { input_tokens: 100, output_tokens: 20 } },
      });
      await transcripts.emitRow({
        type: 'result',
        subtype: 'success',
        uuid: 'result-provider-usage',
        session_id: 'provider-session-usage',
        total_cost_usd: 0.25,
        usage: {
          input_tokens: 100,
          output_tokens: 20,
        },
        modelUsage: {
          'deepseek-ai/DeepSeek-V3.1': { inputTokens: 100, outputTokens: 20, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, contextWindow: 128_000 },
        },
      });

      expect(observations).toEqual([
        expect.objectContaining({
          source: 'claude-assistant-usage',
          nativeRecordId: 'assistant-provider-usage',
          inferenceId: 'shared-provider-request',
          nativeSessionId: 'provider-session-usage',
          cost: null,
        }),
        expect.objectContaining({
          source: 'claude-assistant-usage',
          nativeRecordId: 'assistant-provider-usage-sibling',
          inferenceId: 'shared-provider-request',
          cost: null,
        }),
        expect.objectContaining({
          source: 'claude-sdk-result',
          nativeRecordId: 'result-provider-usage',
          nativeSessionId: 'provider-session-usage',
          cost: null,
        }),
      ]);
    } finally {
      await operations.disposeProviderSession();
    }
  });

  it('rejects a model-only Provider descriptor change before a stale effort can reach terminal launch', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const currentBinding = {
      connectionId: ProviderConnectionIdSchema.parse('pc_deepseek'),
      model: {
        id: 'deepseek-ai/DeepSeek-V3.1',
        name: 'DeepSeek V3.1',
        capabilities: { reasoningControls: 'supported' as const },
        modelOptions: [{
          id: 'reasoning_effort',
          name: 'Reasoning',
          type: 'select',
          currentValue: 'high',
          options: [
            { value: 'high', name: 'High' },
            { value: 'xhigh', name: 'XHigh' },
          ],
        }],
      },
      materialization: { v: 1 as const, kind: 'spawnEnv' as const },
    };
    const operations = createClaudeUnifiedTerminalProviderOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-provider-terminal-reasoning-switch',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
      providerModel: currentBinding.model,
      initialModelId: currentBinding.model.id,
      initialEffort: 'xhigh',
    });
    const nextBinding = {
      ...currentBinding,
      model: {
        id: 'deepseek-ai/DeepSeek-V3.2',
        name: 'DeepSeek V3.2',
        capabilities: { reasoningControls: 'supported' as const },
        modelOptions: [{
          id: 'reasoning_effort',
          name: 'Reasoning',
          type: 'select',
          currentValue: 'high',
          options: [{ value: 'high', name: 'High' }],
        }],
      },
    };
    const baseConfiguration = {
      mode: { value: null, updatedAtMs: 1 },
      model: { value: currentBinding.model.id, updatedAtMs: 1 },
      permissionIntent: { value: 'default' as const, updatedAtMs: 1 },
      options: {
        reasoning_effort: { value: 'xhigh', updatedAtMs: 1 },
      },
    };
    const session = createClaudeNativeSessionRuntimeFromOperations(operations, {
      kind: 'create',
      sessionId: 'happy-provider-terminal-reasoning-switch',
      cwd: '/tmp/claude-project',
      configuration: baseConfiguration,
      providerBinding: currentBinding,
    }, {
      session: {
        services: {
          activeInput: { bind: () => ({ dispose() {} }) },
          models: { bind: () => ({ dispose() {} }) },
        },
      },
    } as unknown as AgentSessionRuntimeContext);

    try {
      await expect(session.updateConfiguration?.({
        ...baseConfiguration,
        model: { value: nextBinding.model.id, updatedAtMs: 2 },
        providerBinding: nextBinding,
      })).resolves.toMatchObject({ status: 'unsupported' });
      expect(terminalHost.service.createOrAttachHost).not.toHaveBeenCalled();
    } finally {
      await session.dispose();
    }
  });

  it('reports a typed applied outcome before launch and a non-applied outcome once the terminal is running', async () => {
    // gap 27: the unified terminal can only fold model/effort into launch args before the Claude
    // TUI starts. Before launch it APPLIES (captured into launch args); after the host handle
    // exists it cannot live-apply (TUI control is gated off) and must report a non-applied outcome
    // so the host keeps the override pending instead of marking it applied forever.
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-1',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    })).operations;

    try {
      const preLaunch = await runtime.updateSessionRuntimeConfig({
        configOption: { id: 'reasoning_effort', value: 'high' },
      });
      expect(preLaunch).toEqual(expect.objectContaining({ status: 'applied' }));

      await runtime.startProviderSession();

      const afterLaunch = await runtime.updateSessionRuntimeConfig({
        configOption: { id: 'reasoning_effort', value: 'medium' },
      });
      expect(afterLaunch).toBeTruthy();
      expect((afterLaunch as { status: string }).status).not.toBe('applied');
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it.each([
    { initialUltracode: false, deferredEffort: false },
    { initialUltracode: true, deferredEffort: false },
    { initialUltracode: true, deferredEffort: true },
  ])('restores the selected regular effort when disabling ultracode after resume (launch ultracode=$initialUltracode, deferred effort=$deferredEffort)', async ({ initialUltracode, deferredEffort }) => {
    const configDir = await mkdtemp(join(tmpdir(), 'claude-resume-effort-'));
    const idle = ['╭─────╮', '│ >   │', '╰─────╯', '  ? for shortcuts'].join('\n');
    const confirmation = ['Set reasoning effort to medium', idle].join('\n');
    const generating = ['● working', '✶ Forging… (10s · esc to interrupt)', '  ⏸ manual'].join('\n');
    const controlPort = createFakeControlPort({ captures: [
      ...(deferredEffort ? [generating, generating] : []), idle, idle, confirmation,
    ] });
    const terminalHost = createTerminalHostFixture();
    terminalHost.service.controlPort = vi.fn(async () => controlPort);
    const ctx = createPluginContextFixture(terminalHost.service, createEventsFixture().service, {
      enabledFeatures: [CLAUDE_UNIFIED_TUI_RUNTIME_CONTROL_FEATURE_ID],
      publishSessionEvent: vi.fn(async () => ({ status: 'custodied' as const })),
    });
    const operations = createClaudeUnifiedTerminalProviderOperations({
      ctx, directory: '/tmp/claude-project', happierSessionId: 'terminal-resume-effort', hostPreference: 'zellij',
      launchEnv: { CLAUDE_CONFIG_DIR: configDir }, permissionMode: 'default', initialModelId: 'claude-opus-5-5',
      initialEffort: deferredEffort ? 'high' : 'medium', initialUltracode,
      knownProviderSession: { providerSessionId: 'native-resume-effort', transcriptPath: '/tmp/native-resume-effort.jsonl' },
      launchIntent: { kind: 'resume_native', providerSessionId: 'native-resume-effort' },
      tuiControl: { timings: { commandSettleMs: 0, verifyPollTimeoutMs: 0 } },
    });
    try {
      await operations.startProviderSession();
      if (deferredEffort) {
        await expect(operations.updateProviderConfiguration({ configOption: { id: 'reasoning_effort', value: 'medium' } }))
          .resolves.toMatchObject({ status: 'applied', timing: 'next_idle' });
        expect(controlPort.sentLiteral).toEqual([]);
      }
      await expect(operations.updateProviderConfiguration({ configOption: { id: 'ultracode', value: false } }))
        .resolves.toMatchObject({ status: 'applied' });
      expect(controlPort.sentLiteral).toEqual(['/effort medium']);
      const sends = controlPort.sentLiteral.length;
      await operations.updateProviderConfiguration({ configOption: { id: 'ultracode', value: false } });
      expect(controlPort.sentLiteral).toHaveLength(sends);
    } finally {
      await operations.disposeProviderSession();
      await rm(configDir, { recursive: true, force: true });
    }
  });

  it('refines verified terminal effort only after an actual model observation', async () => {
    const configDir = await mkdtemp(join(tmpdir(), 'claude-effort-proof-'));
    const idle = ['╭─────╮', '│ >   │', '╰─────╯', '  ? for shortcuts'].join('\n');
    const confirmation = (effort: string) => [`Set reasoning effort to ${effort}`, '╭─────╮', '│ >   │', '╰─────╯'].join('\n');
    const controlPort = createFakeControlPort({ captures: [idle, idle, confirmation('high'), idle, idle, confirmation('medium')] });
    const terminalHost = createTerminalHostFixture();
    terminalHost.service.controlPort = vi.fn(async () => controlPort);
    const transcripts = createManualTranscriptFollowFixture();
    const ctx = createPluginContextFixture(terminalHost.service, createEventsFixture().service, {
      transcripts: transcripts.service, enabledFeatures: [CLAUDE_UNIFIED_TUI_RUNTIME_CONTROL_FEATURE_ID],
      publishSessionEvent: vi.fn(async () => ({ status: 'custodied' as const })),
    });
    const operations = createClaudeUnifiedTerminalProviderOperations({
      ctx, directory: '/tmp/claude-project', happierSessionId: 'terminal-effort-proof', hostPreference: 'zellij',
      launchEnv: { CLAUDE_CONFIG_DIR: configDir }, permissionMode: 'default', initialModelId: 'sonnet',
      knownProviderSession: { providerSessionId: 'native-effort-proof', transcriptPath: '/tmp/native-effort-proof.jsonl' },
      tuiControl: { timings: { commandSettleMs: 0 } },
    });
    const observedModels: unknown[] = [];
    operations.subscribeEffectiveModel(evidence => observedModels.push(evidence));
    try {
      await operations.startProviderSession();
      await expect(operations.updateProviderConfiguration({ configOption: { id: 'reasoning_effort', value: 'high' } }))
        .resolves.toMatchObject({ status: 'applied' });
      expect(observedModels).toEqual([]);
      await transcripts.emitRow({ type: 'assistant', uuid: 'actual-main', session_id: 'native-effort-proof',
        message: { model: 'claude-sonnet-4-6', content: [{ type: 'text', text: 'ready' }] } });
      await expect(operations.updateProviderConfiguration({ configOption: { id: 'reasoning_effort', value: 'medium' } }))
        .resolves.toMatchObject({ status: 'applied' });
      expect(observedModels.at(-1)).toMatchObject({ modelId: 'claude-sonnet-4-6', reasoningEffort: 'medium' });
    } finally {
      await operations.disposeProviderSession();
      await rm(configDir, { recursive: true, force: true });
    }
  });

  it('checks terminal host liveness at runtime action boundaries, not as an idle heartbeat', async () => {
    vi.useFakeTimers();
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-1',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    })).operations;

    try {
      await runtime.startProviderSession();
      expect(terminalHost.service.evaluateLiveness).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(60_000);
      expect(terminalHost.service.evaluateLiveness).toHaveBeenCalledTimes(1);

      runtime.beginTurnLifecycle();
      await runtime.sendTurnPrompt('hello claude');
      expect(terminalHost.service.evaluateLiveness).toHaveBeenCalledTimes(2);
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });;

  it('applies pre-launch runtime config to the first Claude terminal launch', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-1',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'safe-yolo',
    })).operations;

    try {
      await runtime.updateSessionRuntimeConfig({ modelId: 'claude-opus-4-8' });
      await runtime.updateSessionRuntimeConfig({ configOption: { id: 'reasoning_effort', value: 'xhigh' } });
      await runtime.startProviderSession();

      expect(terminalHost.service.createOrAttachHost).toHaveBeenCalledWith(expect.objectContaining({
        launch: expect.objectContaining({
          args: expect.arrayContaining([
            '--model',
            'claude-opus-4-8',
            '--effort',
            'xhigh',
            '--permission-mode',
            'auto',
          ]),
        }),
      }));
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it.each([
    { label: 'create', launchIntent: { kind: 'new_session' as const } },
    {
      label: 'resume',
      launchIntent: { kind: 'resume_native' as const, providerSessionId: 'provider-session-resume' },
    },
  ])('omits unsupported effort controls from the first Claude terminal launch for $label', async ({ launchIntent }) => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-no-effort',
      hostPreference: 'zellij',
      launchEnv: {},
      supportsEffort: false,
      initialModelId: 'claude-opus-4-8',
      initialEffort: 'xhigh',
      initialUltracode: true,
      permissionMode: 'default',
      launchIntent,
    })).operations;

    try {
      await expect(runtime.updateSessionRuntimeConfig({
        configOption: { id: 'reasoning_effort', value: 'xhigh' },
      })).resolves.toMatchObject({ status: 'unsupported' });
      await runtime.startProviderSession();

      const launch = terminalHost.service.createOrAttachHost.mock.calls[0]?.[0].launch;
      expect(launch.args).not.toContain('--effort');
      expect(launch.args.join(' ')).not.toContain('ultracode');
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it.each([
    { launchIntent: { kind: 'new_session' as const }, supported: true },
    { launchIntent: { kind: 'resume_native' as const, providerSessionId: 'snapshot-resume' }, supported: true },
    { launchIntent: { kind: 'resume_native' as const, providerSessionId: 'snapshot-legacy' }, supported: false },
  ])('disables prompt snapshots only on supported terminal launches ($supported, $launchIntent.kind)', async ({ launchIntent, supported }) => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx, directory: '/tmp/claude-project', happierSessionId: 'snapshot-session',
      hostPreference: 'zellij', launchEnv: {}, permissionMode: 'default',
      supportsSystemPromptSnapshotOff: supported, launchIntent,
    })).operations;
    try {
      await runtime.startProviderSession();
      const args = readLaunchArgs(terminalHost);
      expect(hasSplitFlagValue(args, '--system-prompt-snapshot', 'off')).toBe(supported);
      if (!supported) expect(args).not.toContain('--system-prompt-snapshot');
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it.each([
    { permissionMode: 'default', nativeMode: null },
    { permissionMode: 'safe-yolo', nativeMode: 'auto' },
    { permissionMode: 'plan', nativeMode: 'plan' },
  ])('launches $permissionMode without enabling or acknowledging native bypass permissions', async ({ permissionMode, nativeMode }) => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-default-yolo-allow',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode,
    })).operations;

    try {
      await runtime.startProviderSession();

      const launchArgs = readLaunchArgs(terminalHost);
      expect(launchArgs).not.toContain('--allow-dangerously-skip-permissions');
      expect(launchArgs).not.toContain('--dangerously-skip-permissions');
      if (nativeMode === null) expect(launchArgs).not.toContain('--permission-mode');
      else expect(hasSplitFlagValue(launchArgs, '--permission-mode', nativeMode)).toBe(true);
      expect(hasSplitFlagValue(launchArgs, '--permission-mode', 'bypassPermissions')).toBe(false);
      expect(readLaunchSettings(launchArgs)).not.toHaveProperty('skipDangerousModePermissionPrompt');
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it.each(['yolo', 'bypassPermissions'])('launches explicit %s sessions with the allow flag and bypass permissions', async (permissionMode) => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-yolo-allow',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode,
    })).operations;

    try {
      await runtime.startProviderSession();

      const launchArgs = readLaunchArgs(terminalHost);
      expect(countArg(launchArgs, '--allow-dangerously-skip-permissions')).toBe(1);
      expect(hasSplitFlagValue(launchArgs, '--permission-mode', 'bypassPermissions')).toBe(true);
      expect(countArg(launchArgs, '--settings')).toBe(1);
      expect(readLaunchSettings(launchArgs)).toMatchObject({
        skipDangerousModePermissionPrompt: true,
      });
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('launches in plan when a pre-launch modeId=plan toggle arrives, winning over safe-yolo', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-plan',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'safe-yolo',
    })).operations;

    try {
      // A plan toggle delivered before launch must win over the raw permission mode so the TUI
      // launches in plan rather than safe-yolo→auto (the dropped-plan bug).
      await runtime.updateSessionRuntimeConfig({ modeId: 'plan' });
      await runtime.startProviderSession();

      const launchArgs = (terminalHost.service.createOrAttachHost as ReturnType<typeof vi.fn>)
        .mock.calls[0]?.[0]?.launch?.args as string[];
      expect(launchArgs).toEqual(expect.arrayContaining(['--permission-mode', 'plan']));
      expect(launchArgs).not.toContain('auto');
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('accepts the legacy `effort` config-option id as an alias for reasoning_effort', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-1',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    })).operations;

    try {
      await runtime.updateSessionRuntimeConfig({ modelId: 'claude-opus-4-8' });
      // Legacy alias: real UI/provider metadata uses `reasoning_effort`, but persisted/older
      // sessions may still carry the bare `effort` id. It must still reach --effort (using a
      // non-default level so it is not suppressed as already-effective).
      await runtime.updateSessionRuntimeConfig({ configOption: { id: 'effort', value: 'xhigh' } });
      await runtime.startProviderSession();

      expect(terminalHost.service.createOrAttachHost).toHaveBeenCalledWith(expect.objectContaining({
        launch: expect.objectContaining({
          args: expect.arrayContaining(['--effort', 'xhigh']),
        }),
      }));
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('merges ultracode into a single --settings launch overlay for xhigh-capable models', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-1',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    })).operations;

    try {
      await runtime.updateSessionRuntimeConfig({ modelId: 'claude-opus-4-8' });
      const outcome = await runtime.updateSessionRuntimeConfig({
        configOption: { id: 'ultracode', value: 'true' },
      });
      expect(outcome).toEqual(expect.objectContaining({ status: 'applied' }));
      await runtime.startProviderSession();

      const launchArgs = (terminalHost.service.createOrAttachHost as ReturnType<typeof vi.fn>)
        .mock.calls[0]?.[0]?.launch?.args as string[];
      expect(launchArgs.filter((arg) => arg === '--settings')).toHaveLength(1);
      expect(readLaunchSettings(launchArgs)).toMatchObject({
        ultracode: true,
      });
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  describe('statusline forwarder overlay (statusline dev port, S6)', () => {
    function createStatuslineSessionHooksFixture(params?: Readonly<{
      sessionHookSecretFile?: string | null;
      statuslineForwarderScript?: string | null;
    }>) {
      const startServerOptions: Array<Record<string, unknown>> = [];
      const secretFile = params?.sessionHookSecretFile === null
        ? undefined
        : params?.sessionHookSecretFile ?? '/tmp/hook-secrets/claude-1/session.secret';
      const statuslineScript = params?.statuslineForwarderScript === null
        ? undefined
        : params?.statuslineForwarderScript ?? '/app/scripts/statusline_forwarder.cjs';
      return {
        startServerOptions,
        service: {
          ...createSessionHooksFixture().service,
          startServer: vi.fn(async (options: Record<string, unknown>) => {
            startServerOptions.push(options);
            return {
              port: 43123,
              ...(secretFile ? { sessionHookSecretFile: secretFile } : {}),
              stop: vi.fn(),
              dispose: vi.fn(async () => undefined),
            };
          }),
          resolveForwarderAssets: vi.fn(async () => ({
            nodeExecutable: '/managed/bin/node',
            sessionForwarderScript: '/app/scripts/session_hook_forwarder.cjs',
            permissionForwarderScript: '/app/scripts/permission_hook_forwarder.cjs',
            ...(statuslineScript ? { statuslineForwarderScript: statuslineScript } : {}),
          })),
          createPluginDir: vi.fn(async () => '/tmp/happier-claude-hook-plugin'),
          disposePluginDir: vi.fn(async () => undefined),
          publishProviderTranscript: vi.fn(async () => undefined),
        },
      };
    }

    async function createConfigDirWithStatusline(): Promise<string> {
      const { mkdtemp, writeFile } = await import('node:fs/promises');
      const { tmpdir } = await import('node:os');
      const { join } = await import('node:path');
      const dir = await mkdtemp(join(tmpdir(), 'claude-statusline-config-'));
      await writeFile(join(dir, 'settings.json'), JSON.stringify({
        statusLine: { type: 'command', command: 'my-status --fancy', padding: 4 },
      }), 'utf8');
      return dir;
    }

    it.each([
      { version: '2.1.72', timing: 'next_idle' },
      { version: 'unknown', timing: 'next_idle' },
      { version: '2.1.339', timing: 'current_window' },
    ])('uses the attached Claude version $version for changes during an active response', async ({ version, timing }) => {
      const sessionHooks = createStatuslineSessionHooksFixture();
      const terminalHost = createTerminalHostFixture();
      const active = ['╭─────╮', '│ >   │', '╰─────╯', '  ? for shortcuts', '● working',
        '✶ Forging… (10s · esc to interrupt)'].join('\n');
      const port = createFakeControlPort({ captures: [active] });
      const captureScreen = port.captureScreen;
      const controlPort = {
        ...port,
        async captureScreen() {
          const capture = await captureScreen();
          if (capture.status !== 'captured') return capture;
          const entered = port.sentLiteral.includes('/model haiku');
          const submitted = port.sentKeys.includes('Enter');
          const text = entered ? active.replace('│ >   │', '│ > /model haiku │') : active;
          return {
            ...capture,
            capture: {
              ...capture.capture,
              text: submitted ? `Set model to Haiku 5.5 and saved as your default for new sessions\n${active}` : text,
              cursor: { x: entered && !submitted ? 16 : 4, y: submitted ? 2 : 1 },
            },
          };
        },
      };
      terminalHost.service.controlPort = vi.fn(async () => controlPort);
      const configDir = await createConfigDirWithStatusline();
      const runtime = createClaudeUnifiedTerminalProviderOperations({
        ctx: createPluginContextFixture(terminalHost.service, createEventsFixture().service, {
          sessionHooks: sessionHooks.service, enabledFeatures: [CLAUDE_UNIFIED_TUI_RUNTIME_CONTROL_FEATURE_ID],
        }),
        directory: '/tmp/claude-project', happierSessionId: 'running-claude-version', hostPreference: 'zellij',
        launchEnv: { CLAUDE_CONFIG_DIR: configDir }, permissionMode: 'default', initialModelId: 'sonnet',
        knownProviderSession: { providerSessionId: 'attached-claude', transcriptPath: '/tmp/attached-claude.jsonl' },
        tuiControl: { timings: { commandSettleMs: 0 } },
      });

      try {
        await runtime.startProviderSession();
        const { onStatuslineUpdate } = sessionHooks.startServerOptions[0] as {
          onStatuslineUpdate: (data: Record<string, unknown>) => void | Promise<void>;
        };
        await onStatuslineUpdate({ session_id: 'different-claude', version: '2.1.339' });
        await expect(runtime.updateProviderConfiguration({ modelId: 'haiku' }))
          .resolves.toMatchObject({ status: 'applied', timing: 'next_idle' });
        expect(port.sentLiteral).toEqual([]);

        await onStatuslineUpdate({ session_id: 'attached-claude', version });
        await expect(runtime.updateProviderConfiguration({ modelId: 'haiku' }))
          .resolves.toMatchObject({ status: 'applied', timing });
        expect(port.sentLiteral).toEqual(timing === 'current_window' ? ['/model haiku'] : []);
      } finally {
        await runtime.disposeProviderSession();
        await rm(configDir, { recursive: true, force: true });
      }
    });

    it('publishes the current native context and skips unchanged statusline samples', async () => {
      const terminalHost = createTerminalHostFixture();
      const sessionHooks = createStatuslineSessionHooksFixture();
      const ctx = createPluginContextFixture(terminalHost.service, createEventsFixture().service, {
        sessionHooks: sessionHooks.service,
      });
      const runtime = createClaudeUnifiedTerminalProviderOperations({
        ctx, directory: '/tmp/claude-project', happierSessionId: 'happy-statusline-context',
        hostPreference: 'zellij', launchEnv: {}, permissionMode: 'default',
      });
      const session = createClaudeNativeSessionRuntimeFromOperations(runtime, {
        kind: 'create', sessionId: 'happy-statusline-context', cwd: '/tmp/claude-project',
      }, { session: { services: {
        activeInput: { bind: () => ({ dispose() {} }) }, models: { bind: () => ({ dispose() {} }) },
      } } } as unknown as AgentSessionRuntimeContext);
      const contextReads: Extract<AgentSessionRuntimeEvent, { kind: 'usage-observed' }>[] = [];
      const watch = session.watch(event => {
        if (event.kind === 'usage-observed') contextReads.push(event);
      });
      const usage = { input_tokens: 10_000, cache_creation_input_tokens: 3_000, cache_read_input_tokens: 7_000, output_tokens: 5_000 };
      const sample = {
        session_id: 'native-statusline-context', model: { id: 'muse-spark-1.3-contributor' },
        context_window: { context_window_size: 1_000_000, total_input_tokens: 20_000,
          used_percentage: 2, current_usage: usage },
      };

      try {
        await runtime.startProviderSession();
        const { onStatuslineUpdate } = sessionHooks.startServerOptions[0] as {
          onStatuslineUpdate: (data: Record<string, unknown>) => void | Promise<void>;
        };
        await onStatuslineUpdate(sample);
        expect(contextReads).toEqual([expect.objectContaining({
          context: expect.objectContaining({
            modelId: sample.model.id, usedTokens: 20_000, windowTokens: 1_000_000, source: 'provider_live',
          }),
        })]);
        expect(contextReads[0]).not.toHaveProperty('tokens');
        expect(contextReads[0]).not.toHaveProperty('accounting');

        await onStatuslineUpdate({
          ...sample, context_window: { ...sample.context_window, current_usage: { ...usage, output_tokens: 9_000 } },
        });
        await onStatuslineUpdate({ ...sample, session_id: 'foreign-statusline-context', context_window: {
          ...sample.context_window, total_input_tokens: 100_000, current_usage: { ...usage, input_tokens: 90_000 },
        } });
        expect(contextReads).toHaveLength(1);

        await onStatuslineUpdate({
          ...sample, context_window: { ...sample.context_window, total_input_tokens: 20_100,
            current_usage: { ...usage, input_tokens: 10_100 } },
        });
        expect(contextReads.map(event => event.context?.usedTokens)).toEqual([20_000, 20_100]);

        await onStatuslineUpdate({
          ...sample, context_window: { ...sample.context_window, total_input_tokens: 0, current_usage: null },
        });
        expect(contextReads.map(event => event.context?.usedTokens)).toEqual([20_000, 20_100, 0]);
      } finally {
        await watch.dispose();
        await session.dispose();
      }
    });

    it('merges a secret-free statusline forwarder command into the single --settings overlay and chains the user original', async () => {
      const terminalHost = createTerminalHostFixture();
      const events = createEventsFixture();
      const sessionHooks = createStatuslineSessionHooksFixture();
      const ctx = createPluginContextFixture(terminalHost.service, events.service, {
        sessionHooks: sessionHooks.service,
      });
      const configDir = await createConfigDirWithStatusline();
      const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
        ctx,
        directory: '/tmp/claude-project',
        happierSessionId: 'happy-session-statusline',
        hostPreference: 'zellij',
        launchEnv: { CLAUDE_CONFIG_DIR: configDir },
        permissionMode: 'default',
      })).operations;

    try {
        await runtime.updateSessionRuntimeConfig({ modelId: 'claude-opus-4-8' });
        await runtime.updateSessionRuntimeConfig({ configOption: { id: 'ultracode', value: 'true' } });
        await runtime.startProviderSession();

        const launchArgs = (terminalHost.service.createOrAttachHost as ReturnType<typeof vi.fn>)
          .mock.calls[0]?.[0]?.launch?.args as string[];
        const settingsFlags = launchArgs.filter((arg) => arg === '--settings');
        expect(settingsFlags).toHaveLength(1);

        const overlay = readLaunchSettings(launchArgs) as {
          ultracode?: boolean;
          statusLine?: { type: string; command: string; padding?: number };
        };
        expect(overlay.ultracode).toBe(true);
        expect(overlay.statusLine?.type).toBe('command');
        expect(overlay.statusLine?.padding).toBe(4);
        expect(overlay.statusLine?.command).toContain('statusline_forwarder.cjs');
        expect(overlay.statusLine?.command).toContain('43123');
        expect(overlay.statusLine?.command).toContain('--secret-file "/tmp/hook-secrets/claude-1/session.secret"');

        const b64Match = overlay.statusLine?.command.match(/--original-b64 ([A-Za-z0-9+/=]+)/);
        expect(b64Match).not.toBeNull();
        expect(Buffer.from(b64Match![1]!, 'base64').toString('utf8')).toBe('my-status --fancy');

        // S7 hardening carry-over: the plugin never holds the hook secret (the host generates it and
        // hands back only a file path), so it cannot reach Claude's argv.
        expect(sessionHooks.startServerOptions[0]).not.toHaveProperty('sessionHookSecret');
        expect(sessionHooks.startServerOptions[0]).not.toHaveProperty('permissionHookSecret');
      } finally {
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
      }
    });

    it('omits the statusline overlay when the host ships no forwarder asset (fail-open)', async () => {
      const terminalHost = createTerminalHostFixture();
      const events = createEventsFixture();
      const sessionHooks = createStatuslineSessionHooksFixture({ statuslineForwarderScript: null });
      const ctx = createPluginContextFixture(terminalHost.service, events.service, {
        sessionHooks: sessionHooks.service,
      });
      const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
        ctx,
        directory: '/tmp/claude-project',
        happierSessionId: 'happy-session-statusline-off',
        hostPreference: 'zellij',
        launchEnv: {},
        permissionMode: 'default',
      })).operations;

    try {
        await runtime.startProviderSession();

        const launchArgs = (terminalHost.service.createOrAttachHost as ReturnType<typeof vi.fn>)
          .mock.calls[0]?.[0]?.launch?.args as string[];
        expect(countArg(launchArgs, '--settings')).toBe(1);
        expect(readLaunchSettings(launchArgs)).not.toHaveProperty('statusLine');
      } finally {
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
      }
    });

    it('drops the statusline overlay when no 0600 secret file is available (never an unauthenticated forwarder)', async () => {
      const terminalHost = createTerminalHostFixture();
      const events = createEventsFixture();
      const sessionHooks = createStatuslineSessionHooksFixture({ sessionHookSecretFile: null });
      const ctx = createPluginContextFixture(terminalHost.service, events.service, {
        sessionHooks: sessionHooks.service,
      });
      const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
        ctx,
        directory: '/tmp/claude-project',
        happierSessionId: 'happy-session-statusline-nosecret',
        hostPreference: 'zellij',
        launchEnv: {},
        permissionMode: 'default',
      })).operations;

      try {
        await runtime.startProviderSession();

        const launchArgs = (terminalHost.service.createOrAttachHost as ReturnType<typeof vi.fn>)
          .mock.calls[0]?.[0]?.launch?.args as string[];
        expect(countArg(launchArgs, '--settings')).toBe(1);
        expect(readLaunchSettings(launchArgs)).not.toHaveProperty('statusLine');
      } finally {
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
      }
    });

    it('does not let an in-flight statusline transcript attach overwrite a trusted SessionStart identity', async () => {
      const { mkdtemp, rm, writeFile } = await import('node:fs/promises');
      const { tmpdir } = await import('node:os');
      const { join } = await import('node:path');
      const tempDir = await mkdtemp(join(tmpdir(), 'claude-statusline-hook-race-'));
      const statuslineTranscriptPath = join(tempDir, 'statusline.jsonl');
      const hookTranscriptPath = join(tempDir, 'hook.jsonl');
      await writeFile(statuslineTranscriptPath, '', 'utf8');
      await writeFile(hookTranscriptPath, '', 'utf8');

      let resolveFirstFollow!: (handle: {
        id: string;
        drainNow: () => Promise<void>;
        close: () => Promise<void>;
      }) => void;
      const firstFollow = new Promise<{
        id: string;
        drainNow: () => Promise<void>;
        close: () => Promise<void>;
      }>((resolve) => {
        resolveFirstFollow = resolve;
      });
      let followCount = 0;
      const transcripts = createManualTranscriptFollowFixture();
      type FollowInput = Parameters<typeof transcripts.service.fileFollow.follow>[0];
      transcripts.service.fileFollow.follow = vi.fn(async (input: FollowInput) => {
        followCount += 1;
        if (followCount === 1) return await firstFollow;
        await input.onLine({
          line: JSON.stringify({
            type: 'user', uuid: 'hook-winner-prompt', sessionId: 'claude-hook-winner',
            timestamp: new Date().toISOString(), message: { role: 'user', content: 'winner prompt' },
          }),
          sourcePath: hookTranscriptPath, sequence: 1,
        });
        return {
          id: `hook-follow-${followCount}`,
          drainNow: vi.fn(async () => undefined),
          close: vi.fn(async () => undefined),
        };
      });

      const terminalHost = createTerminalHostFixture();
      const events = createEventsFixture();
      const sessionHooks = createStatuslineSessionHooksFixture();
      const ctx = createPluginContextFixture(terminalHost.service, events.service, {
        sessionHooks: sessionHooks.service,
        transcripts: transcripts.service,
        transcriptFileFollowAllowedPathRoots: [tempDir],
      });
      const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
        ctx,
        directory: '/tmp/claude-project',
        happierSessionId: 'happy-session-statusline-hook-race',
        hostPreference: 'zellij',
        launchEnv: {},
        permissionMode: 'default',
      })).operations;
      const runtimeEvents: ClaudeProviderEvent[] = [];
      runtime.subscribeRuntimeEvents((event) => runtimeEvents.push(event));

      try {
        await runtime.startProviderSession();
        const options = sessionHooks.startServerOptions[0] as {
          onStatuslineUpdate?: (data: Record<string, unknown>) => void | Promise<void>;
          onSessionHook?: (providerSessionId: string, data: Record<string, unknown>) => void | Promise<void>;
        };

        const statuslineUpdate = options.onStatuslineUpdate?.({
          session_id: 'claude-statusline-candidate',
          transcript_path: statuslineTranscriptPath,
          model: { id: 'claude-fable-5' },
        });
        await vi.waitFor(() => {
          expect(transcripts.service.fileFollow.follow).toHaveBeenCalledTimes(1);
        });

        await options.onSessionHook?.('claude-hook-winner', {
          hook_event_name: 'SessionStart',
          source: 'compact',
          session_id: 'claude-hook-winner',
          transcript_path: hookTranscriptPath,
        });
        expect(runtime.readSessionIdentity()).toEqual({ sessionId: 'claude-hook-winner' });

        resolveFirstFollow({
          id: 'late-statusline-follow',
          drainNow: vi.fn(async () => undefined),
          close: vi.fn(async () => undefined),
        });
        await statuslineUpdate;

        expect(runtime.readSessionIdentity()).toEqual({ sessionId: 'claude-hook-winner' });
        expect(runtimeEvents.filter((event) => event.kind === 'session-id-publish').at(-1))
          .toEqual(expect.objectContaining({
            publishedSessionId: 'claude-hook-winner',
          }));
      } finally {
        resolveFirstFollow({
          id: 'late-statusline-follow-cleanup',
          drainNow: vi.fn(async () => undefined),
          close: vi.fn(async () => undefined),
        });
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
        await rm(tempDir, { recursive: true, force: true });
      }
    });

    it('keeps the SessionStart id provisional before the transcript file is readable', async () => {
      const { mkdtemp, rm } = await import('node:fs/promises');
      const { tmpdir } = await import('node:os');
      const { join } = await import('node:path');
      const tempDir = await mkdtemp(join(tmpdir(), 'claude-unified-deferred-identity-'));
      const transcriptPath = join(tempDir, 'missing-at-session-start.jsonl');

      const terminalHost = createTerminalHostFixture();
      const events = createEventsFixture();
      const sessionHooks = createStatuslineSessionHooksFixture();
      const ctx = createPluginContextFixture(terminalHost.service, events.service, {
        sessionHooks: sessionHooks.service,
        transcriptFileFollowAllowedPathRoots: [tempDir],
      });
      const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
        ctx,
        directory: '/tmp/claude-project',
        happierSessionId: 'happy-session-deferred-identity',
        hostPreference: 'zellij',
        launchEnv: {},
        permissionMode: 'default',
      })).operations;
      const runtimeEvents: ClaudeProviderEvent[] = [];
      runtime.subscribeRuntimeEvents((event) => runtimeEvents.push(event));

      try {
        await runtime.startProviderSession();

        const options = sessionHooks.startServerOptions[0] as {
          onSessionHook?: (providerSessionId: string, data: Record<string, unknown>) => void | Promise<void>;
        };

        await options.onSessionHook?.('claude-session-before-jsonl', {
          session_id: 'claude-session-before-jsonl',
          transcript_path: transcriptPath,
          hook_event_name: 'SessionStart',
        });

        expect(runtime.readSessionIdentity()).toEqual({ sessionId: 'claude-session-before-jsonl' });
        expect(runtimeEvents.filter((event) => event.kind === 'session-id-publish')).toEqual([]);

        await options.onSessionHook?.('claude-session-before-jsonl', {
          session_id: 'claude-session-before-jsonl',
          transcript_path: transcriptPath,
          hook_event_name: 'SessionStart',
        });
        expect(runtimeEvents.filter((event) => event.kind === 'session-id-publish')).toEqual([]);
      } finally {
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
        await rm(tempDir, { recursive: true, force: true });
      }
    });

    it.each(['SessionStart', 'statusline'] as const)('proves a pathless %s identity from its later statusline transcript', async (ingress) => {
      const directory = await mkdtemp(join(tmpdir(), 'claude-pathless-identity-'));
      const transcriptPath = join(directory, 'provisional-native.jsonl');
      const providerSessionId = 'provisional-native';
      const terminalHost = createTerminalHostFixture();
      const sessionHooks = createStatuslineSessionHooksFixture();
      const ctx = createPluginContextFixture(terminalHost.service, createEventsFixture().service, {
        sessionHooks: sessionHooks.service,
        transcriptFileFollowAllowedPathRoots: [directory],
      });
      const follow = vi.mocked(ctx.agentRuntime.transcripts.fileFollow.follow);
      const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
        ctx, directory: '/tmp/claude-project', happierSessionId: 'happy-pathless-native',
        hostPreference: 'zellij', launchEnv: {}, permissionMode: 'default',
      })).operations;
      const events: ClaudeProviderEvent[] = [];
      runtime.subscribeRuntimeEvents(event => events.push(event));
      const publishes = () => events.filter(event => event.kind === 'session-id-publish');

      try {
        await runtime.startProviderSession();
        const hooks = sessionHooks.startServerOptions[0] as {
          onSessionHook?: (providerSessionId: string, data: Record<string, unknown>) => void | Promise<void>;
          onStatuslineUpdate?: (data: Record<string, unknown>) => void | Promise<void>;
        };
        const statusline = { session_id: providerSessionId, model: { id: 'claude-fable-5' } };
        if (ingress === 'SessionStart') {
          await hooks.onSessionHook?.(providerSessionId, { hook_event_name: 'SessionStart', session_id: providerSessionId, source: 'startup' });
        } else {
          await hooks.onStatuslineUpdate?.(statusline);
        }
        expect(runtime.readSessionIdentity()).toEqual({ sessionId: providerSessionId });
        expect(publishes()).toEqual([]);

        await writeFile(transcriptPath, JSON.stringify({
          type: 'user', uuid: 'first-prompt', sessionId: providerSessionId,
          timestamp: new Date().toISOString(), message: { role: 'user', content: 'first prompt' },
        }) + '\n', 'utf8');

        await hooks.onStatuslineUpdate?.({ ...statusline, session_id: 'foreign-native', transcript_path: transcriptPath });
        expect(runtime.readSessionIdentity()).toEqual({ sessionId: providerSessionId });
        expect(publishes()).toEqual([]);

        await hooks.onStatuslineUpdate?.({ ...statusline, transcript_path: transcriptPath });
        const attachment = follow.mock.results[0];
        if (attachment?.type === 'return') await (await attachment.value).drainNow();
        expect(publishes()).toEqual([expect.objectContaining({
          publishedSessionId: providerSessionId, nativeSessionLogPath: transcriptPath,
        })]);
        await hooks.onStatuslineUpdate?.({ ...statusline, transcript_path: transcriptPath });
        expect(publishes()).toHaveLength(1);
      } finally {
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
        await rm(directory, { recursive: true, force: true });
      }
    });

    it('publishes a provisional id only for matching primary transcript evidence', async () => {
      const terminalHost = createTerminalHostFixture();
      const transcripts = createManualTranscriptFollowFixture();
      const sessionHooks = createStatuslineSessionHooksFixture();
      const ctx = createPluginContextFixture(terminalHost.service, createEventsFixture().service, {
        transcripts: transcripts.service, sessionHooks: sessionHooks.service,
      });
      const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
        ctx, directory: '/tmp/claude-project', happierSessionId: 'happy-primary-identity-proof',
        hostPreference: 'zellij', launchEnv: {}, permissionMode: 'default',
      })).operations;
      const events: ClaudeProviderEvent[] = [];
      runtime.subscribeRuntimeEvents(event => events.push(event));
      const publishes = () => events.filter(event => event.kind === 'session-id-publish');
      try {
        await runtime.startProviderSession();
        const options = sessionHooks.startServerOptions[0] as {
          onSessionHook?: (providerSessionId: string, data: Record<string, unknown>) => void | Promise<void>;
        };
        await options.onSessionHook?.('claude-provider-session-1', {
          hook_event_name: 'SessionStart', session_id: 'claude-provider-session-1',
          transcript_path: '/tmp/claude-provider-session-1.jsonl',
        });
        const row = { type: 'user', uuid: 'identity-proof', sessionId: 'claude-provider-session-1',
          message: { role: 'user', content: 'first prompt' } } as const;
        await transcripts.emitRow({ ...row, sessionId: 'another-session' });
        await transcripts.emitRow({ ...row, isSidechain: true });
        expect(publishes()).toEqual([]);
        await transcripts.emitRow(row);
        expect(publishes()).toEqual([expect.objectContaining({
          publishedSessionId: 'claude-provider-session-1',
          nativeSessionLogPath: '/tmp/claude-provider-session-1.jsonl',
        })]);
      } finally {
        await runtime.resetOrDisposeRuntime();
      }
    });

    it('publishes a provisional id only once a matching transcript row materializes', async () => {
      const { mkdtemp, rm, writeFile } = await import('node:fs/promises');
      const { tmpdir } = await import('node:os');
      const { join } = await import('node:path');
      const tempDir = await mkdtemp(join(tmpdir(), 'claude-unified-matched-proof-'));
      const transcriptPath = join(tempDir, 'claude-matched-proof.jsonl');

      const terminalHost = createTerminalHostFixture();
      const events = createEventsFixture();
      const sessionHooks = createStatuslineSessionHooksFixture();
      const ctx = createPluginContextFixture(terminalHost.service, events.service, {
        sessionHooks: sessionHooks.service,
        transcriptFileFollowAllowedPathRoots: [tempDir],
      });
      const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
        ctx,
        directory: '/tmp/claude-project',
        happierSessionId: 'happy-session-matched-proof',
        hostPreference: 'zellij',
        launchEnv: {},
        permissionMode: 'default',
      })).operations;
      const runtimeEvents: ClaudeProviderEvent[] = [];
      runtime.subscribeRuntimeEvents((event) => runtimeEvents.push(event));
      const publishes = () => runtimeEvents.filter((event) => event.kind === 'session-id-publish');

      try {
        await runtime.startProviderSession();
        const options = sessionHooks.startServerOptions[0] as {
          onSessionHook?: (providerSessionId: string, data: Record<string, unknown>) => void | Promise<void>;
        };
        const sessionStartHook = {
          session_id: 'claude-matched-proof-session',
          transcript_path: transcriptPath,
          hook_event_name: 'SessionStart',
        };

        await options.onSessionHook?.('claude-matched-proof-session', sessionStartHook);
        expect(publishes()).toEqual([]);

        // Same id, now attachable: an id-keyed dedupe would swallow the update that
        // actually carries the proof, so the matched pair must republish.
        await writeFile(transcriptPath, '', 'utf8');
        await options.onSessionHook?.('claude-matched-proof-session', sessionStartHook);
        expect(publishes()).toEqual([]);
        await writeFile(transcriptPath, `${JSON.stringify({
          type: 'user', uuid: 'first-prompt', sessionId: 'claude-matched-proof-session',
          timestamp: new Date().toISOString(), message: { role: 'user', content: 'first prompt' },
        })}\n`, 'utf8');
        await vi.waitFor(() => expect(publishes()).toHaveLength(1));
        expect(publishes()[0]).toEqual(expect.objectContaining({
          publishedSessionId: 'claude-matched-proof-session',
          nativeSessionLogPath: transcriptPath,
        }));

        // The identical proven pair is published exactly once.
        await options.onSessionHook?.('claude-matched-proof-session', sessionStartHook);
        expect(publishes()).toHaveLength(1);
      } finally {
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
        await rm(tempDir, { recursive: true, force: true });
      }
    });

    it('never lets a re-keyed provider session id inherit the previous id transcript proof', async () => {
      const { mkdtemp, rm, writeFile } = await import('node:fs/promises');
      const { tmpdir } = await import('node:os');
      const { join } = await import('node:path');
      const tempDir = await mkdtemp(join(tmpdir(), 'claude-unified-rekey-proof-'));
      const provenTranscriptPath = join(tempDir, 'claude-first-session.jsonl');
      const unreadableTranscriptPath = join(tempDir, 'claude-second-session.jsonl');
      await writeFile(provenTranscriptPath, `${JSON.stringify({
        type: 'user', uuid: 'first-session-prompt', sessionId: 'claude-first-session',
        timestamp: new Date().toISOString(), message: { role: 'user', content: 'first prompt' },
      })}\n`, 'utf8');

      const terminalHost = createTerminalHostFixture();
      const events = createEventsFixture();
      const sessionHooks = createStatuslineSessionHooksFixture();
      const ctx = createPluginContextFixture(terminalHost.service, events.service, {
        sessionHooks: sessionHooks.service,
        transcriptFileFollowAllowedPathRoots: [tempDir],
      });
      const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
        ctx,
        directory: '/tmp/claude-project',
        happierSessionId: 'happy-session-rekey-proof',
        hostPreference: 'zellij',
        launchEnv: {},
        permissionMode: 'default',
      })).operations;
      const runtimeEvents: ClaudeProviderEvent[] = [];
      runtime.subscribeRuntimeEvents((event) => runtimeEvents.push(event));
      const publishes = () => runtimeEvents.filter((event) => event.kind === 'session-id-publish');

      try {
        await runtime.startProviderSession();
        const options = sessionHooks.startServerOptions[0] as {
          onSessionHook?: (providerSessionId: string, data: Record<string, unknown>) => void | Promise<void>;
        };

        await options.onSessionHook?.('claude-first-session', {
          session_id: 'claude-first-session',
          transcript_path: provenTranscriptPath,
          hook_event_name: 'SessionStart',
        });
        await vi.waitFor(() => expect(publishes()).toHaveLength(1));
        expect(publishes().at(-1)).toEqual(expect.objectContaining({
          publishedSessionId: 'claude-first-session',
          nativeSessionLogPath: provenTranscriptPath,
        }));

        // A new provisional id cannot replace the established resume identity.
        await options.onSessionHook?.('claude-second-session', {
          session_id: 'claude-second-session',
          transcript_path: unreadableTranscriptPath,
          hook_event_name: 'SessionStart',
        });
        const rekeyed = publishes().at(-1);
        expect(rekeyed).toEqual(expect.objectContaining({
          publishedSessionId: 'claude-first-session',
          nativeSessionLogPath: provenTranscriptPath,
        }));

        // Native /clear JSONL wraps a new conversation around SDK messages that
        // can still carry the old session_id. The JSONL sessionId owns the row.
        await writeFile(unreadableTranscriptPath, `${JSON.stringify({
          type: 'assistant', uuid: 'second-session-reply',
          sessionId: 'claude-second-session', session_id: 'claude-first-session',
          timestamp: new Date().toISOString(),
          message: { role: 'assistant', content: [{ type: 'text', text: 'second reply' }], stop_reason: 'end_turn' },
        })}\n`, 'utf8');
        await options.onSessionHook?.('claude-second-session', {
          session_id: 'claude-second-session',
          transcript_path: unreadableTranscriptPath,
          hook_event_name: 'SessionStart',
        });
        await vi.waitFor(() => expect(publishes().at(-1)).toEqual(expect.objectContaining({
          publishedSessionId: 'claude-second-session',
          nativeSessionLogPath: unreadableTranscriptPath,
        })));
      } finally {
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
        await rm(tempDir, { recursive: true, force: true });
      }
    });

    it('starts the hook server with the effectively-unlimited (7d) permission ceiling aligned to the installed hook timeout', async () => {
      const terminalHost = createTerminalHostFixture();
      const events = createEventsFixture();
      const sessionHooks = createStatuslineSessionHooksFixture();
      const ctx = createPluginContextFixture(terminalHost.service, events.service, {
        sessionHooks: sessionHooks.service,
      });
      const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
        ctx,
        directory: '/tmp/claude-project',
        happierSessionId: 'happy-session-ceiling',
        hostPreference: 'zellij',
        launchEnv: {},
        permissionMode: 'default',
      })).operations;

      try {
        await runtime.startProviderSession();

        const options = sessionHooks.startServerOptions[0] as {
          permissionRequestTimeoutMs?: number | null;
          permissionRequestTimeoutMsForTool?: (toolName: string | null) => number | null | undefined;
        };
        // Finite, but effectively unlimited (7 days) and matching the installed hook timeout so a
        // late answer past the ceiling honestly expires rather than approving into a dead socket.
        expect(options.permissionRequestTimeoutMs).toBe(604800 * 1000);
        // Interactive tools (AskUserQuestion/ExitPlanMode) inherit the SAME finite host ceiling —
        // never `null`. A `null` host wait outlives Claude's installed 7d hook timeout, so a late
        // answer would resolve "approved" into a dead forwarder socket instead of honestly
        // expiring (incident class: stuck session after forwarder death).
        expect(options.permissionRequestTimeoutMsForTool?.('AskUserQuestion')).not.toBeNull();
        expect(options.permissionRequestTimeoutMsForTool?.('ExitPlanMode')).not.toBeNull();
        // All tools fall back to the aligned finite ceiling.
        expect(options.permissionRequestTimeoutMsForTool?.('Bash')).not.toBeNull();
      } finally {
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
      }
    });

    it.each([90, 180])('aligns terminal permission hooks with the admitted Session ceiling (%s seconds)', async seconds => {
      const terminalHost = createTerminalHostFixture();
      const events = createEventsFixture();
      const sessionHooks = createSessionHooksFixture();
      const ctx = createPluginContextFixture(terminalHost.service, events.service, {
        sessionHooks: sessionHooks.service,
      });
      const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
        ctx,
        directory: '/tmp/claude-project',
        happierSessionId: `happy-session-ceiling-env-${seconds}`,
        hostPreference: 'zellij',
        launchEnv: { HAPPIER_CLAUDE_PERMISSION_HOOK_TIMEOUT_SECONDS: String(seconds) },
        permissionMode: 'default',
      })).operations;

      try {
        await runtime.startProviderSession();
        const options = sessionHooks.service.startServer.mock.calls[0]?.[0];
        const pluginFiles = sessionHooks.service.createPluginDir.mock.calls[0]?.[0].files ?? [];
        const installedHooks = pluginFiles.find((file: { path: string }) => file.path === 'hooks/hooks.json')?.json;
        expect(options.permissionRequestTimeoutMs).toBe(seconds * 1000);
        expect(installedHooks.hooks.PermissionRequest[0].hooks[0].timeout).toBe(seconds);
        expect(installedHooks.hooks.PreToolUse[0].hooks[0].timeout).toBe(seconds);
      } finally {
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
      }
    });
  });

  it('resolves ultracode OFF at launch when the model cannot honor it', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-1',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    })).operations;

    try {
      await runtime.updateSessionRuntimeConfig({ modelId: 'claude-sonnet-4-6' });
      await runtime.updateSessionRuntimeConfig({ configOption: { id: 'ultracode', value: 'true' } });
      await runtime.startProviderSession();

      const launchArgs = (terminalHost.service.createOrAttachHost as ReturnType<typeof vi.fn>)
        .mock.calls[0]?.[0]?.launch?.args as string[];
      expect(countArg(launchArgs, '--settings')).toBe(1);
      expect(readLaunchSettings(launchArgs)).not.toHaveProperty('ultracode');
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('defers zellij prompt injection when the screen is stable but not yet interactive', async () => {
    const terminalHost = createTerminalHostFixture();
    terminalHost.service.captureInputState = vi.fn(async () => ({
      stable: true,
      currentInput: [
        'Loading conversation...',
        'Rendering resumed transcript history',
        'Running 6 Explore agents...',
      ].join('\n'),
      observedAt: 101,
    }));
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-1',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    })).operations;

    try {
      runtime.beginTurnLifecycle();
      await runtime.sendTurnPrompt('hello claude');

      expect(terminalHost.service.injectUserPrompt).not.toHaveBeenCalled();
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('defers tmux prompt injection when the screen is stable but not yet interactive', async () => {
    const terminalHost = createTerminalHostFixture();
    terminalHost.service.resolve = vi.fn(async () => ({ status: 'resolved', hostKind: 'tmux' }));
    terminalHost.service.createOrAttachHost = vi.fn(async () => ({
      kind: 'tmux',
      sessionName: 'happy-session-1',
      paneId: '%1',
    }));
    terminalHost.service.captureInputState = vi.fn(async () => ({
      stable: true,
      currentInput: [
        'Loading conversation...',
        'Rendering resumed transcript history',
        'Running 6 Explore agents...',
      ].join('\n'),
      observedAt: 101,
    }));
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-1',
      hostPreference: 'tmux',
      launchEnv: {},
      permissionMode: 'default',
    })).operations;

    try {
      runtime.beginTurnLifecycle();
      await runtime.sendTurnPrompt('hello claude');

      expect(terminalHost.service.injectUserPrompt).not.toHaveBeenCalled();
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('recognizes the real boxed composer as injection-ready (no false-negative defer)', async () => {
    const terminalHost = createTerminalHostFixture();
    terminalHost.service.captureInputState = vi.fn(async () => ({
      stable: true,
      currentInput: [
        '╭──────────────────────────────╮',
        '│ >                            │',
        '╰──────────────────────────────╯',
      ].join('\n'),
      observedAt: 101,
    }));
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-1',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    })).operations;

    try {
      runtime.beginTurnLifecycle();
      await runtime.sendTurnPrompt('hello claude');
      expect(terminalHost.service.injectUserPrompt).toHaveBeenCalledTimes(1);
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('exposes the host in-flight steer hooks', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-1',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    }));
    const steerRuntime = envelope.nativeRuntime as unknown as Readonly<{
      supportsInFlightSteer?: () => boolean;
      isTurnInFlight?: () => boolean;
      steerPrompt?: (prompt: string) => Promise<void>;
    }>;
    try {
      expect(steerRuntime.supportsInFlightSteer?.()).toBe(true);
      expect(typeof steerRuntime.steerPrompt).toBe('function');
      expect(steerRuntime.isTurnInFlight?.()).toBe(false);
    } finally {
      await envelope.operations.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('confirms the owed-delivery watermark only at provider acceptance, never at injection (ported HF-1 / A3-HIGH-1)', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-1',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    }));
    const runtime = envelope.operations;
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      confirmProviderAcceptance(evidence?: Readonly<{ promptText?: string }>): Promise<boolean>;
      setOnPromptAcceptedByProvider(
        handler: (info: Readonly<{ localIds?: readonly string[]; userMessageSeq: number | null; userMessageSeqs?: readonly number[] }>) => void,
      ): void;
    }>;
    const accepted: Array<{
      localIds?: readonly string[];
      userMessageSeq: number | null;
      userMessageSeqs?: readonly number[];
    }> = [];
    nativeRuntime.setOnPromptAcceptedByProvider((info) => accepted.push({ ...info }));

    try {
      runtime.beginTurnLifecycle();
      await runtime.sendTurnPrompt('hello claude', {
        localId: 'local-12',
        localIds: ['local-12'],
        userMessageSeq: 12,
        userMessageSeqs: [12],
      });
      expect(terminalHost.service.injectUserPrompt).toHaveBeenCalledTimes(1);
      // Injection alone is NOT acceptance: a death in this window must keep the watermark behind.
      expect(accepted).toEqual([]);

      await expect(nativeRuntime.confirmProviderAcceptance()).resolves.toBe(true);
      expect(accepted).toEqual([{
        localIds: ['local-12'],
        userMessageSeq: 12,
        userMessageSeqs: [12],
      }]);
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('does not report ambiguous provider acceptance as a durable pending block reason for canonical local-id prompts', async () => {
    vi.useFakeTimers();
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-provider-timeout',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    }));
    const runtime = envelope.operations;
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      setOnPromptTerminallyRejectedBeforeProvider(
        handler: (info: Readonly<{
          localIds?: readonly string[];
          userMessageSeq: number | null;
          userMessageSeqs?: readonly number[];
          deliveryBlockedReason?: string;
        }>) => void,
      ): void;
    }>;
    const rejected: Array<{
      localIds?: readonly string[];
      userMessageSeq: number | null;
      userMessageSeqs?: readonly number[];
      deliveryBlockedReason?: string;
    }> = [];
    const runtimeEvents: unknown[] = [];
    runtime.subscribeRuntimeEvents((event) => runtimeEvents.push(event));
    nativeRuntime.setOnPromptTerminallyRejectedBeforeProvider((info) => rejected.push({ ...info }));

    try {
      runtime.beginTurnLifecycle();
      await runtime.sendTurnPrompt('timeout before provider acceptance', {
        localId: 'local-timeout',
        localIds: ['local-timeout'],
        userMessageSeq: null,
      });
      expect(terminalHost.service.injectUserPrompt).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(5_000);

      expect(terminalHost.service.injectUserPrompt).toHaveBeenCalledTimes(1);
      expect(rejected).toEqual([]);
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('reports primary provider unavailability as the durable pending block reason before provider acceptance', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(10_000);
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-provider-unavailable',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    }));
    const runtime = envelope.operations;
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      observeTerminalLifecycle(observation: unknown): Promise<void>;
      setOnPromptTerminallyRejectedBeforeProvider(
        handler: (info: Readonly<{
          localIds?: readonly string[];
          userMessageSeq: number | null;
          userMessageSeqs?: readonly number[];
          deliveryBlockedReason?: string;
        }>) => void,
      ): void;
      setOnPromptDeliveryOutcome(
        handler: (outcome: Readonly<{ type: string }>) => void,
      ): void;
    }>;
    const rejected: Array<{
      localIds?: readonly string[];
      userMessageSeq: number | null;
      userMessageSeqs?: readonly number[];
      deliveryBlockedReason?: string;
    }> = [];
    const deliveryOutcomes: unknown[] = [];
    const runtimeEvents: unknown[] = [];
    runtime.subscribeRuntimeEvents((event) => runtimeEvents.push(event));
    nativeRuntime.setOnPromptTerminallyRejectedBeforeProvider((info) => rejected.push({ ...info }));
    nativeRuntime.setOnPromptDeliveryOutcome((outcome) => deliveryOutcomes.push({ ...outcome }));

    try {
      runtime.beginTurnLifecycle();
      await runtime.sendTurnPrompt('usage limited before provider acceptance', {
        localId: 'local-provider-unavailable',
        localIds: ['local-provider-unavailable'],
        userMessageSeq: null,
      });
      expect(terminalHost.service.injectUserPrompt).toHaveBeenCalledTimes(1);

      const completion = runtime.waitForTurnCompletion();
      completion.catch(() => undefined);
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'turn_failed',
        turnId: null,
        reason: 'stop_failure_hook',
        detail: 'usage limit reached',
        evidence: {
          error: 'rate_limit',
          resetAtMs: 70_000,
          last_assistant_message: "You've hit your session limit",
        },
        source: 'hook',
      });

      await expect(completion).rejects.toThrow(/usage limit|session limit|awaiting provider acceptance/u);
      expect(rejected).toEqual([{
        localIds: ['local-provider-unavailable'],
        userMessageSeq: null,
        deliveryBlockedReason: 'provider_unavailable_before_acceptance',
      }]);
      expect(deliveryOutcomes).toEqual([]);
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
      vi.useRealTimers();
    }
  });

  it('reports terminal-host startup failure as a durable pending block before provider acceptance', async () => {
    const terminalHost = createTerminalHostFixture();
    terminalHost.service.createOrAttachHost = vi.fn(async () => {
      throw Object.assign(new Error('zellij host failed to start'), {
        code: 'terminal_host_startup_failed',
        hostKind: 'zellij',
        reason: 'launch_failed',
      });
    });
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-terminal-host-unreachable',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    }));
    const runtime = envelope.operations;
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      setOnPromptTerminallyRejectedBeforeProvider(
        handler: (info: Readonly<{
          localIds?: readonly string[];
          userMessageSeq: number | null;
          userMessageSeqs?: readonly number[];
          deliveryBlockedReason?: string;
        }>) => void,
      ): void;
    }>;
    const rejected: Array<{
      localIds?: readonly string[];
      userMessageSeq: number | null;
      userMessageSeqs?: readonly number[];
      deliveryBlockedReason?: string;
    }> = [];
    const runtimeEvents: unknown[] = [];
    runtime.subscribeRuntimeEvents((event) => runtimeEvents.push(event));
    nativeRuntime.setOnPromptTerminallyRejectedBeforeProvider((info) => rejected.push({ ...info }));

    try {
      runtime.beginTurnLifecycle();
      await expect(runtime.sendTurnPrompt('host startup failure before provider acceptance', {
        localId: 'local-terminal-host-unreachable',
        localIds: ['local-terminal-host-unreachable'],
        userMessageSeq: null,
      })).rejects.toThrow(/terminal|host|zellij/u);

      expect(rejected).toEqual([{
        localIds: ['local-terminal-host-unreachable'],
        userMessageSeq: null,
        deliveryBlockedReason: 'terminal_host_unreachable',
      }]);
      expect(runtimeEvents).toEqual(expect.arrayContaining([
        expect.objectContaining({ kind: 'turn-start' }),
        expect.objectContaining({
          kind: 'turn-failed',
          issue: expect.objectContaining({
            agentId: 'claude',
            code: 'claude.provider.failure',
            source: 'agent_session_error',
          }),
        }),
      ]));
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('retains a chooser-blocked Pending head until the screen becomes writable again', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(10_000);
    const terminalHost = createTerminalHostFixture();
    terminalHost.service.captureInputState = vi.fn(async () => ({
      stable: true,
      currentInput: USAGE_LIMIT_DIALOG,
      observedAt: Date.now(),
    }));
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-provider-unavailable-screen-clear',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
      startupReadiness: { pollIntervalMs: 5 },
    }));
    const runtime = envelope.operations;
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      setOnPromptTerminallyRejectedBeforeProvider(
        handler: (info: Readonly<{
          localIds?: readonly string[];
          userMessageSeq: number | null;
          userMessageSeqs?: readonly number[];
          deliveryBlockedReason?: string;
        }>) => void,
      ): void;
      setOnPromptDeliveryBlockerCleared(
        handler: (info?: Readonly<{ deliveryBlockedReason?: string }>) => void,
      ): void;
      confirmProviderAcceptance(): Promise<boolean>;
    }>;
    const rejected: Array<{
      localIds?: readonly string[];
      userMessageSeq: number | null;
      userMessageSeqs?: readonly number[];
      deliveryBlockedReason?: string;
    }> = [];
    const cleared: Array<{ deliveryBlockedReason?: string }> = [];
    nativeRuntime.setOnPromptTerminallyRejectedBeforeProvider((info) => rejected.push({ ...info }));
    nativeRuntime.setOnPromptDeliveryBlockerCleared((info) => cleared.push({ ...info }));

    try {
      runtime.beginTurnLifecycle();
      await runtime.sendTurnPrompt('usage limited before provider acceptance', {
        localId: 'local-provider-unavailable-screen',
        localIds: ['local-provider-unavailable-screen'],
        userMessageSeq: null,
      });
      expect(terminalHost.service.injectUserPrompt).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(20);

      expect(rejected).toEqual([]);
      expect(cleared).toEqual([]);

      terminalHost.service.captureInputState = vi.fn(async () => ({
        stable: true,
        currentInput: IDLE_COMPOSER,
        observedAt: Date.now(),
      }));

      await runtime.startProviderSession();

      expect(cleared).toEqual([]);
      expect(terminalHost.service.injectUserPrompt).toHaveBeenCalledTimes(1);
      expect(terminalHost.service.injectUserPrompt).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ text: 'usage limited before provider acceptance' }),
      );
      await expect(nativeRuntime.confirmProviderAcceptance()).resolves.toBe(true);
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
      vi.useRealTimers();
    }
  });;

  it('terminalizes invalid prompt text with its seq before provider custody', async () => {
    const terminalHost = createTerminalHostFixture();
    vi.mocked(terminalHost.service.injectUserPrompt).mockImplementation(async (_handle, input) => ({
      status: 'failed',
      reason: 'invalid_prompt_text',
      phase: 'before_write',
      recoverable: false,
      duplicateRisk: 'none',
      observedAt: 1_200,
      hostKind: 'zellij',
      hostSessionName: 'happier-claude-happy-session-invalid',
    } as never));
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-invalid',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    }));
    const runtime = envelope.operations;
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      setOnPromptTerminallyRejectedBeforeProvider(
        handler: (info: Readonly<{ userMessageSeq: number | null; userMessageSeqs?: readonly number[] }>) => void,
      ): void;
    }>;
    const terminallyRejected: Array<{ userMessageSeq: number | null; userMessageSeqs?: readonly number[] }> = [];
    nativeRuntime.setOnPromptTerminallyRejectedBeforeProvider((info) => terminallyRejected.push({ ...info }));

    try {
      runtime.beginTurnLifecycle();
      await runtime.sendTurnPrompt('bad\u0000prompt', { userMessageSeq: 19 });

      expect(terminallyRejected).toEqual([{ userMessageSeq: 19, userMessageSeqs: [19] }]);
      await expect(runtime.waitForTurnCompletion()).rejects.toMatchObject({
        code: 'claude_unified_terminal_injection_failed',
        failureState: 'failed_terminal',
      });
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }

  });

  it.each([false, true])('settles terminal failure independently of held account-usage delivery (sidechain=%s)', async sidechain => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    const observations: unknown[] = [];
    const ctx = createPluginContextFixture(terminalHost.service, events.service, { accountUsage: {
      async resolveSourceContext() { return null; },
      async recordSnapshot(input: unknown) { observations.push(input); await held; return { status: 'recorded' }; },
    } });
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx, directory: '/tmp/claude-project', happierSessionId: 'terminal-quota-held',
      hostPreference: 'zellij', launchEnv: {}, permissionMode: 'default',
    }));
    const runtime = envelope.operations;
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      observeTerminalLifecycle(observation: unknown): Promise<void>;
    }>;
    const runtimeEvents: unknown[] = [];
    runtime.subscribeRuntimeEvents(event => { runtimeEvents.push(event); });
    let observed: Promise<void> | undefined;
    let settled = false;
    try {
      await runtime.sendTurnPrompt('first prompt');
      await nativeRuntime.observeTerminalLifecycle({ agentId: 'claude', type: 'prompt_submitted',
        promptText: 'first prompt', source: 'hook', observedAtMs: Date.now() });
      observed = nativeRuntime.observeTerminalLifecycle({ agentId: 'claude', type: 'turn_failed',
        reason: 'stop_failure_hook', source: 'hook', detail: 'Usage limit reached',
        evidence: { hook_event_name: 'StopFailure', error: 'rate_limit', last_assistant_message: 'Usage limit reached' },
        ...(sidechain ? { sidechainAgentId: 'quota-child' } : {}),
      }).then(() => { settled = true; });
      await vi.waitFor(() => expect(observations).toHaveLength(1));
      await vi.waitFor(() => expect(settled).toBe(true));
      if (sidechain) {
        expect(observations[0]).not.toHaveProperty('policyDisposition');
        expect(runtimeEvents).not.toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'turn-failed' })]));
        await nativeRuntime.observeTerminalLifecycle({ agentId: 'claude', type: 'completion_candidate' });
        await expect(runtime.waitForTurnCompletion()).resolves.toBeUndefined();
      } else {
        expect(observations[0]).toHaveProperty('policyDisposition', 'evidence_only');
        expect(runtimeEvents).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'turn-failed' })]));
        await expect(runtime.waitForTurnCompletion()).rejects.toThrow();
      }
    } finally {
      release(); await observed;
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('does not fail the parent turn on a sidechain-attributed StopFailure (ported R-11 / HF-3)', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-1',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    }));
    const runtime = envelope.operations;
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      observeTerminalLifecycle(observation: unknown): Promise<void>;
    }>;

    try {
      await runtime.sendTurnPrompt('first prompt');
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'prompt_submitted',
        promptText: 'first prompt',
        observedAtMs: 123,
        source: 'hook',
      });

      // A SUBAGENT auth/usage StopFailure must not terminalize the parent canonical turn.
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'turn_failed',
        turnId: null,
        reason: 'stop_failure_hook',
        detail: 'subagent usage limit reached',
        source: 'hook',
        sidechainAgentId: 'agent-x',
      });

      // The parent turn then completes normally; a failed turn would make this throw.
      await nativeRuntime.observeTerminalLifecycle({ agentId: 'claude', type: 'completion_candidate' });
      await expect(runtime.waitForTurnCompletion()).resolves.toBeUndefined();
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('routes a non-sidechain auth-failure StopFailure into runtime-auth recovery', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const refreshRuntimeAuth = vi.fn(async () => ({ status: 'unavailable' as const, reason: 'runtime_auth_selection_unavailable' as const }));
    const ctx = createPluginContextFixture(terminalHost.service, events.service, {
      sessionAuth: { services: { refreshRuntimeAuth } },
    });
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-auth',
      hostPreference: 'zellij',
      launchEnv: {
        HAPPIER_CONNECTED_SERVICE_SELECTIONS_JSON: JSON.stringify([{
          kind: 'profile',
          serviceId: 'claude-subscription',
          profileId: 'profile-1',
          credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS',
        }]),
      },
      permissionMode: 'default',
    }));
    const runtime = envelope.operations;
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      observeTerminalLifecycle(observation: unknown): Promise<void>;
    }>;
    try {
      await runtime.sendTurnPrompt('prompt that fails on auth');
      const completion = runtime.waitForTurnCompletion();
      completion.catch(() => undefined);
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'turn_failed',
        turnId: null,
        reason: 'stop_failure_hook',
        detail: 'OAuth token has expired',
        evidence: { error: 'invalid_grant', message: 'OAuth token has expired' },
        source: 'hook',
      });
      await completion.catch(() => undefined);
      await Promise.resolve();
      expect(refreshRuntimeAuth).toHaveBeenCalledTimes(1);
      expect(refreshRuntimeAuth).toHaveBeenCalledWith(expect.objectContaining({
        agentId: 'claude',
        serviceId: 'claude-subscription',
        classification: expect.objectContaining({ kind: 'auth_expired', limitCategory: 'auth_invalid' }),
      }));
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('publishes the Claude organization refusal on a terminal turn without refreshing the sign-in', async () => {
    const refreshRuntimeAuth = vi.fn(async () => ({ status: 'unavailable' as const, reason: 'runtime_auth_selection_unavailable' as const }));
    const ctx = createPluginContextFixture(createTerminalHostFixture().service, createEventsFixture().service, {
      sessionAuth: { services: { refreshRuntimeAuth } },
    });
    const selection = { kind: 'profile', serviceId: 'claude-subscription', profileId: 'profile-1',
      credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS' };
    const { operations: runtime, nativeRuntime } = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx, directory: '/tmp/claude-project', happierSessionId: 'organization-policy-terminal', hostPreference: 'zellij',
      launchEnv: { HAPPIER_CONNECTED_SERVICE_SELECTIONS_JSON: JSON.stringify([selection]) }, permissionMode: 'default',
    }));
    const failures: unknown[] = [];
    runtime.subscribeRuntimeEvents(event => {
      if (event.kind === 'turn-failed') failures.push(createClaudeConnectedServiceRuntimeAuthAdapter().classifyRuntimeAuthFailure({
        target: { agentId: 'claude' }, selection: { serviceId: selection.serviceId, activeProfileId: selection.profileId }, error: event.issue,
      }));
    });
    try {
      await runtime.sendTurnPrompt('first prompt');
      const completion = expect(runtime.waitForTurnCompletion()).rejects.toThrow();
      await (nativeRuntime as ClaudeUnifiedTerminalNativeRuntime).observeTerminalLifecycle({
        agentId: 'claude', type: 'turn_failed', turnId: null, reason: 'stop_failure_hook', source: 'hook',
        detail: 'OAuth is disabled for this organization',
        evidence: { hook_event_name: 'StopFailure', error: 'oauth_org_not_allowed',
          last_assistant_message: 'OAuth is disabled for this organization' },
      });
      await completion;
      expect(failures).toEqual([expect.objectContaining({ kind: 'plan', limitCategory: 'plan_invalid' })]);
      expect(refreshRuntimeAuth).not.toHaveBeenCalled();
    } finally { await runtime.resetOrDisposeRuntime(); }
  });

  it('routes only definitive sidechain OAuth revocation, not generic or usage-limit evidence, into runtime-auth recovery', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const refreshRuntimeAuth = vi.fn(async () => ({ status: 'unavailable' as const, reason: 'runtime_auth_selection_unavailable' as const }));
    const ctx = createPluginContextFixture(terminalHost.service, events.service, {
      sessionAuth: { services: { refreshRuntimeAuth } },
    });
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-auth-neg',
      hostPreference: 'zellij',
      launchEnv: {
        HAPPIER_CONNECTED_SERVICE_SELECTIONS_JSON: JSON.stringify([{
          kind: 'profile',
          serviceId: 'claude-subscription',
          profileId: 'profile-1',
          credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS',
        }]),
      },
      permissionMode: 'default',
    }));
    const runtime = envelope.operations;
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      observeTerminalLifecycle(observation: unknown): Promise<void>;
    }>;
    try {
      await runtime.sendTurnPrompt('first prompt');
      // A definitive provider-owned revocation is account-level evidence even when the failing
      // request belonged to a sidechain. It may repair auth, but must not fail the parent turn.
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'turn_failed',
        turnId: null,
        reason: 'stop_failure_hook',
        detail: 'Please run /login · API Error: 401 OAuth access token has been revoked.',
        evidence: { error: 'invalid_grant', message: 'OAuth access token has been revoked.' },
        source: 'hook',
        sidechainAgentId: 'agent-x',
      });
      await vi.waitFor(() => expect(refreshRuntimeAuth).toHaveBeenCalledTimes(1));
      refreshRuntimeAuth.mockClear();
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'turn_failed',
        turnId: null,
        reason: 'stop_failure_hook',
        detail: 'Please run /login · API Error: 401 OAuth access token has expired. Re-authenticate to continue.',
        evidence: { error: 'authentication_failed', message: 'OAuth access token has expired. Re-authenticate to continue.' },
        source: 'hook',
        sidechainAgentId: 'agent-y',
      });
      await vi.waitFor(() => expect(refreshRuntimeAuth).toHaveBeenCalledTimes(1));
      refreshRuntimeAuth.mockClear();
      // Usage-limit StopFailure stays on the usage path, not auth recovery.
      const completion = runtime.waitForTurnCompletion();
      completion.catch(() => undefined);
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'turn_failed',
        turnId: null,
        reason: 'stop_failure_hook',
        detail: 'usage limit reached',
        evidence: { error: 'rate_limit', last_assistant_message: "You've hit your session limit" },
        source: 'hook',
      });
      await completion.catch(() => undefined);
      await Promise.resolve();
      expect(refreshRuntimeAuth).not.toHaveBeenCalled();
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('completes the foreground turn after a completion candidate while a provider background task is running', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const transcripts = createManualTranscriptFollowFixture();
    const writeStateField = vi.fn(async () => undefined);
    const ctx = createPluginContextFixture(terminalHost.service, events.service, {
      transcripts: transcripts.service,
      sessionWriteStateField: writeStateField,
    });
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-background-task',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
      knownProviderSession: {
        providerSessionId: 'claude-provider-session-1',
        transcriptPath: '/tmp/claude-provider-session-1.jsonl',
      },
    }));
    const runtime = envelope.operations;
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      confirmProviderAcceptance(evidence?: Readonly<{ promptText?: string }>): Promise<boolean>;
      observeTerminalLifecycle(observation: unknown): Promise<void>;
      isTurnInFlight(): boolean;
    }>;
    const runtimeActivityEvents: AgentSessionRuntimeEvent[] = [];
    runtime.subscribeCanonicalAgentSessionEvents((event) => runtimeActivityEvents.push(event));
    let completionSettled = false;

    try {
      await runtime.startProviderSession();
      await runtime.sendTurnPrompt('first prompt');
      await expect(nativeRuntime.confirmProviderAcceptance({ promptText: 'first prompt' })).resolves.toBe(true);
      expect(nativeRuntime.isTurnInFlight()).toBe(true);
      await transcripts.emitRow({
        type: 'system',
        uuid: 'task-started-1',
        subtype: 'task_started',
        session_id: 'claude-provider-session-1',
        task_id: 'agent-1',
        task_type: 'local_workflow',
      });

      const completion = runtime.waitForTurnCompletion().then(() => {
        completionSettled = true;
      });
      completion.catch(() => undefined);
      await nativeRuntime.observeTerminalLifecycle({ agentId: 'claude', type: 'completion_candidate' });

      await vi.waitFor(() => {
        expect(completionSettled).toBe(true);
      });
      expect(nativeRuntime.isTurnInFlight()).toBe(false);
      await completion;

      await transcripts.emitRow({
        type: 'system',
        uuid: 'task-progress-1',
        subtype: 'task_progress',
        session_id: 'claude-provider-session-1',
        task_id: 'agent-1',
        task_type: 'local_workflow',
      });

      await transcripts.emitRow({
        type: 'system',
        uuid: 'task-completed-1',
        subtype: 'task_updated',
        session_id: 'claude-provider-session-1',
        task_id: 'agent-1',
        task_type: 'local_workflow',
        patch: { status: 'killed' },
      });

      expect(nativeRuntime.isTurnInFlight()).toBe(false);
      await vi.waitFor(() => {
        expect(runtimeActivityEvents).toEqual(expect.arrayContaining([
          expect.objectContaining({
            state: 'active',
            activeCount: 1,
          }),
        ]));
        expect(runtimeActivityEvents.at(-1)).toEqual(expect.objectContaining({
          state: 'idle',
          activeCount: 0,
        }));
      });
      expect(writeStateField).not.toHaveBeenCalledWith(expect.objectContaining({ fieldId: 'runtime.activity' }));
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('preserves historical workflow provenance from the initial native transcript follow', async () => {
    const recordInstant = '2026-01-02T03:04:05.000Z';
    const transcripts = createManualTranscriptFollowFixture([{
      type: 'assistant', uuid: 'historical-workflow', session_id: 'claude-provider-session-1', timestamp: recordInstant,
      message: { model: 'old-model', content: [{ type: 'tool_use', id: 'wf_historical', name: 'Workflow', input: { script: "export const meta = { name: 'Historical workflow' }" } }] },
    }, {
      type: 'system', uuid: 'historical-task-start', session_id: 'claude-provider-session-1',
      subtype: 'task_started', task_id: 'workflow-task-1', tool_use_id: 'wf_historical', task_type: 'local_workflow',
    }]);
    const terminalHost = createTerminalHostFixture();
    const writeSystemRecord = vi.fn(async () => undefined);
    const ctx = createPluginContextFixture(terminalHost.service, createEventsFixture().service, {
      transcripts: transcripts.service, sessionWriteSystemRecord: writeSystemRecord,
    });
    const operations = createClaudeUnifiedTerminalProviderOperations({
      ctx, directory: '/tmp/claude-project', happierSessionId: 'happy-workflow-replay',
      hostPreference: 'zellij', launchEnv: {}, permissionMode: 'default',
    });
    const activityEvents: AgentSessionRuntimeEvent[] = [];
    const observedModels: string[] = [];
    operations.subscribeCanonicalAgentSessionEvents((event) => activityEvents.push(event));
    operations.subscribeEffectiveModel(evidence => observedModels.push(evidence.modelId));
    try {
      await operations.startProviderSession();
      const options = (ctx.agentRuntime.sessionHooks.startServer as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as {
        onSessionHook(providerSessionId: string, payload: Readonly<Record<string, unknown>>): Promise<void>;
      };
      // Establish the authenticated identity before the later hook attaches its historical file.
      await options.onSessionHook('claude-provider-session-1', {
        hook_event_name: 'SessionStart', session_id: 'claude-provider-session-1', source: 'startup',
      });
      await options.onSessionHook('claude-provider-session-1', {
        hook_event_name: 'SessionStart', session_id: 'claude-provider-session-1', source: 'startup',
        transcript_path: '/tmp/claude-provider-session-1.jsonl',
      });
      expect(observedModels).toEqual([]);
      await transcripts.emitRow({
        type: 'assistant', uuid: 'replayed-model', session_id: 'claude-provider-session-1', isReplay: true,
        message: { model: 'replayed-model', content: [{ type: 'text', text: 'historical' }] },
      });
      expect(observedModels).toEqual([]);
      await transcripts.emitRow({
        type: 'assistant', uuid: 'live-model', session_id: 'claude-provider-session-1',
        message: { model: 'actual-model', content: [{ type: 'text', text: 'ready' }] },
      });
      expect(observedModels).toEqual(['actual-model']);
      expect(activityEvents.some((event) => event.kind === 'runtime-activity-snapshot' && event.state === 'active')).toBe(false);
      await transcripts.emitRow({
        type: 'system', uuid: 'live-task-start', session_id: 'claude-provider-session-1',
        subtype: 'task_started', task_id: 'workflow-task-1', tool_use_id: 'wf_historical', task_type: 'local_workflow',
      });
      await vi.waitFor(() => expect(activityEvents.at(-1)).toMatchObject({ state: 'active', activeCount: 1 }));
      await transcripts.emitRow({
        type: 'system', uuid: 'live-workflow-progress', session_id: 'claude-provider-session-1',
        subtype: 'task_progress', task_id: 'workflow-task-1', tool_use_id: 'wf_historical', task_type: 'local_workflow',
        workflow_progress: [{ type: 'workflow_agent', agentId: 'agent-1', label: 'Researcher', state: 'running' }],
      });
      await vi.waitFor(() => {
        expect(writeSystemRecord).toHaveBeenCalledWith(expect.objectContaining({ payload: expect.objectContaining({
          runId: 'wf_historical', startedAt: Date.parse(recordInstant),
        }) }));
      });
    } finally { await operations.disposeProviderSession(); }
  });

  it('clears Workflow runtime activity from an exact successful native TaskStop result', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const transcripts = createManualTranscriptFollowFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service, {
      transcripts: transcripts.service,
    });
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-workflow-stop',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
      knownProviderSession: {
        providerSessionId: 'claude-provider-session-1',
        transcriptPath: '/tmp/claude-provider-session-1.jsonl',
      },
    }));
    const runtime = envelope.operations;
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      confirmProviderAcceptance(evidence?: Readonly<{ promptText?: string }>): Promise<boolean>;
    }>;
    const runtimeActivityEvents: AgentSessionRuntimeEvent[] = [];
    runtime.subscribeCanonicalAgentSessionEvents((event) => runtimeActivityEvents.push(event));

    try {
      await runtime.startProviderSession();
      await runtime.sendTurnPrompt('launch workflow');
      await expect(nativeRuntime.confirmProviderAcceptance({ promptText: 'launch workflow' })).resolves.toBe(true);
      await transcripts.emitRow({
        type: 'assistant',
        uuid: 'workflow-tool-use-1',
        session_id: 'claude-provider-session-1',
        message: {
          content: [{
            type: 'tool_use',
            id: 'toolu_workflow',
            name: 'Workflow',
            input: { script: "export const meta = { name: 'Workflow' }" },
          }],
        },
      });
      await transcripts.emitRow({
        type: 'system',
        uuid: 'workflow-task-started-1',
        subtype: 'task_started',
        session_id: 'claude-provider-session-1',
        task_id: 'workflow-task-1',
        tool_use_id: 'toolu_workflow',
        task_type: 'local_workflow',
      });
      await vi.waitFor(() => {
        expect(runtimeActivityEvents.at(-1)).toEqual(expect.objectContaining({
          state: 'active',
          activeCount: 1,
        }));
      });

      await transcripts.emitRow({
        type: 'user',
        uuid: 'workflow-task-stopped-1',
        session_id: 'claude-provider-session-1',
        message: {
          content: [{
            type: 'tool_result',
            tool_use_id: 'toolu_task_stop',
            is_error: false,
            content: 'Successfully stopped task: workflow-task-1',
          }],
        },
        toolUseResult: {
          message: 'Successfully stopped task: workflow-task-1',
          task_id: 'workflow-task-1',
          task_type: 'local_workflow',
        },
      });

      await vi.waitFor(() => {
        expect(runtimeActivityEvents.at(-1)).toEqual(expect.objectContaining({
          state: 'idle',
          activeCount: 0,
        }));
      });
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });



  it.each(['hook', 'known-resume', 'statusline'] as const)('publishes unknown when required ordered history fails and preserves the admission error (%s)', async (ingress) => {
    const terminalHost = createTerminalHostFixture();
    const baselineFailure = Object.assign(new Error('required history unavailable'), {
      code: 'native_agent_terminal_transcript_follow_admission_failed',
    });
    const transcripts = createManualTranscriptFollowFixture();
    const followSource = vi.fn(async () => { throw baselineFailure; });
    const ctx = createPluginContextFixture(terminalHost.service, createEventsFixture().service, {
      transcripts: { ...transcripts.service, followSource },
    });
    const runtime = createClaudeUnifiedTerminalProviderOperations({
      ctx, directory: '/tmp/claude-project', happierSessionId: 'happy-unified-history-failed',
      hostPreference: 'zellij', launchEnv: {}, permissionMode: 'default',
      ...(ingress === 'known-resume' ? { launchIntent: { kind: 'resume_native' as const, providerSessionId: 'claude-provider-session-1' },
        knownProviderSession: { providerSessionId: 'claude-provider-session-1', transcriptPath: '/tmp/claude-provider-session-1.jsonl' } } : {}),
    });
    const activityEvents: AgentSessionRuntimeEvent[] = [];
    runtime.subscribeCanonicalAgentSessionEvents(event => activityEvents.push(event));
    try {
      const admission = (async () => {
        await runtime.startProviderSession();
        const hookRequest = vi.mocked(ctx.agentRuntime.sessionHooks.startServer).mock.calls[0]?.[0];
        if (!hookRequest?.onSessionHook) throw new Error('session hook server was not started');
        if (ingress === 'statusline') {
          await hookRequest.onStatuslineUpdate?.({
            session_id: 'claude-provider-session-1', transcript_path: '/tmp/claude-provider-session-1.jsonl',
            model: { id: 'claude-fable-5' },
          });
          // A fresh statusline supplies a candidate; its first native row proves
          // materialization before the ordered-source boundary can fail.
          return await transcripts.emitRow({ type: 'user', uuid: 'materialized-statusline-source',
            sessionId: 'claude-provider-session-1', message: { role: 'user', content: 'native prompt' } });
        }
        return await hookRequest.onSessionHook('claude-provider-session-1', {
          hook_event_name: 'SessionStart', session_id: 'claude-provider-session-1', source: 'resume',
          transcript_path: '/tmp/claude-provider-session-1.jsonl',
        });
      })();
      const admissionOutcome = admission.then(() => null, error => error);
      await vi.waitFor(() => expect(followSource).toHaveBeenCalled());
      expect(transcripts.service.fileFollow.follow).toHaveBeenCalled();
      expect(await admissionOutcome).toBe(baselineFailure);
      await vi.waitFor(() => expect(activityEvents.at(-1)).toMatchObject({
        kind: 'runtime-activity-snapshot', state: 'unknown', activeCount: 0,
      }));
      await expect(runtime.sendProviderTurnPrompt('later input must settle without readmission')).rejects.toBe(baselineFailure);
      expect(followSource).toHaveBeenCalledTimes(1);
    } finally { await runtime.disposeProviderSession(); }
  });

  it('reopens the exact completed workflow child through an authenticated SubagentStart hook', async () => {
    const terminalHost = createTerminalHostFixture();
    const historicalRows: JsonValue[] = [{
      type: 'assistant', session_id: 'claude-provider-session-1', uuid: 'hook-workflow', timestamp: '2026-01-02T03:04:04.000Z',
      message: { role: 'assistant', content: [{ type: 'tool_use', id: 'workflow', name: 'Workflow', input: { name: 'Parent' } }] },
    }, {
      type: 'assistant', session_id: 'claude-provider-session-1', uuid: 'hook-child-launch', timestamp: '2026-01-02T03:04:05.000Z',
      parent_tool_use_id: 'workflow',
      message: { role: 'assistant', content: ['a', 'b'].map(id => ({ type: 'tool_use', id, name: 'Agent', input: { description: id } })) },
    }];
    for (const id of ['a', 'b']) {
      historicalRows.push(id === 'a' ? { type: 'user', session_id: 'claude-provider-session-1', uuid: `hook-alias-${id}`,
        timestamp: '2026-01-02T03:04:06.000Z',
        message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'launched' }] },
        toolUseResult: { status: 'async_launched', agentId: `native-${id}` },
      } : { type: 'system', subtype: 'task_started', session_id: 'claude-provider-session-1', uuid: `hook-alias-${id}`,
        timestamp: '2026-01-02T03:04:06.000Z', task_id: `native-${id}`, tool_use_id: id, task_type: 'local_agent',
      }, { type: 'user', origin: { kind: 'task-notification' }, session_id: 'claude-provider-session-1',
        timestamp: '2026-01-02T03:04:07.000Z', uuid: `hook-complete-${id}`,
        message: { content: `<task-notification><task-id>native-${id}</task-id><status>completed</status></task-notification>` },
      });
    }
    const transcripts = createManualTranscriptFollowFixture(historicalRows);
    const records: unknown[] = [];
    let replayHistory: (() => Promise<void>) | undefined;
    const ctx = createPluginContextFixture(terminalHost.service, createEventsFixture().service, {
      transcripts: { ...transcripts.service, followSource: vi.fn(async () => {
        await replayHistory?.();
        return { dispose: vi.fn(async () => undefined) };
      }) },
      sessionWriteSystemRecord: vi.fn(async (request: Readonly<{ payload: unknown }>) => { records.push(request.payload); }),
    });
    const runtime = createClaudeUnifiedTerminalProviderOperations({
      ctx, directory: '/tmp/claude-project', happierSessionId: 'happy-unified-hook-resume',
      hostPreference: 'zellij', launchEnv: {}, permissionMode: 'default',
    });
    const activityEvents: AgentSessionRuntimeEvent[] = [];
    runtime.subscribeCanonicalAgentSessionEvents(event => activityEvents.push(event));
    try {
      await runtime.startProviderSession();
      const hookRequest = vi.mocked(ctx.agentRuntime.sessionHooks.startServer).mock.calls[0]?.[0];
      if (!hookRequest?.onSessionHook) throw new Error('session hook server was not started');
      replayHistory = async () => {
        // The real transport can receive a child restart while ordered historical import is pending.
        await hookRequest.onSessionHook?.('claude-provider-session-1', {
          hook_event_name: 'SubagentStart', session_id: 'claude-provider-session-1', agent_id: 'native-a',
        });
        for (const [index, row] of historicalRows.entries()) {
          await runtime.observeSourceTranscript({
            providerSessionId: 'claude-provider-session-1', sourceId: `history:${index}`, row,
            phase: 'initial_replay',
          });
        }
        expect(activityEvents.some(event => event.kind === 'runtime-activity-snapshot' && event.state === 'active')).toBe(false);
        expect(records).toHaveLength(0);
      };
      await hookRequest.onSessionHook('claude-provider-session-1', {
        hook_event_name: 'SessionStart', session_id: 'claude-provider-session-1', source: 'resume',
        transcript_path: '/tmp/claude-provider-session-1.jsonl',
      });
      await vi.waitFor(() => expect(activityEvents.at(-1)).toMatchObject({ state: 'active', activeCount: 1 }));
      await vi.waitFor(() => expect(records.at(-1)).toMatchObject({
        status: 'active', agents: [{ id: 'a', status: 'active' }, { id: 'b', status: 'complete' }],
      }));
      await hookRequest.onSessionHook('claude-provider-session-1', {
        hook_event_name: 'SubagentStart', session_id: 'claude-provider-session-1', agent_id: 'unknown-child',
      });
      // Unadmitted hook identities create no agent/run and cannot reopen a terminal row.
      expect(records.at(-1)).toMatchObject({ status: 'active', totalAgents: 2 });
      await transcripts.emitRow({ type: 'system', subtype: 'task_started', session_id: 'claude-provider-session-1',
        uuid: 'late-start', task_id: 'native-a', tool_use_id: 'a', task_type: 'local_agent',
      });
      expect(records.at(-1)).toMatchObject({ status: 'active' });
      await transcripts.emitRow({ type: 'system', subtype: 'task_notification', session_id: 'claude-provider-session-1',
        uuid: 'hook-resumed-complete', task_id: 'native-a', status: 'completed',
      });
      await vi.waitFor(() => expect(records.at(-1)).toMatchObject({ status: 'active', completedAgents: 2 }));
      await vi.waitFor(() => expect(activityEvents.at(-1)).toMatchObject({ state: 'idle', activeCount: 0 }));
      // The known foreground sibling resumes its roster without becoming background Activity.
      await hookRequest.onSessionHook('claude-provider-session-1', {
        hook_event_name: 'SubagentStart', session_id: 'claude-provider-session-1', agent_id: 'native-b',
      });
      await vi.waitFor(() => expect(records.at(-1)).toMatchObject({
        status: 'active', agents: [{ id: 'a', status: 'complete' }, { id: 'b', status: 'active' }],
      }));
      expect(activityEvents.at(-1)).toMatchObject({ state: 'idle', activeCount: 0 });


    } finally { await runtime.disposeProviderSession(); }
  });

  it('observes authenticated Agent hooks before sidechain identity routing', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const transcripts = createManualTranscriptFollowFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service, {
      transcripts: transcripts.service,
    });
    const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-hook-activity',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
      knownProviderSession: {
        providerSessionId: 'claude-provider-session-1',
        transcriptPath: '/tmp/claude-provider-session-1.jsonl',
      },
    })).operations;
    const runtimeActivityEvents: AgentSessionRuntimeEvent[] = [];
    runtime.subscribeCanonicalAgentSessionEvents((event) => runtimeActivityEvents.push(event));

    try {
      await runtime.startProviderSession();
      const hookRequest = vi.mocked(ctx.agentRuntime.sessionHooks.startServer).mock.calls[0]?.[0];
      if (!hookRequest?.onSessionHook) throw new Error('session hook server was not started');

      await hookRequest.onSessionHook('claude-provider-session-1', {
        hook_event_name: 'PostToolUse',
        session_id: 'claude-provider-session-1',
        tool_name: 'Agent',
        tool_response: { status: 'async_launched', agentId: 'agent-1' },
      });
      await vi.waitFor(() => {
        expect(runtimeActivityEvents.at(-1)).toEqual(expect.objectContaining({
          state: 'active', activeCount: 1,
        }));
      });

      await hookRequest.onSessionHook('claude-provider-session-1', {
        hook_event_name: 'SubagentStart',
        session_id: 'claude-provider-session-1',
        agent_id: 'unproven-sibling',
      });
      expect(runtimeActivityEvents.at(-1)).toEqual(expect.objectContaining({
        state: 'active', activeCount: 1,
      }));

      await hookRequest.onSessionHook('claude-provider-session-1', {
        hook_event_name: 'SubagentStop',
        session_id: 'claude-provider-session-1',
        agent_id: 'agent-1',
      });
      expect(runtimeActivityEvents.at(-1)).toMatchObject({ state: 'active', activeCount: 1 });
      await hookRequest.onSessionHook('claude-provider-session-1', {
        hook_event_name: 'PostToolUse', session_id: 'claude-provider-session-1',
        tool_name: 'TaskOutput', tool_input: { task_id: 'agent-1' },
        tool_response: { retrieval_status: 'success', task: { task_id: 'agent-1', status: 'completed' } },
      });
      await vi.waitFor(() => {
        expect(runtimeActivityEvents.at(-1)).toEqual(expect.objectContaining({
          state: 'idle', activeCount: 0,
        }));
      });
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('keeps sidechain hooks inert for Runtime Activity without changing foreground lifecycle', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const transcripts = createManualTranscriptFollowFixture();
    const writeStateField = vi.fn(async () => undefined);
    const dateNow = vi.spyOn(Date, 'now').mockReturnValue(1_000);
    const ctx = createPluginContextFixture(terminalHost.service, events.service, {
      transcripts: transcripts.service,
      sessionWriteStateField: writeStateField,
    });
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-sidechain-activity',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
      knownProviderSession: {
        providerSessionId: 'claude-provider-session-1',
        transcriptPath: '/tmp/claude-provider-session-1.jsonl',
      },
    }));
    const runtime = envelope.operations;
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      observeTerminalLifecycle(observation: unknown): Promise<void>;
      isTurnInFlight(): boolean;
    }>;
    const runtimeActivityEvents: AgentSessionRuntimeEvent[] = [];
    runtime.subscribeCanonicalAgentSessionEvents((event) => runtimeActivityEvents.push(event));

    try {
      await runtime.startProviderSession();
      dateNow.mockReturnValue(70_000);

      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'sidechain_activity',
        sidechainAgentId: 'agent-1',
        source: 'hook',
      });

      await vi.waitFor(() => {
        expect(runtimeActivityEvents.at(-1)).toEqual(expect.objectContaining({
          state: 'idle',
          activeCount: 0,
        }));
      });
      expect(nativeRuntime.isTurnInFlight()).toBe(false);

      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'sidechain_activity',
        sidechainAgentId: 'agent-1',
        source: 'hook',
      });
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'turn_failed',
        turnId: null,
        reason: 'stop_failure_hook',
        source: 'hook',
        sidechainAgentId: 'agent-1',
        detail: 'rate_limit',
      });

      await vi.waitFor(() => {
        expect(runtimeActivityEvents.at(-1)).toEqual(expect.objectContaining({
          state: 'idle',
          activeCount: 0,
        }));
      });
      expect(writeStateField).not.toHaveBeenCalledWith(expect.objectContaining({ fieldId: 'runtime.activity' }));
      expect(nativeRuntime.isTurnInFlight()).toBe(false);
    } finally {
      dateNow.mockRestore();
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('does not republish unchanged runtime activity from sidechain hooks for known sources', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const transcripts = createManualTranscriptFollowFixture();
    const writeStateField = vi.fn(async () => undefined);
    const dateNow = vi.spyOn(Date, 'now').mockReturnValue(1_000);
    const ctx = createPluginContextFixture(terminalHost.service, events.service, {
      transcripts: transcripts.service,
      sessionWriteStateField: writeStateField,
    });
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-sidechain-terminal-activity',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
      knownProviderSession: {
        providerSessionId: 'claude-provider-session-1',
        transcriptPath: '/tmp/claude-provider-session-1.jsonl',
      },
    }));
    const runtime = envelope.operations;
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      observeTerminalLifecycle(observation: unknown): Promise<void>;
      isTurnInFlight(): boolean;
    }>;
    const runtimeActivityEvents: AgentSessionRuntimeEvent[] = [];
    runtime.subscribeCanonicalAgentSessionEvents((event) => runtimeActivityEvents.push(event));

    try {
      await runtime.startProviderSession();
      await transcripts.emitRow({
        type: 'system',
        uuid: 'task-started-1',
        subtype: 'task_started',
        session_id: 'claude-provider-session-1',
        task_id: 'agent-1',
        task_type: 'local_workflow',
      });
      await vi.waitFor(() => {
        expect(runtimeActivityEvents.at(-1)).toEqual(expect.objectContaining({
          state: 'active',
          activeCount: 1,
        }));
      });

      writeStateField.mockClear();
      const eventsBeforeSidechainActivity = runtimeActivityEvents.length;
      dateNow.mockReturnValue(500_000);
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'sidechain_activity',
        sidechainAgentId: 'agent-1',
        source: 'hook',
      });
      await Promise.resolve();
      expect(runtimeActivityEvents).toHaveLength(eventsBeforeSidechainActivity);
      expect(writeStateField).not.toHaveBeenCalledWith(expect.objectContaining({ fieldId: 'runtime.activity' }));
      expect(nativeRuntime.isTurnInFlight()).toBe(false);
    } finally {
      dateNow.mockRestore();
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('does not let sidechain terminal hooks clear exact provider Activity', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const transcripts = createManualTranscriptFollowFixture();
    const writeStateField = vi.fn(async () => undefined);
    const dateNow = vi.spyOn(Date, 'now').mockReturnValue(1_000);
    const ctx = createPluginContextFixture(terminalHost.service, events.service, {
      transcripts: transcripts.service,
      sessionWriteStateField: writeStateField,
    });
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-sidechain-terminal-activity',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
      knownProviderSession: {
        providerSessionId: 'claude-provider-session-1',
        transcriptPath: '/tmp/claude-provider-session-1.jsonl',
      },
    }));
    const runtime = envelope.operations;
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      observeTerminalLifecycle(observation: unknown): Promise<void>;
      isTurnInFlight(): boolean;
    }>;
    const runtimeActivityEvents: AgentSessionRuntimeEvent[] = [];
    runtime.subscribeCanonicalAgentSessionEvents((event) => runtimeActivityEvents.push(event));

    try {
      await runtime.startProviderSession();
      await transcripts.emitRow({
        type: 'system',
        uuid: 'task-started-1',
        subtype: 'task_started',
        session_id: 'claude-provider-session-1',
        task_id: 'agent-1',
        task_type: 'local_workflow',
      });
      await vi.waitFor(() => {
        expect(runtimeActivityEvents.at(-1)).toEqual(expect.objectContaining({
          state: 'active',
          activeCount: 1,
        }));
      });

      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'sidechain_terminal',
        sidechainAgentId: 'agent-1',
        source: 'hook',
      });

      await vi.waitFor(() => {
        expect(runtimeActivityEvents.at(-1)).toEqual(expect.objectContaining({
          state: 'active',
          activeCount: 1,
        }));
      });
      expect(writeStateField).not.toHaveBeenCalledWith(expect.objectContaining({ fieldId: 'runtime.activity' }));
      expect(nativeRuntime.isTurnInFlight()).toBe(false);
    } finally {
      dateNow.mockRestore();
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('clears a terminal scheduled wake on the next authenticated prompt', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const transcripts = createManualTranscriptFollowFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service, {
      transcripts: transcripts.service,
    });
    const providerSessionId = 'claude-provider-session-1';
    const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-terminal-scheduled-wake',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
      knownProviderSession: {
        providerSessionId,
        transcriptPath: '/tmp/claude-provider-session-1.jsonl',
      },
    })).operations;
    const snapshots: AgentSessionRuntimeEvent[] = [];
    runtime.subscribeCanonicalAgentSessionEvents(event => {
      if (event.kind === 'runtime-activity-snapshot') snapshots.push(event);
    });

    try {
      await runtime.startProviderSession();
      const hookRequest = vi.mocked(ctx.agentRuntime.sessionHooks.startServer).mock.calls[0]?.[0];
      if (!hookRequest?.onSessionHook) throw new Error('session hook server was not started');

      await hookRequest.onSessionHook(providerSessionId, {
        hook_event_name: 'Stop',
        session_id: providerSessionId,
        session_crons: [{ id: 'loop', schedule: '*/5 * * * *', recurring: true, prompt: 'continue' }],
      });
      expect(snapshots.at(-1)).toMatchObject({ state: 'idle', activeCount: 0, scheduledWake: { pendingUntil: null } });

      await hookRequest.onSessionHook(providerSessionId, {
        hook_event_name: 'UserPromptSubmit',
        session_id: providerSessionId,
        prompt: 'continue',
      });
      expect(snapshots.at(-1)).toMatchObject({ state: 'idle', activeCount: 0 });
      expect(snapshots.at(-1)).not.toHaveProperty('scheduledWake');
    } finally {
      await runtime.resetOrDisposeRuntime();
    }
  });

  it('settles exact admitted tasks only from trusted native notification provenance', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const transcripts = createManualTranscriptFollowFixture();
    const writeStateField = vi.fn(async () => undefined);
    const ctx = createPluginContextFixture(terminalHost.service, events.service, {
      transcripts: transcripts.service,
      sessionWriteStateField: writeStateField,
    });
    const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-background-task-transcript',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
      knownProviderSession: {
        providerSessionId: 'claude-provider-session-1',
        transcriptPath: '/tmp/claude-provider-session-1.jsonl',
      },
    })).operations;
    const runtimeActivityEvents: AgentSessionRuntimeEvent[] = [];
    runtime.subscribeCanonicalAgentSessionEvents((event) => runtimeActivityEvents.push(event));

    try {
      await runtime.startProviderSession();

      await transcripts.emitRow({ type: 'system', uuid: 'known-bash-start', subtype: 'task_started',
        session_id: 'claude-provider-session-1', task_id: 'agent-2', task_type: 'local_bash' });
      await vi.waitFor(() => expect(runtimeActivityEvents.at(-1)).toMatchObject({ state: 'active', activeCount: 1 }));
      const xml = '<task-notification><task-id>agent-2</task-id><status>completed</status></task-notification>';
      await transcripts.emitRow({ type: 'user', uuid: 'copied-terminal-xml',
        sessionId: 'claude-provider-session-1', message: { content: xml } });
      expect(runtimeActivityEvents.filter(event => event.kind === 'runtime-activity-snapshot').at(-1)).toMatchObject({ state: 'active', activeCount: 1 });
      await transcripts.emitRow({ type: 'queue-operation', operation: 'enqueue', uuid: 'bare-queue-terminal',
        sessionId: 'claude-provider-session-1', timestamp: '2026-07-28T16:51:00.000Z', content: xml });
      expect(runtimeActivityEvents.filter(event => event.kind === 'runtime-activity-snapshot').at(-1)).toMatchObject({ state: 'active', activeCount: 1 });
      // Authenticated bound source provides the native session; no isMeta flag is present.
      await transcripts.emitRow({ type: 'user', uuid: 'native-terminal-xml',
        origin: { kind: 'task-notification' }, message: { content: xml } });
      await vi.waitFor(() => expect(runtimeActivityEvents.filter(event => event.kind === 'runtime-activity-snapshot').at(-1)).toMatchObject({ state: 'idle', activeCount: 0 }));
      expect(writeStateField).not.toHaveBeenCalledWith(expect.objectContaining({ fieldId: 'runtime.activity' }));
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('does not mint provider runtime activity from replayed raw transcript task rows', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const transcripts = createManualTranscriptFollowFixture();
    const writeStateField = vi.fn(async () => undefined);
    const ctx = createPluginContextFixture(terminalHost.service, events.service, {
      transcripts: transcripts.service,
      sessionWriteStateField: writeStateField,
    });
    const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-transcript-replay',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
      knownProviderSession: {
        providerSessionId: 'claude-provider-session-1',
        transcriptPath: '/tmp/claude-provider-session-1.jsonl',
      },
    })).operations;
    const runtimeActivityEvents: AgentSessionRuntimeEvent[] = [];
    runtime.subscribeCanonicalAgentSessionEvents((event) => runtimeActivityEvents.push(event));

    try {
      await runtime.startProviderSession();

      await transcripts.emitRow({
        type: 'system',
        uuid: 'replayed-task-started-1',
        subtype: 'task_started',
        session_id: 'claude-provider-session-1',
        task_id: 'replayed-agent-1',
        task_type: 'local_workflow',
        isReplay: true,
      });

      expect(runtimeActivityEvents.every((event) => event.kind !== 'runtime-activity-snapshot' || event.state !== 'active')).toBe(true);
      expect(writeStateField).not.toHaveBeenCalledWith(expect.objectContaining({ fieldId: 'runtime.activity' }));
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('confirms provider acceptance when transcript evidence arrives before terminal injection resolves', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-early-transcript',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    }));
    const runtime = envelope.operations;
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      setOnPromptAcceptedByProvider(
        handler: (info: Readonly<{ localIds?: readonly string[]; userMessageSeq: number | null; userMessageSeqs?: readonly number[] }>) => void,
      ): void;
    }>;
    const accepted: Array<{
      localIds?: readonly string[];
      userMessageSeq: number | null;
      userMessageSeqs?: readonly number[];
    }> = [];
    const runtimeEvents: unknown[] = [];
    nativeRuntime.setOnPromptAcceptedByProvider((info) => accepted.push({ ...info }));
    runtime.subscribeRuntimeEvents((event) => {
      runtimeEvents.push(event);
    });

    let transcriptEvent: Promise<void> | null = null;
    terminalHost.service.injectUserPrompt = vi.fn(async (_handle, input) => {
      const hookRequest = vi.mocked(ctx.agentRuntime.sessionHooks.startServer).mock.calls[0]?.[0];
      if (!hookRequest?.onSessionHook) throw new Error('session hook server was not started');
      await hookRequest.onSessionHook('claude-session-1', {
        hook_event_name: 'SessionStart',
        session_id: 'claude-session-1',
      });
      // Keep provider evidence asynchronous relative to the still-pending terminal injection.
      transcriptEvent = nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'prompt_submitted',
        promptText: input.text.replace(/\r\n/g, '\n'),
        turnId: 'early-transcript-turn',
        source: 'transcript',
      });
      await new Promise((resolve) => setTimeout(resolve, 25));
      return {
        status: 'injected',
        injectedAt: 123,
        bytesWritten: input.text.length,
        hostKind: terminalHost.handle.kind,
        hostSessionName: terminalHost.handle.sessionName,
        paneId: terminalHost.handle.paneId,
      };
    });

    try {
      runtime.beginTurnLifecycle();
      await runtime.sendTurnPrompt('hello\r\nclaude', {
        localId: 'local-early',
        localIds: ['local-early'],
        userMessageSeq: 971,
        userMessageSeqs: [971],
      });
      if (!transcriptEvent) {
        throw new Error('Expected transcript evidence to be emitted during injection');
      }
      await transcriptEvent;

      await vi.waitFor(() => {
        expect(accepted).toEqual([{
          localIds: ['local-early'],
          userMessageSeq: 971,
          userMessageSeqs: [971],
        }]);
      });
      expect(runtimeEvents.filter((event) => (event as { kind?: string }).kind === 'transcript-user-text')).toEqual([]);
    } finally {
      await envelope.operations.resetOrDisposeRuntime().catch(() => undefined);
    }
  });;;

  it('keeps exact hook acceptance when terminal verification later reports ambiguity and suppresses the provider JSONL echo', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-hook-before-ambiguous-verification',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    }));
    const runtime = envelope.operations;
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      observeTerminalLifecycle(observation: unknown): Promise<void>;
      setOnPromptAcceptedByProvider(
        handler: (info: Readonly<{
          localIds?: readonly string[];
          userMessageSeq: number | null;
          userMessageSeqs?: readonly number[];
        }>) => void,
      ): void;
    }>;
    const accepted: unknown[] = [];
    const runtimeEvents: unknown[] = [];
    nativeRuntime.setOnPromptAcceptedByProvider((info) => accepted.push({ ...info }));
    runtime.subscribeRuntimeEvents((event) => {
      runtimeEvents.push(event);
    });

    let hookEvent: Promise<void> | null = null;
    terminalHost.service.injectUserPrompt = vi.fn(async (_handle, input) => {
      hookEvent = nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'prompt_submitted',
        promptText: input.text,
        turnId: 'hook-prompt-id-46c53080',
        observedAtMs: 1_050,
        source: 'hook',
      });
      await new Promise((resolve) => setTimeout(resolve, 25));
      return {
        status: 'failed',
        reason: 'ambiguous_provider_acceptance',
        phase: 'after_enter_unknown',
        recoverable: false,
        duplicateRisk: 'possible',
        observedAt: 1_100,
        hostKind: terminalHost.handle.kind,
        hostSessionName: terminalHost.handle.sessionName,
        paneId: terminalHost.handle.paneId,
      };
    });

    const send = runtime.sendTurnPrompt('one durable Pending prompt', {
      localId: 'first-turn-mryokwj8-q5zwx1qqkl',
      localIds: ['first-turn-mryokwj8-q5zwx1qqkl'],
      userMessageSeq: 41,
      userMessageSeqs: [41],
    });

    try {
      await vi.waitFor(() => {
        expect(terminalHost.service.injectUserPrompt).toHaveBeenCalledTimes(1);
      });
      await vi.waitFor(() => {
        expect(accepted).toEqual([{
          localIds: ['first-turn-mryokwj8-q5zwx1qqkl'],
          userMessageSeq: 41,
          userMessageSeqs: [41],
        }]);
      });
      await send;
      await hookEvent;

      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'prompt_submitted',
        promptText: 'one durable Pending prompt',
        turnId: 'provider-jsonl-user-row-41a62770',
        observedAtMs: 1_200,
        source: 'transcript',
      });

      expect(runtimeEvents.filter((event) => (
        event as { kind?: string }
      ).kind === 'transcript-user-text')).toEqual([]);
    } finally {
      void send.catch(() => undefined);
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('accepts a known-resume Pending steer exactly once from the native queue transcript episode', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const transcripts = createManualTranscriptFollowFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    vi.mocked(ctx.agentRuntime.transcripts.fileFollow.follow)
      .mockImplementation(transcripts.service.fileFollow.follow);
    const nativeRuntime = createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-native-queued-command',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
      knownProviderSession: {
        providerSessionId: 'claude-provider-session-1',
        transcriptPath: '/tmp/claude-provider-session-1.jsonl',
      },
    });
    const envelope = expectRuntimeEnvelope(nativeRuntime);
    const runtime = envelope.operations;
    const accepted: Array<{
      localIds?: readonly string[];
      userMessageSeq: number | null;
      userMessageSeqs?: readonly number[];
    }> = [];

    try {
      await runtime.startProviderSession();
      expect(transcripts.service.fileFollow.follow).toHaveBeenCalledWith(expect.objectContaining({
        path: '/tmp/claude-provider-session-1.jsonl',
        startAt: 'end',
      }));

      await runtime.sendTurnPrompt('first prompt');
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'prompt_submitted',
        promptText: 'first prompt',
        observedAtMs: 123,
        source: 'hook',
      });
      nativeRuntime.setOnPromptAcceptedByProvider((info) => accepted.push({ ...info }));

      const steer = envelope.nativeRuntime.send(
        { v: 1, text: 'be more concise' },
        {
          deliverAs: 'steer',
          localInputId: 'pending-local-31',
          localInputIds: ['pending-local-31'],
          userMessageSeq: 31,
          userMessageSeqs: [31],
        },
      );
      await vi.waitFor(() => {
        expect(terminalHost.service.injectUserPrompt).toHaveBeenCalledTimes(2);
      });

      const enqueuedAt = new Date(Date.now() + 1_000).toISOString();
      const enqueue = {
        type: 'queue-operation',
        operation: 'enqueue',
        sessionId: 'claude-provider-session-1',
        content: 'be more concise',
        timestamp: enqueuedAt,
      } as const;
      const remove = {
        type: 'queue-operation',
        operation: 'remove',
        sessionId: 'claude-provider-session-1',
        content: 'be more concise',
        timestamp: new Date(Date.parse(enqueuedAt) + 1_000).toISOString(),
      } as const;
      await transcripts.emitRow(enqueue);
      await transcripts.emitRow(remove);
      expect(accepted).toEqual([]);

      const consumption = {
        type: 'attachment',
        uuid: 'queued-command-consumed-31',
        parentUuid: 'queued-command-parent-31',
        isSidechain: false,
        sessionId: 'claude-provider-session-1',
        timestamp: enqueuedAt,
        attachment: {
          type: 'queued_command',
          prompt: 'be more concise',
          commandMode: 'prompt',
          origin: { kind: 'human' },
          timestamp: enqueuedAt,
        },
      } as const;
      await transcripts.emitRow(consumption);
      await transcripts.emitRow(consumption);
      expect(accepted).toEqual([]);

      // The host releases native acceptance through its ordered source observer,
      // not the independent file-follow used to derive provider work state.
      await nativeRuntime.observeSourceTranscript({
        providerSessionId: 'claude-provider-session-1', sourceId: 'pending-enqueue-31', row: enqueue,
      });
      await nativeRuntime.observeSourceTranscript({
        providerSessionId: 'claude-provider-session-1', sourceId: 'pending-remove-31', row: remove,
      });
      expect(accepted).toEqual([]);
      await nativeRuntime.observeSourceTranscript({
        providerSessionId: 'claude-provider-session-1', sourceId: 'queued-command-consumed-31', row: consumption,
      });
      await nativeRuntime.observeSourceTranscript({
        providerSessionId: 'claude-provider-session-1', sourceId: 'queued-command-consumed-31', row: consumption,
      });

      await vi.waitFor(() => {
        expect(accepted).toEqual([{
          localIds: ['pending-local-31'],
          userMessageSeq: 31,
          userMessageSeqs: [31],
        }]);
      });
      expect(ctx.agentRuntime.sessionHooks.publishProviderTranscript).toHaveBeenCalledTimes(1);
      void steer;
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('publishes provider transcript user interrupts as turn cancellation instead of turn failure', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-abort',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    }));
    const runtime = envelope.operations;
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      observeTerminalLifecycle(observation: unknown): Promise<void>;
    }>;
    const runtimeEvents: unknown[] = [];
    runtime.subscribeRuntimeEvents((event) => {
      runtimeEvents.push(event);
    });

    try {
      await runtime.sendTurnPrompt('first prompt');
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'prompt_submitted',
        promptText: 'first prompt',
        observedAtMs: 123,
        source: 'hook',
      });
      const completion = runtime.waitForTurnCompletion();
      completion.catch(() => undefined);

      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'turn_aborted',
        turnId: null,
        reason: 'user_interrupt',
        detail: '[Request interrupted by user]',
        source: 'transcript',
      });

      await expect(completion).rejects.toThrow(/cancelled|interrupted/u);
      expect(runtimeEvents.filter((event) => (event as { kind?: string }).kind === 'turn-cancelled')).toHaveLength(1);
      expect(runtimeEvents.filter((event) => (event as { kind?: string }).kind === 'turn-failed')).toHaveLength(0);
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('keeps a non-compact active turn running across provider compaction completion', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-1',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    }));
    const runtime = envelope.operations;
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      observeTerminalLifecycle(observation: unknown): Promise<void>;
    }>;
    let completionSettled = false;
    const compactionEvents: unknown[] = [];
    runtime.subscribeRuntimeEvents((event) => { if (event.kind === 'context-compaction') compactionEvents.push(event); });

    try {
      await runtime.sendTurnPrompt('long running work');
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'prompt_submitted',
        promptText: 'long running work',
        observedAtMs: 123,
        source: 'hook',
      });

      const completion = runtime.waitForTurnCompletion().then(() => {
        completionSettled = true;
      });

      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'compaction_completed',
        source: 'transcript',
      });
      await Promise.resolve();
      expect(completionSettled).toBe(false);
      expect(compactionEvents).toEqual([]);

      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'completion_candidate',
      });
      await completion;
      expect(completionSettled).toBe(true);
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('dedupes repeated compact boundary lifecycle events by provider event id', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-1',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    }));
    const runtime = envelope.operations;
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      observeTerminalLifecycle(observation: unknown): Promise<void>;
    }>;
    const runtimeEvents: unknown[] = [];
    runtime.subscribeRuntimeEvents((event) => runtimeEvents.push(event));

    try {
      await runtime.sendTurnPrompt('/compact');
      const hookRequest = vi.mocked(ctx.agentRuntime.sessionHooks.startServer).mock.calls[0]?.[0];
      if (!hookRequest?.onSessionHook) throw new Error('session hook server was not started');
      await hookRequest.onSessionHook('claude-session-1', {
        hook_event_name: 'SessionStart',
        session_id: 'claude-session-1',
      });
      const completion = runtime.waitForTurnCompletion();

      const observation = {
        agentId: 'claude',
        type: 'compaction_completed',
        agentEventId: 'claude:compact_boundary:claude-session-1:compact-boundary-1',
        source: 'transcript',
      };
      await nativeRuntime.observeTerminalLifecycle(observation);
      await nativeRuntime.observeTerminalLifecycle(observation);

      await completion;
      expect(runtimeEvents.filter((event) => (event as { kind?: string }).kind === 'turn-complete')).toHaveLength(1);
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('does not treat a queued banner as terminal custody while the composer still has a draft', async () => {
    vi.useFakeTimers();
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-queued-banner-draft',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    }));
    const runtime = envelope.operations;
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      observeTerminalLifecycle(observation: unknown): Promise<void>;
      steerPrompt(prompt: string): Promise<void>;
    }>;

    try {
      await runtime.sendTurnPrompt('first prompt');
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'prompt_submitted',
        promptText: 'first prompt',
        observedAtMs: 123,
        source: 'hook',
      });

      let captureCount = 0;
      terminalHost.service.captureInputState = vi.fn(async () => {
        captureCount += 1;
        return {
          stable: true,
          currentInput: captureCount === 1
            ? '✻ Pondering… (esc to interrupt)\n│ > │'
            : [
              '✻ Pondering… (esc to interrupt)',
              'Press up to edit queued messages',
              '│ > be more concise │',
            ].join('\n'),
          observedAt: 200,
        };
      });

      const steer = nativeRuntime.steerPrompt('be more concise');
      await vi.advanceTimersByTimeAsync(0);
      expect(terminalHost.service.injectUserPrompt).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(400);

      await nativeRuntime.observeTerminalLifecycle({ agentId: 'claude', type: 'completion_candidate' });
      await vi.advanceTimersByTimeAsync(5_000);

      expect(terminalHost.service.injectUserPrompt).toHaveBeenCalledTimes(2);
      void steer;
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('keeps queued-banner custody pending while provider confirmation is absent', async () => {
    vi.useFakeTimers();
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-queued-banner-loss',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    }));
    const runtime = envelope.operations;
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      observeTerminalLifecycle(observation: unknown): Promise<void>;
      steerPrompt(prompt: string, options?: Readonly<{ userMessageSeq?: number | null }>): Promise<void>;
      setOnPromptDeliveryOutcome(handler: (outcome: Readonly<{
        type: 'custody_observed' | 'provider_accepted' | 'rejected_before_write' | 'possible_write';
        userMessageSeq: number | null;
      }>) => void): void;
    }>;
    const deliveryOutcomes: Array<{ type: string; userMessageSeq: number | null }> = [];
    const runtimeEvents: ClaudeProviderEvent[] = [];
    runtime.subscribeRuntimeEvents((event) => runtimeEvents.push(event));

    try {
      await runtime.sendTurnPrompt('first prompt');
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'prompt_submitted',
        promptText: 'first prompt',
        observedAtMs: 123,
        source: 'hook',
      });
      nativeRuntime.setOnPromptDeliveryOutcome((outcome) => deliveryOutcomes.push({ ...outcome }));

      let captureCount = 0;
      terminalHost.service.captureInputState = vi.fn(async () => {
        captureCount += 1;
        return {
          stable: true,
          currentInput: captureCount === 1
            ? '✻ Pondering… (esc to interrupt)\n│ > │'
            : [
              '✻ Pondering… (esc to interrupt)',
              'Press up to edit queued messages',
              '│ > │',
            ].join('\n'),
          observedAt: 200,
        };
      });

      const steer = envelope.nativeRuntime.send(
        { v: 1, text: 'be more concise' },
        { deliverAs: 'steer', userMessageSeq: 31 },
      );
      await vi.advanceTimersByTimeAsync(0);
      expect(terminalHost.service.injectUserPrompt).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(400);
      expect(deliveryOutcomes).toEqual([{
        type: 'custody_observed',
        userMessageSeq: 31,
        userMessageSeqs: [31],
      }]);
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude', type: 'prompt_submitted', source: 'hook',
        promptText: 'be more concise', acceptanceEvidenceId: 'prompt:queued-steer',
      });
      expect(deliveryOutcomes).toEqual([{
        type: 'custody_observed', userMessageSeq: 31, userMessageSeqs: [31],
      }]);
      expect(runtimeEvents.filter((event) => event.kind === 'transcript-user-text')).toEqual([]);
      await nativeRuntime.observeTerminalLifecycle({ agentId: 'claude', type: 'completion_candidate' });
      await vi.advanceTimersByTimeAsync(5_000);
      await Promise.resolve();
      expect(deliveryOutcomes).toEqual([
        { type: 'custody_observed', userMessageSeq: 31, userMessageSeqs: [31] },
      ]);
      void steer;
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('interrupts a current native queued input on a tmux host that declares an Escape interrupt', async () => {
    vi.useFakeTimers();
    const terminalHost = createTerminalHostFixture();
    Object.assign(terminalHost.handle, { kind: 'tmux' as const });
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-interrupt-and-run',
      hostPreference: 'tmux',
      launchEnv: {},
      permissionMode: 'default',
    }));
    const runtime = envelope.operations;
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      observeTerminalLifecycle(observation: unknown): Promise<void>;
      interruptPendingInputAndRun(request: Readonly<{
        localId: string;
        expectedStateAtMs?: number;
      }>): Promise<unknown>;
    }>;

    try {
      await runtime.sendTurnPrompt('first prompt');
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'prompt_submitted',
        promptText: 'first prompt',
        observedAtMs: 123,
        source: 'hook',
      });

      let captureCount = 0;
      terminalHost.service.captureInputState = vi.fn(async () => {
        captureCount += 1;
        return {
          stable: true,
          currentInput: captureCount === 1
            ? '✻ Pondering… (esc to interrupt)\n│ > │'
            : [
              '✻ Pondering… (esc to interrupt)',
              'Press up to edit queued messages',
              '│ > │',
            ].join('\n'),
          observedAt: 200,
        };
      });

      const queued = envelope.nativeRuntime.send(
        { v: 1, text: 'run this next' },
        {
          deliverAs: 'steer',
          localInputId: 'local-interrupt-and-run',
          localInputIds: ['local-interrupt-and-run'],
          userMessageSeq: 41,
        },
      );
      void queued.catch(() => undefined);
      await vi.advanceTimersByTimeAsync(400);

      await expect(nativeRuntime.interruptPendingInputAndRun({
        localId: 'local-interrupt-and-run',
      })).resolves.toMatchObject({
        ok: true,
        status: 'interrupted',
        localId: 'local-interrupt-and-run',
      });
      expect(terminalHost.service.interruptTurn).toHaveBeenCalledTimes(1);
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
      vi.useRealTimers();
    }
  });

  it('interrupts a current native queued input on zellij through the terminal-host contract', async () => {
    vi.useFakeTimers();
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-interrupt-and-run-zellij',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    }));
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      interruptPendingInputAndRun(request: Readonly<{ localId: string }>): Promise<unknown>;
    }>;

    try {
      await envelope.operations.sendTurnPrompt('first prompt');
      await envelope.nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'prompt_submitted',
        promptText: 'first prompt',
        observedAtMs: 123,
        source: 'hook',
      });

      let captureCount = 0;
      terminalHost.service.captureInputState = vi.fn(async () => {
        captureCount += 1;
        return {
          stable: true,
          currentInput: captureCount === 1
            ? '✻ Pondering… (esc to interrupt)\n│ > │'
            : [
              '✻ Pondering… (esc to interrupt)',
              'Press up to edit queued messages',
              '│ > │',
            ].join('\n'),
          observedAt: 200,
        };
      });

      const queued = envelope.nativeRuntime.send(
        { v: 1, text: 'run this next' },
        {
          deliverAs: 'steer',
          localInputId: 'local-interrupt-and-run',
          localInputIds: ['local-interrupt-and-run'],
          userMessageSeq: 42,
        },
      );
      void queued.catch(() => undefined);
      await vi.advanceTimersByTimeAsync(400);

      await expect(nativeRuntime.interruptPendingInputAndRun({
        localId: 'local-interrupt-and-run',
      })).resolves.toMatchObject({
        ok: true,
        status: 'interrupted',
        localId: 'local-interrupt-and-run',
      });
      expect(terminalHost.service.interruptTurn).toHaveBeenCalledTimes(1);
    } finally {
      await envelope.operations.resetOrDisposeRuntime().catch(() => undefined);
      vi.useRealTimers();
    }
  });

  it('settles queued-banner custody on dispose before provider acceptance', async () => {
    vi.useFakeTimers();
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-queued-banner-handback',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    }));
    const runtime = envelope.operations;
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      observeTerminalLifecycle(observation: unknown): Promise<void>;
      steerPrompt(prompt: string, options?: Readonly<{ userMessageSeq?: number | null }>): Promise<void>;
    }>;

    let steer: ReturnType<typeof envelope.nativeRuntime.send> | null = null;
    const steerSettled = vi.fn();
    try {
      await runtime.sendTurnPrompt('first prompt');
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'prompt_submitted',
        promptText: 'first prompt',
        observedAtMs: 123,
        source: 'hook',
      });

      let captureCount = 0;
      terminalHost.service.captureInputState = vi.fn(async () => {
        captureCount += 1;
        return {
          stable: true,
          currentInput: captureCount === 1
            ? '✻ Pondering… (esc to interrupt)\n│ > │'
            : [
              '✻ Pondering… (esc to interrupt)',
              'Press up to edit queued messages',
              '│ > │',
            ].join('\n'),
          observedAt: 200,
        };
      });

      steer = envelope.nativeRuntime.send(
        { v: 1, text: 'be more concise' },
        { deliverAs: 'steer', userMessageSeq: 31 },
      );
      void steer.then(steerSettled, steerSettled);
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(400);
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
    await steer;
    expect(steerSettled).toHaveBeenCalledTimes(1);
  });

  it('interrupts a current native queued input on a holder PTY that declares an Escape interrupt', async () => {
    vi.useFakeTimers();
    const terminalHost = createTerminalHostFixture();
    Object.assign(terminalHost.handle, { kind: 'pty' as const });
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-interrupt-and-run-pty',
      hostPreference: 'windows_console',
      launchEnv: {},
      permissionMode: 'default',
    }));
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      interruptPendingInputAndRun(request: Readonly<{ localId: string }>): Promise<unknown>;
    }>;

    try {
      await envelope.operations.sendTurnPrompt('first prompt');
      await envelope.nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'prompt_submitted',
        promptText: 'first prompt',
        observedAtMs: 123,
        source: 'hook',
      });

      let captureCount = 0;
      terminalHost.service.captureInputState = vi.fn(async () => {
        captureCount += 1;
        return {
          stable: true,
          currentInput: captureCount === 1
            ? '✻ Pondering… (esc to interrupt)\n│ > │'
            : [
              '✻ Pondering… (esc to interrupt)',
              'Press up to edit queued messages',
              '│ > │',
            ].join('\n'),
          observedAt: 200,
        };
      });

      const queued = envelope.nativeRuntime.send(
        { v: 1, text: 'run this next' },
        {
          deliverAs: 'steer',
          localInputId: 'local-interrupt-and-run',
          localInputIds: ['local-interrupt-and-run'],
          userMessageSeq: 42,
        },
      );
      void queued.catch(() => undefined);
      await vi.advanceTimersByTimeAsync(400);

      await expect(nativeRuntime.interruptPendingInputAndRun({
        localId: 'local-interrupt-and-run',
      })).resolves.toMatchObject({
        ok: true,
        status: 'interrupted',
        localId: 'local-interrupt-and-run',
      });
      expect(terminalHost.service.interruptTurn).toHaveBeenCalledTimes(1);
    } finally {
      await envelope.operations.resetOrDisposeRuntime().catch(() => undefined);
      vi.useRealTimers();
    }
  });

  it('keeps interrupt-and-run closed on a host that does not declare an Escape interrupt', async () => {
    vi.useFakeTimers();
    const terminalHost = createTerminalHostFixture();
    Object.assign(terminalHost.handle, { kind: 'tmux' as const });
    Object.assign(terminalHost.service, { interruptSendsEscape: () => false });
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-interrupt-and-run-undeclared',
      hostPreference: 'tmux',
      launchEnv: {},
      permissionMode: 'default',
    }));
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      interruptPendingInputAndRun(request: Readonly<{ localId: string }>): Promise<unknown>;
    }>;

    try {
      await envelope.operations.sendTurnPrompt('first prompt');
      await envelope.nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'prompt_submitted',
        promptText: 'first prompt',
        observedAtMs: 123,
        source: 'hook',
      });

      let captureCount = 0;
      terminalHost.service.captureInputState = vi.fn(async () => {
        captureCount += 1;
        return {
          stable: true,
          currentInput: captureCount === 1
            ? '✻ Pondering… (esc to interrupt)\n│ > │'
            : [
              '✻ Pondering… (esc to interrupt)',
              'Press up to edit queued messages',
              '│ > │',
            ].join('\n'),
          observedAt: 200,
        };
      });

      const queued = envelope.nativeRuntime.send(
        { v: 1, text: 'run this next' },
        {
          deliverAs: 'steer',
          localInputId: 'local-interrupt-and-run',
          localInputIds: ['local-interrupt-and-run'],
          userMessageSeq: 42,
        },
      );
      void queued.catch(() => undefined);
      await vi.advanceTimersByTimeAsync(400);

      await expect(nativeRuntime.interruptPendingInputAndRun({
        localId: 'local-interrupt-and-run',
      })).resolves.toMatchObject({
        ok: false,
        status: 'unsupported',
        localId: 'local-interrupt-and-run',
      });
      expect(terminalHost.service.interruptTurn).not.toHaveBeenCalled();
    } finally {
      await envelope.operations.resetOrDisposeRuntime().catch(() => undefined);
      vi.useRealTimers();
    }
  });
  it('refuses to steer when the screen shows a user draft (fail-closed veto)', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-1',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    }));
    const runtime = envelope.operations;
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      observeTerminalLifecycle(observation: unknown): Promise<void>;
      confirmProviderAcceptance(evidence?: Readonly<{ promptText?: string }>): Promise<boolean>;
      steerPrompt(prompt: string): Promise<void>;
    }>;

    try {
      await runtime.sendTurnPrompt('first prompt');
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'prompt_submitted',
        promptText: 'first prompt',
        observedAtMs: 123,
        source: 'hook',
      });

      terminalHost.service.captureInputState = vi.fn(async () => ({
        stable: true,
        currentInput: '✻ Pondering… (esc to interrupt)\n│ > user draft │',
        observedAt: 200,
      }));

      await expect(nativeRuntime.steerPrompt('be more concise')).rejects.toThrow(/steer/u);
      expect(terminalHost.service.injectUserPrompt).toHaveBeenCalledTimes(1);
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });;

  it.each([
    'Loading conversation...\nRendering resumed transcript history',
    'Do you trust the files in this folder?\n❯ 1. Yes, I trust this folder\n  2. No, exit',
    'Bypass Permissions mode\n❯ 1. No, exit\n  2. Yes, I accept',
  ])('retains the protected input until native readiness arrives after a long startup: %s', async (startupScreen) => {
    vi.useFakeTimers();
    const terminalHost = createTerminalHostFixture();
    let screen = startupScreen;
    terminalHost.service.captureInputState = vi.fn(async () => ({
      stable: true, currentInput: screen, observedAt: Date.now(),
    }));
    const runtime = createClaudeUnifiedTerminalTurnOperations({
      ctx: createPluginContextFixture(terminalHost.service, createEventsFixture().service),
      directory: '/tmp/claude-project', happierSessionId: 'late-native-ready',
      hostPreference: 'zellij', launchEnv: {}, permissionMode: 'default',
    });
    const { operations, nativeRuntime: sessionRuntime } = expectRuntimeEnvelope(runtime);
    const nativeRuntime = sessionRuntime as unknown as Pick<ClaudeUnifiedTerminalNativeRuntime,
      'setOnPromptAcceptedByProvider' | 'setOnPromptTerminallyRejectedBeforeProvider' | 'confirmProviderAcceptance'>;
    const accepted: unknown[] = [];
    const rejected: unknown[] = [];
    const runtimeEvents: unknown[] = [];
    nativeRuntime.setOnPromptAcceptedByProvider((info) => accepted.push(info));
    nativeRuntime.setOnPromptTerminallyRejectedBeforeProvider((info) => rejected.push(info));
    operations.subscribeRuntimeEvents((event) => runtimeEvents.push(event));
    try {
      operations.beginTurnLifecycle();
      await operations.sendTurnPrompt('protected workflow input', {
        localId: 'workflow-input-late-ready', localIds: ['workflow-input-late-ready'], userMessageSeq: null,
      });
      // The old 60-second ceiling must not decide a person's confirmation or native startup.
      await vi.advanceTimersByTimeAsync(65_000);
      expect(terminalHost.service.injectUserPrompt).not.toHaveBeenCalled();
      expect(rejected).toEqual([]);
      expect(runtimeEvents).not.toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'turn-failed' })]));

      screen = IDLE_COMPOSER;
      await vi.advanceTimersByTimeAsync(2_000);
      expect(terminalHost.service.injectUserPrompt).toHaveBeenCalledTimes(1);
      await expect(nativeRuntime.confirmProviderAcceptance()).resolves.toBe(true);
      expect(accepted).toEqual([expect.objectContaining({ localIds: ['workflow-input-late-ready'] })]);
      expect(rejected).toEqual([]);
    } finally {
      await operations.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('waits for the composer after SessionStart proves the host alive, then injects when ready', async () => {
    vi.useFakeTimers();
    const terminalHost = createTerminalHostFixture();
    terminalHost.service.captureInputState = vi.fn(async () => ({
      stable: true,
      currentInput: 'Loading conversation...\nRendering resumed transcript history',
      observedAt: 101,
    }));
    const sessionHooks = {
      ...createSessionHooksFixture().service,
      startServer: vi.fn(async () => ({
        port: 43123,
        stop: vi.fn(),
        dispose: vi.fn(async () => undefined),
      })),
      resolveForwarderAssets: vi.fn(async () => ({
        nodeExecutable: '/bin/node',
        sessionForwarderScript: '/app/session_hook_forwarder.cjs',
        permissionForwarderScript: '/app/permission_hook_forwarder.cjs',
      })),
      createPluginDir: vi.fn(async () => '/tmp/happier-claude-hook-plugin'),
      disposePluginDir: vi.fn(async () => undefined),
      publishProviderTranscript: vi.fn(async () => undefined),
    };
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service, { sessionHooks });
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-1',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
      startupReadiness: {
        pollIntervalMs: 100,
      },
    }));
    const runtime = envelope.operations;

    try {
      runtime.beginTurnLifecycle();
      await runtime.sendTurnPrompt('hello claude');

      // SessionStart hook = host-alive evidence (NOT injection readiness).
      const startServerOptions = sessionHooks.startServer.mock.calls[0]?.[0] as {
        onSessionHook: (providerSessionId: string, payload: unknown) => Promise<void>;
      };
      await startServerOptions.onSessionHook('claude-provider-session-1', {
        hook_event_name: 'SessionStart',
      });

      // SessionStart proves host liveness; input still waits for the native composer.
      // Native startup has no separate elapsed-time failure.
      await vi.advanceTimersByTimeAsync(3_000);
      expect(terminalHost.service.injectUserPrompt).not.toHaveBeenCalled();

      // The composer finally renders; the next poll injects.
      terminalHost.service.captureInputState = vi.fn(async () => ({
        stable: true,
        currentInput: '│ > │',
        observedAt: 4_000,
      }));
      await vi.advanceTimersByTimeAsync(500);
      expect(terminalHost.service.injectUserPrompt).toHaveBeenCalledTimes(1);
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('answers the startup resume-choice dialog from the configured auto preference before injection', async () => {
    vi.useFakeTimers();
    const terminalHost = createTerminalHostFixture();
    let resumeDialogResolved = false;
    terminalHost.service.captureInputState = vi.fn(async () => ({
      stable: true,
      currentInput: resumeDialogResolved ? IDLE_COMPOSER : RESUME_CHOICE_DIALOG,
      observedAt: Date.now(),
    }));
    const fakePort = createFakeControlPort({
      captures: [RESUME_CHOICE_DIALOG, IDLE_COMPOSER],
      onSendLiteralText: (text) => {
        if (text === '2') resumeDialogResolved = true;
      },
    });
    terminalHost.service.controlPort = vi.fn(async () => fakePort);
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-resume-auto',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
      resumeChoice: 'resume_full_session',
      tuiControl: { timings: { commandSettleMs: 0 } },
      startupReadiness: {
        pollIntervalMs: 100,
      },
    })).operations;

    try {
      runtime.beginTurnLifecycle();
      await runtime.sendTurnPrompt('hello claude');
      await vi.advanceTimersByTimeAsync(200);

      expect(fakePort.sentLiteral).toEqual(['2']);
      expect(fakePort.sentKeys).toEqual([]);
      expect(terminalHost.service.injectUserPrompt).toHaveBeenCalledTimes(1);
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('answers an orphan startup effort dialog before injecting the queued prompt', async () => {
    vi.useFakeTimers();
    const terminalHost = createTerminalHostFixture();
    let effortDialogResolved = false;
    terminalHost.service.captureInputState = vi.fn(async () => ({
      stable: true,
      currentInput: effortDialogResolved ? IDLE_COMPOSER : EFFORT_HIGH_DIALOG,
      observedAt: Date.now(),
    }));
    const fakePort = createFakeControlPort({
      captures: [EFFORT_HIGH_DIALOG, IDLE_COMPOSER],
      onSendLiteralText: (text) => {
        if (text === '1') effortDialogResolved = true;
      },
    });
    terminalHost.service.controlPort = vi.fn(async () => fakePort);
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-orphan-effort',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
      tuiControl: { timings: { commandSettleMs: 0 } },
      startupReadiness: {
        pollIntervalMs: 100,
      },
    })).operations;

    try {
      await runtime.updateSessionRuntimeConfig({
        configOption: { id: 'reasoning_effort', value: 'high' },
      });

      runtime.beginTurnLifecycle();
      await runtime.sendTurnPrompt('hello claude');
      await vi.advanceTimersByTimeAsync(200);

      expect(fakePort.sentLiteral).toEqual(['1']);
      expect(fakePort.sentKeys).toEqual([]);
      expect(terminalHost.service.injectUserPrompt).toHaveBeenCalledTimes(1);
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('publishes a user-action resume-choice question and keeps input queued while awaiting the answer', async () => {
    vi.useFakeTimers();
    const terminalHost = createTerminalHostFixture();
    let resumeDialogResolved = false;
    terminalHost.service.captureInputState = vi.fn(async () => ({
      stable: true,
      currentInput: resumeDialogResolved ? IDLE_COMPOSER : RESUME_CHOICE_DIALOG,
      observedAt: Date.now(),
    }));
    const fakePort = createFakeControlPort({
      captures: [RESUME_CHOICE_DIALOG, IDLE_COMPOSER],
      onSendLiteralText: (text) => {
        if (text === '2') resumeDialogResolved = true;
      },
    });
    terminalHost.service.controlPort = vi.fn(async () => fakePort);
    type ResumeChoiceDecision = Readonly<{ decision: 'approved'; answers: Readonly<Record<string, string>> }>;
    let resolveDecision: ((value: ResumeChoiceDecision) => void) | null = null;
    const requestDecision = vi.fn((_request: unknown, options?: Readonly<{ signal?: AbortSignal }>) => new Promise<ResumeChoiceDecision>((resolve, reject) => {
      resolveDecision = resolve;
      options?.signal?.addEventListener('abort', () => {
        reject(new Error('resume choice aborted'));
      });
    }));
    const events = createEventsFixture();
    const runtimeEvents: unknown[] = [];
    const ctx = createPluginContextFixture(terminalHost.service, events.service, {
      sessionPermissions: {
        requestDecision: withPermissionDecisionApplication(requestDecision),
        getMode: () => 'default',
      },
    });
    const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-resume-ask',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
      resumeChoice: 'ask_every_time',
      tuiControl: { timings: { commandSettleMs: 0 } },
      startupReadiness: {
        pollIntervalMs: 100,
      },
    })).operations;
    runtime.subscribeRuntimeEvents((event) => runtimeEvents.push(event));

    try {
      runtime.beginTurnLifecycle();
      await runtime.sendTurnPrompt('hello claude');
      await vi.advanceTimersByTimeAsync(5_000);

      expect(requestDecision).toHaveBeenCalledWith(expect.objectContaining({
        provider: 'claude',
        toolName: 'AskUserQuestion',
        input: expect.objectContaining({
          questions: [expect.objectContaining({ question: RESUME_CHOICE_QUESTION })],
        }),
      }), expect.objectContaining({ signal: expect.any(AbortSignal) }));
      expect(terminalHost.service.injectUserPrompt).not.toHaveBeenCalled();
      expect(runtimeEvents).not.toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'turn-failed' })]));

      resolveDecision?.({
        decision: 'approved',
        answers: { [RESUME_CHOICE_QUESTION]: 'Resume full session' },
      });
      await vi.advanceTimersByTimeAsync(300);

      expect(fakePort.sentLiteral).toEqual(['2']);
      expect(fakePort.sentKeys).toEqual([]);
      expect(terminalHost.service.injectUserPrompt).toHaveBeenCalledTimes(1);
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('does not interrupt the provider-owned native resume turn before exact terminal evidence', async () => {
    const terminalHost = createTerminalHostFixture();
    terminalHost.service.captureInputState = vi.fn(async () => ({
      stable: true,
      currentInput: IDLE_COMPOSER,
      observedAt: Date.now(),
    }));
    terminalHost.service.interruptTurn = vi.fn(async () => undefined);
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-resume-summary-compaction',
      hostPreference: 'zellij',
      launchEnv: {},
      launchIntent: { kind: 'resume_native', providerSessionId: 'claude-resume-summary-session' },
      permissionMode: 'default',
      resumeChoice: 'resume_from_summary',
      tuiControl: { timings: { commandSettleMs: 0 } },
      startupReadiness: {
        pollIntervalMs: 100,
      },
    }));
    const runtime = envelope.operations;
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      canInterruptForPendingInput(): boolean;
      observeTerminalLifecycle(observation: unknown): Promise<void>;
    }>;

    try {
      await runtime.startProviderSession();
      expect(nativeRuntime.canInterruptForPendingInput()).toBe(false);
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'completion_candidate',
        source: 'hook',
      });
      expect(nativeRuntime.canInterruptForPendingInput()).toBe(true);
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('answers a safeguard pause discovered by the stale-turn screen probe', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const terminalHost = createTerminalHostFixture();
    let currentScreen = IDLE_COMPOSER;
    terminalHost.service.captureInputState = vi.fn(async () => ({
      stable: true,
      currentInput: currentScreen,
      observedAt: Date.now(),
    }));
    const fakePort = createFakeControlPort({
      captures: [IDLE_COMPOSER, SAFEGUARD_PAUSE_DIALOG, IDLE_COMPOSER],
    });
    terminalHost.service.controlPort = vi.fn(async () => fakePort);
    const requestDecision = vi.fn(async () => ({
      decision: 'approved' as const,
      answers: { [SAFEGUARD_CHOICE_QUESTION]: 'Switch to Opus 4.8' },
    }));
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service, {
      sessionPermissions: {
        requestDecision: withPermissionDecisionApplication(requestDecision),
        getMode: () => 'default',
      },
    });
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-safeguard-stale',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
      tuiControl: { timings: { commandSettleMs: 0 } },
      staleTurnRecovery: { windowMs: 100, pollIntervalMs: 10 },
    }));
    const runtime = envelope.operations;
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      observeTerminalLifecycle(observation: unknown): Promise<void>;
      notifyPromptQueuedDuringTurn(): void;
    }>;

    try {
      await runtime.sendTurnPrompt('first prompt');
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'prompt_submitted',
        promptText: 'first prompt',
        observedAtMs: 1_000,
        source: 'hook',
      });
      const completion = runtime.waitForTurnCompletion();
      completion.catch(() => undefined);

      currentScreen = SAFEGUARD_PAUSE_DIALOG;
      nativeRuntime.notifyPromptQueuedDuringTurn();
      await vi.advanceTimersByTimeAsync(500);

      expect(requestDecision).toHaveBeenCalledWith(expect.objectContaining({
        provider: 'claude',
        toolName: 'AskUserQuestion',
        input: expect.objectContaining({
          questions: [expect.objectContaining({ question: SAFEGUARD_CHOICE_QUESTION })],
        }),
      }), expect.objectContaining({ signal: expect.any(AbortSignal) }));
      expect(fakePort.sentLiteral).toEqual(['1']);
      expect(fakePort.sentKeys).toEqual([]);
      expect(terminalHost.service.injectUserPrompt).toHaveBeenCalledTimes(1);
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('surfaces and answers a dialog that pops after the turn settles via the bounded turn-end idle probe', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const terminalHost = createTerminalHostFixture();
    let currentScreen = IDLE_COMPOSER;
    terminalHost.service.captureInputState = vi.fn(async () => ({
      stable: true,
      currentInput: currentScreen,
      observedAt: Date.now(),
    }));
    const fakePort = createFakeControlPort({
      captures: [SAFEGUARD_PAUSE_DIALOG, IDLE_COMPOSER],
    });
    terminalHost.service.controlPort = vi.fn(async () => fakePort);
    const requestDecision = vi.fn(async () => ({
      decision: 'approved' as const,
      answers: { [SAFEGUARD_CHOICE_QUESTION]: 'Switch to Opus 4.8' },
    }));
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service, {
      sessionPermissions: {
        requestDecision: withPermissionDecisionApplication(requestDecision),
        getMode: () => 'default',
      },
    });
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-turn-end-probe',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
      tuiControl: { timings: { commandSettleMs: 0 } },
      dialogResolution: { turnEndProbeDelaysMs: [0, 20] },
    }));
    const runtime = envelope.operations;
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      observeTerminalLifecycle(observation: unknown): Promise<void>;
    }>;

    try {
      await runtime.startProviderSession();
      // A terminal-origin turn runs and then settles; a queued control pops a dialog into the now
      // idle session with NO further screen observation from the readiness/stale-turn loops.
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'prompt_submitted',
        promptText: 'user typed directly in the terminal',
        observedAtMs: 1_000,
        source: 'hook',
      });
      currentScreen = SAFEGUARD_PAUSE_DIALOG;
      await nativeRuntime.observeTerminalLifecycle({ agentId: 'claude', type: 'completion_candidate' });
      await vi.advanceTimersByTimeAsync(50);

      expect(requestDecision).toHaveBeenCalledWith(expect.objectContaining({
        provider: 'claude',
        toolName: 'AskUserQuestion',
        input: expect.objectContaining({
          questions: [expect.objectContaining({ question: SAFEGUARD_CHOICE_QUESTION })],
        }),
      }), expect.objectContaining({ signal: expect.any(AbortSignal) }));
      expect(fakePort.sentLiteral).toEqual(['1']);
      expect(fakePort.sentKeys).toEqual([]);
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it.each(['publish once', 'stop on terminal decision', 'stop on next turn'] as const)('handles an initially unstable native Bash permission probe: %s', async (outcome) => {
    vi.useFakeTimers();
    const terminalHost = createTerminalHostFixture();
    const hooks = createSessionHooksFixture();
    const requestDecision = vi.fn((_request: unknown, options?: Readonly<{ signal?: AbortSignal }>) => new Promise<never>((_, reject) => {
      options?.signal?.addEventListener('abort', () => reject(new Error('dialog decision aborted')), { once: true });
    }));
    const ctx = createPluginContextFixture(terminalHost.service, createEventsFixture().service, {
      sessionHooks: hooks.service,
      sessionPermissions: { requestDecision, getMode: () => 'default' },
      toolExecution: { before: async ({ input }: { input: unknown }) => ({ status: 'continue', input }) },
    });
    terminalHost.service.controlPort = vi.fn(async () => createFakeControlPort({ captures: [IDLE_COMPOSER] }));
    const runtime = createClaudeUnifiedTerminalProviderOperations({
      ctx, directory: '/tmp/claude-project', happierSessionId: 'native-bash-approval',
      hostPreference: 'tmux', launchEnv: {}, permissionMode: 'default',
      dialogResolution: { turnEndProbeDelaysMs: [0, 20, 50] },
    });

    try {
      await runtime.startProviderSession();
      const server = hooks.service.startServer.mock.calls[0]?.[0];
      if (!server?.onSessionHook || !server.onPermissionHook) throw new Error('native permission hooks were not registered');
      const bash = {
        session_id: 'native-claude', tool_name: 'Bash',
        tool_input: { command: 'echo N4-APPROVED > n4-approved.txt', description: 'Write N4-APPROVED to n4-approved.txt' },
      };
      await server.onSessionHook('native-claude', { hook_event_name: 'PreToolUse', tool_use_id: 'toolu_n4_bash', ...bash });
      // The Claude 2.1.358 pane from the live reproduction, with the separator width shortened.
      const permissionScreen = [
        '──────────────────────────────', ' Bash command', ' Write N4-APPROVED to n4-approved.txt', '',
        '╌╌╌╌╌╌╌╌╌╌╌╌', ' echo N4-APPROVED > n4-approved.txt', '╌╌╌╌╌╌╌╌╌╌╌╌', '',
        ' Rule Bash from shared project settings says to ask.', ' /permissions to update rules', '',
        ' Do you want to proceed?', ' ❯ 1. Yes', '   2. No', '', ' tab to amend · esc to cancel',
      ].join('\n');
      const capture = vi.fn(async () => ({ stable: true, currentInput: permissionScreen, observedAt: Date.now() }))
        .mockResolvedValueOnce({ stable: false, currentInput: IDLE_COMPOSER, observedAt: Date.now() });
      terminalHost.service.captureInputState = capture;

      // PermissionRequest carries the tool input but no tool-use ID in the live payload.
      await server.onPermissionHook({ hook_event_name: 'PermissionRequest', ...bash });
      await vi.advanceTimersByTimeAsync(0);
      if (outcome === 'stop on terminal decision') {
        await server.onSessionHook('native-claude', { hook_event_name: 'PostToolUseFailure', tool_use_id: 'toolu_n4_bash', ...bash });
      } else if (outcome === 'stop on next turn') {
        await server.onSessionHook('native-claude', { hook_event_name: 'UserPromptSubmit', session_id: 'native-claude', prompt: 'Next turn' });
      }
      await vi.advanceTimersByTimeAsync(100);

      if (outcome === 'publish once') {
        expect(requestDecision).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
          toolName: 'Bash', input: expect.objectContaining({ command: bash.tool_input.command }),
          nativeChoices: expect.objectContaining({ choices: expect.arrayContaining([
            expect.objectContaining({ label: 'Yes', decision: 'approved' }),
          ]) }),
        }), expect.objectContaining({ signal: expect.any(AbortSignal) }));
        expect(capture).toHaveBeenCalledTimes(2);
      } else {
        expect(requestDecision).not.toHaveBeenCalled();
        expect(capture).toHaveBeenCalledTimes(1);
      }
    } finally {
      await runtime.disposeProviderSession();
    }
  });

  it('publishes one recognized dialog that appears only after successful slash-command injection', async () => {
    vi.useFakeTimers();
    const terminalHost = createTerminalHostFixture();
    let injectionCompleted = false;
    let currentScreen = IDLE_COMPOSER;
    let postInjectionScreenCaptures = 0;
    terminalHost.service.captureInputState = vi.fn(async () => {
      if (injectionCompleted) postInjectionScreenCaptures += 1;
      return {
        stable: true,
        currentInput: currentScreen,
        observedAt: Date.now(),
      };
    });
    terminalHost.service.injectUserPrompt = vi.fn(async (_handle, input) => {
      expect(input.text).toBe('/effort high');
      injectionCompleted = true;
      setTimeout(() => {
        currentScreen = EFFORT_HIGH_DIALOG;
      }, 1);
      return {
        status: 'injected' as const,
        injectedAt: Date.now(),
        bytesWritten: input.text.length,
        hostKind: terminalHost.handle.kind,
        hostSessionName: terminalHost.handle.sessionName,
        paneId: terminalHost.handle.paneId,
      };
    });
    terminalHost.service.controlPort = vi.fn(async () => createFakeControlPort({
      captures: [EFFORT_HIGH_DIALOG],
    }));
    const requestDecision = vi.fn((_request: unknown, options?: Readonly<{ signal?: AbortSignal }>) => new Promise((_, reject) => {
      options?.signal?.addEventListener('abort', () => reject(new Error('dialog decision aborted')));
    }));
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service, {
      sessionPermissions: {
        requestDecision: withPermissionDecisionApplication(requestDecision),
        getMode: () => 'default',
      },
    });
    const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-post-injection-dialog',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
      tuiControl: { timings: { commandSettleMs: 10 } },
    })).operations;

    try {
      await runtime.startProviderSession();
      const hookRequest = vi.mocked(ctx.agentRuntime.sessionHooks.startServer).mock.calls[0]?.[0];
      if (!hookRequest?.onSessionHook) throw new Error('Claude Unified session hook server was not started');
      await hookRequest.onSessionHook('claude-provider-session-1', {
        hook_event_name: 'SessionStart',
        session_id: 'claude-provider-session-1',
      });

      const send = runtime.sendTurnPrompt('/effort high', {
        localId: 'pending-effort-dialog-local-id',
        localIds: ['pending-effort-dialog-local-id'],
        userMessageSeq: 1,
        userMessageSeqs: [1],
      });
      await vi.advanceTimersByTimeAsync(20);
      await send;

      expect(terminalHost.service.injectUserPrompt).toHaveBeenCalledTimes(1);
      expect(postInjectionScreenCaptures).toBe(1);
      expect(requestDecision).toHaveBeenCalledTimes(1);
      expect(requestDecision).toHaveBeenCalledWith(expect.objectContaining({
        provider: 'claude',
        toolName: 'AskUserQuestion',
        input: expect.objectContaining({
          happierDialog: expect.objectContaining({
            kind: 'recognized',
            dialogId: 'effort_change',
          }),
        }),
      }), expect.objectContaining({ signal: expect.any(AbortSignal) }));
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('surfaces a nonblocking generic dialog on an authenticated primary PostToolUse hook', async () => {
    const terminalHost = createTerminalHostFixture();
    let currentScreen = IDLE_COMPOSER;
    terminalHost.service.captureInputState = vi.fn(async () => ({
      stable: true,
      currentInput: currentScreen,
      observedAt: Date.now(),
    }));
    const fakePort = createFakeControlPort({
      captures: [LSP_RECOMMENDATION_DIALOG, LSP_RECOMMENDATION_DIALOG],
    });
    terminalHost.service.controlPort = vi.fn(async () => fakePort);
    const requestDecision = vi.fn((_request: unknown, options?: Readonly<{ signal?: AbortSignal }>) => new Promise((_, reject) => {
      options?.signal?.addEventListener('abort', () => reject(new Error('dialog decision aborted')));
    }));
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service, {
      sessionPermissions: {
        requestDecision: withPermissionDecisionApplication(requestDecision),
        getMode: () => 'default',
      },
    });
    const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-lsp-hook-probe',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
      tuiControl: { timings: { commandSettleMs: 0 } },
    })).operations;

    try {
      await runtime.startProviderSession();
      const hookRequest = vi.mocked(ctx.agentRuntime.sessionHooks.startServer).mock.calls[0]?.[0];
      if (!hookRequest?.onSessionHook) throw new Error('Claude Unified session hook server was not started');

      currentScreen = LSP_RECOMMENDATION_DIALOG;
      await hookRequest.onSessionHook('claude-provider-session-1', {
        hook_event_name: 'PostToolUse',
        session_id: 'claude-provider-session-1',
        tool_use_id: 'toolu_main',
      });

      await vi.waitFor(() => {
        expect(requestDecision).toHaveBeenCalledWith(expect.objectContaining({
          provider: 'claude',
          toolName: 'AskUserQuestion',
          input: expect.objectContaining({
            questions: [expect.objectContaining({
              question: expect.stringContaining('Would you like to install this LSP plugin?'),
              options: expect.arrayContaining([
                expect.objectContaining({ label: 'Yes, install swift-lsp' }),
                expect.objectContaining({ label: 'Disable all LSP recommendations' }),
              ]),
            })],
          }),
        }), expect.objectContaining({ signal: expect.any(AbortSignal) }));
      });
      expect(fakePort.sentLiteral).toEqual([]);
      expect(fakePort.sentKeys).toEqual([]);
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('keeps a queued prompt in event-driven human wait while its exact dialog remains live', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const terminalHost = createTerminalHostFixture();
    let currentScreen = SAFEGUARD_PAUSE_DIALOG;
    terminalHost.service.captureInputState = vi.fn(async () => ({
      stable: true,
      currentInput: currentScreen,
      observedAt: Date.now(),
    }));
    const fakePort = createFakeControlPort({
      captures: [SAFEGUARD_PAUSE_DIALOG, IDLE_COMPOSER],
      onSendLiteralText: (text) => {
        if (text === '1') currentScreen = IDLE_COMPOSER;
      },
    });
    terminalHost.service.controlPort = vi.fn(async () => fakePort);
    type SafeguardDecision = Readonly<{ decision: 'approved'; answers: Readonly<Record<string, string>> }>;
    let resolveDecision: ((value: SafeguardDecision) => void) | null = null;
    const requestDecision = vi.fn((_request: unknown, options?: Readonly<{ signal?: AbortSignal }>) => new Promise<SafeguardDecision>((resolve, reject) => {
      resolveDecision = resolve;
      options?.signal?.addEventListener('abort', () => reject(new Error('safeguard decision aborted')));
    }));
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service, {
      sessionPermissions: {
        requestDecision: withPermissionDecisionApplication(requestDecision),
        getMode: () => 'default',
      },
    });
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-dialog-block',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
      tuiControl: { timings: { commandSettleMs: 0 } },
      startupReadiness: {
        pollIntervalMs: 100,
      },
    }));
    const runtime = envelope.operations;
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      setOnPromptTerminallyRejectedBeforeProvider(
        handler: (info: Readonly<{
          localIds?: readonly string[];
          userMessageSeq: number | null;
          deliveryBlockedReason?: string;
        }>) => void,
      ): void;
    }>;
    const rejected: Array<{ localIds?: readonly string[]; deliveryBlockedReason?: string }> = [];
    nativeRuntime.setOnPromptTerminallyRejectedBeforeProvider((info) => rejected.push({ ...info }));

    try {
      runtime.beginTurnLifecycle();
      const promptDelivery = runtime.sendTurnPrompt('queued behind a blocking dialog', {
        localId: 'local-dialog-block',
        localIds: ['local-dialog-block'],
        userMessageSeq: null,
      });
      await vi.advanceTimersByTimeAsync(5_000);

      expect(requestDecision).toHaveBeenCalledWith(expect.objectContaining({
        toolName: 'AskUserQuestion',
        input: expect.objectContaining({
          questions: [expect.objectContaining({ question: SAFEGUARD_CHOICE_QUESTION })],
        }),
      }), expect.objectContaining({ signal: expect.any(AbortSignal) }));
      expect(rejected).toEqual([]);
      expect(terminalHost.service.injectUserPrompt).not.toHaveBeenCalled();

      resolveDecision?.({
        decision: 'approved',
        answers: { [SAFEGUARD_CHOICE_QUESTION]: 'Switch to Opus 4.8' },
      });
      await vi.advanceTimersByTimeAsync(300);
      await promptDelivery;

      expect(fakePort.sentLiteral).toEqual(['1']);
      expect(fakePort.sentKeys).toEqual([]);
      expect(terminalHost.service.injectUserPrompt).toHaveBeenCalledTimes(1);
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('continues the same retained head once a generic dialog disappears without a runtime-config outcome', async () => {
    // The vanished-dialog path debounces one command-settle window and re-captures before it
    // cancels the outstanding decision; the test owns that window so it can drive the fake clock.
    const DIALOG_SETTLE_MS = 50;
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const terminalHost = createTerminalHostFixture();
    let currentScreen = GENERIC_CONFIRMATION_DIALOG;
    terminalHost.service.captureInputState = vi.fn(async () => ({
      stable: true,
      currentInput: currentScreen,
      observedAt: Date.now(),
    }));
    terminalHost.service.controlPort = vi.fn(async () => createFakeControlPort({ captures: [] }));
    const requestDecision = vi.fn((_request: unknown, options?: Readonly<{ signal?: AbortSignal }>) => new Promise((_, reject) => {
      options?.signal?.addEventListener('abort', () => reject(new Error('generic dialog decision aborted')));
    }));
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service, {
      sessionPermissions: {
        requestDecision: withPermissionDecisionApplication(requestDecision),
        getMode: () => 'default',
      },
    });
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-generic-dialog-retained-head',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
      tuiControl: { timings: { commandSettleMs: DIALOG_SETTLE_MS } },
    }));
    const runtime = envelope.operations;
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      setOnPromptTerminallyRejectedBeforeProvider(
        handler: (info: Readonly<{ localIds?: readonly string[]; deliveryBlockedReason?: string }>) => void,
      ): void;
      setOnPromptDeliveryBlockerCleared(
        handler: (info?: Readonly<{ deliveryBlockedReason?: string }>) => void,
      ): void;
      confirmProviderAcceptance(): Promise<boolean>;
    }>;
    const rejected: Array<{ localIds?: readonly string[]; deliveryBlockedReason?: string }> = [];
    const cleared: Array<{ deliveryBlockedReason?: string }> = [];
    nativeRuntime.setOnPromptTerminallyRejectedBeforeProvider((info) => rejected.push({ ...info }));
    nativeRuntime.setOnPromptDeliveryBlockerCleared((info) => cleared.push({ ...info }));

    try {
      runtime.beginTurnLifecycle();
      await runtime.sendTurnPrompt('exact prompt behind generic dialog', {
        localId: 'local-generic-dialog-retained-head',
        localIds: ['local-generic-dialog-retained-head'],
        userMessageSeq: null,
      });
      await runtime.startProviderSession();
      await vi.advanceTimersByTimeAsync(65_000);
      await runtime.startProviderSession();

      expect(rejected).toEqual([]);
      expect(terminalHost.service.injectUserPrompt).not.toHaveBeenCalled();

      currentScreen = IDLE_COMPOSER;
      await Promise.all([
        runtime.startProviderSession(),
        vi.advanceTimersByTimeAsync(DIALOG_SETTLE_MS),
      ]);
      await runtime.startProviderSession();
      await vi.advanceTimersByTimeAsync(0);

      expect(cleared).toEqual([]);
      expect(terminalHost.service.injectUserPrompt).toHaveBeenCalledTimes(1);
      expect(terminalHost.service.injectUserPrompt).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ text: 'exact prompt behind generic dialog' }),
      );
      await expect(nativeRuntime.confirmProviderAcceptance()).resolves.toBe(true);
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it.each(['pane_dead', 'startup_refusal'] as const)(
    'settles an admitted input and its existing waiter after definitive readiness failure: %s',
    async (evidence) => {
      vi.useFakeTimers();
      vi.setSystemTime(1_000);
      const terminalHost = createTerminalHostFixture();
      let failed = false;
      terminalHost.service.evaluateLiveness = vi.fn(async () => ({
        paneAlive: !(failed && evidence === 'pane_dead'),
        ...(failed && evidence === 'pane_dead' ? { paneDead: true } : {}),
        observedAt: Date.now(),
      }));
      terminalHost.service.captureInputState = vi.fn(async () => ({
        stable: true,
        observedAt: Date.now(),
        currentInput: failed && evidence === 'startup_refusal'
          ? 'Claude is running as a background session. Stop it first.'
          : 'Loading Claude...',
      }));
      const operations = createClaudeUnifiedTerminalProviderOperations({
        ctx: createPluginContextFixture(terminalHost.service, createEventsFixture().service),
        directory: '/tmp/claude-project', happierSessionId: 'late-readiness-failure',
        hostPreference: 'zellij', launchEnv: {}, permissionMode: 'default',
      });
      const session = createClaudeNativeSessionRuntimeFromOperations(operations, {
        kind: 'create', sessionId: 'late-readiness-failure', cwd: '/tmp/claude-project',
      }, { session: { services: {
        activeInput: { bind: () => ({ dispose() {} }) }, models: { bind: () => ({ dispose() {} }) },
      } } } as unknown as AgentSessionRuntimeContext);
      const observed: AgentSessionRuntimeEvent[] = [];
      session.watch(event => observed.push(event));
      let waiterState: 'pending' | 'resolved' | 'rejected' = 'pending';
      let waiterError: unknown;
      try {
        await expect(session.send({
          inputIds: ['protected-input'], input: { text: 'protected original prompt' },
          delivery: { kind: 'newTurn', turnId: 'protected-turn' },
        })).resolves.toEqual({ status: 'admitted' });
        const waiter = operations.waitForProviderTurnCompletion().then(
          () => { waiterState = 'resolved'; },
          error => { waiterState = 'rejected'; waiterError = error; },
        );
        await vi.advanceTimersByTimeAsync(1_000);
        expect(waiterState).toBe('pending');
        expect(observed.filter(event => event.kind === 'input-rejected')).toEqual([]);

        failed = true;
        await vi.advanceTimersByTimeAsync(1_000);
        expect(waiterState).toBe('rejected');
        await waiter;
        expect(waiterError).toMatchObject({
          code: 'claude_unified_terminal_injection_failed', failureState: 'failed_terminal',
        });
        await expect(operations.waitForProviderTurnCompletion()).rejects.toBe(waiterError);
        expect(observed.filter(event => event.kind === 'input-rejected')).toEqual([
          expect.objectContaining({ inputIds: ['protected-input'] }),
        ]);
        expect(observed.filter(event => event.kind === 'input-accepted'
          || event.kind === 'input-custody-unknown' || event.kind === 'turn-failed'
          || event.kind === 'turn-cancelled' || event.kind === 'turn-complete')).toEqual([]);
        await expect(session.cancel({ turnId: 'unrelated-turn' })).resolves.toEqual({ status: 'notRunning' });

        // Native hosts need not have an exit subscription. A later exit, when available,
        // must not invent another failed turn after this exact input was rejected.
        await operations.observeTerminalLifecycle({
          agentId: 'claude', type: 'process_exited', exitCode: 1, signal: null,
        });
        await vi.advanceTimersByTimeAsync(1_000);
        expect(observed.filter(event => event.kind === 'input-rejected')).toHaveLength(1);
        expect(observed.filter(event => event.kind === 'turn-failed'
          || event.kind === 'turn-cancelled' || event.kind === 'turn-complete')).toEqual([]);
        expect(terminalHost.service.injectUserPrompt).not.toHaveBeenCalled();
      } finally {
        await session.dispose();
        vi.useRealTimers();
      }
    },
  );

  it('fails the turn when terminal liveness reports a dead pane before injection', async () => {
    const terminalHost = createTerminalHostFixture();
    terminalHost.service.evaluateLiveness = vi.fn(async () => ({
      paneAlive: false,
      paneDead: true,
      observedAt: 101,
    }));
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-1',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    })).operations;

    try {
      runtime.beginTurnLifecycle();
      await runtime.sendTurnPrompt('hello claude');

      expect(terminalHost.service.injectUserPrompt).not.toHaveBeenCalled();
      await expect(runtime.waitForTurnCompletion()).rejects.toThrow(/awaiting provider acceptance/u);
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('surfaces a failed terminal turn before provider acceptance and does not replay the injected prompt', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-terminal-failed-before-acceptance',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    }));
    const runtime = envelope.operations;
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      observeTerminalLifecycle(observation: unknown): Promise<void>;
    }>;
    const runtimeEvents: unknown[] = [];
    runtime.subscribeRuntimeEvents((event) => {
      runtimeEvents.push(event);
    });

    try {
      runtime.beginTurnLifecycle();
      await runtime.sendTurnPrompt('terminal fails before provider acceptance', {
        localId: 'local-terminal-failed-before-acceptance',
        localIds: ['local-terminal-failed-before-acceptance'],
        userMessageSeq: null,
      });
      expect(terminalHost.service.injectUserPrompt).toHaveBeenCalledTimes(1);

      const completion = runtime.waitForTurnCompletion();
      completion.catch(() => undefined);
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'turn_failed',
        turnId: null,
        reason: 'stop_failure_hook',
        detail: 'terminal failed before provider acceptance',
        source: 'hook',
      });

      await expect(completion).rejects.toThrow(/terminal failed before provider acceptance|awaiting provider acceptance/u);
      const failedEvent = runtimeEvents.find(
        (event): event is Readonly<{ kind: string; turnId: string }> =>
          typeof event === 'object' && event !== null
          && (event as { kind?: unknown }).kind === 'turn-failed'
          && typeof (event as { turnId?: unknown }).turnId === 'string',
      );
      expect(failedEvent).toBeTruthy();
      expect(runtimeEvents).toEqual(expect.arrayContaining([
        expect.objectContaining({
          kind: 'turn-start',
          sessionId: 'happy-session-terminal-failed-before-acceptance',
          turnId: failedEvent?.turnId,
        }),
        expect.objectContaining({
          kind: 'turn-failed',
          sessionId: 'happy-session-terminal-failed-before-acceptance',
          turnId: failedEvent?.turnId,
        }),
      ]));

      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('does not replay an injected prompt when pending delivery drains before the failed terminal turn', async () => {
    let pendingDeliveryDrainedWithoutProviderAcceptance = false;
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service, {
      sessionHasProviderAcceptedUserMessageDelivery: vi.fn(() => pendingDeliveryDrainedWithoutProviderAcceptance),
    });
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-terminal-failed-after-pending-drain',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    }));
    const runtime = envelope.operations;
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      observeTerminalLifecycle(observation: unknown): Promise<void>;
    }>;

    try {
      runtime.beginTurnLifecycle();
      await runtime.sendTurnPrompt('terminal fails after pending delivery drained', {
        localId: 'local-terminal-failed-after-pending-drain',
        localIds: ['local-terminal-failed-after-pending-drain'],
        userMessageSeq: null,
      });
      expect(terminalHost.service.injectUserPrompt).toHaveBeenCalledTimes(1);

      const completion = runtime.waitForTurnCompletion();
      completion.catch(() => undefined);
      pendingDeliveryDrainedWithoutProviderAcceptance = true;
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'turn_failed',
        turnId: null,
        reason: 'stop_failure_hook',
        detail: 'terminal failed after pending delivery drained',
        source: 'hook',
      });

      await expect(completion).rejects.toThrow(/terminal failed after pending delivery drained|awaiting provider acceptance/u);
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });;

  it('does not run a fatal idle-readiness watchdog after provider acceptance', async () => {
    vi.useFakeTimers();
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-1',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    }));
    const runtime = envelope.operations;
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      observeTerminalLifecycle(observation: unknown): Promise<void>;
    }>;
    let completionSettled = false;

    try {
      await runtime.sendTurnPrompt('accepted before idle readiness');
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'prompt_submitted',
        promptText: 'accepted before idle readiness',
        observedAtMs: 123,
        source: 'hook',
      });

      const completion = runtime.waitForTurnCompletion().then(() => {
        completionSettled = true;
      });
      await vi.advanceTimersByTimeAsync(60_000);

      expect(completionSettled).toBe(false);
      expect(terminalHost.service.evaluateLiveness).toHaveBeenCalledTimes(1);

      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'completion_candidate',
      });
      await completion;
      expect(completionSettled).toBe(true);
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('publishes canonical turn-start, throttled active-turn progress, and turn-complete events', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-1',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    }));
    const runtime = envelope.operations;
    const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
      observeTerminalLifecycle(observation: unknown): Promise<void>;
    }>;
    const runtimeEvents: unknown[] = [];
    const unsubscribe = runtime.subscribeRuntimeEvents((event) => {
      runtimeEvents.push(event);
    });

    try {
      await runtime.sendTurnPrompt('long running work');
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'prompt_submitted',
        promptText: 'long running work',
        observedAtMs: 1_000,
        source: 'hook',
      });

      await vi.advanceTimersByTimeAsync(59_000);
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'completion_candidate_invalidated',
      });
      expect(runtimeEvents.filter((event) => (event as { kind?: string }).kind === 'turn-progress')).toHaveLength(0);

      await vi.advanceTimersByTimeAsync(1_001);
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'completion_candidate_invalidated',
      });
      const progressEvents = runtimeEvents.filter((event) => (event as { kind?: string }).kind === 'turn-progress');
      expect(progressEvents).toHaveLength(1);
      expect(progressEvents[0]).toEqual(expect.objectContaining({
        kind: 'turn-progress',
        sessionId: 'happy-session-1',
        turnId: expect.stringContaining('happy-session-1'),
        emittedAtMs: 61_001,
      }));
      const turnId = (progressEvents[0] as { turnId: string }).turnId;
      expect(runtimeEvents.filter((event) => (event as { kind?: string }).kind === 'turn-start')).toEqual([
        expect.objectContaining({
          kind: 'turn-start',
          sessionId: 'happy-session-1',
          turnId,
          emittedAtMs: 1_000,
        }),
      ]);

      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'completion_candidate',
      });
      expect(runtimeEvents.filter((event) => (event as { kind?: string }).kind === 'turn-complete')).toEqual([
        expect.objectContaining({
          kind: 'turn-complete',
          sessionId: 'happy-session-1',
          turnId,
          emittedAtMs: 61_001,
        }),
      ]);
      await vi.advanceTimersByTimeAsync(61_000);
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'completion_candidate_invalidated',
      });
      await vi.advanceTimersByTimeAsync(61_000);
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'completion_candidate_invalidated',
      });
      expect(runtimeEvents.filter((event) => (event as { kind?: string }).kind === 'turn-progress')).toHaveLength(1);
    } finally {
      unsubscribe();
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('does not let a delayed task notification retain the provisional native-resume turn', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-1',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
      knownProviderSession: {
        providerSessionId: 'claude-resume-1',
        transcriptPath: '/tmp/claude-resume-1.jsonl',
      },
      launchIntent: {
        kind: 'resume_native',
        providerSessionId: 'claude-resume-1',
      },
    }));
    const runtime = envelope.operations;
    const runtimeEvents: Array<{ kind?: string }> = [];
    runtime.subscribeRuntimeEvents((event) => runtimeEvents.push(event));

    try {
      await runtime.startProviderSession();
      expect(runtimeEvents.filter((event) => event.kind === 'turn-start')).toHaveLength(1);

      const hookRequest = vi.mocked(ctx.agentRuntime.sessionHooks.startServer).mock.calls[0]?.[0];
      if (!hookRequest?.onSessionHook) throw new Error('session hook server was not started');
      await hookRequest.onSessionHook('claude-resume-1', {
        hook_event_name: 'SessionStart',
        session_id: 'claude-resume-1',
        source: 'resume',
        transcript_path: '/tmp/claude-resume-1.jsonl',
      });
      await vi.advanceTimersByTimeAsync(799);
      expect(runtimeEvents.filter((event) => event.kind === 'turn-cancelled')).toHaveLength(0);

      await hookRequest.onSessionHook('claude-resume-1', {
        hook_event_name: 'UserPromptSubmit',
        session_id: 'claude-resume-1',
        prompt: '<task-notification><task-id>agent_1</task-id><status>completed</status></task-notification>',
      });
      await vi.advanceTimersByTimeAsync(800);

      expect(runtimeEvents.filter((event) => event.kind === 'turn-start')).toHaveLength(1);
      expect(runtimeEvents.filter((event) => event.kind === 'turn-cancelled')).toHaveLength(1);
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('cancels an idle explicit-resume barrier only after SessionStart, writable readiness, and one terminal quiet window', async () => {
    vi.useFakeTimers();
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-1',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
      launchIntent: {
        kind: 'resume_native',
        providerSessionId: 'claude-resume-idle',
      },
    }));
    const runtime = envelope.operations;
    const runtimeEvents: Array<{ kind?: string }> = [];
    runtime.subscribeRuntimeEvents((event) => runtimeEvents.push(event));

    try {
      await runtime.startProviderSession();
      await vi.advanceTimersByTimeAsync(5_000);
      expect(runtimeEvents.filter((event) => event.kind === 'turn-cancelled')).toHaveLength(0);

      const hookRequest = vi.mocked(ctx.agentRuntime.sessionHooks.startServer).mock.calls[0]?.[0];
      if (!hookRequest?.onSessionHook) throw new Error('session hook server was not started');
      await hookRequest.onSessionHook('claude-resume-idle', {
        hook_event_name: 'SessionStart',
        session_id: 'claude-resume-idle',
        source: 'resume',
        transcript_path: '/tmp/claude-resume-idle.jsonl',
      });
      await vi.advanceTimersByTimeAsync(799);
      expect(runtimeEvents.filter((event) => event.kind === 'turn-cancelled')).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(1);
      expect(runtimeEvents.filter((event) => event.kind === 'turn-cancelled')).toHaveLength(1);
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('cancels an explicit-resume barrier when startup waits for a human before SessionStart', async () => {
    const terminalHost = createTerminalHostFixture();
    terminalHost.service.captureInputState = vi.fn(async () => ({
      stable: true,
      currentInput: SAFEGUARD_PAUSE_DIALOG,
      observedAt: Date.now(),
    }));
    terminalHost.service.controlPort = vi.fn(async () => createFakeControlPort({
      captures: [SAFEGUARD_PAUSE_DIALOG],
    }));
    const requestDecision = vi.fn((_request: unknown, options?: Readonly<{ signal?: AbortSignal }>) => new Promise((_, reject) => {
      options?.signal?.addEventListener('abort', () => reject(new Error('startup decision aborted')));
    }));
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service, {
      sessionPermissions: {
        requestDecision: withPermissionDecisionApplication(requestDecision),
        getMode: () => 'default',
      },
    });
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-resume-human-wait',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
      launchIntent: {
        kind: 'resume_native',
        providerSessionId: 'claude-resume-human-wait',
      },
    }));
    const runtimeEvents: Array<{ kind?: string; reason?: string }> = [];
    envelope.operations.subscribeRuntimeEvents((event) => runtimeEvents.push(event));

    try {
      await envelope.operations.startProviderSession();

      await vi.waitFor(() => expect(requestDecision).toHaveBeenCalledTimes(1));
      expect(runtimeEvents.filter((event) => event.kind === 'turn-start')).toHaveLength(1);
      expect(runtimeEvents.filter((event) => event.kind === 'turn-cancelled')).toEqual([
        expect.objectContaining({ reason: 'startup_blocked_native_resume' }),
      ]);
    } finally {
      await envelope.operations.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('keeps unverified launch effort pending when native controls are unavailable (L5d)', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-1',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    })).operations;

    try {
      await runtime.updateSessionRuntimeConfig({ modelId: 'claude-opus-4-8' });
      await runtime.updateSessionRuntimeConfig({ configOption: { id: 'reasoning_effort', value: 'high' } });
      await runtime.startProviderSession();

      // Matching model intent still needs its selected effort verified after a native resume.
      await expect(runtime.updateSessionRuntimeConfig({ modelId: 'claude-opus-4-8' })).resolves.toEqual(
        expect.objectContaining({ status: 'requires_interactive_control' }),
      );
      // A launch flag alone cannot settle the same effort request.
      await expect(runtime.updateSessionRuntimeConfig({
        configOption: { id: 'reasoning_effort', value: 'High' },
      })).resolves.toEqual(
        expect.objectContaining({ status: 'requires_interactive_control' }),
      );
      // Different model → genuinely pending.
      await expect(runtime.updateSessionRuntimeConfig({ modelId: 'claude-sonnet-4-6' })).resolves.toEqual(
        expect.objectContaining({ status: 'requires_interactive_control' }),
      );
      // Different effort → genuinely pending.
      await expect(runtime.updateSessionRuntimeConfig({
        configOption: { id: 'reasoning_effort', value: 'medium' },
      })).resolves.toEqual(
        expect.objectContaining({ status: 'requires_interactive_control' }),
      );
      // Mixed update where one directive diverges → pending (no partial convergence claims).
      await expect(runtime.updateSessionRuntimeConfig({
        modelId: 'claude-opus-4-8',
        configOption: { id: 'reasoning_effort', value: 'medium' },
      })).resolves.toEqual(
        expect.objectContaining({ status: 'requires_interactive_control' }),
      );
      // Unrecognized directive (session mode) → pending, never claimed converged.
      await expect(runtime.updateSessionRuntimeConfig({ modeId: 'plan' })).resolves.toEqual(
        expect.objectContaining({ status: 'requires_interactive_control' }),
      );
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('keeps matching launch ultracode and fallback settings deferred (L5d)', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-1',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    })).operations;

    try {
      await runtime.updateSessionRuntimeConfig({ modelId: 'claude-opus-4-8' });
      await runtime.updateSessionRuntimeConfig({ configOption: { id: 'ultracode', value: 'true' } });
      await runtime.startProviderSession();

      await expect(runtime.updateSessionRuntimeConfig({
        configOption: { id: 'ultracode', value: 'true' },
      })).resolves.toEqual(
        expect.objectContaining({ status: 'applied', timing: 'before_next_prompt' }),
      );
      await expect(runtime.updateSessionRuntimeConfig({
        configOption: { id: 'ultracode', value: 'false' },
      })).resolves.toEqual(
        expect.objectContaining({ status: 'requires_interactive_control' }),
      );
      // The fallback remains a launch setting even when unchanged.
      await expect(runtime.updateSessionRuntimeConfig({ fallbackModel: null })).resolves.toEqual(
        expect.objectContaining({ status: 'applied', timing: 'before_next_prompt' }),
      );
      await expect(runtime.updateSessionRuntimeConfig({ fallbackModel: 'claude-sonnet-4-6' })).resolves.toEqual(
        expect.objectContaining({ status: 'requires_interactive_control' }),
      );
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  describe('stale-turn recovery (incident cmq7pyqkj, L1)', () => {
    type StaleTurnNativeRuntime = Readonly<{
      observeTerminalLifecycle(observation: unknown): Promise<void>;
      notifyPromptQueuedDuringTurn(): void;
      isTurnInFlight(): boolean;
    }>;

    function createStaleTurnFixture(overrides?: Readonly<{
      captureInputState?: ReturnType<typeof vi.fn>;
    }>) {
      vi.useFakeTimers();
      const terminalHost = createTerminalHostFixture();
      if (overrides?.captureInputState) {
        terminalHost.service.captureInputState = overrides.captureInputState;
      }
      const events = createEventsFixture();
      const ctx = createPluginContextFixture(terminalHost.service, events.service);
      const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
        ctx,
        directory: '/tmp/claude-project',
        happierSessionId: 'happy-session-1',
        hostPreference: 'zellij',
        launchEnv: {},
        permissionMode: 'default',
        staleTurnRecovery: { windowMs: 1_000, pollIntervalMs: 100 },
      }));
      return {
        terminalHost,
        runtime: envelope.operations,
        nativeRuntime: envelope.nativeRuntime as unknown as StaleTurnNativeRuntime,
      };
    }

    async function startAcceptedTurn(
      runtime: ReturnType<typeof createStaleTurnFixture>['runtime'],
      nativeRuntime: StaleTurnNativeRuntime,
    ): Promise<void> {
      await runtime.sendTurnPrompt('first prompt');
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'prompt_submitted',
        promptText: 'first prompt',
        observedAtMs: 123,
        source: 'hook',
      });
    }

    it('reconciles a stale turn and unblocks completion when a prompt is queued behind it', async () => {
      // Incident class: completion evidence lost (no lifecycle events), the host loop is blocked
      // in waitForTurnCompletion, and a mode-change/special message is queued behind the phantom
      // turn. With a queued-prompt demand signal, a bounded silent window plus idle-composer
      // screen evidence reconciles the turn so the queued prompt drains as a NEW turn.
      const { runtime, nativeRuntime } = createStaleTurnFixture();
      try {
        await startAcceptedTurn(runtime, nativeRuntime);
        let completionSettled = false;
        const completion = runtime.waitForTurnCompletion().then(() => {
          completionSettled = true;
        });

        nativeRuntime.notifyPromptQueuedDuringTurn();
        await vi.advanceTimersByTimeAsync(2_000);

        await completion;
        expect(completionSettled).toBe(true);
        expect(nativeRuntime.isTurnInFlight()).toBe(false);
      } finally {
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
      }
    });

    it('cancels a silent turn whose submitted prompt was restored to the composer', async () => {
      let composerText = 'a different draft';
      const { runtime, nativeRuntime, terminalHost } = createStaleTurnFixture({
        captureInputState: vi.fn(async () => ({
          stable: true,
          currentInput: '❯ ' + composerText + '\n  ⏵⏵ accept edits on (shift+tab to cycle)',
          observedAt: Date.now(),
          cursor: { x: 7, y: 0 },
        })),
      });
      try {
        await startAcceptedTurn(runtime, nativeRuntime);
        const settlement = vi.fn();
        void runtime.waitForTurnCompletion().then(
          () => settlement('completed'),
          () => settlement('cancelled'),
        );
        nativeRuntime.notifyPromptQueuedDuringTurn();
        await vi.advanceTimersByTimeAsync(1_100);
        expect(settlement).not.toHaveBeenCalled();

        composerText = 'first prompt';
        await vi.advanceTimersByTimeAsync(100);
        expect(settlement).toHaveBeenCalledExactlyOnceWith('cancelled');
        expect(nativeRuntime.isTurnInFlight()).toBe(false);
        expect(terminalHost.service.interruptTurn).not.toHaveBeenCalled();
      } finally {
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
      }
    });

    it('keeps waiting while the screen proves the turn is still generating (fail-closed)', async () => {
      const { runtime, nativeRuntime } = createStaleTurnFixture({
        captureInputState: vi.fn(async () => ({
          stable: true,
          currentInput: '✻ Pondering… (esc to interrupt)\n│ > │',
          observedAt: 200,
        })),
      });
      try {
        await startAcceptedTurn(runtime, nativeRuntime);
        let completionSettled = false;
        const completion = runtime.waitForTurnCompletion().then(() => {
          completionSettled = true;
        });
        completion.catch(() => undefined);

        nativeRuntime.notifyPromptQueuedDuringTurn();
        await vi.advanceTimersByTimeAsync(5_000);
        expect(completionSettled).toBe(false);
        expect(nativeRuntime.isTurnInFlight()).toBe(true);

        await nativeRuntime.observeTerminalLifecycle({ agentId: 'claude', type: 'completion_candidate' });
        await completion;
      } finally {
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
      }
    });

    it('keeps waiting while screen capture fails (fail-closed)', async () => {
      const { runtime, nativeRuntime } = createStaleTurnFixture({
        captureInputState: vi.fn(async () => {
          throw new Error('capture failed');
        }),
      });
      try {
        await startAcceptedTurn(runtime, nativeRuntime);
        let completionSettled = false;
        const completion = runtime.waitForTurnCompletion().then(() => {
          completionSettled = true;
        });
        completion.catch(() => undefined);

        nativeRuntime.notifyPromptQueuedDuringTurn();
        await vi.advanceTimersByTimeAsync(5_000);
        expect(completionSettled).toBe(false);

        await nativeRuntime.observeTerminalLifecycle({ agentId: 'claude', type: 'completion_candidate' });
        await completion;
      } finally {
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
      }
    });

    it('treats fresh provider lifecycle activity as a live turn and restarts the silence window', async () => {
      const { runtime, nativeRuntime, terminalHost } = createStaleTurnFixture({
        captureInputState: vi.fn(async () => ({
          stable: true,
          currentInput: '✻ Pondering… (esc to interrupt)\n│ > │',
          observedAt: 200,
        })),
      });
      try {
        await startAcceptedTurn(runtime, nativeRuntime);
        let completionSettled = false;
        const completion = runtime.waitForTurnCompletion().then(() => {
          completionSettled = true;
        });

        nativeRuntime.notifyPromptQueuedDuringTurn();
        await vi.advanceTimersByTimeAsync(600);
        // Live provider evidence mid-window: the silence clock restarts.
        await nativeRuntime.observeTerminalLifecycle({
          agentId: 'claude',
          type: 'completion_candidate_invalidated',
        });
        // Past the ORIGINAL window but within the restarted one — and the screen still
        // proves generating, so nothing reconciles even after the restarted window.
        await vi.advanceTimersByTimeAsync(600);
        expect(completionSettled).toBe(false);

        // The screen finally proves the turn ended; the restarted window expires → reconcile.
        // Readiness needs a CAPTURED composer, not just the fresh-session placeholder line.
        terminalHost.service.captureInputState = vi.fn(async () => ({
          stable: true,
          currentInput: IDLE_COMPOSER,
          observedAt: 300,
        }));
        await vi.advanceTimersByTimeAsync(1_500);
        await completion;
        expect(completionSettled).toBe(true);
      } finally {
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
      }
    });

    it('does not arm stale-turn recovery without a queued-prompt demand signal', async () => {
      // The pinned no-idle-watchdog contract: a long, quiet, accepted turn with an idle-looking
      // screen must NOT be reconciled unless a prompt is actually starving behind it.
      const { runtime, nativeRuntime } = createStaleTurnFixture();
      try {
        await startAcceptedTurn(runtime, nativeRuntime);
        let completionSettled = false;
        const completion = runtime.waitForTurnCompletion().then(() => {
          completionSettled = true;
        });

        await vi.advanceTimersByTimeAsync(10_000);
        expect(completionSettled).toBe(false);

        await nativeRuntime.observeTerminalLifecycle({ agentId: 'claude', type: 'completion_candidate' });
        await completion;
        expect(completionSettled).toBe(true);
      } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('does not infer provider Activity from Bash background command transcript results', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const transcripts = createManualTranscriptFollowFixture();
    const writeStateField = vi.fn(async () => undefined);
    const ctx = createPluginContextFixture(terminalHost.service, events.service, {
      transcripts: transcripts.service,
      sessionWriteStateField: writeStateField,
    });
    const runtime = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-background-bash',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
      knownProviderSession: {
        providerSessionId: 'claude-provider-session-1',
        transcriptPath: '/tmp/claude-provider-session-1.jsonl',
      },
    })).operations;
    const runtimeActivityEvents: AgentSessionRuntimeEvent[] = [];
    runtime.subscribeCanonicalAgentSessionEvents((event) => runtimeActivityEvents.push(event));

    try {
      await runtime.startProviderSession();

      await transcripts.emitRow({
        type: 'user',
        uuid: 'bash-background-launch',
        session_id: 'claude-provider-session-1',
        message: {
          role: 'user',
          content: [{
            type: 'tool_result',
            tool_use_id: 'toolu_bash',
            content:
              'Command running in background with ID: b9c3fz9oq. Output is being written to: /tmp/b9c3fz9oq.output.',
            is_error: false,
          }],
        },
        toolUseResult: {
          stdout: '',
          stderr: '',
          interrupted: false,
          isImage: false,
          noOutputExpected: false,
          backgroundTaskId: 'b9c3fz9oq',
        },
      });

      await vi.waitFor(() => {
        expect(runtimeActivityEvents.at(-1)).toEqual(expect.objectContaining({
          state: 'idle',
          activeCount: 0,
        }));
      });
      expect(writeStateField).not.toHaveBeenCalledWith(expect.objectContaining({ fieldId: 'runtime.activity' }));
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });
});

  describe('user_draft starvation (incident 294-veto loop, lane X1)', () => {
    function createDraftRuntime(options?: Readonly<{ startupReadiness?: Record<string, number> }>) {
      const terminalHost = createTerminalHostFixture();
      const events = createEventsFixture();
      let agentState: Readonly<Record<string, unknown>> = {};
      const writeAgentState = vi.fn(async (request: {
        kind: string;
        handler?: (current: Readonly<Record<string, unknown>>) => Readonly<Record<string, unknown>>;
      }) => {
        if (request.kind === 'update' && request.handler) {
          agentState = request.handler(agentState);
        }
      });
      const publishSessionEvent = vi.fn(async () => ({ status: 'custodied' as const }));
      const markSourceFactConsumed = vi.fn(async () => ({ status: 'custodied' as const }));
      const ctx = createPluginContextFixture(terminalHost.service, events.service, {
        publishSessionEvent,
        markSourceFactConsumed,
        sessionWriteAgentState: writeAgentState,
      });
      const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
        ctx,
        activeInput: createClaudeLegacyActiveInputStatusPublisher(ctx),
        directory: '/tmp/claude-project',
        happierSessionId: 'happy-session-draft',
        hostPreference: 'zellij',
        launchEnv: {},
        permissionMode: 'default',
        ...(options?.startupReadiness ? { startupReadiness: options.startupReadiness } : {}),
      }));
      const capabilities = () => (agentState.capabilities ?? {}) as Readonly<Record<string, unknown>>;
      return {
        terminalHost,
        ctx,
        envelope,
        runtime: envelope.operations,
        publishSessionEvent,
        markSourceFactConsumed,
        capabilities,
      };
    }

    it('durably reserves the Claude source fact for an accepted Happier prompt echo', async () => {
      const { runtime, envelope, markSourceFactConsumed } = createDraftRuntime();
      const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
        observeTerminalLifecycle(observation: unknown): Promise<void>;
      }>;
      try {
        await runtime.sendTurnPrompt('queued prompt');
        await nativeRuntime.observeTerminalLifecycle({
          agentId: 'claude',
          type: 'prompt_submitted',
          promptText: 'queued prompt',
          observedAtMs: 123,
          turnId: 'user-echo-1',
          source: 'transcript',
        });

        expect(markSourceFactConsumed).toHaveBeenCalledWith({
          localId: 'claude-jsonl:main:user:user-echo-1',
          reason: 'host_prompt_echo',
        });
      } finally {
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
      }
    });

    it('does not cancel automatic continuation to clear an owned leftover during a usage-limit wait', async () => {
      vi.useFakeTimers();
      const { terminalHost, runtime, envelope } = createDraftRuntime();
      const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
        observeTerminalLifecycle(observation: unknown): Promise<void>;
      }>;
      try {
        await runtime.sendTurnPrompt('first prompt');
        await nativeRuntime.observeTerminalLifecycle({
          agentId: 'claude', type: 'prompt_submitted', promptText: 'first prompt', observedAtMs: 123, source: 'hook',
        });
        await nativeRuntime.observeTerminalLifecycle({ agentId: 'claude', type: 'completion_candidate' });
        await runtime.waitForTurnCompletion();

        terminalHost.service.captureInputState = vi.fn(async () => ({
          stable: true,
          currentInput: [
            '────────────────────',
            '❯ first prompt',
            '────────────────────',
            '    Continuing automatically at 5:10pm · esc to cancel',
          ].join('\n'),
          observedAt: 300,
        }));

        await runtime.sendTurnPrompt('second prompt');

        expect(terminalHost.service.interruptTurn).not.toHaveBeenCalled();
        expect(terminalHost.service.injectUserPrompt).toHaveBeenCalledTimes(1);
      } finally {
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
      }
    });

    it('clears an OWN exact-match leftover draft on a non-generating screen and injects the queued prompt', async () => {
      const { terminalHost, runtime, envelope } = createDraftRuntime();
      const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
        observeTerminalLifecycle(observation: unknown): Promise<void>;
      }>;
      try {
        await runtime.sendTurnPrompt('first prompt');
        await nativeRuntime.observeTerminalLifecycle({
          agentId: 'claude', type: 'prompt_submitted', promptText: 'first prompt', observedAtMs: 123, source: 'hook',
        });
        await nativeRuntime.observeTerminalLifecycle({ agentId: 'claude', type: 'completion_candidate' });
        await runtime.waitForTurnCompletion();

        // The injected text remained in the composer (lost Enter): an OWN leftover, idle screen.
        let cleared = false;
        terminalHost.service.interruptTurn = vi.fn(async () => {
          cleared = true;
        });
        terminalHost.service.captureInputState = vi.fn(async () => ({
          stable: true,
          currentInput: cleared ? 'What would you like to work on?\n│ > │' : '│ > first prompt │',
          observedAt: 300,
        }));

        await runtime.sendTurnPrompt('second prompt');

        expect(terminalHost.service.interruptTurn).toHaveBeenCalledTimes(1);
        expect(terminalHost.service.injectUserPrompt).toHaveBeenCalledTimes(2);
        expect((terminalHost.service.injectUserPrompt as ReturnType<typeof vi.fn>).mock.calls[1]?.[1]).toMatchObject({
          text: 'second prompt',
        });
      } finally {
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
      }
    });

    it('withholds exact prompt bytes when an own effort residue clear is followed by no composer', async () => {
      const { terminalHost, runtime, envelope } = createDraftRuntime({
        startupReadiness: {
          pollIntervalMs: 1_000,
        },
      });
      const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
        observeTerminalLifecycle(observation: unknown): Promise<void>;
      }>;
      const pendingPrompt = 'exact pending prompt that must wait for the composer'.padEnd(310, '.');
      expect(Buffer.byteLength(pendingPrompt, 'utf8')).toBe(310);
      try {
        await runtime.sendTurnPrompt('first prompt');
        await nativeRuntime.observeTerminalLifecycle({
          agentId: 'claude',
          type: 'prompt_submitted',
          promptText: 'first prompt',
          observedAtMs: 123,
          source: 'hook',
        });
        await nativeRuntime.observeTerminalLifecycle({ agentId: 'claude', type: 'completion_candidate' });
        await runtime.waitForTurnCompletion();

        const captures = [
          '│ > /effort low │',
          [
            'Applied runtime control; transcript is redrawing',
            '  ⏵⏵ accept edits on (shift+tab to cycle)',
          ].join('\n'),
        ];
        terminalHost.service.captureInputState = vi.fn(async () => ({
          stable: true,
          currentInput: captures.shift() ?? [
            'Applied runtime control; transcript is redrawing',
            '  ⏵⏵ accept edits on (shift+tab to cycle)',
          ].join('\n'),
          observedAt: 300,
        }));
        terminalHost.service.interruptTurn = vi.fn(async () => undefined);

        await runtime.sendTurnPrompt(pendingPrompt);

        expect(terminalHost.service.interruptTurn).toHaveBeenCalledTimes(1);
        expect((terminalHost.service.injectUserPrompt as ReturnType<typeof vi.fn>).mock.calls)
          .not.toContainEqual([expect.anything(), expect.objectContaining({ text: pendingPrompt })]);
      } finally {
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
      }
    });

    it('NEVER clears a genuine user draft (non-matching text fails closed to the deferred path)', async () => {
      vi.useFakeTimers();
      const { terminalHost, runtime } = createDraftRuntime();
      try {
        terminalHost.service.captureInputState = vi.fn(async () => ({
          stable: true,
          currentInput: '│ > my own typed draft │',
          cursor: { x: 24, y: 0 },
          observedAt: 300,
        }));

        await runtime.sendTurnPrompt('queued prompt');

        expect(terminalHost.service.interruptTurn).not.toHaveBeenCalled();
        expect(terminalHost.service.injectUserPrompt).not.toHaveBeenCalled();
      } finally {
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
      }
    });

    it('NEVER clears a genuine draft equal to one line of a previous multiline prompt', async () => {
      vi.useFakeTimers();
      const { terminalHost, runtime, envelope } = createDraftRuntime();
      const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
        observeTerminalLifecycle(observation: unknown): Promise<void>;
      }>;
      try {
        const multilinePrompt = 'first instruction line\nsecond instruction line\nthird instruction line';
        await runtime.sendTurnPrompt(multilinePrompt);
        await nativeRuntime.observeTerminalLifecycle({
          agentId: 'claude', type: 'prompt_submitted', promptText: multilinePrompt, observedAtMs: 123, source: 'hook',
        });
        await nativeRuntime.observeTerminalLifecycle({ agentId: 'claude', type: 'completion_candidate' });
        await runtime.waitForTurnCompletion();

        terminalHost.service.captureInputState = vi.fn(async () => ({
          stable: true,
          currentInput: '│ > second instruction line │',
          cursor: { x: 27, y: 0 },
          observedAt: 300,
        }));

        await runtime.sendTurnPrompt('queued prompt');

        expect(terminalHost.service.interruptTurn).not.toHaveBeenCalled();
        expect(terminalHost.service.injectUserPrompt).toHaveBeenCalledTimes(1);
      } finally {
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
      }
    });

    it('NEVER clears a genuine draft equal to a previous prompt plus a one-letter suffix', async () => {
      vi.useFakeTimers();
      const { terminalHost, runtime, envelope } = createDraftRuntime();
      const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
        observeTerminalLifecycle(observation: unknown): Promise<void>;
      }>;
      try {
        const previousPrompt = 'please continue with the refactor';
        await runtime.sendTurnPrompt(previousPrompt);
        await nativeRuntime.observeTerminalLifecycle({
          agentId: 'claude', type: 'prompt_submitted', promptText: previousPrompt, observedAtMs: 123, source: 'hook',
        });
        await nativeRuntime.observeTerminalLifecycle({ agentId: 'claude', type: 'completion_candidate' });
        await runtime.waitForTurnCompletion();

        terminalHost.service.captureInputState = vi.fn(async () => ({
          stable: true,
          currentInput: `│ > ${previousPrompt} d │`,
          cursor: { x: 37, y: 0 },
          observedAt: 300,
        }));

        await runtime.sendTurnPrompt('queued prompt');

        expect(terminalHost.service.interruptTurn).not.toHaveBeenCalled();
        expect(terminalHost.service.injectUserPrompt).toHaveBeenCalledTimes(1);
      } finally {
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
      }
    });

    it('reports unavailable capture style without rejecting the retained input', async () => {
      vi.useFakeTimers();
      const { terminalHost, runtime, publishSessionEvent, envelope } = createDraftRuntime({
        startupReadiness: { pollIntervalMs: 1_000 },
      });
      const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
        setOnPromptTerminallyRejectedBeforeProvider(
          handler: (info: Readonly<{
            localIds?: readonly string[];
            userMessageSeq: number | null;
            deliveryBlockedReason?: string;
          }>) => void,
        ): void;
      }>;
      const rejected: Array<{
        localIds?: readonly string[];
        userMessageSeq: number | null;
        deliveryBlockedReason?: string;
      }> = [];
      nativeRuntime.setOnPromptTerminallyRejectedBeforeProvider((info) => rejected.push({ ...info }));
      const published: Array<{ kind: string; error?: { code?: string } }> = [];
      runtime.subscribeRuntimeEvents((event) => {
        published.push(event as never);
      });

      try {
        terminalHost.service.captureInputState = vi.fn(async () => ({
          stable: true,
          currentInput: '✻ Welcome\n❯ check the output',
          observedAt: 300,
        }));

        await runtime.sendTurnPrompt('queued prompt', {
          localId: 'local-capture-style-unavailable',
          localIds: ['local-capture-style-unavailable'],
          userMessageSeq: null,
        });
        expect(publishSessionEvent.mock.calls.filter(
          ([event]) => (event as { type?: string }).type === 'terminal-composer-draft-blocked',
        )).toHaveLength(1);
        await vi.advanceTimersByTimeAsync(6_000);

        expect(terminalHost.service.interruptTurn).not.toHaveBeenCalled();
        expect(terminalHost.service.injectUserPrompt).not.toHaveBeenCalled();
        expect(published.filter(
          (event) => event.kind === 'backend-error' && event.error?.code === 'claude_unified_terminal_user_draft_blocking',
        )).toHaveLength(0);
        expect(publishSessionEvent.mock.calls.filter(
          ([event]) => (event as { type?: string }).type === 'terminal-composer-draft-blocked',
        )).toHaveLength(1);
        expect(rejected).toEqual([]);
      } finally {
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
      }
    });

    it('retries the same capture-style blocked notice when durable custody rejects once', async () => {
      vi.useFakeTimers();
      const { terminalHost, runtime, publishSessionEvent } = createDraftRuntime({
        startupReadiness: { pollIntervalMs: 1_000 },
      });
      publishSessionEvent
        .mockRejectedValueOnce(new Error('durable custody rejected'))
        .mockResolvedValue({ status: 'custodied' as const });

      try {
        terminalHost.service.captureInputState = vi.fn(async () => ({
          stable: true,
          currentInput: '✻ Welcome\n❯ check the output',
          observedAt: 300,
        }));

        await runtime.sendTurnPrompt('queued prompt');
        await vi.advanceTimersByTimeAsync(7_000);

        expect(publishSessionEvent.mock.calls.filter(
          ([event]) => (event as { type?: string }).type === 'terminal-composer-draft-blocked',
        )).toHaveLength(2);
        expect(terminalHost.service.injectUserPrompt).not.toHaveBeenCalled();
      } finally {
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
      }
    });

    it('keeps sustained active-turn user-draft starvation transient', async () => {
      vi.useFakeTimers();
      const { terminalHost, runtime, publishSessionEvent, envelope } = createDraftRuntime({
      });
      const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
        observeTerminalLifecycle(observation: unknown): Promise<void>;
        setOnPromptTerminallyRejectedBeforeProvider(
          handler: (info: Readonly<{
            localIds?: readonly string[];
            userMessageSeq: number | null;
            deliveryBlockedReason?: string;
          }>) => void,
        ): void;
      }>;
      const rejected: Array<{
        localIds?: readonly string[];
        userMessageSeq: number | null;
        deliveryBlockedReason?: string;
      }> = [];
      nativeRuntime.setOnPromptTerminallyRejectedBeforeProvider((info) => rejected.push({ ...info }));
      try {
        await runtime.sendTurnPrompt('first prompt');
        await nativeRuntime.observeTerminalLifecycle({
          agentId: 'claude',
          type: 'prompt_submitted',
          promptText: 'first prompt',
          observedAtMs: 123,
          source: 'hook',
        });

        terminalHost.service.captureInputState = vi.fn(async () => ({
          stable: true,
          currentInput: '✻ Pondering… (esc to interrupt)\n│ > user typed draft │',
          cursor: { x: 22, y: 1 },
          observedAt: 300,
        }));

        await runtime.sendTurnPrompt('queued prompt behind active draft', {
          localId: 'local-active-turn-draft',
          localIds: ['local-active-turn-draft'],
          userMessageSeq: null,
        });
        await vi.advanceTimersByTimeAsync(20_000);

        expect(rejected).toEqual([]);
        expect(publishSessionEvent).toHaveBeenCalledWith(expect.objectContaining({
          type: 'terminal-composer-draft-blocked',
          reason: 'idle_draft_guard',
        }));
      } finally {
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
      }
    });

    it('NEVER clears while the screen is generating, even for an own leftover (Escape would interrupt the turn)', async () => {
      const { terminalHost, runtime, envelope } = createDraftRuntime();
      const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
        observeTerminalLifecycle(observation: unknown): Promise<void>;
        confirmProviderAcceptance(evidence?: Readonly<{ promptText?: string }>): Promise<boolean>;
        steerPrompt(prompt: string): Promise<void>;
      }>;
      try {
        await runtime.sendTurnPrompt('first prompt');
        await nativeRuntime.observeTerminalLifecycle({
          agentId: 'claude', type: 'prompt_submitted', promptText: 'first prompt', observedAtMs: 123, source: 'hook',
        });

        terminalHost.service.captureInputState = vi.fn(async () => ({
          stable: true,
          currentInput: '✻ Pondering… (esc to interrupt)\n│ > first prompt │',
          cursor: { x: 18, y: 1 },
          observedAt: 300,
        }));

        await expect(nativeRuntime.steerPrompt('be concise')).rejects.toThrow(/user_draft/u);
        expect(terminalHost.service.interruptTurn).not.toHaveBeenCalled();
      } finally {
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
      }
    });

    it('escalates ONCE per episode after sustained draft starvation with an honest blocking notice', async () => {
      vi.useFakeTimers();
      const { terminalHost, runtime, publishSessionEvent, capabilities, envelope } = createDraftRuntime();
      const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
        setOnPromptTerminallyRejectedBeforeProvider(
          handler: (info: Readonly<{
            localIds?: readonly string[];
            userMessageSeq: number | null;
            deliveryBlockedReason?: string;
          }>) => void,
        ): void;
      }>;
      const rejected: Array<{
        localIds?: readonly string[];
        userMessageSeq: number | null;
        deliveryBlockedReason?: string;
      }> = [];
      nativeRuntime.setOnPromptTerminallyRejectedBeforeProvider((info) => rejected.push({ ...info }));
      try {
        terminalHost.service.captureInputState = vi.fn(async () => ({
          stable: true,
          currentInput: '│ > my own typed draft │',
          cursor: { x: 24, y: 0 },
          observedAt: 300,
        }));
        const published: Array<{ kind: string; error?: { code?: string; cause?: Record<string, unknown> } }> = [];
        runtime.subscribeRuntimeEvents((event) => {
          published.push(event as never);
        });

        await runtime.sendTurnPrompt('queued prompt behind the draft', {
          localId: 'local-terminal-composer-draft',
          localIds: ['local-terminal-composer-draft'],
          userMessageSeq: null,
        });
        await vi.advanceTimersByTimeAsync(20_000);

        const escalations = published.filter(
          (event) => event.kind === 'backend-error' && event.error?.code === 'claude_unified_terminal_user_draft_blocking',
        );
        expect(escalations).toHaveLength(1);
        expect(escalations[0]?.error?.cause).toMatchObject({ ownDraft: false, draftLength: 18 });
        expect(publishSessionEvent).toHaveBeenCalledWith(expect.objectContaining({
          type: 'terminal-composer-draft-blocked',
          reason: 'idle_draft_guard',
          stateAtMs: expect.any(Number),
          message: expect.any(String),
        }));
        expect(capabilities().terminalComposerDraftPresent).toBe(true);
        expect(capabilities().inFlightSteerUnavailableReason).toBe('turn_settling');
        expect(rejected).toEqual([{
          localIds: ['local-terminal-composer-draft'],
          userMessageSeq: null,
          deliveryBlockedReason: 'terminal_composer_draft',
        }]);

        // Single escalation per episode: more starved polls never re-notify.
        await vi.advanceTimersByTimeAsync(20_000);
        expect(published.filter(
          (event) => event.kind === 'backend-error' && event.error?.code === 'claude_unified_terminal_user_draft_blocking',
        )).toHaveLength(1);
        expect(publishSessionEvent.mock.calls.filter(
          ([event]) => (event as { type?: string }).type === 'terminal-composer-draft-blocked',
        )).toHaveLength(1);
      } finally {
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
      }
    });

    it('retries the same user-draft escalation when durable custody rejects once', async () => {
      vi.useFakeTimers();
      const { terminalHost, runtime, publishSessionEvent, envelope } = createDraftRuntime({
      });
      publishSessionEvent
        .mockRejectedValueOnce(new Error('durable custody rejected'))
        .mockResolvedValue({ status: 'custodied' as const });
      const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
        setOnPromptTerminallyRejectedBeforeProvider(
          handler: (info: Readonly<{
            localIds?: readonly string[];
            userMessageSeq: number | null;
            deliveryBlockedReason?: string;
          }>) => void,
        ): void;
      }>;
      const rejected: Array<{
        localIds?: readonly string[];
        userMessageSeq: number | null;
        deliveryBlockedReason?: string;
      }> = [];
      nativeRuntime.setOnPromptTerminallyRejectedBeforeProvider((info) => rejected.push({ ...info }));

      try {
        terminalHost.service.captureInputState = vi.fn(async () => ({
          stable: true,
          currentInput: '│ > my own typed draft │',
          cursor: { x: 24, y: 0 },
          observedAt: 300,
        }));

        await runtime.sendTurnPrompt('queued prompt behind the draft', {
          localId: 'local-terminal-composer-draft-retry',
          localIds: ['local-terminal-composer-draft-retry'],
          userMessageSeq: null,
        });
        await vi.advanceTimersByTimeAsync(20_000);

        expect(publishSessionEvent.mock.calls.filter(
          ([event]) => (event as { type?: string }).type === 'terminal-composer-draft-blocked',
        )).toHaveLength(2);
        expect(rejected).toEqual([{
          localIds: ['local-terminal-composer-draft-retry'],
          userMessageSeq: null,
          deliveryBlockedReason: 'terminal_composer_draft',
        }]);
      } finally {
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
      }
    });

    it('backs off readiness recaptures after draft starvation escalates', async () => {
      vi.useFakeTimers();
      const { terminalHost, runtime } = createDraftRuntime({
      });
      try {
        terminalHost.service.captureInputState = vi.fn(async () => ({
          stable: true,
          currentInput: '│ > my own typed draft │',
          cursor: { x: 24, y: 0 },
          observedAt: 300,
        }));

        await runtime.sendTurnPrompt('queued prompt behind the draft');
        await vi.advanceTimersByTimeAsync(20_000);
        const callsAfterEscalation = terminalHost.service.captureInputState.mock.calls.length;

        await vi.advanceTimersByTimeAsync(20_000);
        expect(terminalHost.service.captureInputState).toHaveBeenCalledTimes(callsAfterEscalation);

        await vi.advanceTimersByTimeAsync(10_000);
        expect(terminalHost.service.captureInputState).toHaveBeenCalledTimes(callsAfterEscalation + 1);
      } finally {
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
      }
    });
  });

  describe('steer capability publication (Seam A)', () => {
    function createSteerCapabilityRuntime(options?: Readonly<{ startupReadiness?: Record<string, number> }>) {
      const terminalHost = createTerminalHostFixture();
      const events = createEventsFixture();
      let agentState: Readonly<Record<string, unknown>> = {};
      // Boundary fixture: the SDK session.writeAgentState seam is the system boundary here.
      const writeAgentState = vi.fn(async (request: {
        kind: string;
        handler?: (current: Readonly<Record<string, unknown>>) => Readonly<Record<string, unknown>>;
      }) => {
        if (request.kind === 'update' && request.handler) {
          agentState = request.handler(agentState);
        }
      });
      const ctx = createPluginContextFixture(terminalHost.service, events.service, {
        sessionWriteAgentState: writeAgentState,
      });
      const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
        ctx,
        activeInput: createClaudeLegacyActiveInputStatusPublisher(ctx),
        directory: '/tmp/claude-project',
        happierSessionId: 'happy-session-steer-cap',
        hostPreference: 'zellij',
        launchEnv: {},
        permissionMode: 'default',
        ...(options?.startupReadiness ? { startupReadiness: options.startupReadiness } : {}),
      }));
      const capabilities = () => (agentState.capabilities ?? {}) as Readonly<Record<string, unknown>>;
      return { terminalHost, envelope, runtime: envelope.operations, capabilities, writeAgentState };
    };

    it('publishes unsafe_window when a mid-turn steer is vetoed by the screen', async () => {
      const { terminalHost, runtime, envelope, capabilities } = createSteerCapabilityRuntime();
      const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
        observeTerminalLifecycle(observation: unknown): Promise<void>;
        steerPrompt(prompt: string): Promise<void>;
      }>;
      try {
        await runtime.sendTurnPrompt('first prompt');
        await nativeRuntime.observeTerminalLifecycle({
          agentId: 'claude', type: 'prompt_submitted', promptText: 'first prompt', observedAtMs: 123, source: 'hook',
        });

        // Generating screen with a composer draft: vetoed, but NOT yet starvation-escalated.
        terminalHost.service.captureInputState = vi.fn(async () => ({
          stable: true,
          currentInput: '✻ Pondering… (esc to interrupt)\n│ > first prompt │',
          cursor: { x: 18, y: 1 },
          observedAt: 300,
        }));

        await expect(nativeRuntime.steerPrompt('be concise')).rejects.toThrow(/user_draft/u);

        expect(capabilities().inFlightSteerAvailable).toBe(false);
        expect(capabilities().inFlightSteerUnavailableReason).toBe('unsafe_window');
        expect(typeof capabilities().inFlightSteerStateAt).toBe('number');
      } finally {
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
      }
    });

    it('vetoes mid-turn steer when a mode footer leaves inputBoxInteractive stale without a composer', async () => {
      const { terminalHost, runtime, envelope, capabilities } = createSteerCapabilityRuntime();
      const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
        observeTerminalLifecycle(observation: unknown): Promise<void>;
        steerPrompt(prompt: string): Promise<void>;
      }>;
      try {
        await runtime.sendTurnPrompt('first prompt');
        await nativeRuntime.observeTerminalLifecycle({
          agentId: 'claude', type: 'prompt_submitted', promptText: 'first prompt', observedAtMs: 123, source: 'hook',
        });
        terminalHost.service.captureInputState = vi.fn(async () => ({
          stable: true,
          currentInput: [
            'Applied runtime control; transcript is redrawing',
            '  ⏵⏵ accept edits on (shift+tab to cycle)',
          ].join('\n'),
          observedAt: 300,
        }));

        await expect(nativeRuntime.steerPrompt('exact pending prompt')).rejects.toThrow(/no_interactive_composer/u);

        expect(terminalHost.service.injectUserPrompt).toHaveBeenCalledTimes(1);
        expect(capabilities().inFlightSteerAvailable).toBe(false);
        expect(capabilities().inFlightSteerUnavailableReason).toBe('unsafe_window');
      } finally {
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
      }
    });

    it('vetoes mid-turn steer with capture_style_unavailable for plain contextual placeholder captures', async () => {
      const { terminalHost, runtime, envelope, capabilities } = createSteerCapabilityRuntime();
      const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
        observeTerminalLifecycle(observation: unknown): Promise<void>;
        steerPrompt(prompt: string): Promise<void>;
      }>;
      try {
        await runtime.sendTurnPrompt('first prompt');
        await nativeRuntime.observeTerminalLifecycle({
          agentId: 'claude', type: 'prompt_submitted', promptText: 'first prompt', observedAtMs: 123, source: 'hook',
        });

        terminalHost.service.captureInputState = vi.fn(async () => ({
          stable: true,
          currentInput: '✻ Pondering… (esc to interrupt)\n❯ check the output',
          observedAt: 300,
        }));

        await expect(nativeRuntime.steerPrompt('be concise')).rejects.toThrow(/capture_style_unavailable/u);

        expect(capabilities().inFlightSteerAvailable).toBe(false);
        expect(capabilities().inFlightSteerUnavailableReason).toBe('unsafe_window');
      } finally {
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
      }
    });

    it('does not durable-block queued prompts for capture_style_unavailable placeholder captures', async () => {
      vi.useFakeTimers();
      const terminalHost = createTerminalHostFixture();
      terminalHost.service.captureInputState = vi.fn(async () => ({
        stable: true,
        currentInput: '✻ Pondering… (esc to interrupt)\n❯ check the output',
        observedAt: Date.now(),
      }));
      const events = createEventsFixture();
      const ctx = createPluginContextFixture(terminalHost.service, events.service);
      const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
        ctx,
        directory: '/tmp/claude-project',
        happierSessionId: 'happy-session-capture-style-transient',
        hostPreference: 'zellij',
        launchEnv: {},
        permissionMode: 'default',
        startupReadiness: { pollIntervalMs: 5 },
      }));
      const runtime = envelope.operations;
      const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
        setOnPromptTerminallyRejectedBeforeProvider(
          handler: (info: Readonly<{
            localIds?: readonly string[];
            userMessageSeq: number | null;
            userMessageSeqs?: readonly number[];
            deliveryBlockedReason?: string;
          }>) => void,
        ): void;
      }>;
      const rejected: Array<{
        localIds?: readonly string[];
        userMessageSeq: number | null;
        userMessageSeqs?: readonly number[];
        deliveryBlockedReason?: string;
      }> = [];
      nativeRuntime.setOnPromptTerminallyRejectedBeforeProvider((info) => rejected.push({ ...info }));

      try {
        await runtime.sendTurnPrompt('queued behind unknown capture style', {
          localId: 'local-capture-style',
          localIds: ['local-capture-style'],
          userMessageSeq: null,
        });
        await vi.advanceTimersByTimeAsync(50);

        expect(rejected).toEqual([]);
        expect(terminalHost.service.injectUserPrompt).not.toHaveBeenCalled();
      } finally {
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
        vi.useRealTimers();
      }
    });

    it('publishes user_terminal_draft once the draft starvation escalates (X1)', async () => {
      vi.useFakeTimers();
      const { terminalHost, runtime, envelope, capabilities } = createSteerCapabilityRuntime({
      });
      const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
        observeTerminalLifecycle(observation: unknown): Promise<void>;
      }>;
      try {
        await runtime.sendTurnPrompt('first prompt');
        await nativeRuntime.observeTerminalLifecycle({
          agentId: 'claude', type: 'prompt_submitted', promptText: 'first prompt', observedAtMs: 123, source: 'hook',
        });

        // Generating screen blocked by a genuine (non-own) draft, starving the queued prompt.
        terminalHost.service.captureInputState = vi.fn(async () => ({
          stable: true,
          currentInput: '✻ Pondering… (esc to interrupt)\n│ > my own typed draft │',
          cursor: { x: 24, y: 1 },
          observedAt: 300,
        }));
        (envelope.nativeRuntime as unknown as { notifyPromptQueuedDuringTurn(): void }).notifyPromptQueuedDuringTurn();
        void runtime.sendTurnPrompt('queued prompt behind the draft').catch(() => undefined);
        await vi.advanceTimersByTimeAsync(20_000);

        expect(capabilities().inFlightSteerAvailable).toBe(false);
        expect(capabilities().inFlightSteerUnavailableReason).toBe('user_terminal_draft');
      } finally {
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
      }
    });
  });

  it('publishes terminal-origin prompt transcript evidence instead of writing durable rows directly', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const transcripts = {
      append: vi.fn(async () => undefined),
      defineSource: vi.fn(async () => ({ id: 'source-1', dispose: vi.fn(async () => undefined) })),
      fileFollow: {
        follow: vi.fn(),
      },
    };
    const ctx = createPluginContextFixture(terminalHost.service, events.service, { transcripts });
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-1',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    }));
    const runtimeEvents: unknown[] = [];
    envelope.operations.subscribeRuntimeEvents((event) => {
      runtimeEvents.push(event);
    });

    try {
      const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
        observeTerminalLifecycle(observation: unknown): Promise<void>;
      }>;
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'prompt_submitted',
        promptText: 'terminal prompt',
        observedAtMs: 123,
        source: 'hook',
      });

      expect(transcripts.append).not.toHaveBeenCalled();
      expect(runtimeEvents).toEqual(expect.arrayContaining([
        expect.objectContaining({
          kind: 'transcript-user-text',
          sessionId: 'happy-session-1',
          text: 'terminal prompt',
          meta: expect.objectContaining({
            provider: 'claude',
            terminalOrigin: true,
          }),
        }),
      ]));
    } finally {
      await envelope.operations.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('keeps hook terminal-origin prompt local ids unique after runtime recreation', async () => {
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const runtimeEvents: unknown[] = [];
    const createRuntime = () => {
      const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
        ctx,
        directory: '/tmp/claude-project',
        happierSessionId: 'happy-session-terminal-origin-restart',
        hostPreference: 'zellij',
        launchEnv: {},
        permissionMode: 'default',
      }));
      envelope.operations.subscribeRuntimeEvents((event) => {
        runtimeEvents.push(event);
      });
      return envelope;
    };

    const firstEnvelope = createRuntime();
    try {
      const firstNativeRuntime = firstEnvelope.nativeRuntime as unknown as Readonly<{
        observeTerminalLifecycle(observation: unknown): Promise<void>;
      }>;
      await firstNativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'prompt_submitted',
        promptText: 'first terminal prompt',
        observedAtMs: 123,
        source: 'hook',
      });
    } finally {
      await firstEnvelope.operations.resetOrDisposeRuntime().catch(() => undefined);
    }

    const secondEnvelope = createRuntime();
    try {
      const secondNativeRuntime = secondEnvelope.nativeRuntime as unknown as Readonly<{
        observeTerminalLifecycle(observation: unknown): Promise<void>;
      }>;
      await secondNativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'prompt_submitted',
        promptText: 'second terminal prompt',
        observedAtMs: 456,
        source: 'hook',
      });

      expect(runtimeEvents.filter((event) => (event as { kind?: string }).kind === 'transcript-user-text')).toEqual([
        expect.objectContaining({
          text: 'first terminal prompt',
          localId: 'happy-session-terminal-origin-restart:claude-terminal-origin-1',
        }),
        expect.objectContaining({
          text: 'second terminal prompt',
          localId: 'happy-session-terminal-origin-restart:claude-terminal-origin-2',
        }),
      ]);
    } finally {
      await secondEnvelope.operations.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('materializes a distinct same-text terminal-origin prompt inside the accepted-prompt echo window', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-repeat-terminal-origin',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    }));
    const runtime = envelope.operations;
    const runtimeEvents: unknown[] = [];
    runtime.subscribeRuntimeEvents((event) => {
      runtimeEvents.push(event);
    });

    try {
      const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
        observeTerminalLifecycle(observation: unknown): Promise<void>;
      }>;

      await runtime.sendTurnPrompt('repeat prompt');
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'prompt_submitted',
        promptText: 'repeat prompt',
        observedAtMs: 1_050,
        source: 'hook',
      });
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'completion_candidate',
      });
      await runtime.waitForTurnCompletion();

      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'prompt_submitted',
        promptText: 'repeat prompt',
        observedAtMs: 1_100,
        source: 'hook',
      });

      expect(runtimeEvents.filter((event) => (event as { kind?: string }).kind === 'transcript-user-text')).toEqual([
        expect.objectContaining({
          kind: 'transcript-user-text',
          sessionId: 'happy-session-repeat-terminal-origin',
          text: 'repeat prompt',
          meta: expect.objectContaining({
            provider: 'claude',
            terminalOrigin: true,
          }),
        }),
      ]);
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it('materializes a transcript-origin same-text terminal prompt inside the accepted-prompt echo window when the provider row is distinct', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-repeat-transcript-origin',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    }));
    const runtime = envelope.operations;
    const runtimeEvents: unknown[] = [];
    runtime.subscribeRuntimeEvents((event) => {
      runtimeEvents.push(event);
    });

    try {
      const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
        observeTerminalLifecycle(observation: unknown): Promise<void>;
      }>;

      await runtime.sendTurnPrompt('repeat prompt', {
        localId: 'durable-repeat-prompt',
        localIds: ['durable-repeat-prompt'],
        userMessageSeq: 72,
        userMessageSeqs: [72],
      });
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'prompt_submitted',
        turnId: 'ui-accepted-row',
        promptText: 'repeat prompt',
        observedAtMs: 1_050,
        source: 'hook',
      });
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'completion_candidate',
      });
      await runtime.waitForTurnCompletion();

      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'prompt_submitted',
        promptText: 'repeat prompt',
        turnId: 'terminal-row-2',
        observedAtMs: 1_100,
        source: 'transcript',
      });

      expect(runtimeEvents.filter((event) => (event as { kind?: string }).kind === 'transcript-user-text')).toEqual([
        expect.objectContaining({
          kind: 'transcript-user-text',
          sessionId: 'happy-session-repeat-transcript-origin',
          text: 'repeat prompt',
          localId: 'claude-jsonl:main:user:terminal-row-2',
          meta: expect.objectContaining({
            provider: 'claude',
            terminalOrigin: true,
          }),
        }),
      ]);
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });;

  it('does not materialize a durable Pending prompt echo after a long provider-owned resume compaction', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const terminalHost = createTerminalHostFixture();
    const events = createEventsFixture();
    const ctx = createPluginContextFixture(terminalHost.service, events.service);
    const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
      ctx,
      directory: '/tmp/claude-project',
      happierSessionId: 'happy-session-durable-pending-compaction',
      hostPreference: 'zellij',
      launchEnv: {},
      permissionMode: 'default',
    }));
    const runtime = envelope.operations;
    const runtimeEvents: unknown[] = [];
    runtime.subscribeRuntimeEvents((event) => {
      runtimeEvents.push(event);
    });

    try {
      const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
        observeTerminalLifecycle(observation: unknown): Promise<void>;
      }>;

      await runtime.sendTurnPrompt('continue after compaction', {
        localId: 'durable-pending-compaction-local-id',
        localIds: ['durable-pending-compaction-local-id'],
        userMessageSeq: 71,
        userMessageSeqs: [71],
      });
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'prompt_submitted',
        promptText: 'continue after compaction',
        observedAtMs: 1_050,
        source: 'hook',
      });
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'compaction_started',
        observedAtMs: 1_100,
        source: 'hook',
      });
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'compaction_completed',
        agentEventId: 'compaction-after-durable-pending',
        observedAtMs: 149_000,
        source: 'hook',
      });
      vi.setSystemTime(150_000);

      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'prompt_submitted',
        promptText: 'continue after compaction',
        turnId: 'provider-jsonl-row-after-compaction',
        observedAtMs: 150_000,
        source: 'transcript',
      });

      expect(runtimeEvents.filter((event) => (
        event as { kind?: string }
      ).kind === 'transcript-user-text')).toEqual([]);
    } finally {
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
    }
  });

  it.each(['closed', 'failed', 'already-closed'] as const)('drops active observation on explicit disposal without claiming native exit (%s)', async (disposition) => {
    const terminalHost = createTerminalHostFixture();
    const hooks = createSessionHooksFixture();
    const ctx = createPluginContextFixture(terminalHost.service, createEventsFixture().service, { sessionHooks: hooks.service });
    const operations = createClaudeUnifiedTerminalProviderOperations({ ctx, directory: '/tmp/claude-project',
      happierSessionId: 'unified-observer-dispose', hostPreference: 'zellij', launchEnv: {}, permissionMode: 'default' });
    const activity: AgentSessionRuntimeEvent[] = [];
    operations.subscribeCanonicalAgentSessionEvents(event => activity.push(event));
    await operations.prepareTerminalPresentation();
    const request = hooks.service.startServer.mock.calls[0]?.[0];
    if (!request?.onSessionHook) throw new Error('Session hook server was not started');
    await request.onSessionHook('observer-dispose-provider', { hook_event_name: 'PostToolUse', session_id: 'observer-dispose-provider',
      tool_name: 'Agent', tool_response: { status: 'async_launched', agentId: 'agent-active-at-disposal' } });
    await vi.waitFor(() => expect(activity.at(-1)).toMatchObject({ state: 'active', activeCount: 1 }));
    if (disposition === 'already-closed') {
      await operations.observeTerminalLifecycle({ agentId: 'claude', type: 'process_exited', exitCode: 0, signal: null, nativeExited: true });
      expect(activity.at(-1)).toMatchObject({ state: 'idle', activeCount: 0 });
    }
    const failure = new Error('Terminal disposal refused at OS boundary');
    if (disposition === 'failed') vi.mocked(terminalHost.service.dispose).mockRejectedValue(failure);
    try {
      if (disposition === 'failed') await expect(operations.disposeProviderSession()).rejects.toBe(failure);
      else await operations.disposeProviderSession();
      expect(activity.at(-1)).toMatchObject({ state: disposition === 'already-closed' ? 'idle' : 'unknown', activeCount: 0 });
    } finally {
      vi.mocked(terminalHost.service.dispose).mockResolvedValue(undefined);
      await operations.disposeProviderSession();
    }
    // A terminal that did not close at the first Stop is still there for the second one.
    const closed = vi.mocked(terminalHost.service.dispose).mock.calls.map(([handle]) => handle);
    expect(closed).toEqual(disposition === 'failed' ? [closed[0], closed[0]] : [closed[0]]);
  });

  it('leaves no terminal behind when Stop comes while it is being created', async () => {
    const terminalHost = createTerminalHostFixture();
    let finishCreation!: () => void;
    const creation = new Promise<void>(resolve => { finishCreation = resolve; });
    vi.mocked(terminalHost.service.createOrAttachHost).mockImplementation(async () => { await creation; return terminalHost.handle; });
    const ctx = createPluginContextFixture(terminalHost.service, createEventsFixture().service, { sessionHooks: createSessionHooksFixture().service });
    const operations = createClaudeUnifiedTerminalProviderOperations({ ctx, directory: '/tmp/claude-project',
      happierSessionId: 'unified-stop-during-creation', hostPreference: 'zellij', launchEnv: {}, permissionMode: 'default' });
    const opening = operations.prepareTerminalPresentation().then(() => 'opened', () => 'refused');
    await vi.waitFor(() => expect(terminalHost.service.createOrAttachHost).toHaveBeenCalledOnce());
    await operations.disposeProviderSession('session_closed');
    finishCreation();
    expect(await opening).toBe('refused');
    expect(vi.mocked(terminalHost.service.dispose).mock.calls)
      .toEqual([[terminalHost.handle, { kind: 'destroy_owned_host', reason: 'session_closed' }]]);
  });

  it.each([
    { paneDead: true, nativeExited: false, expectedState: 'unknown', expectedCount: 0 },
    { paneDead: false, nativeExited: false, expectedState: 'active', expectedCount: 1 },
    { paneDead: true, nativeExited: true, expectedState: 'idle', expectedCount: 0 },
  ])('demotes unresolved Activity after pane loss (paneDead=$paneDead, nativeExited=$nativeExited)', async ({ paneDead, nativeExited, expectedState, expectedCount }) => {
    const terminalHost = createTerminalHostFixture();
    const hooks = createSessionHooksFixture();
    const ctx = createPluginContextFixture(terminalHost.service, createEventsFixture().service, { sessionHooks: hooks.service });
    const operations = createClaudeUnifiedTerminalProviderOperations({ ctx, directory: '/tmp/claude-project',
      happierSessionId: 'unified-pane-loss', hostPreference: 'zellij', launchEnv: {}, permissionMode: 'default' });
    const activity: AgentSessionRuntimeEvent[] = [];
    const providerEvents: ClaudeProviderEvent[] = [];
    operations.subscribeCanonicalAgentSessionEvents(event => activity.push(event));
    operations.subscribeProviderEvents(event => providerEvents.push(event));
    try {
      await operations.prepareTerminalPresentation();
      const request = hooks.service.startServer.mock.calls[0]?.[0];
      if (!request?.onSessionHook) throw new Error('Session hook server was not started');
      await request.onSessionHook('pane-loss-provider', { hook_event_name: 'PostToolUse', session_id: 'pane-loss-provider',
        tool_name: 'Agent', tool_response: { status: 'async_launched', agentId: 'agent-active-at-pane-loss' } });
      await vi.waitFor(() => expect(activity.at(-1)).toMatchObject({ state: 'active', activeCount: 1 }));
      if (nativeExited) {
        await operations.observeTerminalLifecycle({ agentId: 'claude', type: 'process_exited', exitCode: 0, signal: null, nativeExited: true });
        expect(activity.at(-1)).toMatchObject({ state: 'idle', activeCount: 0 });
      }
      const failedTurnsBeforePaneLoss = providerEvents.filter(event => event.kind === 'turn-failed');
      vi.mocked(terminalHost.service.evaluateLiveness).mockResolvedValue({ paneAlive: false, paneDead, observedAt: 200 });
      await operations.prepareTerminalPresentation();
      expect(activity.at(-1)).toMatchObject({ state: expectedState, activeCount: expectedCount });
      // Readiness owns this failure; losing a pane must not fabricate another process-exit turn.
      expect(providerEvents.filter(event => event.kind === 'turn-failed')).toEqual(failedTurnsBeforePaneLoss);
    } finally { await operations.disposeProviderSession(); }
  });

  describe('idle session-scoped failures (SILENT-F1 port: idle host deaths must not be silent)', () => {
    function readTurnEvents(runtimeEvents: readonly unknown[]): Readonly<{
      turnStarts: ReadonlyArray<Readonly<{ kind: string; turnId: string }>>;
      turnFails: ReadonlyArray<Readonly<{ kind: string; turnId: string; issue?: unknown }>>;
    }> {
      const isTurnEvent = (event: unknown): event is Readonly<{ kind: string; turnId: string; issue?: unknown }> =>
        typeof event === 'object' && event !== null
        && 'kind' in event && 'turnId' in event
        && typeof (event as { turnId: unknown }).turnId === 'string';
      const turnEvents = runtimeEvents.filter(isTurnEvent);
      return {
        turnStarts: turnEvents.filter((event) => event.kind === 'turn-start'),
        turnFails: turnEvents.filter((event) => event.kind === 'turn-failed'),
      };
    }

    it('surfaces a structured failed turn (turn-start then turn-failed) when the host process exits while idle', async () => {
      const terminalHost = createTerminalHostFixture();
      const events = createEventsFixture();
      const ctx = createPluginContextFixture(terminalHost.service, events.service);
      const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
        ctx,
        directory: '/tmp/claude-project',
        happierSessionId: 'happy-session-idle-exit',
        hostPreference: 'zellij',
        launchEnv: {},
        permissionMode: 'default',
      }));
      const runtime = envelope.operations;
      const runtimeEvents: unknown[] = [];
      const runtimeActivityEvents: AgentSessionRuntimeEvent[] = [];
      runtime.subscribeRuntimeEvents((event) => {
        runtimeEvents.push(event);
      });
      runtime.subscribeCanonicalAgentSessionEvents((event) => runtimeActivityEvents.push(event));

      try {
        await runtime.startProviderSession();
        const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
          observeTerminalLifecycle(observation: unknown): Promise<void>;
        }>;
        const activityEventCountBeforeExit = runtimeActivityEvents.length;
        // No turn in flight: the host process dies while the session is idle.
        await nativeRuntime.observeTerminalLifecycle({
          agentId: 'claude',
          type: 'process_exited',
          exitCode: 1,
          signal: null,
        });

        const { turnStarts, turnFails } = readTurnEvents(runtimeEvents);
        expect(turnFails).toHaveLength(1);
        expect(turnFails[0]).toEqual(expect.objectContaining({
          kind: 'turn-failed',
          sessionId: 'happy-session-idle-exit',
          issue: expect.objectContaining({
            source: 'agent_process_exit',
            code: 'claude.process_exited',
          }),
        }));
        expect((turnFails[0].issue as { sanitizedPreview?: string }).sanitizedPreview).not.toContain(
          'while a turn was in flight',
        );
        // The allocated turn must be KNOWN to the session-turn lifecycle: begin precedes fail.
        expect(turnStarts).toHaveLength(1);
        expect(turnStarts[0].turnId).toBe(turnFails[0].turnId);
        expect(runtimeEvents.indexOf(turnStarts[0])).toBeLessThan(runtimeEvents.indexOf(turnFails[0]));
        expect(runtimeActivityEvents.slice(activityEventCountBeforeExit)).toEqual([
          expect.objectContaining({
            kind: 'runtime-activity-snapshot',
            state: 'unknown',
            activeCount: 0,
          }),
        ]);
        // The idle failure must not poison the next turn's completion contract.
        await expect(runtime.waitForTurnCompletion()).resolves.toBeUndefined();
      } finally {
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
      }
    });

    it('projects a primary usage failure even when it arrives with no active turn', async () => {
      const terminalHost = createTerminalHostFixture();
      const events = createEventsFixture();
      const ctx = createPluginContextFixture(terminalHost.service, events.service);
      const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
        ctx,
        directory: '/tmp/claude-project',
        happierSessionId: 'happy-session-late-report',
        hostPreference: 'zellij',
        launchEnv: {},
        permissionMode: 'default',
      }));
      const runtime = envelope.operations;
      const runtimeEvents: unknown[] = [];
      runtime.subscribeRuntimeEvents((event) => {
        runtimeEvents.push(event);
      });

      try {
        await runtime.startProviderSession();
        const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
          observeTerminalLifecycle(observation: unknown): Promise<void>;
        }>;
        await nativeRuntime.observeTerminalLifecycle({
          agentId: 'claude',
          type: 'turn_failed',
          turnId: null,
          reason: 'stop_failure_hook',
          detail: "You've hit your session limit",
          evidence: { status: 429, type: 'rate_limit_error', message: "You've hit your session limit" },
          source: 'hook',
        });

        const { turnStarts, turnFails } = readTurnEvents(runtimeEvents);
        expect(turnStarts).toHaveLength(1);
        expect(turnFails).toHaveLength(1);
        expect(turnFails[0]).toMatchObject({ issue: { source: 'usage_limit' } });
      } finally {
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
      }
    });

    it.each(['host-exit', 'session-end'] as const)('keeps provider activity unknown after %s without physical provider-stop proof', async (evidence) => {
      const terminalHost = createTerminalHostFixture();
      const events = createEventsFixture();
      const ctx = createPluginContextFixture(terminalHost.service, events.service);
      const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
        ctx,
        directory: '/tmp/claude-project',
        happierSessionId: 'happy-session-active-exit',
        hostPreference: 'zellij',
        launchEnv: {},
        permissionMode: 'default',
      }));
      const runtime = envelope.operations;
      const runtimeActivityEvents: AgentSessionRuntimeEvent[] = [];
      runtime.subscribeCanonicalAgentSessionEvents((event) => runtimeActivityEvents.push(event));

      try {
        await runtime.startProviderSession();
        const hookRequest = vi.mocked(ctx.agentRuntime.sessionHooks.startServer).mock.calls[0]?.[0];
        if (!hookRequest?.onSessionHook) throw new Error('Claude Unified session hook server was not started');
        await hookRequest.onSessionHook('claude-session-active-exit', {
          hook_event_name: 'PostToolUse',
          session_id: 'claude-session-active-exit',
          tool_name: 'Agent',
          tool_response: { status: 'async_launched', agentId: 'agent-active-at-exit' },
        });
        await vi.waitFor(() => expect(runtimeActivityEvents.at(-1)).toEqual(expect.objectContaining({
          state: 'active',
          activeCount: 1,
        })));
        const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
          observeTerminalLifecycle(observation: unknown): Promise<void>;
        }>;
        if (evidence === 'host-exit') {
          await nativeRuntime.observeTerminalLifecycle({
            agentId: 'claude', type: 'process_exited', exitCode: 1, signal: null,
          });
        } else {
          await hookRequest.onSessionHook('claude-session-active-exit', {
            hook_event_name: 'SessionEnd', session_id: 'claude-session-active-exit',
          });
        }
        expect(runtimeActivityEvents.at(-1)).toEqual(expect.objectContaining({
          kind: 'runtime-activity-snapshot',
          state: 'unknown',
          activeCount: 0,
        }));

        await hookRequest.onSessionHook('claude-session-active-exit', {
          hook_event_name: 'PostToolUse',
          session_id: 'claude-session-active-exit',
          tool_name: 'TaskOutput',
          tool_input: { task_id: 'agent-active-at-exit' },
          tool_response: { retrieval_status: 'success', task: { task_id: 'agent-active-at-exit', status: 'completed' } },
        });
        await vi.waitFor(() => expect(runtimeActivityEvents.at(-1)).toEqual(expect.objectContaining({
          kind: 'runtime-activity-snapshot',
          state: 'unknown',
          activeCount: 0,
        })));
        await hookRequest.onSessionHook('claude-session-active-exit', {
          hook_event_name: 'PostToolUse', session_id: 'claude-session-active-exit', tool_name: 'Agent',
          tool_response: { status: 'async_launched', agentId: 'fresh-agent' },
        });
        await vi.waitFor(() => expect(runtimeActivityEvents.at(-1)).toMatchObject({ state: 'active', activeCount: 1 }));
        await hookRequest.onSessionHook('claude-session-active-exit', {
          hook_event_name: 'PostToolUse', session_id: 'claude-session-active-exit', tool_name: 'TaskOutput',
          tool_input: { task_id: 'fresh-agent' },
          tool_response: { retrieval_status: 'success', task: { task_id: 'fresh-agent', status: 'completed' } },
        });
        await vi.waitFor(() => expect(runtimeActivityEvents.at(-1)).toMatchObject({
          state: 'unknown', activeCount: 0,
        }));
      } finally {
        await runtime.resetOrDisposeRuntime().catch(() => undefined);
      }
    });

    it('ignores a host process exit observed after disposal', async () => {
      const terminalHost = createTerminalHostFixture();
      const events = createEventsFixture();
      const ctx = createPluginContextFixture(terminalHost.service, events.service);
      const envelope = expectRuntimeEnvelope(createClaudeUnifiedTerminalTurnOperations({
        ctx,
        directory: '/tmp/claude-project',
        happierSessionId: 'happy-session-disposed-exit',
        hostPreference: 'zellij',
        launchEnv: {},
        permissionMode: 'default',
      }));
      const runtime = envelope.operations;
      const runtimeEvents: unknown[] = [];
      runtime.subscribeRuntimeEvents((event) => {
        runtimeEvents.push(event);
      });

      await runtime.startProviderSession();
      await runtime.resetOrDisposeRuntime().catch(() => undefined);
      const nativeRuntime = envelope.nativeRuntime as unknown as Readonly<{
        observeTerminalLifecycle(observation: unknown): Promise<void>;
      }>;
      await nativeRuntime.observeTerminalLifecycle({
        agentId: 'claude',
        type: 'process_exited',
        exitCode: null,
        signal: 'SIGHUP',
      });

      const { turnStarts, turnFails } = readTurnEvents(runtimeEvents);
      expect(turnStarts).toHaveLength(0);
      expect(turnFails).toHaveLength(0);
    });
  });
});
