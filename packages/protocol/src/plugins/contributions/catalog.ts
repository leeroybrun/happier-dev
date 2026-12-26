import { readRecord, readRecordListProperty } from '../../inputs/inputRecords.js';
import { PluginCollectionMigrationArtifactReferenceV1Schema } from '../data/collectionContributionV1.js';
import { zodSchemaToJsonSchemaObject } from '../../actions/actionInputJsonSchema.js';
import { PLUGIN_MEDIA_SOURCE_ACTION_ROLES_V1 } from './mediaSource.js';
import type { z } from '../../zodRuntimePolicy.js';
export { AccessProviderRefV1Schema, type AccessProviderRefV1 } from './accessProviders.js';

import {
  PLUGIN_CORE_CONTRIBUTION_FAMILIES_V2,
  isDynamicPluginResourceContributionV2,
  PluginDynamicResourceExecutionV1Schema,
  type PluginConnectedAccountDescriptorContributionV2,
} from './v2.js';
import { PluginActionDeclaredExecutionV2Schema } from '../actions/v2.js';
import {
  PluginMcpDiscoverySourceContributionV1Schema,
  PluginMcpServerContributionV1Schema,
} from './mcp.js';
import {
  PluginUiRendererV2Schema,
  PluginUiSettingsGroupV1Schema,
  PluginUiSettingsPageV1Schema,
  PluginCollectionListExtensionV1Schema,
  PluginUiTranslationBundleV2Schema,
  PluginUiViewV2Schema,
} from './ui/v2.js';
import { PluginSettingFieldV2Schema } from './settings.js';
import {
  declaresHostSynthesizedAgentResumeOnlyExternalSources,
} from './agentResumeOnlySources.js';
import { declaresCloudRuntimeBesideAcp } from './agentCloudRuntimeDeclaration.js';
export { declaresCloudRuntimeBesideAcp };
import {
  readComposerAttachmentRuntimeRegistrationFieldsV1,
  type ComposerAttachmentRuntimeRegistrationFieldV1,
} from './composerAttachments.js';
import { PluginClientExecutionReferenceV1Schema, type PluginClientExecutionPlatformV1 } from './clientExecution.js';
import type { VoiceProviderContribution } from './voiceProviders.js';
import { isBundledProviderCatalogParserV1 } from '../../providers/catalog/descriptorV1.js';
import { parseQualifiedPluginContributionKey } from '../contributionIdentity.js';
import { readMachineProvisionerActionRolesV1, readMachineProvisionerActionRolePathV1, type MachineProvisionerContributionV1 } from './machineProvisioners.js';
import { readAccessProviderActionRolesV1, type AccessProviderContributionV1 } from './accessProviders.js';
export * from './accessProviders.js';
import { readDeploymentTargetReferenceRolesV1, type DeploymentTargetContributionV1 } from './deploymentTargets.js';
import type { ProjectNativeAdapterRoleV1 } from './projectNativeAdapters.js';
import type { PluginDeclarativeButtonV1 } from './declarativeButtonsV1.js';
import type { MachineSetupPresetContributionV1 } from './machineSetupPresets.js';
import { isMachineSetupRecipeItemV1 } from '../../machines/managed/machineSetupV1.js';
import type { BackupDestinationContributionV1 } from './backupDestinations.js';

export type PluginContributionReferenceRuleV2 = Readonly<{
  field: string;
  targetFamily: string;
  many?: boolean;
}>;
export type PluginContributionReferenceCandidateV2 = Readonly<{
  /** Exact immutable declaration revision when the target family versions its data. */
  revision?: string;
  targetFamily: string;
  /** A closed alternative family set for one polymorphic reference. */
  targetFamilies?: readonly string[];
  /**
   * Whether a structured reference may target another plugin. Omitted preserves
   * the catalog's established cross-plugin reference behavior.
   */
  allowQualifiedCrossPlugin?: boolean;
  /**
   * Whether this declaration owns an exact structured self-reference rather
   * than the catalog's ordinary same-plugin local-id spelling.
   */
  allowQualifiedSamePlugin?: boolean;
  /** Explicitly optional account entry withdrawn when its service is unavailable. */
  optionalEntryPath?: readonly (string | number)[];
  reference: unknown;
  path: readonly (string | number)[];
}>;
export type PluginContributionClientPlatform = PluginClientExecutionPlatformV1;
export type PluginContributionRegistrationTarget =
  | Readonly<{ realm: 'daemon' }>
  | Readonly<{ realm: 'account'; artifactId: string; exportName: string }>
  | Readonly<{
      realm: 'client';
      artifactId: string;
      exportName: string;
      platforms: readonly PluginContributionClientPlatform[];
    }>;
export type PluginContributionRegistrationRight = Readonly<{
  family: string;
  localId: string;
  target: PluginContributionRegistrationTarget;
  requiredFields?: readonly (
    | 'factory'
    | 'sessionRunnerFactory'
    | 'cliAuth'
    | 'terminal'
    | 'externalSessions'
    | ComposerAttachmentRuntimeRegistrationFieldV1
  )[];
  /** Canonical parsed declaration used to validate the registered Voice runtime. */
  voiceProviderDeclaration?: VoiceProviderContribution;
  connectedAccountDescriptorDeclaration?: PluginConnectedAccountDescriptorContributionV2;
  projectNativeAdapterRoles?: readonly ProjectNativeAdapterRoleV1[];
  /**
   * The complete set of runtime arms a Provider contribution declares. A
   * Provider can declare a managed runtime, contributed catalog formats, or
   * both, so activation must validate the whole composite rather than accept
   * whichever arm happened to register.
   */
  providerArms?: Readonly<{
    managedRuntime: boolean;
    catalogParserIds: readonly string[];
    usageParserIds?: readonly string[];
    requestCostParser?: boolean;
  }>;
}>;

export type PluginAccountExecutionArtifactSlot = Readonly<{
  contributionId: string;
  registrationRight: PluginContributionRegistrationRight & Readonly<{
    target: Extract<PluginContributionRegistrationTarget, { realm: 'account' }>;
  }>;
}>;

export const PLUGIN_CONTRIBUTION_LIFECYCLE_STAGES_V2 = Object.freeze([
  'declared',
  'normalized',
  'projected',
  'bound',
  'active',
  'unavailable',
  'invalid',
] as const);
export type PluginContributionLifecycleStageV2 = typeof PLUGIN_CONTRIBUTION_LIFECYCLE_STAGES_V2[number];
export type PluginContributionLifecycleProjectionV2 = Readonly<{
  status: PluginContributionLifecycleStageV2;
  reason?: string;
}>;

export type PluginContributionCatalogEntryV2 = Readonly<{
  manifestKey: string;
  schema: z.ZodMiniType;
  identityField: string | null;
  identityKind: 'localId' | 'nestedId' | 'locale' | 'delegatedDomain';
  activationDemand: 'none' | 'declarative' | 'registration' | 'conditional';
  projectionFamily: string | null;
  allowedRuntimeRegistration: string | null;
  registrationHost: 'daemon' | 'client' | 'account' | 'discriminated' | null;
  runtimeRegistrationHost(value: Readonly<Record<string, unknown>>): 'daemon' | 'client' | 'account' | null;
  runtimeRegistrationTarget(value: Readonly<Record<string, unknown>>): PluginContributionRegistrationTarget | null;
  references: readonly PluginContributionReferenceRuleV2[];
  extractReferences(value: Readonly<Record<string, unknown>>): readonly PluginContributionReferenceCandidateV2[];
  requiresRegistration(value: Readonly<Record<string, unknown>>): boolean;
  runtimeRegistrationFamily(value: Readonly<Record<string, unknown>>): string;
  consumer: string;
  platforms: readonly ('cli' | 'web' | 'ios' | 'android' | 'desktop')[];
  fixtureId: string;
  disposition: 'retained' | 'reshaped' | 'delegated';
  lifecycleStages: typeof PLUGIN_CONTRIBUTION_LIFECYCLE_STAGES_V2;
  readEntries(contributes: Readonly<Record<string, unknown>>): readonly unknown[];
  projectJsonSchema(): Readonly<Record<string, unknown>>;
  conflictKey(value: Readonly<Record<string, unknown>>): string | null;
  merge(existing: unknown, incoming: unknown): Readonly<{ ok: true; value: unknown } | { ok: false; code: 'plugin_contribution_conflict' }>;
  projectIntrospection(
    value: Readonly<Record<string, unknown>>,
    lifecycle?: PluginContributionLifecycleProjectionV2,
  ): Readonly<{
    localId: string | null;
    family: string;
    consumer: string;
    platforms: PluginContributionCatalogEntryV2['platforms'];
    registration: 'required' | 'notRequired';
    status: PluginContributionLifecycleStageV2;
    unavailableReason?: string;
  }>;
}>;

const REFERENCE_RULES: Readonly<Record<string, readonly PluginContributionReferenceRuleV2[]>> = Object.freeze({
  healthCheckKinds: [{ field: 'action', targetFamily: 'actions' }],
  storeKinds: [{ field: 'viewId', targetFamily: 'ui.views' }],
  actions: [{ field: 'hostAccess', targetFamily: 'manifest.hostAccess', many: true }],
  hooks: [{ field: 'hostAccess', targetFamily: 'manifest.hostAccess', many: true }],
  resources: [{ field: 'hostAccess', targetFamily: 'manifest.hostAccess', many: true }],
  transcriptActivities: [
    { field: 'resourceId', targetFamily: 'resources' },
    { field: 'actions', targetFamily: 'actions', many: true },
  ],
  sessionInfoSections: [
    { field: 'resourceId', targetFamily: 'resources' },
    { field: 'actions', targetFamily: 'actions', many: true },
  ],
  browserActions: [
    { field: 'action', targetFamily: 'actions' },
    { field: 'target', targetFamily: 'browserTargets' },
  ],
  promptAssets: [
    { field: 'resource', targetFamily: 'resources' },
  ],
  executionRunProfiles: [
    { field: 'promptAsset', targetFamily: 'promptAssets' },
    { field: 'compatibleAgents', targetFamily: 'agents', many: true },
    { field: 'actions', targetFamily: 'actions', many: true },
  ],
  notifications: [
    { field: 'eventIds', targetFamily: 'events', many: true },
    { field: 'defaultChannels', targetFamily: 'notificationChannels', many: true },
  ],
  subjectKinds: [{ field: 'listAction', targetFamily: 'actions' }],
  searchProviders: [{ field: 'action', targetFamily: 'actions' }],
  mediaSource: PLUGIN_MEDIA_SOURCE_ACTION_ROLES_V1.map(field => ({ field, targetFamily: 'actions' })),
  openableContentViewers: [{ field: 'destination', targetFamily: 'ui.views' }],
  webhooks: [{ field: 'handlerAction', targetFamily: 'actions' }],
});

const ALL_PLATFORMS = Object.freeze(['cli', 'web', 'ios', 'android', 'desktop'] as const);
const CLI_PLATFORMS = Object.freeze(['cli', 'desktop'] as const);
type CoreFamily = typeof PLUGIN_CORE_CONTRIBUTION_FAMILIES_V2[number]['family'];
type FamilyPolicy = Pick<PluginContributionCatalogEntryV2,
  'identityField' | 'disposition' | 'activationDemand' | 'projectionFamily' | 'allowedRuntimeRegistration' | 'consumer' | 'platforms'> &
  Readonly<{ registrationHost?: Exclude<PluginContributionCatalogEntryV2['registrationHost'], null> }>;
