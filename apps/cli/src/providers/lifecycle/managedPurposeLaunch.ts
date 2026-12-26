import type { ConnectedAccountSessionModelRefV2, SessionModelSelection } from '@happier-dev/protocol/providers/selection/v2';
import { join } from 'node:path';
import { buildQualifiedPluginContributionKey } from '@happier-dev/protocol/plugins/contribution-identity';
import { createProviderErrorV1, providerBindingIncompatibilityCodeV1, ProviderErrorV1Schema, type ProviderErrorV1 } from '@happier-dev/protocol/providers/errors';
import { projectActionFailureCauseV1, readUnexpectedActionErrorDiagnosticV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { AcpConfigOptionOverridesV1 } from '@happier-dev/protocol/sessions/metadata/metadataOverridesV1';
import { resolveProviderBindingCompatibilityFromSourceFactsV1 } from '@happier-dev/protocol/providers/binding-compatibility';
import type { ConnectedServiceBindingsV2, PluginExecutionScopeV1, SessionEnvOverlayV1 } from '@happier-dev/protocol';
import { withPickedModelAccount } from '@happier-dev/agents/session/state/metadataWriters';
import { qualifiedPurposeKey, type QualifiedConnectedAccountPurposeBindingV1 } from '@happier-dev/protocol/connect/connected-account-purpose-bindings';
import type { ManagedServiceRequest, ManagedServiceResponse } from '@happier-dev/plugin-sdk/managed-services';
import type { AgentSessionProviderBinding } from '@happier-dev/plugin-sdk/agents/runtime';
import type { PluginRuntimeRegistryLease } from '@/plugins/runtime/reload/controller';
import { activateAgentRuntimeContributionOnDemand } from '@/agent/runtime/registry/activationDemand';
import { scopeConnectedAccountPurposeBindingLease, type ConnectedAccountPurposeBindingOwner } from '@/daemon/connectedServices/purposeBindings/ConnectedAccountPurposeBindingOwner';
import { ConnectedAccountRequestAuthError, type ConnectedAccountRequestAuthService } from '@/daemon/connectedServices/requestAuth/ConnectedAccountRequestAuthService';
import { openConnectedAccountProviderTransport } from '@/providers/broker/connectedAccountTransport';
import { readBrokerExhaustedAccount, replayBrokerPoolRequest, type BrokerPoolRequestAttempt } from '@/providers/broker/replayBrokerPoolRequest';
import type { ProviderConnectionHttpTransport } from '@/providers/broker/providerConnectionHttpTransport';
import { bindBackgroundTaskGeneration, bindManagedBackgroundTaskBrokerRequest, type GenerateBackgroundTaskText } from '@/providers/broker/backgroundTaskRequest';
import { readProviderBrokerGenerationRouteV1 } from '@/providers/broker/requestPolicyV1';
import type { resolveProviderAddresses } from '@/providers/registry/dnsEvidence';
import { readLeasedAgentProviderBindingAdapter, prepareLeasedAgentProviderBinding, materializeLeasedAgentProviderBinding, readLeasedAgentProviderNativeHome } from '@/plugins/runtime/providerBindings/adapter';
import { resolveProviderContributionRegistryView } from '@/providers/registry/contributions';
import { ConnectedServiceSpawnNoEligibleMemberError } from '@/daemon/connectedServices/accountGroups/selection/ConnectedServiceSpawnNoEligibleMemberError';
import type { ConnectedServiceAuthGroupCandidateSelection } from '@/daemon/connectedServices/accountGroups/selection/selectConnectedServiceAuthGroupCandidate';
import { pickConnectedPoolAccount } from '@/daemon/connectedServices/accountGroups/selection/pickConnectedPoolAccount';
import { MODEL_NOT_IN_PROVIDER_LIST_CAUSE } from '@happier-dev/protocol/providers/refusalTextV1';
import { readConnectedAccountModelCatalog, readProviderConnectedAccountSessionBindings, type ResolveManagedProviderPurposeBindingIntentSelection } from '@/providers/modelManagement/connectedAccountCatalog';
import { resolveProviderManagedRuntimeFromContributionV1 } from '@happier-dev/protocol/providers/contributions';
import { resolveManagedProviderPurposeBindingSnapshot } from '@/providers/managed/resolvePurposeBindingSnapshot';
import { createManagedProviderExplicitStartCustody } from '@/providers/connections/publicManagedRuntimeStart';
import { acquireBrokerSourceOperation } from '@/providers/broker/brokerSourceOperationAcquisition';
import { startManagedProviderConsumerApplication, type ExposeManagedProviderConsumerEndpoint } from '@/providers/broker/managedProviderConsumerApplication';
import { resolveProviderBrokerLocalCredential } from '@/providers/broker/providerBrokerPrivateProtocol';
import { filterSuppressedConnectedServiceBindings } from '@/providers/spawn/authorize';
import { composeProviderBindingMaterialization, type ComposedProviderBindingMaterialization } from '@/providers/spawn/compose';
import type { ProviderModelDescriptorV1 } from '@happier-dev/protocol/models/descriptor';
import { createProviderLaunchResourceScope, type ProviderLaunchCleanup, type ProviderLaunchResourceScope } from './resourceScope';
import type { ProviderRuntimeModelProjectionReader } from '@/providers/spawn/runtimeCatalog';
import { createConnectedAccountModelObserver, projectManagedConnectedAccountModelCatalogs, type ObserveConnectedAccountModels, type ObserveConnectedAccountSourceModels } from '@/providers/modelManagement/connectedAccountModelObservation';
import { logger } from '@/ui/logger';

export type ManagedPurposeLaunchContext = Readonly<{
  lease: PluginRuntimeRegistryLease;
  happyHomeDir: string;
  readModelProjection?: ProviderRuntimeModelProjectionReader;
  accountAuthority?: import('@/plugins/runtime/providerBindings/runtimeTypes').ManagedProviderInvocationAccountAuthority | null;
  signal?: AbortSignal;
  resolveManagedPurposeBindingIntentSelection?: ResolveManagedProviderPurposeBindingIntentSelection;
  purposeBindings?: Pick<ConnectedAccountPurposeBindingOwner, 'activatePurposeBindings'>;
  connectedAccountRequestAuth?: Pick<ConnectedAccountRequestAuthService, 'lookupRequestAuth' | 'refreshAfterAuthFailure' | 'reportQuotaFailure'>;
  /** A Session given its accounts as grants has them only once it exists, so they are read when its Agent is prepared. */
  readSessionAccountPorts?: () => Pick<ManagedPurposeLaunchContext, 'purposeBindings' | 'connectedAccountRequestAuth' | 'accountAuthority'>;
  /** The picked model as its person's own device listed it. This Machine can't list that account's models. */
  suppliedModel?: ProviderModelDescriptorV1;
  restartCredentialAdmission?: Readonly<{
    operationId: string;
    /** Whether the Session's own person picked it. Another person's account runs, but isn't saved with the Session. */
    joinsSavedAccounts: boolean;
    binding: QualifiedConnectedAccountPurposeBindingV1;
    signal?: AbortSignal;
    requestAuth: Pick<ConnectedAccountRequestAuthService, 'validateRequestAuth'>;
  }>;
  providerConnectionHttpTransport?: ProviderConnectionHttpTransport;
  observeConnectedAccountSourceModels?: ObserveConnectedAccountSourceModels;
  resolveProviderAddresses?: typeof resolveProviderAddresses;
}>;

export type MaterializedManagedPurposeLaunch = Readonly<{
  ok: true;
  kind: 'managedPurpose';
  agentTargetKey: string;
  providerBinding: AgentSessionProviderBinding;
  memberNativeConfig?: ComposedProviderBindingMaterialization['memberNativeConfig'];
  isolatedNativeHome?: ComposedProviderBindingMaterialization['isolatedNativeHome'];
  environmentOverlay: SessionEnvOverlayV1;
  additionalRedactionValues: readonly string[];
  revalidateBeforeCommit(signal?: AbortSignal): Promise<Readonly<{ ok: true } | { ok: false; error: ProviderErrorV1 }>>;
  cleanup(): Promise<void>;
}>;

type BackgroundManagedPurposeLaunch = Readonly<{
  ok: true;
  generateBackgroundTaskText: GenerateBackgroundTaskText;
  cleanup: ProviderLaunchCleanup | null;
}>;
type ManagedPurposeScope = Extract<PluginExecutionScopeV1, { kind: 'session' | 'execution_run' }>;
type ManagedPurposeRefusal = Readonly<{ ok: false; error: ProviderErrorV1 }>;
export type ManagedPurposeLaunchRefusal = ManagedPurposeRefusal & Readonly<{
  poolRefusal?: ConnectedServiceSpawnNoEligibleMemberError;
}>;

export type PreparedManagedPurposeLaunch = Readonly<{
  ok: true;
  kind: 'managedPurpose';
  agentTargetKey: string;
  selection: ConnectedAccountSessionModelRefV2;
  connectedAccountBinding: import('@happier-dev/protocol/connect/connectedAccountPurposeBindings').QualifiedConnectedAccountPurposeBindingV1;
  model: AgentSessionProviderBinding['model'];
  connectedServices: ConnectedServiceBindingsV2;
  /** When a restart added its account to them. */
  connectedServicesUpdatedAt?: number;
  /** Agent-side selection after the Provider takes custody of its source binding. */
  agentConnectedServices: ConnectedServiceBindingsV2 | null;
  materialize(
    scope: ManagedPurposeScope,
    exposeEndpoint?: ExposeManagedProviderConsumerEndpoint,
    isolatedNativeHomeSourceRoot?: string | null,
  ): Promise<MaterializedManagedPurposeLaunch | ManagedPurposeRefusal>;
  backgroundTaskRoute: ReturnType<typeof readProviderBrokerGenerationRouteV1>;
  prepareBackgroundTask(scope: ManagedPurposeScope, configOptions?: AcpConfigOptionOverridesV1): Promise<BackgroundManagedPurposeLaunch | ManagedPurposeRefusal>;
}>;

function readPoolUsageLimit(
  service: QualifiedConnectedAccountPurposeBindingV1['purpose']['consumer'],
  selection: ConnectedServiceAuthGroupCandidateSelection,
): ConnectedServiceSpawnNoEligibleMemberError | undefined {
  const refusal = new ConnectedServiceSpawnNoEligibleMemberError(selection.excluded,
    buildQualifiedPluginContributionKey(service), selection.nextQuotaRetry?.retryAtMs ?? null);
  return refusal.failureCause?.code === 'usage_limit' ? refusal : undefined;
}

/** Admits the selected Provider source through the shared catalog, purpose and broker custody. */
export async function prepareManagedPurposeLaunch(input: ManagedPurposeLaunchContext & Readonly<{
  agentId: string;
  featureEnabled: import('./prepareLaunch').PrepareProviderLaunchInput['featureEnabled'];
  machineId?: string;
  selection?: SessionModelSelection;
  resolveSelectionTarget(): Readonly<{ agentTargetKey: string; selection: SessionModelSelection }> | null;
  connectedServices: ConnectedServiceBindingsV2 | null;
}>): Promise<PreparedManagedPurposeLaunch | ManagedPurposeLaunchRefusal | null> {
  const requested = input.selection;
  if (requested?.v !== 2 || requested.ref.source !== 'connected_account') return null;
  const connectedRef = requested.ref;
  const refuse = (code: Parameters<typeof createProviderErrorV1>[0], cause?: unknown) => ({ ok: false as const,
    error: createProviderErrorV1(code, input.machineId ? { machineId: input.machineId } : {}, cause) });
  if ((typeof input.featureEnabled === 'function' ? await input.featureEnabled() : input.featureEnabled) !== true) return refuse('provider_feature_disabled');
  const selectedTarget = input.resolveSelectionTarget();
  if (!selectedTarget) return refuse('provider_incompatible_with_agent');
  const { agentTargetKey } = selectedTarget;
  const resolveSelection = input.resolveManagedPurposeBindingIntentSelection;
  if (!input.machineId || !resolveSelection) return refuse('provider_endpoint_unavailable');
  const machineId = input.machineId;
  const signal = input.signal ?? new AbortController().signal;
  const registry = resolveProviderContributionRegistryView(input.lease.registry.contributes, undefined);
  const restart = input.restartCredentialAdmission;
  const exactProvider = restart && registry.providersByContributionKey.get(buildQualifiedPluginContributionKey(connectedRef.purpose.consumer));
  const candidates = restart
    ? exactProvider && qualifiedPurposeKey(restart.binding.purpose) === qualifiedPurposeKey(connectedRef.purpose)
      ? [{ provider: exactProvider, binding: restart.binding }] : []
    : readProviderConnectedAccountSessionBindings({ registry, connectedServices: input.connectedServices, purpose: connectedRef.purpose });
  if (!candidates.length) return refuse('provider_authorization_changed');
  await activateAgentRuntimeContributionOnDemand(input.lease.registry, input.agentId);
  const adapter = readLeasedAgentProviderBindingAdapter(input);
  if (!adapter) return refuse('provider_incompatible_with_agent');
  const { suppliedModel } = input;
  const observeModels: ObserveConnectedAccountModels | undefined = suppliedModel
    ? async ({ source }) => source.family.catalogObservation ? { source: 'dynamic', models: [suppliedModel], stale: false } : null
    : input.observeConnectedAccountSourceModels
    ? createConnectedAccountModelObserver({ registry, observe: input.observeConnectedAccountSourceModels,
      resolveContributedCatalogParsers: async identity => {
        const acquired = await input.lease.registry.acquireProviderCatalogParsers?.(identity);
        return acquired ? { pluginId: identity.pluginId, parsersByFormat: acquired.parsersByFormat } : null;
      } })
    : undefined;
  const admitted = [];
  // The model is known to be missing only when every usable source has a list and none names it.
  let everySourceListed: boolean | undefined;
  let modelListed = false;
  let catalogError: ProviderErrorV1 | undefined;
  let poolRefusal: ConnectedServiceSpawnNoEligibleMemberError | undefined;
  for (const candidate of candidates) {
    const { provider, binding } = candidate;
    if (binding.target.kind !== 'account' && binding.target.kind !== 'group') return refuse('provider_authorization_changed');
    const modelId = connectedRef.modelId;
    const target = binding.target;
    const pickPoolAccount = target.kind === 'group' ? pickConnectedPoolAccount({
      modelId,
      recoverIdleQuota: true,
      onPoolExhausted: selection => {
        const refusal = readPoolUsageLimit(target.service, selection);
        if (refusal && (!poolRefusal || (refusal.retryAtMs ?? Infinity) < (poolRefusal.retryAtMs ?? Infinity))) poolRefusal = refusal;
      },
    }) : undefined;
    const catalog = await readConnectedAccountModelCatalog({ registry, provider, purpose: binding.purpose.purpose,
      endpointTemplateId: connectedRef.endpointTemplateId,
      request: { machineId, agentTargetKey, connectedAccountTarget: binding.target, mode: 'management',
        includeDirectMaterialization: true, sourceCatalog: true },
      resolveSelection, readModelProjection: input.readModelProjection,
      ...(pickPoolAccount ? { pickPoolAccount, poolModel: { modelId } } : {}),
      observeModels: provider.definition.managedRuntime && !suppliedModel ? undefined : observeModels, signal });
    if (catalog.error) { catalogError ??= catalog.error; continue; }
    for (const group of catalog.groups) {
      const { selection } = group.source;
      if (selection === null) continue;
      const row = group.rows.find(row => row.descriptor.id === modelId || row.descriptor.aliases?.includes(modelId));
      if (row) modelListed = true;
      if (!adapter.support.acceptsProtocols.includes(group.application.protocol)) continue;
      everySourceListed = everySourceListed !== false
        && (group.catalogObserved === true || group.source.family.staticModels !== undefined);
      if (!row?.sourceFacts) continue;
      const brokerCredential = resolveProviderBrokerLocalCredential(group.application.protocol, adapter.support);
      if (!brokerCredential.ok) { catalogError ??= refuse(brokerCredential.error.code).error; continue; }
      const { credential } = brokerCredential;
      const transport = credential.transports[0];
      const compatibility = resolveProviderBindingCompatibilityFromSourceFactsV1({
        agentTargetKey: agentTargetKey, agent: adapter.support, adapterVersion: adapter.adapter.adapterVersion,
        endpoints: [row.sourceFacts.endpoint], credential,
        compatibilityOverrides: row.sourceFacts.compatibilityOverrides, model: row.descriptor });
      if (compatibility.result.status === 'incompatible') {
        const code = providerBindingIncompatibilityCodeV1(compatibility.result);
        if (code !== 'provider_incompatible_with_agent') catalogError ??= refuse(code).error;
        continue;
      }
      admitted.push({ candidate, provider, group, row, selection, catalog, transport, compatibility });
    }
  }
  const chosen = admitted[0];
  if (!chosen && poolRefusal) return { ...refuse('provider_endpoint_rate_limited'), poolRefusal };
  if (!chosen) return catalogError ? { ok: false, error: catalogError }
    : { ok: false, error: createProviderErrorV1('provider_model_not_found', { machineId,
        ...(everySourceListed && !modelListed ? { failureCause: MODEL_NOT_IN_PROVIDER_LIST_CAUSE } : {}) }) };
  const { candidate, provider, group, row, selection, catalog, transport, compatibility } = chosen;
  const { binding } = selection;
  if (input.restartCredentialAdmission) {
    const { purposeBindings } = input;
    if (!purposeBindings) return refuse('provider_endpoint_unavailable');
    const purpose = candidate.binding.purpose;
    const use = group.source.requestAuthUses.find(use => use.purpose === purpose.purpose);
    if (!use) return refuse('provider_authorization_changed');
    const { operationId, requestAuth } = input.restartCredentialAdmission;
    const admissionSignal = input.restartCredentialAdmission.signal ?? signal;
    // The remaining Session still belongs to the incumbent. Validate the incoming
    // exact source as a finite requester operation before publishing a broker.
    const credentialLease = purposeBindings.activatePurposeBindings({
      subject: { kind: 'managed_provider_operation', operationId, pluginId: provider.identity.pluginId,
        providerLocalId: provider.identity.localId, isCurrent: () => !admissionSignal.aborted },
      purposes: [purpose], bindings: [binding],
      bindingSelections: [selection],
    });
    try {
      const subject = scopeConnectedAccountPurposeBindingLease({ lease: credentialLease,
        subjectId: credentialLease.subjectId, uses: [{ purpose, materialization: use.materialization }],
        registerRedaction: () => undefined });
      await requestAuth.validateRequestAuth({ subject, purpose, signal: admissionSignal });
    } catch (error) {
      admissionSignal.throwIfAborted();
      if (!(error instanceof ConnectedAccountRequestAuthError)) throw error;
      return refuse('provider_authorization_changed', { failureCause: projectActionFailureCauseV1(
        error, 'providers.restart_credential_admission', { allowUnknownErrorCode: true }) });
    } finally { credentialLease.dispose(); }
  }
  const joinedAccountAt = restart?.joinsSavedAccounts ? requested.updatedAt : undefined;
  const connectedServices = joinedAccountAt !== undefined ? withPickedModelAccount(input.connectedServices, candidate.binding)
    : input.connectedServices ?? { v: 2 as const, bindingsByServiceId: {} };
  const agentConnectedServices = filterSuppressedConnectedServiceBindings({
    bindings: connectedServices,
    suppressConnectedServiceIds: [buildQualifiedPluginContributionKey(group.source.family.service)],
  }).bindings;
  const selectedModelRef = { ...connectedRef, agentTargetKey, modelId: row.descriptor.id };
  type Source = NonNullable<Awaited<ReturnType<ProviderConnectionHttpTransport['open']>>>;
  const withSource = async <T>(scope: ManagedPurposeScope,
    prepare: (source: Source, endpointUrl: string, resources: ProviderLaunchResourceScope) => T | Promise<T>,
  ): Promise<T | ManagedPurposeRefusal> => {
    const { purpose } = binding;
    const resources = createProviderLaunchResourceScope();
    try {
      const { purposeBindings: accountBindings, connectedAccountRequestAuth, accountAuthority } = input.readSessionAccountPorts?.() ?? input;
      const { target } = binding;
      const runtimeSelections = target.kind === 'group' ? [{ ...selection,
        pickPoolAccount: pickConnectedPoolAccount({ modelId: row.descriptor.id,
          onPoolExhausted: current => {
            const refusal = readPoolUsageLimit(target.service, current);
            if (refusal) throw refusal;
          },
        }),
      }] : undefined;
      const managedRuntime = provider.definition.managedRuntime;
      let source: Source;
      const carrierEndpointTemplateId = group.application.endpointTemplateId;
      if (managedRuntime) {
        const custody = createManagedProviderExplicitStartCustody({ machineId, happyHomeDir: input.happyHomeDir,
          runtimeRegistryLease: input.lease, accountAuthority });
        const runtime = resolveProviderManagedRuntimeFromContributionV1({ implementationIdentity: provider.identity,
          definition: { ...provider.definition, managedRuntime }, connectedAccountDeclarations: provider.connectedAccountDeclarations });
        const purposeBindings = await resolveManagedProviderPurposeBindingSnapshot({ implementationIdentity: provider.identity,
          connectedAccounts: [group.source.family], purposeBindingIntents: { v: 1, bindings: [binding] },
          resolveBindingIntent: async () => binding, signal });
        // A retained own-account source claim spans model changes in this Session.
        // Publish the endpoints backed by that purpose when the claim is first opened.
        const endpointTemplateIds = binding.target.kind === 'account'
          ? runtime.endpointTemplateIds.filter(id => id === carrierEndpointTemplateId || group.source.family.endpointTemplateIds?.includes(id))
          : undefined;
        const acquired = await acquireBrokerSourceOperation({ custody, identity: provider.identity,
          contributionKey: buildQualifiedPluginContributionKey(provider.identity), endpointTemplateId: carrierEndpointTemplateId,
          ...(endpointTemplateIds ? { endpointTemplateIds } : {}),
          operationClaim: { kind: 'providerBroker', operation: scope }, purposeBindings, bindingSelections: runtimeSelections,
          modelCatalogs: projectManagedConnectedAccountModelCatalogs([
            { purpose, sourceRevision: group.sourceRevision, catalogObserved: group.catalogObserved, rows: group.rows },
          ]),
          sourceEnvelopeTransport: runtime.sourceEnvelopeTransport,
          isSourceCurrent: async currentSignal => !currentSignal.aborted && await catalog.isCurrent(),
          callerSignal: signal, rejoinsEndedGateway: true });
        if (!acquired) return refuse('provider_endpoint_unavailable');
        if ('unavailable' in acquired) return refuse('provider_endpoint_unavailable', acquired.failureCause ? acquired : undefined);
        source = { ...acquired.projection, retire: acquired.retire };
      } else {
        const { endpoint, requestAuthUses, family } = group.source;
        if (!connectedAccountRequestAuth || !accountBindings || !endpoint.baseUrl) return refuse('provider_endpoint_unavailable');
        const use = requestAuthUses.find(use => use.purpose === family.purpose);
        if (!use) return refuse('provider_authorization_changed');
        const lease = accountBindings.activatePurposeBindings({
          subject: { kind: 'operation', operationId: scope.kind === 'session' ? scope.sessionId : scope.executionRunId,
            consumer: provider.identity, ...(scope.kind === 'session' ? { sessionId: scope.sessionId } : {}),
            isCurrent: () => !signal.aborted },
          purposes: [purpose], bindings: [binding], bindingSelections: runtimeSelections,
        });
        resources.register(() => lease.dispose());
        const opened = await openConnectedAccountProviderTransport({
          endpoint, purpose, materialization: use.materialization, bindingLease: lease,
          replayOwnedPoolRefusals: target.kind === 'group',
          ...(scope.kind === 'session' ? { parentSessionId: scope.sessionId } : {}),
          requestAuth: connectedAccountRequestAuth, signal,
          isCurrent: async currentSignal => !currentSignal?.aborted && await catalog.isCurrent(),
          resolveAddresses: input.resolveProviderAddresses, transport: input.providerConnectionHttpTransport,
        });
        if (!opened) return refuse('provider_endpoint_unavailable');
        source = opened;
      }
      resources.register(source.retire);
      resources.register(source.cleanup);
      const endpointUrl = source.access.endpointUrl(carrierEndpointTemplateId);
      if (!endpointUrl) return refuse('provider_endpoint_unavailable');
      return await prepare(source, endpointUrl, resources);
    } catch (error) {
      const typed = ProviderErrorV1Schema.safeParse(error);
      return typed.success ? { ok: false, error: typed.data } : refuse('provider_materialization_failed', error);
    } finally {
      try {
        await resources.release();
      } catch (error) {
        const { errorClass, errorCode } = readUnexpectedActionErrorDiagnosticV1(error);
        try {
          logger.warnLocalFile('[Provider] Managed purpose launch rollback failed', { errorClass, errorCode });
        } catch {
          // The materialization result survives a failure to write its diagnostics.
        }
      }
    }
  };
  const readPoolResetAtMs = async (
    target: Extract<typeof candidate.binding.target, { kind: 'group' }>,
    requestSignal: AbortSignal,
  ): Promise<number | null> => {
    let resetAtMs: number | null = null;
    await resolveSelection({
      purpose: candidate.binding.purpose, target, serviceRefs: [target.service], signal: requestSignal,
      pickPoolAccount: pickConnectedPoolAccount({ modelId: row.descriptor.id,
        onPoolExhausted: current => { resetAtMs = readPoolUsageLimit(target.service, current)?.retryAtMs ?? null; },
      }),
    }).catch(() => {
      // If the pool can't be observed, the existing request-auth path still decides.
      requestSignal.throwIfAborted();
    });
    return resetAtMs;
  };
  const requestSource = async (source: Source, request: ManagedServiceRequest): Promise<ManagedServiceResponse> => {
    const { target } = candidate.binding;
    if (target.kind !== 'group' || !provider.definition.managedRuntime) return source.access.request(request);
    const send = async (): Promise<BrokerPoolRequestAttempt<ManagedServiceResponse>> => {
      const result = await source.access.request(request);
      const memberKey = readBrokerExhaustedAccount(result);
      return { result, ...(memberKey ? { refusal: { memberKey, discard: async () => { await result.body?.cancel(); } } } : {}) };
    };
    return replayBrokerPoolRequest(await send(), async refused => {
      const current = await resolveSelection({
        purpose: candidate.binding.purpose, target, serviceRefs: [target.service], signal: request.signal ?? signal,
        pickPoolAccount: selection.pickPoolAccount,
      }).catch(() => {
        (request.signal ?? signal).throwIfAborted();
        return null;
      });
      return current && !refused.has(current.resolved.account.accountId) ? send() : null;
    }, request.signal);
  };
  const route = readProviderBrokerGenerationRouteV1(group.application.protocol);
  return { ok: true, kind: 'managedPurpose', agentTargetKey, selection: selectedModelRef, backgroundTaskRoute: route,
    model: row.descriptor, connectedAccountBinding: candidate.binding, connectedServices, agentConnectedServices,
    ...(joinedAccountAt !== undefined ? { connectedServicesUpdatedAt: joinedAccountAt } : {}),
    async prepareBackgroundTask(scope, configOptions) {
      if (!route) return refuse('provider_incompatible_with_agent');
      return await withSource<BackgroundManagedPurposeLaunch>(scope, (source, endpointUrl, resources) => {
        const request = bindManagedBackgroundTaskBrokerRequest({ endpointUrl, signal, request: request => requestSource(source, request) });
        const generateBackgroundTaskText = bindBackgroundTaskGeneration({ route, request, modelId: row.descriptor.id,
          imageInput: row.descriptor.capabilities?.imageInput, thinkingControl: row.descriptor.thinkingControl, configOptions });
        return { ok: true, generateBackgroundTaskText, cleanup: resources.transfer() };
      });
    },
    materialize: (scope, exposeEndpoint, isolatedNativeHomeSourceRoot) => withSource<MaterializedManagedPurposeLaunch>(scope, async (source, endpointUrl, resources) => {
      const consumer = await startManagedProviderConsumerApplication({ signal, endpointUrl, credentialTransport: transport, exposeEndpoint,
        request: async request => {
          let resetAtMs: number | null;
          try {
            const response = await requestSource(source, request);
            const { target } = candidate.binding;
            if (target.kind !== 'group' || !readBrokerExhaustedAccount(response)) return { ok: true, response };
            resetAtMs = await readPoolResetAtMs(target, request.signal);
            if (resetAtMs === null) return { ok: true, response };
            await response.body?.cancel().catch(() => undefined);
          } catch (error) {
            if (!(error instanceof ConnectedServiceSpawnNoEligibleMemberError)) throw error;
            resetAtMs = error.retryAtMs;
          }
          const reset = resetAtMs === null ? null : new Date(resetAtMs);
          // Claude can retain only the error text. Its native usage-limit parser recognizes the pipe timestamp.
          const limit = route?.kind === 'anthropic_messages' && resetAtMs !== null
            ? `Connected account pool usage limit reached | ${resetAtMs}.`
            : 'Connected account pool usage limit reached.';
          const body = JSON.stringify({ type: 'error', error: {
            type: 'rate_limit_error', code: 'usage_limit', limit_category: 'usage_limit', reset_at_ms: resetAtMs,
            message: reset ? `${limit} Try again after ${reset.toISOString()}.` : limit,
          } });
          return { ok: true, response: {
            ok: false, status: 429, statusText: 'Too Many Requests',
            headers: { 'content-type': 'application/json', 'x-should-retry': 'false',
              ...(reset ? { 'retry-after': reset.toUTCString() } : {}) },
            body: new Response(body).body,
          } };
        } });
      resources.register(consumer.cleanup);
      const bindingKey = 'connected_account:' + JSON.stringify(candidate.binding.purpose);
      const prepared = prepareLeasedAgentProviderBinding({ ...input,
        input: { v: 1, agentTargetKey: agentTargetKey, bindingKey } });
      const materialization = await materializeLeasedAgentProviderBinding({ ...input, prepared,
        binding: { v: 1, agentTargetKey: agentTargetKey,
          selection: { bindingKey, model: row.descriptor }, contributionKey: buildQualifiedPluginContributionKey(provider.identity),
          endpoint: { endpointTemplateId: group.application.endpointTemplateId, normalizedUrl: consumer.endpointUrl,
            protocol: group.application.protocol, publicHeaders: {} }, runtimeCredentialTransport: transport,
          compatibilityFingerprint: compatibility.compatibilityFingerprint },
        credential: { kind: 'apiKey', transport, value: consumer.credential } });
      const composed = await composeProviderBindingMaterialization({ materialization,
        materializationBaseDir: join(input.happyHomeDir, 'providers', 'materialized'),
        nativeHome: readLeasedAgentProviderNativeHome(input),
        isolatedNativeHomeSourceRoot,
        sessionId: scope.kind === 'session' ? scope.sessionId : scope.executionRunId });
      resources.register(composed.takeCleanupOwnership() ?? (() => {}));
      const cleanup = resources.transfer() ?? (async () => {});
      return { ok: true, kind: 'managedPurpose', agentTargetKey: agentTargetKey,
        providerBinding: { source: { kind: 'connected_account', purpose: candidate.binding.purpose, account: selection.resolved.account },
          model: row.descriptor, upstream: { protocol: group.application.protocol, normalizedUrl: consumer.endpointUrl, credential: 'apiKey' },
          materialization: composed.launchMaterialization }, environmentOverlay: composed.providerEnvironmentOverlay,
        memberNativeConfig: composed.memberNativeConfig,
        isolatedNativeHome: composed.isolatedNativeHome,
        additionalRedactionValues: [consumer.credential, consumer.renderedCredential, ...composed.additionalRedactionValues],
        cleanup: async () => { await cleanup(); },
        revalidateBeforeCommit: async currentSignal => !currentSignal?.aborted && consumer.isCurrent()
          && source.isCurrent()
          ? { ok: true } : refuse('provider_authorization_changed') };
    }) };
}
