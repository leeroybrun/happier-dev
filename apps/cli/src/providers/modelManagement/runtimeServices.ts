import { isTeamCredentialShareProjectionRefusalV1 } from '@happier-dev/protocol/rpc/providers';
import { isSharedConnectionRefusalCodeV1 } from '@happier-dev/protocol/providers/sharedConnectionRefusalV1';
import { carryActionFailureDiagnostic } from '@happier-dev/protocol/actions/executor/actionFailureDiagnostic';
import type { z } from 'zod/mini';
import { randomUUID } from 'node:crypto';
import { logProviderUnexpectedFailure } from '@/providers/diagnostics';
import { isConnectedAccountSourceReconnectRequiredError, preserveConnectedAccountSourceHealthFailure } from '@/daemon/connectedServices/purposeBindings/sourceHealth';
import { providerErrorFromRpcFailure } from '@happier-dev/protocol/providers/errors';
import { readConnectedServiceCredentialKindRefusal } from '@happier-dev/protocol/connect/connectedServiceCredentialKind';
import { isQualifiedConnectedAccountProfileUsableV4 } from '@happier-dev/protocol/connect/qualified-connected-account-projections';
import { readLeasedConnectedAccountService } from '@/daemon/connectedServices/purposeBindings/createDaemonConnectedAccountPurposeBindingRuntime';
import { connectedAccountProjectionFamily } from '@/plugins/projection/registry/connectedAccounts';
import { CONNECTED_SERVICE_UX_DIAGNOSTIC_CODES } from '@happier-dev/protocol/connect/connectedServiceUxDiagnostics';