const FAMILY_POLICIES = {
  storeKinds: { identityField: 'id', disposition: 'retained', activationDemand: 'none', projectionFamily: 'storeKinds', allowedRuntimeRegistration: null, consumer: 'store-kind-catalog', platforms: ALL_PLATFORMS },
  healthCheckKinds: { identityField: 'id', disposition: 'retained', activationDemand: 'none', projectionFamily: 'healthCheckKinds', allowedRuntimeRegistration: null, consumer: 'health-check-source-catalog', platforms: ALL_PLATFORMS },
  deploymentTargets: { identityField: 'id', disposition: 'retained', activationDemand: 'conditional', projectionFamily: 'deploymentTargets', allowedRuntimeRegistration: 'deploymentTargets', registrationHost: 'daemon', consumer: 'deployment-target-catalog', platforms: ALL_PLATFORMS },
  devicePools: { identityField: 'id', disposition: 'retained', activationDemand: 'registration', projectionFamily: null, allowedRuntimeRegistration: 'devicePools', registrationHost: 'daemon', consumer: 'devices-role', platforms: CLI_PLATFORMS },
  machineRecipes: { identityField: 'id', disposition: 'retained', activationDemand: 'none', projectionFamily: 'machineRecipes', allowedRuntimeRegistration: null, consumer: 'machine-recipe-catalog', platforms: ALL_PLATFORMS },
  machineSetupPresets: { identityField: 'id', disposition: 'retained', activationDemand: 'none', projectionFamily: 'machineSetupPresets', allowedRuntimeRegistration: null, consumer: 'machine-recipe-catalog', platforms: ALL_PLATFORMS },
  backupDestinations: { identityField: 'id', disposition: 'retained', activationDemand: 'none', projectionFamily: 'backupDestinations', allowedRuntimeRegistration: null, consumer: 'backup-destination-catalog', platforms: ALL_PLATFORMS },
  agents: { identityField: 'id', disposition: 'reshaped', activationDemand: 'conditional', projectionFamily: null, allowedRuntimeRegistration: 'agents', consumer: 'agent-runtime', platforms: CLI_PLATFORMS },
  providers: { identityField: 'id', disposition: 'delegated', activationDemand: 'conditional', projectionFamily: 'providers', allowedRuntimeRegistration: 'providers', registrationHost: 'daemon', consumer: 'providers-first-class', platforms: CLI_PLATFORMS },
  machineProvisioners: { identityField: 'id', disposition: 'reshaped', activationDemand: 'declarative', projectionFamily: 'machineProvisioners', allowedRuntimeRegistration: null, consumer: 'managed-machine-admission', platforms: CLI_PLATFORMS },
  accessProviders: { identityField: 'id', disposition: 'reshaped', activationDemand: 'declarative', projectionFamily: 'accessProviders', allowedRuntimeRegistration: null, consumer: 'machine-reachability', platforms: CLI_PLATFORMS },
  actions: { identityField: 'id', disposition: 'reshaped', activationDemand: 'registration', projectionFamily: null, allowedRuntimeRegistration: 'actions', registrationHost: 'discriminated', consumer: 'action-dispatch', platforms: ALL_PLATFORMS },
  resources: { identityField: 'id', disposition: 'reshaped', activationDemand: 'conditional', projectionFamily: null, allowedRuntimeRegistration: 'resources', registrationHost: 'discriminated', consumer: 'resource-service', platforms: ALL_PLATFORMS },
  subjectKinds: { identityField: 'id', disposition: 'retained', activationDemand: 'none', projectionFamily: 'subjectKinds', allowedRuntimeRegistration: null, consumer: 'automation-subject-picker', platforms: ALL_PLATFORMS },
  inputTypes: { identityField: 'id', disposition: 'retained', activationDemand: 'none', projectionFamily: 'inputTypes', allowedRuntimeRegistration: null, consumer: 'input-fields', platforms: ALL_PLATFORMS },
  atmospherePictures: { identityField: 'id', disposition: 'retained', activationDemand: 'none', projectionFamily: 'atmospherePictures', allowedRuntimeRegistration: null, consumer: 'atmosphere-picture-catalog', platforms: ALL_PLATFORMS },
  sounds: { identityField: 'id', disposition: 'retained', activationDemand: 'none', projectionFamily: 'sounds', allowedRuntimeRegistration: null, consumer: 'sound-library', platforms: ALL_PLATFORMS },
  themes: { identityField: 'id', disposition: 'retained', activationDemand: 'none', projectionFamily: 'themes', allowedRuntimeRegistration: null, consumer: 'theme-library', platforms: ALL_PLATFORMS },
  registrySources: { identityField: 'id', disposition: 'retained', activationDemand: 'none', projectionFamily: 'registrySources', allowedRuntimeRegistration: null, consumer: 'registry-source-list', platforms: ALL_PLATFORMS },
  languageServers: { identityField: 'id', disposition: 'retained', activationDemand: 'none', projectionFamily: 'languageServers', allowedRuntimeRegistration: null, consumer: 'language-server-host', platforms: CLI_PLATFORMS },
  skills: { identityField: 'id', disposition: 'retained', activationDemand: 'none', projectionFamily: 'skills', allowedRuntimeRegistration: null, consumer: 'skill-library', platforms: ALL_PLATFORMS },
  botTemplates: { identityField: 'id', disposition: 'retained', activationDemand: 'none', projectionFamily: 'botTemplates', allowedRuntimeRegistration: null, consumer: 'bot-template-preview', platforms: ALL_PLATFORMS },
  crews: { identityField: 'id', disposition: 'retained', activationDemand: 'none', projectionFamily: 'crews', allowedRuntimeRegistration: null, consumer: 'crew-browse', platforms: ALL_PLATFORMS },
  dragSources: { identityField: 'id', disposition: 'retained', activationDemand: 'registration', projectionFamily: 'dragSources', allowedRuntimeRegistration: 'dragSources', registrationHost: 'client', consumer: 'entity-drag-drop', platforms: ALL_PLATFORMS },
  workItems: { identityField: 'id', disposition: 'retained', activationDemand: 'registration', projectionFamily: 'workItems', allowedRuntimeRegistration: 'workItems', registrationHost: 'client', consumer: 'work-board', platforms: ALL_PLATFORMS },
  dropTargets: { identityField: 'id', disposition: 'retained', activationDemand: 'registration', projectionFamily: 'dropTargets', allowedRuntimeRegistration: 'dropTargets', registrationHost: 'client', consumer: 'entity-drag-drop', platforms: ALL_PLATFORMS },
  transcriptActivities: { identityField: 'id', disposition: 'reshaped', activationDemand: 'none', projectionFamily: 'pluginUi', allowedRuntimeRegistration: null, consumer: 'transcript-tail-host', platforms: ALL_PLATFORMS },
  sessionInfoSections: { identityField: 'id', disposition: 'reshaped', activationDemand: 'none', projectionFamily: 'pluginUi', allowedRuntimeRegistration: null, consumer: 'session-info-host', platforms: ALL_PLATFORMS },
  sessionHeaderActions: { identityField: 'id', disposition: 'reshaped', activationDemand: 'none', projectionFamily: 'pluginUi', allowedRuntimeRegistration: null, consumer: 'session-header-host', platforms: ALL_PLATFORMS },
  browserTargets: { identityField: 'id', disposition: 'reshaped', activationDemand: 'none', projectionFamily: 'pluginBrowser', allowedRuntimeRegistration: null, consumer: 'browser-host', platforms: ALL_PLATFORMS },
  browserActions: { identityField: 'id', disposition: 'reshaped', activationDemand: 'none', projectionFamily: 'pluginBrowser', allowedRuntimeRegistration: null, consumer: 'browser-host', platforms: ALL_PLATFORMS },
  settings: { identityField: 'id', disposition: 'reshaped', activationDemand: 'none', projectionFamily: null, allowedRuntimeRegistration: null, consumer: 'settings-service', platforms: ALL_PLATFORMS },
  events: { identityField: 'id', disposition: 'reshaped', activationDemand: 'conditional', projectionFamily: null, allowedRuntimeRegistration: 'events', consumer: 'event-broker', platforms: CLI_PLATFORMS },
  executionRunProfiles: { identityField: 'id', disposition: 'reshaped', activationDemand: 'none', projectionFamily: null, allowedRuntimeRegistration: null, consumer: 'execution-run-host', platforms: CLI_PLATFORMS },
  roles: { identityField: 'id', disposition: 'retained', activationDemand: 'none', projectionFamily: 'roles', allowedRuntimeRegistration: null, consumer: 'role-catalog', platforms: ALL_PLATFORMS },
  workflows: { identityField: 'id', disposition: 'retained', activationDemand: 'none', projectionFamily: 'workflows', allowedRuntimeRegistration: null, consumer: 'workflow-catalog', platforms: ALL_PLATFORMS },
  notifications: { identityField: 'id', disposition: 'reshaped', activationDemand: 'none', projectionFamily: 'notificationCategories', allowedRuntimeRegistration: null, consumer: 'notification-service', platforms: ALL_PLATFORMS },
  notificationChannels: { identityField: 'id', disposition: 'reshaped', activationDemand: 'registration', projectionFamily: null, allowedRuntimeRegistration: 'notifications', consumer: 'notification-service', platforms: CLI_PLATFORMS },
  scmHostingProviders: { identityField: 'id', disposition: 'reshaped', activationDemand: 'registration', projectionFamily: 'scmHostingProviders', allowedRuntimeRegistration: 'scm', consumer: 'scm-host', platforms: CLI_PLATFORMS },
  scmBackends: { identityField: 'id', disposition: 'reshaped', activationDemand: 'registration', projectionFamily: 'scmBackends', allowedRuntimeRegistration: 'scm', consumer: 'scm-host', platforms: CLI_PLATFORMS },
  connectedAccountDescriptors: { identityField: 'id', disposition: 'reshaped', activationDemand: 'registration', projectionFamily: 'connectedAccounts', allowedRuntimeRegistration: 'connectedAccounts', consumer: 'connected-account-service', platforms: ALL_PLATFORMS },
  managedDependencies: { identityField: 'id', disposition: 'reshaped', activationDemand: 'none', projectionFamily: 'managedDependencies', allowedRuntimeRegistration: null, consumer: 'managed-dependency-service', platforms: CLI_PLATFORMS },
  systemTools: { identityField: 'id', disposition: 'reshaped', activationDemand: 'none', projectionFamily: 'systemTools', allowedRuntimeRegistration: null, consumer: 'system-tool-service', platforms: CLI_PLATFORMS },
  promptAssets: { identityField: 'id', disposition: 'reshaped', activationDemand: 'none', projectionFamily: null, allowedRuntimeRegistration: null, consumer: 'prompt-service', platforms: CLI_PLATFORMS },
  hooks: { identityField: 'id', disposition: 'reshaped', activationDemand: 'registration', projectionFamily: null, allowedRuntimeRegistration: 'hooks', consumer: 'hook-dispatch', platforms: CLI_PLATFORMS },
  requestInterceptors: { identityField: 'id', disposition: 'reshaped', activationDemand: 'registration', projectionFamily: null, allowedRuntimeRegistration: 'interceptors', consumer: 'fetch-service', platforms: CLI_PLATFORMS },
  modelPacks: { identityField: 'id', disposition: 'retained', activationDemand: 'none', projectionFamily: null, allowedRuntimeRegistration: null, consumer: 'model-pack-catalog', platforms: ALL_PLATFORMS },
  voiceProviders: { identityField: 'id', disposition: 'retained', activationDemand: 'registration', projectionFamily: 'voiceProviders', allowedRuntimeRegistration: 'voiceProviders', registrationHost: 'discriminated', consumer: 'voice-host', platforms: Object.freeze(['web', 'ios', 'android'] as const) },
  backgroundServices: { identityField: 'id', disposition: 'retained', activationDemand: 'registration', projectionFamily: null, allowedRuntimeRegistration: 'backgroundServices', registrationHost: 'daemon', consumer: 'background-service-runner', platforms: CLI_PLATFORMS },
  captureSources: { identityField: 'id', disposition: 'retained', activationDemand: 'registration', projectionFamily: null, allowedRuntimeRegistration: 'captureSources', registrationHost: 'daemon', consumer: 'live-stream-capture', platforms: ALL_PLATFORMS },
  secretSources: { identityField: 'id', disposition: 'retained', activationDemand: 'registration', projectionFamily: null, allowedRuntimeRegistration: 'secretSources', registrationHost: 'daemon', consumer: 'saved-secret-acquisition', platforms: CLI_PLATFORMS },
  databaseEngines: { identityField: 'id', disposition: 'retained', activationDemand: 'registration', projectionFamily: null, allowedRuntimeRegistration: 'databaseEngines', registrationHost: 'daemon', consumer: 'database-workbench-engine', platforms: CLI_PLATFORMS },
  serviceLaunchEnvironments: { identityField: 'id', disposition: 'retained', activationDemand: 'registration', projectionFamily: null, allowedRuntimeRegistration: 'serviceLaunchEnvironments', registrationHost: 'daemon', consumer: 'project-service-launch-environment', platforms: CLI_PLATFORMS },
  projectNativeAdapters: { identityField: 'id', disposition: 'retained', activationDemand: 'registration', projectionFamily: null, allowedRuntimeRegistration: 'projectNativeAdapters', registrationHost: 'daemon', consumer: 'project-native-resolution', platforms: CLI_PLATFORMS },
  daemonDatabases: { identityField: 'id', disposition: 'reshaped', activationDemand: 'none', projectionFamily: null, allowedRuntimeRegistration: null, consumer: 'daemon-database-service', platforms: CLI_PLATFORMS },
  composerReferences: { identityField: 'id', disposition: 'reshaped', activationDemand: 'registration', projectionFamily: null, allowedRuntimeRegistration: 'composerReferences', registrationHost: 'daemon', consumer: 'composer-reference-host', platforms: ALL_PLATFORMS },
  searchProviders: { identityField: 'id', disposition: 'reshaped', activationDemand: 'none', projectionFamily: 'pluginUi', allowedRuntimeRegistration: null, consumer: 'universal-search-host', platforms: ALL_PLATFORMS },
  mediaSource: { identityField: 'id', disposition: 'retained', activationDemand: 'none', projectionFamily: 'pluginUi', allowedRuntimeRegistration: null, consumer: 'media-source-host', platforms: ALL_PLATFORMS },
  composerAttachments: { identityField: 'id', disposition: 'reshaped', activationDemand: 'conditional', projectionFamily: 'composerAttachments', allowedRuntimeRegistration: 'composerAttachments', registrationHost: 'daemon', consumer: 'composer-attachment-host', platforms: ALL_PLATFORMS },
  composerControls: { identityField: 'id', disposition: 'reshaped', activationDemand: 'none', projectionFamily: 'composerControls', allowedRuntimeRegistration: null, consumer: 'composer-control-host', platforms: ALL_PLATFORMS },
  composerRegions: { identityField: 'id', disposition: 'reshaped', activationDemand: 'none', projectionFamily: 'composerRegions', allowedRuntimeRegistration: null, consumer: 'composer-region-host', platforms: ALL_PLATFORMS },
  openableContentViewers: { identityField: 'id', disposition: 'reshaped', activationDemand: 'none', projectionFamily: 'pluginUi', allowedRuntimeRegistration: null, consumer: 'openable-content-host', platforms: ALL_PLATFORMS },
  accountCollections: { identityField: 'id', disposition: 'reshaped', activationDemand: 'none', projectionFamily: 'accountCollections', allowedRuntimeRegistration: null, consumer: 'account-collection-service', platforms: ALL_PLATFORMS },
  machineRoles: { identityField: 'id', disposition: 'retained', activationDemand: 'none', projectionFamily: null, allowedRuntimeRegistration: null, consumer: 'machine-role-catalog', platforms: ALL_PLATFORMS },
  webhooks: { identityField: 'id', disposition: 'reshaped', activationDemand: 'none', projectionFamily: null, allowedRuntimeRegistration: null, consumer: 'webhook-ingress', platforms: ALL_PLATFORMS },
  pluginContributionPoints: { identityField: 'id', disposition: 'reshaped', activationDemand: 'none', projectionFamily: null, allowedRuntimeRegistration: null, consumer: 'targeted-contribution-admission', platforms: ALL_PLATFORMS },
  targetedPluginContributions: { identityField: 'id', disposition: 'reshaped', activationDemand: 'none', projectionFamily: null, allowedRuntimeRegistration: null, consumer: 'targeted-contribution-admission', platforms: ALL_PLATFORMS },
} as const satisfies Record<CoreFamily, FamilyPolicy>;

