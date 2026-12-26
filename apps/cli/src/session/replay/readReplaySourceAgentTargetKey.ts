import { resolveAgentExecutionTargetFromSessionMetadata } from '@happier-dev/agents';
import { buildBackendTargetKeyV2, type BackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';

export function readReplaySourceAgentTargetKey(metadata: Record<string, unknown> | null): BackendTargetKeyV2 | null {
  const target = resolveAgentExecutionTargetFromSessionMetadata(metadata);
  return target ? buildBackendTargetKeyV2(target) : null;
}