import { createProviderErrorV1, ProviderErrorV1Schema, sharedConnectionErrorV1, type ProviderErrorV1 } from '@happier-dev/protocol/providers/errors';
import { parseBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { selectProviderRuntimeCredentialTransportV1 } from '@happier-dev/protocol/providers/binding-compatibility';
import { resolveProviderCurrentSelectionRecoveryV1 } from '@happier-dev/protocol/providers/catalog/currentSelectionRecoveryV1';
import type { ProviderManagedSourceModelCatalogV1 } from '@happier-dev/protocol/rpc/providers';
import { pluginJsonValuesEqual } from '@happier-dev/protocol/plugins/contributions/jsonSchemaValues';
import type { ProviderCatalogDeclarationV1, ProviderBoundModelRef, ProviderConnectionId, ProviderCredentialTransportV1, ProviderBrokerApplicationBindingV1, ProviderModelDescriptorV1, ProviderWireProtocol, PersistedBackendTargetRefV2, ProviderRuntimeStateFileV1, ProviderSettingsV1 } from '@happier-dev/protocol';
import { projectProviderConnectionBrokerApplication, readProviderConnectionBrokerImplementation } from '@/providers/broker/providerConnectionBrokerApplication';
import { isRemoteProviderGatewayPlacement } from '@/providers/managed/gatewayPlacement';
import type { DaemonProviderBindingStatusRequestV1, DaemonProviderBindingStatusResponseV1, DaemonProviderModelProjectionRefreshFailureV1, DaemonProviderModelProjectionRequestV1, DaemonProviderModelProjectionResponseV1, DaemonProviderProbeRequestV1, DaemonProviderProbeResponseV1, DaemonProviderTeamCredentialRequestPolicySupportV1, DaemonProviderTeamCredentialRequestPolicySupportRequestV1, DaemonProviderTeamCredentialRequestPolicySupportResponseV1, DaemonProviderModelSettingsMutationRequestV1, DaemonProviderModelSettingsMutationResponseV1, DaemonProviderTeamCredentialResourceTestCandidateRequestV1, DaemonProviderTeamCredentialResourceTestCandidateResponseV1, DaemonProviderTeamCredentialBrokerEligibilityRequestV1, DaemonProviderTeamCredentialBrokerEligibilityResponseV1 } from '@happier-dev/protocol/rpc/providers';
import type { TeamCredentialSourceBindingV1 } from '@happier-dev/protocol/teams';
import { DaemonProviderModelProjectionRequestV1Schema, DaemonProviderModelProjectionResponseV1Schema, DaemonProviderTeamCredentialResourceTestCandidateResponseV1Schema, DaemonProviderTeamCredentialBrokerEligibilityResponseV1Schema } from '@happier-dev/protocol/rpc/providers';
import type { ProviderContributionRegistryView, ProviderEndpointDnsEvidence } from '@/providers/registry';
import { resolveProviderConnectionForMachine } from '@/providers/registry';
import { getProviderContribution } from '@/providers/registry/lookup';
import { readProviderModelNameCatalog, resolveProviderContributionRegistryView } from '@/providers/registry/contributions';
import { createProviderProbeHttpClient } from '@/providers/probe/client';
import { composeRuntimeProviderServices, type createRuntimeProviderServices, projectProviderCatalogContextRuntimeState, readProviderCatalogObserved } from '@/providers/probe/runtimeServices';
import type {
  RuntimeProviderOperationScope,
  ResolveContributedProviderCatalogParsers,
  RuntimeProviderPresentationResolutionBasis,
  RuntimeProviderServices,
} from '@/providers/probe/runtimeServices';
import type { ProviderRuntimeStateStore } from '@/providers/runtimeState';
import type { ActiveAccountSettingsSnapshot } from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import { createSavedSecretMaterializerFromSnapshotV1 } from '@/settings/secrets/savedSecretCatalog';
import type { RpcHandlerContext } from '@/api/rpc/types';

import {
  createProviderModelLoadHttpPort,
  createProviderModelLoadService,
  type ProviderModelLoadRequest,
  type ProviderModelUnloadRequest,
  type ProviderModelLoadResult,
} from './load';
import { createProviderModelLoadRpcHandler } from './rpc';
import { acquireAuthoritativePluginRuntimeRegistryLease } from '@/plugins/runtime/reload/runtimeLease';
import type { PluginRuntimeRegistryLease } from '@/plugins/runtime/reload/controller';
import { readLeasedAgentProviderBindingAdapter } from '@/plugins/runtime/providerBindings/adapter';
import {
  assembleProviderConnectionCatalog,
  projectProviderCatalogCurrentSelectionRecoveryRows,
  projectProviderCatalogForPicker,
} from '@/providers/catalog';
import type { ProviderCatalogRowPresentation, ProviderConnectionCatalog, ProviderConnectionCatalogRow } from '@/providers/catalog';
import { prepareProviderConnectionBindingCompatibility } from '@/providers/catalog/compatibility';
import { readCurrentManagedSourceModelCatalogs } from './catalog';
import { getActiveAccountSettingsSnapshot, getActiveAccountSettingsSnapshotLifetimeToken } from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import { readProviderProjectionSnapshot, readProviderSettingsForCli } from '@/providers/settings/read';
import { createInvocationSavedSecretOperationContextV1 } from '@/settings/secrets/savedSecretOperationContext';
import { prepareProviderConnectionsCatalogForCli, refreshProviderConnectionsCatalogForCli } from '@/providers/settings/hydrate';
import { configuration } from '@/configuration';
import type { ProviderModelSettingsMutationIntent } from '@/providers/connections';
import { resolveProviderModelPickerVisibility } from '@happier-dev/protocol/providers/catalog/modelPickerVisibility';
import {
  resolveProviderSpawnAuthorization,
  resolveProviderSpawnSelection,
} from '@/providers/spawn/resolve';
import { admitRuntimeProviderSavedSecret } from '@/providers/spawn/runtimeCredential';
import {
  resolveProviderRuntimeCatalogSelectionObservation,
  type ProviderRuntimeModelProjectionReader,
} from '@/providers/spawn/runtimeCatalog';
import {
  collectProviderConnectionDnsEvidence,
  collectProviderConnectionsDnsEvidence,
} from '@/providers/registry/dnsEvidence';
import {
  abandonProviderOperation,
  awaitAbortableWithinProviderOperation,
  awaitWithinProviderOperation,
  createProviderOperationLifetime,
  createProviderOperationPhaseObserver,
  observeProviderOperationPhase,
  ProviderOperationAbandonedError,
} from '@/providers/operationLifetime';
import { selectCurrentProviderEndpointHealthByTemplateId } from '@/providers/connections/runtimeSummary';
import { projectAgentProviderBrokerApplications, projectProviderBrokerApplication, resolveTeamCredentialPurposeProvider } from '@/providers/broker/applicationProjection';
import { isCpxBrokerApplication } from '@/providers/broker/teamCredentialBrokerSourceOwner';
import { projectProviderModelLoadCapability, resolveProviderSourceFacts } from '@/providers/registry/sourceFacts';
import { projectProviderModelReasoningForAgent, readProviderReasoningEffortOption } from '@happier-dev/protocol/providers/catalog/reasoningEffort';
import { activateAgentRuntimeContributionOnDemand } from '@/agent/runtime/registry/activationDemand';
import {
  indexAgentRoutingIdsByContributionIdentity,
  readAgentRoutingIdForContributionIdentity,
} from '@/plugins/projection/registry/agentRoutingIdentity';
import type { ResolvedContributionRegistry } from '@/plugins/projection/registry/types';
import {
  providerManagedPurposeBindingError,
  resolveManagedProviderPurposeBindingSnapshot,
  type ResolveManagedProviderPurposeBindingIntent,
} from '@/providers/managed/resolvePurposeBindingSnapshot';
import {
  isTeamCredentialSourceModelProjectionFailureV1,
  resolveTeamCredentialBrokerEligibility,
  resolveTeamCredentialResourceTestCandidate,
} from '@/providers/broker/resourceTestCandidate';
import { resolveAgentSpawnPurposeDeclarations } from '@/daemon/connectedServices/requestAuth/agentPurposeDeclarations';
import { projectConnectedServiceBindingsToQualifiedPurposeBindingSnapshot } from '@/daemon/connectedServices/requestAuth/firstPartyConnectedAccountRequestAuthAdapter';
import { buildQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contribution-identity';
import { projectConnectedAccountCatalog, projectCurrentConnectedAccountSourceCatalogs, readConnectedAccountModelCatalog, readConnectedAccountCatalogSources, readProviderConnectedAccountSessionBindings, type ResolveManagedProviderPurposeBindingIntentSelection } from './connectedAccountCatalog';
import { qualifySessionTeamCredentialProviderModels, selectSessionTeamCredentialProviderModel } from '@/providers/broker/sessionTeamCredentialProviderBinding';
import { readProviderConnectionSourceCatalog, projectProviderConnectionSourceCatalog, projectCurrentProviderConnectionBrokerCatalogs } from './providerConnectionSourceCatalog';
import type { ProviderSourceModelCatalogRequest, ProviderSourceModelCatalogResult } from './sourceCatalog';
import { createProviderSourceCatalogRevision } from './sourceCatalog';
import type { ProviderBrokerSourceApplicationBindingV1 } from '@happier-dev/protocol/providers/brokerRouteGrantV1';
import {
  createAccountScopedProviderModelProjectionReader,
  withLocalAdmittedProviderModelProjection,
  type AccountScopedProviderReadInput,
} from './remoteProjection';
import { createConnectedAccountModelObserver, projectManagedConnectedAccountModelCatalogs, readManagedObservedCatalogPurposes, type InvokeConnectedAccountNativeModels, type ObserveConnectedAccountSourceModels } from './connectedAccountModelObservation';
import { pickSharedPoolAccount, readTeamCredentialShareProviderError, type TeamCredentialShareAdmission } from '@/providers/broker/teamCredentialShareAdmission';
import { createTeamCredentialNativeSourceServices, type TeamCredentialNativeSourceContext } from './nativeProviderSource';
import { hasInstalledRuntimeAccountCustody, isCustodianMachineAdmission } from '@/daemon/lifecycle/requesterWorkAttribution';
import type { PrepareTeamCredentialNativeProviderSourceResult } from '@/providers/broker/teamCredentialNativeProviderSource';

export type ProviderModelManagementFeatureGate = Readonly<{
  isEnabled(featureId: 'providers' | 'providers.localModelManagement'): boolean;
}>;

/** Why nobody can use this shared connection now, in the words for the people it is shared with. */
function readSharedConnectionRefusal(observation: Awaited<ReturnType<typeof readProviderConnectionSourceCatalog>>): ProviderErrorV1 | null {
  if (observation.status !== 'success') return sharedConnectionErrorV1(observation.error);
  const { authorization } = observation.context.connection;
  return authorization.authorized ? null : sharedConnectionErrorV1(createProviderErrorV1(authorization.errorCode));
}

function leasedCatalogParserResolver(lease: PluginRuntimeRegistryLease): ResolveContributedProviderCatalogParsers {
  return async identity => {
    const acquired = await lease.registry.acquireProviderCatalogParsers?.(identity);
    return acquired ? Object.freeze({
      pluginId: identity.pluginId,
      parsersByFormat: acquired.parsersByFormat,
    }) : null;
  };
}

type TeamCredentialRequestPolicyProtocolKind =
  DaemonProviderTeamCredentialRequestPolicySupportV1['protocolKind'];

function resolveTeamCredentialRequestPolicyProtocolKind(
  protocol: ProviderWireProtocol,
): TeamCredentialRequestPolicyProtocolKind | null {
  if (protocol === 'openai-responses') return 'openai_responses';
  if (protocol === 'openai-chat') return 'openai_chat_completions';
  if (protocol === 'anthropic') return 'anthropic_messages';
  return null;
}

/** The wire projection carrying the already admitted descriptor; its response boundary parses it once. */
export type ProjectedTeamCredentialRequestPolicySupportV1 = Omit<DaemonProviderTeamCredentialRequestPolicySupportV1, 'descriptor'>
  & Readonly<{ descriptor: ProviderModelDescriptorV1 }>;

export function projectDaemonProviderTeamCredentialRequestPolicySupportV1(input: Readonly<{
  application: ProviderBrokerSourceApplicationBindingV1;
  sourceRevision: string;
  descriptor: ProviderModelDescriptorV1;
}>): ProjectedTeamCredentialRequestPolicySupportV1 | null {
  const protocolKind = resolveTeamCredentialRequestPolicyProtocolKind(input.application.protocol);
  if (protocolKind === null) return null;

  const reasoningOption = readProviderReasoningEffortOption(input.descriptor);
  const reasoningValues = reasoningOption?.options?.map((option) => option.value) ?? [];
  const reasoningEffort = reasoningOption
    ? {
        supported: true as const,
        allowedValues: reasoningValues,
        defaultValue: reasoningOption.currentValue,
      }
    : { supported: false as const };

  return {
    descriptor: input.descriptor,
    application: input.application,
    sourceRevision: input.sourceRevision,
    protocolKind,
    model: {
      canonicalId: input.descriptor.id,
      aliases: [...(input.descriptor.aliases ?? [])],
    },
    reasoningEffort,
  };
}

function resolveAgentRoutingIdForTarget(
  registry: Pick<ResolvedContributionRegistry, 'agentDefinitionsById'>,
  target: PersistedBackendTargetRefV2,
): string | null {
  if (target.kind === 'backend') return target.backendId;
  return readAgentRoutingIdForContributionIdentity(
    indexAgentRoutingIdsByContributionIdentity([...registry.agentDefinitionsById.values()]),
    target.identity,
  );
}

/** Host-private projection authority issued to one admitted Account consumer. */
export type RuntimeProviderAccountModelProjectionContext = Readonly<{
  admittedAccount?: Readonly<{ accountId: string; homeId: string }>;
  getAccountSettingsSnapshot(): ActiveAccountSettingsSnapshot | null;
  resolveManagedPurposeBindingIntent: ResolveManagedProviderPurposeBindingIntent;
  resolveManagedPurposeBindingIntentSelection?: ResolveManagedProviderPurposeBindingIntentSelection;
  listProviderConnectedAccountProfiles?: import('@/daemon/connectedServices/purposeBindings/createDaemonConnectedAccountPurposeBindingRuntime').DaemonConnectedAccountPurposeBindingRuntime['listCoordinatorAccounts'];
  invokeConnectedAccountNativeModels?: InvokeConnectedAccountNativeModels;
  observeConnectedAccountSourceModels?: ObserveConnectedAccountSourceModels;
  signal: AbortSignal;
  isCurrent(): boolean | Promise<boolean>;
  accountReadScope?: AccountScopedProviderReadInput;
  savedSecretOperationContext?: import('@/settings/secrets/savedSecretOperationContext').SavedSecretOperationContextV1;
  admittedPrimaryCredential?: RuntimeProviderOperationScope['admittedPrimaryCredential'];
  managedRuntimeAccount?: NonNullable<RuntimeProviderOperationScope['managedRuntimeAccount']>;
}>;

export function createProviderAccountOperationScope(context: RuntimeProviderAccountModelProjectionContext):
  Omit<RuntimeProviderOperationScope, 'lifetime'> & Pick<RuntimeProviderAccountModelProjectionContext, 'getAccountSettingsSnapshot'> {
  const operation = context.savedSecretOperationContext;
  const selected = operation?.selectedProviderConnection ? readProviderProjectionSnapshot(operation) : null;
  return { getAccountSettingsSnapshot: selected ? () => selected : context.getAccountSettingsSnapshot,
    resolveManagedPurposeBindingIntent: context.resolveManagedPurposeBindingIntent,
    isAccountCurrent: context.isCurrent,
    savedSecretOperationContext: context.savedSecretOperationContext ?? null,
    admittedPrimaryCredential: context.admittedPrimaryCredential,
    managedRuntimeAccount: context.managedRuntimeAccount ?? null,
    accountReadScope: context.accountReadScope ?? null,
    resolveManagedPurposeBindingIntentSelection: context.resolveManagedPurposeBindingIntentSelection,
    invokeConnectedAccountNativeModels: context.invokeConnectedAccountNativeModels,
    observeConnectedAccountSourceModels: context.observeConnectedAccountSourceModels };
}

export type RuntimeProviderModelManagementServices = Readonly<{
  batch: RuntimeProviderServices['batch'];
  batchForAccount(request: Parameters<RuntimeProviderServices['batchForAccount']>[0],
    context: RuntimeProviderAccountModelProjectionContext): ReturnType<RuntimeProviderServices['batchForAccount']>;
  probe: RuntimeProviderServices['probe'];
  /** A saved connection, or the one a form describes before saving. */
  probeForAccount(
    request: DaemonProviderProbeRequestV1 | Readonly<{ connectionId: string; machineId: string }>,
    context: RuntimeProviderAccountModelProjectionContext,
  ): Promise<DaemonProviderProbeResponseV1>;
  refreshUsage: RuntimeProviderServices['refreshUsage'];
  probeDraft: RuntimeProviderServices['probeDraft'];
  models: RuntimeProviderServices['models'];
  summary: RuntimeProviderServices['summary'];
  resolveCatalogContext: RuntimeProviderServices['resolveCatalogContext'];
  projectModels(
    request: DaemonProviderModelProjectionRequestV1,
    signal?: AbortSignal,
    context?: Pick<RpcHandlerContext, 'machineAdmission' | 'callerInputAuthorization' | 'localActionContext'>,
  ): Promise<DaemonProviderModelProjectionResponseV1>;
  projectModelsForAccount(
    request: DaemonProviderModelProjectionRequestV1,
    context: RuntimeProviderAccountModelProjectionContext,
  ): Promise<DaemonProviderModelProjectionResponseV1>;
  readSourceModelCatalogs(request: ProviderSourceModelCatalogRequest, signal?: AbortSignal): Promise<ProviderSourceModelCatalogResult>;
  prepareTeamCredentialNativeSource(
    request: z.input<typeof DaemonProviderModelProjectionRequestV1Schema>,
    signal?: AbortSignal,
  ): Promise<PrepareTeamCredentialNativeProviderSourceResult>;
  resolveTeamCredentialRequestPolicySupport(
    request: DaemonProviderTeamCredentialRequestPolicySupportRequestV1,
    signal?: AbortSignal,
  ): Promise<Exclude<DaemonProviderTeamCredentialRequestPolicySupportResponseV1, { status: 'success' }>
    | Readonly<{ status: 'success'; models: readonly ProjectedTeamCredentialRequestPolicySupportV1[] }>>;
  resolveTeamCredentialResourceTestCandidate(
    request: DaemonProviderTeamCredentialResourceTestCandidateRequestV1,
    signal?: AbortSignal,
  ): Promise<DaemonProviderTeamCredentialResourceTestCandidateResponseV1>;
  resolveTeamCredentialBrokerEligibility(
    request: DaemonProviderTeamCredentialBrokerEligibilityRequestV1,
    signal?: AbortSignal,
  ): Promise<DaemonProviderTeamCredentialBrokerEligibilityResponseV1>;
  resolveTeamCredentialBrokerSourceSelection(request: Readonly<{
    machineId: string;
    teamId: string;
    resourceId: string;
    expectedResourceRevision: number;
    source: Extract<TeamCredentialSourceBindingV1, { kind: 'provider_connection' }>;
    application: ProviderBrokerSourceApplicationBindingV1;
    modelId: string;
    sourceRevision: string;
    signal: AbortSignal;
  }>): Promise<Readonly<{
    endpointTemplateId: string;
    protocol: ProviderWireProtocol;
    credentialTransport: ProviderCredentialTransportV1;
  }> | null>;
  mutateModelSettings(
    request: DaemonProviderModelSettingsMutationRequestV1,
    signal?: AbortSignal,
  ): Promise<DaemonProviderModelSettingsMutationResponseV1>;
  resolveBindingStatus(
    request: DaemonProviderBindingStatusRequestV1,
    context?: Pick<RpcHandlerContext, 'signal' | 'reportOperationDiagnostics'>,
  ): Promise<DaemonProviderBindingStatusResponseV1>;
  resolveBindingStatusForAccount(
    request: DaemonProviderBindingStatusRequestV1,
    context: RuntimeProviderAccountModelProjectionContext,
  ): Promise<DaemonProviderBindingStatusResponseV1>;
  runtimeStore: ProviderRuntimeStateStore;
  probeInfrastructure: RuntimeProviderServices['probeInfrastructure'];
  observeConnectedAccountSourceModels?: ObserveConnectedAccountSourceModels;
  loadModel(input: ProviderModelLoadRequest): Promise<ProviderModelLoadResult>;
  cancelModelLoad(input: ProviderModelLoadRequest): Promise<ProviderModelLoadResult>;
  unloadModel(input: ProviderModelUnloadRequest): Promise<ProviderModelLoadResult>;
  modelLoadForAccount(
    request: Extract<import('@happier-dev/protocol/rpc/providers').DaemonProviderModelLoadRequestV1, { action: 'load' | 'cancel' }>,
    context: RuntimeProviderAccountModelProjectionContext,
  ): Promise<ProviderModelLoadResult>;
  rpcHandler: ReturnType<typeof createProviderModelLoadRpcHandler>;
}>;

export function resolveProviderManualModelCatalog(
  registry: ProviderContributionRegistryView,
  source: Readonly<
    | { kind: 'custom'; template: Readonly<{ catalog: ProviderCatalogDeclarationV1 }> }
    | { kind: 'contribution'; contributionKey: string }
  >,
) {
  return source.kind === 'custom'
    ? source.template.catalog
    : getProviderContribution(registry, source.contributionKey)?.definition.catalog;
}

/**
 * Canonical daemon composition for provider probing, catalog reads, and the
 * explicit local-model load action. The caller supplies identity and shared
 * host owners only; endpoint, descriptor, credential, request body, and grant
 * facts are always re-derived inside the provider runtime.
 */
export function createRuntimeProviderModelManagementServices(input: Readonly<{
  machineId: string;
  featureGate: ProviderModelManagementFeatureGate;
  happyHomeDir?: string;
  resolveSharedGateway?: import('@/plugins/runtime/invocation/services/managedServicesAdapter').ResolveSharedManagedProviderGatewayBinding;
  registry?: ProviderContributionRegistryView;
  secretSources?: Parameters<typeof createRuntimeProviderServices>[0]['secretSources'];
  resolveRegistry?: () => ProviderContributionRegistryView | Promise<ProviderContributionRegistryView>;
  getAccountSettingsSnapshot?: () => ActiveAccountSettingsSnapshot | null;
  teamCredentialNativeSource?: TeamCredentialNativeSourceContext;
  /** Absent only where no Home can name one of this Account's shares. */
  teamCredentialShareAdmission?: Pick<TeamCredentialShareAdmission, 'admit'>;
  runtimeStore?: ProviderRuntimeStateStore;
  resolveAddresses?: (hostname: string) => Promise<readonly string[]>;
  localCandidateUrlsByConnectionId?: Parameters<typeof createRuntimeProviderServices>[0]['localCandidateUrlsByConnectionId'];
  client?: ReturnType<typeof createProviderProbeHttpClient>;
  modelSettingsMutation(
    intent: ProviderModelSettingsMutationIntent,
  ): Promise<DaemonProviderModelSettingsMutationResponseV1>;
  acquireRuntimeLease?: () => Promise<PluginRuntimeRegistryLease>;
  localCatalogFallback?: Parameters<typeof createRuntimeProviderServices>[0]['localCatalogFallback'];
  managedCatalogRuntime?: Parameters<
    typeof createRuntimeProviderServices
  >[0]['managedCatalogRuntime'];
  resolveManagedPurposeBindingIntent?: ResolveManagedProviderPurposeBindingIntent;
  resolveManagedPurposeBindingIntentSelection?: ResolveManagedProviderPurposeBindingIntentSelection;
  connectedAccountUsage?: Parameters<typeof createRuntimeProviderServices>[0]['connectedAccountUsage'];
  invokeConnectedAccountNativeModels?: InvokeConnectedAccountNativeModels;
  observeConnectedAccountSourceModels?: ObserveConnectedAccountSourceModels;
  readConnectedPoolBrokerSelection?: import('./connectedAccountCatalog').ReadConnectedPoolBrokerSelection;
  readPoolTeamModels?: import('./connectedAccountCatalog').ReadPoolTeamModels;
  listProviderConnectedAccountProfiles?: RuntimeProviderAccountModelProjectionContext['listProviderConnectedAccountProfiles'];
  observeConnectedAccountTargetAvailability?: import('@/daemon/connectedServices/purposeBindings/createDaemonConnectedAccountPurposeBindingRuntime').DaemonConnectedAccountPurposeBindingRuntime['observeTargetAvailability'];
  readConnectedAccountCatalogCustodianMachineId?: (signal: AbortSignal) => string | undefined | Promise<string | undefined>;
  readModelProjection?: ProviderRuntimeModelProjectionReader;
  openTeamDirect?: Parameters<typeof createRuntimeProviderServices>[0]['openTeamDirect'];
}>): RuntimeProviderModelManagementServices {
  const readAdmittedSnapshot = async (context?: RuntimeProviderAccountModelProjectionContext, signal?: AbortSignal, reobserve = true) => {
    const readSnapshot = context?.getAccountSettingsSnapshot
      ?? input.getAccountSettingsSnapshot ?? getActiveAccountSettingsSnapshot;
    const captured = readSnapshot();
    if (!captured?.scopeKey) return null;
    // An issued Account context cannot hydrate the ambient Account's catalog.
    if (context && captured.providerConnectionsCatalog?.status !== 'ready') return null;
    const catalog = captured.providerConnectionsCatalog?.status === 'ready' && (context || input.getAccountSettingsSnapshot)
      ? captured.providerConnectionsCatalog
      : await (!reobserve || context || input.getAccountSettingsSnapshot ? prepareProviderConnectionsCatalogForCli
        : refreshProviderConnectionsCatalogForCli)({ expectedScopeKey: captured.scopeKey, signal });
    const snapshot = readSnapshot();
    return catalog.status === 'ready' && snapshot?.scopeKey === captured.scopeKey
      ? snapshot : null;
  };
  const client = input.client ?? createProviderProbeHttpClient({});
  const { services: sharedRuntime, admitted: admittedRuntime } = composeRuntimeProviderServices({
    ...(input.resolveSharedGateway ? { resolveSharedGateway: input.resolveSharedGateway } : {}),
    machineId: input.machineId,
    featureGate: input.featureGate,
    client,
    ...(input.happyHomeDir ? { happyHomeDir: input.happyHomeDir } : {}),
    ...(input.registry ? { registry: input.registry } : {}),
    ...(input.secretSources ? { secretSources: input.secretSources } : {}),
    ...(input.resolveRegistry ? { resolveRegistry: input.resolveRegistry } : {}),
    ...(input.acquireRuntimeLease ? { acquireRuntimeLease: input.acquireRuntimeLease } : {}),
    ...(input.getAccountSettingsSnapshot
      ? { getAccountSettingsSnapshot: input.getAccountSettingsSnapshot }
      : {}),
    ...(input.runtimeStore ? { runtimeStore: input.runtimeStore } : {}),
    ...(input.resolveAddresses ? { resolveAddresses: input.resolveAddresses } : {}),
    ...(input.localCandidateUrlsByConnectionId
      ? { localCandidateUrlsByConnectionId: input.localCandidateUrlsByConnectionId }
      : {}),
    ...(input.localCatalogFallback ? { localCatalogFallback: input.localCatalogFallback } : {}),
    ...(input.managedCatalogRuntime
      ? { managedCatalogRuntime: input.managedCatalogRuntime }
      : {}),
    ...(input.resolveManagedPurposeBindingIntent
      ? {
          resolveManagedPurposeBindingIntent:
            input.resolveManagedPurposeBindingIntent,
        }
      : {}),
    ...(input.openTeamDirect ? { openTeamDirect: input.openTeamDirect } : {}),
    ...(input.connectedAccountUsage ? { connectedAccountUsage: input.connectedAccountUsage } : {}),
    readManagedModelCatalogs: async ({ machineId, source, scope, signal: callerSignal }) => {
      if (!scope?.registry) return { ok: true, modelCatalogs: [] };
      const { registry } = scope;
      const purposes = readManagedObservedCatalogPurposes(registry, source.purposeBindings);
      if (!purposes.length) return { ok: true, modelCatalogs: [] };
      const signal = callerSignal ?? scope.lifetime.signal ?? new AbortController().signal;
      const scoped = Boolean(scope.getAccountSettingsSnapshot);
      const resolveSelection = scoped ? scope.resolveManagedPurposeBindingIntentSelection : input.resolveManagedPurposeBindingIntentSelection;
      const unavailable = () => ({ ok: false as const, error: createProviderErrorV1('provider_catalog_unavailable', { machineId }) });
      if (!resolveSelection) return unavailable();
      const observeModels = createConnectedAccountModelObserver({ registry,
        invoke: scoped ? scope.invokeConnectedAccountNativeModels : input.invokeConnectedAccountNativeModels,
        observe: scoped ? scope.observeConnectedAccountSourceModels : input.observeConnectedAccountSourceModels,
        resolveContributedCatalogParsers: scope.resolveContributedCatalogParsers });
      const catalogs = await Promise.all(purposes.map(async ({ provider, family, purpose, target, endpointTemplateId }) => {
        const catalog = await readConnectedAccountModelCatalog({ registry, provider, purpose: purpose.purpose, endpointTemplateId,
          request: { machineId, connectedAccountTarget: target, sourceCatalog: true, forceRefresh: scope.forceRefresh },
          resolveSelection, observeModels, signal });
        const supportsStaticFallback = Boolean(family.staticModels?.length);
        if (catalog.error) return catalog.error.code === 'provider_catalog_unavailable' && supportsStaticFallback
          ? null : { ok: false as const, error: catalog.error };
        const group = catalog.groups.find(group => group.catalogObserved);
        if (!await catalog.isCurrent()) return unavailable();
        if (!group || group.rows.some(row => row.catalog.stale)) return supportsStaticFallback ? null : unavailable();
        return { ok: true as const, observation: { ...group, purpose } };
      }));
      const observations = [];
      for (const catalog of catalogs) {
        if (!catalog) continue;
        if (!catalog.ok) return catalog;
        observations.push(catalog.observation);
      }
      return { ok: true, modelCatalogs: projectManagedConnectedAccountModelCatalogs(observations) };
    },
    modelLoadEnabled: () => input.featureGate.isEnabled('providers.localModelManagement'),

  });
  const sourceRuntime = {
    ...admittedRuntime,
    probeInfrastructure: sharedRuntime.probeInfrastructure,
    runtimeStore: sharedRuntime.runtimeStore,
  };
  const resolveManagementRegistry = async (): Promise<ProviderContributionRegistryView> => {
    if (input.registry) return input.registry;
    if (input.resolveRegistry) return input.resolveRegistry();
    const lease = input.acquireRuntimeLease
      ? await input.acquireRuntimeLease()
      : await acquireAuthoritativePluginRuntimeRegistryLease({
          happyHomeDir: input.happyHomeDir ?? configuration.happyHomeDir,
        });
    try {
      if (typeof lease.registry.generation !== 'number') {
        throw new TypeError('Authoritative Provider registry is missing its generation');
      }
      return resolveProviderContributionRegistryView(
        lease.registry.contributes,
        lease.registry.generation,
        lease.registry.readPluginOccurrenceId,
      );
    } finally {
      await lease.release();
    }
  };
  const service = createProviderModelLoadService({
    isFeatureEnabled: () => input.featureGate.isEnabled('providers.localModelManagement'),
    readAccountScopeKey: () => (input.getAccountSettingsSnapshot ?? getActiveAccountSettingsSnapshot)()?.scopeKey,
    authorization: sharedRuntime.modelLoadAuthorization,
    catalog: sharedRuntime.modelLoadCatalog,
    http: createProviderModelLoadHttpPort(client),
  });
  const rpcHandler = createProviderModelLoadRpcHandler({
    machineId: input.machineId,
    loadNow: service.loadNow,
    cancelNow: service.cancelNow,
    unloadNow: service.unloadNow,
  });
  const readAdmittedSourceModelCatalogs: RuntimeProviderModelManagementServices['readSourceModelCatalogs'] = async (request, signal) => {
    signal?.throwIfAborted();
    if (request.machineId !== input.machineId) return { status: 'error', error: createProviderErrorV1('provider_not_enabled_on_machine') };
    const lifetime = createProviderOperationLifetime({ signal });
    const pendingLease = input.acquireRuntimeLease ? input.acquireRuntimeLease()
      : acquireAuthoritativePluginRuntimeRegistryLease({ happyHomeDir: input.happyHomeDir ?? configuration.happyHomeDir });
    let lease: Awaited<typeof pendingLease>;
    try { lease = await awaitWithinProviderOperation(pendingLease, lifetime); }
    catch (error) {
      void pendingLease.then(late => late.release(), () => {});
      throw error;
    }
    try {
      const registry = resolveProviderContributionRegistryView(lease.registry.contributes, lease.registry.generation, lease.registry.readPluginOccurrenceId);
      if (request.source.kind === 'provider_connection') {
        const snapshot = await awaitWithinProviderOperation(readAdmittedSnapshot(undefined, signal, false), lifetime);
        if (!snapshot) return { status: 'error', error: createProviderErrorV1('provider_authorization_changed') };
        const observation = await readProviderConnectionSourceCatalog({ machineId: request.machineId,
          source: { connectionId: request.source.connectionId, expectedConnectionSecurityFingerprint: request.source.connectionSecurityFingerprint },
          snapshot, registry, runtime: sourceRuntime, lifetime, readAdmittedSnapshot: () => readAdmittedSnapshot(undefined, signal, false),
          resolveAddresses: input.resolveAddresses, refreshPolicy: request.refreshPolicy, forceRefresh: request.forceRefresh });
        const refusal = readSharedConnectionRefusal(observation);
        if (observation.status !== 'success') return { status: 'error', error: refusal ?? observation.error };
        if ((input.getAccountSettingsSnapshot ?? getActiveAccountSettingsSnapshot)()?.scopeKey !== snapshot.scopeKey) {
          return { status: 'error', error: createProviderErrorV1('provider_authorization_changed') };
        }
        if (refusal) return { status: 'error', error: refusal };
        return projectCurrentProviderConnectionBrokerCatalogs({ observation, registry, application: request.application });
      }
      const resolveSelection = input.resolveManagedPurposeBindingIntentSelection;
      if (!resolveSelection) return { status: 'error', error: createProviderErrorV1('provider_catalog_unavailable') };
      const savedPurpose = request.source.kind === 'connected_account' ? request.source.providerPurpose : undefined;
      const provider = savedPurpose
        ? resolveTeamCredentialPurposeProvider({ registry, purpose: savedPurpose, application: request.application })
        : readProviderConnectionBrokerImplementation(registry, request.application?.implementationIdentity);
      if (!provider || (!savedPurpose && request.application && !isCpxBrokerApplication(registry, request.application))) {
        return { status: 'error', error: createProviderErrorV1('provider_incompatible_with_agent') };
      }
      const invoke = input.invokeConnectedAccountNativeModels;
      const observe = input.observeConnectedAccountSourceModels;
      const projection = await awaitWithinProviderOperation(readConnectedAccountModelCatalog({ registry, resolveSelection, signal,
        provider, purpose: savedPurpose?.purpose, readBrokerSelection: input.readConnectedPoolBrokerSelection,
        pickPoolAccount: request.pickPoolAccount, poolModel: request.poolModel, acquireIfMissing: request.acquireIfMissing,
        request: { machineId: request.machineId, connectedAccountTarget: request.source.target,
          application: request.application, agentTargetKey: request.application?.agentTargetKey,
          refreshPolicy: request.refreshPolicy, forceRefresh: request.forceRefresh },
        ...(invoke || observe ? { observeModels: createConnectedAccountModelObserver({ registry, invoke, observe,
          resolveContributedCatalogParsers: leasedCatalogParserResolver(lease) }) } : {}),
      }), lifetime);
      if (projection.error) return { status: 'error', error: projection.error };
      if (projection.groups.length === 0 || !await awaitWithinProviderOperation(projection.isCurrent(), lifetime)) {
        return { status: 'error', error: createProviderErrorV1('provider_catalog_unavailable') };
      }
      return projectCurrentConnectedAccountSourceCatalogs(projection.groups, Boolean(request.pickPoolAccount));
    } catch (error) {
      if (isConnectedAccountSourceReconnectRequiredError(error)) return { status: 'error',
        error: createProviderErrorV1(CONNECTED_SERVICE_UX_DIAGNOSTIC_CODES.connectedServiceCredentialReconnectRequired) };
      throw error;
    } finally { await lease.release(); }
  };
  const readSourceModelCatalogs: RuntimeProviderModelManagementServices['readSourceModelCatalogs'] = async (request, signal) => {
    signal?.throwIfAborted();
    if (!input.featureGate.isEnabled('providers')) return { status: 'error', error: createProviderErrorV1('provider_feature_disabled') };
    return readAdmittedSourceModelCatalogs(request, signal);
  };
  const projectModelsFromCurrentSource = async (
    request: DaemonProviderModelProjectionRequestV1,
    accountContext?: RuntimeProviderAccountModelProjectionContext,
    signal?: AbortSignal,
    observeSnapshot?: (signal?: AbortSignal) => ReturnType<typeof readAdmittedSnapshot>,
    rpcContext?: Pick<RpcHandlerContext, 'machineAdmission' | 'callerInputAuthorization' | 'localActionContext'>,
    sourceDelivery?: 'vendor-native',
  ): Promise<DaemonProviderModelProjectionResponseV1> => {
    const foreignRequester = !hasInstalledRuntimeAccountCustody(rpcContext?.machineAdmission,
      rpcContext?.callerInputAuthorization, rpcContext?.localActionContext?.externalActionExecutionAuthorization);
    // Shared workers supply Agent compatibility, never their custodian's
    // private Provider catalog. Source selectors must not reach an earlier
    // catalog branch or silently fall back to ambient Account authority.
    if (foreignRequester && (!request.teamCredentialResources || request.connectedServices || request.providerConnection || request.connectedAccountTarget
      || request.sourceCatalog || request.nativeSource || request.sourceConnectionId || request.application || request.includeDirectMaterialization)) {
      return { status: 'error', error: createProviderErrorV1('provider_authorization_changed', { machineId: request.machineId }) };
    }
    const sourceProjection = Boolean(request.connectedAccountTarget && request.sourceCatalog);
    if (request.machineId !== input.machineId) {
      return DaemonProviderModelProjectionResponseV1Schema.parse({
        status: 'error',
        error: createProviderErrorV1('provider_not_enabled_on_machine', { machineId: request.machineId }),
      });
    }

    if (request.nativeSource) {
      if (accountContext) return { status: 'error', error: createProviderErrorV1('provider_authorization_changed') };
      return nativeSourceServices.projectModels(request, signal);
    }

    const localModelManagementEnabled = input.featureGate.isEnabled('providers.localModelManagement');
    const target = parseBackendTargetKeyV2(request.agentTargetKey);
    // Source visibility is discovery policy, never Team/broker/route authorization.
    const routeConsumer = Boolean(request.connectedServices || request.providerConnection || request.connectedAccountTarget
      || request.application || request.includeTeamCredentialRequestPolicySupport);
    // A combined picker reads selected managed sources without changing the saved
    // connection catalog's ordinary picker visibility.
    const savedConnectionsRouteConsumer = Boolean(request.providerConnection || request.connectedAccountTarget
      || request.application || request.includeTeamCredentialRequestPolicySupport);
    const operationLifetime = createProviderOperationLifetime({
      signal: accountContext?.signal ?? signal,
    });
    const isAccountCurrent = async () => !accountContext || (
      !accountContext.signal.aborted
      && await awaitWithinProviderOperation(Promise.resolve(accountContext.isCurrent()), operationLifetime)
      && !accountContext.signal.aborted
    );
    let snapshot: Awaited<ReturnType<typeof readAdmittedSnapshot>> = null;
    // Purpose/catalog admission can update another private catalog or its
    // cleanup report. Only the captured settings and Provider authority can
    // invalidate this projection's snapshot basis.
    const isAccountSnapshotCurrent = (admitted = snapshot) => {
      if (!accountContext) return true;
      const current = accountContext.getAccountSettingsSnapshot();
      return current !== null && admitted !== null && current.scopeKey === admitted.scopeKey;
    };
    try {
      if (!await isAccountCurrent()) {
        return { status: 'error', error: createProviderErrorV1('provider_authorization_changed', { machineId: request.machineId }) };
      }
      if (!foreignRequester && !sourceProjection && !request.teamCredentialResources) {
        // Selected native sources use Account preferences and purpose custody;
        // they do not require a personal Provider connection catalog.
        snapshot = request.connectedServices
          ? (accountContext?.getAccountSettingsSnapshot ?? input.getAccountSettingsSnapshot ?? getActiveAccountSettingsSnapshot)()
          : await awaitWithinProviderOperation(observeSnapshot
            ? observeSnapshot(operationLifetime.signal)
            : readAdmittedSnapshot(accountContext, operationLifetime.signal, routeConsumer), operationLifetime);
      }
    } catch (error) {
      if (error instanceof ProviderOperationAbandonedError && error.reason !== 'cancelled') {
        return { status: 'error', error: createProviderErrorV1('provider_catalog_unavailable', { machineId: request.machineId }) };
      }
      throw error;
    }
    if (!request.includeSavedConnections && !snapshot && !foreignRequester && !sourceProjection && !request.teamCredentialResources) {
      return { status: 'error', error: createProviderErrorV1('provider_settings_invalid', { machineId: request.machineId }) };
    }
    const pendingLease = input.acquireRuntimeLease
      ? input.acquireRuntimeLease()
      : acquireAuthoritativePluginRuntimeRegistryLease({
          happyHomeDir: input.happyHomeDir ?? configuration.happyHomeDir,
        });
    let lease: Awaited<typeof pendingLease>;
    try {
      lease = await awaitWithinProviderOperation(pendingLease, operationLifetime);
    } catch (error) {
      void pendingLease.then((lateLease) => lateLease.release(), () => {});
      if (error instanceof ProviderOperationAbandonedError && error.reason !== 'cancelled') {
        return {
          status: 'error',
          error: createProviderErrorV1('agent_timeout', {
            machineId: request.machineId,
          }),
        };
      }
      throw error;
    }
    let managedSourceProjectionPromise: Promise<DaemonProviderModelProjectionResponseV1> | null = null;
    let savedSectionStarted = false;
    try {
      if (typeof lease.registry.generation !== 'number') {
        return {
          status: 'error',
          error: createProviderErrorV1('agent_unavailable', {
            machineId: request.machineId,
          }),
        };
      }
      if (request.sourceCatalog && request.providerConnection && snapshot) {
        const registry = resolveProviderContributionRegistryView(lease.registry.contributes,
          lease.registry.generation, lease.registry.readPluginOccurrenceId);
        const observation = await readProviderConnectionSourceCatalog({ machineId: request.machineId,
          source: request.providerConnection, snapshot, registry, runtime: sourceRuntime, lifetime: operationLifetime,
          readAdmittedSnapshot: () => readAdmittedSnapshot(accountContext, operationLifetime.signal, false),
          accountScope: {
            resolveContributedCatalogParsers: leasedCatalogParserResolver(lease),
            ...(accountContext ? {
              getAccountSettingsSnapshot: accountContext.getAccountSettingsSnapshot,
              resolveManagedPurposeBindingIntent: accountContext.resolveManagedPurposeBindingIntent,
              isAccountCurrent: accountContext.isCurrent,
              savedSecretOperationContext: accountContext.savedSecretOperationContext ?? null,
              managedRuntimeAccount: accountContext.managedRuntimeAccount ?? null,
            } : {}),
          },
          resolveAddresses: input.resolveAddresses, refreshPolicy: request.refreshPolicy, forceRefresh: request.forceRefresh });
        if (observation.status === 'error') return observation;
        if (!await isAccountCurrent() || !isAccountSnapshotCurrent()) {
          return { status: 'error', error: createProviderErrorV1('provider_authorization_changed') };
        }
        const projected = projectProviderConnectionSourceCatalog({ observation, registry, request,
          localModelManagementEnabled,
          delivery: sourceDelivery ?? (request.includeDirectMaterialization ? 'direct' : 'brokered') });
        if (projected.status !== 'success' || !request.includeTeamCredentialRequestPolicySupport) return projected;
        return DaemonProviderModelProjectionResponseV1Schema.parse({ ...projected,
          groups: projected.groups.map(group => ({ ...group, rows: group.rows.map(row => ({ ...row,
            requestPolicySupport: row.application ? projectDaemonProviderTeamCredentialRequestPolicySupportV1({
              application: row.application, sourceRevision: group.sourceRevision!, descriptor: row.descriptor,
            }) ?? undefined : undefined,
          })) })) });
      }
      const agentId = sourceProjection ? null : resolveAgentRoutingIdForTarget(lease.registry.contributes, target);
      if (!agentId && !sourceProjection) {
        return {
          status: 'error',
          error: createProviderErrorV1('agent_unavailable', {
            machineId: request.machineId,
          }),
        };
      }
      try {
        if (agentId) {
          await awaitWithinProviderOperation(
            activateAgentRuntimeContributionOnDemand(lease.registry, agentId),
            operationLifetime,
          );
        }
      } catch (error) {
        if (error instanceof ProviderOperationAbandonedError && error.reason !== 'cancelled') {
          return {
            status: 'error',
            error: createProviderErrorV1('agent_timeout', {
              machineId: request.machineId,
            }),
          };
        }
        throw error;
      }
      const adapter = agentId ? readLeasedAgentProviderBindingAdapter({ lease, agentId }) : null;
      if (request.teamCredentialResources) {
        const resources = await Promise.all(request.teamCredentialResources.map(async resource => {
          const providerModels = resource.providerModels.filter(model => model.selection.agentTargetKey === request.agentTargetKey);
          const qualified = await qualifySessionTeamCredentialProviderModels({ resource: { ...resource, providerModels },
            lease, agentId: agentId!, signal: operationLifetime.signal });
          const byModel = new Map<string, typeof qualified.providerModels>();
          for (const model of qualified.providerModels) {
            const rows = byModel.get(model.selection.modelId) ?? [];
            rows.push(model);
            byModel.set(model.selection.modelId, rows);
          }
          return { ...qualified, providerModels: [...byModel].map(([modelId, rows]) =>
            selectSessionTeamCredentialProviderModel({ resource: { ...qualified, providerModels: rows }, agentTargetKey: request.agentTargetKey, modelId })
              ?? { ...rows[0]!, availability: 'policy_denied' as const,
                deliveryUnavailableReason: rows[0]!.deliveryUnavailableReason ?? 'provider_catalog_unavailable' as const }) };
        }));
        return DaemonProviderModelProjectionResponseV1Schema.parse({ status: 'success', agentTargetKey: request.agentTargetKey,
          groups: [], teamCredentialResources: resources });
      }
      if (!adapter && !sourceProjection && !request.includeSavedConnections) {
        return { status: 'success', agentTargetKey: request.agentTargetKey, groups: [] };
      }
      const registry = resolveProviderContributionRegistryView(
        lease.registry.contributes,
        lease.registry.generation,
        lease.registry.readPluginOccurrenceId,
      );
      const managedSnapshot = snapshot;
      const projectManagedSources = async (): Promise<DaemonProviderModelProjectionResponseV1> => {
        // A Connected Account/Pool catalog belongs to its declared upstream
        // purpose, independently of any saved Gateway configuration. Taking this
        // branch before connection resolution prevents a second competing
        // catalog, DNS work, or a managed-process probe for the same source.
        // Source-only reads use purpose selection/currentness and declarations;
        // an unrelated personal Provider catalog cannot admit or withhold them.
        try {
          if (!adapter && !sourceProjection) return { status: 'success', agentTargetKey: request.agentTargetKey, groups: [] };
          const resolveSelection = accountContext
            ? accountContext.resolveManagedPurposeBindingIntentSelection
            : input.resolveManagedPurposeBindingIntentSelection;
          const unavailable = () => ({ status: 'error' as const,
            error: createProviderErrorV1('provider_catalog_unavailable', { machineId: request.machineId }) });
          if (!resolveSelection || request.providerConnection || request.sourceConnectionId) return unavailable();
          const invokeNative = accountContext ? accountContext.invokeConnectedAccountNativeModels : input.invokeConnectedAccountNativeModels;
          // The Account that keeps this computer reads its own accounts, also when a request names it.
          const admission = accountContext?.savedSecretOperationContext?.machineAdmission;
          const ownsComputer = !accountContext || Boolean(admission && isCustodianMachineAdmission(admission));
          const observe = ownsComputer
            ? input.observeConnectedAccountSourceModels : accountContext.observeConnectedAccountSourceModels;
          const sources: {
            target: NonNullable<typeof request.connectedAccountTarget>;
            agentPurpose?: Parameters<typeof projectConnectedAccountCatalog>[0]['agentPurpose'];
            provider?: Parameters<typeof projectConnectedAccountCatalog>[0]['provider'];
            sessionPurpose?: Parameters<typeof projectConnectedAccountCatalog>[0]['sessionPurpose'];
            catalogPurpose?: string;
          }[] = [];
          if (request.connectedServices) {
            const purpose = request.connectedAccountSourcePurpose;
            const declared = !purpose && agentId ? resolveAgentSpawnPurposeDeclarations({
              contributions: lease.registry.contributes, agentId, sessionSource: 'local',
            }) : null;
            if (declared) {
              const selected = projectConnectedServiceBindingsToQualifiedPurposeBindingSnapshot({
                consumer: declared.consumer, declarations: declared.declarations, bindings: request.connectedServices,
              });
              for (const binding of selected.bindings) {
                const agentPurpose = declared.declarations.find(declaration => declaration.purpose === binding.purpose.purpose);
                if (agentPurpose && (binding.target.kind === 'account' || binding.target.kind === 'group')) {
                  sources.push({ target: binding.target, agentPurpose });
                }
              }
            }
            if (request.mode !== 'native_inventory') {
              for (const { provider, binding } of readProviderConnectedAccountSessionBindings({
                registry, connectedServices: request.connectedServices, purpose,
              })) {
                if (binding.target.kind === 'account' || binding.target.kind === 'group') {
                  sources.push({ target: binding.target, provider, sessionPurpose: binding.purpose });
                }
              }
              const listProfiles = accountContext
                ? accountContext.listProviderConnectedAccountProfiles
                : input.listProviderConnectedAccountProfiles;
              if (!purpose && adapter && listProfiles) {
                const inventories = new Map<string, ReturnType<typeof listProfiles>>();
                const discoveries: Array<Promise<(typeof sources)[number] | null>> = [];
                let serviceEntries: ReturnType<typeof connectedAccountProjectionFamily.project>['entriesById'] | undefined;
                const now = Date.now();
                for (const provider of registry.providersByContributionKey.values()) {
                  for (const declaration of provider.connectedAccountDeclarations?.connectedAccounts ?? []) {
                    if (sources.some(source => source.provider === provider && source.sessionPurpose?.purpose === declaration.purpose)
                      || !provider.definition.endpointTemplates.some(endpoint =>
                        declaration.endpointTemplateIds?.includes(endpoint.id) && adapter.support.acceptsProtocols.includes(endpoint.protocol))) continue;
                    const serviceKey = buildQualifiedPluginContributionKey(declaration.service);
                    if (Object.hasOwn(request.connectedServices.bindingsByServiceId, serviceKey)) continue;
                    let inventory = inventories.get(serviceKey);
                    if (!inventory) {
                      serviceEntries ??= connectedAccountProjectionFamily.project({ generation: 0, registry: lease.registry.contributes }).entriesById;
                      const service = readLeasedConnectedAccountService(lease, declaration.service, serviceEntries);
                      if (service?.availability !== 'available') continue;
                      inventory = listProfiles(operationLifetime.signal, service.service).then(rows => rows.filter(profile =>
                        isQualifiedConnectedAccountProfileUsableV4({ profile, authentication: service.authentication, now })));
                      inventories.set(serviceKey, inventory);
                    }
                    discoveries.push(inventory.then((rows): (typeof sources)[number] | null => {
                      const profiles = rows.filter(profile =>
                        !readConnectedServiceCredentialKindRefusal(profile.kind, declaration.credentialKinds, 'provider'));
                      return profiles.length === 1
                        ? { provider, sessionPurpose: { consumer: provider.identity, purpose: declaration.purpose },
                            target: { kind: 'account', account: profiles[0]!.ref } }
                        : null;
                    }));
                  }
                }
                for (const discovered of await awaitWithinProviderOperation(Promise.all(discoveries), operationLifetime)) {
                  if (discovered) sources.push(discovered);
                }
              }
            }
          } else if (request.connectedAccountTarget) {
            const purpose = request.connectedAccountSourcePurpose;
            const provider = purpose ? resolveTeamCredentialPurposeProvider({ registry, purpose, application: request.application }) : undefined;
            if (purpose && !provider) return { status: 'error', error: createProviderErrorV1('provider_incompatible_with_agent') };
            sources.push({ target: request.connectedAccountTarget, provider: provider ?? undefined, catalogPurpose: purpose?.purpose });
          }
          const share = request.connectedPoolShare;
          const shareTarget = request.connectedAccountTarget;
          const shareAdmission = input.teamCredentialShareAdmission;
          if (share && (!shareAdmission || shareTarget?.kind !== 'group')) {
            return { status: 'error', error: createProviderErrorV1('provider_catalog_unavailable') };
          }
          const pickPoolAccount = share && shareAdmission && shareTarget?.kind === 'group'
            ? pickSharedPoolAccount(await shareAdmission.admit({
              teamId: share.teamId, resourceId: share.resourceId, route: 'brokered',
              source: { v: 1, kind: 'connected_pool', target: shareTarget, poolIncarnation: share.poolIncarnation },
            }), { ...share, reportQuotaExhaustion: true }) : undefined;
          const readCatalogCustodian = input.readConnectedAccountCatalogCustodianMachineId;
          const catalogCustodianMachineId = !accountContext && sources.length > 0 && readCatalogCustodian
            ? await awaitAbortableWithinProviderOperation(async signal => readCatalogCustodian(signal), operationLifetime)
            : undefined;
          const groups: Awaited<ReturnType<typeof projectConnectedAccountCatalog>>['groups'] = [];
          const { connectedServices: _selectedServices, ...sourceRequest } = request;
          const observeModels = invokeNative || observe ? createConnectedAccountModelObserver({ registry,
            invoke: invokeNative, observe, resolveContributedCatalogParsers: leasedCatalogParserResolver(lease) }) : undefined;
          const projections = await awaitWithinProviderOperation(Promise.allSettled(sources.map(async source => {
            const projection = await projectConnectedAccountCatalog({
              request: { ...sourceRequest, connectedAccountTarget: source.target }, registry,
              agentPurpose: source.agentPurpose, provider: source.provider,
              sessionPurpose: source.sessionPurpose, purpose: source.catalogPurpose ?? source.sessionPurpose?.purpose,
              ...(adapter ? { support: adapter.support, adapterVersion: adapter.adapter.adapterVersion } : {}),
              resolveSelection, signal: operationLifetime.signal, observeModels, pickPoolAccount,
              ...(share && (share.modelId || share.sourceRevision) ? { poolModel: { modelId: share.modelId, sourceRevision: share.sourceRevision } } : {}),
              ...(!accountContext && sourceProjection && !request.includeDirectMaterialization
                ? { readBrokerSelection: input.readConnectedPoolBrokerSelection } : {}),
              ...(source.sessionPurpose && ownsComputer && input.readPoolTeamModels ? { readPoolTeamModels: (target, signal) =>
                input.readPoolTeamModels!({ target, applications: projectAgentProviderBrokerApplications({ registry,
                  agentTargetKey: request.agentTargetKey, acceptedProtocols: adapter?.support.acceptsProtocols ?? [] }), signal }) } : {}),
              ...(catalogCustodianMachineId ? { catalogCustodianMachineId, readModelProjection: input.readModelProjection } : {}),
            });
            return { projection, current: !projection.error && projection.groups.length > 0 && await projection.isCurrent() };
          })), operationLifetime);
          for (const result of projections) {
            if (result.status === 'rejected') throw result.reason;
            const { projection, current } = result.value;
            if (projection.error) return { status: 'error', error: projection.error,
              ...('teamCredentialReadiness' in projection ? { teamCredentialReadiness: projection.teamCredentialReadiness } : {}) };
            if (!current) return unavailable();
            groups.push(...projection.groups);
          }
          if (sources.length > 0 && (!await isAccountCurrent()
            || (accountContext && !sourceProjection && !isAccountSnapshotCurrent(managedSnapshot)))) {
            return unavailable();
          }
          return DaemonProviderModelProjectionResponseV1Schema.parse({
            status: 'success', agentTargetKey: request.agentTargetKey,
            groups: groups.map(group => ({ ...group, rows: group.rows.map(row => {
              const requestPolicySupport = request.includeTeamCredentialRequestPolicySupport && row.application
                ? projectDaemonProviderTeamCredentialRequestPolicySupportV1({
                    application: row.application, sourceRevision: group.sourceRevision!, descriptor: row.descriptor,
                  }) : null;
              return { ...row, ...(requestPolicySupport ? { requestPolicySupport } : {}) };
            }) })),
            currentSelectionRecovery: null,
          });
        } catch (error) {
          const shareFailure = readTeamCredentialShareProviderError(error);
          if (shareFailure) return { status: 'error', error: shareFailure };
          if (error instanceof ProviderOperationAbandonedError) {
            if (error.reason === 'cancelled') throw error;
            return { status: 'error', error: createProviderErrorV1('provider_endpoint_unavailable', { machineId: request.machineId }) };
          }
          if (isConnectedAccountSourceReconnectRequiredError(error)) {
            return { status: 'error', error: providerErrorFromRpcFailure(error, { machineId: request.machineId }) };
          } else {
            const typed = ProviderErrorV1Schema.safeParse(error);
            if (typed.success) return { status: 'error', error: typed.data };
            logProviderUnexpectedFailure('model_projection', error);
            return { status: 'error', error: createProviderErrorV1('agent_error', { machineId: request.machineId }, error) };
          }
        }
      };
      if (!request.includeSavedConnections && (request.connectedAccountTarget || request.connectedServices)) {
        return await projectManagedSources();
      }
      if (request.includeSavedConnections) {
        managedSourceProjectionPromise = projectManagedSources();
        // Keep cancellation on the original promise, even if saved catalog admission is still pending.
        void managedSourceProjectionPromise.catch(() => undefined);
        savedSectionStarted = true;
        try {
          snapshot = await awaitWithinProviderOperation(observeSnapshot
            ? observeSnapshot(operationLifetime.signal)
            : readAdmittedSnapshot(accountContext, operationLifetime.signal, savedConnectionsRouteConsumer), operationLifetime);
        } catch (error) {
          if (!(error instanceof ProviderOperationAbandonedError) || error.reason === 'cancelled') throw error;
          throw createProviderErrorV1('provider_catalog_unavailable', { machineId: request.machineId });
        }
        if (!snapshot) throw createProviderErrorV1('provider_settings_invalid', { machineId: request.machineId });
      }
      if (!snapshot) return { status: 'error', error: createProviderErrorV1('provider_authorization_changed', { machineId: request.machineId }) };
      const settingsRead = readProviderSettingsForCli(snapshot);
      const catalog = snapshot.providerConnectionsCatalog;
      // A retained projection without a persisted Home row has no comparable revision.
      const savedCatalogReceipt = catalog?.status === 'ready' && typeof catalog.revision === 'number'
        ? { catalogRevision: catalog.revision } : {};
      if (!adapter) {
        const managedSourceProjection = managedSourceProjectionPromise
          ? await managedSourceProjectionPromise
          : null;
        if (!managedSourceProjection) return { status: 'success', agentTargetKey: request.agentTargetKey, groups: [] };
        const managedSources = managedSourceProjection.status === 'success'
          ? { status: 'success' as const }
          : { status: 'error' as const, error: managedSourceProjection.error };
        return DaemonProviderModelProjectionResponseV1Schema.parse({
          status: 'success', agentTargetKey: request.agentTargetKey,
          groups: managedSourceProjection.status === 'success' ? managedSourceProjection.groups : [],
          combinedProjection: {
            savedConnections: { status: 'success', groupCount: 0, ...savedCatalogReceipt },
            managedSources,
          },
        });
      }
      const modelNameCatalog = readProviderModelNameCatalog(registry);
      // Exact-source browse and launch admission must not resolve DNS, purpose
      // bindings or catalogs belonging to an unrelated connection.
      const connections = settingsRead.settings.connections.filter(connection => (
        (!request.sourceConnectionId || connection.id === request.sourceConnectionId)
        && (!request.providerConnection || connection.id === request.providerConnection.connectionId)
      ));
      const hasPickerDemand = (connectionId: string, kind: Parameters<typeof resolveProviderModelPickerVisibility>[0]['kind']) => (
        resolveProviderModelPickerVisibility({ connectionId, kind,
          modelPickerVisibilityByConnectionId: settingsRead.settings.modelPickerVisibilityByConnectionId }).shown
        || request.mode === 'management' || Boolean(request.sourceConnectionId) || savedConnectionsRouteConsumer
        || request.currentSelection?.providerConnectionId === connectionId
        || settingsRead.settings.defaultsByAgentTargetKey[request.agentTargetKey]?.ref.providerConnectionId === connectionId
        || request.favoriteSelections?.some(ref => ref.providerConnectionId === connectionId) === true
      );
      const resolutionFailures = new Map<ProviderConnectionId, DaemonProviderModelProjectionRefreshFailureV1['error']>();
      const dnsEvidenceByConnectionId = new Map<string, ProviderEndpointDnsEvidence>();
      const operationScope: RuntimeProviderOperationScope = {
        registry,
        dnsEvidenceByConnectionId,
        ...(accountContext ? createProviderAccountOperationScope(accountContext) : {}),
        ...(snapshot.scopeKey
          ? {
              accountSettingsBasis: {
                scopeKey: snapshot.scopeKey,
                settingsVersion: snapshot.settingsVersion,
                providerConnectionsCatalog: snapshot.providerConnectionsCatalog,
                accountSettings: snapshot.settings,
                settingsRead,
              },
            }
          : {}),
        resolveContributedCatalogParsers: leasedCatalogParserResolver(lease),
        lifetime: operationLifetime,
      };
      // One picker projection is a point-in-time Account-settings read. Reuse
      // its already-parsed Provider settings through the canonical resolver;
      // queued scheduler work still re-derives current settings at its own
      // admitted operation boundary.
      const presentationSettingsBasis: RuntimeProviderPresentationResolutionBasis = Object.freeze({
        snapshot,
        settingsRead,
        modelNameCatalog,
        ...(accountContext ? { resolveManagedPurposeBindingIntent: accountContext.resolveManagedPurposeBindingIntent } : {}),
      });
      const indexRuntimeState = (runtimeState: ProviderRuntimeStateFileV1) => {
        // This projection is a single point-in-time read. Index the immutable
        // runtime snapshot once, then give each connection only its own rows.
        // The canonical selectors and assemblers still make every semantic
        // decision; this only avoids rescanning machine-wide collections for
        // every connection.
        const endpointHealthByConnectionId = new Map<string, typeof runtimeState.endpointHealth>();
        const catalogsByConnectionId = new Map<string, typeof runtimeState.catalogs>();
        const modelLoadStatesByConnectionId = new Map<string, typeof runtimeState.modelLoadStates>();
        const append = <T>(index: Map<string, T[]>, connectionId: string, value: T) => {
          const rows = index.get(connectionId);
          if (rows) rows.push(value);
          else index.set(connectionId, [value]);
        };
        for (const row of runtimeState.endpointHealth) {
          append(endpointHealthByConnectionId, row.key.connectionId, row);
        }
        for (const row of runtimeState.catalogs) {
          append(catalogsByConnectionId, row.key.connectionId, row);
        }
        for (const row of runtimeState.modelLoadStates) {
          append(modelLoadStatesByConnectionId, row.key.connectionId, row);
        }
        return (connectionId: string): ProviderRuntimeStateFileV1 => ({
          ...runtimeState,
          endpointHealth: endpointHealthByConnectionId.get(connectionId) ?? [],
          catalogs: catalogsByConnectionId.get(connectionId) ?? [],
          modelLoadStates: modelLoadStatesByConnectionId.get(connectionId) ?? [],
        });
      };
      const initialRuntimeState = await sharedRuntime.runtimeStore.read();
      const initialRuntimeStateForConnection = indexRuntimeState(initialRuntimeState);
      type ResponseGroup = Extract<DaemonProviderModelProjectionResponseV1, { status: 'success' }>['groups'][number];
      // Rows another owner observed; this Machine decides their compatibility.
      const placedProjections = new Map<string, Readonly<{ groups: readonly (Omit<ResponseGroup, 'rows'> & Readonly<{
        rows: readonly Pick<ResponseGroup['rows'][number], 'ref' | 'descriptor' | 'gatewaySlots' | 'sources' | 'confidence' | 'catalog' | 'loadState'>[];
      }>)[]; refreshFailures?: DaemonProviderModelProjectionRefreshFailureV1[] }>>();
      const resolveConnectionRecord = (connectionId: ProviderConnectionId) => resolveProviderConnectionForMachine({ connectionId,
        machineId: request.machineId, providerSettings: settingsRead.settings, registry,
        dnsEvidenceByEndpointUrl: dnsEvidenceByConnectionId.get(connectionId)!,
        ...(input.localCandidateUrlsByConnectionId ? { localCandidateUrlsByConnectionId: input.localCandidateUrlsByConnectionId } : {}),
      });
      const machineAdmission = accountContext?.savedSecretOperationContext?.machineAdmission;
      const readPoolTeamModels = !accountContext || (machineAdmission && isCustodianMachineAdmission(machineAdmission))
        ? input.readPoolTeamModels : undefined;
      /** With shared accounts active in a gateway's pools, a start runs on those accounts, so the gateway lists what they offer. */
      const readGatewayPoolTeamModels = async (connection: (typeof settingsRead.settings.connections)[number]) => {
        const pools = Object.entries(connection.purposeBindingDefaults ?? {}).flatMap(([purpose, target]) =>
          target.kind === 'group' ? [{ purpose, target }] : []);
        const resolved = readPoolTeamModels && pools.length ? resolveConnectionRecord(connection.id) : null;
        if (!readPoolTeamModels || resolved?.status !== 'resolved' || resolved.record.source.kind !== 'contribution') return;
        const { record } = resolved;
        const { pluginId, definition } = resolved.record.source;
        const consumer = { pluginId, localId: definition.id };
        const applications = projectAgentProviderBrokerApplications({ registry, agentTargetKey: request.agentTargetKey,
          acceptedProtocols: adapter.support.acceptsProtocols });
        const offered = await awaitWithinProviderOperation(Promise.all(pools.map(async ({ purpose, target }) => {
          const models = await readPoolTeamModels({ target, applications,
            ...(operationLifetime.signal ? { signal: operationLifetime.signal } : {}) }).catch(error => {
            operationLifetime.signal?.throwIfAborted();
            logProviderUnexpectedFailure('model_projection', error);
            return null;
          });
          return (models ?? []).filter(model => model.availability === 'available'
            && buildQualifiedPluginContributionKey(model.application.implementationIdentity) === buildQualifiedPluginContributionKey(consumer))
            .map(({ descriptor }) => ({ descriptor, slot: { purpose: { consumer, purpose }, target } }));
        })), operationLifetime);
        const models = offered.flat();
        if (!models.length) return;
        resolutionFailures.delete(connection.id);
        placedProjections.set(connection.id, { groups: [{
          connectionId: connection.id, catalogObserved: true, providerName: definition.name, connectionName: record.displayName,
          connectionRole: record.connection.role, connectionDisplayNameMode: record.connection.displayNameMode,
          connectionRevision: connection.revision, modelLoadAction: 'descriptor_absent', authorization: { authorized: true },
          manualModelPolicy: 'catalog-only', supportsFreeformModelIds: false, suppressedConnectedServiceIds: [],
          rows: models.map(({ descriptor, slot }) => ({
            ref: { agentTargetKey: request.agentTargetKey, providerConnectionId: connection.id, modelId: descriptor.id },
            descriptor, gatewaySlots: [slot], sources: { manual: false, static: false, probe: true }, confidence: 'probe' as const,
            catalog: { stale: false }, loadState: 'unknown' as const,
          })),
        }] });
      };
      // Resolve the immutable Account/registry basis once per source. A slow
      // source spends the existing operation budget, and only that source is
      // refused; successful admissions survive the later observation refresh.
      const resolvePresentationContext = async (connection: (typeof settingsRead.settings.connections)[number]) => {
        const resolved = await resolveOwnPresentationContext(connection);
        if (!resolutionFailures.has(connection.id)) return resolved;
        await readGatewayPoolTeamModels(connection);
        return placedProjections.has(connection.id) ? { connection, context: null } : resolved;
      };
      const resolveOwnPresentationContext = async (connection: (typeof settingsRead.settings.connections)[number]) => {
        const identity = { connectionId: connection.id, machineId: request.machineId };
        const failure = resolutionFailures.get(connection.id);
        if (failure) return { connection, context: { status: 'error' as const, error: failure } };
        try {
          if (isRemoteProviderGatewayPlacement(connection.gatewayPlacement, request.machineId)) {
            const sourceKind = connection.source.kind === 'custom' ? 'custom'
              : getProviderContribution(registry, connection.source.contributionKey)?.definition.kind;
            const demand = sourceKind === undefined || hasPickerDemand(connection.id, sourceKind);
            const placed = await awaitWithinProviderOperation(admittedRuntime.readPlacedModelProjection({
              ...request, sourceConnectionId: connection.id, mode: 'management',
              favoriteSelections: [...(request.favoriteSelections ?? []),
                ...(settingsRead.settings.defaultsByAgentTargetKey[request.agentTargetKey]?.ref
                  ? [settingsRead.settings.defaultsByAgentTargetKey[request.agentTargetKey]!.ref] : [])],
              ...(!demand ? { refreshPolicy: 'current_only' as const } : {}),
            }, operationScope), operationLifetime);
            if (placed) {
              if (placed.status === 'error') {
                resolutionFailures.set(connection.id, placed.error);
                return { connection, context: { status: 'error' as const, error: placed.error } };
              }
              placedProjections.set(connection.id, placed);
              return { connection, context: null };
            }
          }
          const context = await awaitWithinProviderOperation(admittedRuntime.resolvePresentationCatalogContext(
            { ...identity, expectedConnectionSecurityFingerprint: request.providerConnection?.expectedConnectionSecurityFingerprint },
            initialRuntimeStateForConnection(connection.id), operationScope, presentationSettingsBasis,
          ), operationLifetime);
          if (context.status === 'error' && context.error.code !== 'provider_connection_changed') resolutionFailures.set(connection.id, context.error);
          if (context.status === 'success' && context.observationError) resolutionFailures.set(connection.id, context.observationError);
          return { connection, context };
        } catch (error) {
          if (!(error instanceof ProviderOperationAbandonedError) || error.reason === 'cancelled') throw error;
          const failure = createProviderErrorV1('provider_endpoint_unavailable', identity);
          resolutionFailures.set(connection.id, failure);
          return { connection, context: { status: 'error' as const, error: failure } };
        }
      };
      const connectionsById = new Map<string, (typeof connections)[number]>(connections.map(connection => [connection.id, connection]));
      const pendingContexts = new Map<string, ReturnType<typeof resolvePresentationContext>>();
      await collectProviderConnectionsDnsEvidence({
        connectionIds: [...connectionsById.keys()], machineId: request.machineId,
        providerSettings: settingsRead.settings, registry,
        ...(input.resolveAddresses ? { resolveAddresses: input.resolveAddresses } : {}),
        admitResolution: sharedRuntime.probeInfrastructure.scheduler.runDns,
        lifetime: operationLifetime,
        onConnectionResolved: (connectionId, { evidence, error }) => {
          const connection = connectionsById.get(connectionId)!;
          if (error) resolutionFailures.set(connection.id, createProviderErrorV1(
            'provider_endpoint_unavailable',
            { connectionId, machineId: request.machineId },
          ));
          dnsEvidenceByConnectionId.set(connectionId, evidence);
          const pending = resolvePresentationContext(connection);
          // A different DNS lookup can still be pending when this source
          // fails. Promise.all below remains the result owner.
          void pending.catch(() => {});
          pendingContexts.set(connectionId, pending);
        },
      });
      const presentationContexts = await Promise.all([...connectionsById.keys()].map(connectionId => pendingContexts.get(connectionId)!));
      const assemble = (runtimeState: ProviderRuntimeStateFileV1) => {
        const runtimeStateForConnection = indexRuntimeState(runtimeState);
        const resolvedContexts = presentationContexts.flatMap(({ connection, context }) => {
          if (!context) return [];
          const connectionRuntimeState = runtimeStateForConnection(connection.id);
          return [{
            connection,
            connectionRuntimeState,
            context: context.status === 'success'
              ? projectProviderCatalogContextRuntimeState(context, connectionRuntimeState) : context,
          }];
        });
        const catalogs: (ProviderConnectionCatalog & { catalogObserved?: boolean })[] = [];
        const managedSourceCatalogsByConnectionId = new Map<string, readonly ProviderManagedSourceModelCatalogV1[]>();
        const modelLoadProjectionByConnectionId = new Map<string, Readonly<{
          action: 'available' | 'descriptor_absent' | 'feature_disabled' | 'machine_required';
          preflightPolicy: 'advisory' | 'required' | null;
        }>>();
        const resolvedConnectionById = new Map<string, Parameters<typeof projectProviderBrokerApplication>[0]['connection']>();
        const pickerDemand: Array<Readonly<{
          connectionId: ProviderConnectionId;
          machineId: string;
        }>> = [];
        const coldDemand: Array<Readonly<{
          connectionId: ProviderConnectionId;
          machineId: string;
        }>> = [];
        for (const { connection, connectionRuntimeState, context } of resolvedContexts) {
          if (context.status === 'error') continue;
          const observations = readCurrentManagedSourceModelCatalogs(context.catalogRuntimeRecord);
          if (observations !== undefined) {
            managedSourceCatalogsByConnectionId.set(connection.id, observations);
          }
          resolvedConnectionById.set(connection.id, context.connection);
          const authorizedForDemand = context.connection.authorization.authorized && hasPickerDemand(connection.id,
            context.connection.source.kind === 'custom' ? 'custom' : context.connection.source.definition.kind);
          if (authorizedForDemand) {
            pickerDemand.push({
              connectionId: connection.id,
              machineId: request.machineId,
            });
          }
          modelLoadProjectionByConnectionId.set(connection.id, projectProviderModelLoadCapability(
            context.connection, localModelManagementEnabled,
          ));
          const { resolve: resolveCompatibility } = prepareProviderConnectionBindingCompatibility({
            record: context.connection, providerSettings: context.providerSettings,
          });
          const currentEndpointHealthByTemplateId = selectCurrentProviderEndpointHealthByTemplateId({
            machineId: request.machineId,
            connectionId: connection.id,
            expectedEndpoints: context.expectedEndpointObservations,
            allowedObservationAuthorizationFingerprints: context.allowedObservationAuthorizationFingerprints,
            endpointHealth: connectionRuntimeState.endpointHealth,
          });
          const assembled = assembleProviderConnectionCatalog({
            modelNameCatalog,
            agentTargetKey: request.agentTargetKey,
            connection: context.connection,
            providerSettings: context.providerSettings,
            runtimeState: connectionRuntimeState,
            catalogRuntimeKey: context.catalogRuntimeKey,
            resolveCompatibility: model => resolveCompatibility({
              agentTargetKey: request.agentTargetKey, support: adapter.support,
              adapterVersion: adapter.adapter.adapterVersion, model,
            }),
            currentEndpointHealthByTemplateId,
            ...(request.currentSelection ? { currentSelectionForRecovery: request.currentSelection } : {}),
            agentSupportsFreeformModelIds: adapter.support.supportsFreeformModelIds,
          });
          const catalogObserved = readProviderCatalogObserved(context);
          catalogs.push({ ...assembled, ...(catalogObserved === undefined ? {} : { catalogObserved }) });
          // A connection with no probe observation yet AND no row to show contributes
          // nothing to the picker: returning now is the silently empty list. Anything
          // that already probed — even to an empty or incompatible catalog — is warm and
          // stays advisory, so a failing endpoint never blocks a later read.
          if (authorizedForDemand
            && assembled.rows.length === 0
            && (context.catalogRuntimeRecord?.state.snapshot ?? null) === null) {
            coldDemand.push({ connectionId: connection.id, machineId: request.machineId });
          }
        }
        for (const placed of placedProjections.values()) {
          const group = placed.groups[0];
          if (!group) continue;
          if (group.managedSourceModelCatalogs) managedSourceCatalogsByConnectionId.set(group.connectionId, group.managedSourceModelCatalogs);
          const connection = connectionsById.get(group.connectionId)!;
          const resolved = resolveConnectionRecord(group.connectionId);
          if (resolved.status !== 'resolved') continue;
          const record = resolved.record;
          resolvedConnectionById.set(group.connectionId, record);
          const sourceKind = record.source.kind === 'custom' ? 'custom' : record.source.definition.kind;
          // A source-only response can offer the same model over several
          // protocols. The worker's one compatibility owner chooses among
          // them; ordinary presentation still has one group per connection.
          const rowsByModelId = new Map(placed.groups.flatMap(source => source.rows.map(row => [row.ref.modelId, row] as const)));
          // A Provider connection's catalog serves only Provider-bound refs; native Agent rows have no connection.
          const rows: Array<Pick<ProviderConnectionCatalogRow, 'ref' | 'descriptor' | 'sources' | 'confidence' | 'gatewaySlots'>
            & Pick<ProviderCatalogRowPresentation, 'catalog' | 'loadState'>> = [...rowsByModelId.values()]
            .flatMap(row => 'providerConnectionId' in row.ref && row.ref.providerConnectionId !== null
              ? [{ ...row, ref: row.ref }] : []);
          const recoveryRows = projectProviderCatalogCurrentSelectionRecoveryRows({ connection: record,
            agentTargetKey: request.agentTargetKey, modelNameCatalog,
            currentSelectionForRecovery: request.currentSelection,
            agentSupportsFreeformModelIds: adapter.support.supportsFreeformModelIds,
            hasCatalogModel: modelId => rowsByModelId.has(modelId),
          });
          rows.push(...recoveryRows.map(row => ({ ref: { agentTargetKey: request.agentTargetKey,
            providerConnectionId: record.connectionId, modelId: row.row.descriptor.id },
            descriptor: row.row.descriptor, sources: row.row.sources, confidence: row.row.confidence,
            catalog: row.catalog, loadState: row.loadState })));
          const { resolve: resolveCompatibility } = prepareProviderConnectionBindingCompatibility({ record, providerSettings: settingsRead.settings });
          catalogs.push({ ...group, agentTargetKey: request.agentTargetKey, sourceKind,
            authorization: group.authorization.authorized ? { authorized: true }
              : { authorized: false, errorCode: group.authorization.error.code },
            rows: rows.map(row => {
              const compatibility = resolveCompatibility({
                agentTargetKey: request.agentTargetKey, support: adapter.support,
                adapterVersion: adapter.adapter.adapterVersion, model: row.descriptor });
              return { ref: row.ref, descriptor: row.descriptor, sources: row.sources, confidence: row.confidence,
                ...(row.gatewaySlots ? { gatewaySlots: row.gatewaySlots } : {}),
                presentation: { compatibility, endpointHealth: null, catalog: row.catalog, loadState: row.loadState } };
            }), staleRows: [],
          });
          modelLoadProjectionByConnectionId.set(group.connectionId, { action: group.modelLoadAction,
            preflightPolicy: group.modelLoadPreflightPolicy ?? null });
        }
        return { catalogs, managedSourceCatalogsByConnectionId, modelLoadProjectionByConnectionId, resolvedConnectionById, pickerDemand, coldDemand };
      };

      let assembly = assemble(initialRuntimeState);
      // A cold automatic read must wait because it has no rows to show. An
      // explicit user Retry waits for every eligible connection and enters the
      // scheduler's existing forced branch; no consumer retry loop or cache is
      // introduced here.
      const awaitedDemand = request.refreshPolicy === 'current_only'
        ? []
        : request.forceRefresh ? assembly.pickerDemand : assembly.coldDemand;
      const refreshFailures: DaemonProviderModelProjectionRefreshFailureV1[] = [...resolutionFailures].map(([connectionId, error]) => ({ connectionId, error }));
      if (awaitedDemand.length > 0) {
        const outcomes = await Promise.all(awaitedDemand.map(async (identity) => ({
          identity,
          error: await awaitWithinProviderOperation(admittedRuntime.scheduleDemandRefresh(
            identity, request.forceRefresh ? 'manual_refresh' : 'picker_open', operationScope,
          ), operationLifetime).catch(error => {
            if (!(error instanceof ProviderOperationAbandonedError) || error.reason === 'cancelled') throw error;
            return createProviderErrorV1('provider_endpoint_unavailable', identity);
          }),
        })));
        for (const outcome of outcomes) {
          if (outcome.error !== null) {
            refreshFailures.push({ connectionId: outcome.identity.connectionId, error: outcome.error });
          }
        }
        assembly = assemble(await sharedRuntime.runtimeStore.read());
      }
      const { catalogs, managedSourceCatalogsByConnectionId, modelLoadProjectionByConnectionId, resolvedConnectionById, pickerDemand } = assembly;
      const awaitedConnectionIds = new Set(awaitedDemand.map((identity) => identity.connectionId));
      const projection = projectProviderCatalogForPicker({
        catalogs,
        modelVisibilityByRef: settingsRead.settings.modelVisibilityByRef,
        modelPickerVisibilityByConnectionId: settingsRead.settings.modelPickerVisibilityByConnectionId,
        ...(request.sourceConnectionId ? { sourceConnectionId: request.sourceConnectionId } : {}),
        ...(request.favoriteSelections ? { favoriteSelections: request.favoriteSelections } : {}),
        ...(settingsRead.settings.defaultsByAgentTargetKey[request.agentTargetKey]?.ref
          ? { defaultSelection: settingsRead.settings.defaultsByAgentTargetKey[request.agentTargetKey]!.ref } : {}),
        mode: savedConnectionsRouteConsumer || request.mode === 'management' ? 'management' : 'picker',
        ...(request.currentSelection ? { currentSelection: request.currentSelection } : {}),
      });
      const catalogByConnectionId = new Map(
        catalogs.map((catalog) => [catalog.connectionId, catalog] as const),
      );
      const connectionById = new Map(
        settingsRead.settings.connections.map((connection) => [connection.id, connection] as const),
      );
      // A caller that names its connection, such as a launch, learns that its models were never read.
      // Without the group it couldn't tell that apart from a connection it can't reach.
      const unobservedNamedGroups = catalogs.filter(catalog => catalog.connectionId === request.providerConnection?.connectionId
        && catalog.authorization.authorized && catalog.catalogObserved === false
        && catalog.rows.length === 0 && catalog.staleRows.length === 0)
        .map(({ connectionId, providerName, connectionName, authorization }): typeof projection.groups[number] => (
          { connectionId, providerName, connectionName, authorization, rows: [] }));
      const groups = [...projection.groups, ...unobservedNamedGroups].map((group) => {
          const catalog = catalogByConnectionId.get(group.connectionId);
          if (!catalog) throw new TypeError('Projected Provider catalog is absent');
          const connection = connectionById.get(group.connectionId);
          if (!connection) throw new TypeError('Projected Provider connection is absent');
          const resolvedConnection = resolvedConnectionById.get(group.connectionId);
          if (!resolvedConnection) throw new TypeError('Resolved Provider connection is absent');
          const sourceAuthority = resolvedConnection.source.kind === 'contribution'
            ? {
                provider: {
                  identity: {
                    pluginId: resolvedConnection.source.pluginId,
                    localId: resolvedConnection.source.definition.id,
                  },
                  definitionRevision: resolvedConnection.source.definition.v,
                },
                connectionSecurityFingerprint: request.providerConnection?.expectedConnectionSecurityFingerprint
                  ?? resolvedConnection.connectionSecurityFingerprint,
              } as const
            : null;
          const directCredential = request.includeDirectMaterialization && resolvedConnection.deployment.kind !== 'managedLocal'
            ? resolveProviderSourceFacts(resolvedConnection).credential
            : undefined;
          const sourceRevision = createProviderSourceCatalogRevision({
              connectionSecurityFingerprint: sourceAuthority?.connectionSecurityFingerprint ?? resolvedConnection.connectionSecurityFingerprint,
              endpointSetFingerprint: resolvedConnection.endpointSetFingerprint,
              activationOccurrenceId: resolvedConnection.source.kind === 'contribution'
                ? registry.providerActivationOccurrenceIdsByPluginId?.get(
                    resolvedConnection.source.pluginId,
                  ) ?? 'no-provider-activation-occurrence'
                : 'custom-provider',
              rows: group.rows.map((row) => ({
                descriptor: row.descriptor,
                catalog: row.presentation.catalog,
                compatibilityFingerprint: row.presentation.compatibility?.compatibilityFingerprint ?? null,
                selectedProtocol: row.presentation.compatibility?.result.status === 'incompatible'
                  ? null
                  : row.presentation.compatibility?.result.selectedProtocol ?? null,
              })),
          });
          const managedSourceModelCatalogs = request.providerConnection && group.authorization.authorized
            ? managedSourceCatalogsByConnectionId.get(group.connectionId) : undefined;
          return {
            connectionId: group.connectionId,
            providerName: group.providerName,
            connectionName: group.connectionName,
            connectionRole: catalog.connectionRole,
            connectionDisplayNameMode: catalog.connectionDisplayNameMode,
            connectionRevision: connection.revision,
            ...(sourceAuthority ? { sourceAuthority } : {}),
            sourceRevision,
            ...(catalog.catalogObserved === undefined ? {} : { catalogObserved: catalog.catalogObserved }),
            ...(managedSourceModelCatalogs === undefined ? {} : { managedSourceModelCatalogs }),
            modelLoadAction:
              modelLoadProjectionByConnectionId.get(group.connectionId)?.action
              ?? 'descriptor_absent',
            modelLoadPreflightPolicy:
              modelLoadProjectionByConnectionId.get(group.connectionId)
                ?.preflightPolicy
              ?? null,
            authorization: group.authorization.authorized
              ? { authorized: true as const }
              : { authorized: false as const, error: createProviderErrorV1(group.authorization.errorCode, {
                  connectionId: group.connectionId, machineId: request.machineId,
                }) },
            manualModelPolicy: catalog.manualModelPolicy,
            supportsFreeformModelIds: adapter.support.supportsFreeformModelIds,
            suppressedConnectedServiceIds: adapter.support.authIsolation.suppressConnectedServiceIds,
            rows: group.rows.map((row) => {
              const brokeredProviderConnection = request.providerConnection !== undefined
                && request.includeDirectMaterialization !== true;
              const selectedProtocol = row.presentation.compatibility!.result.status === 'incompatible'
                ? null
                : row.presentation.compatibility!.result.selectedProtocol;
              const sourceApplication = selectedProtocol
                ? projectProviderBrokerApplication({
                    connection: resolvedConnection,
                    agentTargetKey: request.agentTargetKey,
                    protocol: selectedProtocol,
                    ...(!brokeredProviderConnection && request.application
                      ? { expectedApplication: request.application }
                      : {}),
                  })
                : null;
              // A Team Provider Connection keeps the external Provider as the
              // endpoint/catalog/credential authority, but the executable on
              // the broker Machine is the existing managed CLIProxyAPI
              // gateway. Publishing the source Provider identity here made
              // the canonical source opener reject every otherwise-valid
              // broker request. Project the executable application once at
              // this owner and still bind it to the source-selected protocol.
              const application = sourceApplication && brokeredProviderConnection
                ? projectProviderConnectionBrokerApplication({
                    registry,
                    agentTargetKey: request.agentTargetKey,
                    protocol: sourceApplication.protocol,
                    ...(request.application ? { expectedApplication: request.application } : {}),
                  })
                : sourceApplication;
              const exactApplication = application && request.application
                && !pluginJsonValuesEqual(application, request.application)
                ? null
                : application;
              const requestPolicySupport = request.includeTeamCredentialRequestPolicySupport
                && exactApplication
                ? projectDaemonProviderTeamCredentialRequestPolicySupportV1({
                    application: exactApplication,
                    sourceRevision,
                    descriptor: row.descriptor,
                  })
                : null;
              const directEndpoint = selectedProtocol && directCredential
                ? resolvedConnection.endpoints.find((candidate) => candidate.protocol === selectedProtocol)
                : null;
              const directCredentialTransport = selectedProtocol && directCredential && directEndpoint
                ? selectProviderRuntimeCredentialTransportV1({
                    transports: directCredential.transports,
                    protocol: selectedProtocol,
                    agent: adapter.support,
                  })
                : null;
              return ({
              ref: row.ref,
              descriptor: projectProviderModelReasoningForAgent(row.descriptor, adapter.support, selectedProtocol ?? undefined),
              ...(row.gatewaySlots ? { gatewaySlots: row.gatewaySlots } : {}),
              ...(exactApplication ? { application: exactApplication } : {}),
              ...(requestPolicySupport ? { requestPolicySupport } : {}),
              ...(request.includeDirectMaterialization && directEndpoint && directCredentialTransport ? {
                directMaterialization: {
                  endpoint: {
                    endpointTemplateId: directEndpoint.endpointTemplateId,
                    normalizedUrl: directEndpoint.normalizedUrl,
                    protocol: directEndpoint.protocol,
                    publicHeaders: directEndpoint.publicHeaders,
                  },
                  credentialTransport: directCredentialTransport,
                },
              } : {}),
              sources: row.sources,
              confidence: row.confidence,
              compatibility: {
                result: row.presentation.compatibility!.result,
                compatibilityFingerprint: row.presentation.compatibility!.compatibilityFingerprint,
                confirmed: row.presentation.compatibility!.result.status !== 'incompatible',
              },
              endpointHealth: row.presentation.endpointHealth?.status ?? 'not_checked',
              catalog: row.presentation.catalog,
              loadState: row.presentation.loadState,
              visibility: row.visibility,
              });
            }).filter((row) => !request.application || (
              row.application?.agentTargetKey === request.application.agentTargetKey
              && row.application.implementationIdentity.pluginId === request.application.implementationIdentity.pluginId
              && row.application.implementationIdentity.localId === request.application.implementationIdentity.localId
              && row.application.endpointTemplateId === request.application.endpointTemplateId
              && row.application.protocol === request.application.protocol
            )),
          };
        });
      const currentSelectionRecovery = resolveProviderCurrentSelectionRecoveryV1({
        currentSelection: request.currentSelection,
        settings: settingsRead.settings,
        readContribution: key => getProviderContribution(registry, key)?.definition ?? null,
        projectedGroups: groups,
        machineId: request.machineId,
      });
      // Warm connections already render from their cached observation, so their
      // refresh goes straight to the sole probe scheduler, which owns admission,
      // coalescing and the typed capacity refusal. A consumer-side queue here would be
      // a second work owner retaining work the canonical scheduler already refused.
      if (request.refreshPolicy !== 'current_only') {
        for (const identity of pickerDemand) {
          if (awaitedConnectionIds.has(identity.connectionId)) continue;
          void admittedRuntime.scheduleDemandRefresh(identity, 'picker_open', operationScope);
        }
      }
      refreshFailures.push(...[...placedProjections.values()].flatMap(placed => placed.refreshFailures ?? []));
      const hiddenSources = request.application ? [] : projection.hiddenSources.flatMap((source) => {
        const catalog = catalogByConnectionId.get(source.connectionId);
        return catalog ? [{ ...source, connectionRole: catalog.connectionRole,
          connectionDisplayNameMode: catalog.connectionDisplayNameMode }] : [];
      });
      if (accountContext && (!await isAccountCurrent()
        || !isAccountSnapshotCurrent())) {
        const error = createProviderErrorV1('provider_authorization_changed', { machineId: request.machineId });
        if (managedSourceProjectionPromise) throw error;
        return { status: 'error', error };
      }
      const savedProjection = {
        status: 'success',
        groups,
        ...(hiddenSources.length > 0 ? { hiddenSources } : {}),
        currentSelectionRecovery,
        ...(refreshFailures.length > 0 ? { refreshFailures } : {}),
      } as const;
      const savedConnections = { ...savedProjection, agentTargetKey: request.agentTargetKey };
      savedSectionStarted = false;
      const managedSourceProjection = managedSourceProjectionPromise
        ? await managedSourceProjectionPromise
        : null;
      if (!managedSourceProjection) return DaemonProviderModelProjectionResponseV1Schema.parse(savedConnections);
      const managedSources = managedSourceProjection.status === 'success'
        ? { status: 'success' as const }
        : { status: 'error' as const, error: managedSourceProjection.error };
      return DaemonProviderModelProjectionResponseV1Schema.parse({
        ...savedConnections,
        groups: [...savedConnections.groups, ...(managedSourceProjection.status === 'success' ? managedSourceProjection.groups : [])],
        combinedProjection: {
          savedConnections: {
            status: 'success',
            groupCount: savedConnections.groups.length,
            ...savedCatalogReceipt,
          },
          managedSources,
        },
      });
    } catch (error) {
      if (savedSectionStarted && managedSourceProjectionPromise) {
        if (error instanceof ProviderOperationAbandonedError && error.reason === 'cancelled') throw error;
        const savedConnections = error instanceof ProviderOperationAbandonedError
          ? { status: 'error' as const, error: createProviderErrorV1('provider_endpoint_unavailable', { machineId: request.machineId }) }
          : isConnectedAccountSourceReconnectRequiredError(error)
            ? { status: 'error' as const, error: providerErrorFromRpcFailure(error, { machineId: request.machineId }) }
            : (() => {
                const typed = ProviderErrorV1Schema.safeParse(error);
                if (typed.success) return { status: 'error' as const, error: typed.data };
                logProviderUnexpectedFailure('model_projection', error);
                return { status: 'error' as const, error: createProviderErrorV1('agent_error', { machineId: request.machineId }, error) };
              })();
        const managedSourceProjection = await managedSourceProjectionPromise;
        const managedSources = managedSourceProjection.status === 'success'
          ? { status: 'success' as const }
          : { status: 'error' as const, error: managedSourceProjection.error };
        return DaemonProviderModelProjectionResponseV1Schema.parse({
          status: 'success', agentTargetKey: request.agentTargetKey,
          groups: managedSourceProjection.status === 'success' ? managedSourceProjection.groups : [],
          combinedProjection: { savedConnections, managedSources },
        });
      }
      if (error instanceof ProviderOperationAbandonedError && error.reason !== 'cancelled') {
        return { status: 'error', error: createProviderErrorV1('provider_endpoint_unavailable', { machineId: request.machineId }) };
      }
      throw error;
    } finally {
      await lease.release();
    }
  };

  const projectAdmittedModels: typeof projectModelsFromCurrentSource = async (request, accountContext, signal, observeSnapshot, rpcContext, sourceDelivery) => {
    try {
      return await projectModelsFromCurrentSource(request, accountContext, signal, observeSnapshot, rpcContext, sourceDelivery);
    } catch (error) {
      if (error instanceof ProviderOperationAbandonedError || error instanceof Error && error.name === 'AbortError') throw error;
      if (isConnectedAccountSourceReconnectRequiredError(error)) return {
        status: 'error', error: providerErrorFromRpcFailure(error, { machineId: request.machineId }),
      };
      const typed = ProviderErrorV1Schema.safeParse(error);
      if (typed.success) return { status: 'error', error: typed.data };
      logProviderUnexpectedFailure('model_projection', error);
      return { status: 'error', error: createProviderErrorV1('agent_error', { machineId: request.machineId }, error) };
    }
  };

  const projectModels: typeof projectModelsFromCurrentSource = async (request, ...args) => {
    if (!input.featureGate.isEnabled('providers')) {
      return DaemonProviderModelProjectionResponseV1Schema.parse({
        status: 'error',
        error: createProviderErrorV1('provider_feature_disabled', { machineId: request.machineId }),
      });
    }
    return projectAdmittedModels(request, ...args);
  };

  const readBindingModelProjection = input.readModelProjection
    ? withLocalAdmittedProviderModelProjection(input.readModelProjection, {
        machineId: input.machineId,
        read: (request, signal) => projectAdmittedModels(request, undefined, signal),
      })
    : undefined;

  const resolveTeamCredentialRequestPolicySupport: RuntimeProviderModelManagementServices['resolveTeamCredentialRequestPolicySupport'] = async (request, signal) => {
    try {
      const source = await readSourceModelCatalogs({ machineId: request.machineId, source: request.source,
        refreshPolicy: request.refreshPolicy }, signal);
      if (source.status !== 'success') return { status: 'unavailable', reason: source.error.code === CONNECTED_SERVICE_UX_DIAGNOSTIC_CODES.connectedServiceCredentialReconnectRequired
        ? source.error.code : 'source_unavailable' };
      const models = source.catalogs.flatMap(catalog => catalog.rows.flatMap(row => {
        const support = projectDaemonProviderTeamCredentialRequestPolicySupportV1({ application: catalog.application,
          sourceRevision: catalog.sourceRevision, descriptor: row.descriptor });
        return support ? [support] : [];
      }));
      return models.length > 0 ? { status: 'success', models }
        : { status: 'unavailable', reason: 'model_unavailable' };
    } catch (error) {
      if (error instanceof ProviderOperationAbandonedError && error.reason !== 'cancelled') return { status: 'unavailable', reason: 'source_unavailable' };
      throw error;
    }
  };

  /** A Home request that names a share gets the same answer the share's use would get. */
  const admitShareForSourceRead = async (request: Readonly<{ teamId: string; resourceId: string;
    source: TeamCredentialSourceBindingV1 }>, route: 'brokered' | null) => {
    if (!input.teamCredentialShareAdmission) return 'source_unavailable' as const;
    try {
      return await input.teamCredentialShareAdmission.admit({ teamId: request.teamId, resourceId: request.resourceId,
        source: request.source, route });
    } catch (error) {
      const refusal = readTeamCredentialShareProviderError(error);
      if (refusal) return refusal.code;
      throw error;
    }
  };

  const resolveResourceTestCandidate = async (
    request: DaemonProviderTeamCredentialResourceTestCandidateRequestV1,
    signal?: AbortSignal,
  ): Promise<DaemonProviderTeamCredentialResourceTestCandidateResponseV1> => {
    if (!input.featureGate.isEnabled('providers') || request.machineId !== input.machineId) {
      return { status: 'unavailable', reason: 'source_unavailable' };
    }
    const share = await admitShareForSourceRead(request, 'brokered');
    if (typeof share === 'string') return { status: 'unavailable', reason: share };
    const candidate = await resolveTeamCredentialResourceTestCandidate({
      machineId: request.machineId,
      teamId: request.teamId,
      resourceId: request.resourceId,
      expectedResourceRevision: request.expectedResourceRevision,
      source: request.source,
      readSourceModelCatalogs: readAdmittedSourceModelCatalogs,
      pickPoolAccount: pickSharedPoolAccount(share),
      refreshPolicy: request.refreshPolicy,
      createRequestId: randomUUID,
      ...(signal ? { signal } : {}),
    }).catch(caught => {
      if (!isTeamCredentialSourceModelProjectionFailureV1(caught)) throw caught;
      return {
        status: 'unavailable' as const,
        reason: caught.reason === CONNECTED_SERVICE_UX_DIAGNOSTIC_CODES.connectedServiceCredentialReconnectRequired
          || isTeamCredentialShareProjectionRefusalV1(caught.reason) ? caught.reason
          : isSharedConnectionRefusalCodeV1(caught.reason) ? caught.reason
          : caught.reason === 'incompatible' ? 'model_unavailable' as const : 'source_unavailable' as const,
      };
    });
    if (candidate && 'status' in candidate) {
      return DaemonProviderTeamCredentialResourceTestCandidateResponseV1Schema.parse(candidate);
    }
    return DaemonProviderTeamCredentialResourceTestCandidateResponseV1Schema.parse(candidate
      ? { status: 'success', ...candidate }
      : {
          status: 'unavailable',
          reason: 'model_unavailable',
        });
  };

  const resolveBrokerEligibility = async (
    request: DaemonProviderTeamCredentialBrokerEligibilityRequestV1,
    signal?: AbortSignal,
  ): Promise<DaemonProviderTeamCredentialBrokerEligibilityResponseV1> => {
    signal?.throwIfAborted();
    if (!input.featureGate.isEnabled('providers') || request.machineId !== input.machineId) {
      return { status: 'unavailable', reason: 'source_unavailable' };
    }
    // Readiness describes the share over whichever routes it has; each use admits its own route.
    const share = await admitShareForSourceRead(request, null);
    if (typeof share === 'string') return { status: 'unavailable', reason: share };
    const pickPoolAccount = pickSharedPoolAccount(share, 'modelId' in request ? { modelId: request.modelId, sourceRevision: request.sourceRevision } : undefined);
    const lifetimeToken = getActiveAccountSettingsSnapshotLifetimeToken();
    // Saved Provider eligibility consumes one current catalog observation.
    // Connected sources retain their purpose owner's independent currentness.
    const observation: {
      pending?: ReturnType<typeof readAdmittedSnapshot>;
      admitted?: ActiveAccountSettingsSnapshot | null;
    } = {};
    const observeSnapshot = (signal?: AbortSignal) => observation.pending ??= readAdmittedSnapshot(undefined, signal, false)
      .then(snapshot => { observation.admitted = snapshot; return snapshot; });
    const sourceSelection = input.resolveManagedPurposeBindingIntentSelection;
    const result = 'scope' in request
      ? await (async () => {
          let lease: PluginRuntimeRegistryLease | undefined;
          try {
            if (request.scope === 'source_credential') {
              const available = await input.observeConnectedAccountTargetAvailability?.(
                request.source.target, signal ?? new AbortController().signal, pickPoolAccount,
              );
              return available ? { status: 'eligible' as const }
                : { status: 'unavailable' as const, reason: 'source_unavailable' as const };
            }
            if (request.scope === 'action_purpose') {
              if (request.source.kind === 'provider_connection' || !sourceSelection) {
                return { status: 'unavailable' as const, reason: 'source_unavailable' as const };
              }
              const target = request.source.target;
              const service = target.kind === 'account' ? target.account.service : target.service;
              const selection = await sourceSelection({ purpose: request.purpose, target,
                serviceRefs: [service], signal: signal ?? new AbortController().signal, pickPoolAccount })
                .catch(error => {
                  if (readTeamCredentialShareProviderError(error)) throw error;
                  return preserveConnectedAccountSourceHealthFailure(error);
                });
              return selection && await selection.isCurrent(signal)
                ? { status: 'eligible' as const }
                : { status: 'unavailable' as const, reason: 'source_unavailable' as const };
            }
            const snapshot = request.source.kind === 'provider_connection' ? await observeSnapshot(signal) : null;
            if (request.source.kind === 'provider_connection' && !snapshot) {
              return { status: 'unavailable' as const, reason: 'source_unavailable' as const };
            }
            lease = await (input.acquireRuntimeLease ? input.acquireRuntimeLease()
              : acquireAuthoritativePluginRuntimeRegistryLease({ happyHomeDir: input.happyHomeDir ?? configuration.happyHomeDir }));
            if (typeof lease.registry.generation !== 'number') return { status: 'unavailable' as const, reason: 'source_unavailable' as const };
            const registry = resolveProviderContributionRegistryView(lease.registry.contributes, lease.registry.generation, lease.registry.readPluginOccurrenceId);
            if (request.source.kind === 'provider_connection') {
              const observation = await readProviderConnectionSourceCatalog({ machineId: request.machineId,
                source: { connectionId: request.source.connectionId, expectedConnectionSecurityFingerprint: request.source.connectionSecurityFingerprint },
                snapshot: snapshot!, registry, runtime: sourceRuntime, lifetime: createProviderOperationLifetime({ signal }),
                resolveAddresses: input.resolveAddresses, refreshPolicy: 'current_only' });
              const refusal = readSharedConnectionRefusal(observation)?.code;
              if (isSharedConnectionRefusalCodeV1(refusal)) return { status: 'unavailable' as const, reason: refusal };
              return observation.status === 'success' && projectCurrentProviderConnectionBrokerCatalogs({ observation, registry }).catalogs.length > 0
                ? { status: 'eligible' as const }
                : { status: 'unavailable' as const, reason: 'source_unavailable' as const };
            }
            if (!sourceSelection) return { status: 'unavailable' as const, reason: 'source_unavailable' as const };
            const purpose = request.source.kind === 'connected_account' ? request.source.providerPurpose : undefined;
            const provider = purpose ? resolveTeamCredentialPurposeProvider({ registry, purpose })
              : readProviderConnectionBrokerImplementation(registry);
            if (!provider) return { status: 'unavailable' as const, reason: 'source_unavailable' as const };
            const sources = await readConnectedAccountCatalogSources({
              registry, provider, purpose: purpose?.purpose,
              target: request.source.target, resolveSelection: sourceSelection, signal, pickPoolAccount,
            });
            return sources.length > 0 && (await Promise.all([...new Set(sources.map(source => source.selection))].map(selection => selection.isCurrent(signal)))).every(Boolean)
              ? { status: 'eligible' as const }
              : { status: 'unavailable' as const, reason: 'source_unavailable' as const };
          } catch (error) {
            const shareFailure = readTeamCredentialShareProviderError(error);
            if (shareFailure) return { status: 'unavailable' as const, reason: shareFailure.code };
            if (isConnectedAccountSourceReconnectRequiredError(error)) return { status: 'unavailable' as const,
              reason: CONNECTED_SERVICE_UX_DIAGNOSTIC_CODES.connectedServiceCredentialReconnectRequired };
            throw error;
          } finally { await lease?.release(); }
        })()
      : await resolveTeamCredentialBrokerEligibility({
          ...request,
          readSourceModelCatalogs: readAdmittedSourceModelCatalogs,
          pickPoolAccount,
          ...(signal ? { signal } : {}),
        });
    // A cancelled joiner must not wait again for another caller's transport.
    const admitted = observation.admitted;
    const current = admitted ? (input.getAccountSettingsSnapshot ?? getActiveAccountSettingsSnapshot)() : null;
    if (admitted && (signal?.aborted || current?.scopeKey !== admitted.scopeKey
      || !input.getAccountSettingsSnapshot && getActiveAccountSettingsSnapshotLifetimeToken() !== lifetimeToken)) {
      return { status: 'unavailable', reason: 'source_unavailable' };
    }
    return carryActionFailureDiagnostic(DaemonProviderTeamCredentialBrokerEligibilityResponseV1Schema.parse(result), result);
  };

  const resolveBrokerSourceSelection: RuntimeProviderModelManagementServices['resolveTeamCredentialBrokerSourceSelection'] = async (request) => {
    request.signal.throwIfAborted();
    if (!input.featureGate.isEnabled('providers') || request.machineId !== input.machineId) return null;
    const snapshot = await readAdmittedSnapshot(undefined, request.signal, false);
    if (!snapshot) return null;
    const lease = await (input.acquireRuntimeLease ? input.acquireRuntimeLease()
      : acquireAuthoritativePluginRuntimeRegistryLease({ happyHomeDir: input.happyHomeDir ?? configuration.happyHomeDir }));
    try {
    if (typeof lease.registry.generation !== 'number') return null;
    const registry = resolveProviderContributionRegistryView(lease.registry.contributes, lease.registry.generation, lease.registry.readPluginOccurrenceId);
    const observation = await readProviderConnectionSourceCatalog({ machineId: request.machineId,
      source: { connectionId: request.source.connectionId, expectedConnectionSecurityFingerprint: request.source.connectionSecurityFingerprint },
      snapshot, registry, runtime: sourceRuntime, lifetime: createProviderOperationLifetime({ signal: request.signal }),
      readAdmittedSnapshot: () => readAdmittedSnapshot(undefined, request.signal, false),
      resolveAddresses: input.resolveAddresses, refreshPolicy: 'current_only' });
    const refusal = readSharedConnectionRefusal(observation);
    if (refusal && isSharedConnectionRefusalCodeV1(refusal.code)) throw refusal;
    if (observation.status !== 'success') return null;
    const { catalogs } = projectCurrentProviderConnectionBrokerCatalogs({ observation, registry, application: request.application });
    request.signal.throwIfAborted();
    const candidates = catalogs.flatMap((catalog) => {
      if (catalog.sourceRevision !== request.sourceRevision) return [];
      return catalog.rows.flatMap((row) => {
        if (
          row.descriptor.id !== request.modelId
          || !row.directMaterialization
        ) return [];
        return [{
          endpointTemplateId: row.directMaterialization.endpoint.endpointTemplateId,
          protocol: row.directMaterialization.endpoint.protocol,
          credentialTransport: row.directMaterialization.credentialTransport,
        }];
      });
    });
    const current = (input.getAccountSettingsSnapshot ?? getActiveAccountSettingsSnapshot)();
    if (current?.scopeKey !== snapshot.scopeKey) return null;
    return candidates.length === 1 ? Object.freeze(candidates[0]!) : null;
    } finally { await lease.release(); }
  };

  const mutateModelSettings = async (
    request: DaemonProviderModelSettingsMutationRequestV1,
    signal?: AbortSignal,
  ): Promise<DaemonProviderModelSettingsMutationResponseV1> => {
    const context = 'connectionId' in request
      ? { connectionId: request.connectionId, machineId: request.machineId }
      : { machineId: request.machineId };
    if (!input.featureGate.isEnabled('providers')) {
      return { status: 'error', error: createProviderErrorV1('provider_feature_disabled', context) };
    }
    if (request.machineId !== input.machineId) {
      return { status: 'error', error: createProviderErrorV1('provider_not_enabled_on_machine', context) };
    }

    const lifetime = createProviderOperationLifetime({ signal });
    try {
      if (request.action === 'manualAdd') {
        const snapshot = await awaitWithinProviderOperation(readAdmittedSnapshot(undefined, signal), lifetime);
        const read = snapshot ? readProviderSettingsForCli(snapshot) : null;
        const connection = read?.settings.connections.find((candidate) => candidate.id === request.connectionId);
        if (!connection) {
          return { status: 'error', error: createProviderErrorV1('provider_connection_not_found', context) };
        }
        if (connection.revision !== request.expectedConnectionRevision) {
          return { status: 'error', error: createProviderErrorV1('provider_connection_changed', context) };
        }
        const catalog = resolveProviderManualModelCatalog(
          await awaitWithinProviderOperation(resolveManagementRegistry(), lifetime),
          connection.source,
        );
        if (!catalog || catalog.manualModelPolicy !== 'allowed') {
          return { status: 'error', error: createProviderErrorV1('provider_model_not_found', context) };
        }
        const expectedManualSource: Readonly<
          { kind: 'custom' } | { kind: 'contribution'; contributionKey: string }
        > = connection.source.kind === 'custom'
          ? { kind: 'custom' }
          : { kind: 'contribution', contributionKey: connection.source.contributionKey };
        if (lifetime.signal?.aborted) throw abandonProviderOperation(lifetime, 'cancelled');
        return input.modelSettingsMutation({ ...request, expectedManualSource });
      }

      if (lifetime.signal?.aborted) throw abandonProviderOperation(lifetime, 'cancelled');
      return input.modelSettingsMutation(request);
    } catch (error) {
      if (error instanceof ProviderOperationAbandonedError && error.reason !== 'cancelled') return { status: 'error',
        error: createProviderErrorV1('provider_catalog_unavailable', context) };
      throw error;
    }
  };

  const resolveBindingStatus = async (
    request: DaemonProviderBindingStatusRequestV1,
    context?: Pick<RpcHandlerContext, 'signal' | 'reportOperationDiagnostics'>,
    accountContext?: RuntimeProviderAccountModelProjectionContext,
  ): Promise<DaemonProviderBindingStatusResponseV1> => {
    const connectionId = request.selection.ref.providerConnectionId;
    const errorContext = { ...(connectionId ? { connectionId } : {}), machineId: request.machineId };
    if (!input.featureGate.isEnabled('providers')) {
      return {
        status: 'disabled',
        error: createProviderErrorV1('provider_feature_disabled', errorContext),
      };
    }
    if (request.machineId !== input.machineId || connectionId === null) {
      return {
        status: 'disabled',
        error: createProviderErrorV1('provider_not_enabled_on_machine', errorContext),
      };
    }
    const diagnostics = createProviderOperationPhaseObserver(context?.reportOperationDiagnostics);
    const lifetime = { ...createProviderOperationLifetime({ signal: accountContext?.signal ?? context?.signal }), diagnostics };
    try {
      return await awaitAbortableWithinProviderOperation(async (signal): Promise<DaemonProviderBindingStatusResponseV1> => {
        const operationLifetime = { ...lifetime, signal };
        let snapshot = await observeProviderOperationPhase(operationLifetime, 'catalog', () =>
          awaitWithinProviderOperation(readAdmittedSnapshot(accountContext, signal), operationLifetime));
        // Unread is not missing: only a readable catalog can say that the connection is gone.
        if (!snapshot) return { status: 'incompatible', error: createProviderErrorV1('provider_catalog_unavailable', errorContext) };
        const target = parseBackendTargetKeyV2(request.agentTargetKey);
        const pendingLease = input.acquireRuntimeLease
          ? input.acquireRuntimeLease()
          : acquireAuthoritativePluginRuntimeRegistryLease({
              happyHomeDir: input.happyHomeDir ?? configuration.happyHomeDir,
            });
        let lease: Awaited<typeof pendingLease>;
        try {
          lease = await observeProviderOperationPhase(operationLifetime, 'registry', () =>
            awaitWithinProviderOperation(pendingLease, operationLifetime));
        } catch (error) {
          void pendingLease.then((lateLease) => lateLease.release(), () => {});
          throw error;
        }
        try {
          if (typeof lease.registry.generation !== 'number') {
            return {
              status: 'incompatible',
              error: createProviderErrorV1('provider_endpoint_unavailable', errorContext),
            };
          }
          const agentId = resolveAgentRoutingIdForTarget(lease.registry.contributes, target);
          if (!agentId) {
            return {
              status: 'incompatible',
              error: createProviderErrorV1('provider_endpoint_unavailable', errorContext),
            };
          }
          await observeProviderOperationPhase(operationLifetime, 'registry', () => awaitWithinProviderOperation(
            activateAgentRuntimeContributionOnDemand(lease.registry, agentId), operationLifetime,
          ));
          const registry = resolveProviderContributionRegistryView(
            lease.registry.contributes,
            lease.registry.generation,
            lease.registry.readPluginOccurrenceId,
          );
          const providerSettings = readProviderSettingsForCli(snapshot).settings;
          const dnsEvidenceByEndpointUrl = await observeProviderOperationPhase(operationLifetime, 'dns', () => collectProviderConnectionDnsEvidence({
              connectionId,
              machineId: request.machineId,
              providerSettings,
              registry,
              ...(input.resolveAddresses ? { resolveAddresses: input.resolveAddresses } : {}),
              admitResolution: sharedRuntime.probeInfrastructure.scheduler.runDns,
              lifetime: operationLifetime,
            }));
          const connectionResolution = resolveProviderConnectionForMachine({
            connectionId,
            machineId: request.machineId,
            providerSettings,
            registry,
            dnsEvidenceByEndpointUrl,
          });
          if (connectionResolution.status === 'resolved'
            && connectionResolution.record.deployment.kind === 'external') {
            const scope = {
              ...(accountContext ? createProviderAccountOperationScope(accountContext) : {}),
              lifetime: operationLifetime, registry,
              dnsEvidenceByConnectionId: new Map([[connectionId, dnsEvidenceByEndpointUrl]]),
            };
            // Presentation owns probe selection and readiness. A ready catalog
            // may still contain only another operation's selected references.
            const presented = await admittedRuntime.resolvePresentationCatalogContext({ connectionId, machineId: request.machineId }, undefined, scope);
            if (presented.status === 'error' && presented.error.savedSecretReason !== undefined) {
              if (scope.savedSecretOperationContext) return { status: 'incompatible', error: presented.error };
              const admitted = await admittedRuntime.resolveCatalogContext({ connectionId, machineId: request.machineId }, undefined, scope);
              if (admitted.status === 'error') return { status: 'incompatible', error: admitted.error };
            }
            if (scope.savedSecretOperationContext || presented.status === 'error' && presented.error.savedSecretReason !== undefined) {
              const current = await readAdmittedSnapshot(accountContext, signal, false);
              if (!current) return { status: 'incompatible', error: createProviderErrorV1('provider_catalog_unavailable', errorContext) };
              snapshot = current;
            }
          }
          let managedPurposeBindingSnapshot:
            import('@happier-dev/protocol').QualifiedConnectedAccountPurposeBindingsV1
            | undefined;
          let managedProviderRuntime:
            import('@/plugins/projection/registry/types')
              .ResolvedManagedProviderRuntime
            | undefined;
          const resolveBindingIntent = accountContext
            ? accountContext.resolveManagedPurposeBindingIntent
            : input.resolveManagedPurposeBindingIntent;
          if (
            connectionResolution.status === 'resolved'
            && connectionResolution.record.deployment.kind === 'managedLocal'
          ) {
            const { deployment } = connectionResolution.record;
            if (!resolveBindingIntent) {
              const error = createProviderErrorV1(
                'provider_connection_invalid',
                errorContext,
              );
              return { status: 'incompatible', error };
            }
            try {
              managedPurposeBindingSnapshot =
                await observeProviderOperationPhase(operationLifetime, 'purpose_bindings', () =>
                  awaitAbortableWithinProviderOperation(signal => resolveManagedProviderPurposeBindingSnapshot({
                    implementationIdentity: deployment.implementationIdentity,
                    connectedAccounts: deployment.managedRuntime.connectedAccounts,
                    purposeBindingIntents: deployment.purposeBindingIntents,
                    resolveBindingIntent,
                    signal,
                  }), operationLifetime));
              managedProviderRuntime = await observeProviderOperationPhase(operationLifetime, 'managed_runtime', () =>
                awaitWithinProviderOperation(Promise.resolve(lease.registry.acquireManagedProviderRuntime?.(
                  deployment.implementationIdentity,
                )), operationLifetime)) ?? undefined;
              if (!managedProviderRuntime?.isCurrent()) {
                throw new Error('Managed Provider runtime is unavailable');
              }
            } catch (error) {
              return { status: 'incompatible', error: providerManagedPurposeBindingError(error, errorContext) };
            }
          }
          const catalogSnapshot = snapshot;
          let runtimeCatalogSelection: Awaited<ReturnType<typeof resolveProviderRuntimeCatalogSelectionObservation>>;
          try {
            runtimeCatalogSelection = await observeProviderOperationPhase(operationLifetime, 'catalog', () =>
              awaitAbortableWithinProviderOperation(signal => resolveProviderRuntimeCatalogSelectionObservation({
                selection: request.selection,
                machineId: request.machineId,
                accountSettings: catalogSnapshot.settings,
                accountSettingsScopeKey: catalogSnapshot.scopeKey,
                savedSecretResources: catalogSnapshot.savedSecretResources,
                savedSecretMaterializer: createSavedSecretMaterializerFromSnapshotV1(catalogSnapshot, {
                  isCurrent: () => !operationLifetime.signal?.aborted,
                }),
                providerSettings,
                registry,
                dnsEvidenceByEndpointUrl,
                runtimeStateStore: sharedRuntime.runtimeStore,
                ...(accountContext?.accountReadScope
                  ? { readModelProjection: createAccountScopedProviderModelProjectionReader({
                      ...accountContext.accountReadScope,
                      localAdmittedProjection: { machineId: input.machineId, read: (projection, signal) =>
                        projectModelsForAccount(projection, { ...accountContext, signal }) },
                    }) }
                  : !accountContext && readBindingModelProjection ? { readModelProjection: readBindingModelProjection } : {}),
                signal,
                ...(resolveBindingIntent
                  ? { resolveManagedPurposeBindingIntent: resolveBindingIntent }
                  : {}),
                ...(managedPurposeBindingSnapshot ? { managedPurposeBindingSnapshot } : {}),
              }), operationLifetime));
          } catch (error) {
            if (error instanceof ProviderOperationAbandonedError) throw error;
            const parsed = ProviderErrorV1Schema.safeParse(error);
            return { status: 'incompatible', error: parsed.success ? parsed.data
              : createProviderErrorV1('provider_endpoint_unavailable', errorContext, error) };
          }
          const authorizationInput = {
            selection: request.selection,
            machineId: request.machineId,
            agentTargetKey: request.agentTargetKey,
            agentId,
            accountSettings: snapshot.settings,
            savedSecretResources: snapshot.savedSecretResources,
            providerSettings,
            registry,
            dnsEvidenceByEndpointUrl,
            requiresMachineGrant: snapshot.requiresMachineGrant,
            lease,
            ...(managedProviderRuntime ? { managedProviderRuntime } : {}),
            ...(managedPurposeBindingSnapshot
              ? { managedPurposeBindingSnapshot }
              : {}),
            ...(runtimeCatalogSelection?.model
              ? { runtimeModelDescriptor: runtimeCatalogSelection.model }
              : {}),
            ...(runtimeCatalogSelection?.catalogObserved
              ? { runtimeCatalogSnapshotExists: true }
              : {}),
          };
          let resolved = resolveProviderSpawnAuthorization({ ...authorizationInput,
            savedSecretMaterializer: createSavedSecretMaterializerFromSnapshotV1(snapshot, {
              isCurrent: () => !operationLifetime.signal?.aborted,
            }),
          });
          if (!resolved.ok && resolved.error.savedSecretReason !== undefined) {
            const selected = resolveProviderSpawnSelection(authorizationInput);
            if (selected.ok) {
              const admitted = await admitRuntimeProviderSavedSecret({ connection: selected.selection.record,
                providerSettings, snapshot, getAccountSettingsSnapshot: accountContext
                  ? accountContext.getAccountSettingsSnapshot
                  : input.getAccountSettingsSnapshot ?? getActiveAccountSettingsSnapshot,
                lifetime: operationLifetime, additionalCredentials: selected.selection.selectedCredentialTransport?.additionalCredentials,
                ...(accountContext ? { operationContext: accountContext.savedSecretOperationContext ?? null } : {}) });
              resolved = admitted.ok ? resolveProviderSpawnAuthorization({ ...authorizationInput,
                accountSettings: admitted.snapshot.settings, savedSecretResources: admitted.snapshot.savedSecretResources,
                savedSecretMaterializer: createSavedSecretMaterializerFromSnapshotV1(admitted.snapshot, {
                  isCurrent: () => !operationLifetime.signal?.aborted,
                }),
              }) : admitted;
            }
          }
          if (resolved.ok) {
            return resolved.authorization.bindingSecurityFingerprint === request.launchBinding.bindingSecurityFingerprint
              ? { status: 'current' }
              : {
                  status: 'changed',
                  nextBindingSecurityFingerprint: resolved.authorization.bindingSecurityFingerprint,
                };
          }
          const error = resolved.error;
          switch (error.code) {
            case 'provider_connection_not_found':
              return { status: 'connection_missing', error };
            case 'provider_contribution_unavailable':
              return { status: 'contribution_unavailable', error };
            case 'provider_account_grant_stale':
            case 'provider_machine_grant_stale':
            case 'provider_authorization_changed':
            case 'provider_binding_changed':
              return { status: 'grant_stale', error };
            case 'provider_connection_disabled':
            case 'provider_not_enabled_on_machine':
            case 'provider_secret_missing':
            case 'provider_feature_disabled':
              return { status: 'disabled', error };
            default:
              return { status: 'incompatible', error };
          }
        } finally {
          await observeProviderOperationPhase(operationLifetime, 'registry', () => lease.release());
        }
      }, lifetime);
    } catch (error) {
      if (error instanceof ProviderOperationAbandonedError && error.reason !== 'cancelled') {
        return { status: 'incompatible', error: createProviderErrorV1('provider_catalog_unavailable', errorContext) };
      }
      throw error;
    } finally { diagnostics.finish(); }
  };

  const batchForAccount: RuntimeProviderModelManagementServices['batchForAccount'] = (request, context) =>
    sharedRuntime.batchForAccount(request, createProviderAccountOperationScope(context), context.signal);
  const probeForAccount: RuntimeProviderModelManagementServices['probeForAccount'] = async (request, context) => {
    const scope = createProviderAccountOperationScope(context);
    const result = 'kind' in request ? await sharedRuntime.probeDraft(request, { signal: context.signal }, scope)
      : await sharedRuntime.probeForAccount(request, scope, { signal: context.signal });
    return result.status === 'success' ? { ...result, models: [...result.models] } : result;
  };
  const resolveBindingStatusForAccount: RuntimeProviderModelManagementServices['resolveBindingStatusForAccount'] =
    (request, context) => resolveBindingStatus(request, undefined,
      // A guest's own Settings stay withheld here: the connection they sent is all this check may read.
      { ...context, getAccountSettingsSnapshot: createProviderAccountOperationScope(context).getAccountSettingsSnapshot });
  const projectModelsForAccount: RuntimeProviderModelManagementServices['projectModelsForAccount'] =
    async (request, context) => {
      const operation = context.savedSecretOperationContext;
      const selected = operation?.selectedProviderConnection;
      if (!selected || !operation) {
        return projectModels({ ...request, refreshPolicy: request.forceRefresh ? undefined : 'current_only' }, context);
      }
      // A list names the connection as its source; a Session's later model checks name the one it runs on.
      const connectionId = request.providerConnection?.connectionId ?? request.sourceConnectionId;
      if (request.machineId !== selected.machineId || connectionId !== selected.catalog.connections[0]?.id
        || request.application || request.connectedAccountTarget || request.connectedServices
        || request.nativeSource || request.sourceCatalog || request.teamCredentialResources
        || request.includeTeamCredentialRequestPolicySupport) {
        return { status: 'error', error: createProviderErrorV1('provider_authorization_changed', { machineId: request.machineId }) };
      }
      const snapshot = readProviderProjectionSnapshot(operation);
      return projectModels({ ...request, refreshPolicy: selected.credentials ? request.refreshPolicy : 'current_only' }, {
        ...context, getAccountSettingsSnapshot: () => snapshot,
      });
    };
  const nativeSourceServices = createTeamCredentialNativeSourceServices({ machineId: input.machineId,
    isFeatureEnabled: () => input.featureGate.isEnabled('providers'),
    context: input.teamCredentialNativeSource,
    getAccountSettingsSnapshot: input.getAccountSettingsSnapshot ?? getActiveAccountSettingsSnapshot,
    acquireRuntimeLease: input.acquireRuntimeLease ?? (() => acquireAuthoritativePluginRuntimeRegistryLease({
      happyHomeDir: input.happyHomeDir ?? configuration.happyHomeDir })),
    projectSourceModels: async (request, signal) => {
      const projection = await projectAdmittedModels(request, undefined, signal, undefined, undefined, 'vendor-native');
      return projection.status === 'error' ? { ...projection, error: sharedConnectionErrorV1(projection.error) } : projection;
    },
    resolveAddresses: input.resolveAddresses,
  });
  return Object.freeze({
    probe: sharedRuntime.probe,
    batch: sharedRuntime.batch,
    batchForAccount,
    probeForAccount,
    refreshUsage: sharedRuntime.refreshUsage,
    probeDraft: sharedRuntime.probeDraft,
    models: sharedRuntime.models,
    summary: sharedRuntime.summary,
    resolveCatalogContext: sharedRuntime.resolveCatalogContext,
    projectModels: (request: DaemonProviderModelProjectionRequestV1, signal?: AbortSignal, context?: Pick<RpcHandlerContext, 'machineAdmission' | 'callerInputAuthorization' | 'localActionContext'>) =>
      projectModels(request, undefined, signal, undefined, context),
    projectModelsForAccount,
    readSourceModelCatalogs,
    prepareTeamCredentialNativeSource: nativeSourceServices.prepare,
    resolveTeamCredentialRequestPolicySupport,
    resolveTeamCredentialResourceTestCandidate: resolveResourceTestCandidate,
    resolveTeamCredentialBrokerEligibility: resolveBrokerEligibility,
    resolveTeamCredentialBrokerSourceSelection: resolveBrokerSourceSelection,
    mutateModelSettings,
    resolveBindingStatus,
    resolveBindingStatusForAccount,
    runtimeStore: sharedRuntime.runtimeStore,
    probeInfrastructure: sharedRuntime.probeInfrastructure,
    observeConnectedAccountSourceModels: input.observeConnectedAccountSourceModels,
    loadModel: service.loadNow,
    cancelModelLoad: service.cancelNow,
    unloadModel: service.unloadNow,
    modelLoadForAccount: async (request, context) => {
      const root = context.savedSecretOperationContext;
      const accountScopeKey = context.admittedAccount
        ? JSON.stringify([context.admittedAccount.homeId, context.admittedAccount.accountId]) : undefined;
      const scope = {
        accountScopeKey,
        getAccountSettingsSnapshot: context.getAccountSettingsSnapshot,
        isAccountCurrent: context.isCurrent,
        savedSecretOperationContext: root,
      };
      if (request.action === 'cancel' || !root?.selectedProviderConnection) {
        return rpcHandler(request, { signal: context.signal, accountScope: scope });
      }
      const operation = createInvocationSavedSecretOperationContextV1({
        credentials: root.credentials, machineAdmission: root.machineAdmission, secretSources: root.secretSources,
        serverHttpBaseUrl: root.serverHttpBaseUrl, snapshot: readProviderProjectionSnapshot(root), isCurrent: root.isCurrent,
        // The keys sent with the connection are the only ones this computer can use for it.
        ...(root.selectedProviderConnection.credentials ? { selectedProviderConnection: root.selectedProviderConnection } : {}),
      });
      try {
        return await rpcHandler(request, { signal: context.signal, accountScope: {
          ...scope, getAccountSettingsSnapshot: operation.readSnapshot, savedSecretOperationContext: operation,
        } });
      } finally {
        operation.withdrawCatalog();
      }
    },
    rpcHandler,
  });
}
