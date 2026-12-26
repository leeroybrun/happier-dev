import type { AgentCliSessionCommandPluginSettingsV1, AgentConnectedAccountContinuityV1 } from '@happier-dev/plugin-sdk/agents/runtime';
import type { CommandHandler } from '@/cli/commandRegistry';
import type { AgentSessionStartupContributionV1 } from '@happier-dev/plugin-sdk/agents/runtime';
import type { SettingsService } from '@happier-dev/plugin-sdk/settings';
import type { DaemonSpawnHooks } from '@/daemon/spawnHooks';
import type {
  BackendTargetRefV1,
  RuntimeDescriptorV1,
  ConnectedServiceBindingsV2,
  ConnectedAccountServiceKey,
  ConnectedAccountRequestAuthUseV1,
  ConnectedServiceCredentialRecordV1,
  ConnectedServiceId,
  ConnectedServiceMaterializationIdentityV1,
  ExternalSessionsAgentId,
  PluginAgentToolsDeliveryV2,
  PluginAgentSkillsCapabilityV2,
} from '@happier-dev/protocol';
import type { AnyTerminalRuntimeOps } from '@/agent/terminalRuntime/providers/types';
import type { CommandDispatchPolicy } from '@/agent/runtime/registry/commandContracts';
import type { SessionCatalogControlAdapter } from '@/session/catalogControls/sessionCatalogControlTypes';
import type { SessionGoalControlAdapter } from '@/session/goalControls/sessionGoalControlTypes';
import type {
  SessionUsageLimitRecoveryBackoffPolicy,
  SessionUsageLimitRecoveryControlAdapter,
} from '@/session/usageLimitRecoveryControls/sessionUsageLimitRecoveryControlTypes';
import type { TerminalPromptSubmitVerificationPolicy } from '@/integrations/terminalHost/promptSubmitVerification';
import type { RuntimeActivityApplicability } from '@/agent/runtime/session/activity/runtimeActivityApplicability';

export type {
  CatalogAgentId,
  CatalogAgentLookupId,
  VendorResumeSupportLevel,
} from '@/agent/catalog/ids';
import type { CatalogAgentId, CatalogAgentLookupId, VendorResumeSupportLevel } from '@/agent/catalog/ids';
import type {
  AgentCliSessionCommandBuildInputV1,
  AgentCliSessionCommandOptionsV1,
  AgentConnectedAccountEnvironmentUseV1,
  AgentConnectedAccountFileEnvironmentUseV1,
  AgentConnectedAccountSwitchContinuityV1,
  AgentConnectedAccountStateSharingDescriptorEntryV1,
  AgentConnectedAccountStateSharingDescriptorTransformV1,
  AgentConnectedAccountStateSharingDescriptorV1,
  AgentConnectedAccountStateSharingDynamicEntryPatternV1,
  AgentConnectedAccountResumeReachabilityInputV1,
  AgentConnectedAccountResumeReachabilityResultV1,
  AgentConnectedAccountSharedStateFileMergeV1,
  AgentDeferredStartupEligibilityInputV1,
  AgentExperimentalVendorResumeSupportInputV1,
  AgentRuntimeSurfaces,
} from '@happier-dev/plugin-sdk/agents/runtime';
import type {
  PreflightSessionControlsProbeAdapter,
  PreflightSessionControlsProbeKind,
} from '@/capabilities/probes/preflightSessionControlsProbeAdapterTypes';
import type {
  ConnectedServiceMaterializedHomeFreshness,
} from '@/daemon/connectedServices/materialization/materializedHomeFreshness';
import type { ConnectedServiceRefreshCoordinator } from '@/daemon/connectedServices/refresh/ConnectedServiceRefreshCoordinator';
import type { ConnectedServiceProviderRuntimeAuthAdapter } from '@/daemon/connectedServices/runtimeAuth/types';
import type {
  ConnectedServiceDaemonAuthBridgeRefreshRequest,
  ConnectedServiceDaemonAuthBridgeRefreshResult,
} from '@/daemon/connectedServices/daemonAuthBridgeTypes';
import type {
  CliAuthMethod,
  CliAuthReason,
  CliAuthSource,
  CliAuthSpec,
  CliAuthState,
  CliAuthStatus,
  CliAuthStatusDraft,
} from '@/capabilities/cliAuth/types';
export type {
  CliAuthMethod,
  CliAuthReason,
  CliAuthSource,
  CliAuthSpec,
  CliAuthState,
  CliAuthStatus,
  CliAuthStatusDraft,
};
export type { ConnectedServiceMaterializedHomeFreshness };
export type { ConnectedServiceProviderRuntimeAuthAdapter };
export type { SessionUsageLimitRecoveryControlAdapter };