function extractRuleReferences(
  value: Readonly<Record<string, unknown>>,
  rules: readonly PluginContributionReferenceRuleV2[],
): PluginContributionReferenceCandidateV2[] {
  return rules.flatMap((rule) => {
    const raw = value[rule.field];
    const values = rule.many ? (Array.isArray(raw) ? raw : []) : raw === undefined ? [] : [raw];
    return values.map((reference, index) => ({
      targetFamily: rule.targetFamily,
      reference,
      path: [rule.field, ...(rule.many ? [index] : [])],
    }));
  });
}

function extractNestedReferences(family: string, value: Readonly<Record<string, unknown>>): PluginContributionReferenceCandidateV2[] {
  if (family === 'storeKinds') {
    const operations = value.operations;
    if (!operations || typeof operations !== 'object' || Array.isArray(operations)) return [];
    return Object.entries(operations).map(([role, reference]) => ({
      targetFamily: 'actions', reference, path: ['operations', role],
    }));
  }
  if (family === 'accessProviders') {
    const descriptor = value as Readonly<AccessProviderContributionV1>;
    const references: PluginContributionReferenceCandidateV2[] = readAccessProviderActionRolesV1(descriptor).map(binding => ({
      targetFamily: 'actions', reference: binding.action, path: ['actions', binding.role], allowQualifiedCrossPlugin: false,
    }));
    if (descriptor.install?.kind === 'recipe') references.push({
      targetFamily: 'machineRecipes', reference: { pluginId: descriptor.install.ref.pluginId, localId: descriptor.install.ref.recipeId },
      revision: descriptor.install.ref.revision, path: ['install', 'ref'], allowQualifiedSamePlugin: true, allowQualifiedCrossPlugin: true,
    });
    else if (descriptor.install) references.push({
      targetFamily: descriptor.install.kind === 'managedDependency' ? 'managedDependencies' : 'systemTools',
      reference: descriptor.install.id, path: ['install', 'id'], allowQualifiedSamePlugin: true,
    });
    return references;
  }
  if (family === 'deploymentTargets') {
    return readDeploymentTargetReferenceRolesV1(value as DeploymentTargetContributionV1).map(binding => ({
      targetFamily: binding.targetFamily, reference: binding.reference, path: binding.path, allowQualifiedCrossPlugin: false,
    }));
  }
  if (family === 'machineSetupPresets') {
    const preset = value as MachineSetupPresetContributionV1;
    return (preset.setup.items ?? []).flatMap((item, index) => !isMachineSetupRecipeItemV1(item) ? [] : [{
      targetFamily: 'machineRecipes', allowQualifiedSamePlugin: true, allowQualifiedCrossPlugin: true,
      reference: { pluginId: item.selection.ref.pluginId, localId: item.selection.ref.recipeId },
      revision: item.selection.ref.revision,
      path: ['setup', 'items', index, 'selection', 'ref'],
    }]);
  }
  if (family === 'accountCollections') {
    if (!Array.isArray(value.migrations) || value.migrations.length === 0) return [];
    const migrationArtifact = value.migrationArtifact as Readonly<{ artifactId?: unknown }> | undefined;
    return migrationArtifact?.artifactId === undefined ? [] : [{
      targetFamily: 'generated.uiArtifacts',
      reference: migrationArtifact.artifactId,
      path: ['migrationArtifact', 'artifactId'],
    }];
  }
  if (family === 'connectedAccountDescriptors') {
    const authentication = value.authentication as Readonly<{ account?: unknown }> | undefined;
    const parsed = PluginClientExecutionReferenceV1Schema.safeParse(authentication?.account);
    return parsed.success ? [{
      targetFamily: 'generated.uiArtifacts', reference: parsed.data.artifactId,
      path: ['authentication', 'account', 'artifactId'],
    }] : [];
  }
  if (family === 'actions' || (family === 'resources' && isDynamicPluginResourceContributionV2(value))) {
    const parsed = family === 'resources' ? PluginDynamicResourceExecutionV1Schema.safeParse(value.execution)
      : PluginActionDeclaredExecutionV2Schema.safeParse(value.execution);
    const references: PluginContributionReferenceCandidateV2[] = [];
    if (family === 'actions') {
      const scope = value.approvalScope as Readonly<{ kind?: unknown; subjectKindId?: unknown }> | undefined;
      if (scope?.kind === 'plugin') references.push({
        targetFamily: 'subjectKinds', reference: scope.subjectKindId,
        path: ['approvalScope', 'subjectKindId'], allowQualifiedCrossPlugin: false,
      });
    }
    if (parsed.success && parsed.data.target !== 'daemon') {
      const execution = parsed.data;
      const artifact = execution.target === 'account' ? execution.account : execution.client;
      references.push({ targetFamily: 'generated.uiArtifacts', reference: artifact.artifactId,
        path: ['execution', execution.target, 'artifactId'] });
    }
    return references;
  }
  if (family === 'backupDestinations') {
    const actions = value.actions as BackupDestinationContributionV1['actions'];
    return (['test', 'open'] as const).flatMap(role => {
      const reference = actions[role];
      return 'kind' in reference ? [] : [{ targetFamily: 'actions', reference,
        path: ['actions', role], allowQualifiedSamePlugin: true }];
    });
  }
  if (family === 'machineProvisioners') {
    return readMachineProvisionerActionRolesV1(value as MachineProvisionerContributionV1).map(binding => ({
      targetFamily: 'actions', reference: binding.action,
      path: readMachineProvisionerActionRolePathV1(value as MachineProvisionerContributionV1, binding.role),
      allowQualifiedCrossPlugin: false,
    }));
  }
  if (family === 'dragSources' || family === 'dropTargets' || family === 'workItems') {
    const client = value.client as Readonly<{ artifactId?: unknown }> | undefined;
    const actions = Array.isArray(value.actions) ? value.actions : [];
    const kinds = Array.isArray(value.acceptedKinds) ? value.acceptedKinds : [];
    return [
      ...(family !== 'workItems' || value.transitionAction === undefined ? [] : [{ targetFamily: 'actions', reference: value.transitionAction, path: ['transitionAction'] }]),
      ...(client?.artifactId === undefined ? [] : [{ targetFamily: 'generated.uiArtifacts', reference: client.artifactId, path: ['client', 'artifactId'] }]),
      ...(family !== 'dragSources' || value.composerAttachment === undefined ? [] : [{ targetFamily: 'composerAttachments', reference: value.composerAttachment, path: ['composerAttachment'] }]),
      ...actions.flatMap((action, index) => action?.kind === 'plugin' ? [{ targetFamily: 'actions', reference: action.action, path: ['actions', index, 'action'] }] : []),
      ...kinds.flatMap((kind, index) => {
        const reference = typeof kind === 'string' && kind.startsWith('plugin:') ? parseQualifiedPluginContributionKey(kind.slice(7)) : null;
        return reference ? [{ targetFamily: 'dragSources', allowQualifiedCrossPlugin: true, allowQualifiedSamePlugin: true, reference, path: ['acceptedKinds', index] }] : [];
      }),
    ];
  }
  if (family === 'inputTypes') {
    const options = value.options as Readonly<{ resource?: unknown }> | undefined;
    return [
      ...(options?.resource === undefined ? [] : [{ targetFamily: 'resources', reference: options.resource, path: ['options', 'resource'] }]),
      ...(value.picker === undefined ? [] : [{ targetFamily: 'ui.renderers', reference: value.picker, path: ['picker'] }]),
    ];
  }
  const openSurfaceDestinationReferences = (
    destination: unknown,
    path: readonly (string | number)[],
  ): PluginContributionReferenceCandidateV2[] => [{
    targetFamily: 'ui.views',
    targetFamilies: Object.freeze(['ui.views', 'ui.settingsPages']),
    allowQualifiedCrossPlugin: true,
    reference: destination,
    path,
  }];
  const semanticActionReferences = (
    declaration: unknown,
    path: readonly (string | number)[],
  ): PluginContributionReferenceCandidateV2[] => {
    // The bare `action: '<local-id>'` sugar has already widened to
    // `executeAction` by the time reference extraction sees a contribution, so
    // there is exactly one shape to read here.
    if (!declaration || typeof declaration !== 'object' || Array.isArray(declaration)) return [];
    const record = declaration as Readonly<Record<string, unknown>>;
    if (record.kind === 'executeAction' && record.action !== undefined) {
      return [{ targetFamily: 'actions', reference: record.action, path: [...path, 'action'] }];
    }
    if (record.kind === 'openSurface' && record.destination !== undefined) {
      return openSurfaceDestinationReferences(record.destination, [...path, 'destination']);
    }
    return [];
  };
  const collectionRowCommandReferences = (
    command: unknown,
    path: readonly (string | number)[],
  ): PluginContributionReferenceCandidateV2[] => {
    if (!command || typeof command !== 'object' || Array.isArray(command)) return [];
    const record = command as Readonly<Record<string, unknown>>;
    if (record.kind === 'action' && record.action !== undefined) {
      return [{
        targetFamily: 'actions',
        allowQualifiedCrossPlugin: false,
        reference: record.action,
        path: [...path, 'action'],
      }];
    }
    if (record.kind === 'openSurface' && record.destination !== undefined) {
      return openSurfaceDestinationReferences(record.destination, [...path, 'destination']);
    }
    return [];
  };
  const rendererChainReferences = (
    binding: unknown,
    path: readonly (string | number)[],
  ): PluginContributionReferenceCandidateV2[] => {
    if (!binding || typeof binding !== 'object' || Array.isArray(binding)) return [];
    const record = binding as Readonly<Record<string, unknown>>;
    const fallbackRenderers = Array.isArray(record.fallbackRenderers)
      ? record.fallbackRenderers
      : [];
    return [
      ...(record.renderer === undefined ? [] : [{
        targetFamily: 'ui.renderers',
        reference: record.renderer,
        path: [...path, 'renderer'],
      }]),
      ...fallbackRenderers.map((renderer, index) => ({
        targetFamily: 'ui.renderers',
        reference: renderer,
        path: [...path, 'fallbackRenderers', index],
      })),
    ];
  };
  const composerAttachmentOperationReferences = (
    operations: unknown,
    path: readonly (string | number)[],
  ): PluginContributionReferenceCandidateV2[] => (
    Array.isArray(operations)
      ? operations.flatMap((operation, index) => (
          operation
          && typeof operation === 'object'
          && !Array.isArray(operation)
          && (operation as Readonly<Record<string, unknown>>).kind === 'attachment.add'
          && (operation as Readonly<Record<string, unknown>>).attachmentLocalId !== undefined
            ? [{
                targetFamily: 'composerAttachments',
                allowQualifiedCrossPlugin: false,
                reference: (operation as Readonly<Record<string, unknown>>).attachmentLocalId,
                path: [...path, index, 'attachmentLocalId'],
              }]
            : []
        ))
      : []
  );
  if (family === 'composerAttachments') {
    const display = value.display && typeof value.display === 'object' && !Array.isArray(value.display)
      ? value.display as Readonly<Record<string, unknown>>
      : null;
    const preview = value.preview && typeof value.preview === 'object' && !Array.isArray(value.preview)
      ? value.preview as Readonly<Record<string, unknown>>
      : null;
    return [
      ...rendererChainReferences(value.picker, ['picker']),
      ...(display?.kind === 'surface'
        ? rendererChainReferences(display.renderer, ['display', 'renderer'])
        : []),
      ...(preview?.kind === 'surface'
        ? rendererChainReferences(preview.renderer, ['preview', 'renderer'])
        : []),
    ];
  }
  if (family === 'composerControls') {
    const state = value.state && typeof value.state === 'object' && !Array.isArray(value.state)
      ? value.state as Readonly<Record<string, unknown>>
      : null;
    const interaction = value.interaction && typeof value.interaction === 'object' && !Array.isArray(value.interaction)
      ? value.interaction as Readonly<Record<string, unknown>>
      : null;
    const references: PluginContributionReferenceCandidateV2[] = [
      ...(state?.resource === undefined ? [] : [{
        targetFamily: 'resources',
        allowQualifiedCrossPlugin: false,
        reference: state.resource,
        path: ['state', 'resource'],
      }]),
      ...rendererChainReferences(value.compactRenderer, ['compactRenderer']),
    ];
    if (interaction?.kind === 'action' && interaction.action !== undefined) {
      references.push({
        targetFamily: 'actions',
        allowQualifiedCrossPlugin: false,
        reference: interaction.action,
        path: ['interaction', 'action'],
      });
    }
    if (interaction?.kind === 'attachmentPicker' && interaction.attachment !== undefined) {
      references.push({
        targetFamily: 'composerAttachments',
        allowQualifiedCrossPlugin: false,
        reference: interaction.attachment,
        path: ['interaction', 'attachment'],
      });
    }
    if (interaction?.kind === 'surface') {
      references.push(...rendererChainReferences(interaction.renderer, ['interaction', 'renderer']));
    }
    if (interaction?.kind === 'destination' && interaction.destination !== undefined) {
      references.push({
        targetFamily: 'ui.views',
        targetFamilies: Object.freeze(['ui.views', 'ui.settingsPages']),
        allowQualifiedCrossPlugin: false,
        reference: interaction.destination,
        path: ['interaction', 'destination'],
      });
    }
    if (interaction?.kind === 'choices' && Array.isArray(interaction.options)) {
      interaction.options.forEach((option, index) => {
        if (!option || typeof option !== 'object' || Array.isArray(option)) return;
        const effect = (option as Readonly<Record<string, unknown>>).effect;
        if (!effect || typeof effect !== 'object' || Array.isArray(effect)) return;
        const effectRecord = effect as Readonly<Record<string, unknown>>;
        if (effectRecord.kind === 'action' && effectRecord.action !== undefined) {
          references.push({
            targetFamily: 'actions',
            allowQualifiedCrossPlugin: false,
            reference: effectRecord.action,
            path: ['interaction', 'options', index, 'effect', 'action'],
          });
        }
        if (effectRecord.kind === 'composerApply') {
          references.push(...composerAttachmentOperationReferences(
            effectRecord.operations,
            ['interaction', 'options', index, 'effect', 'operations'],
          ));
        }
      });
    }
    return references;
  }
  if (family === 'composerRegions') {
    return rendererChainReferences(value.renderer, ['renderer']);
  }
  if (family === 'sessionHeaderActions') {
    return semanticActionReferences(value.command, ['command']);
  }
  if (family === 'ui.views') {
    const headerActions = Array.isArray(value.headerActions) ? value.headerActions : [];
    return [
      ...(value.container === 'rightSidebarTab' && value.countResourceId !== undefined ? [{
        targetFamily: 'resources', reference: value.countResourceId, path: ['countResourceId'],
      }] : []),
      ...(value.counts && typeof value.counts === 'object' && 'resourceId' in value.counts ? [{
        targetFamily: 'resources', reference: value.counts.resourceId, path: ['counts', 'resourceId'],
      }] : []),
      ...(value.container === 'widget' && Array.isArray(value.resources) ? value.resources.map((reference, index) => ({
        targetFamily: 'resources', allowQualifiedCrossPlugin: false, allowQualifiedSamePlugin: true, reference, path: ['resources', index],
      })) : []),
      ...(value.container === 'appPage'
        ? rendererChainReferences(value.column, ['column'])
        : []),
      ...headerActions.flatMap((headerAction, index) => (
      headerAction && typeof headerAction === 'object'
        ? semanticActionReferences(
            (headerAction as Readonly<Record<string, unknown>>).command,
            ['headerActions', index, 'command'],
          )
        : []
      )),
    ];
  }
  if (family === 'providers') {
    const managedRuntime = value.managedRuntime && typeof value.managedRuntime === 'object'
      ? value.managedRuntime as Readonly<Record<string, unknown>>
      : null;
    const dependencies = managedRuntime?.kind === 'managed' && Array.isArray(managedRuntime.dependencies)
      ? managedRuntime.dependencies : [];
    const connectedAccounts = Array.isArray(value.connectedAccounts) ? value.connectedAccounts : [];
    const accountParsers = PluginClientExecutionReferenceV1Schema.safeParse(value.accountParsers);
    return [
      ...(accountParsers.success ? [{ targetFamily: 'generated.uiArtifacts', reference: accountParsers.data.artifactId,
        path: ['accountParsers', 'artifactId'] }] : []),
      ...dependencies.map((dependency, index) => ({
        targetFamily: 'managedDependencies',
        reference: dependency,
        path: ['managedRuntime', 'dependencies', index],
      })),
      ...connectedAccounts.flatMap((account, index) => account && typeof account === 'object'
        ? [{
            targetFamily: 'connectedAccountDescriptors',
            reference: (account as Readonly<Record<string, unknown>>).service,
            path: ['connectedAccounts', index, 'service'],
            ...((account as Readonly<Record<string, unknown>>).required === false
              ? { optionalEntryPath: ['connectedAccounts', index] } : {}),
          }]
        : []),
    ];
  }
  if (family === 'languageServers') {
    const projectCheck = value.projectCheck && typeof value.projectCheck === 'object'
      ? value.projectCheck as Readonly<Record<string, unknown>> : null;
    return [{ declaration: value, path: [] }, { declaration: projectCheck, path: ['projectCheck'] }].flatMap(({ declaration, path }) => {
      const executable = declaration?.executable && typeof declaration.executable === 'object'
        ? declaration.executable as Readonly<Record<string, unknown>> : null;
      return executable?.id === undefined ? [] : [{
        targetFamily: executable.kind === 'managedDependency' ? 'managedDependencies' : 'systemTools',
        reference: executable.id, path: [...path, 'executable', 'id'],
      }];
    });
  }
  if (family === 'mcp.servers') {
    const transport = value.transport && typeof value.transport === 'object' ? value.transport as Record<string, unknown> : null;
    const executable = transport?.executable && typeof transport.executable === 'object' ? transport.executable as Record<string, unknown> : null;
    if (!executable || executable.id === undefined) return [];
    return [{ targetFamily: executable.kind === 'managedDependency' ? 'managedDependencies' : 'systemTools', reference: executable.id, path: ['transport', 'executable', 'id'] }];
  }
  if (family === 'systemTools') {
    const authentication = value.authentication && typeof value.authentication === 'object'
      ? value.authentication as Readonly<Record<string, unknown>> : null;
    const connectedServices = Array.isArray(authentication?.connectedServices) ? authentication.connectedServices : [];
    const launch = value.connectedAccountLaunch && typeof value.connectedAccountLaunch === 'object'
      ? value.connectedAccountLaunch as Readonly<Record<string, unknown>> : null;
    return [
      ...connectedServices.map((reference, index) => ({ targetFamily: 'connectedAccountDescriptors', allowQualifiedSamePlugin: true, reference,
        path: ['authentication', 'connectedServices', index] })),
      ...(launch?.service === undefined ? [] : [{ targetFamily: 'connectedAccountDescriptors', allowQualifiedSamePlugin: true, reference: launch.service,
        path: ['connectedAccountLaunch', 'service'] }]),
    ];
  }
  if (family === 'agents') {
    const accounts = Array.isArray(value.connectedAccounts) ? value.connectedAccounts : [];
    const accountReferences = accounts.flatMap((account, index) => account && typeof account === 'object'
      ? [{ targetFamily: 'connectedAccountDescriptors', allowQualifiedSamePlugin: true, reference: (account as Record<string, unknown>).service, path: ['connectedAccounts', index, 'service'],
          ...((account as Readonly<Record<string, unknown>>).required === false
            ? { optionalEntryPath: ['connectedAccounts', index] } : {}) }]
      : []);
    const runtime = value.runtime && typeof value.runtime === 'object' ? value.runtime as Record<string, unknown> : null;
    const transport = runtime?.transport && typeof runtime.transport === 'object' ? runtime.transport as Record<string, unknown> : null;
    const executable = transport?.executable && typeof transport.executable === 'object' ? transport.executable as Record<string, unknown> : null;
    return [
      ...accountReferences,
      ...(runtime?.kind === 'acp' && transport?.kind === 'stdio' && executable?.id !== undefined
        ? [{ targetFamily: executable.kind === 'managedDependency' ? 'managedDependencies' : 'systemTools', reference: executable.id, path: ['runtime', 'transport', 'executable', 'id'] }]
        : []),
    ];
  }
  if (family === 'settings') {
    const target = value.target && typeof value.target === 'object' ? value.target as Record<string, unknown> : null;
    return target?.kind === 'agent'
      ? [{ targetFamily: 'agents', reference: target.agent, path: ['target', 'agent'] }]
      : [];
  }
  if (family === 'notifications') {
    const buttons = (value.buttons ?? []) as readonly PluginDeclarativeButtonV1[];
    return buttons.flatMap<PluginContributionReferenceCandidateV2>((button, index) => {
      const effect = button.effect;
      if (effect.kind === 'action') return [{ targetFamily: 'actions', allowQualifiedCrossPlugin: false,
        allowQualifiedSamePlugin: true, reference: effect.invocation.action, path: ['buttons', index, 'effect', 'invocation', 'action'] }];
      return effect.page ? [{ targetFamily: 'ui.views', reference: effect.page.pageId, path: ['buttons', index, 'effect', 'page', 'pageId'] }] : [];
    });
  }
  if (family === 'promptAssets') {
    const target = value.target && typeof value.target === 'object' ? value.target as Record<string, unknown> : null;
    return target?.kind === 'agent'
      ? [{ targetFamily: 'agents', reference: target.agent, path: ['target', 'agent'] }]
      : [];
  }
  if (family === 'events' && value.kind === 'subscription') {
    return [{ targetFamily: 'events', reference: value.event, path: ['event'] }];
  }
  if (family === 'events' && value.kind === 'event') {
    const automation = value.automation && typeof value.automation === 'object' && !Array.isArray(value.automation)
      ? value.automation as Readonly<Record<string, unknown>>
      : null;
    const source = automation?.source && typeof automation.source === 'object' && !Array.isArray(automation.source)
      ? automation.source as Readonly<Record<string, unknown>>
      : null;
    const subjects = Array.isArray(automation?.subjects) ? automation.subjects : [];
    const subjectReferences: PluginContributionReferenceCandidateV2[] = subjects.flatMap((subject, index) => {
      const projection = subject as Readonly<{ kind?: unknown; subjectKindId?: unknown }>;
      return projection.kind === 'plugin' ? [{ targetFamily: 'subjectKinds', reference: projection.subjectKindId,
        path: ['automation', 'subjects', index, 'subjectKindId'], allowQualifiedCrossPlugin: false }] : [];
    });
    if (!source) return subjectReferences;
    return [
      ...subjectReferences,
      {
        targetFamily: 'actions',
        allowQualifiedCrossPlugin: false,
        allowQualifiedSamePlugin: true,
        reference: source.setupActionRef,
        path: ['automation', 'source', 'setupActionRef'],
      },
      ...rendererChainReferences(source.setupSurface, ['automation', 'source', 'setupSurface']),
      ...(source.historyGapResetActionRef === undefined ? [] : [{
        targetFamily: 'actions',
        allowQualifiedCrossPlugin: false,
        allowQualifiedSamePlugin: true,
        reference: source.historyGapResetActionRef,
        path: ['automation', 'source', 'historyGapResetActionRef'],
      }]),
      ...(source.webhookContributionRef === undefined ? [] : [{
        targetFamily: 'webhooks',
        allowQualifiedCrossPlugin: false,
        allowQualifiedSamePlugin: true,
        reference: source.webhookContributionRef,
        path: ['automation', 'source', 'webhookContributionRef'],
      }]),
    ];
  }
  if (family === 'voiceProviders') {
    const client = value.client && typeof value.client === 'object' ? value.client as Record<string, unknown> : null;
    const execution = value.execution && typeof value.execution === 'object'
      ? value.execution as Record<string, unknown>
      : null;
    return [
      ...(client?.artifactId === undefined
        ? []
        : [{ targetFamily: 'generated.uiArtifacts', reference: client.artifactId, path: ['client', 'artifactId'] }]),
      ...(execution?.kind === 'experimental_agent_session_realtime' && execution.agent !== undefined
        ? [{
            targetFamily: 'agents',
            reference: execution.agent,
            path: ['execution', 'agent'],
          }]
        : []),
    ];
  }
  if (family === 'scmHostingProviders' && value.authService !== undefined) {
    return [{ targetFamily: 'connectedAccountDescriptors', allowQualifiedSamePlugin: true, reference: value.authService, path: ['authService'] }];
  }
  if (family === 'ui.renderers') {
    if (value.kind === 'reactNative') return [{ targetFamily: 'generated.uiArtifacts', reference: value.artifact, path: ['artifact'] }];
    if (value.kind === 'hostedWeb') {
      const source = value.source && typeof value.source === 'object' ? value.source as Record<string, unknown> : null;
      return source?.kind === 'artifact' ? [{ targetFamily: 'generated.uiArtifacts', reference: source.artifact, path: ['source', 'artifact'] }] : [];
    }
    const found: PluginContributionReferenceCandidateV2[] = [];
    const documentSource = value.documentSource && typeof value.documentSource === 'object'
      ? value.documentSource as Readonly<Record<string, unknown>>
      : null;
    if (documentSource?.kind === 'resource' && documentSource.resourceId !== undefined) {
      found.push({
        targetFamily: 'resources',
        reference: documentSource.resourceId,
        path: ['documentSource', 'resourceId'],
      });
    }
    const stack: Array<{ node: unknown; path: (string | number)[] }> = [{ node: value.root, path: ['root'] }];
    while (stack.length > 0) {
      const current = stack.pop()!;
      if (!current.node || typeof current.node !== 'object') continue;
      const node = current.node as Record<string, unknown>;
      if (node.kind === 'action' && node.action !== undefined) {
        found.push({
          targetFamily: 'actions',
          allowQualifiedCrossPlugin: false,
          reference: node.action,
          path: [...current.path, 'action'],
        });
      }
      if (node.kind === 'item' && node.action !== undefined) {
        found.push({
          targetFamily: 'actions',
          allowQualifiedCrossPlugin: false,
          reference: node.action,
          path: [...current.path, 'action'],
        });
      }
      if (node.kind === 'collectionList') {
        found.push(...collectionRowCommandReferences(node.primaryCommand, [...current.path, 'primaryCommand']));
        if (Array.isArray(node.secondaryCommands)) {
          node.secondaryCommands.forEach((command, index) => {
            found.push(...collectionRowCommandReferences(
              command,
              [...current.path, 'secondaryCommands', index],
            ));
          });
        }
      }
      if (node.kind === 'field') {
        const control = node.control && typeof node.control === 'object' ? node.control as Record<string, unknown> : null;
        if (typeof control?.settingId === 'string') found.push({ targetFamily: 'settings.fields', reference: control.settingId, path: [...current.path, 'control', 'settingId'] });
      }
      if (Array.isArray(node.children)) node.children.forEach((child, index) => stack.push({ node: child, path: [...current.path, 'children', index] }));
    }
    return found;
  }
  if (family === 'ui.settingsPages') {
    const references: PluginContributionReferenceCandidateV2[] = [
      { targetFamily: 'ui.renderers', reference: value.renderer, path: ['renderer'] },
    ];
    const group = value.group && typeof value.group === 'object'
      ? value.group as Readonly<Record<string, unknown>>
      : null;
    if (group?.kind === 'plugin' && group.localId !== undefined) {
      references.push({
        targetFamily: 'ui.settingsGroups',
        reference: group.localId,
        path: ['group', 'localId'],
      });
    }
    return references;
  }
  if (family === 'ui.listExtensions') {
    return Array.isArray(value.filterFields) ? value.filterFields.flatMap((field, index) => {
      if (!field || typeof field !== 'object') return [];
      const source = (field as Readonly<Record<string, unknown>>).source;
      if (!source || typeof source !== 'object' || !('resource' in source)) return [];
      return [{ targetFamily: 'resources', reference: source.resource,
        path: ['filterFields', index, 'source', 'resource'] }];
    }) : [];
  }
  return [];
}

