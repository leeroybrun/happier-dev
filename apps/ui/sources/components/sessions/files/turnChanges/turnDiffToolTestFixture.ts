import { BUNDLED_AGENT_CONTRIBUTION_IDENTITIES } from '@happier-dev/agents/agent-ids';
import { ToolHappierMetaV3Schema } from '@happier-dev/protocol/tools/v2';
import type { TurnChangeToolMetadata } from '@happier-dev/protocol/sessions/messages/canonicalTurnDiffTool';

export function createTurnDiffToolMetadataFixture(
    agentId: 'claude' | 'codex',
    turn: Omit<TurnChangeToolMetadata, 'provider'>,
) {
    return {
        ...ToolHappierMetaV3Schema.parse({
            v: 3,
            protocol: 'native',
            agent: BUNDLED_AGENT_CONTRIBUTION_IDENTITIES[agentId],
            rawToolName: 'Diff',
            canonicalToolName: 'Diff',
        }),
        sessionChangeScope: 'turn',
        provider: agentId,
        ...turn,
    };
}