export type VendorResumeSupportParams = AgentExperimentalVendorResumeSupportInputV1;

export type VendorResumeSupportFn = (params: VendorResumeSupportParams) => boolean;

export type ProviderSessionRuntimePreferences = AgentCliSessionCommandOptionsV1;

export type ProviderSessionRuntimePreferencesResolver = (
  params: AgentCliSessionCommandBuildInputV1,
) => ProviderSessionRuntimePreferences | Promise<ProviderSessionRuntimePreferences>;

export type ConnectedServiceStateSharingDescriptorEntry =
  AgentConnectedAccountStateSharingDescriptorEntryV1;

export type ConnectedServiceStateSharingDescriptorTransform =
  AgentConnectedAccountStateSharingDescriptorTransformV1;

export type ConnectedServiceStateSharingDynamicEntryPattern =
  AgentConnectedAccountStateSharingDynamicEntryPatternV1;

/**
 * The SDK owns the static descriptor grammar. Catalog projection adds only
 * the host routing identity required by the existing state-sharing owner.
 */
export type ConnectedServiceStateSharingDescriptor =
  Readonly<{ providerId: CatalogAgentId }>
  & AgentConnectedAccountStateSharingDescriptorV1;

export type LegacyConnectedServiceRuntimeAuthFailureSourceInput = Readonly<{
  reportedCredentialRevision: string | null;
  reportedProviderAccountId: string | null;
  failingAccessTokenFingerprint: string | null;
  liveIdentity: Readonly<{
    providerAccountId: string | null;
    credentialRevision: string | null;
  }>;
  currentCredential: Readonly<{
    record: ConnectedServiceCredentialRecordV1;
    credentialRevision: string;
  }>;
}>;

/**
 * Provider-owned compatibility check for failure reports emitted by supported
 * predecessor runners before the exact credential revision was carried end to end.
 * Current reports never use this hook.
 */
export type LegacyConnectedServiceRuntimeAuthFailureSourceRevisionResolver = (
  input: LegacyConnectedServiceRuntimeAuthFailureSourceInput,
) => string | null;

export type ConnectedServiceSwitchContinuityMode =
  | 'hot_apply'
  | 'restart_same_home'
  | 'restart_shared_state_required'
  | 'unsupported';

export type ConnectedServiceSwitchContinuityResult = Readonly<{
  mode: ConnectedServiceSwitchContinuityMode;
  reason?: string;
  diagnostics?: ConnectedServiceResumeContinuityDiagnostics;
}>;

export type ConnectedServiceResumeContinuityDiagnostics = Readonly<{
  materializationIdentityId: string | null;
  targetMaterializedRoot: string | null;
  vendorResumeId: string | null;
  cwd: string | null;
  candidatePersistedSessionFile: string | null;
  requestedStateMode: 'shared' | 'isolated';
  effectiveStateMode: 'shared' | 'isolated';
  reachabilityMissReason: string;
}>;

export type ConnectedServiceSwitchEffectiveBinding = Readonly<{
  source: 'native' | 'connected' | 'team_resource';
  selection: 'native' | 'profile' | 'group' | 'team_resource';
  serviceId: ConnectedAccountServiceKey;
  profileId: string | null;
  groupId: string | null;
  teamId?: string;
  resourceId?: string;
  expectedResourceRevision?: number;
  sourceMemberKey?: string;
  sourceVersion?: string;
}>;