function extractInputTypeReferences(family: string, value: Readonly<Record<string, unknown>>): PluginContributionReferenceCandidateV2[] {
  const root = family === 'actions' ? value.inputHints : family === 'workflows' ? value.definition : family === 'ui.views' ? value.inputs : null;
  if (!root || typeof root !== 'object' || Array.isArray(root)) return [];
  const record = root as Readonly<Record<string, unknown>>;
  const fields = family === 'workflows' ? record.inputs : record.fields;
  if (!Array.isArray(fields)) return [];
  const prefix = family === 'actions' ? ['inputHints', 'fields'] : family === 'workflows' ? ['definition', 'inputs'] : ['inputs', 'fields'];
  return fields.flatMap((field, index) => {
    if (!field || typeof field !== 'object' || Array.isArray(field)) return [];
    const inputType = (field as Readonly<Record<string, unknown>>).inputType;
    return inputType === undefined ? [] : [{ targetFamily: 'inputTypes', allowQualifiedCrossPlugin: true, allowQualifiedSamePlugin: true,
      reference: inputType, path: [...prefix, index, 'inputType'] }];
  });
}

function declaresAgentExternalSessions(value: Readonly<Record<string, unknown>>): boolean {
  const capabilities = value.capabilities && typeof value.capabilities === 'object' && !Array.isArray(value.capabilities)
    ? value.capabilities as Readonly<Record<string, unknown>>
    : null;
  const surfaces = value.surfaces && typeof value.surfaces === 'object' && !Array.isArray(value.surfaces)
    ? value.surfaces as Readonly<Record<string, unknown>>
    : null;
  return Array.isArray(capabilities?.surfaces)
    && capabilities.surfaces.includes('externalSessions')
    && surfaces?.externalSession !== null
    && typeof surfaces?.externalSession === 'object'
    && !Array.isArray(surfaces.externalSession);
}

