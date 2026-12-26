import { readConnectedServiceCredentialKindRefusal, type ConnectedServiceCredentialKindRecovery } from '@happier-dev/protocol/connect/connectedServiceCredentialKind';
import { CONNECTED_SERVICE_UX_DIAGNOSTIC_CODES } from '@happier-dev/protocol/connect/connectedServiceUxDiagnostics';
import { computeCanonicalDomainSeparatedDigest } from '@happier-dev/protocol/crypto/canonicalDigest';
import { pluginJsonValuesEqual } from '@happier-dev/protocol/plugins/contributions/jsonSchemaValues';
import { resolveProviderBindingCompatibilityFromSourceFactsV1 } from '@happier-dev/protocol/providers/binding-compatibility';
import { ProviderConnectionIdSchema } from '@happier-dev/protocol/providers/ids';
import type { AgentProviderRequirementsV1, ProviderBrokerApplicationBindingV1, TeamCredentialResourceCatalogEntryV1, ConnectedAccountPurposeDeclarationV1, ConnectedServiceBindingsV2, QualifiedConnectedAccountPurposeV1 } from '@happier-dev/protocol';
import type { PersonalSessionModelRef } from '@happier-dev/protocol/providers/selection/v2';
import type { DaemonProviderModelProjectionGroupV1, DaemonProviderModelProjectionRequestV1 } from '@happier-dev/protocol/rpc/providers';

import type { ConnectedAccountPurposeBindingOwner } from '@/daemon/connectedServices/purposeBindings/ConnectedAccountPurposeBindingOwner';
import { preserveConnectedAccountSourceHealthFailure } from '@/daemon/connectedServices/purposeBindings/sourceHealth';
import { projectApplicationEndpoint } from '@happier-dev/protocol/providers/catalog/brokerApplicationProjectionV1';
import type { ProviderContributionRegistryView } from '@/providers/registry';
import type { ResolvedProviderContribution } from '@/plugins/projection/registry/types';
import { isCpxBrokerApplication } from '@/providers/broker/teamCredentialBrokerSourceOwner';
import { resolveProviderConnectionBrokerDownstreamUrl } from '@/providers/broker/providerConnectionBrokerApplication';
import type { createPurposeTargetResolver, PickPoolAccount } from '@happier-dev/cli-common/connectedAccounts';
import { readTeamCredentialShareProviderError } from '@/providers/broker/teamCredentialShareAdmission';
import { ProviderBrokerApplicationFailureError } from '@/providers/broker/providerBrokerApplicationFailure';
import { resolveProviderBrokerLocalCredential } from '@/providers/broker/providerBrokerPrivateProtocol';
import { qualifiedPurposeKey } from '@happier-dev/protocol/connect/connected-account-purpose-bindings';
import { projectConnectedServiceBindingsToQualifiedPurposeBindingSnapshot } from '@/daemon/connectedServices/requestAuth/firstPartyConnectedAccountRequestAuthAdapter';
import { projectProviderModelSourceStateV1, type ProviderModelBindingSourceV1 } from '@happier-dev/protocol/providers/binding-compatibility';
import { projectProviderModelReasoningForAgent } from '@happier-dev/protocol/providers/catalog/reasoningEffort';
import { observedConnectedAccountDescriptors, type ObserveConnectedAccountModels } from './connectedAccountModelObservation';
import type { ProviderBrokerSourceApplicationBindingV1 } from '@happier-dev/protocol/providers/brokerRouteGrantV1';
import { projectCurrentProviderSourceModelCatalogs, type ProviderSourceModelCatalog, type ProviderSourceModelCatalogRequest } from './sourceCatalog';
import type { ProviderRuntimeModelProjectionReader } from '@/providers/spawn/runtimeCatalog';
import { createProviderErrorV1, providerErrorFromRpcFailure, type ProviderErrorV1 } from '@happier-dev/protocol/providers/errors';
import { ProviderOperationAbandonedError } from '@/providers/operationLifetime';
import { MODEL_NOT_IN_PROVIDER_LIST_CAUSE } from '@happier-dev/protocol/providers/refusalTextV1';

