import { parseActionExecuteFailure, type ActionExecuteFailure, type ActionExecuteResult } from '../../actions/actionExecutionResult.js';
import type { ActionExecutorContext } from '../../actions/executor/types.js';
import { isPresentUserHostInvocation } from '../../actions/invocationAuthority.js';
import { projectProviderBindingCompatibilityForConnectionV1, resolveProviderBindingDeclarationCompatibilityV1 } from '../compatibility/resolve.js';
import type { AgentProviderRequirementsV1 } from '../compatibility/v1.js';
import { projectAccountProviderConnectionModelsV1, projectAccountProviderModelsV1, readAccountProviderConnectionCatalogV1, type AccountProviderDeclarationV1 } from '../catalog/accountModelProjectionV1.js';
export type { AccountProviderDeclarationV1 } from '../catalog/accountModelProjectionV1.js';
import { resolveProviderConnectedAccountDeclarationsV1, resolveProviderManagedRuntimeFromContributionV1, resolveManagedPurposeBindingIntentsV1, type ProviderUsageSourceV1 } from '../contributions/v1.js';
import { buildQualifiedPluginContributionKey } from '../../plugins/contributionKey.js';
import type { ConnectedAccountHttpHeadersRequest } from '../../connect/connectedAccountPurposes.js';
import type { ConnectedServiceCredentialKind } from '../../connect/connectedServiceCredentialKind.js';
import type { ProviderConnectedAccountUsageSourceV1 } from '../../rpc/providers.js';
import { areProviderContributionKeysEqualV1, canonicalizeProviderContributionKeyV1, parseProviderContributionIdentityV1 } from '../contributionIdentityV1.js';
import { createProviderErrorV1, ProviderErrorV1Schema, type ProviderErrorCodeV1 } from '../errors.js';
import { failProviderActionV1 } from '../refusalTextV1.js';
import { canonicalizeFingerprintValue, createProviderFingerprintV1, isProviderDestinationGrantFingerprintV2 } from '../fingerprints.js';
import { PROVIDER_ACTION_OUTPUT_SCHEMAS_V1, resolveProviderActionOwnerV1, type ProviderActionRequestV1, type ProviderActionInputByIdV1 } from '../providerActionsV1.js';
import { createProviderConnectionSecurityFingerprintV1, createProviderConnectionSecurityFingerprintV2, createProviderEndpointSetFingerprintV2, PROVIDER_CONNECTION_SECURITY_CONTRACT_VERSION_V1,
  createProviderProbeRequestFingerprintV1, resolveProviderUsageRequestTargetV1 } from '../securityFingerprintsV1.js';
import { addProviderConnectionV1, bindProviderConnectionSecretV1,
  addOrUpdateProviderManualModelsV1, removeProviderManualModelV1, deleteProviderConnectionV1,
  setProviderModelVisibilityV1, resetProviderModelVisibilityV1, setProviderModelPickerVisibilityV1,
  removeProviderMachineGrantV1, resolveProviderAccountGrantV1, readSavedSecretSlotBindingIdAtScopeV1, resolveSavedSecretSlotBindingIdV1 } from '../settings/operationsV1.js';
import type { ProviderSettingsV1, SavedSecretSlotBindingsV1 } from '../settings/v1.js';
import { ProviderConnectionV1Schema, type ProviderConnectionV1 } from './v1.js';
import { prepareProviderConnectionCreationV1 } from './creationV1.js';
import { projectProviderConnectionTombstoneV1 } from './tombstoneV1.js';
import { composeProviderSettingsV1, splitProviderSettingsV1, type ProviderConnectionsCatalogV1,
  type ProviderConnectionsCatalogSnapshotV1 } from './connectionRowsV1.js';
import { DaemonProviderConnectionViewV1Schema, type DaemonProviderProbeResponseV1, type DaemonProviderConnectionViewV1, type DaemonProviderConnectionsDescribeResponseV1 } from '../../rpc/providers.js';
import { projectProviderManagedConnectedAccountPurposeV1, readProviderConnectionSourceFactsV1, projectAvailableProviderContributionsV1, isProviderConnectionCredentialSlotDeclaredV1, readProviderAdditionalCredentialSlotsV1, projectProviderCredentialBindingViewV1 } from './sourceFactsV1.js';
import { assessProviderEndpoint, classifyProviderEndpointSyntaxScope, normalizeProviderEndpointUrlSyntax, ProviderEndpointSafetyError } from '../safety/url.js';
import { createProviderCustomCopyTemplateV1 } from './customCopyV1.js';
import { compareProviderCanonicalStringsV1 } from '../canonicalOrderV1.js';
import { chooseProviderGatewayContributionV1 } from '../gatewayContributionsV1.js';
import { readAccountProviderDeclarationDemandV1 } from './declarationDemandV1.js';
import { resolveEffectiveProviderEndpointV1, patchProviderEndpointOverrideV1 } from './effectiveEndpointV1.js';
import { approvedAddressChangeStandsV1 } from './endpointPolicyReviewV1.js';
import { providerEndpointPolicySecurityFactsV1 } from '../endpointPolicyV1.js';
import type { ProviderWireProtocol } from '../capabilities/v1.js';
import { readOwnRecordValue } from '../ownRecordValue.js';
import type { ProviderAccountGrantV1, ProviderMachineGrantV1 } from '../grants/v1.js';
import { acquireProviderConnectionUsageV1, type ProviderUsageObservationV1 } from '../acquireProviderConnectionUsageV1.js';
import { applyProviderCatalogRefreshV1, providerCatalogPermitsUnlistedModelIdV1, type ProviderCatalogProbeModelV1 } from '../catalog/merge.js';
import { resolveProviderCatalogProbePathV1, type ProviderCatalogProbeV1, type ProviderContributedCatalogProbeV1 } from '../catalog/descriptorV1.js';
import type { ProviderCredentialDestinationV1 } from '../credentials/v1.js';

export type AccountProviderHttpRequestV1 = Readonly<{
  connectionId: string;
  contributionKey: string | null;
  endpointUrl: string;
  publicHeaders: Readonly<Record<string, string>>;
  credentials: ReadonlyArray<Readonly<{ savedSecretId: string; destination: ProviderCredentialDestinationV1 }>>;
  connectedAccount?: Readonly<{
    account: ProviderConnectedAccountUsageSourceV1['account'];
    materialization: ConnectedAccountHttpHeadersRequest;
    acceptedCredentialKinds?: readonly ConnectedServiceCredentialKind[];
  }>;
  signal?: AbortSignal;
}>;

export type AccountProviderUsageReadV1 = AccountProviderHttpRequestV1 & Readonly<{ contributionKey: string; source: ProviderUsageSourceV1 }>;

export type AccountProviderProbeReadV1 = AccountProviderHttpRequestV1 & Readonly<{
  primary: Pick<ProviderCatalogProbeV1, 'path' | 'parser'>;
  supplements: readonly Pick<ProviderCatalogProbeV1, 'path' | 'parser'>[];
}>;

type AccountProviderProbeObservation = Readonly<{ status: 'success'; models: readonly ProviderCatalogProbeModelV1[] }>
  | Extract<DaemonProviderProbeResponseV1, { status: 'error' }>;

type AccountProviderUsageRuntimeV1 = Readonly<{
  staleAfterMs: number;
  read(request: AccountProviderUsageReadV1): Promise<ProviderUsageObservationV1>;
}>;

function refuse(code: ProviderErrorCodeV1, connectionId?: string): never {
  throw createProviderErrorV1(code, connectionId ? { connectionId } : {});
}

function sourceFor(connection: ProviderConnectionV1, definitions: readonly AccountProviderDeclarationV1[]) {
  if (connection.source.kind === 'custom') return { definition: connection.source.template, provenance: 'custom' as const };
  const key = connection.source.contributionKey;
  return definitions.find(row => areProviderContributionKeysEqualV1(row.contributionKey, key)) ?? null;
}

/** Syntax-only Account endpoint projection: no DNS, machine observation or authorization. */
function accountEndpoints(connection: ProviderConnectionV1, source: NonNullable<ReturnType<typeof sourceFor>>, machineId?: string) {
  if (connection.deployment.kind === 'managedLocal') return [];
  return source.definition.endpointTemplates.flatMap(endpoint => {
    const effective = resolveEffectiveProviderEndpointV1({ connection, template: endpoint, machineId });
    if (!effective.baseUrl && !('requiresEndpointOverride' in endpoint && endpoint.requiresEndpointOverride)) return [];
    return [{ endpointTemplateId: endpoint.id, protocol: endpoint.protocol, ...effective,
      ...providerEndpointPolicySecurityFactsV1(endpoint),
      ...(endpoint.publicHeaderHints ? { publicHeaderHints: endpoint.publicHeaderHints } : {}) }];
  });
}


/** Address placement only. The HTTP host still owns transport, DNS and credential admission. */
export function isAccountProviderHttpUrlV1(url: string | null): url is string {
  return url !== null && classifyProviderEndpointSyntaxScope(url) === 'account' && new URL(url).protocol === 'https:';
}

function accountCatalogProbeCandidates(
  probes: readonly ProviderContributedCatalogProbeV1[],
  endpoints: ReturnType<typeof accountEndpoints>,
) {
  return probes.flatMap(probe => {
    const endpoint = endpoints.find(entry => entry.endpointTemplateId === probe.endpointTemplateId);
    if (!endpoint?.ready || !isAccountProviderHttpUrlV1(endpoint.baseUrl)) return [];
    const path = resolveProviderCatalogProbePathV1(probe, endpoint.baseUrl, endpoint.publicHeaders);
    return path === null ? [] : [{ probe: { ...probe, path }, endpoint, endpointUrl: endpoint.baseUrl }];
  });
}

