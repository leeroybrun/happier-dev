import { buildQualifiedPluginContributionKey } from '@happier-dev/plugin-sdk';
import { createAcpConversationOpener } from '@happier-dev/plugin-sdk/agents/runtime';
import { join } from 'node:path';
import type { AgentAcpRuntimeOptions, AgentRuntimeFactory, AgentSessionOpenRequest } from '@happier-dev/plugin-sdk/agents/runtime';
import { KIMI_ACP_COMMAND, resolveKimiSessionModeIds } from '../acp/preflight.js';
import { KIMI_BUILD_MODE_ID, KIMI_PERMISSION_MODE_MAPPING } from '../acp/permissionModes.js';
import { KIMI_ACP_MANAGED_HOOK_FILES } from '../acp/managedHookFiles.js';
import { createKimiWireSource } from '../acp/wireSource.js';
import { projectKimiTerminalEvidence } from '../acp/failures.js';
import { projectKimiChildTasks, resolveKimiAgentToolName } from '../acp/childTasks.js';
import { KIMI_TERMINAL_CONTRIBUTION } from '../terminal/contribution.js';
import { KIMI_RENEWAL_SERVICE_ID, openKimiRenewedSignIn } from './renewedSignIn.js';
import { KIMI_ACCESS_TOKEN_ENV, KIMI_ACCESS_TOKEN_EXPIRY_ENV } from '../../connectedAccounts/service.js';
export { kimiExternalSessionsContribution } from '../externalSessions/contribution.js';

const options: AgentAcpRuntimeOptions = {
  transport: {
    kind: 'stdio', executable: { kind: 'systemTool', id: KIMI_ACP_COMMAND.toolId },
    args: [...KIMI_ACP_COMMAND.args],
    timeouts: { initializeMs: 90_000, idleMs: 500 },
  },
  // Both ACP open methods restore the same native state; only load replays history.
  preferSessionResume: true,
  initialSessionModeId: KIMI_BUILD_MODE_ID,
  resolveSessionModeIds: resolveKimiSessionModeIds,
  providerTurnSource: createKimiWireSource(),
  definition: {
    managedHookFiles: KIMI_ACP_MANAGED_HOOK_FILES,
    permissionModeMapping: KIMI_PERMISSION_MODE_MAPPING,
    permissions: {
      projectPlanReview({ toolCall, options }) {
        if (toolCall.title !== 'ExitPlanMode'
          || !options.some(option => option.optionId === 'plan_revise' && option.kind === 'reject_once')
          || !options.some(option => option.optionId === 'plan_reject_and_exit' && option.kind === 'reject_once')) return null;

        // Kimi Code emits the optional plan body before its generated permission prompt.
        const block = toolCall.content && toolCall.content.length > 1 ? toolCall.content[0] : null;
        if (!block || typeof block !== 'object' || !('type' in block) || block.type !== 'content' || !('content' in block)) return {};
        const content = block.content;
        return content && typeof content === 'object' && 'type' in content && content.type === 'text'
          && 'text' in content && typeof content.text === 'string' ? { plan: content.text } : {};
      },
    },
    modelConfigOptionId: 'model', mcp: { policy: 'pass_through' },
    stderrRules: {
      authenticationErrorDetail: 'Authentication error. Run `kimi login` to re-authenticate, then retry.',
      // Kimi logs a failed turn just before it answers the request; the answer carries the reason (observed: 2.9.1).
      suppress: [{ includes: ['"msg":"acp: turn failed"'] }],
    },
    toolNameResolver: resolveKimiAgentToolName,
    sessionUpdates: {
      project: () => null,
      projectTerminalEvidence: projectKimiTerminalEvidence,
      projectToolChildObservations: projectKimiChildTasks,
    },
  },
};

function kimiAcpOptions(request: Pick<AgentSessionOpenRequest, 'providerBinding'>): AgentAcpRuntimeOptions {
  const materialization = request.providerBinding?.materialization;
  if (materialization?.kind !== 'configFile') return options;
  return {
    ...options,
    requiredFiles: materialization.relativePaths.map(relativePath => join(materialization.rootPath, ...relativePath.split(/[\\/]/u))),
  };
}

// Kimi runs these two without asking, so a tool list that leaves them out holds only when they are off.
const KIMI_UNASKED_TOOLS = { WebFetch: 'FetchURL', WebSearch: 'WebSearch' };
const KIMI_DISABLED_TOOLS_ENV = 'KIMI_CODE_TOOLS_DISABLED';

function limitKimiTools({ configuration, launchEnvironment }: Pick<AgentSessionOpenRequest, 'configuration' | 'launchEnvironment'>) {
  const listed = new Set(configuration?.allowedTools?.map(tool => tool.toLowerCase()));
  const disabled = configuration?.unlistedTools !== 'deny' ? []
    : Object.entries(KIMI_UNASKED_TOOLS).flatMap(([name, native]) => listed.has(name.toLowerCase()) ? [] : [native]);
  if (disabled.length === 0) return launchEnvironment;
  return { values: { ...launchEnvironment?.values, [KIMI_DISABLED_TOOLS_ENV]:
    [launchEnvironment?.values[KIMI_DISABLED_TOOLS_ENV], ...disabled].filter(Boolean).join(',') },
    unset: (launchEnvironment?.unset ?? []).filter(name => name !== KIMI_DISABLED_TOOLS_ENV) };
}

export const createKimiAgentRuntime: AgentRuntimeFactory = () => ({
  surfaces: { terminal: KIMI_TERMINAL_CONTRIBUTION },
  sessions: { open: createAcpConversationOpener(async (request, context) => {
    const launchEnvironment = limitKimiTools(request);
    // Exec projects the selected home into the Agent's OS identity after the factory opens.
    if (context.session?.services.nativeLaunch?.separateNativeIdentity) {
      return { options: kimiAcpOptions(request), request: { launchEnvironment } };
    }
    const profileId = 'runId' in request ? undefined : request.connectedAccounts?.find(selection =>
      buildQualifiedPluginContributionKey(selection.account.service) === KIMI_RENEWAL_SERVICE_ID)?.account.accountId;
    const runtimeAuth = await openKimiRenewedSignIn(launchEnvironment?.values, profileId, context.signal);
    if (!runtimeAuth) return { options: kimiAcpOptions(request), request: { launchEnvironment } };
    const { [KIMI_ACCESS_TOKEN_ENV]: _token, [KIMI_ACCESS_TOKEN_EXPIRY_ENV]: _expiry, ...values } = launchEnvironment?.values ?? {};
    return {
      options: kimiAcpOptions(request),
      request: { launchEnvironment: { values, unset: [...(launchEnvironment?.unset ?? []), KIMI_ACCESS_TOKEN_ENV, KIMI_ACCESS_TOKEN_EXPIRY_ENV] } },
      ...('runId' in request ? {} : { overrides: () => ({ runtimeAuth }) }),
    };
  }) },
});