export type ResolveManagedProviderPurposeBindingIntentSelection = ConnectedAccountPurposeBindingOwner['resolveBindingIntentSelection'];
export type ReadConnectedPoolBrokerSelection = ReturnType<typeof createPurposeTargetResolver>['readBrokerSelection'];
/** What the shared account active in one of the person's own pools offers these applications; null while an own account is active. */
export type ReadPoolTeamModels = (input: Readonly<{
  target: Extract<NonNullable<DaemonProviderModelProjectionRequestV1['connectedAccountTarget']>, { kind: 'group' }>;
  applications: readonly ProviderBrokerApplicationBindingV1[];
  signal?: AbortSignal;
}>) => Promise<TeamCredentialResourceCatalogEntryV1['providerModels'] | null>;

/** Project the effective Session choice through the shared purpose-binding writer. */
export function readProviderConnectedAccountSessionBindings(input: Readonly<{
  registry: ProviderContributionRegistryView;
  connectedServices: ConnectedServiceBindingsV2 | null;
  purpose?: QualifiedConnectedAccountPurposeV1;
}>) {
  const { connectedServices, purpose } = input;
  if (!connectedServices) return [];
  return [...input.registry.providersByContributionKey.values()].flatMap(provider => {
    const declarations = provider.connectedAccountDeclarations?.connectedAccounts;
    if (!declarations?.length) return [];
    const matching = purpose ? declarations.filter(declaration =>
      qualifiedPurposeKey({ consumer: provider.identity, purpose: declaration.purpose }) === qualifiedPurposeKey(purpose)) : declarations;
    if (!matching.length) return [];
    return projectConnectedServiceBindingsToQualifiedPurposeBindingSnapshot({
      consumer: provider.identity, declarations: matching, bindings: connectedServices,
    }).bindings.map(binding => ({ provider, binding }));
  });
}

/** One source reader for catalog projection and source-any readiness. No Agent
 * registration, personal Gateway, credential read or compatibility is involved. */
type ConnectedAccountCatalogDeclarationQuery = Readonly<{
  registry: ProviderContributionRegistryView;
  target: NonNullable<DaemonProviderModelProjectionRequestV1['connectedAccountTarget']>;
  protocols?: readonly string[];
  endpointTemplateId?: string;
  provider?: ResolvedProviderContribution;
  purpose?: string;
}>;

type CatalogDeclaration = ReturnType<typeof readConnectedAccountCatalogDeclarations>[number];
export type CatalogObservationSource = Omit<CatalogDeclaration, 'endpoints'> & Readonly<{
  endpoint: CatalogDeclaration['endpoints'][number];
  selection: Pick<Awaited<ReturnType<ResolveManagedProviderPurposeBindingIntentSelection>>, 'binding' | 'resolved'>;
}>;

function readConnectedAccountCatalogDeclarations(input: ConnectedAccountCatalogDeclarationQuery) {
  const providers = input.provider ? [input.provider] : input.registry.providersByContributionKey.values();
  const service = input.target.kind === 'account' ? input.target.account.service : input.target.service;
  return [...providers].flatMap(provider => {
    const declarations = provider.connectedAccountDeclarations;
    if (!declarations) return [];
    return declarations.connectedAccounts.flatMap(family => {
      if ((input.purpose !== undefined && family.purpose !== input.purpose)
        || family.service.pluginId !== service.pluginId || family.service.localId !== service.localId) return [];
      const endpoints = provider.definition.endpointTemplates.filter(endpoint =>
        family.endpointTemplateIds?.includes(endpoint.id)
        && (!input.protocols || input.protocols.includes(endpoint.protocol))
        && (!input.endpointTemplateId || input.endpointTemplateId === endpoint.id));
      return endpoints.length === 0 ? [] : [{ provider, family, endpoints, requestAuthUses: declarations.requestAuthUses }];
    });
  });
}