function probeCredentials(definition: NonNullable<ReturnType<typeof sourceFor>>['definition'], protocol: ProviderWireProtocol,
  slots: SavedSecretSlotBindingsV1 | undefined, connectionId: string): AccountProviderHttpRequestV1['credentials'] {
  const declared = definition.credential;
  if (!declared) return [];
  const savedSecretId = readSavedSecretSlotBindingIdAtScopeV1(slots, null, declared.slotId);
  if (savedSecretId === null) return declared.required ? refuse('provider_secret_missing', connectionId) : [];
  const transport = declared.transports.find(candidate => candidate.protocols.includes(protocol) && candidate.uses.includes('probe'));
  if (!transport) return refuse('provider_credential_transport_unavailable', connectionId);
  return [{ savedSecretId, destination: transport.destination }, ...(transport.additionalCredentials ?? []).map(extra => {
    const ref = readSavedSecretSlotBindingIdAtScopeV1(slots, null, extra.slotId);
    if (ref === null) return refuse('provider_secret_missing', connectionId);
    return { savedSecretId: ref, destination: extra.destination };
  })];
}

function securityFingerprint(connection: ProviderConnectionV1, source: NonNullable<ReturnType<typeof sourceFor>>, machineId?: string, legacy = false) {
  const definition = source.definition;
  const facts = readProviderConnectionSourceFactsV1(definition);
  const contribution = connection.source.kind === 'contribution' && 'kind' in definition ? definition : null;
  const identity = connection.source.kind === 'contribution' ? parseProviderContributionIdentityV1(connection.source.contributionKey)?.identity : null;
  if (connection.deployment.kind === 'managedLocal' && (!contribution?.managedRuntime || !identity)) refuse('provider_connection_invalid', connection.id);
  const createFingerprint = legacy ? createProviderConnectionSecurityFingerprintV1 : createProviderConnectionSecurityFingerprintV2;
  return createFingerprint({
    securityContractVersion: PROVIDER_CONNECTION_SECURITY_CONTRACT_VERSION_V1,
    endpoints: accountEndpoints(connection, source, machineId).map(endpoint => ({ endpointTemplateId: endpoint.endpointTemplateId,
      protocol: endpoint.protocol, url: endpoint.baseUrl, publicHeaders: endpoint.publicHeaders,
      ...providerEndpointPolicySecurityFactsV1(endpoint) })),
    catalogProbes: facts.catalogProbes, credentialTransports: facts.credentialTransports,
    ...(facts.availabilityProbe ? { availabilityProbe: facts.availabilityProbe } : {}),
    ...(facts.catalogFallback ? { catalogFallback: facts.catalogFallback } : {}),
    ...(facts.modelLoad ? { modelLoad: facts.modelLoad } : {}),
    ...(facts.inlineCompletion ? { inlineCompletion: facts.inlineCompletion } : {}),
    ...(facts.usageSources ? { usageSources: facts.usageSources } : {}),
    ...(connection.deployment.kind === 'managedLocal' && contribution?.managedRuntime && identity ? {
      managedDeployment: { implementationIdentity: identity,
        managedRuntime: resolveProviderManagedRuntimeFromContributionV1({
          implementationIdentity: identity, definition: { ...contribution, managedRuntime: contribution.managedRuntime },
        }),
        gatewayPlacement: connection.gatewayPlacement,
        logicalEndpoints: contribution.endpointTemplates.filter(endpoint => contribution.managedRuntime?.endpointTemplateIds.includes(endpoint.id))
          .map(endpoint => ({ endpointTemplateId: endpoint.id, protocol: endpoint.protocol, publicHeaders: endpoint.publicHeaders })) },
    } : {}),
  });
}

function accountEndpointsAreReady(connection: ProviderConnectionV1, source: NonNullable<ReturnType<typeof sourceFor>>) {
  const endpoints = accountEndpoints(connection, source);
  return endpoints.some(endpoint => endpoint.ready) && source.definition.endpointTemplates.every(template =>
    'requiresEndpointOverride' in template && template.requiresEndpointOverride
    || endpoints.some(endpoint => endpoint.endpointTemplateId === template.id && endpoint.ready));
}

function resolveAccountConnectionGrant(connection: ProviderConnectionV1,
  source: ReturnType<typeof sourceFor>, accountGrant: ProviderAccountGrantV1 | undefined) {
  if (!accountGrant || !source || (connection.deployment.kind !== 'managedLocal' && !accountEndpointsAreReady(connection, source))) {
    return resolveProviderAccountGrantV1(accountGrant, null);
  }
  return resolveProviderAccountGrantV1(accountGrant, {
    connectionSecurityFingerprint: securityFingerprint(connection, source), endpointSetFingerprint: '',
    ...(!isProviderDestinationGrantFingerprintV2(accountGrant.connectionSecurityFingerprint)
      ? { legacyGrantFingerprints: { connectionSecurityFingerprint: securityFingerprint(connection, source, undefined, true), endpointSetFingerprint: '' } } : {}),
  });
}

/** One Machine's consent for the address the connection has there. */
function machineGrantFor(connection: ProviderConnectionV1, source: NonNullable<ReturnType<typeof sourceFor>>, machineId: string, confirmedAt: number): ProviderMachineGrantV1 {
  return { v: 1, connectionId: connection.id, machineId, confirmedAt,
    connectionSecurityFingerprint: securityFingerprint(connection, source, machineId),
    endpointSetFingerprint: createProviderEndpointSetFingerprintV2({ endpoints: accountEndpoints(connection, source, machineId).flatMap(endpoint =>
      endpoint.ready && endpoint.baseUrl ? [{ endpointTemplateId: endpoint.endpointTemplateId, endpoint: { normalizedUrl: endpoint.baseUrl } }] : []) }) };
}

function machineGrantCovers(connection: ProviderConnectionV1, source: NonNullable<ReturnType<typeof sourceFor>>, grant: ProviderMachineGrantV1) {
  return grant.connectionSecurityFingerprint === securityFingerprint(connection, source, grant.machineId,
    !isProviderDestinationGrantFingerprintV2(grant.connectionSecurityFingerprint));
}

/** Another person's Machine that can't be asked, with the cause of the refusal that decided it. */
export type ProviderMachineNotAskedV1 = Readonly<{ machineId: string; cause: NonNullable<ActionExecuteFailure['failureCause']> }>;

/** What the person said about this connection for one Machine. The Machine itself still decides at the start. */
function readMachineGrantState(settings: Pick<ProviderSettingsV1, 'machineGrants'>, connection: ProviderConnectionV1,
  source: ReturnType<typeof sourceFor>, { machineId, cause }: ProviderMachineNotAskedV1) {
  // A gateway runs on the person's connected accounts. Without their sign-in there it can't start, so the refusal stands.
  if (connection.deployment.kind === 'managedLocal') {
    return { state: 'absent', error: createProviderErrorV1('agent_error', { connectionId: connection.id, machineId, failureCause: cause }) } as const;
  }
  const grant = settings.machineGrants.find(candidate => candidate.connectionId === connection.id && candidate.machineId === machineId);
  if (grant && source && machineGrantCovers(connection, source, grant)) return { state: 'valid', error: null } as const;
  return { state: grant ? 'stale' : 'absent', error: createProviderErrorV1(grant ? 'provider_machine_grant_stale' : 'provider_not_enabled_on_machine',
    { connectionId: connection.id, machineId }) } as const;
}

/** One Machine has no "off" of its own while the consent for all Machines covers its address; mirrors the Machine's own choice of scope. */
function accountConsentCoversMachine(connection: ProviderConnectionV1, source: ReturnType<typeof sourceFor>,
  accountGrant: ProviderAccountGrantV1 | undefined, machineId: string): boolean {
  return source !== null && resolveAccountConnectionGrant(connection, source, accountGrant).state === 'valid'
    && !readOwnRecordValue(connection.endpointOverridesByMachineId, machineId)?.length
    && accountEndpoints(connection, source).every(endpoint => endpoint.baseUrl === null
      || classifyProviderEndpointSyntaxScope(endpoint.baseUrl) === 'account');
}

/** The key slots that only read what this connection costs. A Run needs none of them. */
export function listProviderBillingSlotsV1(connection: ProviderConnectionV1, definitions: readonly AccountProviderDeclarationV1[]): string[] {
  const definition = sourceFor(connection, definitions)?.definition;
  return definition && 'usageSources' in definition
    ? (definition.usageSources ?? []).flatMap(({ billingCredential }) => billingCredential ? [billingCredential.slotId] : []) : [];
}

/** Whether a computer of the person's own that is only made for a Run may use this connection: "All machines" covers it, and that computer knows its Provider. */
export function mayNewOwnMachineUseProviderConnectionV1(catalog: Pick<ProviderConnectionsCatalogV1, 'connections' | 'accountGrants'>,
  connectionId: string, definitions: readonly AccountProviderDeclarationV1[]): boolean {
  const connection = catalog.connections.find(row => row.id === connectionId);
  const source = connection ? sourceFor(connection, definitions) : null;
  // An installed plugin's Provider isn't on a computer that doesn't exist yet, nor are the accounts a gateway signs in with.
  return connection?.deployment.kind === 'external' && source !== null && source.provenance !== 'external'
    && accountConsentCoversMachine(connection, source, catalog.accountGrants.find(grant => grant.connectionId === connectionId), '');
}

