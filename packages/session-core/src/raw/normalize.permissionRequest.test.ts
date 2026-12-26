import { describe, expect, it } from 'vitest';
import { normalizeRawMessage } from './normalize.js';
import { formatPermissionRequestSummary } from '@happier-dev/protocol';

describe('typesRaw.normalizeRawMessage (permission-request)', () => {
  it("keeps the Agent's description without treating it as the shell command", () => {
    const raw = {
      role: 'agent',
      content: {
        type: 'acp',
        agentId: 'codex',
        data: {
          type: 'permission-request',
          permissionId: 'perm_1',
          toolName: 'Bash',
          description: 'Run: echo hello',
        },
      },
      meta: { source: 'cli' },
    };

    const normalized = normalizeRawMessage('msg_perm_1', null, 1000, raw);
    expect(normalized?.role).toBe('agent');
    const toolCall = normalized?.role === 'agent' ? normalized.content[0] : undefined;
    expect(toolCall).toMatchObject({
      type: 'tool-call',
      name: 'Bash',
      input: { title: 'Run: echo hello' },
    });
    if (toolCall?.type !== 'tool-call') throw new Error('Expected a normalized tool call');

    const summary = formatPermissionRequestSummary({
      toolName: toolCall.name,
      toolInput: toolCall.input,
      labels: { commandUnstated: () => 'command missing' },
    });
    expect(summary).toBe('command missing');
  });
});