export async function readConnectedAccountCatalogSources(input: ConnectedAccountCatalogDeclarationQuery & Readonly<{
  resolveSelection: ResolveManagedProviderPurposeBindingIntentSelection;
  pickPoolAccount?: PickPoolAccount;
  acceptsPoolAccount?: (source: CatalogObservationSource, signal: AbortSignal) => Promise<boolean>;
  signal?: AbortSignal;
}>) {
  const signal = input.signal ?? new AbortController().signal;
  const candidates = readConnectedAccountCatalogDeclarations(input);
  const resolved = await Promise.allSettled(candidates.map(async ({ provider, family, endpoints, requestAuthUses }) => {
    const purpose = { consumer: provider.identity, purpose: family.purpose };
    const { pickPoolAccount, acceptsPoolAccount } = input;
    const selection = await input.resolveSelection({ purpose, target: input.target, serviceRefs: [family.service], signal,
      pickPoolAccount: pickPoolAccount && acceptsPoolAccount ? Object.assign<PickPoolAccount, PickPoolAccount>(pool => pickPoolAccount(pool, async profile => {
        pool.signal.throwIfAborted();
        if (readConnectedServiceCredentialKindRefusal(profile.kind, family.credentialKinds, 'provider')) return false;
        const { group } = pool;
        const resolved = { account: profile.ref, displayName: group.displayName ?? group.ref.groupId,
          group: { groupId: group.ref.groupId, generation: group.generation } };
        for (const endpoint of endpoints) {
          if (await acceptsPoolAccount({ provider, family, endpoint, requestAuthUses,
            selection: { resolved, binding: { purpose, target: input.target } },
          }, pool.signal)) return true;
        }
        return false;
      }), pickPoolAccount) : pickPoolAccount,
    }).catch(error => {
      if (error instanceof ProviderBrokerApplicationFailureError) throw error;
      return preserveConnectedAccountSourceHealthFailure(error);
    });
    if (!selection || signal.aborted) return null;
    const profile = selection.resolved.observation?.profiles.find(profile =>
      profile.ref.accountId === selection.resolved.account.accountId);
    return { selection, provider, family, endpoints, requestAuthUses,
      refusal: readConnectedServiceCredentialKindRefusal(selection.resolved.credentialKind ?? profile?.kind, family.credentialKinds, 'provider') };
  }));
  const sources = [];
  let credentialKindRecovery: ConnectedServiceCredentialKindRecovery | undefined;
  for (const result of resolved) {
    if (result.status === 'rejected') throw result.reason;
    if (!result.value) continue;
    const { refusal, endpoints, ...source } = result.value;
    if (refusal) {
      if (refusal !== 'unsupported_kind') credentialKindRecovery ??= refusal;
      continue;
    }
    for (const endpoint of endpoints) {
      sources.push({ ...source, endpoint });
    }
  }
  if (!sources.length && credentialKindRecovery && !signal.aborted) {
    throw createProviderErrorV1(CONNECTED_SERVICE_UX_DIAGNOSTIC_CODES.connectedServiceCredentialReconnectRequired, {
      connectedAccountTarget: input.target, credentialKindRecovery,
    });
  }
  return sources;
}

export type ConnectedAccountCatalogSource = Awaited<ReturnType<typeof readConnectedAccountCatalogSources>>[number];

/** A projection of the exact source's native observation or unverified declarations. The
 * connection-shaped wire envelope is read-only: its identity never creates a
 * Provider connection, binding or grant. */
type ConnectedAccountCatalogInput = Readonly<{
  request: Omit<DaemonProviderModelProjectionRequestV1, 'agentTargetKey' | 'application' | 'currentSelection'> & Readonly<{
    agentTargetKey?: string;
    application?: ProviderBrokerSourceApplicationBindingV1;
  }>;
  registry: ProviderContributionRegistryView;
  support?: AgentProviderRequirementsV1;
  adapterVersion?: number;
  resolveSelection: ResolveManagedProviderPurposeBindingIntentSelection;
  pickPoolAccount?: PickPoolAccount;
  poolModel?: ProviderSourceModelCatalogRequest['poolModel'];
  acquireIfMissing?: ProviderSourceModelCatalogRequest['acquireIfMissing'];
  observeModels?: ObserveConnectedAccountModels;
  readBrokerSelection?: ReadConnectedPoolBrokerSelection;
  readPoolTeamModels?: (target: Parameters<ReadPoolTeamModels>[0]['target'], signal: AbortSignal) => ReturnType<ReadPoolTeamModels>;
  catalogCustodianMachineId?: string;
  readModelProjection?: ProviderRuntimeModelProjectionReader;
  provider?: ResolvedProviderContribution;
  purpose?: string;
  agentPurpose?: ConnectedAccountPurposeDeclarationV1;
  sessionPurpose?: QualifiedConnectedAccountPurposeV1;
  endpointTemplateId?: string;
  signal?: AbortSignal;
}>;