/** The connection's own ready addresses as the compatibility owner reads them. */
function compatibilityEndpoints(connection: ProviderConnectionV1, definition: NonNullable<ReturnType<typeof sourceFor>>['definition'], machineId?: string) {
  return definition.endpointTemplates.flatMap(template => {
    const effective = resolveEffectiveProviderEndpointV1({ connection, template, machineId });
    return effective.ready && effective.baseUrl ? [{ ...template, baseUrl: effective.baseUrl,
      localUrlCandidates: undefined, requiresEndpointOverride: undefined, publicHeaders: effective.publicHeaders }] : [];
  });
}

/**
 * The first saved connection this Agent can start through on one Machine: it is on there, has its keys, and speaks a
 * protocol the Agent accepts. Saved facts only; no address is asked. `null` when the Agent has only its own sign-in.
 * It is named only when the Agent's Account model list offers a model of it: one whose models only a Machine has read
 * still starts the Agent, but a name there would point at nothing to choose.
 */
export function findAccountProviderConnectionForAgentV1(input: Readonly<{
  catalog: ProviderConnectionsCatalogV1;
  definitions: readonly AccountProviderDeclarationV1[];
  machineId: string;
  /** Another person's Machine uses a connection only after a yes for that Machine. */
  machineIsShared: boolean;
  agentTargetKey: string;
  agent: AgentProviderRequirementsV1;
}>): Readonly<{ displayName: string | null }> | null {
  const { catalog, machineId, agentTargetKey, agent } = input;
  const usable = catalog.connections.filter(connection => {
    const source = sourceFor(connection, input.definitions);
    if (!source) return false;
    const { definition } = source;
    const managed = connection.deployment.kind === 'managedLocal';
    const accountGrant = catalog.accountGrants.find(grant => grant.connectionId === connection.id);
    if (!catalog.machineGrants.some(grant => grant.connectionId === connection.id && grant.machineId === machineId
      && machineGrantCovers(connection, source, grant))
      && (input.machineIsShared || !accountConsentCoversMachine(connection, source, accountGrant, machineId))) return false;
    const slots = readOwnRecordValue(catalog.secretBindingsByConnectionId, connection.id);
    const isBound = (slotId: string) => resolveSavedSecretSlotBindingIdV1(slots, machineId, slotId) !== null;
    if (definition.credential?.required && !isBound(definition.credential.slotId)) return false;
    const { result } = resolveProviderBindingDeclarationCompatibilityV1({ agentTargetKey, agent,
      endpoints: managed ? definition.endpointTemplates : compatibilityEndpoints(connection, definition, machineId),
      credential: definition.credential,
      runtimeCredentialConfigured: definition.credential?.required === false && isBound(definition.credential.slotId),
      ...('compatibilityOverrides' in definition ? { compatibilityOverrides: definition.compatibilityOverrides } : {}) });
    return projectProviderBindingCompatibilityForConnectionV1(result).status !== 'incompatible';
  });
  if (usable.length === 0) return null;
  const models = projectAccountProviderModelsV1({ catalog: { ...catalog, connections: usable }, definitions: input.definitions, agent,
    request: { agentTargetKey, mode: 'picker' } });
  const offered = models.status === 'success' ? models.groups.find(group =>
    group.rows.some(row => row.compatibility.result.status !== 'incompatible')) : undefined;
  return { displayName: usable.find(connection => connection.id === offered?.connectionId)?.displayName ?? null };
}

function resolveCustomBearer(catalog: ProviderConnectionsCatalogV1, connection: ProviderConnectionV1,
  accountGrant: ProviderAccountGrantV1 | undefined, protocol: ProviderWireProtocol):
  Readonly<{ kind: 'ready'; baseUrl: string; savedSecretId: string } | { kind: 'declined'; code: ProviderErrorCodeV1 }> {
  if (connection.source.kind !== 'custom' || connection.deployment.kind !== 'external') {
    return { kind: 'declined', code: 'provider_connection_invalid' };
  }
  const template = connection.source.template;
  const source = { definition: template, provenance: 'custom' as const };
  const grant = resolveAccountConnectionGrant(connection, source, accountGrant);
  if (!grant.authorized) return { kind: 'declined', code: grant.errorCode };
  const endpoint = accountEndpoints(connection, source).find(candidate => candidate.protocol === protocol && candidate.ready);
  if (!endpoint?.baseUrl) return { kind: 'declined', code: 'provider_endpoint_unavailable' };
  try {
    assessProviderEndpoint(endpoint.baseUrl, { purpose: 'configuration' });
  } catch (error) {
    if (!(error instanceof ProviderEndpointSafetyError)) throw error;
    return { kind: 'declined', code: 'provider_endpoint_unavailable' };
  }
  const credential = template.credential;
  if (!credential) return { kind: 'declined', code: 'provider_credential_transport_unavailable' };
  const transport = credential.transports.find(candidate => candidate.protocols.includes(protocol) && candidate.uses.includes('runtime'));
  if (!transport || transport.destination.kind !== 'httpHeader' || transport.destination.name !== 'authorization'
    || transport.destination.format !== 'bearer' || transport.additionalCredentials?.length || Object.keys(endpoint.publicHeaders).length > 0) {
    return { kind: 'declined', code: 'provider_credential_transport_unavailable' };
  }
  const slots = readOwnRecordValue(catalog.secretBindingsByConnectionId, connection.id);
  const savedSecretId = readOwnRecordValue(slots?.account, credential.slotId);
  return savedSecretId ? { kind: 'ready', baseUrl: endpoint.baseUrl, savedSecretId }
    : { kind: 'declined', code: 'provider_secret_missing' };
}

/** Projects the admitted endpoint and its own Account credential reference for a direct custom runtime. */
export function resolveAccountCustomProviderBearerV1(catalog: ProviderConnectionsCatalogV1,
  connectionId: string, protocol: ProviderWireProtocol): ReturnType<typeof resolveCustomBearer> {
  const connection = catalog.connections.find(candidate => candidate.id === connectionId);
  if (!connection) return { kind: 'declined', code: 'provider_connection_not_found' };
  const accountGrant = catalog.accountGrants.find(grant => grant.connectionId === connectionId);
  return resolveCustomBearer(catalog, connection, accountGrant, protocol);
}

/** Display the direct custom connections that pass the same admission used at Start. */
export function listAccountCustomProviderBearerConnectionsV1(catalog: ProviderConnectionsCatalogV1, protocol: ProviderWireProtocol) {
  const grants = new Map(catalog.accountGrants.map(grant => [grant.connectionId, grant]));
  return catalog.connections.flatMap(connection => resolveCustomBearer(catalog, connection, grants.get(connection.id), protocol).kind === 'ready'
    ? [{ id: connection.id, displayName: connection.displayName }] : []);
}

export function describeAccountProviderConnectionV1(settings: ProviderSettingsV1, connection: ProviderConnectionV1,
  definitions: readonly AccountProviderDeclarationV1[],
  options: Readonly<{ declarationsStatus?: 'loading' | 'ready' | 'unavailable';
    /** Another person's Machine this view is for. Consent for all Machines doesn't cover it. */
    notAsked?: ProviderMachineNotAskedV1 | undefined }> = {}): DaemonProviderConnectionViewV1 {
  const source = sourceFor(connection, definitions);
  const contribution = source && 'kind' in source.definition ? source.definition : null;
  const credential = source?.definition.credential;
  const bindings = readOwnRecordValue(settings.secretBindingsByConnectionId, connection.id);
  const accountGrant = options.notAsked ? undefined : settings.accountGrants.find(grant => grant.connectionId === connection.id);
  const machineGrant = options.notAsked ? readMachineGrantState(settings, connection, source, options.notAsked) : null;
  const accountState = resolveAccountConnectionGrant(connection, source, accountGrant).state;
  const identity = connection.source.kind === 'contribution' ? parseProviderContributionIdentityV1(connection.source.contributionKey)?.identity : null;
  const managed = contribution?.managedRuntime && identity ? resolveProviderManagedRuntimeFromContributionV1({
    implementationIdentity: identity, definition: { ...contribution, managedRuntime: contribution.managedRuntime },
  }) : null;
  const purposeBindings = connection.deployment.kind === 'managedLocal' && managed && identity
    ? resolveManagedPurposeBindingIntentsV1(connection, { implementationIdentity: identity, managedRuntime: managed }) : undefined;
  const sourceStatus = source ? 'available' : options.declarationsStatus === 'loading' ? 'loading' : 'unavailable';
  const authorizationError = sourceStatus === 'unavailable' ? createProviderErrorV1('provider_contribution_unavailable', { connectionId: connection.id })
    : purposeBindings === 'unbound' || purposeBindings === null
      ? createProviderErrorV1('provider_connection_invalid', { connectionId: connection.id,
        reason: purposeBindings === 'unbound' ? 'managed_purpose_bindings_missing' : 'managed_purpose_bindings_invalid' })
      : machineGrant?.error ?? null;
  const endpoints = source ? accountEndpoints(connection, source, options.notAsked?.machineId) : [];
  const catalogProbeAvailable = source !== null && connection.deployment.kind === 'external'
    && accountCatalogProbeCandidates(readProviderConnectionSourceFactsV1(source.definition).catalogProbes, endpoints)
      .some(({ probe }) => !probe.supplemental);
  return DaemonProviderConnectionViewV1Schema.parse({ connectionId: connection.id,
    contributionKey: connection.source.kind === 'contribution' ? connection.source.contributionKey : null,
    provenance: source?.provenance ?? 'external', displayName: connection.displayName,
    providerName: source?.definition.name ?? connection.displayName, icon: contribution?.icon ?? null,
    ...(contribution?.websiteUrl ? { websiteUrl: contribution.websiteUrl } : {}), role: connection.role,
    displayNameMode: connection.displayNameMode, sourceStatus,
    probeCapability: catalogProbeAvailable ? 'catalog' : contribution?.discovery?.availabilityProbe ? 'availability' : 'none',
    manualModelPolicy: source?.definition.catalog.manualModelPolicy ?? 'catalog-only', compatibility: [],
    grants: { accountEnabled: accountState === 'valid', accountState,
      // A consent for a former address or place counts no more. Without the declaration nobody can tell.
      enabledMachineIds: settings.machineGrants.filter(grant => grant.connectionId === connection.id
        && (!source || machineGrantCovers(connection, source, grant))).map(grant => grant.machineId),
      machineState: machineGrant?.state ?? 'absent', effectiveState: machineGrant?.state ?? 'absent' },
    credential: credential ? projectProviderCredentialBindingViewV1(credential, bindings) : null,
    deployment: connection.deployment.kind === 'managedLocal' ? { kind: 'managedLocal', targetMachineId: connection.gatewayPlacement?.kind === 'machine' ? connection.gatewayPlacement.machineId : null,
      effects: managed && identity ? { implementationIdentity: identity, protocols: contribution?.endpointTemplates.filter(endpoint => managed.endpointTemplateIds.includes(endpoint.id)).map(endpoint => endpoint.protocol) ?? [],
        connectedAccountPurposes: managed.connectedAccounts.filter(declaration => connection.purposeBindingDefaults?.[declaration.purpose])
          .map(declaration => ({ ...projectProviderManagedConnectedAccountPurposeV1(declaration), target: connection.purposeBindingDefaults?.[declaration.purpose] })),
        ...(managed.connectedAccountPurposeBindingPolicy ? { connectedAccountPurposeBindingPolicy: managed.connectedAccountPurposeBindingPolicy } : {}) } : null } : { kind: 'external' },
    ...(connection.gatewayPlacement ? { gatewayPlacement: connection.gatewayPlacement } : {}),
    ...(connection.roleModels ? { roleModels: connection.roleModels } : {}),
    managedLocalOption: managed ? { targetMachineId: null, connectedAccountPurposes: managed.connectedAccounts.map(projectProviderManagedConnectedAccountPurposeV1),
      ...(managed.connectedAccountPurposeBindingPolicy ? { connectedAccountPurposeBindingPolicy: managed.connectedAccountPurposeBindingPolicy } : {}) } : null,
    endpoints: endpoints.map(({ ready: _ready, reason: _reason, ...endpoint }) => endpoint),
    scope: machineGrant ? 'machine' : null, authorized: machineGrant !== null && authorizationError === null, authorizationError,
    revision: connection.revision, runtime: { health: 'not_checked', modelCount: null, checkedAt: null, endpoints: [],
      ...(connection.deployment.kind === 'managedLocal' && managed && managed.connectedAccounts.length > 0
        ? { gateway: { status: 'not_checked', reachability: 'not_checked' } } : {}),
    },
  });
}

