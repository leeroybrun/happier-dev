import { createAcpConversationOpener } from '@happier-dev/plugin-sdk/agents/runtime';
import type { AgentAcpRuntimeOptions, AgentAcpToolNameResolver, AgentExecutionRunConversationRuntimeV1, AgentExecutionRunOpenRequest, AgentRuntimeContext, AgentRuntimeFactory, AgentSessionOpenRequest, AgentSessionRuntime } from '@happier-dev/plugin-sdk/agents/runtime';
import { CODEBUDDY_ACP_RUNTIME_DECLARATION } from '../acp/runtimeDeclaration.js';
import { projectCodeBuddyTerminalEvidence } from '../acp/failures.js';
import { canonicalizePathSync, resolveHomeDirFromEnvironment } from '@happier-dev/plugin-sdk/fs';
import { CODEBUDDY_NATIVE_HOME, prepareOpenedCodeBuddyTranscriptSource } from '../externalSessions/source.js';
import { CODEBUDDY_TERMINAL_SURFACE } from '../terminal/contribution.js';
import { prepareCodeBuddyConnectedAccount } from './connectedAccounts.js';
import { codeBuddyLaunchSettings, readCodeBuddyOverruledRules, readCodeBuddySavedEnvironment } from './launchSettings.js';
import { createCodeBuddyPromptUsage } from './usage.js';
export { codeBuddyExternalSessionsContribution } from '../externalSessions/contribution.js';

// CodeBuddy Code 2.162 invokes lazily discovered tools through this native ACP wrapper.
export const resolveCodeBuddyAcpToolName: AgentAcpToolNameResolver = ({ toolName, input }) => {
  const nativeName = toolName.trim().toLowerCase();
  if (nativeName !== 'other' && nativeName !== 'unknown' && nativeName !== 'unknown tool' && nativeName !== 'deferexecutetool') return null;
  const acp = input._acp;
  if (!acp || typeof acp !== 'object' || Array.isArray(acp) || !('kind' in acp) || acp.kind !== 'other'
    || !('title' in acp) || typeof acp.title !== 'string' || acp.title.trim().toLowerCase() !== 'deferexecutetool') return null;
  const name = typeof input.toolName === 'string' ? input.toolName.trim() : '';
  if (!name) return null;
  const params = input.params;
  return { toolName: name, input: params && typeof params === 'object' && !Array.isArray(params)
    ? params as Readonly<Record<string, unknown>> : {} };
};

async function prepare(request: AgentSessionOpenRequest | AgentExecutionRunOpenRequest, context: AgentRuntimeContext) {
  // In the home folder itself, CodeBuddy takes the settings of this computer's user, sign-in included, for the
  // project's. A Session with a home of its own (another person's) then reads only its own settings.
  const launched = request.launchEnvironment?.values ?? {};
  const environment = { ...process.env, ...launched };
  const ownSettingsOnly = Boolean(launched[CODEBUDDY_NATIVE_HOME.environmentKey])
    && canonicalizePathSync(request.cwd) === canonicalizePathSync(resolveHomeDirFromEnvironment(environment));
  const ownSettingsArgs = ownSettingsOnly ? ['--setting-sources', 'user'] : [];
  const savedSettings = { environment, ...(ownSettingsOnly ? {} : { cwd: request.cwd }) };
  const nativeSandbox = request.configuration?.nativeSandbox;
  const overruledRules = readCodeBuddyOverruledRules(request.configuration, savedSettings);
  const account = await prepareCodeBuddyConnectedAccount({ modelId: request.configuration?.model.value,
    providerBinding: request.providerBinding, nativeSandbox, overruledRules }, context);
  const { transport, definition } = CODEBUDDY_ACP_RUNTIME_DECLARATION;
  const settings = codeBuddyLaunchSettings({ nativeSandbox, overruledRules });
  // A named model selects the admitted endpoint before the first prompt. An
  // explicit settings env keeps CodeBuddy's saved env from shadowing the
  // Provider-owned child environment. The overlay contains no credential.
  const nativeSettingsArgs = request.providerBinding
    ? ['--model', request.providerBinding.model.id, '--settings', JSON.stringify({ ...settings, env: {} })]
    : ['--settings', JSON.stringify(settings)];
  const env = account || request.providerBinding ? readCodeBuddySavedEnvironment(savedSettings) : undefined;
  // The host removes inherited values under these names, so the chosen account's own stand among the start's values.
  const launchEnvironment = account ? { values: { ...launched, ...account.env },
    unset: (request.launchEnvironment?.unset ?? []).filter(name => !Object.hasOwn(account.env, name.toUpperCase())) } : request.launchEnvironment;
  const options: AgentAcpRuntimeOptions = { transport: { ...transport, args: [...transport.args, ...ownSettingsArgs, ...(account?.args ?? nativeSettingsArgs)], ...(env ? { env } : {}) },
    prepareExternalTranscriptSource: ({ cwd, environment }) => prepareOpenedCodeBuddyTranscriptSource(cwd, environment),
    definition: { ...definition, toolNameResolver: resolveCodeBuddyAcpToolName, usage: createCodeBuddyPromptUsage(),
      ...(!('runId' in request) ? { permissions: {
        projectPlanReview({ toolCall }) {
          // CodeBuddy Code 2.192 carries the plan in ACP permission metadata.
          const meta = '_meta' in toolCall ? toolCall._meta : null;
          if (!meta || typeof meta !== 'object' || !('codebuddy.ai/plan' in meta)) return null;
          const plan = meta['codebuddy.ai/plan'];
          return typeof plan === 'string' && plan.trim() ? { plan } : null;
        },
      } } : {}),
      sessionUpdates: { project: () => null,
        projectTerminalEvidence: (evidence) => projectCodeBuddyTerminalEvidence(evidence, { connectedAccount: Boolean(account) }) },
      ...(account ? { models: account.models } : {}) } };
  // The rules of a running process stay as it was started, so a permission that needs others takes a new process.
  const overrides = (conversation: AgentSessionRuntime | AgentExecutionRunConversationRuntimeV1): Partial<AgentSessionRuntime> => {
    const updateConfiguration = 'updateConfiguration' in conversation ? conversation.updateConfiguration?.bind(conversation) : undefined;
    if (!updateConfiguration || !request.configuration) return {};
    const { configuration } = request;
    return { updateConfiguration: async (update, updateOptions) => {
      const needed = readCodeBuddyOverruledRules({ ...configuration, permissionIntent: update.permissionIntent }, savedSettings);
      if (needed.join() === overruledRules.join()) return await updateConfiguration(update, updateOptions);
      return { status: 'unsupported', diagnostic: { code: 'codebuddy_permission_requires_restart', severity: 'error',
        message: 'CodeBuddy takes back your own allow rules only when it starts.' } };
    } };
  };
  return { request: { launchEnvironment }, options, overrides, dispose: () => account?.dispose() };
}

export const createCodeBuddyAgentRuntime = ((_context: Parameters<AgentRuntimeFactory>[0]) => ({
  surfaces: { terminal: CODEBUDDY_TERMINAL_SURFACE },
  sessions: { open: createAcpConversationOpener(prepare) },
})) satisfies AgentRuntimeFactory;