/**
 * An Agent owes a plugin-authored External Sessions runtime only when the host
 * cannot produce one itself. A valid ACP Session-primary declaration whose
 * sources are ALL `resumeOnly` is served by the host's own generic
 * `session/list` producer, so requiring a plugin contribution there would
 * reject the very declaration the host synthesizes for — and accepting one
 * would install a second owner of the same surface. Every other declaration,
 * including a mixed source set with one non-resume-only source, still owes the
 * contribution and fails closed without it.
 */
function requiresContributedAgentExternalSessions(
  value: Readonly<Record<string, unknown>>,
): boolean {
  return declaresAgentExternalSessions(value)
    && !declaresHostSynthesizedAgentResumeOnlyExternalSources(value);
}

function declaresAgentTerminal(value: Readonly<Record<string, unknown>>): boolean {
  const capabilities = readAgentCapabilities(value);
  return Array.isArray(capabilities?.surfaces)
    && capabilities.surfaces.includes('terminal');
}

/**
 * A `custom` Agent runtime owns its terminal inside the Agent runtime it
 * returns (`AgentRuntime.surfaces.terminal`), and the runtime lease rejects an
 * Agent that carries both that surface and a registered contribution. Only a
 * host-owned runtime (ACP and the other declarative kinds) can contribute the
 * declared terminal surface through registration.
 */
function declaresContributedAgentTerminal(value: Readonly<Record<string, unknown>>): boolean {
  return declaresAgentTerminal(value)
    && (value.runtime as Readonly<{ kind?: unknown }> | undefined)?.kind !== 'custom';
}

function readAgentCapabilities(value: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> | null {
  const capabilities = value.capabilities;
  return capabilities
    && typeof capabilities === 'object'
    && !Array.isArray(capabilities)
    ? capabilities as Readonly<Record<string, unknown>>
    : null;
}

function declaresAgentSessions(value: Readonly<Record<string, unknown>>): boolean {
  const capabilities = readAgentCapabilities(value);
  return capabilities?.sessions !== null
    && typeof capabilities?.sessions === 'object'
    && !Array.isArray(capabilities.sessions);
}

function assertExclusiveAgentPrimaryLifecycle(value: Readonly<Record<string, unknown>>): void {
  const capabilities = readAgentCapabilities(value);
  const primary = value.primary;
  if (primary === 'executionRuns' && capabilities?.sessions !== undefined) {
    throw new TypeError(
      `Execution-primary Agent '${String(value.id ?? '<unknown>')}' cannot declare Session capabilities`,
    );
  }
  if (primary === 'sessions' && capabilities?.executionRuns !== undefined) {
    throw new TypeError(
      `Session-primary Agent '${String(value.id ?? '<unknown>')}' cannot declare Execution Run capabilities`,
    );
  }
}

function declaresAgentCliAuth(value: Readonly<Record<string, unknown>>): boolean {
  const cli = value.cli;
  if (!cli || typeof cli !== 'object' || Array.isArray(cli)) return false;
  const auth = (cli as Readonly<Record<string, unknown>>).auth;
  return auth !== null
    && typeof auth === 'object'
    && !Array.isArray(auth)
    && (auth as Readonly<Record<string, unknown>>).nonInteractiveStatusProbe === true;
}

function requiresFamilyRegistration(family: string, value: Readonly<Record<string, unknown>>, demand: PluginContributionCatalogEntryV2['activationDemand']): boolean {
  const availability = value.availability;
  const disabledWhen = availability && typeof availability === 'object' && !Array.isArray(availability)
    ? (availability as Readonly<Record<string, unknown>>).disabledWhen
    : null;
  const staticallyDisabled = disabledWhen && typeof disabledWhen === 'object' && !Array.isArray(disabledWhen)
    && (disabledWhen as Readonly<Record<string, unknown>>).fact === 'plugin.enabled'
    && (disabledWhen as Readonly<Record<string, unknown>>).operator === 'equals'
    && (disabledWhen as Readonly<Record<string, unknown>>).value === true;
  if (staticallyDisabled) return false;
  if (demand === 'registration') return true;
  if (demand !== 'conditional') return false;
  if (family === 'agents') {
    const runtimeIsCustom = (value.runtime as Readonly<{ kind?: unknown }> | undefined)?.kind === 'custom';
    return runtimeIsCustom
      || declaresCloudRuntimeBesideAcp(value.runtime)
      || declaresContributedAgentTerminal(value)
      || requiresContributedAgentExternalSessions(value)
      || declaresAgentCliAuth(value);
  }
  if (family === 'events') return value.kind === 'subscription';
  if (family === 'deploymentTargets') {
    return value.role === 'data'
      && (value.dataV1 as Readonly<{ database?: unknown }> | undefined)?.database !== undefined;
  }
  // §3.6.1: only the dynamic arm of the discriminated resource family has a
  // runtime producer. A packaged resource is package bytes and gets no
  // registration right (§8.1).
  if (family === 'resources') return isDynamicPluginResourceContributionV2(value);
  if (family === 'composerAttachments') {
    return readComposerAttachmentRuntimeRegistrationFieldsV1(value.runtime).length > 0;
  }
  if (family === 'providers') {
    return declaresProviderManagedRuntimeV1(value)
      || readContributedProviderCatalogParserIds(value).length > 0
      || readContributedProviderUsageParserIds(value).length > 0
      || value.requestCost !== undefined;
  }
  return false;
}

/**
 * Whether a Provider contribution declares the managed-runtime arm. This is the
 * single owner of that reading: registration rights, activation correspondence,
 * and projection all consume it rather than re-testing the discriminant.
 */
export function declaresProviderManagedRuntimeV1(
  value: Readonly<Record<string, unknown>>,
): boolean {
  const managedRuntime = value.managedRuntime;
  return managedRuntime !== null
    && typeof managedRuntime === 'object'
    && !Array.isArray(managedRuntime)
    && (managedRuntime as Readonly<Record<string, unknown>>).kind === 'managed';
}

/**
 * The catalog wire formats a Provider contribution declares but the host does
 * not bundle. Each one must be contributed by the declaring plugin's `providers`
 * activation, so declaring one is what earns the registration right.
 */
export function readContributedProviderUsageParserIds(
  value: Readonly<Record<string, unknown>>,
): readonly string[] {
  if (!Array.isArray(value.usageSources)) return [];
  return Object.freeze([...new Set(value.usageSources.flatMap((source: unknown) => {
    if (!source || typeof source !== 'object' || Array.isArray(source)) return [];
    const parser = (source as Readonly<Record<string, unknown>>).parser;
    return typeof parser === 'string' ? [parser] : [];
  }))].sort());
}

export function readContributedProviderCatalogParserIds(
  value: Readonly<Record<string, unknown>>,
): readonly string[] {
  const contributed = new Set<string>();
  const catalog = value.catalog;
  if (catalog && typeof catalog === 'object' && !Array.isArray(catalog)) {
    const probes = (catalog as Readonly<Record<string, unknown>>).probes;
    if (Array.isArray(probes)) {
      for (const probe of probes) {
        if (!probe || typeof probe !== 'object' || Array.isArray(probe)) continue;
        const parser = (probe as Readonly<Record<string, unknown>>).parser;
        if (typeof parser !== 'string' || isBundledProviderCatalogParserV1(parser)) continue;
        contributed.add(parser);
      }
    }
  }
  // The command catalog fallback names a format from the same contributed
  // vocabulary, so declaring one there earns the same registration right as
  // declaring one on an HTTP probe.
  const discovery = value.discovery;
  if (discovery && typeof discovery === 'object' && !Array.isArray(discovery)) {
    const availability = (discovery as Readonly<Record<string, unknown>>).availabilityProbe;
    if (availability && typeof availability === 'object' && !Array.isArray(availability)) {
      const parser = (availability as Readonly<Record<string, unknown>>).parser;
      if (typeof parser === 'string' && !isBundledProviderCatalogParserV1(parser)) contributed.add(parser);
    }
    const fallback = (discovery as Readonly<Record<string, unknown>>).catalogFallback;
    if (fallback && typeof fallback === 'object' && !Array.isArray(fallback)) {
      const parser = (fallback as Readonly<Record<string, unknown>>).parser;
      if (typeof parser === 'string') {
        contributed.add(parser);
      }
    }
  }
  return Object.freeze([...contributed].sort());
}

const EMPTY_MANIFEST_ENTRIES: readonly unknown[] = Object.freeze([]);
const DAEMON_REGISTRATION_TARGET: PluginContributionRegistrationTarget = Object.freeze({ realm: 'daemon' as const });
const CONTRIBUTION_LOCAL_ID_RE = /^[a-z0-9]+(?:[-/][a-z0-9]+)*$/;

function isValidLocalIdFast(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 1 && value.length <= 256 && CONTRIBUTION_LOCAL_ID_RE.test(value);
}

function parseClientExecutionRefFast(value: unknown): Readonly<{ artifactId: string; exportName: string }> | null | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Readonly<Record<string, unknown>>;
  let keyCount = 0;
  for (const key in record) {
    if (!Object.hasOwn(record, key)) continue;
    keyCount += 1;
    if (key !== 'artifactId' && key !== 'exportName') return null;
  }
  if (keyCount !== 2) return null;
  const artifactId = record.artifactId;
  const exportName = record.exportName;
  if (!isValidLocalIdFast(artifactId) || typeof exportName !== 'string') return null;
  const trimmed = exportName.trim();
  if (trimmed.length < 1 || trimmed.length > 256) return null;
  return { artifactId, exportName: trimmed };
}