/** Display projection of an admitted Account catalog; it grants no Machine authority. */
export function describeAccountProviderConnectionsV1(catalog: ProviderConnectionsCatalogV1,
  definitions: readonly AccountProviderDeclarationV1[], connectionId?: string,
  options: Parameters<typeof describeAccountProviderConnectionV1>[3] = {}): Extract<DaemonProviderConnectionsDescribeResponseV1, { status: 'success' }> {
  const settings = composeProviderSettingsV1(catalog, {});
  return { status: 'success', connections: settings.connections.filter(connection => !connectionId || connection.id === connectionId)
    .map(connection => describeAccountProviderConnectionV1(settings, connection, definitions, options)),
    available: projectAvailableProviderContributionsV1({ connections: settings.connections, definitions }),
    ...(connectionId !== undefined ? { deletedConnection: projectProviderConnectionTombstoneV1(settings.connectionTombstones, connectionId) } : {}),
    discoveryCandidates: [], discoveryCandidatesTruncated: false, localInstallations: [], diagnosticsTruncated: false, diagnostics: [], availableTruncated: false };
}

/** Account semantics, shared by UI, CLI and daemon compatibility dispatch. Transport owns CAS, mode admission and SavedSecret atomics. */
export function createAccountProviderActionExecuteV1(host: Readonly<{
  assertCurrent(): void;
  readCatalog(): Promise<ProviderConnectionsCatalogSnapshotV1>;
  writeCatalog(input: Readonly<{ catalog: ProviderConnectionsCatalogV1; expectedRevision: number }>): Promise<Readonly<{ status: string }>>;
  writeInitialCatalog?(input: Readonly<{ catalog: ProviderConnectionsCatalogV1; expectedRevision: 'absent'; sourceSettingsVersion: number }>): Promise<Readonly<{ status: string }>>;
  readDefinitions(contributionKeys?: readonly string[]): Promise<readonly AccountProviderDeclarationV1[]>;
  usage?: AccountProviderUsageRuntimeV1;
  probe?(request: AccountProviderProbeReadV1): Promise<AccountProviderProbeObservation>;
  readAgentProviderRequirements?(agentTargetKey: string): AgentProviderRequirementsV1 | null | Promise<AgentProviderRequirementsV1 | null>;
  now(): number;
  /** Whether the Account holds this Machine itself. A host that can't tell keeps no Machine's own grant through a gateway's move. */
  isOwnMachine?(machineId: string): boolean;
}>): (request: ProviderActionRequestV1, context: ActionExecutorContext,
  /** What another person's Machine resolved for this enable, or that it can't be asked. Only the Account's own device saves it. */
  machineGrant?: ProviderMachineGrantV1 | ProviderMachineNotAskedV1) => Promise<ActionExecuteResult> {
  return async (request, context, machineGrant) => {
    context.signal?.throwIfAborted(); host.assertCurrent();
    if (!machineGrant && resolveProviderActionOwnerV1(request) !== 'accountCatalog') {
      return { ok: false, errorCode: 'provider_account_action_unavailable', error: 'provider_account_action_unavailable' };
    }
    if (request.actionId === 'providers.gateways.choose') {
      const definitions = await host.readDefinitions();
      context.signal?.throwIfAborted(); host.assertCurrent();
      return { ok: true, result: PROVIDER_ACTION_OUTPUT_SCHEMAS_V1[request.actionId].parse(
        chooseProviderGatewayContributionV1(definitions, request.input)) };
    }
    if (request.actionId === 'providers.usage.refresh' && 'scope' in request.input && 'connectedAccountSource' in request.input) {
      const { account, purpose, endpointTemplateId, usageSourceId } = request.input.connectedAccountSource;
      const identity = { connectedAccountTarget: { kind: 'account' as const, account } };
      const fail = (code: ProviderErrorCodeV1) => ({ status: 'error' as const, error: createProviderErrorV1(code, identity) });
      const runtime = host.usage;
      if (!runtime) return { ok: true, result: fail('provider_credential_transport_unavailable') };
      const contributionKey = buildQualifiedPluginContributionKey(purpose.consumer);
      const definitions = await host.readDefinitions([contributionKey]);
      context.signal?.throwIfAborted(); host.assertCurrent();
      const definition = definitions.find(row => areProviderContributionKeysEqualV1(row.contributionKey, contributionKey))?.definition;
      const source = definition?.usageSources?.find(candidate => candidate.id === usageSourceId
        && candidate.endpointTemplateId === endpointTemplateId && candidate.connectedAccount?.purpose === purpose.purpose);
      if (!definition || !source?.connectedAccount || !definition.accountParsers) {
        return { ok: true, result: fail('provider_contribution_unavailable') };
      }
      const { connectedAccounts, requestAuthUses } = resolveProviderConnectedAccountDeclarationsV1({
        identity: purpose.consumer, definition,
      });
      const family = connectedAccounts.find(candidate => candidate.purpose === purpose.purpose
        && buildQualifiedPluginContributionKey(candidate.service) === buildQualifiedPluginContributionKey(account.service)
        && candidate.endpointTemplateIds?.includes(endpointTemplateId));
      const materialization = requestAuthUses.find(use => use.purpose === purpose.purpose)?.materialization;
      const endpoint = definition.endpointTemplates.find(candidate => candidate.id === endpointTemplateId);
      if (!family || !materialization || !endpoint?.baseUrl || !isAccountProviderHttpUrlV1(endpoint.baseUrl)) {
        return { ok: true, result: fail('provider_authorization_changed') };
      }
      const target = resolveProviderUsageRequestTargetV1(source, { normalizedUrl: endpoint.baseUrl, publicHeaders: endpoint.publicHeaders ?? {} });
      if (new URL(source.path, target.endpointUrl).origin !== materialization.origin
        || !source.connectedAccount.headerNames.every(name => materialization.headerNames.includes(name))) {
        return { ok: true, result: fail('provider_authorization_changed') };
      }
      const requestMaterialization = { ...materialization, headerNames: [...source.connectedAccount.headerNames] };
      const result = await acquireProviderConnectionUsageV1({ providerId: definition.id, identity, sources: [source],
        staleAfterMs: runtime.staleAfterMs, now: host.now,
        read: source => runtime.read({ ...target, connectionId: contributionKey, contributionKey, source, credentials: [],
          connectedAccount: { account, materialization: requestMaterialization, acceptedCredentialKinds: family.credentialKinds },
          signal: context.signal }),
      });
      return { ok: true, result };
    }
    const captured = await host.readCatalog();
    host.assertCurrent();
    if (captured.status !== 'ready' || (captured.revision === 'absent' && captured.sourceSettingsVersion === undefined)) {
      return { ok: false, errorCode: 'provider_catalog_unavailable', error: 'provider_catalog_unavailable', details: captured,
        ...(captured.status === 'unavailable' ? { failureCause: { phase: 'providers.connections.describe', errorClass: 'Error' as const,
          errorCode: captured.reason, httpStatus: null } } : {}) };
    }
    let settings = composeProviderSettingsV1(captured.catalog, {});
    const declarationKeys = readAccountProviderDeclarationDemandV1(request, captured.catalog);
    const definitions = declarationKeys?.length === 0 ? [] : await host.readDefinitions(declarationKeys); host.assertCurrent();
    const now = host.now();
    const notAsked = machineGrant && 'cause' in machineGrant ? machineGrant : undefined;
    const find = (id: string) => settings.connections.find(connection => connection.id === id) ?? refuse('provider_connection_not_found', id);
    const requireSource = (connection: ProviderConnectionV1) => sourceFor(connection, definitions) ?? refuse('provider_contribution_unavailable', connection.id);
    const readingInApp = context.surface === 'ui' && context.authority === 'present_user' && context.actionCaller?.kind === 'host';
    const catalogProbeState = (observation: Extract<DaemonProviderProbeResponseV1, { status: 'success' }>) =>
      applyProviderCatalogRefreshV1({ snapshot: null, staleProbeModels: [] },
        { status: 'success', observedAt: host.now(), models: observation.models });
    const observeConnectionCatalog = async (connection: ProviderConnectionV1, source: ReturnType<typeof requireSource>,
      intent: 'list' | 'picker' | 'refresh'): Promise<DaemonProviderProbeResponseV1> => {
      const { probe } = host;
      if (!probe || connection.deployment.kind !== 'external') return { status: 'not_supported' };
      const contributionKey = connection.source.kind === 'contribution' ? connection.source.contributionKey : null;
      const probes = readProviderConnectionSourceFactsV1(source.definition).catalogProbes;
      if (probes.length === 0) return { status: 'not_supported' };
      const candidates = accountCatalogProbeCandidates(probes, accountEndpoints(connection, source));
      if (intent !== 'refresh' && !candidates.some(({ probe }) => !probe.supplemental)) return { status: 'not_supported' };
      const authorization = resolveAccountConnectionGrant(connection, source,
        settings.accountGrants.find(candidate => candidate.connectionId === connection.id));
      if (!authorization.authorized) {
        if (intent === 'picker' || (intent === 'list' && readAccountProviderConnectionCatalogV1({
          catalog: captured.catalog, connection, source: source.definition,
        }).rows.length > 0)) return { status: 'not_supported' };
        refuse(authorization.errorCode, connection.id);
      }
      const slots = readOwnRecordValue(settings.secretBindingsByConnectionId, connection.id);
      let lastFailure: Extract<DaemonProviderProbeResponseV1, { status: 'error' }> | undefined;
      for (const candidate of candidates) {
        if (candidate.probe.supplemental) continue;
        const { endpoint, endpointUrl } = candidate;
        const publicHeaders = endpoint.publicHeaders;
        const primary = { path: candidate.probe.path, parser: candidate.probe.parser };
        const supplements = candidates.filter(supplement => supplement.probe.supplemental && supplement.endpoint === endpoint)
          .map(({ probe }) => ({ path: probe.path, parser: probe.parser }));
        const credentials = probeCredentials(source.definition, endpoint.protocol, slots, connection.id);
        context.signal?.throwIfAborted(); host.assertCurrent();
        const result = await probe({ connectionId: connection.id, contributionKey,
          endpointUrl, publicHeaders, primary, supplements, credentials, signal: context.signal });
        if (result.status === 'success') return { status: 'success', models: [...result.models],
          requestFingerprint: createProviderProbeRequestFingerprintV1({ ...primary, method: 'GET', endpointUrl, publicHeaders }) };
        lastFailure = result;
      }
      return lastFailure ?? { status: 'error', error: createProviderErrorV1('provider_endpoint_unavailable', { connectionId: connection.id }) };
    };
    const requireRevision = (connection: ProviderConnectionV1, revision: number) => {
      if (connection.revision !== revision) refuse('provider_connection_changed', connection.id);
    };
    const replace = (connection: ProviderConnectionV1) => { settings = { ...settings,
      connections: settings.connections.map(previous => previous.id === connection.id ? ProviderConnectionV1Schema.parse(connection) : previous) }; };
    const enable = (connection: ProviderConnectionV1, enabled: boolean) => {
      if (enabled && connection.deployment.kind === 'external') {
        const source = requireSource(connection);
        if (!accountEndpointsAreReady(connection, source)) refuse('provider_connection_invalid', connection.id);
      }
      const remaining = settings.accountGrants.filter(grant => grant.connectionId !== connection.id);
      settings = { ...settings, accountGrants: enabled ? [...remaining, { v: 1, connectionId: connection.id,
        connectionSecurityFingerprint: securityFingerprint(connection, requireSource(connection)), confirmedAt: now }] : remaining };
    };
    const movedFingerprints = new Map<string, string>();
    /**
     * What a person saves in their own form, or approves in a question that shows the address, is their yes: the connection
     * stays on where it was on. Everybody else's change turns it off.
     */
    const keepOnAfterOwnChange = (previous: ProviderConnectionV1, previousSource: NonNullable<ReturnType<typeof sourceFor>>,
      grants: Pick<ProviderSettingsV1, 'accountGrants' | 'machineGrants'>, connection: ProviderConnectionV1,
      approvedByOwner = Boolean(context.approvedActionReplay?.approvedProviderAddress)) => {
      if (context.approvedActionReplay?.artifactId ? !approvedByOwner : !isPresentUserHostInvocation(context)) return;
      const source = requireSource(connection);
      // A Team share names the connection as one computer reads it: with that computer's own address, where it has one.
      for (const machineId of [undefined, ...Object.keys(previous.endpointOverridesByMachineId ?? {}), ...Object.keys(connection.endpointOverridesByMachineId ?? {})]) {
        const next = securityFingerprint(connection, source, machineId);
        if (securityFingerprint(previous, previousSource, machineId) === next) continue;
        for (const legacy of [false, true]) {
          const former = securityFingerprint(previous, previousSource, machineId, legacy);
          if (!movedFingerprints.has(former)) movedFingerprints.set(former, next);
        }
      }
      if (securityFingerprint(previous, previousSource) !== securityFingerprint(connection, source)
        && (connection.deployment.kind === 'managedLocal' || accountEndpointsAreReady(connection, source))
        && resolveAccountConnectionGrant(previous, previousSource, grants.accountGrants.find(grant => grant.connectionId === previous.id)).state === 'valid') {
        enable(connection, true);
      }
      const renewed = grants.machineGrants.flatMap(grant => {
        if (grant.connectionId !== previous.id || !machineGrantCovers(previous, previousSource, grant)
          || securityFingerprint(previous, previousSource, grant.machineId) === securityFingerprint(connection, source, grant.machineId)) return [];
        return [machineGrantFor(connection, source, grant.machineId, now)];
      });
      settings = { ...settings, machineGrants: [...settings.machineGrants.filter(grant => grant.connectionId !== connection.id
        || !renewed.some(next => next.machineId === grant.machineId)), ...renewed] };
    };
    const validateManagedPurposeBindings = (connection: Pick<ProviderConnectionV1, 'id' | 'source' | 'purposeBindingDefaults'>,
      source: ReturnType<typeof sourceFor>, requireBound: boolean) => {
      const identity = connection.source.kind === 'contribution' ? parseProviderContributionIdentityV1(connection.source.contributionKey)?.identity : null;
      const definition = source?.definition;
      if (!identity || !definition || !('managedRuntime' in definition) || !definition.managedRuntime) {
        return refuse('provider_connection_invalid', connection.id);
      }
      const managedRuntime = resolveProviderManagedRuntimeFromContributionV1({
        implementationIdentity: identity, definition: { ...definition, managedRuntime: definition.managedRuntime },
      });
      const bindings = resolveManagedPurposeBindingIntentsV1(connection, { implementationIdentity: identity, managedRuntime });
      if (bindings === null) refuse('provider_connection_invalid', connection.id);
      if (bindings === 'unbound' && requireBound) {
        throw createProviderErrorV1('provider_connection_invalid', { connectionId: connection.id, reason: 'managed_purpose_bindings_missing' });
      }
    };
    const updateConnection = (input: ProviderActionInputByIdV1['providers.connections.update'], requireBound = false) => {
      const previous = find(input.connectionId); requireRevision(previous, input.expectedRevision);
      if (input.template && previous.source.kind !== 'custom') refuse('provider_connection_invalid', previous.id);
      const source = sourceFor(previous, definitions); const deployment = input.deployment ?? previous.deployment;
      if (deployment.kind === 'external' && (input.gatewayPlacement != null || input.roleModels != null)) refuse('provider_connection_invalid', previous.id);
      const changedMode = deployment.kind !== previous.deployment.kind;
      const candidate = { ...previous, ...(input.template ? { source: { kind: 'custom' as const, template: input.template } } : {}),
        ...(input.displayName ? { displayName: input.displayName, displayNameMode: 'custom' as const } : {}),
        ...(input.displayNameMode ? { displayNameMode: input.displayNameMode, ...(input.displayNameMode === 'automatic' ? { displayName: source?.definition.name ?? previous.displayName } : {}) } : {}),
        deployment: { kind: deployment.kind }, revision: previous.revision + 1, updatedAt: now };
      if (input.modelSettings !== undefined) {
        const modelSettings = new Map(Object.entries(previous.modelSettings ?? {}));
        for (const [modelId, patch] of Object.entries(input.modelSettings)) {
          if (patch === null) modelSettings.delete(modelId);
          else modelSettings.set(modelId, { ...modelSettings.get(modelId), ...patch });
        }
        if (modelSettings.size) candidate.modelSettings = Object.fromEntries(modelSettings);
        else delete candidate.modelSettings;
      }
      if (deployment.kind === 'managedLocal') {
        delete candidate.endpointOverrides; delete candidate.endpointOverridesByMachineId;
        if (input.deployment?.kind === 'managedLocal') {
          candidate.purposeBindingDefaults = input.deployment.purposeBindingDefaults;
          validateManagedPurposeBindings(candidate, source, requireBound);
        }
        if (input.gatewayPlacement !== undefined) { if (input.gatewayPlacement === null) delete candidate.gatewayPlacement; else candidate.gatewayPlacement = input.gatewayPlacement; }
        if (input.roleModels !== undefined) { if (input.roleModels === null) delete candidate.roleModels; else candidate.roleModels = input.roleModels; }
      } else { delete candidate.purposeBindingDefaults; delete candidate.gatewayPlacement; delete candidate.roleModels; }
      if (input.template) {
        const declared = new Set(input.template.endpointTemplates.map(endpoint => endpoint.id));
        if (candidate.endpointOverrides) candidate.endpointOverrides = candidate.endpointOverrides.filter(override => declared.has(override.endpointTemplateId));
        if (candidate.endpointOverridesByMachineId) candidate.endpointOverridesByMachineId = Object.fromEntries(
          Object.entries(candidate.endpointOverridesByMachineId).map(([id, overrides]) => [id, overrides.filter(override => declared.has(override.endpointTemplateId))]));
      }
      const connection = ProviderConnectionV1Schema.parse(candidate); replace(connection);
      if (input.template && source) {
        const grants = settings;
        const nextSource = requireSource(connection);
        const securityChanged = (machineId?: string) => securityFingerprint(previous, source, machineId) !== securityFingerprint(connection, nextSource, machineId);
        settings = { ...settings,
          accountGrants: securityChanged() ? settings.accountGrants.filter(grant => grant.connectionId !== connection.id) : settings.accountGrants,
          machineGrants: settings.machineGrants.filter(grant => grant.connectionId !== connection.id || !securityChanged(grant.machineId)) };
        if (!changedMode) keepOnAfterOwnChange(previous, source, grants, connection);
      } else if (source && !changedMode && input.gatewayPlacement !== undefined) {
        // Where a gateway runs is part of the yes for it. Another person's Machine agreed to the former place only, so it is asked again.
        keepOnAfterOwnChange(previous, source, { ...settings,
          machineGrants: settings.machineGrants.filter(grant => host.isOwnMachine?.(grant.machineId)) }, connection,
          context.approvedActionReplay?.approvedGatewayMove);
      }
      if (changedMode) { const bindings = { ...settings.secretBindingsByConnectionId }; delete bindings[connection.id];
        settings = { ...settings, secretBindingsByConnectionId: bindings, accountGrants: settings.accountGrants.filter(grant => grant.connectionId !== connection.id),
          machineGrants: settings.machineGrants.filter(grant => grant.connectionId !== connection.id) }; }
      return connection;
    };
    let output: unknown;
    let mutation = true;
    try {
      switch (request.actionId) {
        case 'providers.connections.describe': {
          mutation = false;
          const input = request.input;
          output = describeAccountProviderConnectionsV1(captured.catalog, definitions, input.connectionId, { notAsked });
          if (input.authoringPreview) {
            const preview = input.authoringPreview;
            const source = definitions.find(row => areProviderContributionKeysEqualV1(row.contributionKey, preview.contributionKey)) ?? refuse('provider_contribution_unavailable');
            const existing = preview.displayName === null ? settings.connections.find(connection => connection.role === 'default' && connection.source.kind === 'contribution'
              && areProviderContributionKeysEqualV1(connection.source.contributionKey, preview.contributionKey)) : undefined;
            const connection = existing ?? ProviderConnectionV1Schema.parse({ v: 1, id: preview.connectionId,
              source: { kind: 'contribution', contributionKey: canonicalizeProviderContributionKeyV1(preview.contributionKey) },
              role: preview.displayName === null ? 'default' : 'named', displayName: preview.displayName ?? source.definition.name,
              displayNameMode: preview.displayName === null ? 'automatic' : 'custom', revision: 0, createdAt: now, updatedAt: now,
              ...(preview.endpointOverrides ? { endpointOverrides: preview.endpointOverrides } : {}) });
            if (preview.selectedCandidateId) refuse('provider_machine_unavailable');
            const endpoints = accountEndpoints(connection, source).filter(endpoint => endpoint.ready && endpoint.baseUrl !== null).map(endpoint => ({ endpointTemplateId: endpoint.endpointTemplateId,
              protocol: endpoint.protocol, normalizedUrl: endpoint.baseUrl, locality: 'unknown', scope: 'account' }));
            const fingerprint = createProviderFingerprintV1('authoring-review', { connectionId: connection.id,
              contributionKey: preview.contributionKey, revision: connection.revision, security: securityFingerprint(connection, source) });
            output = { ...output as object, authoringPreview: { status: 'resolved', connectionId: connection.id,
              contributionKey: preview.contributionKey, created: !existing, candidateId: null, scope: 'account', machineId: null,
              endpoints, credential: source.definition.credential ? { slotId: 'apiKey', label: 'api_key', required: source.definition.credential.required,
                ...(source.definition.credential.authorityDescription ? { authorityDescription: source.definition.credential.authorityDescription } : {}),
                ...(readProviderAdditionalCredentialSlotsV1(source.definition.credential).length ? { additionalCredentials: readProviderAdditionalCredentialSlotsV1(source.definition.credential) } : {}) } : null,
              fingerprint, revision: connection.revision, verification: 'declaration' } };
          }
          break;
        }
        case 'providers.models.list':
        case 'providers.models.refresh':
        case 'providers.probe': {
          mutation = false;
          const listing = request.actionId === 'providers.models.list';
          if (!('connectionId' in request.input) || (!listing && (!host.probe || !('scope' in request.input) || request.input.scope !== 'account'))) return {
            ok: false, errorCode: 'provider_account_action_unavailable', error: 'provider_account_action_unavailable',
          };
          const connection = find(request.input.connectionId);
          const source = requireSource(connection);
          const declaration = source.definition;
          const describeModels = (observed?: Extract<DaemonProviderProbeResponseV1, { status: 'success' }>) => ({
            status: 'success', connectionId: connection.id, connectionRevision: connection.revision,
            manualModelPolicy: declaration.catalog.manualModelPolicy, modelLoadAction: 'machine_required',
            ...(!listing || 'probes' in declaration.catalog ? { catalogObserved: observed !== undefined } : {}),
            models: projectAccountProviderConnectionModelsV1({ catalog: captured.catalog, connection, source: declaration,
              ...(observed ? { probeState: catalogProbeState(observed) } : {}) }),
          });
          if (listing && (!readingInApp || !('probes' in declaration.catalog))) {
            output = describeModels();
            break;
          }
          const observed = await observeConnectionCatalog(connection, source, listing ? 'list' : 'refresh');
          if (request.actionId === 'providers.probe' || observed.status === 'error') {
            output = observed;
            break;
          }
          const inventory = describeModels(observed.status === 'success' ? observed : undefined);
          if (observed.status === 'not_supported' && 'probes' in declaration.catalog && (!listing || inventory.models.length === 0)) {
            output = { status: 'error', error: createProviderErrorV1('provider_machine_unavailable', { connectionId: connection.id }) };
            break;
          }
          output = inventory;
          break;
        }
        case 'providers.usage.refresh': {
          mutation = false;
          if (!host.usage || !('scope' in request.input) || !('connectionId' in request.input)) return {
            ok: false, errorCode: 'provider_account_action_unavailable', error: 'provider_account_action_unavailable',
          };
          const runtime = host.usage;
          const connection = find(request.input.connectionId);
          const selected = requireSource(connection);
          if (connection.deployment.kind !== 'external' || !('kind' in selected.definition) || connection.source.kind !== 'contribution') {
            output = { status: 'not_supported' };
            break;
          }
          const contributionKey = connection.source.contributionKey;
          const grant = settings.accountGrants.find(candidate => candidate.connectionId === connection.id);
          const authorization = resolveAccountConnectionGrant(connection, selected, grant);
          if (!authorization.authorized) refuse(authorization.errorCode, connection.id);
          const definition = selected.definition;
          const endpoints = accountEndpoints(connection, selected);
          const slots = readOwnRecordValue(settings.secretBindingsByConnectionId, connection.id);
          const identity = { connectionId: connection.id };
          const fail = (code: ProviderErrorCodeV1) => ({ status: 'error' as const, error: createProviderErrorV1(code, identity) });
          output = await acquireProviderConnectionUsageV1({ providerId: definition.id, identity, sources: definition.usageSources ?? [],
            staleAfterMs: runtime.staleAfterMs, now: host.now,
            async read(source) {
              const billing = source.billingCredential;
              const billingSecretId = billing ? readSavedSecretSlotBindingIdAtScopeV1(slots, null, billing.slotId) : null;
              if (billing && billingSecretId === null) return { status: 'not_configured' };
              const endpoint = endpoints.find(candidate => candidate.endpointTemplateId === source.endpointTemplateId);
              if (!endpoint?.ready || !isAccountProviderHttpUrlV1(endpoint.baseUrl)) return fail('provider_endpoint_unavailable');
              const target = resolveProviderUsageRequestTargetV1(source, { normalizedUrl: endpoint.baseUrl, publicHeaders: endpoint.publicHeaders });
              const credentials: AccountProviderUsageReadV1['credentials'][number][] = [];
              if (billing && billingSecretId !== null) {
                credentials.push({ savedSecretId: billingSecretId, destination: billing.destination });
              } else {
                try { credentials.push(...probeCredentials(definition, endpoint.protocol, slots, connection.id)); }
                catch (error) {
                  const typed = ProviderErrorV1Schema.safeParse(error);
                  if (!typed.success) throw error;
                  return { status: 'error', error: typed.data };
                }
              }
              context.signal?.throwIfAborted(); host.assertCurrent();
              return runtime.read({ ...identity, ...target, source, contributionKey, credentials, signal: context.signal });
            },
          });
          break;
        }
        case 'providers.binding.status': {
          mutation = false;
          if (!('scope' in request.input) || request.input.scope !== 'account') return {
            ok: false, errorCode: 'provider_account_action_unavailable', error: 'provider_account_action_unavailable',
          };
          const { connectionId, agentTargetKey, modelId } = request.input;
          const connection = find(connectionId);
          const source = requireSource(connection);
          if (connection.deployment.kind !== 'external') refuse('provider_machine_unavailable', connectionId);
          const authorization = resolveAccountConnectionGrant(connection, source,
            settings.accountGrants.find(candidate => candidate.connectionId === connectionId));
          if (!authorization.authorized) refuse(authorization.errorCode, connectionId);
          const agent = await host.readAgentProviderRequirements?.(agentTargetKey);
          if (!agent) return refuse('provider_agent_runtime_unsupported', connectionId);
          const definition = source.definition;
          const model = readAccountProviderConnectionCatalogV1({ catalog: captured.catalog, connection, source: definition })
            .rows.find(candidate => candidate.descriptor.id === modelId);
          if (!model && !providerCatalogPermitsUnlistedModelIdV1({ manualModelPolicy: definition.catalog.manualModelPolicy,
            agentSupportsFreeformModelIds: agent.supportsFreeformModelIds })) refuse('provider_model_not_found', connectionId);
          const slots = readOwnRecordValue(settings.secretBindingsByConnectionId, connection.id);
          const endpoints = compatibilityEndpoints(connection, definition);
          const compatibility = resolveProviderBindingDeclarationCompatibilityV1({ agentTargetKey, agent, endpoints,
            model: model?.descriptor ?? { id: modelId, name: modelId }, credential: definition.credential,
            runtimeCredentialConfigured: definition.credential?.required === false
              && readSavedSecretSlotBindingIdAtScopeV1(slots, null, definition.credential.slotId) !== null,
            ...('compatibilityOverrides' in definition ? { compatibilityOverrides: definition.compatibilityOverrides } : {}),
          });
          output = { status: 'account_compatibility', compatibility: compatibility.result };
          break;
        }
        case 'providers.models.projection': {
          mutation = false;
          const agent = await host.readAgentProviderRequirements?.(request.input.agentTargetKey) ?? null;
          const { sourceConnectionId } = request.input;
          const observeSavedCatalogs = agent && readingInApp && request.input.observeSavedCatalogs;
          const observations = observeSavedCatalogs
            ? await Promise.all(settings.connections.filter(connection => !sourceConnectionId || connection.id === sourceConnectionId)
              .flatMap(connection => {
                const source = sourceFor(connection, definitions);
                return source && 'probes' in source.definition.catalog
                  ? [observeConnectionCatalog(connection, source, 'picker').catch((error): DaemonProviderProbeResponseV1 => {
                    const typed = ProviderErrorV1Schema.safeParse(error);
                    if (!typed.success) throw error;
                    return { status: 'error', error: typed.data };
                  }).then(result => ({ connectionId: connection.id, result }))] : [];
              })) : [];
          const observedCatalogs = new Map(observations.flatMap(({ connectionId, result }) =>
            result.status === 'success' ? [[connectionId, catalogProbeState(result)] as const] : []));
          const refreshFailures = observations.flatMap(({ connectionId, result }) =>
            result.status === 'error' ? [{ connectionId, error: result.error }] : []);
          const projection = projectAccountProviderModelsV1({ catalog: captured.catalog, definitions, agent, request: request.input,
            ...(observeSavedCatalogs ? { observedCatalogs } : {}),
            ...(notAsked ? { machine: { machineId: notAsked.machineId, readError: (connection: ProviderConnectionV1) => {
              const source = sourceFor(connection, definitions);
              const { error } = readMachineGrantState(settings, connection, source, notAsked);
              const credential = source?.definition.credential;
              return error ?? (credential?.required && resolveSavedSecretSlotBindingIdV1(readOwnRecordValue(settings.secretBindingsByConnectionId, connection.id),
                notAsked.machineId, credential.slotId) === null
                ? createProviderErrorV1('provider_secret_missing', { connectionId: connection.id, machineId: notAsked.machineId }) : null);
            } } } : {}) });
          output = projection.status === 'success' && refreshFailures.length > 0 ? { ...projection, refreshFailures } : projection;
          break;
        }
        case 'providers.connections.create_contribution':
        case 'providers.connections.create_custom': {
          const input = request.input;
          const managedCreate = input.action === 'createContribution' && input.deployment?.kind === 'managedLocal';
          if (input.action === 'createContribution' && !managedCreate && (input.gatewayPlacement != null || input.roleModels != null)) {
            refuse('provider_connection_invalid', input.connectionId);
          }
          let retained: ProviderConnectionV1 | undefined;
          if (managedCreate && input.action === 'createContribution') {
            // Creation is atomic. Only the exact managed identity can rejoin a
            // retry; a same-name external connection is an independent source.
            if (input.savedSecretId !== null || input.authoringReview) refuse('provider_connection_invalid', input.connectionId);
            const matchesSource = (connection: ProviderConnectionV1) => connection.source.kind === 'contribution'
              && areProviderContributionKeysEqualV1(connection.source.contributionKey, input.contributionKey)
              && connection.displayName === input.displayName;
            const exact = settings.connections.find(connection => connection.id === input.connectionId);
            if (exact) {
              const sameSlots = exact.deployment.kind === 'managedLocal' && matchesSource(exact)
                && JSON.stringify(canonicalizeFingerprintValue(exact.purposeBindingDefaults ?? {}))
                  === JSON.stringify(canonicalizeFingerprintValue(input.deployment?.kind === 'managedLocal' ? input.deployment.purposeBindingDefaults : {}))
                && JSON.stringify(canonicalizeFingerprintValue(exact.gatewayPlacement ?? null))
                  === JSON.stringify(canonicalizeFingerprintValue(input.gatewayPlacement ?? null))
                && JSON.stringify(canonicalizeFingerprintValue(exact.roleModels ?? null))
                  === JSON.stringify(canonicalizeFingerprintValue(input.roleModels ?? null));
              if (!sameSlots) refuse('provider_connection_changed', exact.id);
              retained = exact;
            }
          }
          const prepared = retained ? { settings, connection: retained, created: false } : input.action === 'createContribution'
            ? prepareProviderConnectionCreationV1({ settings, connectionId: input.connectionId, savedSecretId: input.savedSecretId, now,
                source: { kind: 'contribution', contributionKey: input.contributionKey, displayName: input.displayName,
                  definition: (definitions.find(row => areProviderContributionKeysEqualV1(row.contributionKey, input.contributionKey)) ?? refuse('provider_contribution_unavailable')).definition },
                ...(input.authoringReview?.endpointOverrides ? { endpointOverrides: { values: input.authoringReview.endpointOverrides } } : {}) })
            : prepareProviderConnectionCreationV1({ settings, connectionId: input.connectionId, savedSecretId: input.savedSecretId, now,
                source: { kind: 'custom', template: input.template }, manualModels: input.manualModels });
          settings = prepared.settings;
          let { connection } = prepared;
          const { created } = prepared;
          if (managedCreate && !created && !retained) refuse('provider_connection_changed', connection.id);
          if (!created && !managedCreate) {
            mutation = false;
            output = { status: 'success', action: input.action, connection: describeAccountProviderConnectionV1(settings, connection, definitions), created };
            break;
          }
          if (input.action === 'createContribution' && input.authoringReview) {
            const fingerprint = createProviderFingerprintV1('authoring-review', { connectionId: connection.id,
              contributionKey: input.contributionKey, revision: connection.revision, security: securityFingerprint(connection, requireSource(connection)) });
            if (input.authoringReview.fingerprint !== fingerprint || input.authoringReview.revision !== connection.revision) refuse('provider_authorization_changed', connection.id);
          }
          if (managedCreate && input.action === 'createContribution' && connection.deployment.kind !== 'managedLocal') {
            connection = updateConnection({ action: 'update', connectionId: connection.id,
              expectedRevision: connection.revision, deployment: input.deployment,
              ...(input.gatewayPlacement !== undefined ? { gatewayPlacement: input.gatewayPlacement } : {}),
              ...(input.roleModels !== undefined ? { roleModels: input.roleModels } : {}) }, input.enable);
          } else if (managedCreate && input.enable) {
            validateManagedPurposeBindings(connection, requireSource(connection), true);
          }
          if (input.enable) enable(connection, true);
          output = { status: 'success', action: input.action, connection: describeAccountProviderConnectionV1(settings, connection, definitions), created };
          break;
        }
        case 'providers.connections.update': {
          const connection = updateConnection(request.input);
          output = { status: 'success', action: request.input.action, connection: describeAccountProviderConnectionV1(settings, connection, definitions) }; break;
        }
        case 'providers.connections.endpoint.set': {
          const input = request.input; const previous = find(input.connectionId);
          const source = requireSource(previous);
          const template = source.definition.endpointTemplates.find(endpoint => endpoint.id === input.endpointTemplateId);
          if (!template) refuse('provider_connection_invalid', previous.id);
          const approved = context.approvedActionReplay?.approvedProviderAddress;
          if (!approvedAddressChangeStandsV1(approved, resolveEffectiveProviderEndpointV1({ connection: previous, template }).baseUrl, input)) {
            requireRevision(previous, input.expectedRevision);
          }
          const overrides = patchProviderEndpointOverrideV1(previous.endpointOverrides, input);
          if (JSON.stringify(overrides) === JSON.stringify(previous.endpointOverrides ?? [])) {
            mutation = false;
            output = { status: 'success', action: input.action, connection: describeAccountProviderConnectionV1(settings, previous, definitions) };
            break;
          }
          const connection = ProviderConnectionV1Schema.parse({ ...previous, endpointOverrides: overrides, revision: previous.revision + 1, updatedAt: now });
          const { baseUrl } = resolveEffectiveProviderEndpointV1({ connection, template });
          if (approved && approved.to !== baseUrl) refuse('provider_connection_changed', connection.id);
          replace(connection); keepOnAfterOwnChange(previous, source, settings, connection);
          output = { status: 'success', action: input.action, connection: describeAccountProviderConnectionV1(settings, connection, definitions) }; break;
        }
        case 'providers.connections.duplicate': {
          const input = request.input; const previous = find(input.connectionId); const source = requireSource(previous);
          const template = input.mode === 'asCustom' ? createProviderCustomCopyTemplateV1({
            connection: previous, definition: source.definition, displayName: input.displayName,
          }) : null;
          const connection = ProviderConnectionV1Schema.parse({ ...previous, id: input.newConnectionId, role: 'named', displayName: input.displayName,
            displayNameMode: 'custom', revision: 0, createdAt: now, updatedAt: now,
            ...(template ? { source: { kind: 'custom', template }, deployment: { kind: 'external' }, purposeBindingDefaults: undefined,
              gatewayPlacement: undefined, roleModels: undefined, endpointOverrides: undefined, endpointOverridesByMachineId: undefined } : {}) });
          settings = addProviderConnectionV1(settings, connection);
          const manual = readOwnRecordValue(settings.manualModelsByConnectionId, previous.id);
          if (manual) settings = { ...settings, manualModelsByConnectionId: { ...settings.manualModelsByConnectionId, [connection.id]: manual } };
          const visibility = readOwnRecordValue(settings.modelPickerVisibilityByConnectionId, previous.id);
          if (visibility !== undefined) settings = setProviderModelPickerVisibilityV1(settings, { connectionId: connection.id, shown: visibility });
          output = { status: 'success', action: input.action, connection: describeAccountProviderConnectionV1(settings, connection, definitions) }; break;
        }
        case 'providers.connections.delete': {
          find(request.input.connectionId); settings = deleteProviderConnectionV1(settings, request.input.connectionId, now);
          output = { status: 'success', action: request.input.action, deletedConnectionId: request.input.connectionId }; break;
        }
        case 'providers.connections.enabled.set': {
          const input = request.input; const connection = find(input.connectionId);
          if (input.scope === 'machine') {
            const machineId = input.machineId ?? refuse('provider_connection_invalid', connection.id);
            const removed = removeProviderMachineGrantV1(settings, connection.id, machineId);
            if (!input.enabled && removed === settings && accountConsentCoversMachine(connection, sourceFor(connection, definitions),
              settings.accountGrants.find(grant => grant.connectionId === connection.id), machineId)) {
              throw createProviderErrorV1('provider_account_scope_required', { connectionId: connection.id, machineId });
            }
            const source = notAsked ? requireSource(connection) : null;
            if (notAsked && connection.deployment.kind === 'managedLocal') throw readMachineGrantState(settings, connection, source, notAsked).error;
            if (source && !accountEndpoints(connection, source, machineId).some(endpoint => endpoint.ready)) {
              refuse('provider_connection_invalid', connection.id);
            }
            const grant = source ? machineGrantFor(connection, source, machineId, now) : machineGrant && 'cause' in machineGrant ? undefined : machineGrant;
            if (grant && (grant.connectionId !== connection.id || grant.machineId !== machineId)) refuse('provider_connection_invalid', connection.id);
            const next = grant ? { ...removed, machineGrants: [...removed.machineGrants, grant] } : removed;
            mutation = next !== settings;
            settings = next;
          } else {
            enable(connection, input.enabled);
            if (!input.enabled && input.scope === 'connection') settings = { ...settings, machineGrants: settings.machineGrants.filter(grant => grant.connectionId !== connection.id) };
          }
          output = { status: 'success', action: input.action, connection: describeAccountProviderConnectionV1(settings, connection, definitions, { notAsked }) }; break;
        }
        case 'providers.connections.secrets.bind': {
          const input = request.input; const connection = find(input.connectionId);
          if (input.savedSecretId !== null) {
            if (connection.deployment.kind === 'managedLocal') refuse('provider_connection_invalid', connection.id);
            if (!isProviderConnectionCredentialSlotDeclaredV1(requireSource(connection).definition, input.credentialSlotId)) {
              refuse('provider_credential_transport_unavailable', connection.id);
            }
          }
          settings = bindProviderConnectionSecretV1({ settings, connectionId: connection.id, slotId: input.credentialSlotId, savedSecretId: input.savedSecretId });
          output = { status: 'success', action: input.action, connection: describeAccountProviderConnectionV1(settings, connection, definitions) }; break;
        }
        case 'providers.models.manual.add':
        case 'providers.models.manual.remove': {
          const input = request.input; const connection = find(input.connectionId); requireRevision(connection, input.expectedConnectionRevision);
          if (requireSource(connection).definition.catalog.manualModelPolicy !== 'allowed') refuse('provider_connection_invalid', connection.id);
          settings = input.action === 'manualAdd' ? addOrUpdateProviderManualModelsV1(settings, { connectionId: connection.id, models: input.models, addedAt: now })
            : removeProviderManualModelV1(settings, { connectionId: connection.id, modelId: input.modelId });
          output = { status: 'success', action: input.action }; break;
        }
        case 'providers.models.source_visibility.set': {
          find(request.input.connectionId);
          settings = setProviderModelPickerVisibilityV1(settings, request.input); output = { status: 'updated' }; break;
        }
        case 'providers.models.visibility.set': {
          if (request.input.ref.providerConnectionId !== null) find(request.input.ref.providerConnectionId);
          settings = setProviderModelVisibilityV1(settings, request.input); output = { status: 'success', action: request.input.action }; break;
        }
        case 'providers.models.visibility.reset': {
          if (request.input.scope.kind === 'connection') find(request.input.scope.connectionId);
          settings = resetProviderModelVisibilityV1(settings, request.input); output = { status: 'success', action: request.input.action }; break;
        }
        case 'providers.models.visibility.bulk': {
          for (const change of request.input.changes) {
            if (change.ref.providerConnectionId !== null) find(change.ref.providerConnectionId);
            settings = setProviderModelVisibilityV1(settings, change);
          }
          output = { status: 'success', action: request.input.action }; break;
        }
        default: return { ok: false, errorCode: 'provider_account_action_unavailable', error: 'provider_account_action_unavailable' };
      }
      // Parse before outward writes: invalid semantic output must never accompany a committed mutation.
      const parsed = PROVIDER_ACTION_OUTPUT_SCHEMAS_V1[request.actionId].parse(output);
      if (!mutation) { host.assertCurrent(); return { ok: true, result: parsed }; }
      context.signal?.throwIfAborted(); host.assertCurrent();
      const catalog = splitProviderSettingsV1(settings).catalog;
      const receipt = captured.revision === 'absent'
        ? captured.sourceSettingsVersion !== undefined && await host.writeInitialCatalog?.({
            catalog, expectedRevision: 'absent', sourceSettingsVersion: captured.sourceSettingsVersion,
          })
        : await host.writeCatalog({ catalog, expectedRevision: captured.revision });
      if (!receipt) return { ok: false, errorCode: 'provider_catalog_unavailable', error: 'provider_catalog_unavailable' };
      if (receipt.status === 'conflict') {
        const connectionId = 'connectionId' in request.input ? request.input.connectionId
          : request.actionId === 'providers.models.visibility.set' ? request.input.ref.providerConnectionId ?? undefined
          : request.actionId === 'providers.models.visibility.reset' && request.input.scope.kind === 'connection'
            ? request.input.scope.connectionId : undefined;
        refuse('provider_connection_changed', connectionId);
      }
      if (receipt.status !== 'updated') return { ok: false, errorCode: `provider_catalog_${receipt.status}`, error: `provider_catalog_${receipt.status}`, details: receipt };
      // The save stands whatever becomes of the shares: one that stays behind says so where it is used.
      if (movedFingerprints.size && 'connectionId' in request.input) {
        await context.carryOwnTeamShares?.({ connectionId: request.input.connectionId!, fingerprints: movedFingerprints }).catch(() => undefined);
      }
      // A durable receipt survives Account retirement; projections are transport-owned best effort.
      return { ok: true, result: parsed };
    } catch (caught) {
      const failure = parseActionExecuteFailure(caught);
      if (failure) return failure;
      const error = ProviderErrorV1Schema.safeParse(caught);
      if (error.success) return failProviderActionV1(error.data);
      // A DOMException's numeric code is not a public code; the executor settles its cancellation.
      if (caught && typeof caught === 'object' && 'code' in caught && typeof caught.code === 'string') {
        const code = caught.code;
        if (['scope-retired', 'action_account_scope_changed', 'not_authenticated', 'server_scope_mismatch'].includes(code)) throw caught;
        const errorCode = code.startsWith('provider_catalog_') ? code : `provider_catalog_${code}`;
        return { ok: false, errorCode, error: errorCode, details: { status: code } };
      }
      if (caught instanceof TypeError || caught && typeof caught === 'object' && 'issues' in caught) {
        return failProviderActionV1(createProviderErrorV1('provider_connection_invalid'));
      }
      throw caught;
    }
  };
}