function connectedAccountCatalogConnectionId(
  application: ProviderBrokerSourceApplicationBindingV1,
  target: NonNullable<DaemonProviderModelProjectionRequestV1['connectedAccountTarget']>,
) {
  return ProviderConnectionIdSchema.parse(`connected-source:${computeCanonicalDomainSeparatedDigest(
    'happier.connected-source-model-projection.v1', [JSON.stringify(application), JSON.stringify(target)],
  )}`);
}

type BorrowedConnectedAccountCatalogSource = Omit<ConnectedAccountCatalogSource, 'selection'> & Readonly<{
  selection: null;
}>;

type ConnectedAccountSourceGroup = Omit<DaemonProviderModelProjectionGroupV1, 'rows'> & Readonly<{
  application: ProviderBrokerSourceApplicationBindingV1;
  source: ConnectedAccountCatalogSource | BorrowedConnectedAccountCatalogSource;
  borrowedEndpointUrl?: string;
  rows: ProviderSourceModelCatalog['rows'];
}>;

async function readConnectedAccountModelCatalogFromSource(input: Omit<ConnectedAccountCatalogInput, 'support' | 'adapterVersion'>): Promise<Readonly<{
  groups: ConnectedAccountSourceGroup[];
  error?: ProviderErrorV1;
  isCurrent(): Promise<boolean>;
}>> {
  const target = input.request.connectedAccountTarget;
  if (!target) throw new TypeError('Connected Account catalog requires an exact target');
  const signal = input.signal ?? new AbortController().signal;
  if (input.request.application && !input.provider && !isCpxBrokerApplication(input.registry, input.request.application)) {
    return { groups: [], error: createProviderErrorV1('provider_incompatible_with_agent'), isCurrent: async () => !signal.aborted };
  }
  const groups: ConnectedAccountSourceGroup[] = [];
  const selections = new Set<NonNullable<Awaited<ReturnType<ResolveManagedProviderPurposeBindingIntentSelection>>>>();
  const observations = new Map<CatalogObservationSource['selection'],
    ReturnType<typeof observedConnectedAccountDescriptors>>();
  const declarations = {
    registry: input.registry, target,
    protocols: input.request.application ? [input.request.application.protocol] : undefined,
    endpointTemplateId: input.request.application?.endpointTemplateId ?? input.endpointTemplateId,
    provider: input.provider, purpose: input.purpose,
  };
  const readBrokerSelection = input.readBrokerSelection;
  const readPool = !input.pickPoolAccount?.ownedOnly && target.kind === 'group' && input.request.application && readBrokerSelection
    ? () => readBrokerSelection(target, signal) : undefined;
  const active = await readPool?.();
  // A borrowed slot can advertise only the pool's declared application. The
  // worker's later R1 open decides its entitlement and actual model support.
  const borrowed = active && 'borrowedMemberKey' in active ? active : null;
  let poolTeamModels: Awaited<ReturnType<ReadPoolTeamModels>> | undefined;
  const projectSource = async (source: CatalogObservationSource | BorrowedConnectedAccountCatalogSource, signal: AbortSignal): Promise<Omit<ConnectedAccountSourceGroup, 'source'> | { error: ProviderErrorV1 } | null> => {
    const { provider, endpoint, family, selection } = source;
    const protocol = endpoint.protocol;
    const application = projectApplicationEndpoint({
      endpointTemplates: provider.definition.endpointTemplates,
      implementationIdentity: provider.identity,
      agentTargetKey: input.request.agentTargetKey,
      protocol,
      endpointTemplateId: endpoint.id,
    });
    if (!application || (input.request.application && !pluginJsonValuesEqual(application, input.request.application))) return null;
    const borrowedEndpointUrl = borrowed ? resolveProviderConnectionBrokerDownstreamUrl(input.registry, application) : null;
    if (borrowed && !borrowedEndpointUrl) return null;
    const connectionId = connectedAccountCatalogConnectionId(application, target);
    if (selection && !observations.has(selection)) {
      let observed: ReturnType<typeof observedConnectedAccountDescriptors> = null;
      if (input.observeModels && !input.catalogCustodianMachineId) {
        observed = observedConnectedAccountDescriptors(await input.observeModels({
          account: selection.resolved.account, machineId: input.request.machineId, source: { ...source, selection },
          exactAccount: Boolean(input.pickPoolAccount),
          currentOnly: input.request.refreshPolicy === 'current_only',
          acquireIfMissing: (input.acquireIfMissing === true || input.request.sourceCatalog === true) && !input.request.forceRefresh,
          refresh: input.request.forceRefresh === true, signal,
        }));
      } else if (family.catalogObservation && input.readModelProjection && input.request.agentTargetKey) {
        // Launch and guest discovery both use the admitted source-only port.
        // On the controller, observe the member already resolved on the guest.
        const observationTarget = input.catalogCustodianMachineId || input.pickPoolAccount
          ? { kind: 'account' as const, account: selection.resolved.account } : target;
        const projection = await input.readModelProjection({ machineId: input.catalogCustodianMachineId ?? input.request.machineId,
          agentTargetKey: input.request.agentTargetKey, connectedAccountTarget: observationTarget,
          // `application` was projected from this same request key.
          application: { ...application, agentTargetKey: input.request.agentTargetKey }, sourceCatalog: true, refreshPolicy: input.request.refreshPolicy,
          ...(input.purpose && observationTarget.kind === 'account'
            ? { connectedAccountSourcePurpose: { consumer: provider.identity, purpose: family.purpose } } : {}),
          forceRefresh: input.request.forceRefresh }, signal);
        if (projection.status === 'error') return { error: { ...projection.error,
          machineId: input.request.machineId, connectedAccountTarget: target } };
        const observationId = observationTarget === target ? connectionId : connectedAccountCatalogConnectionId(application, observationTarget);
        const group = projection.groups.find(group => group.connectionId === observationId && group.catalogObserved);
        if (group) observed = { descriptors: group.rows.map(row => row.descriptor),
          stale: group.rows.some(row => row.catalog.stale) };
      }
      signal.throwIfAborted();
      if (!observed && family.catalogObservation) return {
        error: createProviderErrorV1('provider_catalog_unavailable', {
          machineId: input.request.machineId, connectedAccountTarget: target,
        }),
      };
      observations.set(selection, observed);
    }
    const observed = selection ? observations.get(selection) ?? null : poolTeamModels ? {
      descriptors: poolTeamModels.filter(model => model.availability === 'available'
        && pluginJsonValuesEqual(model.application, application)).map(model => model.descriptor),
      stale: false,
    } : null;
    if (poolTeamModels && !observed?.descriptors.length) return null;
    // The registry has already admitted these Provider declarations.
    const sourceFacts: ProviderModelBindingSourceV1 = { endpoint: {
      id: endpoint.id, protocol: endpoint.protocol, capabilities: endpoint.capabilities,
      ...(endpoint.modelIdPattern !== undefined ? { modelIdPattern: endpoint.modelIdPattern } : {}),
    }, ...(provider.definition.credential ? { credential: provider.definition.credential } : {}),
      compatibilityOverrides: provider.definition.compatibilityOverrides,
    };
    const rows: ProviderSourceModelCatalog['rows'] = (observed?.descriptors ?? family.staticModels ?? []).map(descriptor => {
        const compatibility = projectProviderModelSourceStateV1(sourceFacts, descriptor);
        return {
          descriptor,
          application, sourceFacts,
          ...(selection ? { gatewaySlots: [selection.binding] } : poolTeamModels
            ? { gatewaySlots: [{ purpose: { consumer: provider.identity, purpose: family.purpose }, target }] } : {}),
          sources: { manual: false, static: !observed, probe: Boolean(observed) },
          confidence: observed ? 'probe' : borrowed ? 'verified_static' : 'account_unverified',
          compatibility: { ...compatibility, confirmed: false },
          endpointHealth: 'not_checked', catalog: { stale: observed?.stale ?? false }, loadState: 'unknown', visibility: 'visible',
        };
      });
    const sourceRevision = computeCanonicalDomainSeparatedDigest('happier.connected-source-model-catalog.v1', [
      JSON.stringify({ implementationIdentity: application.implementationIdentity, endpointTemplateId: application.endpointTemplateId,
        protocol: application.protocol }), JSON.stringify(target), JSON.stringify(rows.map(row => ({
        descriptor: row.descriptor, catalog: row.catalog, compatibilityFingerprint: row.compatibility.compatibilityFingerprint,
        sources: row.sources,
        selectedProtocol: row.compatibility.result.status === 'incompatible' ? null : row.compatibility.result.selectedProtocol,
      }))),
      JSON.stringify(selection ? { account: selection.resolved.account, group: selection.resolved.group ?? null } : borrowed),
      ('sourceRegistryVersion' in provider.definition.catalog ? provider.definition.catalog.sourceRegistryVersion : undefined)
        ?? 'unversioned-provider-catalog',
      input.registry.providerActivationOccurrenceIdsByPluginId?.get(provider.identity.pluginId) ?? 'no-provider-activation-occurrence',
    ]);
    return {
      application,
      ...(borrowedEndpointUrl ? { borrowedEndpointUrl } : {}),
      connectionId, connectedAccountTarget: target, catalogObserved: observed !== null, providerName: provider.definition.name,
      connectionName: selection?.resolved.displayName ?? provider.definition.name,
      connectionRole: 'named', connectionDisplayNameMode: 'automatic', connectionRevision: 0, sourceRevision,
      modelLoadAction: 'descriptor_absent', modelLoadPreflightPolicy: null, authorization: { authorized: true },
      manualModelPolicy: 'catalog-only', supportsFreeformModelIds: false,
      suppressedConnectedServiceIds: [],
      rows,
    };
  };
  const poolModel = input.poolModel;
  const candidateProjections = new Map<string, ReturnType<typeof projectSource>>();
  const candidateKey = (source: CatalogObservationSource) => JSON.stringify([
    source.provider.identity, source.family.purpose, source.endpoint.id, source.selection.resolved.account,
    source.selection.resolved.group,
  ]);
  let poolCatalogError: ProviderErrorV1 | undefined;
  let checkedPoolCatalog = false;
  const acceptsPoolAccount = poolModel && input.pickPoolAccount ? async (source: CatalogObservationSource, signal: AbortSignal) => {
    const key = candidateKey(source);
    let result = candidateProjections.get(key);
    if (!result) {
      result = projectSource(source, signal);
      candidateProjections.set(key, result);
    }
    // One account's unreadable list leaves the pool's other accounts to choose from.
    const group = await result.catch(error => {
      if (signal.aborted) throw error;
      return { error: providerErrorFromRpcFailure(error, { connectedAccountTarget: target }) };
    });
    if (!group) return false;
    if ('error' in group) {
      poolCatalogError ??= group.error;
      return false;
    }
    if (!group.sourceRevision || (poolModel.sourceRevision && group.sourceRevision !== poolModel.sourceRevision)) return false;
    const matches = (id: string, aliases?: readonly string[]) =>
      poolModel.modelId === undefined || id === poolModel.modelId || aliases?.includes(poolModel.modelId);
    if (input.request.includeDirectMaterialization) {
      checkedPoolCatalog ||= group.catalogObserved === true || source.family.staticModels !== undefined;
      return group.rows.some(row => matches(row.descriptor.id, row.descriptor.aliases));
    }
    const current = projectCurrentProviderSourceModelCatalogs([{ ...group, sourceRevision: group.sourceRevision }]);
    const usable = group.catalogObserved === true && !group.rows.some(row => row.catalog.stale);
    checkedPoolCatalog ||= usable;
    if (!usable && current.catalogs.length === 0) poolCatalogError ??= createProviderErrorV1('provider_catalog_unavailable');
    return current.catalogs.some(catalog => catalog.rows.some(row => matches(row.descriptor.id)));
  } : undefined;
  const ownSources = borrowed ? []
    : await readConnectedAccountCatalogSources({ ...declarations, resolveSelection: input.resolveSelection,
      pickPoolAccount: input.pickPoolAccount, acceptsPoolAccount, signal });
  if (!borrowed && !ownSources.length && poolModel?.modelId) {
    const error = poolCatalogError ?? (checkedPoolCatalog ? createProviderErrorV1('provider_model_not_found', {
      failureCause: MODEL_NOT_IN_PROVIDER_LIST_CAUSE,
    }) : undefined);
    if (error) return { groups, error, isCurrent: async () => false };
  }
  // The person's own list: with a shared account active, the pool offers what that share offers.
  poolTeamModels = !input.pickPoolAccount && !borrowed && !ownSources.length && target.kind === 'group'
    ? await input.readPoolTeamModels?.(target, signal) : null;
  const sources = borrowed || poolTeamModels
    ? readConnectedAccountCatalogDeclarations(declarations).flatMap(({ endpoints, ...source }) =>
        endpoints.map(endpoint => ({ ...source, endpoint, selection: null })))
    : ownSources;
  for (const source of sources) {
    const selection = source.selection;
    const result = await (selection ? candidateProjections.get(candidateKey({ ...source, selection })) : undefined)
      ?? await projectSource(source, signal);
    if (!result) continue;
    if (selection && !selections.has(selection)) {
      if (signal.aborted || !await selection.isCurrent(signal)) continue;
      selections.add(selection);
    }
    if ('error' in result) return { groups: [], error: result.error, isCurrent: async () => !signal.aborted };
    groups.push({ ...result, source });
  }
  return { groups, isCurrent: async () => {
    if (signal.aborted) return false;
    if (borrowed) {
      const current = await readPool?.();
      return !signal.aborted && Boolean(current && 'borrowedMemberKey' in current
        && current.borrowedMemberKey === borrowed.borrowedMemberKey);
    }
    return (await Promise.all([...selections].map(selection => selection.isCurrent(signal)))).every(Boolean) && !signal.aborted;
  } };
}

