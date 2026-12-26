import { projectProviderModelLoadCapability, resolveProviderSourceCatalog } from '../registry/sourceFacts';
import { projectProviderCatalogGatewaySlots } from '../catalog/assemble';
import { qualifiedPurposeKey } from '@happier-dev/protocol/connect/connectedAccountPurposeBindings';
import { randomUUID } from 'node:crypto';
import { toManagedServiceResponse } from '@happier-dev/plugin-sdk/managed-services';
import { projectProviderModelGenerationSettings } from '@happier-dev/protocol/models/descriptor';
import { lookup } from 'node:dns/promises';

import { createProviderEndpointFingerprintV1, createProviderProbeRequestFingerprintV1, createProviderManagedProbeRequestFingerprintV1, createProviderProbeObservationIdentityV1 } from '@happier-dev/protocol/providers/securityFingerprintsV1';
import { createProviderErrorV1, ProviderErrorV1Schema } from '@happier-dev/protocol/providers/errors';
import { projectActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { readOwnRecordValue } from '@happier-dev/protocol/providers/ownRecordValue';
import { resolveProviderSecretBindingIdV1 } from '@happier-dev/protocol/providers/settings/operationsV1';
import { readContributedProviderCatalogParserIds } from '@happier-dev/protocol/plugins/contributions/catalog';
import { createProviderManagedRuntimeDeclarationEqualityKeyV1, resolveProviderManagedRuntimeFromContributionV1,
  type ProviderBatchRequestV1, type ProviderBatchResultV1 } from '@happier-dev/protocol/providers/contributions';
import { serializeModelVisibilityRefV1 } from '@happier-dev/protocol/providers/model-selection';
import { readSessionModelRefProviderConnectionId } from '@happier-dev/protocol/providers/selection/v2';
import type { ProviderErrorV1, ProviderCatalogProbeV1, ProviderCatalogRuntimeStateRecordV1, ProviderMergedCatalogRowV1, ProviderObservationAuthorizationFingerprintV1, ProviderProbeObservationIdentityV1, ProviderRuntimeStateFileV1, ProviderSettingsV1 } from '@happier-dev/protocol';
import type { ProviderSecurityFingerprintValuesV1 } from '@happier-dev/protocol/providers/fingerprints';
import type { DaemonProviderDraftProbeRequestV1, DaemonProviderModelProjectionRequestV1, DaemonProviderModelProjectionResponseV1, DaemonProviderUsageRefreshRequestV1, DaemonProviderUsageRefreshResponseV1 } from '@happier-dev/protocol/rpc/providers';

import { configuration } from '@/configuration';
import { readStoredCredentials } from '@/persistence';
import { resolveServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { createAccountScopedProviderCatalogReader, createAccountScopedProviderModelProjectionReader, type AccountScopedProviderReadInput } from '@/providers/modelManagement/remoteProjection';
import { createAccountConnectionModelProjectionRequest } from '@/providers/broker/applicationProjection';
import { isRemoteProviderGatewayPlacement } from '@/providers/managed/gatewayPlacement';
import { acquireAuthoritativePluginRuntimeRegistryLease } from '@/plugins/runtime/reload/runtimeLease';
import type { PluginRuntimeRegistryLease } from '@/plugins/runtime/reload/controller';
import type { PinnedHttpStreamTransport } from '@/network/pinnedHttp';
import { createProviderConnectionHttpTransport, isProviderConnectionTransportFailure } from '@/providers/broker/providerConnectionHttpTransport';
import { logProviderUnexpectedFailure } from '@/providers/diagnostics';
import { readProviderModelNameCatalog, resolveProviderContributionRegistryView } from '@/providers/registry/contributions';
import {
  resolveProviderConnectionForMachine,
  resolveProviderConnectionForMachineFromSettingsRead,
  resolveProviderConnectionSecurityFingerprintMatch,
  type ProviderContributionRegistryView,
  type ProviderEndpointDnsEvidence,
  type ResolvedProviderConnectionRecord,
} from '@/providers/registry';
import {
  createProviderModelLoadCatalogPort,
  readCurrentManagedSourceModelCatalogs,
  selectCurrentProviderCatalogRuntimeRecord,
} from '@/providers/modelManagement/catalog';
import type { ProviderModelLoadCatalogPort } from '@/providers/modelManagement/load';
import { projectProviderCatalogPresentation } from '@/providers/catalog';
import { createProviderRuntimeStateStore, type ProviderRuntimeStateStore } from '@/providers/runtimeState';
import { getActiveAccountSettingsSnapshot, getActiveAccountSettingsSnapshotLifetimeToken, type ActiveAccountSettingsSnapshot } from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import { projectAccountProviderConnectionModelsV1 } from '@happier-dev/protocol/providers/catalog/accountModelProjectionV1';
import { createProviderCatalogAdmissionError as catalogAdmissionError, readProviderSettingsForCli } from '@/providers/settings/read';
import { prepareProviderConnectionsCatalogForCli, refreshProviderConnectionsCatalogForCli } from '@/providers/settings/hydrate';
import type { SavedSecretCatalogResourceInputV1 } from '@/settings/secrets/savedSecretCatalog';
import { acquireSavedSecretMaterializerForOperation, type SavedSecretOperationReferenceV1 } from '@/settings/secrets/savedSecretCatalogRead';
import type { TargetSecretSourcesV1 } from '@/plugins/runtime/lifecycle/contributions/targetSecretSources';
import {
  awaitAbortableWithinProviderOperation,
  awaitWithinProviderOperation,
  createProviderOperationLifetime,
  createProviderOperationPhaseObserver,
  observeProviderOperationPhase,
  ProviderOperationAbandonedError,
} from '@/providers/operationLifetime';
import {
  assessProviderDispatch,
  providerConnectionResolutionError,
  resolveProviderProbeAuthorization,
  type ProviderProbeHostAuthorizationTicket,
} from '@/providers/spawn/resolve';
import { collectProviderConnectionDnsEvidence } from '@/providers/registry/dnsEvidence';
import {
  createRuntimeProviderModelLoadAuthorizationPort,
  createRuntimeProviderProbeAuthorizationPort,
  type RuntimeProviderModelLoadAuthorizationPort,
} from '@/providers/spawn/probePort';

import {
  createProviderCatalogRefreshFingerprint,
  createProviderCatalogService,
  type ContributedProviderCatalogParserBinding,
  type ContributedProviderCatalogParsers,
  type ProviderCatalogRefreshResult,
  type ProviderManagedCatalogRuntimePort,
  type ProviderProbeEndpoint,
} from './catalog';
import { createProviderProbeHttpClient } from './client';
import { createProviderManagedCatalogRuntimePort } from './managedRuntime';
import {
  createResolvedProviderProbeObservationIdentity,
  createResolvedProviderProbeRunner,
  createProviderSavedModelsRpcHandler,
  createProviderSavedProbeRpcHandler,
  ProviderProbeRpcResolutionError,
  type ProviderProbeWaiterLifetime,
  type ProviderSavedModelsRpcResult,
  type ResolvedProviderProbeRpcRequest,
} from './rpc';
import {
  createProviderProbeScheduler,
} from './scheduler';
import {
  createProviderDraftProbeSchedulerKey,
  createProviderDraftProbeService,
  type ProviderDraftProbeAccountScope,
} from './draft';
import { createProviderHealthProbeService } from './health';
import { selectProviderConnectionRuntimeSummary } from '@/providers/connections/runtimeSummary';
import type {
  ProviderConnectionRuntimeSummary,
  ProviderConnectionRuntimeSummaryInput,
} from '@/providers/connections/service/types';
import type { ProviderLocalCatalogFallbackResult } from './localCommand';
import type { ProviderProbeOperationScope } from './authorization';
import { admitRuntimeProviderSavedSecret, resolveRuntimeProviderCredential, type RuntimeProviderSavedSecretAdmission } from '@/providers/spawn/runtimeCredential';
import { resolveProviderCredentialReference } from '@/providers/spawn/credentials';
import { createProviderRedactionLease } from '@/providers/spawn/redaction';
import { createSavedSecretMaterializerFromSnapshotV1 } from '@/settings/secrets/savedSecretCatalog';
import { refreshProviderConnectionUsage, type ProviderUsageParserBinding } from '@/daemon/connectedServices/accountUsage/providerConnectionUsage';
import { readConnectedAccountProviderUsage, type ConnectedAccountUsageAuthority } from '@/daemon/connectedServices/accountUsage/connectedAccountUsageAuthority';
import { DEFAULT_CONNECTED_SERVICE_QUOTA_FRESHNESS_MS } from '@/daemon/connectedServices/quotas/resolveConnectedServiceQuotasDaemonOptions';
import type {
  ResolveManagedProviderPurposeBindingIntent,
} from '@/providers/managed/resolvePurposeBindingSnapshot';
import {
  providerManagedPurposeBindingError,
  resolveManagedProviderPurposeBindingSnapshot,
} from '@/providers/managed/resolvePurposeBindingSnapshot';

type AdmittedProbeSecretMaterial = Readonly<{
  snapshot: ActiveAccountSettingsSnapshot;
  resolveSavedSecretMaterializer: NonNullable<ProviderProbeOperationScope['resolveSavedSecretMaterializer']>;
  release(): void;
}>;

type SavedResolution = Readonly<{
  savedSecretSnapshot?: ActiveAccountSettingsSnapshot;
  resolveSavedSecretMaterializer?: ProviderProbeOperationScope['resolveSavedSecretMaterializer'];
  acquireProbeSecretMaterial?: () => AdmittedProbeSecretMaterial;
  request: ResolvedProviderProbeRpcRequest;
  connection: ResolvedProviderConnectionRecord;
  providerSettings: ProviderSettingsV1;
  registry: ProviderContributionRegistryView;
  dnsEvidenceByEndpointUrl: ProviderEndpointDnsEvidence;
  accountSettingsBasis?: ProviderProbeOperationScope['accountSettingsBasis'];
}>;

type SavedResolutionResult =
  | Readonly<{ ok: true; value: SavedResolution }>
  | Readonly<{ ok: false; error: ProviderErrorV1 }>;

type SavedProbeMode = 'catalog' | 'health';

type RuntimeProviderIdentity = Readonly<{
  connectionId: string;
  machineId: string;
}>;

type RuntimeProviderPresentationIdentity = RuntimeProviderIdentity & Readonly<{
  expectedConnectionSecurityFingerprint?: string;
}>;

/** Exact facts carried by a single live Provider operation. */
export type RuntimeProviderOperationScope = ProviderProbeOperationScope & Readonly<{
  /** Existing primary admission for this exact same-Machine launch projection. */
  admittedPrimaryCredential?: RuntimeProviderSavedSecretAdmission;
  /** Null is explicit Account custody without an issued transport reader. */
  accountReadScope?: AccountScopedProviderReadInput | null;
}>;

/** Exact Account settings basis for one bulk presentation pass. */
export type RuntimeProviderPresentationResolutionBasis = Readonly<{
  snapshot: ActiveAccountSettingsSnapshot;
  settingsRead: ReturnType<typeof readProviderSettingsForCli>;
  /** Display facts from the exact registry lease held by this presentation pass. */
  modelNameCatalog?: ReturnType<typeof readProviderModelNameCatalog>;
  resolveManagedPurposeBindingIntent?: ResolveManagedProviderPurposeBindingIntent;
}>;

type RuntimeProviderSummaryInput =
  | RuntimeProviderIdentity
  | ProviderConnectionRuntimeSummaryInput;

export type RuntimeProviderCatalogContext =
  | Readonly<{ status: 'error'; error: ProviderErrorV1 }>
  | Readonly<{
      status: 'success';
      connection: ResolvedProviderConnectionRecord;
      providerSettings: ProviderSettingsV1;
      runtimeState: ProviderRuntimeStateFileV1;
      allowedObservationAuthorizationFingerprints: readonly ProviderObservationAuthorizationFingerprintV1[];
      expectedEndpointObservations: readonly Readonly<{
        endpointTemplateId: string;
        endpointFingerprint: string;
      }>[];
      catalogFingerprint: ReturnType<typeof createProviderCatalogRefreshFingerprint> | null;
      catalogRuntimeRecord: ProviderCatalogRuntimeStateRecordV1 | null;
      catalogRuntimeKey: ProviderCatalogRuntimeStateRecordV1['key'] | null;
      modelNameCatalog?: ReturnType<typeof readProviderModelNameCatalog>;
      observationError?: ProviderErrorV1;
      sourceFingerprints?: ProviderSecurityFingerprintValuesV1;
    }>;

/** Probed connections publish whether the admitted catalog has ever settled an observation. */
export function readProviderCatalogObserved(context: Extract<RuntimeProviderCatalogContext, { status: 'success' }>): boolean | undefined {
  return 'probes' in resolveProviderSourceCatalog(context.connection)
    ? context.catalogRuntimeRecord?.state.snapshot != null : undefined;
}

/** Reproject observations without reopening the same immutable presentation
 * admission after demand refresh has spent its containing operation budget. */
export function projectProviderCatalogContextRuntimeState(
  context: Extract<RuntimeProviderCatalogContext, { status: 'success' }>,
  runtimeState: ProviderRuntimeStateFileV1,
): Extract<RuntimeProviderCatalogContext, { status: 'success' }> {
  const record = context.catalogFingerprint === null ? null : selectCurrentProviderCatalogRuntimeRecord({
    state: runtimeState,
    machineId: context.connection.machineId,
    connectionId: context.connection.connectionId,
    catalogFingerprint: context.catalogFingerprint,
    allowedObservationAuthorizationFingerprints: context.allowedObservationAuthorizationFingerprints,
  });
  return { ...context, runtimeState, catalogRuntimeRecord: record, catalogRuntimeKey: record?.key ?? null };
}

export type RuntimeProviderServices = Readonly<{
  batch(request: ProviderBatchRequestV1, signal?: AbortSignal): Promise<ProviderBatchResultV1>;
  batchForAccount(
    request: ProviderBatchRequestV1,
    scope: Omit<RuntimeProviderOperationScope, 'lifetime'>,
    signal: AbortSignal,
  ): Promise<ProviderBatchResultV1>;
  refreshUsage(request: DaemonProviderUsageRefreshRequestV1, waiterLifetime?: ProviderProbeWaiterLifetime,
    accountScope?: Omit<RuntimeProviderOperationScope, 'lifetime'>): Promise<DaemonProviderUsageRefreshResponseV1>;
  probe(
    rawInput: unknown,
    trigger?: 'manual_refresh' | 'enable',
    waiterLifetime?: ProviderProbeWaiterLifetime,
  ): Promise<ProviderCatalogRefreshResult>;
  probeForAccount(
    request: Readonly<{ connectionId: string; machineId: string }>,
    scope: Omit<RuntimeProviderOperationScope, 'lifetime'>,
    waiterLifetime?: ProviderProbeWaiterLifetime,
  ): Promise<ProviderCatalogRefreshResult>;
  probeDraft(
    request: DaemonProviderDraftProbeRequestV1,
    waiterLifetime?: ProviderProbeWaiterLifetime,
    accountScope?: ProviderDraftProbeAccountScope,
  ): Promise<ProviderCatalogRefreshResult>;
  models(rawInput: unknown, signal?: AbortSignal, scope?: Omit<RuntimeProviderOperationScope, 'lifetime'>): Promise<ProviderSavedModelsRpcResult>;
  summary(input: RuntimeProviderSummaryInput, scope?: Omit<RuntimeProviderOperationScope, 'lifetime'>): Promise<
    | Readonly<{ status: 'error'; error: ProviderErrorV1 }>
    | Readonly<{
        status: 'success';
        probeObservationIdentity: ProviderProbeObservationIdentityV1;
        summary: ProviderConnectionRuntimeSummary;
      }>
  >;
  modelLoadCatalog: ProviderModelLoadCatalogPort<unknown>;
  modelLoadAuthorization: RuntimeProviderModelLoadAuthorizationPort;
  resolveCatalogContext(
    identity: RuntimeProviderIdentity,
    runtimeStateOverride?: ProviderRuntimeStateFileV1,
    scope?: RuntimeProviderOperationScope,
  ): Promise<RuntimeProviderCatalogContext>;
  resolvePresentationCatalogContext(
    identity: RuntimeProviderPresentationIdentity,
    runtimeStateOverride?: ProviderRuntimeStateFileV1,
    scope?: RuntimeProviderOperationScope,
    settingsBasis?: RuntimeProviderPresentationResolutionBasis,
  ): Promise<RuntimeProviderCatalogContext>;
  readPlacedModelProjection(
    request: DaemonProviderModelProjectionRequestV1 & Readonly<{ sourceConnectionId: string }>,
    scope: RuntimeProviderOperationScope,
  ): Promise<DaemonProviderModelProjectionResponseV1 | null>;
  scheduleDemandRefresh(
    identity: RuntimeProviderIdentity,
    trigger: 'detail_open' | 'picker_open' | 'manual_refresh',
    scope?: RuntimeProviderOperationScope,
  ): Promise<ProviderErrorV1 | null>;
  runtimeStore: ProviderRuntimeStateStore;
  probeInfrastructure: Readonly<{
    client: ReturnType<typeof createProviderProbeHttpClient>;
    scheduler: ReturnType<typeof createProviderProbeScheduler>;
  }>;
}>;

/**
 * Acquires the exact catalog wire formats a Provider's plugin contributes.
 * Provider contributions activate on demand, so this reaches the authoritative
 * plugin runtime rather than reading a stale projection.
 */
export type ResolveContributedProviderCatalogParsers = (
  identity: Readonly<{ pluginId: string; localId: string }>,
) => Promise<ContributedProviderCatalogParserBinding | null>;

async function acquireContributedProviderCatalogParsers(
  acquireRuntimeLease: () => Promise<PluginRuntimeRegistryLease>,
  identity: Readonly<{ pluginId: string; localId: string }>,
): Promise<ContributedProviderCatalogParserBinding | null> {
  const lease = await acquireRuntimeLease();
  try {
    const acquired = await lease.registry.acquireProviderCatalogParsers?.(identity);
    // Acquisition admits the parser once. A finite probe keeps its captured
    // implementation even if a later reload replaces the plugin.
    return acquired
      ? Object.freeze({
          pluginId: identity.pluginId,
          parsersByFormat: acquired.parsersByFormat,
        })
      : null;
  } finally {
    await lease.release();
  }
}

function sourceCatalog(connection: ResolvedProviderConnectionRecord) {
  return resolveProviderSourceCatalog(connection);
}

function staticModels(catalog: ReturnType<typeof sourceCatalog>) {
  return 'staticModels' in catalog ? catalog.staticModels : [];
}

function catalogMembershipPolicy(catalog: ReturnType<typeof sourceCatalog>) {
  return 'membershipPolicy' in catalog ? catalog.membershipPolicy : undefined;
}

function savedProbeDeclarations(connection: ResolvedProviderConnectionRecord) {
  const catalog = sourceCatalog(connection);
  const catalogProbes: readonly ProviderCatalogProbeV1[] = 'probes' in catalog ? catalog.probes : [];
  const primaryProbes = catalogProbes.filter(probe => !probe.supplemental);
  const availabilityProbe = connection.source.kind === 'contribution'
    ? connection.source.definition.discovery?.availabilityProbe
    : undefined;
  return {
    catalog: catalogProbes.length > 0 ? catalogProbes : availabilityProbe ? [availabilityProbe] : [],
    health: connection.deployment.kind === 'managedLocal'
      ? undefined
      : availabilityProbe ?? (primaryProbes.length === 1 ? primaryProbes[0] : undefined),
  };
}

function expectedEndpointObservations(request: ResolvedProviderProbeRpcRequest) {
  if (request.managedSources) return [];
  return request.probes.filter(probe => !probe.supplemental).map((probe) => {
    const endpoint = request.endpoints.find((candidate) =>
      candidate.endpointTemplateId === probe.endpointTemplateId);
    if (!endpoint) throw new TypeError('Resolved provider probe endpoint is absent');
    const probeRequestFingerprint = createProviderProbeRequestFingerprintV1({
      method: 'GET',
      endpointUrl: endpoint.normalizedUrl,
      path: probe.path,
      parser: probe.parser,
      publicHeaders: endpoint.publicHeaders,
    });
    return {
      endpointTemplateId: endpoint.endpointTemplateId,
      endpointFingerprint: createProviderEndpointFingerprintV1({
        endpointTemplateId: endpoint.endpointTemplateId,
        protocol: endpoint.protocol,
        probeRequestFingerprint,
      }),
    };
  });
}

function sourceCatalogFallback(connection: ResolvedProviderConnectionRecord) {
  return connection.source.kind === 'contribution'
    ? connection.source.definition.discovery?.catalogFallback
    : undefined;
}

function sourceForRow(row: ProviderMergedCatalogRowV1): 'manual' | 'static' | 'probe' {
  return row.confidence === 'manual'
    ? 'manual'
    : row.confidence === 'verified_static'
      ? 'static'
      : 'probe';
}

/**
 * Daemon-owned provider probe/catalog composition. Callers supply only saved
 * connection and machine identity; every endpoint, probe, grant, credential,
 * and catalog fact is re-derived from current daemon state.
 */
type RuntimeProviderServicesInput = Readonly<{
  machineId: string;
  featureGate?: Readonly<{ isEnabled(featureId: 'providers'): boolean }>;
  happyHomeDir?: string;
  resolveSharedGateway?: import('@/plugins/runtime/invocation/services/managedServicesAdapter').ResolveSharedManagedProviderGatewayBinding;
  registry?: ProviderContributionRegistryView;
  resolveRegistry?: () => ProviderContributionRegistryView | Promise<ProviderContributionRegistryView>;
  getAccountSettingsSnapshot?: () => ActiveAccountSettingsSnapshot | null;
  secretSources?: TargetSecretSourcesV1;
  runtimeStore?: ProviderRuntimeStateStore;
  client?: ReturnType<typeof createProviderProbeHttpClient>;
  resolveAddresses?: (hostname: string) => Promise<readonly string[]>;
  localCandidateUrlsByConnectionId?: Parameters<typeof resolveProviderConnectionForMachine>[0]['localCandidateUrlsByConnectionId'];
  createObservationId?: () => string;
  modelLoadEnabled?: () => boolean;
  localCatalogFallback?: Readonly<{
    run(input: Readonly<{
      descriptor: NonNullable<ReturnType<typeof sourceCatalogFallback>>;
      endpointUrl: string;
      contributedCatalogParsers?: ContributedProviderCatalogParsers;
      lifetime?: import('../operationLifetime').ProviderOperationLifetime;
    }>): Promise<ProviderLocalCatalogFallbackResult>;
  }>;
  managedCatalogRuntime?: ProviderManagedCatalogRuntimePort<
    ProviderProbeHostAuthorizationTicket
  >;
  readManagedModelCatalogs?: Parameters<typeof createProviderCatalogService>[0]['readManagedModelCatalogs'];
  resolveManagedPurposeBindingIntent?: ResolveManagedProviderPurposeBindingIntent;
  resolveContributedCatalogParsers?: ResolveContributedProviderCatalogParsers;
  resolveContributedUsageParsers?: (identity: Readonly<{ pluginId: string; localId: string }>) => Promise<ProviderUsageParserBinding | null>;
  connectedAccountUsage?: ConnectedAccountUsageAuthority;
  acquireRuntimeLease?: () => Promise<PluginRuntimeRegistryLease>;
  openBatchHttp?: PinnedHttpStreamTransport;
  openTeamDirect?: Parameters<typeof createRuntimeProviderProbeAuthorizationPort>[0]['openTeamDirect'];
}>;

export function createRuntimeProviderServices(input: RuntimeProviderServicesInput): RuntimeProviderServices {
  return composeRuntimeProviderServices(input).services;
}

export function composeRuntimeProviderServices(input: RuntimeProviderServicesInput) {
  const happyHomeDir = input.happyHomeDir ?? configuration.happyHomeDir;
  const acquireRuntimeLease = input.acquireRuntimeLease
    ?? (() => acquireAuthoritativePluginRuntimeRegistryLease({ happyHomeDir }));
  const resolveRegistry = input.resolveRegistry ?? (input.registry
    ? () => input.registry!
    : async () => {
        const lease = await acquireAuthoritativePluginRuntimeRegistryLease({ happyHomeDir });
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
      });
  const resolveContributedCatalogParsers = input.resolveContributedCatalogParsers
    ?? ((identity: Readonly<{ pluginId: string; localId: string }>) =>
      acquireContributedProviderCatalogParsers(acquireRuntimeLease, identity));
  const resolveContributedUsageParsers = input.resolveContributedUsageParsers ?? (async (identity) => {
    const lease = await acquireAuthoritativePluginRuntimeRegistryLease({ happyHomeDir });
    try {
      return await lease.registry.acquireProviderUsageParsers?.(identity) ?? null;
    } finally { await lease.release(); }
  });
  const getSnapshot = input.getAccountSettingsSnapshot ?? getActiveAccountSettingsSnapshot;
  const resolveManagedPurposeBindingIntent = input.resolveManagedPurposeBindingIntent;
  const client = input.client ?? createProviderProbeHttpClient({});
  const runtimeStore = input.runtimeStore ?? createProviderRuntimeStateStore({
    happyHomeDir,
    machineId: input.machineId,
  });
  const authorization = createRuntimeProviderProbeAuthorizationPort({
    resolveRegistry,
    secretSources: input.secretSources,
    getAccountSettingsSnapshot: getSnapshot,
    ...(input.resolveAddresses ? { resolveAddresses: input.resolveAddresses } : {}),
    ...(input.localCandidateUrlsByConnectionId
      ? { localCandidateUrlsByConnectionId: input.localCandidateUrlsByConnectionId }
      : {}),
    ...(input.resolveManagedPurposeBindingIntent
      ? {
          resolveManagedPurposeBindingIntent:
            input.resolveManagedPurposeBindingIntent,
        }
      : {}),
    ...(input.openTeamDirect ? { openTeamDirect: input.openTeamDirect } : {}),
  });
  const modelLoadAuthorization = createRuntimeProviderModelLoadAuthorizationPort({
    resolveRegistry,
    secretSources: input.secretSources,
    getAccountSettingsSnapshot: getSnapshot,
    ...(input.resolveAddresses ? { resolveAddresses: input.resolveAddresses } : {}),
    ...(input.localCandidateUrlsByConnectionId
      ? { localCandidateUrlsByConnectionId: input.localCandidateUrlsByConnectionId }
      : {}),
    ...(input.openTeamDirect ? { openTeamDirect: input.openTeamDirect } : {}),
  });
  const readManagedModelCatalogs = input.readManagedModelCatalogs;
  const catalogService = createProviderCatalogService({
    client,
    authorization,
    runtimeStore,
    createObservationId: input.createObservationId ?? randomUUID,
    ...(input.localCatalogFallback ? { localCatalogFallback: input.localCatalogFallback } : {}),
    readManagedModelCatalogs: readManagedModelCatalogs && (request => {
      const { scope } = request;
      if (!scope || scope.resolveContributedCatalogParsers) return readManagedModelCatalogs(request);
      return readManagedModelCatalogs({ ...request, scope: { ...scope, resolveContributedCatalogParsers } });
    }),
    managedCatalogRuntime: input.managedCatalogRuntime ?? createProviderManagedCatalogRuntimePort({
      happyHomeDir,
      ...(input.resolveSharedGateway ? { resolveSharedGateway: input.resolveSharedGateway } : {}),
    }),
  });
  const healthProbeService = createProviderHealthProbeService({
    refresh: (request) => catalogService.refresh(request),
  });
  const scheduler = createProviderProbeScheduler();
  const draftProbeService = createProviderDraftProbeService({
    machineId: input.machineId,
    secretSources: input.secretSources,
    getAccountSettingsSnapshot: getSnapshot,
    resolveAddresses: input.resolveAddresses ?? (async (hostname) =>
      (await lookup(hostname, { all: true, verbatim: true })).map((entry) => entry.address)),
    client,
    ...(input.openTeamDirect ? { openTeamDirect: input.openTeamDirect } : {}),
  });
  const providerFeatureDisabled = (identity: Readonly<{ connectionId: string; machineId: string }>) => ({
    status: 'error' as const,
    error: createProviderErrorV1('provider_feature_disabled', identity),
  });
  const providerProbeUnavailable = (
    detail: RuntimeProviderIdentity & Pick<ProviderErrorV1, 'failureCause'>,
  ): Readonly<{ status: 'error'; error: ProviderErrorV1 }> => ({
    status: 'error',
    error: createProviderErrorV1('provider_endpoint_unavailable', detail),
  });
  const isProviderFeatureEnabled = () => input.featureGate?.isEnabled('providers') === true;

  const withOperationLifetime = (
    scope: RuntimeProviderOperationScope | undefined,
    signal?: AbortSignal,
  ): RuntimeProviderOperationScope => scope ?? {
      lifetime: createProviderOperationLifetime({
        ...(signal ? { signal } : {}),
      }),
    };

  const catalogDeadlineError = (identity: RuntimeProviderIdentity, error: ProviderOperationAbandonedError) =>
    createProviderErrorV1('provider_catalog_unavailable', { ...identity,
      failureCause: projectActionFailureCauseV1(error, 'providers.catalog.deadline'),
    });

  const authorizationChanged = (identity: RuntimeProviderIdentity, reason: string) =>
    createProviderErrorV1('provider_authorization_changed', { ...identity,
      failureCause: { phase: 'providers.catalog.currentness', errorClass: 'Error', errorCode: reason, httpStatus: null },
    });

  const refreshAmbientCatalog = async (identity: RuntimeProviderIdentity, lifetime: RuntimeProviderOperationScope['lifetime']) => {
    // An issued snapshot reader retains its caller's already-admitted basis.
    if (input.getAccountSettingsSnapshot) return null;
    const snapshot = getSnapshot();
    if (!snapshot?.scopeKey) return createProviderErrorV1('provider_connection_not_found', identity);
    try {
      const catalog = await awaitWithinProviderOperation(refreshProviderConnectionsCatalogForCli({
        expectedScopeKey: snapshot.scopeKey, signal: lifetime.signal,
      }), lifetime);
      return catalog.status === 'ready' ? null : catalogAdmissionError(catalog, identity);
    } catch (error) {
      if (error instanceof ProviderOperationAbandonedError && error.reason === 'deadline') return catalogDeadlineError(identity, error);
      throw error;
    }
  };

  async function resolveConnectionContext(
    identity: Readonly<{ connectionId: string; machineId: string }>,
    scope: RuntimeProviderOperationScope,
    settingsBasis?: RuntimeProviderPresentationResolutionBasis,
  ) {
    if (scope.isAccountCurrent && !await scope.isAccountCurrent()) {
      return { ok: false as const, error: authorizationChanged(identity, 'account_scope_retired') };
    }
    const readSnapshot = scope.getAccountSettingsSnapshot ?? getSnapshot;
    let snapshot = settingsBasis?.snapshot ?? readSnapshot();
    if (!snapshot) {
      return { ok: false as const, error: createProviderErrorV1('provider_connection_not_found', identity) };
    }
    if (!settingsBasis && !scope.accountSettingsBasis && snapshot?.providerConnectionsCatalog?.status !== 'ready') {
      if (scope.getAccountSettingsSnapshot) return { ok: false as const,
        error: catalogAdmissionError(snapshot.providerConnectionsCatalog, identity) };
      if (!snapshot?.scopeKey) return { ok: false as const, error: createProviderErrorV1('provider_settings_invalid', identity) };
      let catalog;
      try {
        catalog = await awaitWithinProviderOperation(prepareProviderConnectionsCatalogForCli({
          expectedScopeKey: snapshot.scopeKey, signal: scope.lifetime.signal,
        }), scope.lifetime);
      } catch (error) {
        if (error instanceof ProviderOperationAbandonedError && error.reason === 'deadline') {
          return { ok: false as const, error: catalogDeadlineError(identity, error) };
        }
        throw error;
      }
      snapshot = readSnapshot();
      if (catalog.status !== 'ready') return { ok: false as const, error: catalogAdmissionError(catalog, identity) };
      if (!snapshot) return { ok: false as const, error: authorizationChanged(identity, 'account_snapshot_unavailable') };
    }
    const scopedAccountSettingsBasisIsCurrent = !settingsBasis
      && scope.accountSettingsBasis !== undefined
      && scope.accountSettingsBasis.scopeKey === snapshot?.scopeKey;
    if (!settingsBasis && scope.accountSettingsBasis && !scopedAccountSettingsBasisIsCurrent) {
      return {
        ok: false as const,
        error: authorizationChanged(identity, 'account_scope_changed'),
      };
    }
    // Nested phases consume the admitted model/settings facts. Only Account
    // identity and the caller's local cancellation can withdraw this work.
    const accountSettings = settingsBasis?.snapshot.settings
      ?? (scopedAccountSettingsBasisIsCurrent
        ? scope.accountSettingsBasis!.accountSettings
        : snapshot!.settings);
    const settingsRead = settingsBasis?.settingsRead
      ?? (scopedAccountSettingsBasisIsCurrent
        ? scope.accountSettingsBasis!.settingsRead
        : readProviderSettingsForCli(snapshot!));
    const admittedAccountSettingsBasis = settingsBasis
      ? scope.accountSettingsBasis
      : scopedAccountSettingsBasisIsCurrent
        ? scope.accountSettingsBasis
        : snapshot?.scopeKey
          ? {
              scopeKey: snapshot.scopeKey,
              settingsVersion: snapshot.settingsVersion,
              providerConnectionsCatalog: snapshot.providerConnectionsCatalog,
              accountSettings: snapshot.settings,
              settingsRead,
            }
          : undefined;
    const providerSettings = settingsRead.settings;
    let registry = scope.registry;
    if (!registry) {
      registry = await awaitWithinProviderOperation(
        Promise.resolve().then(() => resolveRegistry()),
        scope.lifetime,
      );
    }
    if (!registry) {
      throw new TypeError('Provider contribution registry resolution returned no registry');
    }
    if (
      scope.dnsEvidenceByConnectionId
      && !scope.dnsEvidenceByConnectionId.has(identity.connectionId)
    ) {
      return {
        ok: false as const,
        error: authorizationChanged(identity, 'connection_dns_evidence_missing'),
      };
    }
    let dnsEvidenceByEndpointUrl = scope.dnsEvidenceByConnectionId?.get(identity.connectionId);
    if (!scope.dnsEvidenceByConnectionId) {
        dnsEvidenceByEndpointUrl = await collectProviderConnectionDnsEvidence({
          connectionId: identity.connectionId,
          machineId: identity.machineId,
          providerSettings,
          registry,
          ...(input.resolveAddresses ? { resolveAddresses: input.resolveAddresses } : {}),
          admitResolution: scheduler.runDns,
          lifetime: scope.lifetime,
        });
    }
    if (!dnsEvidenceByEndpointUrl) {
      return {
        ok: false as const,
        error: authorizationChanged(identity, 'dns_evidence_unavailable'),
      };
    }
    const resolution = resolveProviderConnectionForMachineFromSettingsRead({
      ...identity,
      registry,
      dnsEvidenceByEndpointUrl,
      requiresMachineGrant: snapshot?.requiresMachineGrant,
      ...(input.localCandidateUrlsByConnectionId
        ? { localCandidateUrlsByConnectionId: input.localCandidateUrlsByConnectionId }
        : {}),
    }, settingsRead);
    if (resolution.status !== 'resolved') {
      return { ok: false as const, error: providerConnectionResolutionError(resolution, identity.machineId) };
    }
    return {
      ok: true as const,
      value: {
        connection: resolution.record,
        readSnapshot,
        accountReadScope: scope.accountReadScope,
        isAccountCurrent: scope.isAccountCurrent,
        savedSecretOperationContext: scope.savedSecretOperationContext,
        managedRuntimeAccount: scope.managedRuntimeAccount,
        snapshot,
        savedSecretMaterializer: createSavedSecretMaterializerFromSnapshotV1(snapshot, {
          isCurrent: () => !scope.lifetime.signal?.aborted,
        }),
        providerSettings,
        settingsRead,
        accountSettings,
        accountSettingsScopeKey: admittedAccountSettingsBasis?.scopeKey,
        savedSecretResources: snapshot?.savedSecretResources,
        resolveManagedPurposeBindingIntent: settingsBasis?.resolveManagedPurposeBindingIntent
          ?? scope.resolveManagedPurposeBindingIntent ?? (scope.getAccountSettingsSnapshot ? undefined : input.resolveManagedPurposeBindingIntent),
        registry,
        dnsEvidenceByEndpointUrl,
        ...(admittedAccountSettingsBasis
          ? { accountSettingsBasis: admittedAccountSettingsBasis }
          : {}),
        ...(scope.resolveContributedCatalogParsers
          ? {
              resolveContributedCatalogParsers:
                scope.resolveContributedCatalogParsers,
            }
          : {}),
        lifetime: scope.lifetime,
      },
    };
  }

  async function resolveSavedFromConnectionContext(
    identity: Readonly<{ connectionId: string; machineId: string }>,
    context: Omit<Extract<Awaited<ReturnType<typeof resolveConnectionContext>>, { ok: true }>['value'], 'readSnapshot' | 'snapshot'>,
    mode: SavedProbeMode,
    savedSecretResources = context.savedSecretResources,
    admitSelectedCredentials?: (additionalCredentials: Parameters<typeof admitRuntimeProviderSavedSecret>[0]['additionalCredentials']) => Promise<
      Readonly<{ ok: true; snapshot: ActiveAccountSettingsSnapshot }> | Readonly<{ ok: false; error: ProviderErrorV1 }>
    >,
  ): Promise<SavedResolutionResult> {
    const {
      connection,
      providerSettings,
      settingsRead,
      accountSettings,
      registry,
      dnsEvidenceByEndpointUrl,
      resolveContributedCatalogParsers: operationParserResolver,
      accountSettingsBasis,
      lifetime,
      resolveManagedPurposeBindingIntent,
    } = context;
    const accountSettingsScopeKey = context.accountSettingsScopeKey;
    let savedSecretMaterializer = context.savedSecretMaterializer;
    if (!connection.authorization.authorized) {
      return { ok: false, error: createProviderErrorV1(connection.authorization.errorCode, identity) };
    }
    const catalog = sourceCatalog(connection);
    // Availability checks must remain one exact plugin-declared request. Catalog
    // refresh keeps the provider's ordered probe/fallback behavior, while health
    // prefers the explicit availability request and never guesses between
    // multiple catalog probes.
    const declarations = savedProbeDeclarations(connection);
    const probes = mode === 'health' ? declarations.health ? [declarations.health] : [] : declarations.catalog;
    const catalogFallback = mode === 'catalog' ? sourceCatalogFallback(connection) : undefined;
    // A declared catalog format the host does not bundle is implemented by the
    // declaring plugin. Resolve it once per request so both deployments reach
    // exactly the same implementation the declaration names.
    const contributedFormats = connection.source.kind === 'contribution'
      ? readContributedProviderCatalogParserIds(
          connection.source.definition as unknown as Readonly<Record<string, unknown>>,
        )
      : [];
    const needsContributedCatalogParsers = contributedFormats.length > 0
      && connection.source.kind === 'contribution'
      && (probes.some((probe) => contributedFormats.includes(probe.parser))
        // The command fallback declares a format from the same contributed
        // vocabulary, so a plugin whose only contributed format serves the
        // fallback must still reach its own implementation.
        || (catalogFallback ? contributedFormats.includes(catalogFallback.parser) : false));
    const contributedCatalogParsers = needsContributedCatalogParsers && connection.source.kind === 'contribution'
      ? await awaitWithinProviderOperation(
          (operationParserResolver ?? resolveContributedCatalogParsers)({
            pluginId: connection.source.pluginId,
            localId: connection.source.definition.id,
          }),
          lifetime,
        )
      : null;
    if (needsContributedCatalogParsers && (!contributedCatalogParsers || connection.source.kind !== 'contribution'
      || contributedCatalogParsers.pluginId !== connection.source.pluginId)) {
      return { ok: false, error: createProviderErrorV1('provider_contribution_unavailable', identity) };
    }
    if (connection.deployment.kind === 'managedLocal') {
      if (mode === 'health') {
        return {
          ok: true,
          value: {
            connection,
            providerSettings,
            registry,
            dnsEvidenceByEndpointUrl,
            ...(accountSettingsBasis ? { accountSettingsBasis } : {}),
            request: {
              ...identity,
              endpoints: [],
              probes: [],
              observationAuthorizationFingerprints: [],
              authorizationGrant: {
                kind: connection.authorization.grantKind,
                fingerprint: connection.authorization.grantFingerprint,
                confirmedAt: connection.authorization.grantConfirmedAt,
              },
            },
          },
        };
      }
      if (connection.source.kind !== 'contribution') {
        return {
          ok: false,
          error: createProviderErrorV1('provider_probe_authorization_invalid', identity),
        };
      }
      const contributionSource = connection.source;
      const managedDeployment = connection.deployment;
      const contribution = registry.providersByContributionKey.get(
        contributionSource.contributionKey,
      );
      const sourceRegistryVersion = 'sourceRegistryVersion' in catalog
        ? catalog.sourceRegistryVersion
        : undefined;
      const managedEndpointTemplateIds = new Set(
        probes.map((probe) => probe.endpointTemplateId),
      );
      if (catalogFallback) {
        managedEndpointTemplateIds.add(catalogFallback.endpointTemplateId);
      }
      const endpointTemplates = [...managedEndpointTemplateIds].map(
        (endpointTemplateId) => contributionSource.definition.endpointTemplates.find(
          (candidate) => candidate.id === endpointTemplateId,
        ),
      );
      const contributionManagedRuntime =
        contribution?.definition.managedRuntime
          ? resolveProviderManagedRuntimeFromContributionV1({
              implementationIdentity: contribution.identity,
              definition: { ...contribution.definition, managedRuntime: contribution.definition.managedRuntime },
              connectedAccountDeclarations: contribution.connectedAccountDeclarations,
            })
          : null;
      if (
        !contribution
        || !contribution.definition.managedRuntime
        || !contributionManagedRuntime
        || (catalog.source !== 'static' && (probes.length === 0 || sourceRegistryVersion === undefined))
        || endpointTemplates.some((endpointTemplate) => !endpointTemplate)
        || endpointTemplates.some((endpointTemplate) =>
          !managedDeployment.managedRuntime.endpointTemplateIds.includes(
            endpointTemplate!.id,
          ))
        || createProviderManagedRuntimeDeclarationEqualityKeyV1({
          implementationIdentity: contribution.identity,
          managedRuntime: contributionManagedRuntime,
        })
          !== createProviderManagedRuntimeDeclarationEqualityKeyV1({
            implementationIdentity: managedDeployment.implementationIdentity,
            managedRuntime: managedDeployment.managedRuntime,
          })
      ) {
        return {
          ok: false,
          error: createProviderErrorV1('provider_probe_authorization_invalid', identity),
        };
      }
      if (!resolveManagedPurposeBindingIntent) {
        return {
          ok: false,
          error: createProviderErrorV1(
            'provider_connection_invalid',
            identity,
          ),
        };
      }
      let purposeBindingResolution;
      try {
        purposeBindingResolution =
          await observeProviderOperationPhase(lifetime, 'purpose_bindings', () =>
            awaitAbortableWithinProviderOperation(signal => resolveManagedProviderPurposeBindingSnapshot({
              implementationIdentity: managedDeployment.implementationIdentity,
              connectedAccounts: managedDeployment.managedRuntime.connectedAccounts ?? [],
              purposeBindingIntents: managedDeployment.purposeBindingIntents,
              resolveBindingIntent: resolveManagedPurposeBindingIntent,
              signal,
            }), lifetime));
      } catch (error) {
        return {
          ok: false,
          error: providerManagedPurposeBindingError(error, identity),
        };
      }
      // Static catalogs still admit the exact managed declaration and current
      // purpose bindings, but have no transport observation to authorize.
      // The catalog assembler remains the authority for their declared rows.
      if (catalog.source === 'static') {
        return {
          ok: true,
          value: {
            connection, providerSettings, registry, dnsEvidenceByEndpointUrl,
            ...(accountSettingsBasis ? { accountSettingsBasis } : {}),
            request: {
              ...identity, endpoints: [], probes: [], observationAuthorizationFingerprints: [],
              authorizationGrant: {
                kind: connection.authorization.grantKind,
                fingerprint: connection.authorization.grantFingerprint,
                confirmedAt: connection.authorization.grantConfirmedAt,
              },
            },
          },
        };
      }
      if (sourceRegistryVersion === undefined) {
        return { ok: false, error: createProviderErrorV1('provider_probe_authorization_invalid', identity) };
      }
      const managedSources = endpointTemplates.map((endpointTemplate) => ({
        implementationIdentity: managedDeployment.implementationIdentity,
        managedRuntime: managedDeployment.managedRuntime,
        purposeBindings: purposeBindingResolution,
        endpointTemplateId: endpointTemplate!.id,
        protocol: endpointTemplate!.protocol,
        sourceRegistryVersion,
        publicHeaders: endpointTemplate!.publicHeaders ?? {},
      } as const));
      const managedSourceByEndpointTemplateId = new Map(
        managedSources.map((source) => [source.endpointTemplateId, source] as const),
      );
      const authorizationFingerprints = new Set<ProviderObservationAuthorizationFingerprintV1>();
      for (const probe of probes) {
        const managedSource = managedSourceByEndpointTemplateId.get(probe.endpointTemplateId);
        if (!managedSource) {
          return {
            ok: false,
            error: createProviderErrorV1('provider_probe_authorization_invalid', identity),
          };
        }
        const probeRequestFingerprint = createProviderManagedProbeRequestFingerprintV1({
          ...managedSource,
          method: 'GET',
          path: probe.path,
          parser: probe.parser,
        });
        const resolvedAuthorization = resolveProviderProbeAuthorization({
          request: {
            deployment: 'managedLocal',
            ...identity,
            implementationIdentity: managedSource.implementationIdentity,
            managedRuntime: managedSource.managedRuntime,
            purposeBindings: managedSource.purposeBindings,
            endpointTemplateId: managedSource.endpointTemplateId,
            protocol: managedSource.protocol,
            sourceRegistryVersion: managedSource.sourceRegistryVersion,
            path: probe.path,
            parser: probe.parser,
            probeRequestFingerprint,
          },
          managedPurposeBindingSnapshot: purposeBindingResolution,
          accountSettingsScopeKey,
          accountSettings,
          savedSecretMaterializer,
          providerSettings,
          settingsRead,
          registry,
          dnsEvidenceByEndpointUrl,
          ...(input.localCandidateUrlsByConnectionId
            ? { localCandidateUrlsByConnectionId: input.localCandidateUrlsByConnectionId }
            : {}),
        });
        if (!resolvedAuthorization.ok) {
          return { ok: false, error: resolvedAuthorization.error };
        }
        authorizationFingerprints.add(
          resolvedAuthorization.observationAuthorizationFingerprint,
        );
      }
      return {
        ok: true,
        value: {
          connection,
          providerSettings,
          registry,
          dnsEvidenceByEndpointUrl,
          ...(accountSettingsBasis ? { accountSettingsBasis } : {}),
          request: {
            ...identity,
            endpoints: [],
            probes,
            managedSources,
            ...(contributedCatalogParsers ? { contributedCatalogParsers } : {}),
            observationAuthorizationFingerprints: [...authorizationFingerprints].sort(),
            authorizationGrant: {
              kind: connection.authorization.grantKind,
              fingerprint: connection.authorization.grantFingerprint,
              confirmedAt: connection.authorization.grantConfirmedAt,
            },
          },
        },
      };
    }
    const credential = connection.source.kind === 'contribution'
      ? connection.source.definition.credential
      : connection.source.template.credential;
    if (admitSelectedCredentials) {
      const protocols = new Set(probes.flatMap(probe => connection.endpoints
        .filter(endpoint => endpoint.endpointTemplateId === probe.endpointTemplateId).map(endpoint => endpoint.protocol)));
      const additionalCredentials = credential?.transports.filter(transport => transport.uses.includes('probe')
        && transport.protocols.some(protocol => protocols.has(protocol))).flatMap(transport => transport.additionalCredentials ?? []);
      const admission = await admitSelectedCredentials(additionalCredentials);
      if (!admission.ok) return admission;
      savedSecretResources = admission.snapshot.savedSecretResources;
      savedSecretMaterializer = createSavedSecretMaterializerFromSnapshotV1(admission.snapshot, {
        isCurrent: () => !lifetime.signal?.aborted,
      });
    }
    const endpoints: ProviderProbeEndpoint[] = connection.endpoints.map((endpoint) => ({
      endpointTemplateId: endpoint.endpointTemplateId,
      protocol: endpoint.protocol,
      normalizedUrl: endpoint.normalizedUrl,
      publicHeaders: endpoint.publicHeaders,
      customEndpoint: connection.source.kind === 'custom',
      credentialPolicy: credential === undefined
        ? 'none'
        : credential.required ? 'required' : 'optional',
    }));
    const authorizationFingerprints = new Set<ProviderObservationAuthorizationFingerprintV1>();
    for (const probe of probes) {
      const endpoint = connection.endpoints.find((candidate) => candidate.endpointTemplateId === probe.endpointTemplateId);
      if (!endpoint) throw new TypeError('Resolved provider probe endpoint is absent');
      const probeRequestFingerprint = createProviderProbeRequestFingerprintV1({
        method: 'GET',
        endpointUrl: endpoint.normalizedUrl,
        path: probe.path,
        parser: probe.parser,
        publicHeaders: endpoint.publicHeaders,
      });
      const resolvedAuthorization = resolveProviderProbeAuthorization({
        request: {
          ...identity,
          endpointTemplateId: endpoint.endpointTemplateId,
          endpointUrl: endpoint.normalizedUrl,
          protocol: endpoint.protocol,
          path: probe.path,
          parser: probe.parser,
          probeRequestFingerprint,
        },
        accountSettings,
        accountSettingsScopeKey,
        savedSecretResources,
        savedSecretMaterializer,
        providerSettings,
        settingsRead,
        registry,
        dnsEvidenceByEndpointUrl,
        ...(input.localCandidateUrlsByConnectionId
          ? { localCandidateUrlsByConnectionId: input.localCandidateUrlsByConnectionId }
          : {}),
      });
      if (!resolvedAuthorization.ok) return { ok: false, error: resolvedAuthorization.error };
      authorizationFingerprints.add(resolvedAuthorization.observationAuthorizationFingerprint);
    }
    return {
      ok: true,
      value: {
        connection,
        providerSettings,
        registry,
        dnsEvidenceByEndpointUrl,
        ...(accountSettingsBasis ? { accountSettingsBasis } : {}),
        request: {
          ...identity,
          endpoints,
          probes,
          ...(catalogFallback ? { catalogFallback } : {}),
          ...(contributedCatalogParsers ? { contributedCatalogParsers } : {}),
          observationAuthorizationFingerprints: Object.freeze([...authorizationFingerprints].sort()),
          authorizationGrant: {
            kind: connection.authorization.grantKind,
            fingerprint: connection.authorization.grantFingerprint,
            confirmedAt: connection.authorization.grantConfirmedAt,
          },
        },
      },
    };
  }

  async function resolveSaved(
    identity: Readonly<{ connectionId: string; machineId: string }>,
    mode: SavedProbeMode = 'catalog',
    scope: RuntimeProviderOperationScope,
    admittedSnapshot?: ActiveAccountSettingsSnapshot,
    admittedPrimaryCredential?: RuntimeProviderSavedSecretAdmission,
  ): Promise<SavedResolutionResult> {
    const context = await resolveConnectionContext(identity, scope);
    if (!context.ok) return context;
    return resolveSavedFromAdmittedContext(identity, context.value, mode, scope, admittedSnapshot, admittedPrimaryCredential);
  }

  async function resolveSavedFromAdmittedContext(
    identity: RuntimeProviderIdentity,
    context: Extract<Awaited<ReturnType<typeof resolveConnectionContext>>, { ok: true }>['value'],
    mode: SavedProbeMode,
    scope: RuntimeProviderOperationScope,
    admittedSnapshot?: ActiveAccountSettingsSnapshot,
    admittedPrimaryCredential?: RuntimeProviderSavedSecretAdmission,
  ): Promise<SavedResolutionResult> {
    const snapshot = context.snapshot;
    if (!snapshot) return { ok: false, error: authorizationChanged(identity, 'account_snapshot_unavailable') };
    if (admittedSnapshot && admittedSnapshot.scopeKey !== snapshot.scopeKey) {
      return { ok: false, error: authorizationChanged(identity, 'account_scope_changed') };
    }
    let savedSecretSnapshot = admittedSnapshot ?? snapshot;
    let references: SavedSecretOperationReferenceV1[] = [];
    const resolved = await resolveSavedFromConnectionContext(identity, context, mode, savedSecretSnapshot.savedSecretResources,
      async additionalCredentials => {
        const definition = context.connection.source.kind === 'contribution'
          ? context.connection.source.definition : context.connection.source.template;
        references = definition.credential ? [definition.credential.slotId, ...(additionalCredentials ?? []).map(row => row.slotId)]
          .flatMap(slotId => {
            const ref = resolveProviderSecretBindingIdV1(context.providerSettings, identity.connectionId, identity.machineId, slotId);
            return ref ? [{ ref }] : [];
          }) : [];
        // Catalog and health in one operation share the authoritative catalog observation.
        if (admittedSnapshot) return { ok: true, snapshot: savedSecretSnapshot };
        const admission = await admitRuntimeProviderSavedSecret({
          connection: context.connection, providerSettings: context.providerSettings,
          snapshot: savedSecretSnapshot, getAccountSettingsSnapshot: scope.getAccountSettingsSnapshot ?? getSnapshot,
          lifetime: scope.lifetime, additionalCredentials, admittedPrimaryCredential,
          ...(scope.getAccountSettingsSnapshot ? { operationContext: scope.savedSecretOperationContext ?? null } : {}),
        });
        if (admission.ok) savedSecretSnapshot = admission.snapshot;
        return admission;
      });
    const createMaterializerResolver = (materialSnapshot: ActiveAccountSettingsSnapshot) => {
      // This closure belongs to the admitted phase. Metadata resolution leaves it
      // unused; all authenticated requests in the phase share its acquisition.
      let materializer: ReturnType<typeof acquireSavedSecretMaterializerForOperation> | undefined;
      return (signal?: AbortSignal) => materializer ??= acquireSavedSecretMaterializerForOperation({
        snapshot: materialSnapshot,
        references,
        operationContext: scope.savedSecretOperationContext ?? undefined,
        secretSources: input.secretSources,
        signal,
        isCurrent: () => (scope.getAccountSettingsSnapshot ?? getSnapshot)()?.scopeKey === materialSnapshot.scopeKey
          && !signal?.aborted,
      });
    };
    const resolveSavedSecretMaterializer = createMaterializerResolver(savedSecretSnapshot);
    // Active snapshot refreshes retire and zero shared DEK buffers in place.
    // An admitted probe copies only its live DEKs for the duration of the
    // scheduled transport and zeroes those copies when that refresh settles.
    const acquireProbeSecretMaterial = (): AdmittedProbeSecretMaterial => {
      const clonedKeys: Uint8Array[] = [];
      const savedSecretResources = savedSecretSnapshot.savedSecretResources?.map(resource => {
        if (!resource.resourceDataKey) return resource;
        const resourceDataKey = new Uint8Array(resource.resourceDataKey);
        clonedKeys.push(resourceDataKey);
        return { ...resource, resourceDataKey };
      });
      const isolatedSnapshot = savedSecretResources
        ? { ...savedSecretSnapshot, savedSecretResources }
        : savedSecretSnapshot;
      return {
        snapshot: isolatedSnapshot,
        resolveSavedSecretMaterializer: createMaterializerResolver(isolatedSnapshot),
        release() {
          for (const key of clonedKeys) key.fill(0);
        },
      };
    };
    return resolved.ok
      ? { ok: true, value: { ...resolved.value, savedSecretSnapshot, resolveSavedSecretMaterializer, acquireProbeSecretMaterial } }
      : resolved;
  }

  const projectResolvedCatalogContext = (
    identity: Readonly<{ connectionId: string; machineId: string }>,
    resolved: SavedResolution,
    runtimeState: Awaited<ReturnType<ProviderRuntimeStateStore['read']>>,
    modelNameCatalog = readProviderModelNameCatalog(resolved.registry),
  ) => {
    const request = resolved.request;
    const catalogFingerprint = request.probes.length === 0
      ? null
      : createProviderCatalogRefreshFingerprint(request);
    return projectProviderCatalogContextRuntimeState({
      status: 'success' as const,
      connection: resolved.connection,
      modelNameCatalog,
      providerSettings: resolved.providerSettings,
      runtimeState,
      allowedObservationAuthorizationFingerprints: request.observationAuthorizationFingerprints,
      expectedEndpointObservations: expectedEndpointObservations(request),
      catalogFingerprint,
      catalogRuntimeRecord: null,
      catalogRuntimeKey: null,
    }, runtimeState);
  };

  const resolveCatalogContext = async (
    identity: Readonly<{ connectionId: string; machineId: string }>,
    runtimeStateOverride?: Awaited<ReturnType<ProviderRuntimeStateStore['read']>>,
    scope?: RuntimeProviderOperationScope,
  ) => {
    const resolved = await resolveSaved(identity, 'catalog', withOperationLifetime(scope));
    if (!resolved.ok) return { status: 'error' as const, error: resolved.error };
    const runtimeState = runtimeStateOverride ?? await runtimeStore.read();
    return projectResolvedCatalogContext(identity, resolved.value, runtimeState);
  };

  const resolvePresentationCatalogContext: RuntimeProviderServices['resolvePresentationCatalogContext'] = async (
    { expectedConnectionSecurityFingerprint, ...identity }, runtimeStateOverride, scope, settingsBasis,
  ) => {
    const operationScope = withOperationLifetime(scope);
    const connectionContext = await resolveConnectionContext(identity, operationScope, settingsBasis);
    if (!connectionContext.ok) return { status: 'error', error: connectionContext.error };
    const context = connectionContext.value;
    const source = expectedConnectionSecurityFingerprint === undefined ? undefined
      : resolveProviderConnectionSecurityFingerprintMatch(context.connection, expectedConnectionSecurityFingerprint);
    if (source && !source.matches) return { status: 'error', error: createProviderErrorV1('provider_connection_changed', identity) };
    // A requester invocation starts with Account settings and connection metadata.
    // Use the ordinary probe admission to capture the selected Saved Secret facts
    // for the cache fingerprint. The presentation path never executes the probe.
    const resolveLocalCatalog = operationScope.savedSecretOperationContext
      ? () => resolveSavedFromAdmittedContext(identity, context, 'catalog', operationScope, undefined,
        source?.matches ? operationScope.admittedPrimaryCredential : undefined)
      : undefined;
    const projection = await projectPresentationCatalogContext(identity, context,
      runtimeStateOverride ?? await runtimeStore.read(), settingsBasis?.modelNameCatalog, resolveLocalCatalog,
      Boolean(operationScope.savedSecretOperationContext?.selectedProviderConnection));
    return projection.status === 'success' && source
      ? { ...projection, sourceFingerprints: source.fingerprints } : projection;
  };

  async function projectPresentationCatalogContext(
    identity: RuntimeProviderIdentity,
    context: Omit<Extract<Awaited<ReturnType<typeof resolveConnectionContext>>, { ok: true }>['value'], 'readSnapshot' | 'snapshot'>,
    runtimeState: ProviderRuntimeStateFileV1,
    modelNameCatalog?: ReturnType<typeof readProviderModelNameCatalog>,
    resolveLocalCatalog?: () => Promise<SavedResolutionResult>,
    selectedConnection = false,
  ) {
    const configurationOnly = () => ({
      status: 'success' as const,
      connection: context.connection,
      modelNameCatalog: modelNameCatalog ?? readProviderModelNameCatalog(context.registry),
      providerSettings: context.providerSettings,
      runtimeState,
      allowedObservationAuthorizationFingerprints: [] as const,
      expectedEndpointObservations: [] as const,
      catalogFingerprint: null,
      catalogRuntimeRecord: null,
      catalogRuntimeKey: null,
    });
    if (!context.connection.authorization.authorized
      || isRemoteProviderGatewayPlacement(context.connection.connection.gatewayPlacement, identity.machineId)) {
      return configurationOnly();
    }
    const resolved = resolveLocalCatalog ? await resolveLocalCatalog()
      : await resolveSavedFromConnectionContext(identity, context, 'catalog');
    if (!resolved.ok) {
      // Manual rows belong to the requester. No probe observation is admitted.
      if (selectedConnection && (resolved.error.code === 'provider_secret_unavailable' || resolved.error.code === 'provider_secret_missing')) {
        return { ...configurationOnly(), observationError: resolved.error };
      }
      return { status: 'error' as const, error: resolved.error };
    }
    return projectResolvedCatalogContext(identity, resolved.value, runtimeState, modelNameCatalog);
  }

  const runScheduledProbeWithSecretMaterial = (
    catalog: SavedResolution,
    operationScope: RuntimeProviderOperationScope,
    trigger: 'enable' | 'detail_open' | 'picker_open' | 'manual_refresh',
    waiterLifetime: ProviderProbeWaiterLifetime | undefined,
    operationLifetime: RuntimeProviderOperationScope['lifetime'],
    run: Readonly<{
      refresh: Parameters<typeof createResolvedProviderProbeRunner>[0]['refresh'];
      schedule: Parameters<typeof createResolvedProviderProbeRunner>[0]['schedule'];
    }>,
  ): Promise<ProviderCatalogRefreshResult> => {
    const material = catalog.acquireProbeSecretMaterial?.();
    let ownedByRefresh = false;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      material?.release();
    };
    const resolveSavedSecretMaterializer = material?.resolveSavedSecretMaterializer ?? catalog.resolveSavedSecretMaterializer;
    const runner = createResolvedProviderProbeRunner({
      refresh: (request, lifetime) => {
        ownedByRefresh = true;
        try {
          return run.refresh(request, lifetime).finally(release);
        } catch (error) {
          release();
          throw error;
        }
      },
      schedule: run.schedule,
    });
    let pending: Promise<ProviderCatalogRefreshResult>;
    try {
      pending = runner({
        ...catalog.request,
        operationScope: {
          ...operationScope,
          ...(resolveSavedSecretMaterializer ? { resolveSavedSecretMaterializer } : {}),
        },
      }, trigger, waiterLifetime, operationLifetime);
    } catch (error) {
      if (!ownedByRefresh) release();
      throw error;
    }
    if (!ownedByRefresh) {
      void pending.finally(() => {
        if (!ownedByRefresh) release();
      });
    }
    return pending;
  };

  const runResolvedCatalogProbe = (
    catalog: SavedResolution,
    operationScope: RuntimeProviderOperationScope,
    trigger: 'enable' | 'detail_open' | 'picker_open' | 'manual_refresh',
    waiterLifetime: ProviderProbeWaiterLifetime | undefined,
    operationLifetime: RuntimeProviderOperationScope['lifetime'],
  ) => runScheduledProbeWithSecretMaterial(catalog, operationScope, trigger, waiterLifetime, operationLifetime, {
    refresh: (request, lifetime) => catalogService.refresh({
      ...request,
      ...(lifetime?.signal ? { signal: lifetime.signal } : {}),
      ...(lifetime ? { wallDeadlineAtMs: lifetime.wallDeadlineAtMs } : {}),
    }),
    schedule: (key, t, operation, options) => scheduler.runCatalog(key, t, operation, options),
  });

  const runResolvedHealthProbe = (
    health: SavedResolution,
    operationScope: RuntimeProviderOperationScope,
    trigger: 'enable' | 'detail_open' | 'picker_open' | 'manual_refresh',
    waiterLifetime: ProviderProbeWaiterLifetime | undefined,
    operationLifetime: RuntimeProviderOperationScope['lifetime'],
  ) => runScheduledProbeWithSecretMaterial(health, operationScope, trigger, waiterLifetime, operationLifetime, {
    refresh: (request, lifetime) => request.probes.length === 1
      ? healthProbeService.refresh({
          ...request,
          ...(lifetime?.signal ? { signal: lifetime.signal } : {}),
          ...(lifetime ? { wallDeadlineAtMs: lifetime.wallDeadlineAtMs } : {}),
        })
      : Promise.resolve({ status: 'not_supported' as const }),
    schedule: (key, t, operation, options) => scheduler.runHealth(key, t, operation, options),
  });

  async function readPlacedGatewayCatalog<T extends ProviderCatalogRefreshResult | ProviderSavedModelsRpcResult | DaemonProviderModelProjectionResponseV1>(
    identity: RuntimeProviderIdentity,
    context: Extract<Awaited<ReturnType<typeof resolveConnectionContext>>, { ok: true }>['value'],
    read: (reader: ReturnType<typeof createAccountScopedProviderCatalogReader> & Readonly<{
      project: ReturnType<typeof createAccountScopedProviderModelProjectionReader>;
    }>, target: RuntimeProviderIdentity, signal: AbortSignal) => Promise<T>,
  ): Promise<T | Readonly<{ status: 'error'; error: ProviderErrorV1 }> | null> {
    const { connection } = context;
    const placement = connection.connection.gatewayPlacement;
    if (connection.deployment.kind !== 'managedLocal'
      || !isRemoteProviderGatewayPlacement(placement, identity.machineId)) return null;
    if (!connection.authorization.authorized) return {
      status: 'error', error: createProviderErrorV1(connection.authorization.errorCode, identity),
    };
    if (connection.deployment.managedRuntime.sharing !== 'connectionMachine') return {
      status: 'error', error: createProviderErrorV1('provider_connection_invalid', identity),
    };
    if (context.accountReadScope === null) return {
      status: 'error', error: authorizationChanged(identity, 'account_read_scope_unavailable'),
    };
    const admittedScope = {
      lifetime: context.lifetime, registry: context.registry,
      accountSettingsBasis: context.accountSettingsBasis,
      dnsEvidenceByConnectionId: new Map([[identity.connectionId, context.dnsEvidenceByEndpointUrl]]),
      getAccountSettingsSnapshot: context.readSnapshot,
      accountReadScope: context.accountReadScope,
      resolveManagedPurposeBindingIntent: context.resolveManagedPurposeBindingIntent,
      isAccountCurrent: context.isAccountCurrent,
      savedSecretOperationContext: context.savedSecretOperationContext,
      managedRuntimeAccount: context.managedRuntimeAccount,
    };
    // Resolve the hub's source from the peer's admitted catalog, including the
    // hub grant, through the same owner that authorizes a local probe.
    const hub = await resolveSaved({ ...identity, machineId: placement.machineId }, 'catalog', admittedScope);
    if (!hub.ok) return { status: 'error', error: hub.error };
    const readerInput = context.accountReadScope ?? (() => {
      const lifetimeToken = getActiveAccountSettingsSnapshotLifetimeToken();
      return {
        serverUrl: resolveServerHttpBaseUrl(), readCredentials: readStoredCredentials,
        readAccountSettingsSnapshot: async () => context.readSnapshot(),
        isCurrent: () => getActiveAccountSettingsSnapshotLifetimeToken() === lifetimeToken,
      };
    })();
    const reader = { ...createAccountScopedProviderCatalogReader(readerInput),
      project: createAccountScopedProviderModelProjectionReader(readerInput) };
    let result: T;
    try {
      result = await awaitAbortableWithinProviderOperation(signal => read(reader, {
        ...identity, machineId: placement.machineId,
      }, signal), context.lifetime);
    } catch (error) {
      if (error instanceof ProviderOperationAbandonedError && error.reason === 'deadline') return {
        status: 'error', error: catalogDeadlineError(identity, error),
      };
      throw error;
    }
    // A hub reply cannot authorize its requesting peer. Revalidate the exact
    // admitted catalog after transport before disclosing models to that peer.
    const current = await resolveConnectionContext(identity, admittedScope);
    if (!current.ok) return { status: 'error', error: current.error };
    if (!current.value.connection.authorization.authorized) return { status: 'error',
      error: createProviderErrorV1(current.value.connection.authorization.errorCode, identity) };
    if (result.status === 'success') {
      if ('connectionRevision' in result) {
        if (result.connectionRevision !== connection.connection.revision) return {
          status: 'error', error: authorizationChanged(identity, 'hub_connection_revision_changed'),
        };
      } else if ('requestFingerprint' in result) {
        const request = hub.value.request;
        const fingerprints = request.probes.flatMap(probe => {
          const source = request.managedSources?.find(source => source.endpointTemplateId === probe.endpointTemplateId);
          return source ? [createProviderManagedProbeRequestFingerprintV1({ ...source, method: 'GET',
            path: probe.path, parser: probe.parser })] : [];
        });
        if (!fingerprints.includes(result.requestFingerprint)) return {
          status: 'error', error: authorizationChanged(identity, 'hub_request_fingerprint_changed'),
        };
      } else if ('groups' in result && result.groups.some(group => (
        group.connectionId !== identity.connectionId
        || group.connectionRevision !== connection.connection.revision
        || group.sourceAuthority?.connectionSecurityFingerprint !== connection.connectionSecurityFingerprint
        || connection.deployment.kind !== 'managedLocal'
        || group.sourceAuthority?.provider?.identity.pluginId !== connection.deployment.implementationIdentity.pluginId
        || group.sourceAuthority?.provider?.identity.localId !== connection.deployment.implementationIdentity.localId
        || group.rows.some(row => readSessionModelRefProviderConnectionId(row.ref) !== identity.connectionId
          || row.ref.agentTargetKey !== result.agentTargetKey || row.descriptor.id !== row.ref.modelId)
      ))) {
        return { status: 'error', error: authorizationChanged(identity, 'hub_model_projection_changed') };
      }
    }
    return result;
  }

  const readPlacedModelProjection: RuntimeProviderServices['readPlacedModelProjection'] = async (request, scope) => {
    const identity = { connectionId: request.sourceConnectionId, machineId: request.machineId };
    const context = await resolveConnectionContext(identity, scope);
    if (!context.ok) return { status: 'error', error: context.error };
    return readPlacedGatewayCatalog(identity, context.value, (reader, target, signal) => reader.project({
      ...createAccountConnectionModelProjectionRequest({ machineId: target.machineId,
        connectionId: context.value.connection.connectionId,
        expectedConnectionSecurityFingerprint: context.value.connection.connectionSecurityFingerprint,
        agentTargetKey: request.agentTargetKey, refreshPolicy: request.refreshPolicy }),
      sourceCatalog: true, ...(request.forceRefresh ? { forceRefresh: true } : {}),
      ...(request.currentSelection ? { currentSelection: request.currentSelection } : {}),
      ...(request.favoriteSelections ? { favoriteSelections: request.favoriteSelections } : {}),
    }, signal));
  };

  const batchForAccount: RuntimeProviderServices['batchForAccount'] = async (request, accountScope, signal) => {
    const identity = { connectionId: request.connectionId, machineId: request.machineId };
    const refuse = (code: ProviderErrorV1['code']): ProviderBatchResultV1 => ({ status: 'error', error: createProviderErrorV1(code, identity) });
    if (!isProviderFeatureEnabled()) return refuse('provider_feature_disabled');
    if (identity.machineId !== input.machineId) return refuse('provider_not_enabled_on_machine');
    const scope = { ...accountScope, lifetime: createProviderOperationLifetime({ signal }) };
    let lease: PluginRuntimeRegistryLease | undefined;
    try {
      lease = await (input.acquireRuntimeLease?.() ?? acquireAuthoritativePluginRuntimeRegistryLease({ happyHomeDir, signal }));
      const { registry } = lease;
      const context = await resolveConnectionContext(identity, { ...scope, registry: resolveProviderContributionRegistryView(
        registry.contributes, registry.generation, registry.readPluginOccurrenceId,
      ) });
      if (!context.ok) return { status: 'error', error: context.error };
      const { connection, providerSettings, snapshot, readSnapshot, savedSecretOperationContext } = context.value;
      if (!connection.authorization.authorized) return refuse(connection.authorization.errorCode);
      if (connection.source.kind !== 'contribution') return refuse('provider_contribution_unavailable');
      const { pluginId, definition } = connection.source;
      const declaration = definition.batch;
      if (!declaration) return refuse('provider_contribution_unavailable');
      const endpoint = connection.endpoints.find(row => row.endpointTemplateId === declaration.endpointTemplateId);
      const applicationBaseUrl = definition.endpointTemplates.find(row => row.id === declaration.endpointTemplateId)?.baseUrl;
      if (!endpoint || !applicationBaseUrl) return refuse('provider_endpoint_unavailable');
      const dispatch = await assessProviderDispatch({ record: connection, providerSettings, endpoint,
        lifetime: scope.lifetime, resolveAddresses: input.resolveAddresses });
      if (!dispatch.ok) return { status: 'error', error: dispatch.error };
      const transport = definition.credential?.transports.find(row => row.id === declaration.credentialTransportId);
      const admitted = await admitRuntimeProviderSavedSecret({ connection, providerSettings, snapshot,
        getAccountSettingsSnapshot: readSnapshot, lifetime: scope.lifetime, operationContext: savedSecretOperationContext,
        additionalCredentials: transport?.additionalCredentials });
      if (!admitted.ok) return { status: 'error', error: admitted.error };
      const materializer = createSavedSecretMaterializerFromSnapshotV1(admitted.snapshot, { isCurrent: () => !signal.aborted });
      const selection = definition.credential ? resolveProviderCredentialReference({
        ...identity, providerSettings, accountSettings: snapshot.settings, savedSecretResources: admitted.snapshot.savedSecretResources,
        savedSecretMaterializer: materializer, credentialSlotId: definition.credential.slotId, required: definition.credential.required,
        additionalCredentials: transport?.additionalCredentials,
      }) : null;
      if (selection?.ok === false) return { status: 'error', error: selection.error };
      const reference = selection?.reference;
      if (reference?.kind === 'apiKey' && !transport) return refuse('provider_credential_transport_unavailable');
      const batch = await registry.acquireProviderBatch?.({ pluginId, localId: definition.id });
      if (!batch) return refuse('provider_contribution_unavailable');
      const access = await createProviderConnectionHttpTransport({ openHttp: input.openBatchHttp }).open({
        applicationEndpointTemplateId: declaration.endpointTemplateId, applicationBaseUrl,
        endpoint: { ...endpoint, resolvedAddresses: dispatch.addresses }, signal,
        isCurrent: async () => !signal.aborted,
        async acquireRequestCredential(requestSignal) {
          if (reference?.kind !== 'apiKey' || !transport) return createProviderRedactionLease({ values: [] });
          const opened = await resolveRuntimeProviderCredential({
            credentialRef: { ...identity, reference, transport, protocol: endpoint.protocol, admittedSnapshot: admitted.snapshot },
            getAccountSettingsSnapshot: () => admitted.snapshot,
            resolveSavedSecretMaterializer: async () => materializer,
            secretSources: input.secretSources, signal: requestSignal,
          });
          if (!opened.ok) throw opened.error;
          return opened.lease;
        },
      });
      if (!access) return refuse('provider_endpoint_unavailable');
      try {
        const batchContext: Parameters<typeof batch.run>[1] = {
          signal,
          async request({ method, path, body }) {
            const response = await access.access.request({ method, pathAndQuery: path, signal,
              ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: Buffer.from(JSON.stringify(body)) }) });
            if (isProviderConnectionTransportFailure(response)) {
              await response.body?.cancel();
              signal.throwIfAborted();
              throw createProviderErrorV1('provider_endpoint_unavailable', identity);
            }
            return toManagedServiceResponse({ ...response, statusText: '',
              body: [204, 205, 304].includes(response.status) ? null : response.body });
          },
        };
        const result = await batch.run(request.batch, batchContext);
        if (result.status !== 'vendor_refused') return result;
        const { cancellationStatusUnconfirmed, ...refusal } = result;
        if (request.batch.operation !== 'cancel' || !cancellationStatusUnconfirmed) return refusal;
        try {
          const current = await batch.run({ operation: 'status', batchId: request.batch.batchId }, batchContext);
          if (current.status === 'success' && 'batch' in current) return { ...refusal, refreshedBatch: current.batch };
        } catch (error) {
          signal.throwIfAborted();
          logProviderUnexpectedFailure('batch', error);
        }
        return refusal;
      } finally {
        await access.retire().catch(error => logProviderUnexpectedFailure('batch', error));
      }
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof ProviderOperationAbandonedError) throw error;
      const typed = ProviderErrorV1Schema.safeParse(error);
      if (typed.success) return { status: 'error', error: typed.data };
      logProviderUnexpectedFailure('batch', error);
      return refuse('provider_endpoint_unavailable');
    } finally {
      await lease?.release().catch(error => logProviderUnexpectedFailure('batch', error));
    }
  };

  async function refreshUsage(request: DaemonProviderUsageRefreshRequestV1,
    waiterLifetime?: ProviderProbeWaiterLifetime,
    accountScope?: Omit<RuntimeProviderOperationScope, 'lifetime'>,
  ): Promise<DaemonProviderUsageRefreshResponseV1> {
    const identity = 'connectionId' in request ? request : { machineId: request.machineId };
    if (!isProviderFeatureEnabled()) return { status: 'error',
      error: createProviderErrorV1('provider_feature_disabled', identity) };
    if (identity.machineId !== input.machineId) return { status: 'error',
      error: createProviderErrorV1('provider_not_enabled_on_machine', identity) };
    const scope = { ...withOperationLifetime(undefined, waiterLifetime?.signal), ...accountScope };
    if ('connectedAccountSource' in request) {
      return readConnectedAccountProviderUsage({ selected: request.connectedAccountSource, machineId: request.machineId,
        authority: input.connectedAccountUsage, resolveRegistry, resolveParsers: resolveContributedUsageParsers, client,
        operationScope: scope, staleAfterMs: DEFAULT_CONNECTED_SERVICE_QUOTA_FRESHNESS_MS,
        isCurrent: () => waiterLifetime?.isCurrent?.() !== false });
    }
    const identityForConnection = request;
    const unavailable = scope.getAccountSettingsSnapshot ? null : await refreshAmbientCatalog(identityForConnection, scope.lifetime);
    if (unavailable) return { status: 'error', error: unavailable };
    const context = await resolveConnectionContext(identityForConnection, scope);
    if (!context.ok) return { status: 'error', error: context.error };
    const { connection, providerSettings, registry, accountSettingsBasis, dnsEvidenceByEndpointUrl } = context.value;
    if (!connection.authorization.authorized) return { status: 'error',
      error: createProviderErrorV1(connection.authorization.errorCode, identityForConnection) };
    if (connection.source.kind !== 'contribution' || !(connection.source.definition.usageSources?.length)) return { status: 'not_supported' };
    const parsers = await awaitWithinProviderOperation(resolveContributedUsageParsers({
      pluginId: connection.source.pluginId, localId: connection.source.definition.id,
    }), scope.lifetime);
    if (!parsers) return { status: 'error',
      error: createProviderErrorV1('provider_contribution_unavailable', identityForConnection) };
    return refreshProviderConnectionUsage({ connection, providerSettings, parsers, client, authorization,
      staleAfterMs: DEFAULT_CONNECTED_SERVICE_QUOTA_FRESHNESS_MS,
      operationScope: { ...scope, registry, accountSettingsBasis,
        dnsEvidenceByConnectionId: new Map([[identityForConnection.connectionId, dnsEvidenceByEndpointUrl]]),
      },
      admitSource: async usageSourceId => {
        const snapshot = context.value.readSnapshot();
        if (!snapshot) return { ok: false, error: authorizationChanged(identityForConnection, 'account_snapshot_unavailable') };
        return admitRuntimeProviderSavedSecret({ connection, providerSettings, snapshot,
          getAccountSettingsSnapshot: context.value.readSnapshot, lifetime: scope.lifetime, usageSourceId,
          ...(scope.getAccountSettingsSnapshot ? { operationContext: scope.savedSecretOperationContext ?? null } : {}),
        });
      },
    });
  }

  async function probeSaved(
    identity: RuntimeProviderIdentity,
    trigger: 'manual_refresh' | 'enable',
    waiterLifetime?: ProviderProbeWaiterLifetime,
    accountScope?: Omit<RuntimeProviderOperationScope, 'lifetime'>,
  ): Promise<ProviderCatalogRefreshResult> {
    if (!isProviderFeatureEnabled()) return providerFeatureDisabled(identity);
    const diagnostics = createProviderOperationPhaseObserver(waiterLifetime?.reportOperationDiagnostics);
    const operation = withOperationLifetime(undefined, waiterLifetime?.signal);
    const scope = { ...operation, ...accountScope, lifetime: { ...operation.lifetime, diagnostics } };
    try {
      return await observeProviderOperationPhase(scope.lifetime, 'catalog', async () => {
        const unavailable = scope.getAccountSettingsSnapshot
          ? null
          : await refreshAmbientCatalog(identity, scope.lifetime);
        if (unavailable) return { status: 'error', error: unavailable };
        const context = await resolveConnectionContext(identity, scope);
        if (!context.ok) return { status: 'error', error: context.error };
        const remote = await readPlacedGatewayCatalog(identity, context.value,
          (reader, target, signal) => reader.probe(target, signal));
        if (remote) return remote;
        const resolved = await resolveSavedFromAdmittedContext(identity, context.value, 'catalog', {
          ...scope, registry: context.value.registry,
          accountSettingsBasis: context.value.accountSettingsBasis,
          dnsEvidenceByConnectionId: new Map([[identity.connectionId, context.value.dnsEvidenceByEndpointUrl]]),
        });
        if (!resolved.ok) return { status: 'error', error: resolved.error };
        const result = await runResolvedCatalogProbe(resolved.value, {
          ...scope,
          registry: resolved.value.registry,
          ...(resolved.value.accountSettingsBasis ? { accountSettingsBasis: resolved.value.accountSettingsBasis } : {}),
          dnsEvidenceByConnectionId: new Map([[identity.connectionId, resolved.value.dnsEvidenceByEndpointUrl]]),
          // Shared scheduler work retains the containing deadline, independently
          // of one waiter's cancellation interest.
          lifetime: { wallDeadlineAtMs: scope.lifetime.wallDeadlineAtMs, diagnostics },
        }, trigger, waiterLifetime, scope.lifetime);
        if (result.status !== 'success') return result;
        const { loadedInstanceIds: _loadedInstanceIds, ...response } = result;
        return response;
      });
    } finally { diagnostics.finish(); }
  }

  const manualProbe = createProviderSavedProbeRpcHandler({
    machineId: input.machineId,
    probe: (identity, waiterLifetime) => probeSaved(identity, 'manual_refresh', waiterLifetime),
  });
  const enableProbe = createProviderSavedProbeRpcHandler({
    machineId: input.machineId,
    probe: (identity, waiterLifetime) => probeSaved(identity, 'enable', waiterLifetime),
  });
  const probe = (
    rawInput: unknown,
    trigger: 'manual_refresh' | 'enable' = 'manual_refresh',
    waiterLifetime?: ProviderProbeWaiterLifetime,
  ) => trigger === 'enable'
    ? enableProbe(rawInput, waiterLifetime)
    : manualProbe(rawInput, waiterLifetime);
  const probeForAccount: RuntimeProviderServices['probeForAccount'] = (request, scope, waiterLifetime) => {
    if (request.machineId !== input.machineId) return Promise.resolve({
      status: 'error', error: createProviderErrorV1('provider_not_enabled_on_machine', request),
    });
    return probeSaved(request, 'manual_refresh', waiterLifetime, scope);
  };

  /**
   * Runs one admitted demand refresh and reports its typed outcome: `null`
   * when the connection ends with a usable observation (fresh or newly
   * probed), and the existing typed Provider error when the refresh cannot
   * produce one. Awaited cold reads and explicit retries consume this outcome;
   * warm automatic callers may ignore it, exactly as before.
   */
  const scheduleDemandRefresh = async (
    identity: Readonly<{ connectionId: string; machineId: string }>,
    trigger: 'detail_open' | 'picker_open' | 'manual_refresh',
    scope?: RuntimeProviderOperationScope,
    admittedCatalog?: SavedResolution,
  ): Promise<ProviderErrorV1 | null> => {
    let catalogUsable = false;
    let healthSecretMaterial: AdmittedProbeSecretMaterial | undefined;
    try {
      const operationScope = withOperationLifetime(scope);
      const catalog: SavedResolutionResult = admittedCatalog
        ? { ok: true, value: admittedCatalog }
        : await resolveSaved(identity, 'catalog', operationScope);
      if (!catalog.ok) return catalog.error;
      const healthProbe = savedProbeDeclarations(catalog.value.connection).health;
      const needsSeparateHealthProbe = Boolean(healthProbe && !catalog.value.request.probes.some(probe =>
        probe.endpointTemplateId === healthProbe.endpointTemplateId
        && probe.path === healthProbe.path && probe.parser === healthProbe.parser));
      if (needsSeparateHealthProbe) {
        healthSecretMaterial = catalog.value.acquireProbeSecretMaterial?.();
      }
      const resolvedDnsEvidenceByConnectionId = operationScope.dnsEvidenceByConnectionId
        ?? new Map([[identity.connectionId, catalog.value.dnsEvidenceByEndpointUrl]]);
      const resolvedAccountSettingsBasis = operationScope.accountSettingsBasis
        ?? catalog.value.accountSettingsBasis;
      {
        const admittedScope: RuntimeProviderOperationScope = {
          ...operationScope,
          registry: catalog.value.registry,
          ...(operationScope.resolveContributedCatalogParsers
            ? { resolveContributedCatalogParsers: operationScope.resolveContributedCatalogParsers }
            : {}),
          ...(resolvedAccountSettingsBasis
            ? { accountSettingsBasis: resolvedAccountSettingsBasis }
            : {}),
          dnsEvidenceByConnectionId: resolvedDnsEvidenceByConnectionId,
          // The scheduler owns admitted catalog work independently of any one
          // picker waiter. Preserve this operation's already-started wall
          // deadline and exact registry projection, but not its cancellation.
          lifetime: { wallDeadlineAtMs: operationScope.lifetime.wallDeadlineAtMs },
        };
        const catalogRefresh = await runResolvedCatalogProbe(
          catalog.value,
          admittedScope,
          trigger,
          undefined,
          admittedScope.lifetime,
        );
        if (catalogRefresh.status === 'error') return catalogRefresh.error;
      }
      // From here onward the projection has a usable catalog. Health remains an
      // independent row fact and must never turn that catalog into a failed
      // projection, even when health resolution, admission, or transport fails.
      catalogUsable = true;
      if (!needsSeparateHealthProbe) return null;
      const health = await resolveSaved(identity, 'health', {
        ...operationScope,
        registry: catalog.value.registry,
        ...(resolvedAccountSettingsBasis
          ? { accountSettingsBasis: resolvedAccountSettingsBasis }
          : {}),
        dnsEvidenceByConnectionId: resolvedDnsEvidenceByConnectionId,
      }, healthSecretMaterial?.snapshot ?? catalog.value.savedSecretSnapshot);
      if (!health.ok || health.value.request.probes.length !== 1) return null;
      const admittedScope: RuntimeProviderOperationScope = {
        ...operationScope,
        registry: health.value.registry,
        ...(operationScope.resolveContributedCatalogParsers
          ? { resolveContributedCatalogParsers: operationScope.resolveContributedCatalogParsers }
          : {}),
        ...(resolvedAccountSettingsBasis
          ? { accountSettingsBasis: resolvedAccountSettingsBasis }
          : {}),
        dnsEvidenceByConnectionId: resolvedDnsEvidenceByConnectionId,
        lifetime: { wallDeadlineAtMs: operationScope.lifetime.wallDeadlineAtMs },
      };
      await runResolvedHealthProbe(
        health.value,
        admittedScope,
        trigger,
        undefined,
        admittedScope.lifetime,
      );
      return null;
    } catch {
      return catalogUsable ? null : providerProbeUnavailable(identity).error;
    } finally {
      healthSecretMaterial?.release();
    }
  };

  const modelLoadCatalog = createProviderModelLoadCatalogPort<unknown>({
    resolveSaved: async ({ connectionId, machineId, scope }) => {
      const resolved = await resolveSaved({ connectionId, machineId }, 'catalog', scope,
        undefined, scope.admittedPrimaryCredential);
      if (!resolved.ok) throw new ProviderProbeRpcResolutionError(resolved.error);
      return resolved.value.request;
    },
    runtimeStore,
    refresh: ({ signal, operationScope, ...request }) => {
      // createProviderModelLoadCatalogPort always attaches the admitted scope.
      // Refuse a bypass rather than inventing a second authority or deadline.
      if (!operationScope) throw new TypeError('Provider model-load catalog refresh requires an operation scope');
      return scheduler.runCatalogFresh(
        createResolvedProviderProbeObservationIdentity(request),
        (sharedSignal) => catalogService.refresh({
          ...request,
          signal: sharedSignal,
          operationScope: { ...operationScope, lifetime: { ...operationScope.lifetime, signal: sharedSignal } },
          wallDeadlineAtMs: operationScope.lifetime.wallDeadlineAtMs,
        }),
        {
          signal,
          unavailable: () => providerProbeUnavailable({
            connectionId: request.connectionId,
            machineId: request.machineId,
          }),
        },
      );
    },
  });

  const projectModelCatalog = (
    identity: RuntimeProviderIdentity,
    context: Extract<RuntimeProviderCatalogContext, { status: 'success' }>,
  ) => {
    const catalog = sourceCatalog(context.connection);
    const record = context.catalogRuntimeRecord;
    return projectProviderCatalogPresentation({
      modelNameCatalog: context.modelNameCatalog,
      staticModels: staticModels(catalog),
      ...(catalogMembershipPolicy(catalog)
        ? { membershipPolicy: catalogMembershipPolicy(catalog) }
        : {}),
      manualModels: readOwnRecordValue(
        context.providerSettings.manualModelsByConnectionId,
        identity.connectionId,
      ) ?? [],
      probeState: record
        ? { snapshot: record.state.snapshot, staleProbeModels: record.state.staleProbeModels }
        : { snapshot: null, staleProbeModels: [] },
      connectionId: identity.connectionId,
      machineId: identity.machineId,
      catalogRecord: record,
      loadRecords: context.runtimeState.modelLoadStates,
      probeConfidence: context.connection.deployment.kind === 'managedLocal'
        ? 'account_unverified'
        : 'probe',
    });
  };

  const projectModels = (
    identity: RuntimeProviderIdentity,
    context: Extract<RuntimeProviderCatalogContext, { status: 'success' }>,
    projected = projectModelCatalog(identity, context),
  ): ProviderSavedModelsRpcResult => {
    const visibility = (modelId: string): 'visible' | 'hidden_all_agents' => {
      const key = serializeModelVisibilityRefV1({
        scope: 'allAgents', providerConnectionId: context.connection.connectionId, modelId,
      });
      return Object.prototype.hasOwnProperty.call(context.providerSettings.modelVisibilityByRef, key)
        ? 'hidden_all_agents'
        : 'visible';
    };
    const modelLoad = projectProviderModelLoadCapability(context.connection, input.modelLoadEnabled?.() === true);
    const models = [
      ...projected.rows.map(({ row, catalog: rowCatalog, loadState, loadedInstance }) => ({
        id: row.descriptor.id,
        descriptor: projectProviderModelGenerationSettings(row.descriptor, context.connection.connection.modelSettings?.[row.descriptor.id]),
        ...(row.descriptor.name ? { name: row.descriptor.name } : {}),
        source: sourceForRow(row),
        stale: rowCatalog.stale
          && row.sources.probe
          && !row.sources.manual
          && row.confidence !== 'verified_static',
        loadState,
        ...(modelLoad.canUnload && loadedInstance ? { unloadInstanceId: row.descriptor.id } : {}),
        visibility: visibility(row.descriptor.id),
      })),
      ...projected.staleRows.map(({ row, loadState }) => ({
        id: row.descriptor.id,
        descriptor: projectProviderModelGenerationSettings(row.descriptor, context.connection.connection.modelSettings?.[row.descriptor.id]),
        ...(row.descriptor.name ? { name: row.descriptor.name } : {}),
        source: sourceForRow(row),
        stale: true,
        loadState,
        visibility: visibility(row.descriptor.id),
      })),
    ];
    const observations = readCurrentManagedSourceModelCatalogs(context.catalogRuntimeRecord);
    const modelById = observations?.length ? new Map(models.map(model => [model.id, model])) : undefined;
    const catalogObserved = readProviderCatalogObserved(context);
    return {
      status: 'success' as const,
      connectionId: identity.connectionId,
      connectionRevision: context.connection.connection.revision,
      ...(catalogObserved === undefined ? {} : { catalogObserved }),
      ...(context.connection.deployment.kind === 'managedLocal' ? {
        sourceCatalogs: context.connection.deployment.purposeBindingIntents.bindings.map(binding => {
          const purposeKey = qualifiedPurposeKey(binding.purpose);
          const observation = observations?.find(catalog => qualifiedPurposeKey(catalog.purpose) === purposeKey);
          if (observation) {
            return { purpose: binding.purpose.purpose, catalogObserved: true,
              models: observation.models.map(({ id, name }) => modelById?.get(id) ?? ({
                id, ...(name === undefined ? {} : { name }), source: 'probe' as const, stale: false,
                loadState: 'unknown' as const, visibility: visibility(id),
              })) };
          }
          const ids = new Set(projected.rows.filter(({ row }) =>
            projectProviderCatalogGatewaySlots(context.connection, row).some(slot =>
              qualifiedPurposeKey(slot.purpose) === purposeKey),
          ).map(({ row }) => row.descriptor.id));
          return { purpose: binding.purpose.purpose,
            catalogObserved: false,
            models: models.filter(model => ids.has(model.id)) };
        }),
      } : {}),
      manualModelPolicy: sourceCatalog(context.connection).manualModelPolicy,
      modelLoadAction: modelLoad.action,
      models,
    };
  };

  const models: RuntimeProviderServices['models'] = (request, signal, scope) => createProviderSavedModelsRpcHandler({
    machineId: input.machineId,
    models: async (identity, signal): Promise<ProviderSavedModelsRpcResult> => {
      if (!isProviderFeatureEnabled()) return providerFeatureDisabled(identity);
      const operationScope = { ...withOperationLifetime(undefined, signal), ...scope };
      const selected = operationScope.savedSecretOperationContext?.selectedProviderConnection;
      if (selected && (selected.machineId !== identity.machineId
        || selected.catalog.connections[0]?.id !== identity.connectionId)) {
        return { status: 'error', error: createProviderErrorV1('provider_authorization_changed', identity) };
      }
      // Where the requester hasn't enabled it, their connection only shows the models saved with it.
      if (selected && !selected.credentials && !operationScope.forceRefresh) {
        const resolved = await resolveConnectionContext(identity, operationScope);
        if (!resolved.ok) return { status: 'error', error: resolved.error };
        const { connection, snapshot: admitted } = resolved.value;
        const catalog = admitted?.providerConnectionsCatalog;
        if (catalog?.status !== 'ready') return { status: 'error', error: createProviderErrorV1('provider_catalog_unavailable', identity) };
        const source = connection.source.kind === 'contribution' ? connection.source.definition : connection.source.template;
        const models = projectAccountProviderConnectionModelsV1({ catalog: catalog.catalog, connection: connection.connection, source });
        if (!models.length && 'probes' in source.catalog) {
          const admission = await resolveSavedFromAdmittedContext(identity, resolved.value, 'catalog', operationScope);
          if (!admission.ok) return { status: 'error', error: admission.error };
          return { status: 'error', error: createProviderErrorV1('provider_catalog_unavailable', identity) };
        }
        return { status: 'success', connectionId: connection.connectionId, connectionRevision: connection.connection.revision,
          manualModelPolicy: source.catalog.manualModelPolicy, modelLoadAction: 'machine_required', catalogObserved: false, models };
      }
      const unavailable = operationScope.forceRefresh && !operationScope.getAccountSettingsSnapshot
        ? await refreshAmbientCatalog(identity, operationScope.lifetime)
        : null;
      if (unavailable) return { status: 'error', error: unavailable };
      const canReconcileMissingConnection = !operationScope.forceRefresh && !operationScope.getAccountSettingsSnapshot
        && !operationScope.accountSettingsBasis && !input.getAccountSettingsSnapshot
        && getSnapshot()?.providerConnectionsCatalog?.status === 'ready';
      let connection = await resolveConnectionContext(identity, operationScope);
      if (canReconcileMissingConnection && !connection.ok && connection.error.code === 'provider_connection_not_found') {
        // Models can open before the Account row change reaches this Machine.
        const unavailable = await refreshAmbientCatalog(identity, operationScope.lifetime);
        if (unavailable) return { status: 'error', error: unavailable };
        connection = await resolveConnectionContext(identity, operationScope);
      }
      if (!connection.ok) return { status: 'error', error: connection.error };
      const remote = await readPlacedGatewayCatalog(identity, connection.value,
        async (reader, target, signal) => {
          if (operationScope.forceRefresh) {
            const refreshed = await reader.probe(target, signal);
            if (refreshed.status === 'error') return refreshed;
          }
          return reader.models(target, signal);
        });
      if (remote) return remote;
      const admittedScope = {
        ...operationScope, registry: connection.value.registry,
        accountSettingsBasis: connection.value.accountSettingsBasis,
        dnsEvidenceByConnectionId: new Map([[identity.connectionId, connection.value.dnsEvidenceByEndpointUrl]]),
      };
      if (operationScope.forceRefresh) {
        const resolved = await resolveSavedFromAdmittedContext(identity, connection.value, 'catalog', admittedScope);
        if (!resolved.ok) return { status: 'error', error: resolved.error };
        const error = await awaitWithinProviderOperation(
          scheduleDemandRefresh(identity, 'manual_refresh', admittedScope, resolved.value), operationScope.lifetime,
        );
        if (error) return { status: 'error', error };
        return projectModels(identity, projectResolvedCatalogContext(identity, resolved.value, await runtimeStore.read()));
      }
      if (!connection.value.connection.authorization.authorized) {
        return { status: 'error', error: createProviderErrorV1(connection.value.connection.authorization.errorCode, identity) };
      }
      const runtimeState = await runtimeStore.read();
      const resolved = await resolveSavedFromAdmittedContext(identity, connection.value, 'catalog', admittedScope);
      if (!resolved.ok) return { status: 'error', error: resolved.error };
      const context = projectResolvedCatalogContext(identity, resolved.value, runtimeState);
      const projection = projectModelCatalog(identity, context);
      if (context.catalogFingerprint !== null && context.catalogRuntimeRecord?.state.snapshot == null
        && projection.rows.length === 0) {
        const error = await awaitWithinProviderOperation(
          scheduleDemandRefresh(identity, 'picker_open', admittedScope, resolved.value), operationScope.lifetime,
        );
        if (error) return { status: 'error', error };
        return projectModels(identity, projectProviderCatalogContextRuntimeState(context, await runtimeStore.read()));
      }
      void scheduleDemandRefresh(identity, 'picker_open', admittedScope, resolved.value);
      return projectModels(identity, context, projection);
    },
  })(request, signal);

  const probeDraft = (
    request: DaemonProviderDraftProbeRequestV1,
    waiterLifetime?: ProviderProbeWaiterLifetime,
    accountScope: ProviderDraftProbeAccountScope = {},
  ) => {
    const readSnapshot = accountScope.getAccountSettingsSnapshot ?? getSnapshot;
    const identity = { connectionId: request.draftConnectionId, machineId: request.machineId };
    if (!isProviderFeatureEnabled()) return Promise.resolve(providerFeatureDisabled(identity));
    const accountSettingsScopeKey = readSnapshot()?.scopeKey;
    if (!accountSettingsScopeKey) return Promise.resolve(providerProbeUnavailable(identity));
    return scheduler.runCatalog(
      createProviderDraftProbeSchedulerKey(request, accountSettingsScopeKey),
      'manual_refresh',
      // Draft resolution and dispatch run inside the admitted slot and are
      // shared between waiters, so the slot carries the deadline only.
      async (signal): Promise<ProviderCatalogRefreshResult> => {
        const lifetime = createProviderOperationLifetime({ signal });
        const snapshot = readSnapshot();
        if (snapshot?.scopeKey !== accountSettingsScopeKey) return {
          status: 'error', error: createProviderErrorV1('provider_authorization_changed', identity),
        };
        try {
          const catalog = snapshot.providerConnectionsCatalog?.status === 'ready'
            ? snapshot.providerConnectionsCatalog
            : await awaitWithinProviderOperation(prepareProviderConnectionsCatalogForCli({ expectedScopeKey: snapshot.scopeKey,
              ...(accountScope.savedSecretOperationContext ? { operationContext: accountScope.savedSecretOperationContext } : {}) }), lifetime);
          if (catalog.status !== 'ready') return providerProbeUnavailable({
            connectionId: request.draftConnectionId, machineId: request.machineId,
            failureCause: catalogAdmissionError(catalog).failureCause,
          });
          return draftProbeService.probe(request, lifetime, accountSettingsScopeKey, accountScope);
        } catch (error) {
          if (error instanceof ProviderOperationAbandonedError && error.reason !== 'cancelled') return providerProbeUnavailable({ connectionId: request.draftConnectionId, machineId: request.machineId });
          throw error;
        }
      },
      {
        ...waiterLifetime,
        unavailable: () => providerProbeUnavailable({
          connectionId: request.draftConnectionId,
          machineId: request.machineId,
        }),
      },
    );
  };

  const summary: RuntimeProviderServices['summary'] = async (input, scope) => {
    const identity: RuntimeProviderIdentity = {
      connectionId: input.connectionId,
      machineId: input.machineId,
    };
    if (!('resolution' in input) && !isProviderFeatureEnabled()) return providerFeatureDisabled(identity);
    // Connection description is a point-in-time projection. Reuse its exact
    // settings resolution instead of replacing it with the latest snapshot.
    const operationScope = 'resolution' in input
      ? {
          ...scope,
          registry: input.registry,
          lifetime: input.lifetime,
        }
      : { ...withOperationLifetime(undefined), ...scope };
    let resolvedCatalog: SavedResolution | undefined;
    const context = 'resolution' in input
      ? await (async () => {
          const settingsRead = { settings: input.providerSettings, diagnostics: [] };
          return projectPresentationCatalogContext(identity, {
            connection: input.resolution.record,
            // The description owner already admitted this exact material basis.
            accountReadScope: scope?.accountReadScope,
            isAccountCurrent: scope?.isAccountCurrent,
            savedSecretOperationContext: scope?.savedSecretOperationContext,
            managedRuntimeAccount: scope?.managedRuntimeAccount,
            savedSecretMaterializer: input.savedSecretMaterializer,
            providerSettings: settingsRead.settings,
            settingsRead,
            accountSettings: input.accountSettings,
            accountSettingsScopeKey: input.accountSettingsScopeKey,
            savedSecretResources: input.savedSecretResources,
            resolveManagedPurposeBindingIntent: scope?.resolveManagedPurposeBindingIntent ?? resolveManagedPurposeBindingIntent,
            registry: input.registry,
            dnsEvidenceByEndpointUrl: input.dnsEvidence,
            lifetime: input.lifetime,
          }, await (input.readRuntimeState?.(runtimeStore.read) ?? runtimeStore.read()), input.modelNameCatalog);
        })()
      : await (async () => {
          const admitted = await resolveConnectionContext(identity, operationScope);
          if (!admitted.ok) return { status: 'error' as const, error: admitted.error };
          return projectPresentationCatalogContext(identity, admitted.value, await runtimeStore.read(), undefined,
            async () => {
              const resolved = await resolveSavedFromAdmittedContext(identity, admitted.value, 'catalog', operationScope);
              if (resolved.ok) resolvedCatalog = resolved.value;
              return resolved;
            });
        })();
    if (context.status === 'error') return context;
    const authorization = context.connection.authorization;
    if (!authorization.authorized) return { status: 'error' as const,
      error: createProviderErrorV1(authorization.errorCode, identity) };
    if (context.catalogFingerprint !== null && (!('resolution' in input) || input.refreshOnDetailOpen !== false)) {
      void scheduleDemandRefresh(identity, 'detail_open', operationScope, resolvedCatalog);
    }
    const probeObservationIdentity = createProviderProbeObservationIdentityV1({
      ...identity,
      catalogFingerprint: context.catalogFingerprint,
      observationAuthorizationFingerprints: context.allowedObservationAuthorizationFingerprints,
      authorizationGrant: { kind: authorization.grantKind,
        fingerprint: authorization.grantFingerprint, confirmedAt: authorization.grantConfirmedAt },
    });
    const modelCatalog = projectModelCatalog(identity, context);
    return {
      status: 'success' as const,
      probeObservationIdentity,
      summary: selectProviderConnectionRuntimeSummary({
        ...identity,
        expectedEndpoints: context.expectedEndpointObservations,
        allowedObservationAuthorizationFingerprints: context.allowedObservationAuthorizationFingerprints,
        endpointHealth: context.runtimeState.endpointHealth,
        // Failed refreshes mark retained membership stale; only a successful
        // catalog can move missing models into the separate historical rows.
        modelCount: context.catalogFingerprint === null && sourceCatalog(context.connection).source !== 'static'
          ? null : modelCatalog.rows.length,
      }),
    };
  };

  const services = Object.freeze<RuntimeProviderServices>({
    batch: (request, signal) => batchForAccount(request, {}, signal ?? new AbortController().signal),
    batchForAccount, probe, probeForAccount, probeDraft, refreshUsage, models, summary, modelLoadCatalog, modelLoadAuthorization,
    resolveCatalogContext: async (identity, ...args) => isProviderFeatureEnabled()
      ? resolveCatalogContext(identity, ...args) : providerFeatureDisabled(identity),
    resolvePresentationCatalogContext: async (identity, ...args) => isProviderFeatureEnabled()
      ? resolvePresentationCatalogContext(identity, ...args) : providerFeatureDisabled(identity),
    readPlacedModelProjection: async (request, scope) => isProviderFeatureEnabled()
      ? readPlacedModelProjection(request, scope)
      : providerFeatureDisabled({ connectionId: request.sourceConnectionId, machineId: request.machineId }),
    scheduleDemandRefresh: async (identity, ...args) => isProviderFeatureEnabled()
      ? scheduleDemandRefresh(identity, ...args) : providerFeatureDisabled(identity).error,
    runtimeStore,
    probeInfrastructure: Object.freeze({ client, scheduler }),
  });
  // Model-management entry points have already admitted the feature once.
  const admitted: Pick<RuntimeProviderServices,
    'resolveCatalogContext' | 'resolvePresentationCatalogContext' | 'readPlacedModelProjection' | 'scheduleDemandRefresh'> =
    { resolveCatalogContext, resolvePresentationCatalogContext, readPlacedModelProjection, scheduleDemandRefresh };
  return { services, admitted };
}