export type ConnectedServiceSwitchContinuityParams = Readonly<{
  sessionId: string;
  agentId: CatalogAgentId;
  serviceId: ConnectedAccountServiceKey;
  previousBinding: ConnectedServiceSwitchEffectiveBinding | null;
  nextBinding: ConnectedServiceSwitchEffectiveBinding;
  fromBindings: ConnectedServiceBindingsV2;
  toBindings: ConnectedServiceBindingsV2;
  connectedServiceMaterializationIdentityV1?: ConnectedServiceMaterializationIdentityV1 | null;
  vendorResumeId?: string | null;
  targetMaterializedRoot?: string | null;
  targetMaterializedEnv?: Readonly<Record<string, string>> | null;
  cwd?: string | null;
  candidatePersistedSessionFile?: string | null;
  runtimeAuthSelection?: unknown;
}>;

export type ConnectedServiceDaemonAuthBridgeRefresh = (input: Readonly<{
  serviceId: ConnectedServiceId;
  request: ConnectedServiceDaemonAuthBridgeRefreshRequest;
  refreshCoordinator: ConnectedServiceRefreshCoordinator;
}>) => Promise<ConnectedServiceDaemonAuthBridgeRefreshResult> | ConnectedServiceDaemonAuthBridgeRefreshResult;

export type ProviderDeferredSessionStartupParams = AgentDeferredStartupEligibilityInputV1;

