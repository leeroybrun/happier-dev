import type { ManagedServiceHandle, ManagedServiceSnapshot } from '@happier-dev/plugin-sdk/managed-services';
import type { AgentSessionOpenRequest } from '@happier-dev/plugin-sdk/agents/runtime';

import type { OpenCodeToolPolicy } from '../../permissions/policy.js';
import type { OpenCodeServerClient } from './openCodeServerClient.js';
import type { OpenCodeMcpRegistrationResult, OpenCodeSessionMcpProjection } from './mcpRegistration.js';
import type { OpenCodeServerDialect } from './dialect.js';
import { createOpenCodeServerRuntimeController } from './runtimeController.js';
import type { OpenCodeRuntimeContext } from './runtimeContext.js';
import {
  resolveOpenCodeRuntimeScope,
  type OpenCodeHostRuntimeIdentity,
} from './runtimeEvents.js';

export function createOpenCodeServerRuntime(params: Readonly<{
  ctx: OpenCodeRuntimeContext;
  directory: string;
  client: OpenCodeServerClient;
  env?: Readonly<Record<string, string>>;
  permissionMode?: string | null;
  toolPolicy?: OpenCodeToolPolicy;
  mcpToolPolicy?: AgentSessionOpenRequest['mcpToolPolicy'];
  dialect?: OpenCodeServerDialect;
  providerModelId?: string;
  pinNativeAgent?: boolean;
  startupInstructions?: string | null;
  readManagedServiceSnapshot?: () => ManagedServiceSnapshot | null | undefined;
  stopManagedProcess?: ManagedServiceHandle['stop'];
  restartManagedProcess?: () => Promise<{ mcpRegistration: Promise<OpenCodeMcpRegistrationResult> } | null>;
  mcpRegistration: Promise<OpenCodeMcpRegistrationResult>;
  mcpProjection: OpenCodeSessionMcpProjection;
}> & OpenCodeHostRuntimeIdentity) {
  return createOpenCodeServerRuntimeController({
    ...params,
    scope: resolveOpenCodeRuntimeScope(params),
  });
}