export function projectCurrentConnectedAccountSourceCatalogs(groups: readonly ConnectedAccountSourceGroup[], shareScoped: boolean) {
  return projectCurrentProviderSourceModelCatalogs(groups.flatMap(group => {
    if (!group.sourceRevision) return [];
    const account = shareScoped ? group.source.selection?.resolved.account : undefined;
    return [{ application: group.application, sourceRevision: group.sourceRevision, rows: group.rows,
      ...(account ? { sourceMember: { kind: 'connected_account' as const, service: account.service,
        connectedAccountId: account.accountId } } : {}),
      ...(group.borrowedEndpointUrl ? { borrowedEndpointUrl: group.borrowedEndpointUrl } : {}) }];
  }));
}

/** Catalog failures retain the actual Account or Pool, never a synthetic model-group id. */
export async function readConnectedAccountModelCatalog(
  input: Parameters<typeof readConnectedAccountModelCatalogFromSource>[0],
): ReturnType<typeof readConnectedAccountModelCatalogFromSource> {
  const context = { machineId: input.request.machineId, connectedAccountTarget: input.request.connectedAccountTarget };
  try {
    const result = await readConnectedAccountModelCatalogFromSource(input);
    return result.error ? { ...result, error: providerErrorFromRpcFailure(result.error, context) } : result;
  } catch (error) {
    if (error instanceof ProviderOperationAbandonedError || error instanceof Error && error.name === 'AbortError') throw error;
    const shareRefusal = readTeamCredentialShareProviderError(error);
    if (!shareRefusal && error instanceof ProviderBrokerApplicationFailureError) throw error;
    const failure = providerErrorFromRpcFailure(shareRefusal ?? error, context);
    if (shareRefusal || failure.credentialKindRecovery) return { groups: [], error: failure, isCurrent: async () => false };
    throw failure;
  }
}

