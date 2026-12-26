import { readClaudeAssistantModelId } from '@happier-dev/plugin-sdk/agents';
import { isReplayClaudeAgentSdkMessage } from './remote/sdk/providerActivity.js';

export type ClaudeEffectiveModelEvidence = Readonly<{
  modelId: string;
  displayName?: string | null;
  contextWindowTokens?: number | null;
  reasoningEffort?: string | null;
}>;

export type ClaudeEffectiveModelEvidenceSubscription = (
  listener: (evidence: ClaudeEffectiveModelEvidence) => void,
) => () => void;

export { readClaudeAssistantModelId };

export function readClaudeMainChainAssistantModelId(value: unknown): string | null {
  const row = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Readonly<Record<string, unknown>> : null;
  if (!row || isReplayClaudeAgentSdkMessage(row) || row.isSidechain === true || (typeof row.parent_tool_use_id === 'string' && row.parent_tool_use_id.trim())) return null;
  return readClaudeAssistantModelId(row);
}
