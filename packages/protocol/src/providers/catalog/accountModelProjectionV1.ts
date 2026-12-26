import type { AgentProviderRequirementsV1 } from '../compatibility/v1.js';
import type { ProviderContributionV1 } from '../contributions/v1.js';
import type { CustomProviderTemplateV1 } from '../connections/customTemplateV1.js';
import type { ProviderConnectionV1 } from '../connections/v1.js';
import type { ProviderConnectionsCatalogV1 } from '../connections/catalogSchemasV1.js';
import type { ProviderConnectionId } from '../ids.js';
import type { ProviderDefaultModelSelectionsByAgentTargetKeyV1 } from '../selection/v1.js';
import type { DaemonProviderModelProjectionRequestV1, DaemonProviderModelProjectionResponseV1 } from '../../rpc/providers.js';
import type { DaemonProviderModelsResponseV1 } from '../../rpc/providers.js';
import { ProviderModelDescriptorV1Schema, projectProviderModelGenerationSettings } from '../../models/descriptor.js';
import { createProviderErrorV1, type ProviderErrorV1 } from '../errors.js';
import { resolveProviderBindingDeclarationCompatibilityV1 } from '../compatibility/resolve.js';
import { mergeProviderCatalogV1, providerCatalogPermitsUnlistedModelIdV1, type ProviderCatalogTransitionStateV1 } from './merge.js';
import { resolveProviderCurrentSelectionRecoveryV1 } from './currentSelectionRecoveryV1.js';
import { projectProviderCatalogForPicker } from './pickerProjectionV1.js';
import type { ProviderConnectionCatalog, ProviderPickerCatalogRow } from './pickerTypesV1.js';
import { readOwnRecordValue } from '../ownRecordValue.js';
import { canonicalizeProviderContributionKeyV1 } from '../contributionIdentityV1.js';
import { serializeModelVisibilityRefV1 } from '../selection/v1.js';
import { DaemonProviderModelProjectionGroupV1Schema } from '../../rpc/providers.js';
import type { ProviderManualModelV1 } from '../settings/v1.js';
import { readSavedSecretSlotBindingIdAtScopeV1, resolveSavedSecretSlotBindingIdV1 } from '../settings/operationsV1.js';
import { projectProviderModelReasoningForAgent } from './reasoningEffort.js';
import { resolveEffectiveProviderEndpointV1 } from '../connections/effectiveEndpointV1.js';

export type AccountProviderDeclarationV1 = Readonly<{
  contributionKey: string; definition: ProviderContributionV1; provenance: 'first_party' | 'external';
}>;
export type AccountProviderModelProjectionInputV1 = Readonly<{
  catalog: ProviderConnectionsCatalogV1;
  definitions: readonly AccountProviderDeclarationV1[];
  agent: AgentProviderRequirementsV1 | null;
  request: Omit<DaemonProviderModelProjectionRequestV1, 'machineId' | 'forceRefresh'>;
  observedCatalogs?: ReadonlyMap<ProviderConnectionId, ProviderCatalogTransitionStateV1>;
  defaultsByAgentTargetKey?: ProviderDefaultModelSelectionsByAgentTargetKeyV1;
  /** Another person's Machine the models are chosen for. It isn't asked: the person's own yes for it says whether they can be chosen. */
  machine?: Readonly<{ machineId: string; readError(connection: ProviderConnectionV1): ProviderErrorV1 | null }>;
}>;

type AccountConnectionCatalogInputV1 = Readonly<{
  catalog: ProviderConnectionsCatalogV1;
  connection: ProviderConnectionV1;
  source: ProviderContributionV1 | CustomProviderTemplateV1;
  probeState?: ProviderCatalogTransitionStateV1;
}>;

function mergeAccountConnectionCatalog(source: AccountConnectionCatalogInputV1['source'], manualModels: readonly ProviderManualModelV1[] = [],
  probeState: ProviderCatalogTransitionStateV1 = { snapshot: null, staleProbeModels: [] }) {
  return mergeProviderCatalogV1({
    staticModels: 'staticModels' in source.catalog ? source.catalog.staticModels : [],
    manualModels,
    probeState,
    ...('membershipPolicy' in source.catalog ? { membershipPolicy: source.catalog.membershipPolicy } : {}),
  });
}