/** Worker presentation wraps the same source observation with its exact ref. */
export async function projectConnectedAccountCatalog(input: ConnectedAccountCatalogInput & Readonly<{
  request: Omit<DaemonProviderModelProjectionRequestV1, 'currentSelection'> & Readonly<{
    currentSelection?: PersonalSessionModelRef;
  }>;
}>) {
  const source = await readConnectedAccountModelCatalog(input).catch(error => {
    if (!(error instanceof ProviderBrokerApplicationFailureError) || error.failure.reasonCode !== 'team_credential_usage_limit') throw error;
    const { usageLimit } = error.failure;
    return {
      groups: [],
      error: createProviderErrorV1('provider_catalog_unavailable'),
      isCurrent: async () => false,
      teamCredentialReadiness: { kind: 'limit_reached' as const,
        ...(usageLimit?.metric === undefined ? {} : { metric: usageLimit.metric }),
        ...(usageLimit ? { resetsAtUtc: usageLimit.resetsAtUtc } : {}) },
    };
  });
  const groups = source.groups.flatMap(group => {
    // A custom native upstream cannot turn gateway compatibility declarations
    // into account membership. Only the source owner's observation admits rows.
    if (input.agentPurpose && !group.catalogObserved) return [];
    if (input.support && !input.support.acceptsProtocols.includes(group.application.protocol)) return [];
    const brokerCredential = input.support ? resolveProviderBrokerLocalCredential(group.application.protocol, input.support) : undefined;
    if (brokerCredential?.ok === false) return [];
    const rows = group.rows.flatMap(row => {
      const facts = row.sourceFacts;
      const compatibility = input.support && input.adapterVersion && facts
        ? resolveProviderBindingCompatibilityFromSourceFactsV1({ agentTargetKey: input.request.agentTargetKey,
          agent: input.support, adapterVersion: input.adapterVersion, endpoints: [facts.endpoint],
          credential: brokerCredential?.credential ?? facts.credential, compatibilityOverrides: facts.compatibilityOverrides, model: row.descriptor })
        : row.compatibility;
      return [{ ...row, descriptor: input.support
        ? projectProviderModelReasoningForAgent(row.descriptor, input.support, group.application.protocol) : row.descriptor,
        application: { ...row.application, agentTargetKey: input.request.agentTargetKey },
        ref: input.sessionPurpose ? {
          source: 'connected_account' as const, purpose: input.sessionPurpose,
          endpointTemplateId: group.source.endpoint.id, agentTargetKey: input.request.agentTargetKey, modelId: row.descriptor.id,
        } : { agentTargetKey: input.request.agentTargetKey, providerConnectionId: input.agentPurpose ? null : group.connectionId,
          modelId: input.agentPurpose ? (input.agentPurpose.nativeModelIdPrefix ?? '') + row.descriptor.id : row.descriptor.id },
        compatibility: { ...compatibility, confirmed: compatibility.result.status !== 'incompatible' },
      }];
    });
    const { application: _sourceApplication, source: _source, borrowedEndpointUrl: _borrowedEndpointUrl, ...presentation } = group;
    return [{ ...presentation, rows, suppressedConnectedServiceIds: input.support?.authIsolation.suppressConnectedServiceIds ?? [] }];
  });
  const current = input.request.currentSelection;
  if (!source.error && current && 'source' in current && current.source === 'connected_account'
    && input.sessionPurpose && qualifiedPurposeKey(input.sessionPurpose) === qualifiedPurposeKey(current.purpose)
    && source.groups.some(group => group.source.endpoint.id === current.endpointTemplateId)
    && !groups.some(group => group.rows.some(row => 'source' in row.ref && row.ref.source === 'connected_account'
      && row.ref.endpointTemplateId === current.endpointTemplateId
      && (row.ref.modelId === current.modelId || row.descriptor.aliases?.includes(current.modelId))))) {
    return { ...source, groups, error: createProviderErrorV1('provider_model_not_found', {
      machineId: input.request.machineId, connectedAccountTarget: input.request.connectedAccountTarget,
    }) };
  }
  if (!source.error && current && 'providerConnectionId' in current && current.providerConnectionId
    && groups.some(group => group.connectionId === current.providerConnectionId)
    && !groups.some(group => group.connectionId === current.providerConnectionId
      && group.rows.some(row => row.ref.modelId === current.modelId || row.descriptor.id === current.modelId
        || row.descriptor.aliases?.includes(current.modelId)))) {
    return { ...source, groups, error: createProviderErrorV1('provider_model_not_found', {
      machineId: input.request.machineId, connectedAccountTarget: input.request.connectedAccountTarget,
    }) };
  }
  if (!input.agentPurpose) return { ...source, groups };
  // An Agent selection consumes one endpoint. Keep declaration order
  // among equally admitted rows, as launch does, without duplicating model refs.
  const selected = new Map<string, (typeof groups)[number]['rows'][number]>();
  for (const group of groups) {
    for (const row of group.rows) {
      const previous = selected.get(row.ref.modelId);
      if (!previous || previous.compatibility.result.status === 'incompatible' && row.compatibility.result.status !== 'incompatible') {
        selected.set(row.ref.modelId, row);
      }
    }
  }
  return { ...source, groups: selected.size === 0 ? groups.slice(0, 1) : groups.flatMap(group => {
    const rows = group.rows.filter(row => selected.get(row.ref.modelId) === row);
    return rows.length ? [{ ...group, rows }] : [];
  }) };
}
