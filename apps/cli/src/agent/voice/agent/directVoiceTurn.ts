import { decodeVoiceAssistantActions, getVoiceActionFunctionTool, type VoiceAssistantAction } from '@happier-dev/protocol/voice/actions';
import { parseVoiceToolResultsFollowUp, VOICE_TOOL_RESULT_INSTRUCTIONS_PREFIX, VOICE_TOOL_RESULTS_JSON_PREFIX } from '@happier-dev/protocol/voice/toolResultsChannel';

import type { ExecutionRunVoiceTurnImage } from '@happier-dev/protocol/execution/runs/streaming';
import type { GenerateBackgroundTaskText } from '@/providers/broker/backgroundTaskRequest';
import { VoiceAgentError } from './voiceAgentTypes';

export type DirectVoiceTurn = ((input: Readonly<{
  userText: string;
  prompt: string;
  images?: readonly ExecutionRunVoiceTurnImage[];
  signal: AbortSignal;
  onTextDelta?: (delta: string) => void;
}>) => Promise<Readonly<{ text: string; actions: VoiceAssistantAction[]; sentPreparedPrompt: boolean }>>) & Readonly<{ imageDestination?: string }>;

/** Correlate client-owned Action outcomes with the provider's original tool call IDs. */
export function bindDirectVoiceTurn(
  createStreaming: NonNullable<GenerateBackgroundTaskText['createStreaming']>,
  imageDestination?: string,
): DirectVoiceTurn {
  const tool = getVoiceActionFunctionTool();
  const stream = createStreaming([tool]);
  let pending: readonly { id: string; action: VoiceAssistantAction }[] = [];
  const send: DirectVoiceTurn = async ({ userText, prompt, signal, onTextDelta, images }) => {
    let turn: Parameters<typeof stream>[0] = { text: prompt, signal, onTextDelta, ...(imageDestination ? { images } : {}) };
    if (userText.trimStart().startsWith(VOICE_TOOL_RESULTS_JSON_PREFIX)) {
      const payload = parseVoiceToolResultsFollowUp(userText);
      const results = payload && typeof payload === 'object' && 'toolResults' in payload ? payload.toolResults : undefined;
      if (!Array.isArray(results) || !pending.length || results.length !== pending.length) {
        throw new VoiceAgentError('VOICE_AGENT_START_FAILED', 'Voice tool results do not match the pending calls.');
      }
      const toolResults = pending.map(({ id, action }, index) => {
        const result: unknown = results[index];
        if (!result || typeof result !== 'object' || !('t' in result) || result.t !== action.t || !('result' in result)) {
          throw new VoiceAgentError('VOICE_AGENT_START_FAILED', 'Voice tool results do not match the pending calls.');
        }
        return { id, output: JSON.stringify(result.result ?? null) };
      });
      const followUpInstruction = userText.split('\n')
        .find(line => line.startsWith(VOICE_TOOL_RESULT_INSTRUCTIONS_PREFIX))?.trimEnd();
      turn = { toolResults, followUpInstruction, signal, onTextDelta };
    } else {
      pending = [];
    }
    const result = await stream(turn);
    pending = result.toolCalls.map(call => {
      const decoded = decodeVoiceAssistantActions([call.args]);
      const action = decoded.actions[0];
      if (call.name !== tool.name || !action || decoded.failure) {
        throw new VoiceAgentError('VOICE_AGENT_START_FAILED', 'The provider requested an invalid Voice Action.');
      }
      return { id: call.id, action };
    });
    return { text: result.text, actions: pending.map(entry => entry.action), sentPreparedPrompt: 'text' in turn };
  };
  return Object.assign(send, { imageDestination });
}