function isAccountConnectionModelHidden(visibility: ProviderConnectionsCatalogV1['modelVisibilityByRef'],
  connectionId: ProviderConnectionId, modelId: string): boolean {
  return readOwnRecordValue(visibility, serializeModelVisibilityRefV1({
    scope: 'allAgents', providerConnectionId: connectionId, modelId,
  })) === 'hidden';
}

export function readAccountProviderConnectionCatalogV1(input: AccountConnectionCatalogInputV1) {
  return mergeAccountConnectionCatalog(input.source, readOwnRecordValue(input.catalog.manualModelsByConnectionId, input.connection.id),
    input.probeState);
}

/** Account management rows; machine probes and runtime availability are separate observations. */
export function projectAccountProviderConnectionModelsV1(input: AccountConnectionCatalogInputV1):
  Extract<DaemonProviderModelsResponseV1, { status: 'success' }>['models'] {
  const { catalog, connection } = input;
  return readAccountProviderConnectionCatalogV1(input).rows.map(row => ({
    id: row.descriptor.id, name: row.descriptor.name, source: row.sources.manual ? 'manual' : row.sources.probe ? 'probe' : 'static',
    // Account-only reads also carry searchable descriptions and exact model facts for editors.
    ...(row.sources.probe || row.descriptor.description || row.descriptor.modelOptions || row.descriptor.inlineCompletion || row.descriptor.nextEdit ? {
      descriptor: ProviderModelDescriptorV1Schema.parse(projectProviderModelGenerationSettings(
        row.descriptor, connection.modelSettings?.[row.descriptor.id],
      )),
    } : {}),
    stale: false, loadState: 'unknown',
    visibility: isAccountConnectionModelHidden(catalog.modelVisibilityByRef, connection.id, row.descriptor.id) ? 'hidden_all_agents' : 'visible',
  }));
}

export type AccountProviderCatalogCountV1 = Readonly<{ shown: number; total: number }>;

/** `null`: a Provider that is asked for its models has an unknown number until somebody asked, not none. */
export function projectAccountProviderConnectionCatalogCountV1(input: Readonly<{
  connectionId: ProviderConnectionId;
  source: AccountConnectionCatalogInputV1['source'];
  manualModels?: readonly ProviderManualModelV1[];
  visibility: ProviderConnectionsCatalogV1['modelVisibilityByRef'];
}>): AccountProviderCatalogCountV1 | null {
  const { rows } = mergeAccountConnectionCatalog(input.source, input.manualModels);
  if (rows.length === 0 && 'probes' in input.source.catalog) return null;
  let shown = 0;
  for (const row of rows) {
    if (!isAccountConnectionModelHidden(input.visibility, input.connectionId, row.descriptor.id)) shown += 1;
  }
  return { shown, total: rows.length };
}

/** One batched summary projection from the admitted Account catalog, without per-connection reads. */
export function projectAccountProviderCatalogCountsV1(input: Readonly<{
  catalog: ProviderConnectionsCatalogV1;
  definitions: readonly AccountProviderDeclarationV1[];
}>): Readonly<Record<string, AccountProviderCatalogCountV1>> {
  const declarations = new Map(input.definitions.map(row => [canonicalizeProviderContributionKeyV1(row.contributionKey), row.definition]));
  const counts: Record<string, AccountProviderCatalogCountV1> = {};
  for (const connection of input.catalog.connections) {
    const source = connection.source.kind === 'custom' ? connection.source.template
      : declarations.get(canonicalizeProviderContributionKeyV1(connection.source.contributionKey));
    if (!source) continue;
    const count = projectAccountProviderConnectionCatalogCountV1({
      connectionId: connection.id, source, manualModels: readOwnRecordValue(input.catalog.manualModelsByConnectionId, connection.id),
      visibility: input.catalog.modelVisibilityByRef,
    });
    if (count) counts[connection.id] = count;
  }
  return counts;
}