export type AgentCatalogEntry = Readonly<{
  id: CatalogAgentLookupId;
  /** Agent-declared channel for receiving contributed Happier tools. */
  toolDelivery?: PluginAgentToolsDeliveryV2;
  mcpToolControl?: import('@happier-dev/protocol').PluginAgentToolsCapabilityV2['mcpToolControl'];
  mcpToolLoading?: import('@happier-dev/protocol').PluginAgentToolsCapabilityV2['mcpToolLoading'];
  mcpToolCallIdMetaKey?: import('@happier-dev/protocol').PluginAgentToolsCapabilityV2['mcpToolCallIdMetaKey'];
  nativeCodeMode?: import('@happier-dev/protocol').PluginAgentToolsCapabilityV2['nativeCodeMode'];
  /** Agent-declared session-private skills and native discovery facts. */
  skills?: PluginAgentSkillsCapabilityV2;
  /** Provider-owned authoritative Runtime Activity characterization. */
  runtimeActivityApplicability?: RuntimeActivityApplicability;
  /** Host-private binding from this Agent CLI to one same-plugin declared system tool. */
  agentCliSystemTool?: Readonly<{ toolId: string }>;
  connectedServiceIds?: readonly ConnectedServiceId[];
  /** Service identity derived only from the Agent's public connectedAccounts declaration. */
  connectedAccountServiceIds?: readonly ConnectedAccountServiceKey[];
  connectedAccountGenerationApplicationScope?: AgentConnectedAccountContinuityV1['generationApplicationScope'];
  connectedAccountRequestAuthUses?: readonly ConnectedAccountRequestAuthUseV1[];
  /** Services of manifest purposes that the activated Agent reads at request time. */
  connectedAccountRequestAuthServiceIds?: readonly ConnectedAccountServiceKey[];
  /** Services whose current account the Agent's cloud Sessions read for every request. */
  connectedAccountCloudRequestTimeServiceIds?: readonly ConnectedAccountServiceKey[];
  connectedAccountFileEnvironmentUses?: readonly AgentConnectedAccountFileEnvironmentUseV1[];
  connectedAccountEnvironmentUses?: readonly AgentConnectedAccountEnvironmentUseV1[];
  prepareConnectedAccountLaunchEnvironment?: NonNullable<import('@happier-dev/plugin-sdk/agents/runtime').AgentConnectedAccountLaunchContributionV1['prepareEnvironment']>;
  connectedAccountEnvironmentUnsetUses?: readonly AgentConnectedAccountEnvironmentUseV1[];
  connectedAccountSwitchContinuity?: AgentConnectedAccountSwitchContinuityV1;
  cliSubcommand: CatalogAgentLookupId;
  /**
   * Optional CLI subcommand handler for this agent.
   */
  getCliCommandHandler?: () => Promise<CommandHandler>;
  /**
   * Optional CLI command dispatch policy for this agent's direct subcommand.
   */
  cliCommandPolicy?: CommandDispatchPolicy;
  /**
   * Optional root-help metadata for projected provider commands.
   */
  rootHelpLabel?: string;
  rootHelpDescription?: string;
  rootHelpDetail?: string;
  allowTmux?: boolean;
  getCliAuthSpec?: () => Promise<CliAuthSpec>;
  /**
   * Host projection of the public Agent CLI Session-options composer for
   * direct CLI starts. The shared Session command supplies only its resolved,
   * bounded input; it remains the owner of parsing and process launch.
   */
  resolveSessionRuntimePreferences?: ProviderSessionRuntimePreferencesResolver;
  /**
   * Provider-owned eligibility for the host's canonical deferred session bootstrap.
   *
   * The provider leaf decides only whether its released local-start behavior applies.
   * The host retains API/session initialization, buffering, attachment, and cleanup.
   */
  shouldUseDeferredSessionStartup?: (params: ProviderDeferredSessionStartupParams) => boolean;
  resolveControllerWorkspaceToolPolicy?: (toolNames: readonly string[]) =>
    ReturnType<NonNullable<AgentSessionStartupContributionV1['resolveControllerWorkspaceToolPolicy']>> | undefined;
  /**
   * Optional daemon spawn hooks for this agent.
   *
   * These are evaluated by the daemon before spawning a child process.
   */
  getDaemonSpawnHooks?: () => Promise<DaemonSpawnHooks>;
  /**
   * Optional provider-owned freshness check for already-materialized auth homes.
   *
   * The daemon owns refresh/rematerialization orchestration; provider leaves own
   * native credential parsing and token/account fingerprint semantics.
   */
  getConnectedServiceMaterializedHomeFreshness?: () => Promise<ConnectedServiceMaterializedHomeFreshness | null>;
  /**
   * Optional provider-owned hygiene hook applied to a retained materialized-home root during
   * connected-service cleanup (e.g. stripping long-lived refresh tokens from a retained credential
   * file). Owned by the provider plugin so the generic cleanup scheduler stays provider-agnostic.
   */
  sanitizeRetainedConnectedServiceMaterializedHome?: (homeRootDir: string) => Promise<void> | void;
  /**
   * Service ids whose refreshed credentials are applied without restarting this agent.
   * Account switches still use the connected-service switch coordinator.
   */
  shouldRestartConnectedServiceOnCredentialUpdate?: (serviceId: ConnectedServiceId) => boolean;
  /**
   * Admitted native-home facts for synchronous source admission. Physical layout
   * remains owned by the connected-account materialization owner.
   */
  connectedAccountNativeHome?: AgentConnectedAccountStateSharingDescriptorV1['nativeHome'];
  /**
   * Optional provider-owned runtime-auth adapter for connected-service account groups.
   *
   * Provider-specific classification, quota probing, refresh, and hot-apply logic
   * lives in provider-owned leaves while daemon orchestration stays provider-agnostic.
   */
  getConnectedServiceRuntimeAuthAdapter?: () => Promise<ConnectedServiceProviderRuntimeAuthAdapter | null>;
  /**
   * Optional provider-owned daemon auth bridge binder.
   *
   * The daemon owns credential storage and refresh orchestration; executable-agent
   * leaves own service-specific request projection and response semantics.
   */
  getConnectedServiceDaemonAuthBridgeRefresh?: (
    serviceId: ConnectedServiceId,
  ) => Promise<ConnectedServiceDaemonAuthBridgeRefresh | null>;
  /**
   * Optional provider-owned connected-service state/config sharing descriptor.
   */
  getConnectedServiceStateSharingDescriptor?: () => Promise<ConnectedServiceStateSharingDescriptor | null>;
  getConnectedServiceSharedStateFileMerge?: () => Promise<AgentConnectedAccountSharedStateFileMergeV1 | null>;
  /**
   * Optional provider-owned predecessor-wire compatibility verifier.
   *
   * The daemon owns current runtime tuple authorization. Provider leaves own any
   * credential-specific evidence needed to authorize a supported legacy report.
   */
  resolveLegacyConnectedServiceRuntimeAuthFailureSourceRevision?:
    LegacyConnectedServiceRuntimeAuthFailureSourceRevisionResolver;
  /**
   * Optional Agent-owned resume-file correlation.
   *
   * The host owns roots, traversal, file reads, and resolved paths. The Agent
   * interprets only bounded filename/native-session-id evidence supplied by the
   * host lookup operation.
   */
  verifyResumeReachable?: (
    input: AgentConnectedAccountResumeReachabilityInputV1,
  ) => Promise<AgentConnectedAccountResumeReachabilityResultV1>;
  verifyLocalResumeWorkspace?: (input: Readonly<{ vendorResumeId: string; cwd: string }>) => Promise<boolean>;
  /**
   * Optional host-bound surfaces layered onto a built-in Agent runtime lease.
   *
   * This is a construction input to the single `AgentRuntime.surfaces` owner,
   * not a parallel catalog execution-surface projection. It exists for leaves
   * such as attach that require host-owned executable resolution.
   */
  resolveHostAgentRuntimeSurfaces?: (input?: Readonly<{
    /** The Session's own Settings: a Session process has no plugin registry to read them from. */
    settings?: SettingsService;
  }>) => Promise<AgentRuntimeSurfaces>;
  /**
   * Optional provider-owned terminal-runtime adapter surface.
   *
   * This keeps terminal-hosted runtime discovery/binding logic in backend-owned modules
   * instead of branching in shared catalog consumers.
   *
   * @deprecated Transitional built-in catalog bridge. Native Agents expose
   * terminal launch behavior through `AgentRuntime.surfaces.terminal`.
   */
  /**
   * Host-private durable inactive-recovery policy. Provider-native runtime
   * facets supply readiness evidence; the host owns intent and persistence.
   */
  sessionUsageLimitRecoveryBackoffPolicy?: SessionUsageLimitRecoveryBackoffPolicy;
  /**
   * Whether this agent supports vendor-level resume (NOT Happy session resume).
   *
   * Used by the daemon to decide whether it may pass `--resume <providerSessionId>`.
   */
  vendorResumeSupport: VendorResumeSupportLevel;
  /** Data-only ACP Registry aliases declared by the Agent. */
  acpRegistryIds?: readonly string[];
  /**
   * Optional predicate used when vendor resume support is experimental.
   *
   * This intentionally stays catalog-driven and lazy-imported.
   */
  getVendorResumeSupport?: () => Promise<VendorResumeSupportFn>;
  /**
   * Optional provider-owned terminal prompt submit verification policy.
   *
   * Generic terminal hosts own the submit orchestration; providers own TUI-specific screen
   * evidence such as collapsed composer markers.
   */
  getTerminalPromptSubmitVerificationPolicy?: () => Promise<TerminalPromptSubmitVerificationPolicy | null>;
  /**
   * Optional Agent-owned derivation of this Agent's own session log for a vendor
   * resume id.
   *
   * The handoff brief may point the incoming Agent at the log the departing one
   * kept. An Agent that PERSISTS that path declares
   * `vendorResumeContinuityProofField` and the host reads it out of metadata
   * agent-agnostically; this hook is for an Agent that persists nothing and can
   * only DERIVE the path — Codex names its rollout file after the thread id under
   * a date-partitioned sessions root. The host resolves the vendor resume id and
   * verifies the returned path against the filesystem; the Agent owns only the
   * "where would that id's log be" step.
   */
  resolveAgentNativeSessionLogPath?: (
    input: Readonly<{ vendorResumeId: string }>,
  ) => Promise<string | null> | string | null;
  /**
   * Whether probe RPC handlers should load account settings before invoking probe methods.
   *
   * This is used for providers whose probe behavior depends on account settings even when the
   * caller is not using a configured ACP backend target.
   *
   * Keep this provider-owned by setting it in the backend catalog entry instead of branching
   * on provider ids in shared handlers.
   */
  needsAccountSettingsForProbes?: boolean;
  preparePreflightLaunchEnvironment?: NonNullable<import('@happier-dev/plugin-sdk/agents/runtime').AgentPreflightSessionControlsContributionV1['prepareLaunchEnvironment']>;
  resolveNativeCatalogSettingSources?: NonNullable<import('@happier-dev/plugin-sdk/agents/runtime').AgentPreflightSessionControlsContributionV1['resolveNativeCatalogSettingSources']>;
  resolveNativeSkillDirectories?: NonNullable<import('@happier-dev/plugin-sdk/agents/runtime').AgentPreflightSessionControlsContributionV1['resolveNativeSkillDirectories']>;
  resolveNativePluginSkillRoots?: NonNullable<import('@happier-dev/plugin-sdk/agents/runtime').AgentPreflightSessionControlsContributionV1['resolveNativePluginSkillRoots']>;
  resolveAccountSettingsApplication?: (
    context?: Readonly<{ pluginSettings: AgentCliSessionCommandPluginSettingsV1 | null }>,
  ) => Promise<AgentCliSessionCommandPluginSettingsV1 | null>;
  applyAccountSettings?: (
    targets: readonly Readonly<{ id: string; directory: string }>[],
    context?: Readonly<{ pluginSettings: AgentCliSessionCommandPluginSettingsV1 | null }>,
  ) => Promise<import('@happier-dev/protocol/json/strictJsonValue').JsonValue>;
  resolveProbePluginSettings?: (options?: Readonly<{ signal?: AbortSignal }>) => Promise<AgentCliSessionCommandPluginSettingsV1 | null>;
  /**
   * Optional cache-variant shaper for the dynamic models probe.
   *
   * Use this when the provider has multiple distinct runtime flavors (e.g. Codex app-server vs ACP).
   */
  resolveModelsProbeVariant?: (params: Readonly<{
    backendTarget?: BackendTargetRefV1;
    runtimeDescriptorV1?: RuntimeDescriptorV1;
    runtimeKindOverride?: string;
    probeKind?: PreflightSessionControlsProbeKind;
    accountSettings?: Readonly<Record<string, unknown>> | null;
    pluginSettings?: AgentCliSessionCommandPluginSettingsV1;
    env?: NodeJS.ProcessEnv;
  }>) => string | null;
  /**
   * Optional cache-variant shaper for dynamic session-control probes.
   *
   * Providers with multiple runtime flavors should use this generic hook so models,
   * modes, and config-option probes can partition caches without host provider-id
   * branches.
   */
  resolveSessionControlsProbeVariant?: (params: Readonly<{
    backendTarget?: BackendTargetRefV1;
    runtimeDescriptorV1?: RuntimeDescriptorV1;
    runtimeKindOverride?: string;
    probeKind: PreflightSessionControlsProbeKind;
    accountSettings?: Readonly<Record<string, unknown>> | null;
    pluginSettings?: AgentCliSessionCommandPluginSettingsV1;
    env?: NodeJS.ProcessEnv;
  }>) => string | null;
  /**
   * Optional provider-owned adapter for probing dynamic session controls (models/modes/config options)
   * without starting a full ACP session.
   *
   * Keep provider-specific implementations in the backend folder and expose them via this catalog hook.
   */
  getPreflightSessionControlsProbeAdapter?: () => Promise<PreflightSessionControlsProbeAdapter | null>;
  cloudModels?: import('@happier-dev/plugin-sdk/agents/runtime').AgentPreflightSessionControlsContributionV1['cloudModels'];
  /** Agent runtime limit, independent of offered-model capabilities. */
  resolveRuntimeMaxInputUnicodeCharacters?: (params: Readonly<{
    runtimeDescriptorV1?: RuntimeDescriptorV1;
    runtimeKindOverride?: string;
    accountSettings?: Readonly<Record<string, unknown>> | null;
  }>) => number | null | Promise<number | null>;
}>;

export type {
  ExternalSessionsAgentId,
  SessionCatalogControlAdapter,
  SessionGoalControlAdapter,
};
export type { AnyTerminalRuntimeOps, TerminalRuntimeOps } from '@/agent/terminalRuntime/providers/types';
