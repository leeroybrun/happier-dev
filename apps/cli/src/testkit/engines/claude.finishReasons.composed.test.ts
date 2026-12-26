import { describe, expect, it, vi } from 'vitest';

import { withClaudeEngine } from './claude';
import { openSession, startRun } from './host';

describe.each([['Session', openSession], ['background Run', startRun]] as const)('Claude Code completion in a %s', (surface, start) => {
  // Claude Code 2.1.358 stream-json with a local Anthropic API stand-in. The CLI
  // writes a synthetic error row followed by a result with subtype "success".
  it.each([
    ['max_output_tokens', 'stop_sequence', "API Error: Claude's response exceeded the 32000 output token maximum."],
    ['invalid_request', 'refusal', "API Error: Sonnet 4.5 can't help with this. Start a new session to continue."],
  ])('shows the reason for %s and submits only once', (error, stopReason, message) => withClaudeEngine(async engine => {
    const conversation = await start(engine, 'First message');
    try {
      await vi.waitFor(() => expect(engine.vendor.prompts).toHaveLength(1));
      await engine.vendor.replay!([
        {
          type: 'assistant', error, uuid: '$id', session_id: '$conversation', parent_tool_use_id: null,
          message: { id: '$id', type: 'message', role: 'assistant', model: '<synthetic>', stop_reason: stopReason,
            content: [{ type: 'text', text: message }] },
        },
        {
          type: 'result', uuid: '$id', session_id: '$conversation', subtype: 'success', is_error: true,
          api_error_status: null, stop_reason: stopReason, terminal_reason: 'api_error', result: message,
        },
      ]);
      expect(await conversation.outcome()).toMatchObject({ status: 'failed' });
      await vi.waitFor(() => expect(conversation.shown()).toContain(message));
      expect(engine.vendor.prompts).toHaveLength(1);
    } finally { await conversation.dispose(); }
  }));

  it('shows that the model returned no answer when the result completed empty', () => withClaudeEngine(async engine => {
    const conversation = await start(engine, 'First message');
    try {
      await vi.waitFor(() => expect(engine.vendor.prompts).toHaveLength(1));
      await engine.vendor.replay!([{
        type: 'result', uuid: '$id', session_id: '$conversation', subtype: 'success', is_error: false,
        api_error_status: null, stop_reason: 'end_turn', terminal_reason: 'completed', result: '',
      }]);
      expect(await conversation.outcome()).toMatchObject({ status: 'completed' });
      const notice = 'Claude finished without returning an answer.';
      if (surface === 'Session') await vi.waitFor(() => expect(conversation.shown()).toContain(notice));
      // A Run's text is its result; whoever reads it must not take our sentence for the Agent's answer.
      else expect(conversation.shown()).not.toContain(notice);
      expect(engine.vendor.prompts).toHaveLength(1);
    } finally { await conversation.dispose(); }
  }));
});