export function projectAccountProviderModelsV1(input: AccountProviderModelProjectionInputV1): DaemonProviderModelProjectionResponseV1 {
  const agent = input.agent;
  if (!agent) return { status: 'error', error: createProviderErrorV1('provider_agent_runtime_unsupported') };
  const request = input.request;
  // Machine augmentation has a separate authoritative owner. Do not reinterpret
  // Team/broker/application filters as personal static Account model browsing.
  if (request.mode === 'native_inventory' || request.application || request.providerConnection || request.connectedAccountTarget) {
    return { status: 'error', error: createProviderErrorV1('provider_machine_unavailable') };
  }
  const declarations = new Map(input.definitions.map(entry => [canonicalizeProviderContributionKeyV1(entry.contributionKey), entry]));
  const catalogs: ProviderConnectionCatalog[] = [];
  const readError = (connection: ProviderConnectionV1) => input.machine ? input.machine.readError(connection)
    : createProviderErrorV1('provider_machine_unavailable', { connectionId: connection.id });
  for (const connection of input.catalog.connections) {
    const declaration = connection.source.kind === 'contribution'
      ? declarations.get(canonicalizeProviderContributionKeyV1(connection.source.contributionKey)) : undefined;
    const source = connection.source.kind === 'custom' ? connection.source.template : declaration?.definition;
    if (!source) continue;
    const observed = input.observedCatalogs?.get(connection.id);
    const merged = readAccountProviderConnectionCatalogV1({ catalog: input.catalog, connection, source, probeState: observed });
    const runtimeCredentialConfigured = connection.deployment.kind === 'external'
      && source.credential?.required === false
      && (input.machine ? resolveSavedSecretSlotBindingIdV1(readOwnRecordValue(input.catalog.secretBindingsByConnectionId, connection.id),
        input.machine.machineId, source.credential.slotId) : readSavedSecretSlotBindingIdAtScopeV1(
        readOwnRecordValue(input.catalog.secretBindingsByConnectionId, connection.id), null, source.credential.slotId,
      )) !== null;
    const error = readError(connection);
    const endpoints = source.endpointTemplates.map(endpoint => {
      const effective = resolveEffectiveProviderEndpointV1({ connection, template: endpoint, machineId: input.machine?.machineId });
      return effective.baseUrl ? { ...endpoint, baseUrl: effective.baseUrl, requiresEndpointOverride: undefined,
        localUrlCandidates: undefined, publicHeaders: effective.publicHeaders } : endpoint;
    });
    const current = request.currentSelection;
    const freeformCurrent = current?.providerConnectionId === connection.id && current.agentTargetKey === request.agentTargetKey
      && !merged.rows.some(row => row.descriptor.id === current.modelId)
      && providerCatalogPermitsUnlistedModelIdV1({ manualModelPolicy: source.catalog.manualModelPolicy,
        agentSupportsFreeformModelIds: agent.supportsFreeformModelIds })
      ? [{ descriptor: { id: current.modelId, name: current.modelId },
          sources: { manual: false, static: false, probe: false }, stale: true }] : [];
    catalogs.push({ agentTargetKey: request.agentTargetKey, connectionId: connection.id,
      providerName: source.name, connectionName: connection.displayName,
      connectionRole: connection.role, connectionDisplayNameMode: connection.displayNameMode,
      manualModelPolicy: source.catalog.manualModelPolicy,
      sourceKind: connection.source.kind === 'custom' ? 'custom' : declaration!.definition.kind,
      authorization: error ? { authorized: false, errorCode: error.code } : { authorized: true },
      staleRows: [], rows: [...merged.rows, ...freeformCurrent].map(row => {
        const compatibility = resolveProviderBindingDeclarationCompatibilityV1({ agentTargetKey: request.agentTargetKey,
          endpoints, credential: source.credential, runtimeCredentialConfigured, agent, model: row.descriptor,
          ...(declaration ? { compatibilityOverrides: declaration.definition.compatibilityOverrides } : {}) });
        const protocol = compatibility.result.status === 'incompatible' ? undefined : compatibility.result.selectedProtocol;
        return {
          ref: { agentTargetKey: request.agentTargetKey, providerConnectionId: connection.id, modelId: row.descriptor.id },
          descriptor: projectProviderModelReasoningForAgent(row.descriptor, agent, protocol),
          sources: row.sources, confidence: 'account_unverified',
          presentation: { compatibility, endpointHealth: null, catalog: { stale: row.stale === true }, loadState: 'unknown' },
        };
      }),
    });
  }
  const projection = projectProviderCatalogForPicker({ catalogs, observationScope: input.machine ? 'machine' : 'account',
    modelVisibilityByRef: input.catalog.modelVisibilityByRef,
    modelPickerVisibilityByConnectionId: input.catalog.modelPickerVisibilityByConnectionId,
    mode: request.mode, sourceConnectionId: request.sourceConnectionId,
    currentSelection: request.currentSelection, favoriteSelections: request.favoriteSelections,
    defaultSelection: input.defaultsByAgentTargetKey?.[request.agentTargetKey]?.ref,
    includeBrowsableRows: input.observedCatalogs !== undefined,
  });
  // A source whose models only that Machine could list stays, so the person can name one.
  const unlisted = input.machine ? catalogs.filter(catalog => catalog.connectionId === request.sourceConnectionId
    && catalog.authorization.authorized && catalog.rows.length === 0) : [];
  const projectGroup = (connectionId: ProviderConnectionId, rows: readonly ProviderPickerCatalogRow[]) => {
    const catalog = catalogs.find(candidate => candidate.connectionId === connectionId)!;
    const connection = input.catalog.connections.find(candidate => candidate.id === connectionId)!;
    const error = readError(connection);
    return DaemonProviderModelProjectionGroupV1Schema.parse({ connectionId, providerName: catalog.providerName, connectionName: catalog.connectionName,
      connectionRole: catalog.connectionRole, connectionDisplayNameMode: catalog.connectionDisplayNameMode,
      connectionRevision: connection.revision, modelLoadAction: 'machine_required',
      ...(unlisted.some(catalog => catalog.connectionId === connectionId) ? { catalogObserved: false } : {}),
      authorization: error ? { authorized: false, error } : { authorized: true },
      manualModelPolicy: catalog.manualModelPolicy, supportsFreeformModelIds: agent.supportsFreeformModelIds,
      suppressedConnectedServiceIds: [...agent.authIsolation.suppressConnectedServiceIds],
      rows: rows.map(row => ({ ref: row.ref, descriptor: row.descriptor, sources: row.sources,
        confidence: row.confidence,
        compatibility: { ...row.presentation.compatibility!, confirmed: row.presentation.compatibility!.result.status !== 'incompatible' },
        endpointHealth: 'not_checked', catalog: row.presentation.catalog, loadState: 'unknown', visibility: row.visibility,
      })),
    });
  };
  const groups = [...projection.groups, ...unlisted.map(catalog => ({ ...catalog, rows: [] }))]
    .map(group => projectGroup(group.connectionId, group.rows));
  return { status: 'success', agentTargetKey: request.agentTargetKey, groups,
    currentSelectionRecovery: resolveProviderCurrentSelectionRecoveryV1({ currentSelection: request.currentSelection,
      settings: input.catalog, projectedGroups: groups,
      readContribution: key => declarations.get(canonicalizeProviderContributionKeyV1(key))?.definition ?? null }),
    hiddenSources: projection.hiddenSources.map(({ browsableRows, ...source }) => {
      const catalog = catalogs.find(candidate => candidate.connectionId === source.connectionId)!;
      return { ...source, connectionRole: catalog.connectionRole, connectionDisplayNameMode: catalog.connectionDisplayNameMode,
        ...(browsableRows ? { browsableGroup: projectGroup(source.connectionId, browsableRows) } : {}) };
    }),
  };
}