function parseClientExecutionPlatformsFast(value: unknown): readonly PluginContributionClientPlatform[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > 3) return null;
  let mask = 0;
  for (let i = 0; i < value.length; i += 1) {
    const p = value[i];
    const bit = p === 'web' ? 1 : p === 'ios' ? 2 : p === 'android' ? 4 : 0;
    if (bit === 0 || (mask & bit) !== 0) return null;
    mask |= bit;
  }
  return Object.freeze([...(value as readonly PluginContributionClientPlatform[])]);
}

function parseActionExecutionTargetFast(value: unknown): PluginContributionRegistrationTarget | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Readonly<Record<string, unknown>>;
  const target = record.target;
  if (target === 'daemon') {
    let keyCount = 0;
    for (const key in record) {
      if (!Object.hasOwn(record, key)) continue;
      keyCount += 1;
      if (key !== 'target') return null;
    }
    return keyCount === 1 ? DAEMON_REGISTRATION_TARGET : null;
  }
  if (target === 'account') {
    if (record.agentInvokingUi !== undefined || record.requestDataFor !== undefined) {
      const parsed = PluginActionDeclaredExecutionV2Schema.safeParse(value);
      return parsed.success && parsed.data.target === 'account'
        ? Object.freeze({ realm: 'account' as const, ...parsed.data.account })
        : null;
    }
    let hasAccount = false;
    for (const key in record) {
      if (!Object.hasOwn(record, key)) continue;
      if (key === 'target') continue;
      if (key === 'account') { hasAccount = true; continue; }
      if (key === 'invokingUi') {
        if (record.invokingUi !== true && record.invokingUi !== undefined) return null;
        continue;
      }
      return null;
    }
    if (!hasAccount) return null;
    const ref = parseClientExecutionRefFast(record.account);
    return ref ? Object.freeze({ realm: 'account' as const, artifactId: ref.artifactId, exportName: ref.exportName }) : null;
  }
  if (target === 'client') {
    let keyCount = 0;
    for (const key in record) {
      if (!Object.hasOwn(record, key)) continue;
      keyCount += 1;
      if (key !== 'target' && key !== 'client' && key !== 'platforms') return null;
    }
    if (keyCount !== 3) return null;
    const ref = parseClientExecutionRefFast(record.client);
    if (!ref) return null;
    const platforms = parseClientExecutionPlatformsFast(record.platforms);
    if (!platforms) return null;
    return Object.freeze({ realm: 'client' as const, artifactId: ref.artifactId, exportName: ref.exportName, platforms });
  }
  return null;
}

function parseDynamicResourceExecutionTargetFast(value: unknown): PluginContributionRegistrationTarget | null {
  if (value === undefined) return DAEMON_REGISTRATION_TARGET;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Readonly<Record<string, unknown>>;
  const target = record.target;
  if (target === 'daemon') {
    let keyCount = 0;
    for (const key in record) {
      if (!Object.hasOwn(record, key)) continue;
      keyCount += 1;
      if (key !== 'target') return null;
    }
    return keyCount === 1 ? DAEMON_REGISTRATION_TARGET : null;
  }
  if (target === 'account') {
    let keyCount = 0;
    for (const key in record) {
      if (!Object.hasOwn(record, key)) continue;
      keyCount += 1;
      if (key !== 'target' && key !== 'account') return null;
    }
    if (keyCount !== 2) return null;
    const ref = parseClientExecutionRefFast(record.account);
    return ref ? Object.freeze({ realm: 'account' as const, artifactId: ref.artifactId, exportName: ref.exportName }) : null;
  }
  return null;
}

function createManifestKeyReader(manifestKey: string): (contributes: Readonly<Record<string, unknown>>) => readonly unknown[] {
  const segments = manifestKey.split('.');
  if (segments.length === 1) {
    const key = segments[0]!;
    return (contributes) => {
      const value = contributes[key];
      return Array.isArray(value) ? value : EMPTY_MANIFEST_ENTRIES;
    };
  }
  if (segments.length === 2) {
    const seg0 = segments[0]!;
    const seg1 = segments[1]!;
    return (contributes) => {
      const parent = contributes[seg0];
      if (!parent || typeof parent !== 'object' || Array.isArray(parent)) return EMPTY_MANIFEST_ENTRIES;
      const value = (parent as Readonly<Record<string, unknown>>)[seg1];
      return Array.isArray(value) ? value : EMPTY_MANIFEST_ENTRIES;
    };
  }
  return (contributes) => {
    let current: unknown = contributes;
    for (let i = 0; i < segments.length; i += 1) {
      if (!current || typeof current !== 'object' || Array.isArray(current)) return EMPTY_MANIFEST_ENTRIES;
      current = (current as Readonly<Record<string, unknown>>)[segments[i]!];
    }
    return Array.isArray(current) ? current : EMPTY_MANIFEST_ENTRIES;
  };
}

function createCatalogAdapters(input: Readonly<{
  manifestKey: string;
  schema: z.ZodMiniType;
  identityField: string | null;
  identityKind: PluginContributionCatalogEntryV2['identityKind'];
  consumer: string;
  platforms: PluginContributionCatalogEntryV2['platforms'];
  requiresRegistration(value: Readonly<Record<string, unknown>>): boolean;
  projectPlatforms?(value: Readonly<Record<string, unknown>>): PluginContributionCatalogEntryV2['platforms'];
  readEntries?(contributes: Readonly<Record<string, unknown>>): readonly unknown[];
}>): Pick<PluginContributionCatalogEntryV2, 'readEntries' | 'projectJsonSchema' | 'conflictKey' | 'merge' | 'projectIntrospection'> {
  const readEntries = input.readEntries ?? createManifestKeyReader(input.manifestKey);
  const conflictKey = (value: Readonly<Record<string, unknown>>): string | null => {
    if (input.identityField === null) return null;
    const identity = value[input.identityField];
    return typeof identity === 'string' ? identity : null;
  };
  return {
    readEntries,
    projectJsonSchema: () => Object.freeze(zodSchemaToJsonSchemaObject(input.schema, {
      unrepresentable: 'any',
    })),
    conflictKey,
    merge: (existing, incoming) => {
      const current = existing && typeof existing === 'object' ? conflictKey(existing as Readonly<Record<string, unknown>>) : null;
      const next = incoming && typeof incoming === 'object' ? conflictKey(incoming as Readonly<Record<string, unknown>>) : null;
      return current !== null && current === next
        ? Object.freeze({ ok: false as const, code: 'plugin_contribution_conflict' as const })
        : Object.freeze({ ok: true as const, value: incoming });
    },
    projectIntrospection: (value, lifecycle = { status: 'normalized' }) => Object.freeze({
      localId: input.identityKind === 'localId' ? conflictKey(value) : null,
      family: input.manifestKey,
      consumer: input.consumer, platforms: input.projectPlatforms?.(value) ?? input.platforms,
      registration: input.requiresRegistration(value) ? 'required' as const : 'notRequired' as const,
      status: lifecycle.status,
      ...(lifecycle.status === 'unavailable' && lifecycle.reason
        ? { unavailableReason: lifecycle.reason }
        : {}),
    }),
  };
}

type PluginContributionCatalogEntryDefinitionV2 = Omit<PluginContributionCatalogEntryV2,
  'registrationHost' | 'runtimeRegistrationHost' | 'runtimeRegistrationTarget' | 'runtimeRegistrationFamily' | 'lifecycleStages' | 'readEntries' | 'canonicalize' | 'projectJsonSchema' | 'conflictKey' | 'merge' | 'projectIntrospection'> &
  Readonly<{
    registrationHost?: Exclude<PluginContributionCatalogEntryV2['registrationHost'], null>;
    runtimeRegistrationHost?: (value: Readonly<Record<string, unknown>>) => 'daemon' | 'client' | 'account' | null;
    runtimeRegistrationTarget?: (value: Readonly<Record<string, unknown>>) => PluginContributionRegistrationTarget | null;
    runtimeRegistrationFamily?: (value: Readonly<Record<string, unknown>>) => string;
    projectPlatforms?: (value: Readonly<Record<string, unknown>>) => PluginContributionCatalogEntryV2['platforms'];
    readEntries?: (contributes: Readonly<Record<string, unknown>>) => readonly unknown[];
  }>;
function defineCatalogEntry(input: PluginContributionCatalogEntryDefinitionV2): PluginContributionCatalogEntryV2 {
  if ((input.registrationHost === 'discriminated' || input.registrationHost === 'client')
    && !input.runtimeRegistrationTarget) {
    throw new Error(`Contribution family '${input.manifestKey}' must resolve its client runtime registration target`);
  }
  const runtimeRegistrationTarget = input.runtimeRegistrationTarget ?? (() => (
    input.allowedRuntimeRegistration === null
      ? null
      : DAEMON_REGISTRATION_TARGET
  ));
  return Object.freeze({
    ...input,
    registrationHost: input.allowedRuntimeRegistration === null
      ? null
      : input.registrationHost ?? 'daemon',
    runtimeRegistrationHost: input.runtimeRegistrationHost ?? ((value) => runtimeRegistrationTarget(value)?.realm ?? null),
    runtimeRegistrationTarget,
    runtimeRegistrationFamily: input.runtimeRegistrationFamily ?? (() => input.manifestKey),
    lifecycleStages: PLUGIN_CONTRIBUTION_LIFECYCLE_STAGES_V2,
    ...createCatalogAdapters(input),
  });
}

