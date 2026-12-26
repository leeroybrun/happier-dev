import { BackendTargetKeyV2ProtocolSchema, buildBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import type { AgentExecutionTargetV1 } from '@happier-dev/protocol/plugins/agents';
import type { ProtocolComposableSchema } from './protocol/protocolFacade.js';
import { AgentExecutionTargetV1ProtocolSchema } from '@happier-dev/protocol/agents/executionTargetV1';

/** Exact executable selection; configured Agent definitions retain their identity. */
export const AgentExecutionTargetV1Schema: ProtocolComposableSchema<AgentExecutionTargetV1> = AgentExecutionTargetV1ProtocolSchema;

/** Canonical target-key admission; catalog resolution still determines availability. */
export const AgentTargetKeyV2Schema: ProtocolComposableSchema<string> = BackendTargetKeyV2ProtocolSchema;

export { resolveModelDisplayName } from '@happier-dev/protocol/models/descriptor';

export type { AgentExecutionTargetV1 } from '@happier-dev/protocol/plugins/agents';

export type {
    AgentModelConfig,
    AgentModelNonAcpApplyScope,
} from '@happier-dev/agents';
export {
    CLAUDE_CLOUD_SWITCH_ENV_KEYS,
    CLAUDE_CLOUD_SWITCH_NAME,
    CLAUDE_REMOTE_DEBUG_CATEGORIES,
    CLAUDE_SETTING_SOURCES_V2,
    CLAUDE_UNIFIED_TERMINAL_HOSTS,
    CLAUDE_UNIFIED_TERMINAL_RESPONSE_LOCATIONS,
    CLAUDE_UNIFIED_TERMINAL_RESUME_CHOICES,
    DEFAULT_CLAUDE_UNIFIED_TERMINAL_RESUME_CHOICE,
    MAX_CLAUDE_REMOTE_ADVANCED_OPTIONS_JSON_CHARS,
    isValidClaudeRemoteAdvancedOptionsJson,
    normalizeClaudeRemoteAdvancedOptionsJson,
    normalizeClaudeUnifiedTerminalHost,
    normalizeClaudeUnifiedTerminalResumeChoice,
} from '@happier-dev/protocol/agents/claude/settings-policy';
export {
    buildClaudePredecessorMessageMeta,
    readClaudeSettingSourcesV2,
} from '@happier-dev/protocol/agents/claude/predecessor-message-meta';
export { readClaudeAssistantModelId } from '@happier-dev/protocol/agents/claude';
export type { ClaudeUnifiedTerminalHost, ClaudeUnifiedTerminalResponseLocation, ClaudeUnifiedTerminalResumeChoice } from '@happier-dev/protocol/agents/claude/settings-policy';
export type { AgentSessionRuntimeCapabilities } from './agentRuntime/session.js';

export { BackendSurfaceOperationCatalogV1 as AgentSurfaceOperationCatalogV1 } from '@happier-dev/protocol/plugins/backend-surface-declaration';
export { PluginBackendCapabilitiesV1Schema as PluginAgentCapabilitiesV1Schema } from '@happier-dev/protocol/plugins/backendDefinitionV1';
export type {
    AIBackendProfile as AgentProfile,
    AgentModelDescriptor,
    AgentModelOption,
    AgentModelOptionOverrideRule,
    AgentModelOptionValueId,
    EnvironmentVariable,
    PluginAgentCapabilitiesV2,
    PluginAgentCapabilitySurfaceV2,
    PluginAgentContributionV2 as AgentContribution,
    PluginAgentExecutionRunCapabilitiesV2,
    PluginAgentSessionCapabilitiesV2,
    AgentSessionCompactionCapability,
    AgentSessionCompactionIdleCapability,
    PluginAgentSessionCompactionCapabilityV2,
    PluginAgentToolsCapabilityV2,
    PluginAgentSkillsCapabilityV2,
    PluginAgentToolsDeliveryV2,
} from '@happier-dev/protocol';
export type { PluginAgentDefinition } from './definePlugin.js';

export { AgentPassiveRealtimeSetupResultV1Schema, AgentPassiveRealtimeSetupStatusV1Schema } from '@happier-dev/protocol/capabilities/agentPassiveRealtimeSetup';
export type {
    AgentPassiveRealtimeSetupResultV1,
    AgentPassiveRealtimeSetupStatusV1,
} from '@happier-dev/protocol/capabilities';

/**
 * The Agent capability projection an Agent plugin manifest authors against.
 *
 * The derivation rules it applies — hosting a terminal from
 * `localControl.attachStrategy`, appending the `fork` open route, and setting
 * `conversationRollback` — are host rules, not plugin data. Publishing the
 * projector is what lets an external Agent plugin author the same manifest a
 * bundled one does instead of hand-copying rules the host is free to change.
 */
export {
    projectAgentCapabilitiesV2FromDefinition,
} from '@happier-dev/agents/definitions/agent-capabilities';
export type {
    AgentDefinitionCapabilityFacts,
    AgentLocalControlDeclaration,
    AuthoredAgentCapabilitiesV2,
    AuthoredAgentCapabilitySurfaceV2,
    AuthoredAgentSessionCapabilitiesV2,
    AuthoredAgentSessionOpenRouteV2,
} from '@happier-dev/agents/definitions/agent-capabilities';

/**
 * Builds the persisted Agent target key from the one canonical
 * `AgentExecutionTargetV1`. The retired backend-target parameter shape is not
 * part of the public author contract: qualified plugin contribution identities
 * are the only author-visible target, and the host owns the legacy
 * `backend:…` key format internally through the same implementation.
 */
export const buildAgentTargetKeyV2: (target: AgentExecutionTargetV1) => string =
    buildBackendTargetKeyV2;
