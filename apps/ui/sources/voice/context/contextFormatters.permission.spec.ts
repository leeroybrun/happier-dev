import { afterEach, describe, expect, it } from 'vitest';

import { preloadTranslationsForSettings, setPreferredLanguageFromSettings } from '@/text';

import { formatPermissionRequest, summarizeAgentRequestForVoiceHuman } from './contextFormatters';
import { getVoiceContextFormatterPrefs } from './voiceContextPrefs';

const SHARE_ALL = {
  voiceShareSessionSummary: true,
  voiceShareRecentMessages: true,
  voiceRecentMessagesCount: 10,
  voiceShareToolNames: true,
  voiceShareToolArgs: true,
  voiceShareFilePaths: true,
  voiceSharePermissionRequests: true,
  voiceShareDeviceInventory: true,
} as const;

describe('formatPermissionRequest privacy', () => {
  afterEach(() => setPreferredLanguageFromSettings(null));

  it('localizes human-spoken request framing without changing authored question text', async () => {
    await preloadTranslationsForSettings('es');
    setPreferredLanguageFromSettings('es');
    const permission = summarizeAgentRequestForVoiceHuman('permission', 'req_es', 'Bash', { command: 'pwd' }, SHARE_ALL);
    const question = summarizeAgentRequestForVoiceHuman('user_action', 'req_question_es', 'ask_user_question', {
      questions: [{ question: 'Keep this exact authored question?', options: [{ label: 'Yes' }] }],
    }, SHARE_ALL);

    expect(permission).toContain('La sesión de código necesita permiso');
    expect(question).toContain('La sesión de código necesita tu respuesta');
    expect(question).toContain('Keep this exact authored question?');
  });
  it('reads an Agent\'s words as its words, never as the operation', () => {
    const spoken = (tool: string, args: unknown) => summarizeAgentRequestForVoiceHuman('permission', 'req_words', tool, args, SHARE_ALL);
    const unnamed = spoken('execute', { _acp: { title: 'Clean up', kind: 'execute' } });
    expect(unnamed).toContain('The Agent didn’t say what it wants to run');
    expect(unnamed).toContain('The Agent says: Clean up');
    // A saved rule the choice offers says what a later yes would cover, not what runs now.
    const nativeChoices = { requirementId: 'rule', source: 'codex', choices: [{ id: 'execpolicy:0', label: 'Always allow', scope: 'localPersistent' as const,
      decision: 'approved_execpolicy_amendment' as const, rulePreview: 'git fetch', response: { approved: true, decision: 'approved_execpolicy_amendment' as const } }] };
    const withRule = summarizeAgentRequestForVoiceHuman('permission', 'req_rule', 'Bash', {}, SHARE_ALL, undefined, { nativeChoices });
    expect(withRule).toContain('The Agent didn’t say what it wants to run');
    expect(withRule).not.toContain('git fetch');
    expect(spoken('Write', { title: 'Write notes.txt', _acp: { title: 'Write notes.txt' } })).toContain('The Agent says: Write notes.txt');
  });

  it('includes tool args when sharing is explicitly enabled', () => {
    const result = formatPermissionRequest(
      'sess_1',
      'req_1',
      'execute',
      { secret: 'shh', path: '/tmp/a' },
      SHARE_ALL,
    );
    expect(result).toContain('<tool_name>execute</tool_name>');
    expect(result).toContain('<request_id>req_1</request_id>');
    expect(result).not.toContain('sess_1');
    expect(result).toContain('Coding assistant is requesting permission');
    expect(result).toContain('<tool_args>');
    expect(result).toContain('shh');
    expect(result).toContain('/tmp/a');
    expect(result).not.toContain('<tool_args_redacted>');
  });

  it.each([
    { label: 'null args', args: null, leakedText: 'null' },
    { label: 'string args', args: 'SECRET=abc', leakedText: 'SECRET=abc' },
    { label: 'array args', args: ['token=abc', '/Users/alice/project'], leakedText: '/Users/alice/project' },
    { label: 'nested object args', args: { auth: { apiKey: 'sk-live' } }, leakedText: 'sk-live' },
  ])('redacts args when voiceShareToolArgs is false for $label', ({ args, leakedText }) => {
    const result = formatPermissionRequest(
      'sess_2',
      'req_2',
      'read',
      args,
      { ...SHARE_ALL, voiceShareToolArgs: false },
    );
    expect(result).toContain('<tool_args_redacted>true</tool_args_redacted>');
    expect(result).not.toContain('<tool_args>');
    expect(result).not.toContain(leakedText);
  });

  it('redacts file paths inside args when voiceShareFilePaths is false', () => {
    const result = formatPermissionRequest(
      'sess_3',
      'req_3',
      'read',
      { path: '/Users/alice/SecretRepo/README.md' },
      { ...SHARE_ALL, voiceShareFilePaths: false },
    );
    expect(result).toContain('<tool_args>');
    expect(result).toContain('<path_redacted>');
    expect(result).not.toContain('/Users/alice/SecretRepo/README.md');
  });

  it.each([true, false])('uses the current preference for request guidance before using more tools (enabled=%s)', (canApproveRequests) => {
    const result = formatPermissionRequest(
      'sess_4',
      'req_4',
      'Bash',
      { command: 'rm -rf /tmp/x' },
      { ...SHARE_ALL, ...getVoiceContextFormatterPrefs({ settings: { voice: { canApproveRequests } } }) },
    );

    expect(result).toContain('Interrupt your previous plan and tell the human about this request now.');
    expect(result).toContain(canApproveRequests ? 'Voice approvals are enabled' : 'Voice approvals are off');
    if (canApproveRequests) expect(result).toContain('Use the canonical request tools to approve or deny');
    else expect(result).toContain('It waits for a tap on its card on the screen');
    expect(result).toContain('<request_id>req_4</request_id>');
    expect(result).toContain('do not send new coding work to that Session');
    expect(result).toContain('working in other Sessions remain available');
    expect(result).toContain('read-only Inbox requests');
    expect(result).toContain('Never claim it was settled until canonical session updates show the result.');
  });

  it('names the requested command before asking for permission', () => {
    const result = summarizeAgentRequestForVoiceHuman(
      'permission',
      'req_4',
      'Bash',
      { command: '/bin/bash -lc "printf secrets > /tmp/x"' },
      SHARE_ALL,
    );

    expect(result).toContain('needs permission');
    expect(result).toContain('terminal command');
    expect(result).toContain('printf secrets > /tmp/x');
    expect(result).not.toContain('req_4');
  });

  it('speaks the beginning of a long command while retaining the complete model context', () => {
    const command = `printf '${'1234567890'.repeat(470)}TAIL'`;
    const args = { command };
    const spoken = summarizeAgentRequestForVoiceHuman('permission', 'long', 'Bash', args, SHARE_ALL);
    expect(spoken).toContain(command.slice(0, 40));
    expect(spoken).toContain('The full command is on the approval card.');
    expect(spoken).not.toContain('TAIL');
    expect(summarizeAgentRequestForVoiceHuman('permission', 'long', 'Bash', args, SHARE_ALL,
      undefined, undefined, 'model')).toContain(command);
    expect(formatPermissionRequest('session', 'long', 'Bash', args, SHARE_ALL)).toContain(command);
  });

  it('names the requesting Session only when Session summary sharing permits it', () => {
    const summarize = (share: boolean) => summarizeAgentRequestForVoiceHuman('permission', 'req_named', 'Bash',
      { command: 'pwd' }, { ...SHARE_ALL, voiceShareSessionSummary: share }, 'Morning Coffee');
    expect(summarize(true)).toContain('Morning Coffee');
    expect(summarize(false)).not.toContain('Morning Coffee');
  });

  it('names a custom tool and its authored permission title', () => {
    const result = summarizeAgentRequestForVoiceHuman('permission', 'req_custom', 'deploy_preview',
      { permission: { title: 'Deploy branch voice-fix to preview' } }, SHARE_ALL);
    expect(result).toContain('deploy_preview');
    expect(result).toContain('Deploy branch voice-fix to preview');
  });

  it.each([
    ['Bash', 'run a terminal command'],
    ['Patch', 'change files'],
    ['apply_patch', 'change files'],
    ['custom_tool', 'continue with the requested action'],
  ])('describes %s without disclosing private arguments or speaking a tool name', (toolName, action) => {
    const result = summarizeAgentRequestForVoiceHuman('permission', 'req_private_args', toolName,
      { command: 'echo SECRET', title: 'PRIVATE REQUEST', patch: 'PRIVATE CONTENT' },
      { ...SHARE_ALL, voiceShareToolArgs: false }, 'List project root files');

    expect(result).toContain(action);
    expect(result).not.toContain(toolName);
    expect(result).not.toContain('SECRET');
    expect(result).not.toContain('PRIVATE');
    expect(result).toContain('The session “List project root files”');
  });

  it.each(['Bash', 'Patch'])('does not reveal %s semantics when tool-name sharing is disabled', (toolName) => {
    const result = summarizeAgentRequestForVoiceHuman('permission', 'req_private_name', toolName,
      { command: 'echo SECRET' }, { ...SHARE_ALL, voiceShareToolNames: false });

    expect(result).toContain('continue with the requested action');
    expect(result).not.toContain('terminal');
    expect(result).not.toContain('change files');
    expect(result).not.toContain(toolName);
    expect(result).not.toContain('SECRET');
  });

  it('redacts file paths inside the human-facing permission summary when file path sharing is disabled', () => {
    const result = summarizeAgentRequestForVoiceHuman(
      'permission',
      'req_5',
      'write',
      { filepath: '/Users/alice/SecretRepo/src/private.ts' },
      { ...SHARE_ALL, voiceShareFilePaths: false },
    );

    expect(result).toContain('needs permission');
    expect(result).toContain('<path_redacted>');
    expect(result).not.toContain('/Users/alice/SecretRepo/src/private.ts');
  });
});