export const PLUGIN_CONTRIBUTION_CATALOG_V2: readonly PluginContributionCatalogEntryV2[] = Object.freeze([
  ...PLUGIN_CORE_CONTRIBUTION_FAMILIES_V2.map((descriptor): PluginContributionCatalogEntryV2 => {
    const policy = FAMILY_POLICIES[descriptor.family];
    return defineCatalogEntry({
      manifestKey: descriptor.family,
      schema: descriptor.schema,
      ...policy,
      identityKind: descriptor.family === 'providers' ? 'delegatedDomain' : 'localId',
      references: Object.freeze([...(REFERENCE_RULES[descriptor.family] ?? [])]),
      extractReferences(value) {
        return Object.freeze([
          ...extractRuleReferences(value, REFERENCE_RULES[descriptor.family] ?? []),
          ...extractNestedReferences(descriptor.family, value),
          ...extractInputTypeReferences(descriptor.family, value),
        ]);
      },
      requiresRegistration(value) { return requiresFamilyRegistration(descriptor.family, value, policy.activationDemand); },
      ...(descriptor.family === 'actions' || descriptor.family === 'resources'
        ? {
            runtimeRegistrationTarget: descriptor.family === 'resources'
              ? (value: Readonly<Record<string, unknown>>) => parseDynamicResourceExecutionTargetFast(value.execution)
              : (value: Readonly<Record<string, unknown>>) => parseActionExecutionTargetFast(value.execution),
          }
        : descriptor.family === 'voiceProviders' || descriptor.family === 'dragSources' || descriptor.family === 'dropTargets' || descriptor.family === 'workItems'
        ? {
            runtimeRegistrationTarget: (value: Readonly<Record<string, unknown>>) => {
              if (value.kind === 'speech') return Object.freeze({ realm: 'daemon' as const });
              const client = value.client;
              const platforms = value.platforms;
              if (!client || typeof client !== 'object' || Array.isArray(client) || !Array.isArray(platforms)) return null;
              const clientRecord = client as Readonly<Record<string, unknown>>;
              if (typeof clientRecord.artifactId !== 'string'
                || typeof clientRecord.exportName !== 'string'
                || !platforms.every((platform): platform is PluginContributionClientPlatform => (
                  platform === 'web' || platform === 'ios' || platform === 'android'
                ))) return null;
              return Object.freeze({
                realm: 'client' as const,
                artifactId: clientRecord.artifactId,
                exportName: clientRecord.exportName,
                platforms: Object.freeze([...platforms]),
              });
            },
            runtimeRegistrationFamily: () => descriptor.family,
            projectPlatforms: (value: Readonly<Record<string, unknown>>) => {
              const parsed = descriptor.schema.safeParse(value);
              return parsed.success ? parsed.data.platforms : policy.platforms;
            },
          }
        : {}),
      fixtureId: `all-family:${descriptor.family}`,
    });
  }),
  defineCatalogEntry({
    manifestKey: 'settings.fields', schema: PluginSettingFieldV2Schema, identityField: 'id', identityKind: 'nestedId',
    disposition: 'reshaped', activationDemand: 'none', projectionFamily: null, allowedRuntimeRegistration: null,
    references: Object.freeze([]), extractReferences: () => [], requiresRegistration: () => false,
    consumer: 'settings-service', platforms: ALL_PLATFORMS, fixtureId: 'all-family:settings.fields',
    readEntries: (contributes) => {
      const settingsList = contributes.settings;
      if (!Array.isArray(settingsList) || settingsList.length === 0) return EMPTY_MANIFEST_ENTRIES;
      const fields: unknown[] = [];
      for (let i = 0; i < settingsList.length; i += 1) {
        const settings = settingsList[i];
        if (!settings || typeof settings !== 'object') continue;
        const entryFields = (settings as Readonly<Record<string, unknown>>).fields;
        if (!Array.isArray(entryFields)) continue;
        for (let j = 0; j < entryFields.length; j += 1) fields.push(entryFields[j]);
      }
      return fields.length === 0 ? EMPTY_MANIFEST_ENTRIES : fields;
    },
  }),
  defineCatalogEntry({ manifestKey: 'ui.views', schema: PluginUiViewV2Schema, identityField: 'id', identityKind: 'localId', disposition: 'reshaped', activationDemand: 'none', projectionFamily: 'pluginUi', allowedRuntimeRegistration: null, references: Object.freeze([{ field: 'renderer', targetFamily: 'ui.renderers' }, { field: 'fallbackRenderers', targetFamily: 'ui.renderers', many: true }]), extractReferences: (value: Readonly<Record<string, unknown>>) => Object.freeze([
    ...extractRuleReferences(value, [{ field: 'renderer', targetFamily: 'ui.renderers' }, { field: 'fallbackRenderers', targetFamily: 'ui.renderers', many: true }]),
    ...extractNestedReferences('ui.views', value),
    ...extractInputTypeReferences('ui.views', value),
  ]), requiresRegistration: () => false, consumer: 'ui-surface-host', platforms: ALL_PLATFORMS, fixtureId: 'all-family:ui.views' }),
  defineCatalogEntry({ manifestKey: 'ui.renderers', schema: PluginUiRendererV2Schema, identityField: 'id', identityKind: 'localId', disposition: 'reshaped', activationDemand: 'none', projectionFamily: 'pluginUi', allowedRuntimeRegistration: null, references: Object.freeze([]), extractReferences: (value: Readonly<Record<string, unknown>>) => extractNestedReferences('ui.renderers', value), requiresRegistration: () => false, consumer: 'ui-renderer-host', platforms: ALL_PLATFORMS, fixtureId: 'all-family:ui.renderers' }),
  defineCatalogEntry({ manifestKey: 'ui.settingsGroups', schema: PluginUiSettingsGroupV1Schema, identityField: 'id', identityKind: 'localId', disposition: 'reshaped', activationDemand: 'none', projectionFamily: 'pluginUi', allowedRuntimeRegistration: null, references: Object.freeze([]), extractReferences: () => [], requiresRegistration: () => false, consumer: 'settings-catalog', platforms: ALL_PLATFORMS, fixtureId: 'all-family:ui.settingsGroups' }),
  defineCatalogEntry({ manifestKey: 'ui.settingsPages', schema: PluginUiSettingsPageV1Schema, identityField: 'id', identityKind: 'localId', disposition: 'reshaped', activationDemand: 'none', projectionFamily: 'pluginUi', allowedRuntimeRegistration: null, references: Object.freeze([{ field: 'renderer', targetFamily: 'ui.renderers' }, { field: 'group', targetFamily: 'ui.settingsGroups' }]), extractReferences: (value: Readonly<Record<string, unknown>>) => extractNestedReferences('ui.settingsPages', value), requiresRegistration: () => false, consumer: 'settings-catalog', platforms: ALL_PLATFORMS, fixtureId: 'all-family:ui.settingsPages' }),
  defineCatalogEntry({ manifestKey: 'ui.listExtensions', schema: PluginCollectionListExtensionV1Schema, identityField: 'id', identityKind: 'localId', disposition: 'reshaped', activationDemand: 'none', projectionFamily: 'pluginUi', allowedRuntimeRegistration: null, references: Object.freeze([]), extractReferences: (value: Readonly<Record<string, unknown>>) => extractNestedReferences('ui.listExtensions', value), requiresRegistration: () => false, consumer: 'collection-filter-fields', platforms: ALL_PLATFORMS, fixtureId: 'all-family:ui.listExtensions' }),
  defineCatalogEntry({ manifestKey: 'ui.translations', schema: PluginUiTranslationBundleV2Schema, identityField: 'locale', identityKind: 'locale', disposition: 'reshaped', activationDemand: 'none', projectionFamily: 'pluginUi', allowedRuntimeRegistration: null, references: Object.freeze([{ field: 'resourceId', targetFamily: 'resources' }]), extractReferences: (value: Readonly<Record<string, unknown>>) => extractRuleReferences(value, [{ field: 'resourceId', targetFamily: 'resources' }]), requiresRegistration: () => false, consumer: 'ui-i18n-host', platforms: ALL_PLATFORMS, fixtureId: 'all-family:ui.translations' }),
  defineCatalogEntry({
    manifestKey: 'mcp.servers', schema: PluginMcpServerContributionV1Schema,
    identityField: 'id', identityKind: 'localId', activationDemand: 'declarative', projectionFamily: 'mcp',
    allowedRuntimeRegistration: 'mcp', references: Object.freeze([]), consumer: 'host.mcp',
    extractReferences: (value: Readonly<Record<string, unknown>>) => extractNestedReferences('mcp.servers', value),
    requiresRegistration: (value: Readonly<Record<string, unknown>>) => value.kind === 'dynamic',
    platforms: ALL_PLATFORMS, fixtureId: 'all-family:mcp.servers',
    disposition: 'reshaped',
  }),
  defineCatalogEntry({
    manifestKey: 'mcp.discoverySources', schema: PluginMcpDiscoverySourceContributionV1Schema,
    identityField: 'id', identityKind: 'localId', activationDemand: 'registration', projectionFamily: 'mcp',
    allowedRuntimeRegistration: 'mcp', references: Object.freeze([]), consumer: 'host.mcp',
    extractReferences: () => [],
    requiresRegistration: () => true,
    platforms: ALL_PLATFORMS, fixtureId: 'all-family:mcp.discoverySources',
    disposition: 'reshaped',
  }),
]);

const CATALOG_ENTRY_BY_KEY = new Map<string, PluginContributionCatalogEntryV2>(
  PLUGIN_CONTRIBUTION_CATALOG_V2.map((entry) => [entry.manifestKey, entry]),
);

// Static host partitions derived once from PLUGIN_CONTRIBUTION_CATALOG_V2 so host-specific queries
// never scan unrelated manifest families (e.g. account queries scan 4 families instead of 73).
const REGISTRATION_CATALOG_ALL: readonly PluginContributionCatalogEntryV2[] = Object.freeze(
  PLUGIN_CONTRIBUTION_CATALOG_V2.filter((entry) => entry.allowedRuntimeRegistration !== null),
);
const REGISTRATION_CATALOG_BY_HOST: Readonly<Record<Exclude<PluginContributionCatalogEntryV2['registrationHost'], null>, readonly PluginContributionCatalogEntryV2[]>> = Object.freeze({
  daemon: Object.freeze(REGISTRATION_CATALOG_ALL.filter((entry) => entry.registrationHost === 'daemon' || entry.registrationHost === 'discriminated')),
  client: Object.freeze(REGISTRATION_CATALOG_ALL.filter((entry) => entry.registrationHost === 'client' || entry.registrationHost === 'discriminated')),
  account: Object.freeze(REGISTRATION_CATALOG_ALL.filter((entry) => entry.registrationHost === 'account'
    || entry.registrationHost === 'discriminated' || entry.manifestKey === 'connectedAccountDescriptors' || entry.manifestKey === 'providers')),
  discriminated: Object.freeze(REGISTRATION_CATALOG_ALL.filter((entry) => entry.registrationHost === 'discriminated')),
});
const LOCAL_ID_CATALOG_ENTRIES: readonly PluginContributionCatalogEntryV2[] = Object.freeze(
  PLUGIN_CONTRIBUTION_CATALOG_V2.filter((entry) => entry.identityField !== null && entry.identityKind === 'localId'),
);

export function getPluginContributionCatalogEntryV2(
  manifestKey: string,
): PluginContributionCatalogEntryV2 | null {
  return CATALOG_ENTRY_BY_KEY.get(manifestKey) ?? null;
}

export function listPluginProjectionFamilyIdsV2(
  catalog: readonly PluginContributionCatalogEntryV2[] = PLUGIN_CONTRIBUTION_CATALOG_V2,
): readonly string[] {
  const families = new Set<string>();
  for (let i = 0; i < catalog.length; i += 1) {
    const family = catalog[i]!.projectionFamily;
    if (family) families.add(family);
  }
  return Object.freeze([...families]);
}

export function assertPluginProjectionFamilyIdsV2(
  actualFamilyIds: readonly string[],
  catalog: readonly PluginContributionCatalogEntryV2[] = PLUGIN_CONTRIBUTION_CATALOG_V2,
): void {
  const expectedFamilyIds = listPluginProjectionFamilyIdsV2(catalog);
  const duplicateFamilyIds = actualFamilyIds.filter((family, index) => actualFamilyIds.indexOf(family) !== index);
  const missingFamilyIds = expectedFamilyIds.filter((family) => !actualFamilyIds.includes(family));
  const extraFamilyIds = actualFamilyIds.filter((family) => !expectedFamilyIds.includes(family));
  if (duplicateFamilyIds.length > 0 || missingFamilyIds.length > 0 || extraFamilyIds.length > 0) {
    throw new Error([
      'Plugin projection families do not match the contribution catalog',
      ...(duplicateFamilyIds.length > 0 ? [`duplicate: ${[...new Set(duplicateFamilyIds)].join(', ')}`] : []),
      ...(missingFamilyIds.length > 0 ? [`missing: ${missingFamilyIds.join(', ')}`] : []),
      ...(extraFamilyIds.length > 0 ? [`extra: ${extraFamilyIds.join(', ')}`] : []),
    ].join('; '));
  }
}

export function derivePluginContributionRegistrationRights(
  contributes: Readonly<Record<string, unknown>>,
): readonly PluginContributionRegistrationRight[] {
  return derivePluginContributionRegistrationRightsForHost(contributes);
}

