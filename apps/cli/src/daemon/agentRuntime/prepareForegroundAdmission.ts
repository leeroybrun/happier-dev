import { createRequesterLaunchCatalogDemand } from './requesterLaunchCatalogs';
import { buildConnectedServiceCredentialSpawnErrorResult } from '@/daemon/connectedServices/diagnostics/buildConnectedServiceDiagnosticSpawnErrorResult';
import { projectSessionSpawnFailure } from '@/session/creation/projectSessionSpawnFailure';
import type { PrepareAgentIsolationMember } from '../spawn/prepareDaemonConnectedServices';
import type { AgentLaunchMaterialization } from '../agentIsolation/agentLaunchMaterials';
import { projectSessionCommandSecretCustody } from '../sessions/sessionSecretRequests';
import { readSettledMachineIsolationPolicy } from '../agentIsolation/sessionPreparation';
import { projectAgentIsolationSessionBootstrap, selectManagedHappierBinaryPath } from '../agentIsolation/agentIsolationSessionContext';
import { join } from 'node:path';
import { createMemberAgentCliLaunchContext } from '@/plugins/runtime/exec/system/tools/agentCliBinding';
import {
  resolveConnectedAccountRequestAuthCapabilityPath,
} from '@happier-dev/agents/request-auth';
import {
  CONNECTED_ACCOUNT_REQUEST_AUTH_CAPABILITY_PATH_ENV,
} from '@happier-dev/plugin-sdk/connected-accounts';
import { createProviderErrorV1 } from '@happier-dev/protocol/providers/errors';
import { parseActionExecuteFailure, projectActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { readSessionModelSelectionProviderConnectionId } from '@happier-dev/protocol/providers/selection/v2';
import { readBackendTargetKeyV2, resolveBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { prepareSessionStartV1, projectSessionStartPresetV1 } from '@happier-dev/protocol/sessions/creation/resolveSessionStartV1';
import { readRoleStartKindRefusalV1 } from '@happier-dev/protocol/prompts/roles/roleArtifactV1';
import { resolveRoleSelectionV1 } from '@happier-dev/protocol/prompts/roles/resolveRoleSelectionV1';
import { parseAgentPermissionIntentV1Alias } from '@happier-dev/protocol/runtime/permissionIntentV1';
import { mergeSessionTeamCredentialBindingIntents } from '@happier-dev/protocol/teams/credentials/sessionBindingIntentV1';
import { readSessionStartConnectedServiceFacts } from '@/session/creation/readSessionStartConnectedServiceFacts';
import { readAccountStartRoleSources } from '@/session/roles/roleSources';
import { projectSessionBirthRole } from '@/session/shared/sessionCreationCorrespondence';
import { pluginSourceCustodyV1Equal } from '@happier-dev/protocol/plugins/runtime/sourceCustody';
import { qualifiedPurposeKey } from '@happier-dev/protocol/connect/connected-account-purpose-bindings';
import { agentRoutingIdAddressesContributionIdentityV1, buildQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contribution-identity';
import { registerSensitiveDiagnosticValues } from '@happier-dev/protocol/bugs/reports/redaction';
import { sameQualifiedConnectedAccountRef } from '@happier-dev/protocol/connect/qualified-connected-account-persistence';
import type { ProviderErrorV1, QualifiedConnectedAccountRef, ArtifactSharingResourceV1 } from '@happier-dev/protocol';
import type { AgentSessionConnectedAccountSelection } from '@happier-dev/plugin-sdk/agents/runtime';

import type { SessionTeamCredentialBindingIntentListV1 } from '@happier-dev/protocol/teams';
import { configuration } from '@/configuration';
import { resolveServerHttpBaseUrl, runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import type { AdmittedRequesterSessionBootstrap, RequesterSessionRuntimeContext } from '@/daemon/sessionEncryption/requesterSessionCredentials';
import type { StablePluginConnectedAccountsOwner } from '@/plugins/runtime/invocation/services/connectedAccounts';
import { readStoredCredentials } from '@/persistence';
import { resolveAccountSettingsScopeKey } from '@/settings/accountSettings/accountSettingsScopeKey';
import { acquireSavedSecretMaterializerForOperation } from '@/settings/secrets/savedSecretCatalogRead';
import { resolveAgentContributionQualifiedId } from '@/plugins/projection/registry/agentRoutingIdentity';
import { resolveCliFeatureDecisionForServer } from '@/features/featureDecisionService';
import { prepareDirectProviderLaunch, type DirectProviderLaunchResult } from '@/providers/lifecycle/prepareDirectLaunch';
import type { SessionSpawnLaunchErrorV1 } from '@happier-dev/protocol/spawnSession';
import { projectChildEnvironmentLaunchError } from '../spawn/projectChildEnvironmentFailure';
import { createRuntimeProviderSpawnAuthorizationAttempt } from '@/providers/spawn/authorize';
import { createProviderRuntimeStateStore } from '@/providers/runtimeState';
import { getActiveAccountSettingsSnapshot } from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import { refreshSavedSecretCatalogForOperation } from "@/settings/secrets/hydrateSavedSecretCatalog";
import { SavedSecretOperationAdmissionError } from "@/settings/secrets/savedSecretCatalogRead";
import { loadAccountLaunchProfileArtifacts, ProfileCatalogUnavailableError, readProfilesFromAccountSettings, readProfileSettingsFromAccountSnapshot } from '@/settings/profiles/readProfilesFromAccountSettings';
import { resolveCanonicalSpawnProfile } from '@/settings/profiles/validateSpawnProfile';
import { readSessionCreationCorrespondence } from '@happier-dev/protocol/sessions/creation/sessionCreationCorrespondenceV1';
import type { AdmittedPresetSecretBindingsV1 } from '@happier-dev/protocol/profiles/secretReferenceOverlayV1';
import { isLaunchProfileV2 } from '@happier-dev/protocol/profiles/read';
import { resolveProfilePermissionModeSeed } from '@/settings/profiles/buildProfileEnvOverlay';
import {
  ForegroundProfileSecretRecoveryRequiredError,
  LaunchSecretReferenceOverlayError,
  readForegroundProfileRequiredSecretNamesMissingBinding,
  createLaunchSecretReferenceOverlayProviderErrorV1,
  captureLaunchProfileSecretBindings,
  resolveForegroundProfileSavedSecretEnvironment,
} from './resolveForegroundProfileSavedSecretEnvironment';

import {
  acquireAuthoritativePluginRuntimeRegistryLease, PluginDaemonRuntimeUnavailableError,
} from '@/plugins/runtime/reload/runtimeLease';
import type { PluginRuntimeRegistryLease } from '@/plugins/runtime/reload/controller';
import type { ResolvedExecutablePluginRuntimeRegistry } from '@/plugins/runtime/resolveExecutablePluginRuntimeRegistry';
import { resolvePluginStorePaths } from '@/plugins/store/paths';
import { attestFreshRunnerAgentBinding } from '@/plugins/runtime/retainedPluginSourceAttestation';
import {
  attachExactRunnerRetainedPluginGenerations,
} from '@/plugins/store/registry/generationCustodyRetirement';
import { readLeasedAgentProviderRequirements } from '@/plugins/runtime/providerBindings/adapter';
import { hasAgentConnectedAccount, picksAgentSignIn, readProviderNamesOfPickedLaunch, withoutReplacedPresetKeys } from '@/agent/runtime/launchEnvironment';
import { resolveAccountConfiguredAcpLaunchForAgent } from '@/agent/runtime/registry/engineRegistry/accountConfiguredAcp';
import { resolveAdmittedConfiguredAcpLaunchSpec } from '@/packagedRuntime/managedTools/requireAgentCliLaunchSpec';
import {
  HAPPIER_PROVIDER_BINDING_LAUNCH_MATERIALIZATION_V1_ENV_KEY,
  serializeProviderBindingLaunchHandoffForEnv,
} from '@/plugins/runtime/providerBindings/handoff';
import { resolveSpawnChildEnvironment } from '@/daemon/spawn/resolveSpawnChildEnvironment';
import { bindAgentCliLaunchSpec, type AgentCliLaunchSpec } from '@/packagedRuntime/managedTools/agentCliLaunchSpec';
import { prepareForegroundAgentRuntimeBootstrapForLease } from '@/daemon/spawn/prepareAgentRuntimeSessionBridge';
import { resolveAgentCliOverrideEnvKey } from '@happier-dev/cli-common/agents/resolution';
import { allowsNativeAccountCredentials } from '../spawn/scopedSessionLaunch';
import { withoutWithheldHostEnvironment } from '../spawn/withheldHostEnvironment';
import { logger } from '@/ui/logger';
import { readProcessIdentityByPid } from '@/daemon/processIdentity';
import { hashProcessCommand } from '@/daemon/sessionRegistry';
import {
  resolveSessionRunnerEntrypointIdentityFromProcessCommand,
} from '@/daemon/sessionRunnerRuntime/resolveRunnerEntrypointIdentity';
import {
  publishAgentRuntimeDaemonServiceAuthority,
  removeAgentRuntimeDaemonServiceAuthorityIfOwned,
} from './sessionBridgeAuthorization';
import {
  activateConnectedAccountRequestAuthForSpawn,
  bindSpawnPurposeSelections,
  resolveQualifiedPurposeDeclarationSnapshotForAgentSpawn,
  resolveQualifiedPurposeBindingSnapshotForAgentSpawn,
  resolveQualifiedRequestAuthPurposeBindingsFromSnapshot,
  type AgentSpawnQualifiedPurposeBindingSnapshot,
} from '@/daemon/connectedServices/requestAuth/prepareConnectedAccountRequestAuthForSpawn';
import {
  resolveFirstPartyConnectedAccountServiceId,
} from '@/daemon/connectedServices/requestAuth/firstPartyConnectedAccountRequestAuthAdapter';
import {
  composeConnectedAccountSessionPurposeBindingSnapshot,
  scopeConnectedAccountSessionPurposeBindingLease,
  type ConnectedAccountPurposeAuthorizationScope,
  type ConnectedAccountPurposeBindingOwner,
  type ConnectedAccountSessionPurposeBindingLease,
  type ConnectedAccountCurrentSessionPurposeBindingSnapshot,
  type ConnectedAccountSessionPurposeBindingSnapshot,
} from '@/daemon/connectedServices/purposeBindings/ConnectedAccountPurposeBindingOwner';
import type {
  ConnectedAccountRequestAuthSubjectRegistry,
} from '@/daemon/connectedServices/requestAuth/ConnectedAccountRequestAuthSubjectRegistry';
import {
  createProviderLaunchResourceScope,
  type ProviderLaunchCleanup,
} from '@/providers/lifecycle/resourceScope';
import { nameProviderNativeHomeAfterSession } from '@/providers/spawn/nativeHomeLifetime';
import { createProviderRedactionLease } from '@/providers/spawn/redaction';
import type { resolveConnectedServiceAuthForSpawn } from '@/daemon/connectedServices/resolveConnectedServiceAuthForSpawn';
import type { DaemonSpawnHooks } from '@/daemon/spawnHooks';
import { ensurePrivateConnectedServiceMaterializedRoot } from '@/daemon/connectedServices/materialize/privateMaterializedRoot';
import { normalizeMaterializationKeyForPath } from '@/daemon/connectedServices/materialize/normalizeMaterializationKeyForPath';
import { createBestEffortCleanupDirectory, type ConnectedServiceMaterializedStateObservationBinding } from '@/daemon/connectedServices/materialization/materializer';
import { isLegacyServiceKeyedCompatibilityCatalogAgent } from '@/agent/catalog/registry';
import {
  HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY,
} from '@/daemon/connectedServices/connectedServiceChildEnvironment';
import { preflightProjectAgentLaunch } from '@/workspaces/projectSetup/projectAgentLaunch';
import { resolveConnectedServiceMaterializedRootDir } from '@/daemon/connectedServices/materialize/resolveConnectedServiceMaterializedRootDir';
import { readConnectedServiceMaterializationIdentityFromMetadata, resolveSessionMaterializationKey } from '@/daemon/connectedServices/materialization/identity';
import { materializeQualifiedConnectedAccountLaunchUses } from '@/daemon/connectedServices/materialize/materializeQualifiedConnectedAccountLaunchUses';
import { materializeConnectedServicesForSpawn, projectMemberProviderNativeHome } from '@/daemon/connectedServices/materialize/materializeConnectedServicesForSpawn';
import { createRequesterPluginSettingsSource } from '@/daemon/sessionEncryption/requesterPluginSettings';
import { resolveRequesterSessionRuntimeDirectories } from '@/daemon/sessionEncryption/requesterSessionRuntimeDirectories';
import { createAccountPluginSettingsRecordStorage } from '@/plugins/runtime/context/accountPluginSettingsRecordStorage';

import type {
  ForegroundAgentRuntimeAdmissionOwnerRequestV1,
  ForegroundAgentRuntimeAdmissionResponseV1,
} from './foregroundAdmissionContract';
import { projectConnectedAccountPoolSpawnRefusal } from '../spawn/projectConnectedAccountPoolSpawnRefusal';
import { admitOrganizationPolicyLaunch } from '../spawn/admitOrganizationPolicyLaunch';
import type { OrganizationPolicyLoadResult } from '@happier-dev/protocol/organizationPolicy/organizationPolicyV1';
import type { PreparedForegroundAgentRuntimeAdmission } from './foregroundAdmission';

function refusal(
  error: Extract<ForegroundAgentRuntimeAdmissionResponseV1, { ok: false }>['error'],
): Extract<ForegroundAgentRuntimeAdmissionResponseV1, { ok: false }> {
  return { ok: false, error };
}

function refuseUnreadMachineIsolationPolicy(message: string) {
  return refusal({ kind: 'launch_error', code: 'target_unavailable', message,
    agentIsolationRefusal: { reason: 'metadata_unavailable', phase: 'native_execution_preparation' },
  });
}

function unsupportedForegroundRuntime(
  phase: `foreground.${string}`,
  context: Parameters<typeof createProviderErrorV1>[1],
  failureCause: NonNullable<ProviderErrorV1['failureCause']> = {
    phase, errorClass: 'Error', errorCode: null, httpStatus: null,
  },
): ProviderErrorV1 {
  return createProviderErrorV1('provider_agent_runtime_unsupported', {
    ...context,
    failureCause,
  });
}

class ForegroundSessionAccountAdmissionError extends Error {}

function projectForegroundPreparationException(
  error: unknown,
  phase: 'foreground.admission' | 'foreground.claim',
  context: Parameters<typeof createProviderErrorV1>[1],
): ProviderErrorV1 {
  if (error instanceof ForegroundSessionAccountAdmissionError) {
    return createProviderErrorV1('provider_authorization_changed', context);
  }
  const failureCause = projectActionFailureCauseV1(error, phase);
  const { errorClass, errorCode } = failureCause;
  logger.warn('[foreground admission] Runtime preparation failed', { phase, errorClass, errorCode });
  return unsupportedForegroundRuntime(phase, context, failureCause);
}

function readForegroundAccountSnapshot(dependencies: PrepareForegroundAgentRuntimeAdmissionDependencies) {
  try {
    return dependencies.requesterSessionRuntimeContext
      ? dependencies.requesterSessionRuntimeContext.readAccountSettingsSnapshot()
      : dependencies.requesterSessionBootstrap
        ? dependencies.requesterSessionBootstrap.savedSecretOperationContext.readSnapshot()
        : getActiveAccountSettingsSnapshot();
  } catch { return null; }
}

function readExactForegroundProfileSnapshot(
  request: ForegroundAgentRuntimeAdmissionOwnerRequestV1,
  artifactsById?: ReadonlyMap<string, ArtifactSharingResourceV1>,
  readAccountSettingsSnapshot = getActiveAccountSettingsSnapshot,
) {
  if (!request.profileId) return null;
  const settingsSnapshot = readAccountSettingsSnapshot();
  if (
    !settingsSnapshot
    || typeof settingsSnapshot.scopeKey !== 'string'
    || settingsSnapshot.scopeKey.length === 0
    || settingsSnapshot.scopeKey !== request.accountSettingsScopeKey
    || settingsSnapshot.settingsVersion !== request.accountSettingsVersion
    || (settingsSnapshot.profileCatalog && settingsSnapshot.profileCatalog.status !== 'ready')
  ) {
    return null;
  }
  let profile;
  try {
    const source = readProfileSettingsFromAccountSnapshot(settingsSnapshot);
    const resolved = resolveCanonicalSpawnProfile({ rawSettings: source,
      profileId: request.profileId, artifactsById, profileCatalog: settingsSnapshot.profileCatalog,
      expectedProfileRecordRevision: request.profileRecordRevision });
    if (!resolved.ok) return null;
    profile = resolved.kind === 'none' ? undefined : resolved.profile
      ?? readProfilesFromAccountSettings(source, artifactsById, undefined, settingsSnapshot.profileCatalog)
        .visibleProfiles.find((candidate) => candidate.id === request.profileId);
  } catch (error) {
    if (!(error instanceof ProfileCatalogUnavailableError)) throw error;
    return null;
  }
  return profile && profile.enabled !== false
    ? Object.freeze({ settingsSnapshot, profile, scopeKey: settingsSnapshot.scopeKey })
    : null;
}

export type PrepareForegroundAgentRuntimeAdmissionDependencies = Readonly<{
  daemonAccountId?: string | null;
  organizationPolicy?: OrganizationPolicyLoadResult;
  readMachineMetadataSnapshot?: () => import('@happier-dev/protocol/machines/machineMetadataFieldV1').MachineMetadataFieldReadV1;
  agentIsolation?: import('../agentIsolation/agentIsolationLaunchPolicy').HostAgentIsolationLaunchContext;
  signal?: AbortSignal;
  prepareAgentIsolationMember?: PrepareAgentIsolationMember;
  /** Host-private admitted Account ports; never accepted from the foreground request body. */
  requesterSessionBootstrap?: AdmittedRequesterSessionBootstrap;
  requesterSessionRuntimeContext?: RequesterSessionRuntimeContext;
  connectedAccountsOwner?: StablePluginConnectedAccountsOwner;
  subscribeAccountSettingsSnapshot?: RequesterSessionRuntimeContext['subscribeAccountSettingsSnapshot'];
  resolveManagedPurposeBindingIntent?: RequesterSessionRuntimeContext['resolveManagedPurposeBindingIntent'];
  resolveManagedPurposeBindingIntentSelection?: RequesterSessionRuntimeContext['resolveManagedPurposeBindingIntentSelection'];
  readModelProjection?: import('@/providers/spawn/runtimeCatalog').ProviderRuntimeModelProjectionReader;
  connectedAccountRequestAuth?: import('@/providers/lifecycle/managedPurposeLaunch').ManagedPurposeLaunchContext['connectedAccountRequestAuth'];
  observeConnectedAccountSourceModels?: import('@/providers/lifecycle/managedPurposeLaunch').ManagedPurposeLaunchContext['observeConnectedAccountSourceModels'];
  managedProviderAccountAuthority?: import('@/plugins/runtime/providerBindings/runtimeTypes').ManagedProviderInvocationAccountAuthority | null;
  isSessionAccountCurrent?: (canonicalSessionId?: string) => Promise<boolean>;
  /** Metadata from the existing Account authorization read. This must not issue another Home read. */
  readExistingSessionMetadata?: () => Record<string, unknown> | null;
  refreshSavedSecretCatalogForOperation?: typeof refreshSavedSecretCatalogForOperation;
  activatePurposeBindings?: ConnectedAccountPurposeBindingOwner['activatePurposeBindings'];
  activateSessionPurposeBindings?:
    ConnectedAccountPurposeBindingOwner['activateSessionPurposeBindings'];
  /**
   * Host-private qualified-selection bridge for manifest-qualified external Agents. The
   * released service-keyed adapter remains outside this path.
   */
  resolveExternalAgentSessionPurposeBindingSnapshot?: (input: Readonly<{
    agentId: string;
    authorizedPurposes: readonly ConnectedAccountPurposeAuthorizationScope[];
    signal: AbortSignal;
  }>) => Promise<ConnectedAccountCurrentSessionPurposeBindingSnapshot | null>;
  /**
   * The Session Team slot bindings that the foreground Session must be created
   * with so the Home admits the snapshot's durable Team resource defaults
   * (resolved by the canonical defaults owner against the Home's catalog).
   */
  resolveSessionTeamCredentialBindingIntents?: (input: Readonly<{
    teamResourceSelections: ConnectedAccountCurrentSessionPurposeBindingSnapshot['teamResourceSelections'];
    signal: AbortSignal;
  }>) => Promise<SessionTeamCredentialBindingIntentListV1>;
  resolveConnectedServiceAuthForSpawn?: (
    input: Omit<Pick<
      Parameters<typeof resolveConnectedServiceAuthForSpawn>[0],
      | 'connectedServicesBindingsRaw'
      | 'modelId'
      | 'agentLaunchTarget'
      | 'signal'
      | 'materializationKey'
      | 'sessionDirectory'
      | 'sessionId'
      | 'vendorResumeId'
      | 'resumeReachabilityRequired'
      | 'resolveQualifiedPurposeBindingSnapshot'
      | 'activateQualifiedPurposeBindings'
    >, 'agentId'> & Readonly<{ agentId: string }>,
  ) => ReturnType<typeof resolveConnectedServiceAuthForSpawn>;
  resolveDaemonSpawnHooks?: (
    agentId: string,
  ) => Promise<DaemonSpawnHooks | null>;
  connectedAccountRequestAuthRegistry?: Pick<
    ConnectedAccountRequestAuthSubjectRegistry,
    'activate' | 'retire'
  >;
  resolveConnectedAccountRequestAuthHttpPort?: () => number;
  connectedServicesMaterializationBaseDir?: string;
}>;

function copyStringEnvironmentValues(
  source: Readonly<Record<string, unknown>>,
): Readonly<Record<string, string>> {
  return Object.freeze(Object.fromEntries(
    Object.entries(source).filter((entry): entry is [string, string] => (
      typeof entry[1] === 'string'
    )),
  ));
}

/** What this launch may read from the daemon's own environment: everything only when it is the Machine owner's. */
function readForegroundHostEnvironment(input: Readonly<{
  request: Pick<ForegroundAgentRuntimeAdmissionOwnerRequestV1, 'agentId'>;
  dependencies: Pick<PrepareForegroundAgentRuntimeAdmissionDependencies, 'requesterSessionBootstrap'>;
  registry: Pick<ResolvedExecutablePluginRuntimeRegistry, 'contributes'>;
}>): NodeJS.ProcessEnv {
  if (allowsNativeAccountCredentials(input.dependencies)) return process.env;
  const { agentId } = input.request;
  return withoutWithheldHostEnvironment(process.env, resolveAgentCliOverrideEnvKey(
    input.registry.contributes.agentDefinitionsById.get(agentId)?.runtimeSpec?.id ?? agentId));
}

function mergeForegroundAdmissionEnvironment(input: Readonly<{
  profile: Readonly<Record<string, string>>;
  connectedService: Readonly<Record<string, string>>;
  provider: Readonly<Record<string, string>>;
  connectedServiceUnset: readonly string[];
  providerUnset: readonly string[];
}>): Readonly<{
  environment: Readonly<Record<string, string>>;
  unsetEnvironmentVariableNames: readonly string[];
}> {
  const environment: Record<string, string> = Object.assign(
    Object.create(null),
    copyStringEnvironmentValues(input.profile),
  );
  const unsetByIdentity = new Map<string, string>();
  const applyUnset = (name: string) => {
    const identity = name.toLowerCase();
    for (const existingName of Object.keys(environment)) {
      if (existingName.toLowerCase() === identity) delete environment[existingName];
    }
    unsetByIdentity.set(identity, name);
  };
  const applyValue = (name: string, value: string) => {
    const identity = name.toLowerCase();
    for (const existingName of Object.keys(environment)) {
      if (existingName.toLowerCase() === identity) delete environment[existingName];
    }
    unsetByIdentity.delete(identity);
    environment[name] = value;
  };
  for (const name of input.connectedServiceUnset) applyUnset(name);
  for (const [name, value] of Object.entries(copyStringEnvironmentValues(input.connectedService))) {
    applyValue(name, value);
  }
  for (const [name, value] of Object.entries(copyStringEnvironmentValues(input.provider))) {
    applyValue(name, value);
  }
  for (const name of input.providerUnset) applyUnset(name);
  return Object.freeze({
    environment: Object.freeze(environment),
    unsetEnvironmentVariableNames: Object.freeze([
      ...unsetByIdentity.values(),
    ]),
  });
}

export async function resolveForegroundFinalPluginPrerequisites(params: Readonly<{
  agentIsolation?: import('../agentIsolation/agentIsolationLaunchPolicy').HostAgentIsolationLaunchContext;
  memberAgentCliLaunch?: Parameters<typeof resolveSpawnChildEnvironment>[0]['memberAgentCliLaunch'];
  admittedAgentCliLaunchSpec?: AgentCliLaunchSpec;
  providerBindingContext?: Parameters<typeof resolveSpawnChildEnvironment>[0]['providerBindingContext'];
  happyHomeDir: string;
  pluginRuntimeRegistry: ResolvedExecutablePluginRuntimeRegistry;
  resolvedAgentId: string;
  directory: string;
  backendTarget: ForegroundAgentRuntimeAdmissionOwnerRequestV1['backendTarget'];
  environment: Readonly<Record<string, string>>;
  readsSignInAtStart?: boolean;
  processEnv: NodeJS.ProcessEnv;
}>): Promise<Awaited<ReturnType<typeof resolveSpawnChildEnvironment>>> {
  return await resolveSpawnChildEnvironment({
    agentIsolation: params.agentIsolation,
    memberAgentCliLaunch: params.memberAgentCliLaunch,
    ...(params.admittedAgentCliLaunchSpec
      ? { admittedAgentCliLaunch: { ok: true, launchSpec: params.admittedAgentCliLaunchSpec } }
      : {}),
    providerBindingContext: params.providerBindingContext,
    happyHomeDir: params.happyHomeDir,
    pluginRuntimeRegistry: params.pluginRuntimeRegistry,
    resolvedAgentId: params.resolvedAgentId,
    options: {
      directory: params.directory,
      backendTarget: params.backendTarget,
    },
    profileEnvironmentVariables: { ...params.environment },
    readsSignInAtStart: params.readsSignInAtStart,
    daemonSpawnHooks: null,
    processEnv: params.processEnv,
    logDebug: (message) => logger.debug(message),
    logInfo: (message) => logger.info(message),
    logWarn: (message) => logger.warn(message),
    connectedServiceAuth: null,
    providerBindingPrerequisitesOnly: true,
  });
}

function hasCompleteConnectedServiceProjection(
  connectedServices: NonNullable<
    ForegroundAgentRuntimeAdmissionOwnerRequestV1['connectedServices']
  >,
  snapshot: AgentSpawnQualifiedPurposeBindingSnapshot,
): boolean {
  const projectedConnectedServiceIds = new Set<string>(
    snapshot.bindings.flatMap((binding) => {
      const service = binding.target.kind === 'account'
        ? binding.target.account.service
        : binding.target.service;
      return [buildQualifiedPluginContributionKey(service)];
    }),
  );
  return Object.entries(connectedServices.bindingsByServiceId).every(
    ([serviceId, binding]) =>
      binding.source !== 'connected'
      || projectedConnectedServiceIds.has(serviceId),
  );
}

function hasExactQualifiedPurposeSnapshot(
  snapshot: ConnectedAccountSessionPurposeBindingSnapshot,
  authorizedPurposes: readonly ConnectedAccountPurposeAuthorizationScope[],
): boolean {
  const scopesByPurposeKey = new Map(
    authorizedPurposes.map((scope) => [
      qualifiedPurposeKey(scope.purpose),
      scope,
    ]),
  );
  if (scopesByPurposeKey.size !== authorizedPurposes.length) return false;
  const snapshotPurposeKeys = new Set<string>();
  for (const purpose of snapshot.purposes) {
    const key = qualifiedPurposeKey(purpose);
    if (!scopesByPurposeKey.has(key) || snapshotPurposeKeys.has(key)) {
      return false;
    }
    snapshotPurposeKeys.add(key);
  }
  if (snapshotPurposeKeys.size !== scopesByPurposeKey.size) return false;
  const boundPurposeKeys = new Set<string>();
  for (const binding of snapshot.bindings) {
    const key = qualifiedPurposeKey(binding.purpose);
    const scope = scopesByPurposeKey.get(key);
    const service = binding.target.kind === 'account'
      ? binding.target.account.service
      : binding.target.service;
    if (
      !scope
      || !snapshotPurposeKeys.has(key)
      || boundPurposeKeys.has(key)
      || !scope.serviceRefs.some((candidate) => (
        candidate.pluginId === service.pluginId
        && candidate.localId === service.localId
      ))
    ) {
      return false;
    }
    boundPurposeKeys.add(key);
  }
  return true;
}

async function prepareForegroundProviderLaunch(input: Readonly<{
  request: ForegroundAgentRuntimeAdmissionOwnerRequestV1;
  dependencies: PrepareForegroundAgentRuntimeAdmissionDependencies;
  lease: Awaited<ReturnType<
    typeof acquireAuthoritativePluginRuntimeRegistryLease
  >>;
}>): Promise<DirectProviderLaunchResult<Readonly<{ ok: false; error: ProviderErrorV1 | SessionSpawnLaunchErrorV1 }>> | null> {
  const { request, lease, dependencies } = input;
  if ((!request.selection || readSessionModelSelectionProviderConnectionId(request.selection) === null)
    && !(request.selection?.v === 2 && request.selection.ref.source === 'connected_account')
    && !request.previousBinding && !request.connectedServices) return null;
  const requester = dependencies.requesterSessionBootstrap;
  const featureEnabled = async () => (
    await resolveCliFeatureDecisionForServer({
      featureId: 'providers',
      env: process.env,
      serverUrl: requester?.serverHttpBaseUrl ?? resolveServerHttpBaseUrl(),
    })
  ).decision.state === 'enabled';
  return await prepareDirectProviderLaunch<Readonly<{ ok: false; error: ProviderErrorV1 | SessionSpawnLaunchErrorV1 }>>({
    signal: dependencies.signal,
    selection: request.selection ?? undefined,
    backendTarget: request.backendTarget,
    machineId: request.machineId,
    agentId: request.agentId,
    scope: { kind: 'session', sessionId: request.sessionId },
    previousBinding: request.previousBinding ?? null,
    connectedServices: request.connectedServices ?? null,
    featureEnabled,
    managedPurposeContext: { lease, signal: dependencies.signal, readModelProjection: dependencies.readModelProjection,
      happyHomeDir: requester ? dependencies.connectedServicesMaterializationBaseDir! : configuration.happyHomeDir,
      resolveManagedPurposeBindingIntentSelection: dependencies.resolveManagedPurposeBindingIntentSelection,
      accountAuthority: dependencies.managedProviderAccountAuthority,
      purposeBindings: dependencies.activatePurposeBindings ? { activatePurposeBindings: dependencies.activatePurposeBindings } : undefined,
      connectedAccountRequestAuth: dependencies.connectedAccountRequestAuth,
      observeConnectedAccountSourceModels: dependencies.observeConnectedAccountSourceModels },
  }, {
    deferManagedEndpointToSessionRunner: true,
    resolvePrerequisites: async (providerBindingContext) => {
      const result = await resolveSpawnChildEnvironment({
        agentIsolation: dependencies.agentIsolation,
        happyHomeDir: configuration.happyHomeDir,
        pluginRuntimeRegistry: lease.registry,
        resolvedAgentId: request.agentId,
        options: {
          directory: request.directory,
          backendTarget: request.backendTarget,
        },
        profileEnvironmentVariables: {},
        daemonSpawnHooks: null,
        processEnv: readForegroundHostEnvironment({ request, dependencies, registry: lease.registry }),
        logDebug: (message) => logger.debug(message),
        logInfo: (message) => logger.info(message),
        logWarn: (message) => logger.warn(message),
        connectedServiceAuth: null,
        providerBindingContext: {
          v: 1,
          ...providerBindingContext,
        },
        providerBindingPrerequisitesOnly: true,
      });
      return result.ok
        ? {
            ok: true as const,
            cleanupOnFailure: result.cleanupOnFailure,
            cleanupOnExit: result.cleanupOnExit,
          }
        : {
            ok: false as const,
            error: projectChildEnvironmentLaunchError(result),
            cleanupOnFailure: result.cleanupOnFailure,
            cleanupOnExit: result.cleanupOnExit,
          };
    },
    createAuthorizationAttempt: async ({
      selection,
      machineId,
      agentTargetKey,
      agentId,
    }) => createRuntimeProviderSpawnAuthorizationAttempt({
      signal: dependencies.signal,
      selection,
      machineId,
      agentTargetKey,
      agentId,
      lease,
      getAccountSettingsSnapshot: () => readForegroundAccountSnapshot(dependencies),
      ...(dependencies.readModelProjection ? { readModelProjection: dependencies.readModelProjection } : {}),
      ...(requester ? { savedSecretOperationContext: requester.savedSecretOperationContext } : {}),
      ...(dependencies.resolveManagedPurposeBindingIntent
        ? { resolveManagedPurposeBindingIntent: dependencies.resolveManagedPurposeBindingIntent } : {}),
      runtimeStateStore: createProviderRuntimeStateStore({
        happyHomeDir: requester ? dependencies.connectedServicesMaterializationBaseDir! : configuration.happyHomeDir,
        machineId,
      }),
      materializationBaseDir: join(
        requester ? dependencies.connectedServicesMaterializationBaseDir! : configuration.happyHomeDir,
        'providers',
        'materialized',
      ),
      sessionId: request.sessionId,
    }),
  });
}

export async function prepareForegroundAgentRuntimeAdmission(
  input: ForegroundAgentRuntimeAdmissionOwnerRequestV1,
  dependencies: PrepareForegroundAgentRuntimeAdmissionDependencies = {},
): Promise<
  | Readonly<{ ok: true; prepared: PreparedForegroundAgentRuntimeAdmission }>
  | Extract<ForegroundAgentRuntimeAdmissionResponseV1, { ok: false }>
> {
  let request = input;
  const requester = dependencies.requesterSessionBootstrap;
  if (dependencies.requesterSessionRuntimeContext && dependencies.requesterSessionRuntimeContext.bootstrap !== requester) {
    return refusal(createProviderErrorV1('provider_authorization_changed', { machineId: request.machineId }));
  }
  if (!request.existingSessionId && !request.vendorResumeId && dependencies.readMachineMetadataSnapshot) {
    // The first command after sign-in can arrive before this Machine is connected. A Session birth has
    // room to wait for that; the short control deadline of another start does not.
    const snapshot = await readSettledMachineIsolationPolicy({
      read: dependencies.readMachineMetadataSnapshot,
      isUnread: read => read.status !== 'ready',
      ...(request.sessionBirth ? { awaitReadable: dependencies.agentIsolation?.awaitReadable } : {}),
      signal: dependencies.signal,
    });
    if (snapshot.status !== 'ready') {
      return refuseUnreadMachineIsolationPolicy(
        'Machine isolation policy is unavailable. Wait for the Machine to reconnect and try again. If it still fails, ask the Machine manager to check the daemon.',
      );
    }
    const { readMachineIsolationPolicyV1 } = await import('@happier-dev/protocol/machines/machineIsolationV1');
    try {
      const policy = readMachineIsolationPolicyV1(snapshot.metadata);
      if (request.nativeFork && policy?.workKinds.sessions.kind === 'sandbox') return { ok: false,
        error: { kind: 'launch_error', code: 'target_unavailable', message: 'Native forks cannot relocate into a Machine sandbox.' } };
      if (policy && !request.nativeFork) return { ok: false,
        error: { kind: 'launch_error', code: 'target_unavailable', message: 'This Machine starts new Sessions through its daemon.' },
        sessionSpawnRequired: { machineId: request.machineId } };
    } catch {
      return refuseUnreadMachineIsolationPolicy(
        'Machine isolation policy is unreadable. Ask the Machine manager to check its isolation settings.',
      );
    }
  }
  const readAccountSettingsSnapshot = () => readForegroundAccountSnapshot(dependencies);
  const withAccountHome = <T>(operation: () => Promise<T>): Promise<T> => requester
    ? runWithServerHttpBaseUrl(requester.serverHttpBaseUrl, operation) : operation();
  // Held requester custody is local. The dependency is the launch's Account
  // admission: spent at entry and when the canonical Session binds, not per step.
  const isRequesterCustodyCurrent = async (): Promise<boolean> => {
    try {
      return !requester || (readAccountSettingsSnapshot() !== null
        && requester.getBoundSessionId() === (request.existingSessionId ?? request.sessionId)
        && requester.attribution.machineId === request.machineId
        && await requester.savedSecretOperationContext.isCurrent());
    } catch { return false; }
  };
  const isSessionAccountCurrent = async (canonicalSessionId?: string): Promise<boolean> => {
    try {
      return await isRequesterCustodyCurrent()
        && (!dependencies.isSessionAccountCurrent || await dependencies.isSessionAccountCurrent(canonicalSessionId));
    } catch { return false; }
  };
  const assertSessionAccountCurrent = async (canonicalSessionId?: string) => {
    if (!await isSessionAccountCurrent(canonicalSessionId)) throw new ForegroundSessionAccountAdmissionError('requester_session_not_current');
  };
  if (!await isSessionAccountCurrent()) {
    return refusal(createProviderErrorV1('provider_authorization_changed', { machineId: request.machineId }));
  }
  let launchProfileArtifacts: ReadonlyMap<string, ArtifactSharingResourceV1> | undefined;
  const profileCredentials = request.profileId ? (requester ? requester.credentials : await readStoredCredentials()) : null;
  if (request.profileId) {
    const credentials = profileCredentials;
    if (credentials && await withAccountHome(async () => resolveAccountSettingsScopeKey(credentials)) === request.accountSettingsScopeKey) {
      // A cold requester bootstrap has Settings, not a demanded Profile catalog.
      // Hydrate through its existing private Account owner before exact selection.
      if (requester && !readAccountSettingsSnapshot()?.profileCatalog) {
        const { reobserveActiveProfileCatalog } = await import('@/settings/profiles/hydrateProfileCatalog');
        await reobserveActiveProfileCatalog({ credentials, operationContext: requester.savedSecretOperationContext });
      }
      const accountSnapshot = readAccountSettingsSnapshot();
      if (!accountSnapshot?.profileCatalog || accountSnapshot.profileCatalog.status === 'ready') {
        launchProfileArtifacts = await withAccountHome(() => loadAccountLaunchProfileArtifacts(readProfileSettingsFromAccountSnapshot(accountSnapshot), credentials, undefined, accountSnapshot?.profileCatalog));
      }
    }
  }
  const initialExactProfileSnapshot = readExactForegroundProfileSnapshot(request, launchProfileArtifacts, readAccountSettingsSnapshot);
  if (request.profileId && !initialExactProfileSnapshot) {
    return refusal(unsupportedForegroundRuntime(
      'foreground.profile_selection',
      {
        machineId: request.machineId,
        sourceProfileId: request.profileId,
      },
    ));
  }
  const retainedRecipe = (request.existingSessionId
    ? readSessionCreationCorrespondence(dependencies.readExistingSessionMetadata?.())
    : request.sessionBirth?.sessionCreationCorrespondence)?.recipe;
  let admittedPreset: AdmittedPresetSecretBindingsV1 | undefined;
  if (initialExactProfileSnapshot) {
    const expectedScopeKey = initialExactProfileSnapshot.scopeKey;
    try {
      admittedPreset = (retainedRecipe?.profileId === request.profileId
        ? retainedRecipe?.admittedPresetSecretBindingsV1 : undefined) ?? captureLaunchProfileSecretBindings({
        profile: initialExactProfileSnapshot.profile,
        accountSettings: initialExactProfileSnapshot.settingsSnapshot.settings,
        secretReferenceOverlay: request.secretReferenceOverlay,
      });
    } catch (error) {
      if (!(error instanceof LaunchSecretReferenceOverlayError)) throw error;
      return refusal(createLaunchSecretReferenceOverlayProviderErrorV1(
        error.reason,
        { machineId: request.machineId, sourceProfileId: request.profileId },
      ));
    }
    try {
      await (
        dependencies.refreshSavedSecretCatalogForOperation
        ?? refreshSavedSecretCatalogForOperation
      )({
        expectedScopeKey,
        references: Object.values(admittedPreset.bindings),
        ...(requester ? { operationContext: requester.savedSecretOperationContext } : {}),
      });
    } catch (error) {
      return refusal(createLaunchSecretReferenceOverlayProviderErrorV1(
        error instanceof SavedSecretOperationAdmissionError ? error : 'reference_unavailable',
        { machineId: request.machineId, sourceProfileId: request.profileId },
      ));
    }
  }
  let lease: PluginRuntimeRegistryLease;
  try {
    lease = await acquireAuthoritativePluginRuntimeRegistryLease({
      happyHomeDir: configuration.happyHomeDir,
    });
  } catch (error) {
    if (!(error instanceof PluginDaemonRuntimeUnavailableError)) throw error;
    return refusal({ kind: 'launch_error', code: error.code, message: error.message });
  }
  let transferred = false;
  let cleanupPromise: Promise<void> | null = null;
  let providerCleanup: (() => void | Promise<void>) | null = null;
  let transferProviderLaunchMaterializationCleanupOwnership:
    (() => void) | null = null;
  let profileRedactionCleanup: (() => void) | null = null;
  let tokenCleanup: (() => Promise<void>) | null = null;
  let publishedAuthority: Readonly<{
    path: string;
    capabilityDigest: string;
  }> | null = null;
  let sessionPurposeBindingLease:
    ConnectedAccountSessionPurposeBindingLease | null = null;
  let connectedAccountLaunchCurrent = true;
  let connectedAccountLaunchCommitted = false;
  const connectedServiceLaunchScope = createProviderLaunchResourceScope({
    onCleanupError: (message) => {
      logger.warn(
        '[foreground admission] Connected-service cleanup failed',
        { error: message },
      );
    },
  });
  let connectedServiceCleanupOnExit: ProviderLaunchCleanup | null = null;
  let connectedServiceEnvironment: Readonly<Record<string, string>> =
    Object.freeze({});
  let connectedServiceUnsetEnvironmentVariableNames: readonly string[] =
    Object.freeze([]);
  let requestAuthMaterializedRoot: string | null = null;
  let connectedServiceRedactionLease:
    ReturnType<typeof createProviderRedactionLease> | null = null;
  let runnerManagedDependencyRetentionReservation:
    Awaited<ReturnType<NonNullable<
      typeof lease.registry.reserveManagedDependencyRetention
    >>> | null = null;
  const cleanup = async () => {
    if (cleanupPromise) return await cleanupPromise;
    cleanupPromise = (async () => {
      let firstError: unknown = null;
      for (const release of [
        providerCleanup,
        profileRedactionCleanup,
        connectedServiceCleanupOnExit
          ?? (() => connectedServiceLaunchScope.release()),
        sessionPurposeBindingLease
          ? () => {
              sessionPurposeBindingLease?.dispose();
              sessionPurposeBindingLease = null;
            }
          : null,
        runnerManagedDependencyRetentionReservation
          ? () => {
              runnerManagedDependencyRetentionReservation
                ?.release();
              runnerManagedDependencyRetentionReservation =
                null;
            }
          : null,
        publishedAuthority
          ? async () => {
              await removeAgentRuntimeDaemonServiceAuthorityIfOwned({
                happyHomeDir: configuration.happyHomeDir,
                publicReleaseRing: configuration.publicReleaseRing,
                path: publishedAuthority!.path,
                capabilityDigest:
                  publishedAuthority!.capabilityDigest,
              });
            }
          : null,
        tokenCleanup,
        lease.release,
      ]) {
        if (!release) continue;
        try {
          await release();
        } catch (error) {
          firstError ??= error;
        }
      }
      if (firstError) throw firstError;
    })();
    await cleanupPromise;
  };

  try {
    // Refuse an unavailable Project namespace before Provider materialization
    // or Agent activation. Native setup consumes the actual child tuple later.
    const projectCredentials = requester ? requester.credentials : await readStoredCredentials();
    if (projectCredentials) {
      const project = await preflightProjectAgentLaunch({
        cwd: request.directory,
        machineId: request.machineId,
        serverId: requester?.attribution.serverId ?? configuration.activeServerId,
        serverHttpBaseUrl: requester?.serverHttpBaseUrl ?? resolveServerHttpBaseUrl(),
        account: {
          credentials: projectCredentials,
          assertCurrentAuthority: async () => {
            if (!await isRequesterCustodyCurrent()) throw new ForegroundSessionAccountAdmissionError('requester_session_not_current');
          },
          ...(requester ? { sessionCustody: {
            serverId: requester.attribution.serverId,
            accountId: requester.attribution.accountId,
            serverHttpBaseUrl: requester.serverHttpBaseUrl,
            isCurrent: isRequesterCustodyCurrent,
          } } : {}),
        },
      });
      if (project.kind === 'refused') {
        return { ok: false, error: { code: 'project_agent_launch_refused', reason: project.code } };
      }
    }
    const selectedAgent = lease.registry.contributes.agentDefinitionsById.get(request.agentId);
    if (request.agentTarget && (!selectedAgent?.identity
      || selectedAgent.identity.pluginId !== request.agentTarget.identity.pluginId
      || selectedAgent.identity.localId !== request.agentTarget.identity.localId)
      || request.runtimeDescriptorV1 && (!selectedAgent?.identity
        || !agentRoutingIdAddressesContributionIdentityV1(request.runtimeDescriptorV1.agentId, selectedAgent.identity))) {
      return refusal(unsupportedForegroundRuntime('foreground.agent_identity', { machineId: request.machineId }));
    }
    const profile = initialExactProfileSnapshot?.profile;
    const fresh = !request.sessionBirth?.sessionCreationCorrespondence
      && !request.existingSessionId && !request.vendorResumeId && !request.nativeFork;
    const preset = fresh && profile ? projectSessionStartPresetV1(profile) : undefined;
    const startsAs = preset?.startsAs;
    if (startsAs?.kind === 'crew') return {
      ok: false, error: { kind: 'launch_error', code: 'target_unavailable', message: 'A Crew starts through the daemon Session Action.' },
      sessionSpawnRequired: { machineId: request.machineId },
    };
    const roleId = startsAs?.kind === 'role' ? startsAs.roleId : undefined;
    let role;
    if (roleId && initialExactProfileSnapshot) {
      const { scopeKey, settingsSnapshot } = initialExactProfileSnapshot;
      if (!profileCredentials) {
        return refusal({ kind: 'launch_error', code: 'role_source_incomplete', message: 'Preset Role is unavailable' });
      }
      const sources = await readAccountStartRoleSources({ roleId, credentials: profileCredentials, scopeKey,
        rawSettings: settingsSnapshot.rawSettings, operationContext: requester?.savedSecretOperationContext,
        serverUrl: requester?.serverHttpBaseUrl ?? resolveServerHttpBaseUrl(), signal: dependencies.signal });
      if (!sources.ok) return refusal({ kind: 'launch_error', code: sources.reason, message: 'Preset Role is unavailable' });
      const opened = resolveRoleSelectionV1({ roleId, ...sources });
      if (!opened.ok) return refusal({ kind: 'launch_error', code: opened.refusal.code, message: 'Preset Role is unavailable' });
      const kindRefusal = readRoleStartKindRefusalV1(opened.selection, 'session');
      if (kindRefusal) return refusal({ kind: 'launch_error', code: kindRefusal.code, message: 'Preset Role cannot start a Session' });
      role = opened;
    }
    const target = request.agentTarget ?? (selectedAgent?.identity ? { kind: 'agent' as const, identity: selectedAgent.identity } : undefined);
    const routing = target ? { target, key: resolveBackendTargetKeyV2(target) } : undefined;
    const choices = preset?.connectedAccounts;
    const overrides = { connectedServices: request.connectedServices, teamCredentialBindings: request.sessionBirth?.teamCredentialBindings };
    const preparedStart = preset && routing ? prepareSessionStartV1({
      // The foreground command already selected the native executable.
      composer: { target: routing, modelSelection: request.selection,
        permissionMode: parseAgentPermissionIntentV1Alias(request.permissionMode ?? '') ?? undefined },
      preset, role, managed: {}, account: {}, connectedServiceOverrides: overrides,
      useSetupConnectedServices: choices !== undefined,
      routingFor: key => readBackendTargetKeyV2(key) === routing.key ? routing : undefined,
    }) : undefined;
    if (preparedStart?.ok === false) {
      return refusal({ kind: 'launch_error', code: preparedStart.refusal.code, message: 'Preset cannot start a Session' });
    }
    let facts;
    if (choices !== undefined && preparedStart?.ok) {
      if (!projectCredentials) return refusal({ kind: 'launch_error', code: 'connected_services_default_unavailable', message: 'Account unavailable' });
      try {
        facts = await readSessionStartConnectedServiceFacts({ choices, overrides, agentId: request.agentId,
          credentials: projectCredentials, operationContext: requester?.savedSecretOperationContext,
          purposeCatalog: initialExactProfileSnapshot?.settingsSnapshot.connectedPurposeCatalog,
          context: { surface: 'cli', signal: dependencies.signal }, executionMachineId: request.machineId,
          serverId: requester?.attribution.serverId ?? configuration.activeServerId,
          serverHttpBaseUrl: requester?.serverHttpBaseUrl ?? resolveServerHttpBaseUrl() });
      } catch (error) {
        const failed = parseActionExecuteFailure(error);
        if (!failed) throw error;
        return refusal({ kind: 'launch_error', code: failed.errorCode, message: failed.error,
          ...(failed.failureCause ? { failureCause: { phase: 'authentication', failureReason: 'unknown', actionCause: failed.failureCause } } : {}) });
      }
    }
    const start = preparedStart?.complete({ setupConnectedServiceFacts: facts });
    if (start?.ok === false) return refusal({ kind: 'launch_error', code: start.refusal.code, message: 'Preset cannot start a Session' });
    if (start?.ok) request = { ...request,
      selection: start.fields.modelSelection,
      connectedServices: start.connected.bindings ?? request.connectedServices,
    };
    if (requester && (request.selection || request.previousBinding)
      && (!dependencies.subscribeAccountSettingsSnapshot || !dependencies.connectedServicesMaterializationBaseDir)) {
      return refusal(createProviderErrorV1('provider_authorization_changed', { machineId: request.machineId }));
    }
    // Bind the selected Account row through the same launch owner as daemon
    // and direct Session execution before creating foreground bootstrap files.
    // Its one admission (after Machine policy) serves the bootstrap, the claim and the runner's Open.
    const configuredAcp = selectedAgent?.identity ? await resolveAccountConfiguredAcpLaunchForAgent({
      identity: selectedAgent.identity,
      agentTarget: request.agentTarget,
      startupRuntimeDescriptorV1: request.runtimeDescriptorV1,
      savedSecretOperationContext: requester?.savedSecretOperationContext,
    }) : null;
    const foregroundPreparedIdentity = await dependencies.prepareAgentIsolationMember?.({
      requesterWorkAttributionV1: dependencies.requesterSessionRuntimeContext?.bootstrap.attribution
        ?? dependencies.requesterSessionBootstrap?.attribution,
      signal: dependencies.signal,
    });
    const foregroundMemberIdentity = foregroundPreparedIdentity?.kind === 'member' ? foregroundPreparedIdentity.identity : undefined;
    if (foregroundMemberIdentity && !request.runtimeDescriptorV1) {
      const error = unsupportedForegroundRuntime('foreground.member_runtime_descriptor', { machineId: request.machineId });
      if (!request.existingSessionId && !request.vendorResumeId && !request.nativeFork) {
        // The Session spawn owner can admit and launch the child under the selected member identity.
        return { ok: false, error, sessionSpawnRequired: { machineId: request.machineId } };
      }
      return refusal(error);
    }
    const requestedPermissionMode = start?.ok ? start.fields.permissionMode
      : request.permissionMode ?? (profile && request.vendorResumeId && !request.nativeFork && !request.sessionBirth?.sessionCreationCorrespondence
        ? resolveProfilePermissionModeSeed(profile, request.backendTarget) ?? undefined : undefined);
    const organizationAdmission = admitOrganizationPolicyLaunch({
      policy: dependencies.organizationPolicy ?? configuration.organizationPolicy,
      agentId: selectedAgent?.id ?? null,
      sessionModeDescriptor: selectedAgent ? selectedAgent.richDefinition?.definition.sessionModeDescriptor ?? null : undefined,
      backendTarget: request.backendTarget,
      permissionMode: requestedPermissionMode,
      permissionModeUpdatedAt: request.permissionModeUpdatedAt,
      readExistingSessionMetadata: request.existingSessionId ? () => dependencies.readExistingSessionMetadata?.() ?? null : undefined,
      accountSettings: readAccountSettingsSnapshot()?.settings,
    });
    if (!organizationAdmission.ok) return refusal(organizationAdmission.error);
    const permissionMode = organizationAdmission.permissionMode ?? requestedPermissionMode;
    const permissionModeUpdatedAt = organizationAdmission.permissionModeUpdatedAt
      ?? (requestedPermissionMode === undefined ? undefined : request.permissionModeUpdatedAt);
    // Admitting can install a managed ACP and read Saved Secrets, so it waits until Machine policy has said yes.
    const admittedConfiguredAcp = configuredAcp ? await configuredAcp.admitLaunch({ cwd: request.directory }) : undefined;
    // A protected requester's runner can't open its Account ACP definition: it composes this one.
    const requesterConfiguredAcp = requester ? admittedConfiguredAcp : undefined;
    // The facts travel in the bootstrap launch, so a request that names its definition only by target uses the
    // admitted launch's own descriptor. Without them the runner would select from the installed Account.
    const launchRuntimeDescriptorV1 = request.runtimeDescriptorV1
      ?? (requesterConfiguredAcp ? configuredAcp?.runtimeDescriptorV1 : undefined);
    // Machine admission precedes Provider IO. Provider refusals still settle
    // before Agent activation or runner bootstrap material is written.
    const providerLaunch = await prepareForegroundProviderLaunch({ request, lease, dependencies });
    if (providerLaunch && !providerLaunch.ok) {
      return refusal('poolRefusal' in providerLaunch && providerLaunch.poolRefusal
        ? projectConnectedAccountPoolSpawnRefusal(providerLaunch.poolRefusal).errorDetail
        : providerLaunch.error);
    }
    const activeProviderLaunch = providerLaunch?.ok && providerLaunch.kind !== 'native' ? providerLaunch : null;
    if (activeProviderLaunch) {
      providerCleanup = activeProviderLaunch.cleanupOnExit;
      if (activeProviderLaunch.kind === 'provider') transferProviderLaunchMaterializationCleanupOwnership =
        activeProviderLaunch.transferLaunchMaterializationCleanupOwnership;
    }
    const foregroundNativeIdentity = foregroundPreparedIdentity?.identity;
    const agentLaunchTarget = foregroundNativeIdentity ? {
      ...(foregroundMemberIdentity ? { memberIdentity: foregroundMemberIdentity } : {}),
      runtimeHome: resolveConnectedServiceMaterializedRootDir({ baseDir: foregroundNativeIdentity.home,
        agentId: request.agentId, materializationKey: resolveSessionMaterializationKey(
          readConnectedServiceMaterializationIdentityFromMetadata(dependencies.readExistingSessionMetadata?.()), request.sessionId,
        ) }),
    } : undefined;
    let agentLaunchMaterials: AgentLaunchMaterialization | undefined = agentLaunchTarget ? Object.freeze({
      ...agentLaunchTarget, environment: Object.freeze({}), selectedMaterials: Object.freeze([]),
    }) : undefined;
    const bridge = await prepareForegroundAgentRuntimeBootstrapForLease({
      target: request.backendTarget,
      lease,
      requesterCatalogs: createRequesterLaunchCatalogDemand(requester, request.machineId,
        request.existingSessionId ? dependencies.readExistingSessionMetadata?.() : undefined,
        start?.ok ? start.fields.capabilitySelection ?? undefined : undefined),
      ...(launchRuntimeDescriptorV1 ? { launch: { runtimeDescriptorV1: launchRuntimeDescriptorV1,
        ...projectAgentIsolationSessionBootstrap(dependencies.agentIsolation, agentLaunchMaterials),
        ...(requesterConfiguredAcp ? { configuredAcp: requesterConfiguredAcp.facts } : {}),
      } } : {}),
    });
    const registration = lease.registry.agentRuntimesByAgentId.get(
      request.agentId,
    );
    // The registry is keyed by the canonical host routing id, and the
    // descriptor must carry exactly that id — no corridor-local respelling.
    const expectedDescriptorAgentId = registration?.agentId ?? null;
    if (
      !bridge
      || bridge.authorization.descriptor.agentId
        !== expectedDescriptorAgentId
      || bridge.authorization.descriptor.backendId
        !== request.backendTarget.backendId
    ) {
      return refusal(unsupportedForegroundRuntime(
        'foreground.runtime_bridge',
        request.selection
          ? {
              connectionId:
                readSessionModelSelectionProviderConnectionId(request.selection) ?? undefined,
              machineId: request.machineId,
            }
          : { machineId: request.machineId },
      ));
    }
    tokenCleanup = bridge.cleanupBootstrapFiles;
    if (
      !registration?.hasPrimaryRuntime
      || registration.pluginId !== bridge.authorization.descriptor.pluginId
      || registration.occurrenceId
        !== bridge.authorization.descriptor.occurrenceId
      || !pluginSourceCustodyV1Equal(
        registration.sourceCustody,
        bridge.authorization.descriptor.sourceCustody,
      )
      || !registration.isCurrent()
    ) {
      return refusal(unsupportedForegroundRuntime(
        'foreground.runtime_registration',
        { machineId: request.machineId },
      ));
    }
    const requirements = readLeasedAgentProviderRequirements({
      lease,
      agentId: request.agentId,
    });
    const providerEnvironment: Readonly<Record<string, string>> =
      activeProviderLaunch && activeProviderLaunch.kind !== 'runnerManaged'
        ? Object.freeze({
            ...activeProviderLaunch.environment,
            [HAPPIER_PROVIDER_BINDING_LAUNCH_MATERIALIZATION_V1_ENV_KEY]:
              activeProviderLaunch.kind === 'managedPurpose'
                ? serializeProviderBindingLaunchHandoffForEnv({ v: 1,
                    materialization: activeProviderLaunch.launchMaterialization,
                    providerBinding: activeProviderLaunch.providerBinding, selection: activeProviderLaunch.selection,
                    connectedAccountBinding: activeProviderLaunch.connectedAccountBinding })
                : serializeProviderBindingLaunchHandoffForEnv(
                    activeProviderLaunch.launchMaterialization, activeProviderLaunch.bindingMetadata),
          })
        : Object.freeze({});
    const providerUnsetEnvironmentVariableNames =
      activeProviderLaunch?.unsetEnvKeys ?? Object.freeze([]);
    const hostEnvironment = readForegroundHostEnvironment({ request, dependencies, registry: lease.registry });
    const effectiveConnectedServices =
      activeProviderLaunch
        ? activeProviderLaunch.connectedServices
        : request.connectedServices ?? null;
    let materializedConnectedServices = effectiveConnectedServices;
    let materializedSessionConnectedAccounts: readonly AgentSessionConnectedAccountSelection[] = [];
    let materializedStateObservationBinding: ConnectedServiceMaterializedStateObservationBinding | undefined;
    const connectedServiceCatalogEntry = lease.registry.acquireAgentCatalogEntry
      ? await lease.registry.acquireAgentCatalogEntry(request.agentId)
      : lease.registry.contributes.catalogEntriesById[request.agentId] ?? null;
    const legacyConnectedServiceCatalogAgent =
      isLegacyServiceKeyedCompatibilityCatalogAgent(
        connectedServiceCatalogEntry,
      );
    const externalPurposeDeclarations = !legacyConnectedServiceCatalogAgent
      ? resolveQualifiedPurposeDeclarationSnapshotForAgentSpawn({
          agentId: request.agentId,
          contributions: lease.registry.contributes,
          catalogEntry: connectedServiceCatalogEntry,
        })
      : null;
    let sessionTeamCredentialBindings: SessionTeamCredentialBindingIntentListV1 | null = null;
    let sessionPurposeBindingSnapshot: AgentSpawnQualifiedPurposeBindingSnapshot | null =
      effectiveConnectedServices
      ? resolveQualifiedPurposeBindingSnapshotForAgentSpawn({
          agentId: request.agentId,
          bindings: effectiveConnectedServices,
          contributions: lease.registry.contributes,
          catalogEntry: connectedServiceCatalogEntry,
        })
      : null;
    // A resumed Session carries its exact Account selection. Only a new launch
    // without that selection reads current defaults through the purpose owner.
    if (!effectiveConnectedServices && activeProviderLaunch?.kind !== 'managedPurpose' && externalPurposeDeclarations?.authorizedPurposes.length) {
      if (
        !dependencies.activateSessionPurposeBindings
        || !dependencies.resolveExternalAgentSessionPurposeBindingSnapshot
      ) {
        return refusal(unsupportedForegroundRuntime(
          'foreground.purpose_binding_owner',
          { machineId: request.machineId },
        ));
      }
      const externalSnapshot =
        await dependencies.resolveExternalAgentSessionPurposeBindingSnapshot({
          agentId: request.agentId,
          authorizedPurposes:
            externalPurposeDeclarations.authorizedPurposes,
          signal: registration.retirementSignal,
        });
      if (registration.retirementSignal.aborted || !registration.isCurrent()) {
        return refusal(unsupportedForegroundRuntime(
          'foreground.runtime_registration',
          { machineId: request.machineId },
        ));
      }
      if (!externalSnapshot || !hasExactQualifiedPurposeSnapshot(
        externalSnapshot, externalPurposeDeclarations.authorizedPurposes,
      )) {
        return refusal(unsupportedForegroundRuntime(
          'foreground.purpose_binding_snapshot',
          { machineId: request.machineId },
        ));
      }
      if (externalSnapshot.teamResourceSelections.length > 0) {
        if (!dependencies.resolveSessionTeamCredentialBindingIntents) {
          return refusal(unsupportedForegroundRuntime(
            'foreground.team_credential_binding_owner',
            { machineId: request.machineId },
          ));
        }
        try {
          sessionTeamCredentialBindings =
            await dependencies.resolveSessionTeamCredentialBindingIntents({
              teamResourceSelections: externalSnapshot.teamResourceSelections,
              signal: registration.retirementSignal,
            });
        } catch {
          // The durable Team default no longer resolves to a resource this
          // Home offers: refuse typed rather than launch without it.
          return refusal(createProviderErrorV1(
            'provider_binding_changed',
            { machineId: request.machineId },
          ));
        }
        if (registration.retirementSignal.aborted || !registration.isCurrent()) {
          return refusal(unsupportedForegroundRuntime(
            'foreground.runtime_registration',
            { machineId: request.machineId },
          ));
        }
      }
      sessionPurposeBindingSnapshot = Object.freeze({
        purposes: externalSnapshot.purposes,
        bindings: externalSnapshot.bindings,
        ...(externalSnapshot.directMaterialOrigins.length > 0
          ? { directMaterialOrigins: externalSnapshot.directMaterialOrigins }
          : {}),
        authorizedPurposes:
          externalPurposeDeclarations.authorizedPurposes,
        fileMaterializationPurposes:
          externalPurposeDeclarations.fileMaterializationPurposes,
        ...(externalPurposeDeclarations.requestAuthUses
          ? { requestAuthUses: externalPurposeDeclarations.requestAuthUses }
          : {}),
        ...(externalPurposeDeclarations.fileEnvironmentUses
          ? { fileEnvironmentUses: externalPurposeDeclarations.fileEnvironmentUses }
          : {}),
        ...(externalPurposeDeclarations.environmentUses
          ? { environmentUses: externalPurposeDeclarations.environmentUses }
          : {}),
        ...(externalPurposeDeclarations.environmentUnsetUses
          ? { environmentUnsetUses: externalPurposeDeclarations.environmentUnsetUses }
          : {}),
      });
    }
    if (
      effectiveConnectedServices
      && (
        !sessionPurposeBindingSnapshot
        || !hasCompleteConnectedServiceProjection(
          effectiveConnectedServices,
          sessionPurposeBindingSnapshot,
        )
        || !dependencies.activateSessionPurposeBindings
        || legacyConnectedServiceCatalogAgent && (
          !dependencies.resolveConnectedServiceAuthForSpawn
          || !dependencies.resolveDaemonSpawnHooks
        )
      )
    ) {
      return refusal(unsupportedForegroundRuntime(
        'foreground.connected_service_activation',
        { machineId: request.machineId },
      ));
    }
    const isFreshStart = !request.existingSessionId && !request.vendorResumeId;
    let connectedServiceAuth: Awaited<ReturnType<typeof resolveConnectedServiceAuthForSpawn>> = null;
    let admittedAgentCliLaunchSpec: AgentCliLaunchSpec | undefined;
    if (legacyConnectedServiceCatalogAgent && effectiveConnectedServices) {
      connectedServiceRedactionLease = createProviderRedactionLease({
        values: [],
      });
      connectedServiceLaunchScope.register(
        connectedServiceRedactionLease.close,
      );
      connectedServiceLaunchScope.setSanitizer(
        connectedServiceRedactionLease.redact,
      );
      connectedServiceAuth =
        await dependencies.resolveConnectedServiceAuthForSpawn!({
          agentId: request.agentId,
          modelId: request.selection?.ref.modelId,
          ...(agentLaunchTarget ? { agentLaunchTarget } : {}),
          signal: dependencies.signal ?? registration.retirementSignal,
          connectedServicesBindingsRaw: effectiveConnectedServices,
          materializationKey: request.sessionId,
          sessionDirectory: request.directory,
          sessionId: request.existingSessionId,
          vendorResumeId: request.vendorResumeId ?? null,
          resumeReachabilityRequired: Boolean(request.vendorResumeId),
          resolveQualifiedPurposeBindingSnapshot: (bindings) =>
            resolveQualifiedPurposeBindingSnapshotForAgentSpawn({
              agentId: request.agentId,
              bindings,
              contributions: lease.registry.contributes,
              catalogEntry: connectedServiceCatalogEntry,
            }),
          ...(dependencies.activatePurposeBindings ? {
            activateQualifiedPurposeBindings: (snapshot, selectionsByServiceId) => dependencies.activatePurposeBindings!({
              subject: {
                kind: 'operation',
                operationId: request.attemptId,
                consumer: snapshot.purposes[0]!.consumer,
                consumers: snapshot.purposes.map(purpose => purpose.consumer),
                ...(request.existingSessionId ? { sessionId: request.existingSessionId } : {}),
                isCurrent: () => true,
              },
              purposes: snapshot.purposes,
              bindings: isFreshStart
                ? bindSpawnPurposeSelections(snapshot.bindings, selectionsByServiceId)
                : snapshot.bindings,
              ...(snapshot.directMaterialOrigins ? { directMaterialOrigins: snapshot.directMaterialOrigins } : {}),
            }),
          } : {}),
        });
      if (connectedServiceAuth?.materializationPurposeLease) {
        const materializationPurposeLease = connectedServiceAuth.materializationPurposeLease;
        connectedServiceLaunchScope.register(() => materializationPurposeLease.dispose());
      }
      if (connectedServiceAuth?.agentLaunchMaterials) agentLaunchMaterials = connectedServiceAuth.agentLaunchMaterials;
      const daemonSpawnHooks =
        await dependencies.resolveDaemonSpawnHooks!(request.agentId);
      materializedStateObservationBinding = connectedServiceAuth?.materializedStateObservationBinding;
      materializedSessionConnectedAccounts = connectedServiceAuth?.sessionConnectedAccounts ?? [];
      materializedConnectedServices = connectedServiceAuth?.connectedServicesBindings
        ?? effectiveConnectedServices;
      const childEnvironment = await resolveSpawnChildEnvironment({
        memberAgentCliLaunch: createMemberAgentCliLaunchContext({ material: agentLaunchMaterials,
          managedHappierBinaryPath: selectManagedHappierBinaryPath(dependencies.agentIsolation,
              agentLaunchMaterials?.memberIdentity, dependencies.agentIsolation?.managedHappierBinaryPath), signal: dependencies.signal }),
        happyHomeDir: configuration.happyHomeDir,
        pluginRuntimeRegistry: lease.registry,
        resolvedAgentId: request.agentId,
        options: {
          directory: request.directory,
          backendTarget: request.backendTarget,
          connectedServices:
            connectedServiceAuth?.connectedServicesBindings
            ?? effectiveConnectedServices,
          ...(request.vendorResumeId
            ? {
                existingSessionId: request.sessionId,
                resume: request.vendorResumeId,
              }
            : {}),
        },
        profileEnvironmentVariables: {},
        daemonSpawnHooks,
        processEnv: hostEnvironment,
        logDebug: (message) => logger.debug(message),
        logInfo: (message) => logger.info(message),
        logWarn: (message) => logger.warn(message),
        connectedServiceAuth,
        // The claim below sees the whole start and decides.
        readsSignInAtStart: allowsNativeAccountCredentials(dependencies),
      });
      connectedServiceLaunchScope.register({
        onFailure: childEnvironment.cleanupOnFailure ?? (() => {}),
        onExit: childEnvironment.cleanupOnExit ?? (() => {}),
      });
      if (!childEnvironment.ok) {
        return {
          ok: false,
          error: {
            kind: 'launch_error',
            code: childEnvironment.errorCode,
            message: connectedServiceLaunchScope.sanitize(childEnvironment.errorMessage),
          },
        };
      }
      admittedAgentCliLaunchSpec = childEnvironment.agentCliLaunchSpec;
      connectedServiceEnvironment = Object.freeze({
        ...childEnvironment.extraEnvForChild,
      });
      connectedServiceUnsetEnvironmentVariableNames = Object.freeze([
        ...(childEnvironment.unsetEnvKeys ?? []),
      ]);
      if (
        connectedServiceAuth
        && !connectedServiceAuth.qualifiedPurposeBindingSnapshot
      ) {
        return refusal(unsupportedForegroundRuntime(
          'foreground.connected_service_purpose_snapshot',
          { machineId: request.machineId },
        ));
      }
      if (
        connectedServiceAuth?.qualifiedPurposeBindingSnapshot
      ) {
        sessionPurposeBindingSnapshot =
          connectedServiceAuth.qualifiedPurposeBindingSnapshot;
        if (!hasCompleteConnectedServiceProjection(
          connectedServiceAuth.connectedServicesBindings,
          sessionPurposeBindingSnapshot,
        )) {
          return refusal(unsupportedForegroundRuntime(
            'foreground.connected_service_projection',
            { machineId: request.machineId },
          ));
        }
      }
      if (connectedServiceAuth?.requestAuthPurposeBindings?.length) {
        if (
          !sessionPurposeBindingSnapshot?.requestAuthUses?.length
          || !connectedServiceAuth.requestAuthMaterializedRoot
          || !dependencies.connectedAccountRequestAuthRegistry
          || !dependencies.resolveConnectedAccountRequestAuthHttpPort
        ) {
          return refusal(unsupportedForegroundRuntime(
            'foreground.connected_service_request_auth',
            { machineId: request.machineId },
          ));
        }
        requestAuthMaterializedRoot =
          connectedServiceAuth.requestAuthMaterializedRoot;
      }
    }
    if (
      !legacyConnectedServiceCatalogAgent
      && !agentLaunchTarget
      && resolveQualifiedRequestAuthPurposeBindingsFromSnapshot(
        sessionPurposeBindingSnapshot,
      ).length > 0
    ) {
      if (
        !dependencies.connectedServicesMaterializationBaseDir
        || !dependencies.connectedAccountRequestAuthRegistry
        || !dependencies.resolveConnectedAccountRequestAuthHttpPort
      ) {
        return refusal(unsupportedForegroundRuntime(
          'foreground.connected_service_request_auth',
          { machineId: request.machineId },
        ));
      }
      connectedServiceRedactionLease = createProviderRedactionLease({
        values: [],
      });
      connectedServiceLaunchScope.register(
        connectedServiceRedactionLease.close,
      );
      connectedServiceLaunchScope.setSanitizer(
        connectedServiceRedactionLease.redact,
      );
      const materializationSessionRoot = join(
        dependencies.connectedServicesMaterializationBaseDir,
        normalizeMaterializationKeyForPath(request.sessionId),
      );
      requestAuthMaterializedRoot = join(
        materializationSessionRoot,
        'qualified-request-auth',
      );
      await ensurePrivateConnectedServiceMaterializedRoot(
        requestAuthMaterializedRoot,
      );
      connectedServiceLaunchScope.register(
        createBestEffortCleanupDirectory(materializationSessionRoot),
      );
      connectedServiceEnvironment = Object.freeze({
        ...connectedServiceEnvironment,
        [CONNECTED_ACCOUNT_REQUEST_AUTH_CAPABILITY_PATH_ENV]:
          resolveConnectedAccountRequestAuthCapabilityPath(
            requestAuthMaterializedRoot,
          ),
      });
    }
    let ownsConnectedServiceLaunchScope = Boolean(
      effectiveConnectedServices || requestAuthMaterializedRoot || agentLaunchTarget,
    );
    const stateSharingDescriptor = await connectedServiceCatalogEntry
      ?.getConnectedServiceStateSharingDescriptor?.();

    transferred = true;
    return {
      ok: true,
      prepared: {
        ...(start?.ok ? { startRecipe: { agentTarget: start.fields.agentTarget, profileId: request.profileId ?? null,
          modelSelection: request.selection ?? null, connectedServices: request.connectedServices ?? null,
          requestedPermissionMode: permissionMode ?? null, approvalProfileId: start.fields.approvalProfileId,
          transcriptStorage: start.fields.transcriptStorage ?? null, capabilitySelection: start.fields.capabilitySelection ?? null,
          configuration: start.fields.configuration ?? null, initialToolCalls: start.fields.initialToolCalls,
          codingPromptBehaviorOverrides: start.fields.codingPromptBehaviorOverrides ?? {},
          ...(admittedPreset ? { admittedPresetSecretBindingsV1: admittedPreset } : {}),
        }, initialTriggerDrafts: start.fields.initialTriggers,
          ...(start.role ? projectSessionBirthRole(start.role) : {}) }
          // The first queued prompt reads the birth before the native runner can publish its identity.
          : request.sessionBirth && !retainedRecipe && routing && request.selection ? {
              startRecipe: {
                agentTarget: routing.target,
                profileId: request.profileId ?? null,
                modelSelection: request.selection,
                connectedServices: request.connectedServices ?? null,
                requestedPermissionMode: permissionMode ?? null,
                agentModeId: request.sessionBirth.agentModeId ?? null,
              },
            } : {}),
        ...(dependencies.requesterSessionRuntimeContext
          ? { requesterSessionRuntimeContext: dependencies.requesterSessionRuntimeContext } : {}),
        authorization: bridge.authorization,
        ...(request.selection === undefined ? {} : { modelSelection: request.selection }),
        ...(permissionMode === undefined ? {} : { permissionMode }),
        ...(permissionModeUpdatedAt === undefined ? {} : { permissionModeUpdatedAt }),
        teamCredentialBindings: mergeSessionTeamCredentialBindingIntents({ explicit: start?.ok && start.connected.intents.length ? start.connected.intents : undefined,
          admitted: sessionTeamCredentialBindings ?? undefined }),
        reservedEnvironmentVariableNames:
          requirements?.authIsolation.ownedEnvKeys ?? [],
        profileSecretRequirementNamesMissingBinding: admittedPreset
          ? readForegroundProfileRequiredSecretNamesMissingBinding(admittedPreset) : Object.freeze([]),
        ...(!requester && stateSharingDescriptor?.providerSupportStatus === 'supported'
          && stateSharingDescriptor.nativeHome
          ? {
              nativeHomeSourceEnvironmentKey:
                stateSharingDescriptor.nativeHome.environmentKey,
            }
          : {}),
        ...(allowsNativeAccountCredentials(dependencies) ? {} : { withholdsHostEnvironment: true as const }),
        retirementSignal: registration.retirementSignal,
        isCurrent: () => (
          registration.isCurrent() && connectedAccountLaunchCurrent
          && (!requester || readAccountSettingsSnapshot() !== null)
        ),
        ...(connectedServiceCatalogEntry?.resolveSessionRuntimePreferences
          ? {
              resolveSessionRuntimePreferences: async (input) => {
                if (
                  registration.retirementSignal.aborted
                  || !registration.isCurrent()
                  || !connectedAccountLaunchCurrent
                ) {
                  return {};
                }
                const result = await connectedServiceCatalogEntry.resolveSessionRuntimePreferences!(input);
                return registration.isCurrent() && connectedAccountLaunchCurrent ? result : {};
              },
            }
          : {}),
        claim: async ({
          canonicalSessionId,
          httpPort,
          foregroundSatisfiedProfileSecretRequirementNames,
          nativeHomeSourceEnvironmentValue,
        }) => {
          let connectedServiceClaimSucceeded = false;
          try {
            if (requester && canonicalSessionId !== requester.getBoundSessionId()) {
              return { ok: false as const, error: createProviderErrorV1('provider_authorization_changed', { machineId: request.machineId }) };
            }
            await assertSessionAccountCurrent(canonicalSessionId);
            if (activeProviderLaunch) {
              const current =
                await activeProviderLaunch.revalidateBeforeCommit();
              if (!current.ok) {
                return { ok: false as const, error: current.error };
              }
              if (activeProviderLaunch.kind !== 'runnerManaged' && activeProviderLaunch.launchMaterialization.kind === 'configFile') {
                nameProviderNativeHomeAfterSession(activeProviderLaunch.launchMaterialization.rootPath, canonicalSessionId);
              }
            }

            let savedProfileEnvironment: Readonly<Record<string, string>> =
              Object.freeze({});
            let sensitiveEnvironmentVariableNames: readonly string[] =
              Object.freeze([]);
            let replacedPresetKeyNames: readonly string[] = [];
            // Carry the materializers' admitted secrets through the private foreground claim.
            let transcriptSecretValues: readonly string[] = activeProviderLaunch && activeProviderLaunch.kind !== 'runnerManaged'
              ? activeProviderLaunch.additionalRedactionValues : [];
            if (admittedPreset) {
              const snapshot = readAccountSettingsSnapshot();
              if (!snapshot || snapshot.scopeKey !== initialExactProfileSnapshot?.scopeKey) {
                return {
                  ok: false as const,
                  error: createProviderErrorV1(
                    'provider_authorization_changed',
                    {
                      connectionId:
                        (request.selection ? readSessionModelSelectionProviderConnectionId(request.selection) : null)
                        ?? undefined,
                      machineId: request.machineId,
                      sourceProfileId: request.profileId,
                    },
                  ),
                };
              }
              try {
                const savedSecretMaterializer = await acquireSavedSecretMaterializerForOperation({
                  snapshot,
                  secretSources: lease.registry.secretSources,
                  references: Object.entries(admittedPreset.bindings)
                    .filter(([name]) => !foregroundSatisfiedProfileSecretRequirementNames.includes(name)).map(([, binding]) => binding),
                  ...(requester ? { operationContext: requester.savedSecretOperationContext } : {}),
                });
                savedProfileEnvironment =
                  resolveForegroundProfileSavedSecretEnvironment({
                    admitted: admittedPreset,
                    savedSecretMaterializer,
                    foregroundSatisfiedSecretRequirementNames: foregroundSatisfiedProfileSecretRequirementNames,
                  });
              } catch (error) {
                if (!(error instanceof LaunchSecretReferenceOverlayError)) throw error;
                // The caller chose these exact Saved Secrets for this launch.
                // Falling back to the Profile binding would silently launch
                // with credentials they did not select.
                return {
                  ok: false as const,
                  error: createLaunchSecretReferenceOverlayProviderErrorV1(
                    error.reason,
                    {
                      machineId: request.machineId,
                      sourceProfileId: request.profileId,
                    },
                  ),
                };
              }
              profileRedactionCleanup =
                registerSensitiveDiagnosticValues(
                  Object.values(savedProfileEnvironment),
                ).close;
              sensitiveEnvironmentVariableNames = Object.freeze([
                ...new Set([
                  ...Object.keys(savedProfileEnvironment),
                  ...foregroundSatisfiedProfileSecretRequirementNames,
                ]),
              ]);
              if (activeProviderLaunch || hasAgentConnectedAccount(selectedAgent, sessionPurposeBindingSnapshot?.bindings)) {
                const presetSecretNames = sensitiveEnvironmentVariableNames;
                savedProfileEnvironment = withoutReplacedPresetKeys([selectedAgent], savedProfileEnvironment, presetSecretNames);
                sensitiveEnvironmentVariableNames = Object.keys(withoutReplacedPresetKeys([selectedAgent],
                  Object.fromEntries(presetSecretNames.map(name => [name, ''])), presetSecretNames));
                replacedPresetKeyNames = presetSecretNames.filter(name => !sensitiveEnvironmentVariableNames.includes(name));
              }
            }

            const managedPurposeBindings = activeProviderLaunch?.kind === 'runnerManaged' ? activeProviderLaunch.purposeBindings : [];
            const claimPurposeBindingSnapshot = managedPurposeBindings.length > 0
              ? composeConnectedAccountSessionPurposeBindingSnapshot([
                  ...(sessionPurposeBindingSnapshot ? [sessionPurposeBindingSnapshot] : []),
                  { purposes: managedPurposeBindings.map(binding => binding.purpose), bindings: managedPurposeBindings },
                ])
              : sessionPurposeBindingSnapshot;
            if (claimPurposeBindingSnapshot) {
              if (!dependencies.activateSessionPurposeBindings) {
                return { ok: false as const, error: createProviderErrorV1('provider_endpoint_unavailable', { machineId: request.machineId }) };
              }
              sessionPurposeBindingLease =
                dependencies.activateSessionPurposeBindings({ sessionId: canonicalSessionId, ...claimPurposeBindingSnapshot });
            }
            const expectedConnectedAccountByPurposeKey =
              new Map<string, QualifiedConnectedAccountRef>();
            const sourceConnectedAccountsOwner =
              dependencies.connectedAccountsOwner
              ?? (requester ? undefined : lease.registry.resolveConnectedAccountPurposeBindingOwner?.());
            const connectedAccountsOwner = sourceConnectedAccountsOwner ? {
              ...sourceConnectedAccountsOwner,
              materialize: async (input: Parameters<StablePluginConnectedAccountsOwner['materialize']>[0]) => {
                const result = await sourceConnectedAccountsOwner.materialize(input);
                if (input.expectedAccount) {
                  materializedSessionConnectedAccounts = [...materializedSessionConnectedAccounts.filter(selection =>
                    selection.purpose !== input.purpose.purpose), {
                    purpose: input.purpose.purpose, account: input.expectedAccount,
                    ...(result.usageAccountScope === undefined ? {} : { usageAccountScope: result.usageAccountScope }),
                  }];
                }
                return result;
              },
            } : undefined;
            if (
              sessionPurposeBindingLease
              && sessionPurposeBindingSnapshot?.authorizedPurposes?.length
            ) {
              const purposeBindingLease = sessionPurposeBindingLease;
              const activeAuthorizedPurposes = sessionPurposeBindingSnapshot.authorizedPurposes.filter(
                (authorized) => Boolean(purposeBindingLease.resolvePurposeBinding(authorized.purpose)),
              );
              if (activeAuthorizedPurposes.length > 0) {
                if (!connectedAccountsOwner) {
                  throw new Error(
                    'Foreground Connected Account invalidation authority is unavailable',
                  );
                }
                await Promise.all(activeAuthorizedPurposes.map(async ({ purpose, serviceRefs }) => {
                  const prepared = isFreshStart ? materializedSessionConnectedAccounts.find(selection =>
                    selection.purpose === purpose.purpose && serviceRefs.some(service =>
                      sameQualifiedConnectedAccountRef({ service, accountId: selection.account.accountId }, selection.account))) : undefined;
                  const account = prepared?.account ?? (await connectedAccountsOwner.getBinding({
                    purpose,
                    serviceRefs,
                    exactPurposeBindingSubjectId: purposeBindingLease.subjectId,
                    sessionId: canonicalSessionId,
                    signal: registration.retirementSignal,
                  }))?.account;
                  if (!account) {
                    throw new Error(
                      'Foreground Connected Account binding is unavailable before materialization',
                    );
                  }
                  expectedConnectedAccountByPurposeKey.set(qualifiedPurposeKey(purpose), Object.freeze({
                    service: Object.freeze({ ...account.service }),
                    accountId: account.accountId,
                  }));
                }));
              }
            }
            if (
              sessionPurposeBindingLease
              && sessionPurposeBindingSnapshot?.authorizedPurposes?.length
            ) {
              for (const authorized of sessionPurposeBindingSnapshot.authorizedPurposes) {
                if (!sessionPurposeBindingLease.resolvePurposeBinding(authorized.purpose)) continue;
                if (!connectedAccountsOwner) {
                  throw new Error(
                    'Foreground Connected Account invalidation authority is unavailable',
                  );
                }
                const subscription = connectedAccountsOwner.watch({
                  purpose: authorized.purpose,
                  serviceRefs: authorized.serviceRefs,
                  exactPurposeBindingSubjectId:
                    sessionPurposeBindingLease.subjectId,
                  sessionId: canonicalSessionId,
                  async listener(change) {
                    if (!change.authorityChanged) return;
                    connectedAccountLaunchCurrent = false;
                    if (connectedAccountLaunchCommitted) {
                      void connectedServiceLaunchScope.retire().catch((error) => {
                        logger.warn(
                          '[foreground admission] Connected Account invalidation cleanup failed',
                          { error: connectedServiceLaunchScope.sanitize(error) },
                        );
                      });
                    }
                  },
                });
                connectedServiceLaunchScope.register({
                  onFailure: () => subscription.dispose(),
                  onExit: () => subscription.dispose(),
                });
                ownsConnectedServiceLaunchScope = true;
              }
            }
            const boundNativeHomeFilePurposes = sessionPurposeBindingLease
              ? (sessionPurposeBindingSnapshot?.fileMaterializationPurposes ?? [])
                  .filter(scope => sessionPurposeBindingLease?.resolvePurposeBinding(scope.purpose) !== null)
              : [];
            if (
              sessionPurposeBindingSnapshot
              && !agentLaunchTarget
              && !connectedServiceAuth
              && boundNativeHomeFilePurposes.length === 0
              && sessionPurposeBindingLease
              && (
                (sessionPurposeBindingSnapshot.environmentUses?.length ?? 0) > 0
                || (sessionPurposeBindingSnapshot.fileEnvironmentUses?.length ?? 0) > 0
                || (sessionPurposeBindingSnapshot.environmentUnsetUses?.length ?? 0) > 0
              )
            ) {
              if (!connectedAccountsOwner) {
                throw new Error(
                  'Foreground Connected Account launch authority is unavailable',
                );
              }
              const launchSecretValues = new Set<string>();
              const launchEnvironment =
                await materializeQualifiedConnectedAccountLaunchUses({
                  observeMaterializationSecretValues: values => {
                    for (const value of values) launchSecretValues.add(value);
                  },
                  connectedAccountsOwner,
                  credentialFileOwner:
                    lease.registry.resolveManagedServiceCredentialFileOwner?.(),
                  snapshot: sessionPurposeBindingSnapshot,
                  processEnvironment: { ...hostEnvironment, ...savedProfileEnvironment },
                  exactPurposeBindingSubjectId:
                    sessionPurposeBindingLease.subjectId,
                  sessionId: canonicalSessionId,
                  signal: registration.retirementSignal,
                  isPurposeBound: (purpose) => (
                    sessionPurposeBindingLease?.resolvePurposeBinding(purpose) !== null
                  ),
                  expectedAccountsByPurposeKey:
                    expectedConnectedAccountByPurposeKey,
                  credentialFileScope: Object.freeze({
                    occurrenceId: registration.occurrenceId,
                    pluginId: registration.pluginId,
                    contributionQualifiedId: resolveAgentContributionQualifiedId({
                      pluginId: registration.pluginId,
                      localId: registration.localAgentId,
                    }),
                    sessionId: canonicalSessionId,
                  }),
                  retainCredentialFileCleanup(cleanup) {
                    connectedServiceLaunchScope.register({
                      onFailure: () => cleanup.dispose(),
                      onExit: () => cleanup.dispose(),
                    });
                  },
                });
              if (launchSecretValues.size > 0) {
                transcriptSecretValues = Object.freeze([...new Set([...transcriptSecretValues, ...launchSecretValues])]);
                const redaction = registerSensitiveDiagnosticValues([...launchSecretValues]);
                connectedServiceLaunchScope.register({
                  onFailure: () => redaction.close(),
                  onExit: () => redaction.close(),
                });
                ownsConnectedServiceLaunchScope = true;
              }
              connectedServiceEnvironment = Object.freeze({
                ...connectedServiceEnvironment,
                ...launchEnvironment.env,
              });
              connectedServiceUnsetEnvironmentVariableNames = Object.freeze([
                ...connectedServiceUnsetEnvironmentVariableNames,
                ...launchEnvironment.unsetEnvKeys,
              ]);
            }
            if (!connectedServiceAuth && (
              agentLaunchTarget || boundNativeHomeFilePurposes.length > 0
            )) {
              if (!dependencies.connectedServicesMaterializationBaseDir) {
                throw new Error('Foreground Connected Account materialization authority is unavailable');
              }
              const materializationDirectories = dependencies.requesterSessionRuntimeContext
                ?? (requester ? resolveRequesterSessionRuntimeDirectories({
                  activeServerDir: configuration.activeServerDir,
                  connectedServicesMaterializationBaseDir: dependencies.connectedServicesMaterializationBaseDir,
                  attribution: requester.attribution,
                }) : {
                  activeServerDir: configuration.activeServerDir,
                  connectedServicesMaterializationBaseDir: dependencies.connectedServicesMaterializationBaseDir,
                });
              if (!connectedServiceRedactionLease) {
                connectedServiceRedactionLease = createProviderRedactionLease({ values: [] });
                connectedServiceLaunchScope.register(connectedServiceRedactionLease.close);
                connectedServiceLaunchScope.setSanitizer(connectedServiceRedactionLease.redact);
              }
              const materialized = await materializeConnectedServicesForSpawn({
                agentId: request.agentId, materializationKey: request.sessionId,
                activeServerDir: materializationDirectories.activeServerDir,
                baseDir: materializationDirectories.connectedServicesMaterializationBaseDir,
                sessionDirectory: request.directory, agentLaunchTarget,
                requesterWorkAttributionV1: requester?.attribution,
                recordsByServiceId: new Map(), allowNativeAccountState: !agentLaunchTarget && !requester,
                accountSettings: readAccountSettingsSnapshot()?.rawSettings ?? null,
                vendorResumeId: request.vendorResumeId ?? null,
                runtimeDescriptorV1: request.runtimeDescriptorV1,
                accountPluginSettingsSource: requester ? createRequesterPluginSettingsSource({
                  bootstrap: requester, signal: registration.retirementSignal,
                  isCurrent: () => isSessionAccountCurrent(canonicalSessionId),
                }) : {
                  recordAdapter: createAccountPluginSettingsRecordStorage(),
                  readReleasedAccountSettings: () => readAccountSettingsSnapshot()?.rawSettings ?? null,
                },
                connectedAccountsOwner,
                ...(sessionPurposeBindingSnapshot && sessionPurposeBindingLease ? {
                  qualifiedPurposeBindingSnapshot: sessionPurposeBindingSnapshot,
                  exactPurposeBindingSubjectId: sessionPurposeBindingLease.subjectId,
                  purposeBindingSessionId: canonicalSessionId,
                  connectedAccountMaterializationAuthority: {
                    kind: 'qualified' as const,
                    purposeBindings: sessionPurposeBindingSnapshot.bindings,
                    requestAuthPurposeBindings: resolveQualifiedRequestAuthPurposeBindingsFromSnapshot(sessionPurposeBindingSnapshot),
                  },
                } : {}),
                processEnv: {
                  ...hostEnvironment, ...savedProfileEnvironment,
                  ...(stateSharingDescriptor?.nativeHome && nativeHomeSourceEnvironmentValue !== undefined
                    ? { [stateSharingDescriptor.nativeHome.environmentKey]: nativeHomeSourceEnvironmentValue ?? undefined }
                    : {}),
                },
                signal: registration.retirementSignal,
                isAccountRuntimeCurrent: async () => !registration.retirementSignal.aborted
                  && connectedAccountLaunchCurrent && registration.isCurrent(),
              });
              if (!materialized) throw new Error('Foreground Connected Account materialization is unavailable');
              if (agentLaunchTarget && (!materialized.agentLaunchMaterials
                || materialized.agentLaunchMaterials.runtimeHome !== agentLaunchTarget.runtimeHome)) {
                throw new Error('Foreground member native home is unavailable');
              }
              connectedServiceLaunchScope.register({ onFailure: materialized.cleanupOnFailure ?? (() => {}),
                onExit: materialized.cleanupOnExit ?? (() => {}) });
              if (materialized.agentLaunchMaterials) agentLaunchMaterials = materialized.agentLaunchMaterials;
              connectedServiceRedactionLease.add(materialized.secretValues ?? []);
              transcriptSecretValues = Object.freeze([...new Set([...transcriptSecretValues, ...(materialized.secretValues ?? [])])]);
              connectedServiceEnvironment = Object.freeze({ ...connectedServiceEnvironment, ...materialized.env });
              connectedServiceUnsetEnvironmentVariableNames = Object.freeze([
                ...connectedServiceUnsetEnvironmentVariableNames, ...(materialized.unsetEnvKeys ?? []),
              ]);
              materializedSessionConnectedAccounts = materialized.sessionConnectedAccounts ?? [];
              materializedStateObservationBinding = materialized.materializedStateObservationBinding;
              if (materialized.requestAuthMaterializedRoot) requestAuthMaterializedRoot = materialized.requestAuthMaterializedRoot;
              ownsConnectedServiceLaunchScope = true;
            }

            if (agentLaunchMaterials?.memberIdentity && activeProviderLaunch && activeProviderLaunch.kind !== 'runnerManaged') {
              agentLaunchMaterials = projectMemberProviderNativeHome({ descriptor: stateSharingDescriptor,
                material: agentLaunchMaterials, memberNativeConfig: activeProviderLaunch.memberNativeConfig });
            }
            const mergedEnvironment = mergeForegroundAdmissionEnvironment({
              profile: savedProfileEnvironment,
              connectedService: connectedServiceEnvironment,
              provider: providerEnvironment,
              connectedServiceUnset: [...connectedServiceUnsetEnvironmentVariableNames, ...replacedPresetKeyNames],
              providerUnset: providerUnsetEnvironmentVariableNames,
            });
            // The terminal keeps what the person exported there, except beside a sign-in this launch picked.
            const presetVariables = !profile ? [] : isLaunchProfileV2(profile) ? profile.extraEnvironmentVariables : profile.environmentVariables;
            const signInNames = readProviderNamesOfPickedLaunch([selectedAgent], {});
            const signInPicked = picksAgentSignIn([selectedAgent], {
              plain: Object.fromEntries(presetVariables.map(({ name, value }) => [name, value])),
              secretNames: [...sensitiveEnvironmentVariableNames, ...Object.keys(mergedEnvironment.environment)],
            });
            const presetNames = [...sensitiveEnvironmentVariableNames,
              ...[...presetVariables, ...(profile?.envVarRequirements ?? [])].map(({ name }) => name)];
            const memberAgentCliLaunch = createMemberAgentCliLaunchContext({ material: agentLaunchMaterials,
              managedHappierBinaryPath: selectManagedHappierBinaryPath(dependencies.agentIsolation,
                agentLaunchMaterials?.memberIdentity, dependencies.agentIsolation?.managedHappierBinaryPath), signal: registration.retirementSignal });
            const providerModel = activeProviderLaunch?.kind === 'managedPurpose'
              ? activeProviderLaunch.selection
              : request.selection?.ref;
            // The final pass reuses the definition admitted above; it never re-selects one outside the requester.
            const configuredAcpLaunchSpec = configuredAcp && admittedConfiguredAcp && !memberAgentCliLaunch
              ? await resolveAdmittedConfiguredAcpLaunchSpec(request.agentId, configuredAcp, admittedConfiguredAcp, {
                  cwd: request.directory, processEnv: { ...hostEnvironment, ...mergedEnvironment.environment,
                    HAPPIER_HOME_DIR: configuration.happyHomeDir } })
              : undefined;
            if (requesterConfiguredAcp && requesterConfiguredAcp.secretValues.length > 0) {
              transcriptSecretValues = Object.freeze([...new Set([...transcriptSecretValues, ...requesterConfiguredAcp.secretValues])]);
              const redaction = registerSensitiveDiagnosticValues([...requesterConfiguredAcp.secretValues]);
              connectedServiceLaunchScope.register({ onFailure: () => redaction.close(), onExit: () => redaction.close() });
              ownsConnectedServiceLaunchScope = true;
            }
            const finalSpawnEnvironment = await resolveForegroundFinalPluginPrerequisites({
              agentIsolation: dependencies.agentIsolation,
              memberAgentCliLaunch,
              ...(memberAgentCliLaunch ? { admittedAgentCliLaunchSpec: admittedAgentCliLaunchSpec }
                : configuredAcpLaunchSpec ? { admittedAgentCliLaunchSpec: configuredAcpLaunchSpec } : {}),
              ...(memberAgentCliLaunch && activeProviderLaunch && providerModel ? {
                providerBindingContext: { v: 1, agentTargetKey: activeProviderLaunch.agentTargetKey, modelId: providerModel.modelId },
              } : {}),
              happyHomeDir: configuration.happyHomeDir,
              pluginRuntimeRegistry: lease.registry,
              resolvedAgentId: request.agentId,
              directory: request.directory,
              backendTarget: request.backendTarget,
              environment: {
                ...mergedEnvironment.environment,
              },
              // The terminal holds the exports and the typed secrets; this daemon may lack them.
              readsSignInAtStart: signInPicked
                ? picksAgentSignIn([selectedAgent], { secretNames: foregroundSatisfiedProfileSecretRequirementNames })
                : allowsNativeAccountCredentials(dependencies),
              processEnv: hostEnvironment,
            });
            if (
              finalSpawnEnvironment.cleanupOnFailure
              || finalSpawnEnvironment.cleanupOnExit
            ) {
              connectedServiceLaunchScope.register({
                onFailure:
                  finalSpawnEnvironment.cleanupOnFailure ?? (() => {}),
                onExit: finalSpawnEnvironment.cleanupOnExit ?? (() => {}),
              });
              ownsConnectedServiceLaunchScope = true;
            }
            if (!finalSpawnEnvironment.ok) {
              return {
                ok: false as const,
                error: finalSpawnEnvironment.providerError ?? {
                  kind: 'launch_error',
                  code: finalSpawnEnvironment.errorCode,
                  message: connectedServiceLaunchScope.sanitize(finalSpawnEnvironment.errorMessage),
                },
              };
            }

            const currentIdentity =
              await readProcessIdentityByPid(request.foregroundPid);
            const processStartTimeMs =
              currentIdentity?.processStartTimeMs;
            const snapshot = currentIdentity
              ? resolveSessionRunnerEntrypointIdentityFromProcessCommand(
                  currentIdentity.command,
                  currentIdentity.executablePath,
                )
              : null;
            if (
              !currentIdentity
              || currentIdentity.pid !== request.foregroundPid
              || typeof processStartTimeMs !== 'number'
              || snapshot?.status !== 'known'
            ) {
              return {
                ok: false as const,
                error: createProviderErrorV1('runner_entrypoint_unavailable', {
                  machineId: request.machineId,
                  failureCause: {
                    phase: 'foreground.claim',
                    errorClass: 'Error',
                    errorCode: null,
                    httpStatus: null,
                  },
                }),
              };
            }
            if (
              !canonicalSessionId.trim()
              || !Number.isInteger(httpPort)
              || httpPort <= 0
              || registration.retirementSignal.aborted
              || !registration.isCurrent()
              || !connectedAccountLaunchCurrent
              || registration.pluginId
                !== bridge.authorization.descriptor.pluginId
              || registration.occurrenceId
                !== bridge.authorization.descriptor.occurrenceId
              || !pluginSourceCustodyV1Equal(
                registration.sourceCustody,
                bridge.authorization.descriptor.sourceCustody,
              )
            ) {
              throw new Error(
                'Foreground Agent runtime claim authority is unavailable',
              );
            }
            const runner = Object.freeze({
              pid: request.foregroundPid,
              processStartTimeMs,
              processCommandHash:
                hashProcessCommand(currentIdentity.command),
              snapshotIdentity: snapshot.comparableId,
            });
            if (requestAuthMaterializedRoot) {
              const requestAuthUses =
                sessionPurposeBindingSnapshot?.requestAuthUses;
              if (
                !sessionPurposeBindingLease
                || !requestAuthUses?.length
                || !connectedServiceRedactionLease
              ) {
                throw new Error(
                  'Foreground Connected Account request-auth authority is unavailable',
                );
              }
              await activateConnectedAccountRequestAuthForSpawn({
                materializationId: request.sessionId,
                materializedRootDir: requestAuthMaterializedRoot,
                httpPort:
                  dependencies.resolveConnectedAccountRequestAuthHttpPort!(),
                subject: scopeConnectedAccountSessionPurposeBindingLease({
                  lease: sessionPurposeBindingLease,
                  subjectId: sessionPurposeBindingLease.subjectId,
                  modelSourceSessionId: canonicalSessionId,
                  uses: requestAuthUses,
                  ...(legacyConnectedServiceCatalogAgent
                    ? { legacyServiceKeyedCompatibility: true as const }
                    : {}),
                  registerRedaction: (values) => {
                    connectedServiceRedactionLease!.add(values);
                  },
                  transcriptSessionId: canonicalSessionId,
                }),
                registry: dependencies.connectedAccountRequestAuthRegistry!,
                launchResourceScope: connectedServiceLaunchScope,
              });
              if (
                registration.retirementSignal.aborted
                || !registration.isCurrent()
              ) {
                throw new Error(
                  'Foreground Agent runtime generation changed during request-auth activation',
                );
              }
            }
            const selectedRetainedAgent =
              lease.registry.agentRuntimesByAgentId
                .get(request.agentId)
                ?.sessionRunnerFactoryBinding;
            if (!selectedRetainedAgent) {
              throw new Error(
                'Foreground Agent runtime retained binding is unavailable',
              );
            }
            const retainedAgent = await attestFreshRunnerAgentBinding({
              binding: selectedRetainedAgent,
              paths: resolvePluginStorePaths({ happyHomeDir: configuration.happyHomeDir }),
              runnerSnapshotIdentity: runner.snapshotIdentity,
            });
            runnerManagedDependencyRetentionReservation =
              await lease.registry
                .reserveManagedDependencyRetention?.(retainedAgent)
              ?? {
                retention: {
                  v: 1 as const,
                  sourceCustodies: [],
                  qualifiedDependencyIds: [],
                },
                release() {},
              };
            const runnerManagedDependencyRetentionV1 =
              runnerManagedDependencyRetentionReservation
                .retention;
            const authorityState: {
              authority: Awaited<ReturnType<
                typeof publishAgentRuntimeDaemonServiceAuthority
              >> | null;
            } = { authority: null };
            const custodyAttached =
              await attachExactRunnerRetainedPluginGenerations({
                paths: resolvePluginStorePaths({
                  happyHomeDir: configuration.happyHomeDir,
                }),
                immutableGenerationIds:
                  retainedAgent.sourceCustody.kind === 'managed'
                    ? [retainedAgent.sourceCustody.immutableGenerationId]
                    : [],
                attach: async () => {
                  authorityState.authority =
                    await publishAgentRuntimeDaemonServiceAuthority({
                      happyHomeDir: configuration.happyHomeDir,
                      publicReleaseRing: configuration.publicReleaseRing,
                      path: bridge.authorization.authorityFilePath,
                      sessionId: canonicalSessionId,
                      runner,
                      retainedAgent,
                      httpPort,
                    });
                  return true;
                },
              });
            const authority = authorityState.authority;
            if (!custodyAttached || !authority) {
              throw new Error(
                'Foreground Agent runtime retained generation custody is unavailable',
              );
            }
            publishedAuthority = authority;
            if (ownsConnectedServiceLaunchScope) {
              connectedServiceCleanupOnExit =
                connectedServiceLaunchScope.transfer();
            }
            connectedAccountLaunchCommitted = true;
            if (!connectedAccountLaunchCurrent) {
              await connectedServiceCleanupOnExit?.();
              throw new Error(
                'Foreground Connected Account binding changed before runtime open',
              );
            }
            connectedServiceClaimSucceeded = true;
            const sessionConnectedAccounts = (sessionPurposeBindingSnapshot?.authorizedPurposes ?? [])
              .flatMap(({ purpose }) => {
                const account = expectedConnectedAccountByPurposeKey.get(qualifiedPurposeKey(purpose));
                const materialized = materializedSessionConnectedAccounts.find(selection => selection.purpose === purpose.purpose
                  && account && sameQualifiedConnectedAccountRef(account, selection.account));
                return account ? [{ purpose: purpose.purpose, account,
                  ...(materialized?.usageAccountScope === undefined ? {} : { usageAccountScope: materialized.usageAccountScope }),
                  ...(materialized?.accountStatusConsented === true ? { accountStatusConsented: true as const } : {}),
                }] : [];
              });
            return {
              ok: true as const,
              environment: mergedEnvironment.environment,
              ...(agentLaunchMaterials ? { agentLaunchMaterials } : {}),
              ...(sessionConnectedAccounts.length > 0
                ? { sessionConnectedAccounts: Object.freeze(sessionConnectedAccounts) }
                : {}),
              unsetEnvironmentVariableNames: signInPicked
                ? [...new Set([...mergedEnvironment.unsetEnvironmentVariableNames, ...signInNames.filter(name =>
                    !presetNames.includes(name) && !Object.hasOwn(mergedEnvironment.environment, name))])]
                : mergedEnvironment.unsetEnvironmentVariableNames,
              sensitiveEnvironmentVariableNames,
              ...(transcriptSecretValues.length > 0 ? { transcriptSecretValues } : {}),
              ...(materializedStateObservationBinding ? { materializedStateObservationBinding } : {}),
              ...(materializedConnectedServices && sessionPurposeBindingLease
                ? {
                    connectedServiceRuntimeTarget: {
                      materializationKey: request.sessionId,
                      connectedServicesBindingsRaw: materializedConnectedServices,
                      connectedServiceSelectionsEnvRaw:
                        connectedServiceEnvironment[HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY],
                      sessionDirectory: request.directory,
                      exactPurposeBindingSubjectId: sessionPurposeBindingLease.subjectId,
                    },
                  }
                : {}),
              spawnOptions: {
                directory: request.directory,
                backendTarget: request.backendTarget,
                ...(request.selection ? { modelSelection: request.selection } : {}),
                ...(activeProviderLaunch?.kind === 'provider' || activeProviderLaunch?.kind === 'runnerManaged'
                  ? { providerBindingMetadataV1: activeProviderLaunch.bindingMetadata } : {}),
                ...(activeProviderLaunch?.kind === 'managedPurpose'
                  ? { connectedServices: activeProviderLaunch.retainedConnectedServices }
                  : materializedConnectedServices ? { connectedServices: materializedConnectedServices } : {}),
                ...(request.profileId ? { profileId: request.profileId } : {}),
                ...(request.secretReferenceOverlay ? { secretReferenceOverlay: request.secretReferenceOverlay } : {}),
              },
              invocationContext: Object.freeze({
                cwd: request.directory,
                environment: Object.freeze({}),
                commandSecretCustody: projectSessionCommandSecretCustody({ accountId: requester?.attribution.accountId ?? dependencies.daemonAccountId,
                  daemonAccountId: dependencies.daemonAccountId, native: foregroundPreparedIdentity, nativeStateRoot: agentLaunchMaterials?.runtimeHome }),
                ...(request.profileId ? { profileId: request.profileId } : {}),
                ...(request.secretReferenceOverlay ? { secretReferenceOverlay: request.secretReferenceOverlay } : {}),
                ...(finalSpawnEnvironment.agentCliLaunchSpec
                  ? {
                      agentCliLaunch: bindAgentCliLaunchSpec({
                        localAgentId: retainedAgent.localAgentId,
                        spec: finalSpawnEnvironment.agentCliLaunchSpec,
                      }),
                    }
                  : {}),
                ...(requesterConfiguredAcp ? { configuredAcpLaunch: Object.freeze({
                  definitionId: requesterConfiguredAcp.facts.definitionId,
                  material: requesterConfiguredAcp.material,
                }) } : {}),
                providerBindingActive: false,
              }),
              authority: Object.freeze({
                retainedAgent,
                runner: authority.document.runner,
                runnerManagedDependencyRetentionV1,
                capabilityDigest: authority.capabilityDigest,
                transferCleanupOwnership: () => {
                  transferProviderLaunchMaterializationCleanupOwnership?.();
                  transferProviderLaunchMaterializationCleanupOwnership =
                    null;
                  if (
                    publishedAuthority?.path === authority.path
                    && publishedAuthority.capabilityDigest
                      === authority.capabilityDigest
                  ) {
                    publishedAuthority = null;
                  }
                  runnerManagedDependencyRetentionReservation
                    ?.release();
                  runnerManagedDependencyRetentionReservation =
                    null;
                },
              }),
            };
          } catch (error) {
            if (
              error
              instanceof ForegroundProfileSecretRecoveryRequiredError
            ) {
              return {
                ok: false as const,
                error: unsupportedForegroundRuntime(
                  'foreground.profile_secret_recovery',
                  {
                    connectionId:
                      (request.selection ? readSessionModelSelectionProviderConnectionId(request.selection) : null)
                      ?? undefined,
                    machineId: request.machineId,
                    sourceProfileId: request.profileId,
                  },
                ),
                profileSecretRecovery: Object.freeze({
                  requirementNames: error.requirementNames,
                }),
              };
            }
            return {
              ok: false as const,
              error: projectForegroundPreparationException(
                error, 'foreground.claim',
                {
                  connectionId:
                    (request.selection ? readSessionModelSelectionProviderConnectionId(request.selection) : null)
                    ?? undefined,
                  machineId: request.machineId,
                },
              ),
            };
          } finally {
            if (!connectedServiceClaimSucceeded) {
              await connectedServiceLaunchScope.release().catch(() => undefined);
            }
          }
        },
        cleanup,
      },
    };
  } catch (error) {
    const credentialFailure = buildConnectedServiceCredentialSpawnErrorResult({ agentId: request.agentId, error });
    if (credentialFailure) {
      const detail = credentialFailure.errorDetail;
      if (detail?.kind === 'launch_error') return refusal(detail);
      const failure = projectSessionSpawnFailure(credentialFailure);
      if ('launchError' in failure && failure.launchError) return refusal(failure.launchError);
    }
    return refusal(projectForegroundPreparationException(
      error, 'foreground.admission',
      {
        connectionId:
          (request.selection ? readSessionModelSelectionProviderConnectionId(request.selection) : null) ?? undefined,
        machineId: request.machineId,
      },
    ));
  } finally {
    if (!transferred) await cleanup().catch(() => undefined);
  }
}