/** Shared release-slot coordinates retain the catalog's exact Account registration right. */
export function derivePluginAccountExecutionArtifactSlots(
  contributes: Readonly<Record<string, unknown>>,
): readonly PluginAccountExecutionArtifactSlot[] {
  const accountRights = derivePluginContributionRegistrationRightsForHost(contributes, 'account');
  if (accountRights.length === 0) return Object.freeze([]);
  const slots: PluginAccountExecutionArtifactSlot[] = new Array(accountRights.length);
  for (let i = 0; i < accountRights.length; i += 1) {
    const registrationRight = accountRights[i] as PluginAccountExecutionArtifactSlot['registrationRight'];
    slots[i] = {
      contributionId: registrationRight.family === 'actions'
        ? registrationRight.localId
        : `${registrationRight.family}/${registrationRight.localId}`,
      registrationRight,
    };
  }
  return Object.freeze(slots);
}

function addReference(
  references: Map<string, Set<string>>,
  artifactId: unknown,
  exportName: unknown,
): void {
  if (typeof artifactId !== 'string' || !artifactId.trim()) return;
  if (typeof exportName !== 'string' || !exportName.trim()) return;
  const exports = references.get(artifactId) ?? new Set<string>();
  exports.add(exportName);
  references.set(artifactId, exports);
}

/** Generated artifact declarations consumed by both the SDK builder and archive admission. */
export function discoverPluginUiArtifactDeclarations(contributes: Readonly<Record<string, unknown>>) {
  const references = new Map<string, Set<string>>();
  const hostedIds = new Set<string>();
  for (const renderer of readRecordListProperty(contributes.ui, 'renderers')) {
    if (renderer.kind === 'reactNative') {
      addReference(references, renderer.artifact, 'renderSurface');
    } else if (renderer.kind === 'hostedWeb') {
      const source = readRecord(renderer.source);
      if (source.kind === 'artifact' && typeof source.artifact === 'string' && source.artifact.trim()) {
        hostedIds.add(source.artifact);
      }
    }
  }
  for (const action of [...readRecordListProperty(contributes, 'actions'), ...readRecordListProperty(contributes, 'resources')]) {
    const execution = readRecord(action.execution);
    const client = readRecord(execution.client);
    if (execution.target === 'client') addReference(references, client.artifactId, client.exportName);
  }
  for (const { registrationRight: { target } } of derivePluginAccountExecutionArtifactSlots(contributes)) {
    addReference(references, target.artifactId, target.exportName);
  }
  for (const provider of readRecordListProperty(contributes, 'voiceProviders')) {
    if (provider.kind !== 'conversation') continue;
    const client = readRecord(provider.client);
    addReference(references, client.artifactId, client.exportName);
  }
  for (const family of ['dragSources', 'dropTargets', 'workItems'] as const) {
    for (const contribution of readRecordListProperty(contributes, family)) {
      const client = readRecord(contribution.client);
      addReference(references, client.artifactId, client.exportName);
    }
  }
  let migrationArtifact: Readonly<{
    artifactId: string;
    exportName: 'collectionMigrations';
  }> | null = null;
  for (const collection of readRecordListProperty(contributes, 'accountCollections')) {
    if (readRecordListProperty(collection, 'migrations').length === 0) continue;
    const parsed = PluginCollectionMigrationArtifactReferenceV1Schema.safeParse(
      collection.migrationArtifact,
    );
    if (!parsed.success) {
      return {
        ok: false,
        code: 'collection_migration_artifact_missing',
        message: `Account Collection "${String(collection.id ?? '')}" must declare its exact migration Artifact`,
      } as const;
    }
    if (
      migrationArtifact &&
      (migrationArtifact.artifactId !== parsed.data.artifactId ||
        migrationArtifact.exportName !== parsed.data.exportName)
    ) {
      return {
        ok: false,
        code: 'collection_migration_artifact_ambiguous',
        message: 'All Account Collections with migrations must select the same exact migration Artifact',
      } as const;
    }
    migrationArtifact = parsed.data;
  }
  if (migrationArtifact) {
    // An artifact may deliberately carry several declared executable
    // exports, but only this Account Collection reference grants migration
    // authority. A renderer-only declaration therefore remains
    // insufficient even when its bundle happens to export this name.
    addReference(
      references,
      migrationArtifact.artifactId,
      migrationArtifact.exportName,
    );
  }
  const artifacts = new Map<string, Readonly<{
    tier: 'hostedWeb' | 'reactNative';
    requestedExports: readonly string[];
  }>>();
  for (const [id, exports] of references) {
    if (hostedIds.has(id)) {
      return {
        ok: false,
        code: 'artifact_tier_conflict',
        message: `UI artifact ${id} is assigned conflicting UI artifact tiers`,
      } as const;
    }
    artifacts.set(id, { tier: 'reactNative', requestedExports: [...exports].sort() });
  }
  for (const id of hostedIds) {
    artifacts.set(id, { tier: 'hostedWeb', requestedExports: [] });
  }
  return { ok: true, artifacts, migrationArtifact } as const;
}

function appendRegistrationRight(
  out: PluginContributionRegistrationRight[],
  entry: PluginContributionCatalogEntryV2,
  record: Readonly<Record<string, unknown>>,
  target: PluginContributionRegistrationTarget | null,
  host: Exclude<PluginContributionCatalogEntryV2['registrationHost'], null> | undefined,
  clientTarget: Readonly<{ artifactId: string; exportName: string; platform: PluginContributionClientPlatform }> | undefined,
  accountTarget: Readonly<{ artifactId: string; exportName: string }> | undefined,
): void {
  if (target === null || (host !== undefined && target.realm !== host)) return;
  if (accountTarget !== undefined && (target.realm !== 'account'
    || target.artifactId !== accountTarget.artifactId || target.exportName !== accountTarget.exportName)) return;
  if (clientTarget !== undefined && (
    target.realm !== 'client'
    || target.artifactId !== clientTarget.artifactId
    || target.exportName !== clientTarget.exportName
    || !target.platforms.includes(clientTarget.platform)
  )) return;
  const localId = entry.identityField === null ? null : record[entry.identityField];
  const family = entry.runtimeRegistrationFamily(record);
  if (typeof localId !== 'string') return;
  const manifestKey = entry.manifestKey;
  if (manifestKey === 'projectNativeAdapters') {
    out.push({ family, localId, target, projectNativeAdapterRoles: Object.freeze([...(record.roles as readonly ProjectNativeAdapterRoleV1[])]) });
    return;
  }
  if (manifestKey === 'connectedAccountDescriptors') {
    out.push({
      family,
      localId,
      target,
      connectedAccountDescriptorDeclaration: record as PluginConnectedAccountDescriptorContributionV2,
    });
    return;
  }
  if (manifestKey === 'voiceProviders') {
    out.push({
      family,
      localId,
      target,
      voiceProviderDeclaration: record as VoiceProviderContribution,
    });
    return;
  }
  if (manifestKey === 'composerAttachments') {
    const fields = readComposerAttachmentRuntimeRegistrationFieldsV1(record.runtime);
    if (fields.length > 0) out.push({ family, localId, target, requiredFields: fields });
    return;
  }
  if (manifestKey === 'providers') {
    out.push({
      family,
      localId,
      target,
      providerArms: Object.freeze({
        managedRuntime: target.realm === 'daemon' && declaresProviderManagedRuntimeV1(record),
        catalogParserIds: readContributedProviderCatalogParserIds(record),
        usageParserIds: readContributedProviderUsageParserIds(record),
        requestCostParser: target.realm === 'daemon' && record.requestCost !== undefined,
      }),
    });
    return;
  }
  if (manifestKey !== 'agents') {
    out.push({ family, localId, target });
    return;
  }
  assertExclusiveAgentPrimaryLifecycle(record);
  const fields: ('factory' | 'sessionRunnerFactory' | 'cliAuth' | 'terminal' | 'externalSessions')[] = [];
  if ((record.runtime as Readonly<{ kind?: unknown }> | undefined)?.kind === 'custom'
    || declaresCloudRuntimeBesideAcp(record.runtime)) {
    fields.push('factory');
    if (declaresAgentSessions(record)) fields.push('sessionRunnerFactory');
  }
  if (declaresAgentCliAuth(record)) fields.push('cliAuth');
  if (declaresContributedAgentTerminal(record)) fields.push('terminal');
  if (requiresContributedAgentExternalSessions(record)) fields.push('externalSessions');
  out.push({ family, localId, target, requiredFields: Object.freeze(fields) });
}

function derivePluginContributionRegistrationRightsForHost(
  contributes: Readonly<Record<string, unknown>>,
  host?: Exclude<PluginContributionCatalogEntryV2['registrationHost'], null>,
  clientTarget?: Readonly<{
    artifactId: string;
    exportName: string;
    platform: PluginContributionClientPlatform;
  }>,
  accountTarget?: Readonly<{ artifactId: string; exportName: string }>,
): readonly PluginContributionRegistrationRight[] {
  const entries = host === undefined ? REGISTRATION_CATALOG_ALL : REGISTRATION_CATALOG_BY_HOST[host];
  const rights: PluginContributionRegistrationRight[] = [];
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i]!;
    const values = entry.readEntries(contributes);
    if (values.length === 0) continue;
    const isConnectedAccount = entry.manifestKey === 'connectedAccountDescriptors';
    const isProvider = entry.manifestKey === 'providers';
    for (let j = 0; j < values.length; j += 1) {
      const value = values[j];
      if (!value || typeof value !== 'object' || !entry.requiresRegistration(value as Readonly<Record<string, unknown>>)) continue;
      const record = value as Readonly<Record<string, unknown>>;
      const primaryTarget = entry.runtimeRegistrationTarget(record);
      appendRegistrationRight(rights, entry, record, primaryTarget, host, clientTarget, accountTarget);
      const accountReference = isProvider ? record.accountParsers
        : isConnectedAccount ? (record.authentication as Readonly<{ account?: unknown }> | undefined)?.account : undefined;
      if (accountReference !== undefined && (host === undefined || host === 'account')) {
        const ref = parseClientExecutionRefFast(accountReference);
        if (ref) {
          appendRegistrationRight(rights, entry, record, { realm: 'account', artifactId: ref.artifactId, exportName: ref.exportName }, host, clientTarget, accountTarget);
        }
      }
    }
  }
  return Object.freeze(rights);
}

/**
 * Runtime registrations executed by the daemon plugin host. Client-owned
 * registrations such as web Voice providers are activated from their declared
 * client artifact and must not manufacture a daemon lifecycle merely to make
 * that registration reachable.
 */
export function derivePluginDaemonContributionRegistrationRights(
  contributes: Readonly<Record<string, unknown>>,
): readonly PluginContributionRegistrationRight[] {
  return derivePluginContributionRegistrationRightsForHost(contributes, 'daemon');
}

/**
 * Registration rights assigned to one exact client activation entry. A client
 * module receives no rights belonging to another artifact, module, export, or
 * platform even when both entries are declared by the same plugin.
 */
export function derivePluginClientContributionRegistrationRights(
  contributes: Readonly<Record<string, unknown>>,
  target: Readonly<{
    artifactId: string;
    exportName: string;
    platform: PluginContributionClientPlatform;
  }>,
): readonly PluginContributionRegistrationRight[] {
  return derivePluginContributionRegistrationRightsForHost(contributes, 'client', target);
}

/** Exact portable activation rights; Account storage never grants Machine registrations. */
export function derivePluginAccountContributionRegistrationRights(
  contributes: Readonly<Record<string, unknown>>,
  target: Readonly<{ artifactId: string; exportName: string }>,
): readonly PluginContributionRegistrationRight[] {
  return derivePluginContributionRegistrationRightsForHost(contributes, 'account', undefined, target);
}

export function listPluginContributionIdentities(
  contributes: Readonly<Record<string, unknown>>,
): readonly Readonly<{ family: string; localId: string }>[] {
  const identities: Readonly<{ family: string; localId: string }>[] = [];
  for (let i = 0; i < LOCAL_ID_CATALOG_ENTRIES.length; i += 1) {
    const entry = LOCAL_ID_CATALOG_ENTRIES[i]!;
    const values = entry.readEntries(contributes);
    if (values.length === 0) continue;
    const identityField = entry.identityField!;
    for (let j = 0; j < values.length; j += 1) {
      const value = values[j];
      if (!value || typeof value !== 'object') continue;
      const localId = (value as Readonly<Record<string, unknown>>)[identityField];
      if (typeof localId === 'string') identities.push({ family: entry.manifestKey, localId });
    }
  }
  return Object.freeze(identities);
}

export function listDeclaredPluginContributionFamilies(
  contributes: Readonly<Record<string, unknown>>,
): readonly string[] {
  const declared: string[] = [];
  for (let i = 0; i < PLUGIN_CONTRIBUTION_CATALOG_V2.length; i += 1) {
    const entry = PLUGIN_CONTRIBUTION_CATALOG_V2[i]!;
    if (entry.readEntries(contributes).length > 0) declared.push(entry.manifestKey);
  }
  return Object.freeze(declared);
}
