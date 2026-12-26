import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { AccountSettingsSchema, DEFAULT_PROVIDER_SETTINGS_V1, ProviderSettingsV1Schema, splitProviderSettingsV1, type ConnectedAccountPurposeDeclarationV1, type ProviderModelLoadDescriptorV1, type AgentProviderBindingMaterializationV1 } from '@happier-dev/protocol';
import { createRuntimeProviderSpawnAuthorizationAttempt } from '@/providers/spawn/authorize';
import { createProviderManagedRuntimeBindingFingerprintV1 } from '@happier-dev/protocol/providers/contributions';
import { writeCommittedLocalPathPluginFixture } from '@/plugins/store/state.testkit';
import { createLocalPathPluginDistributionIdentity, createPluginTrustRecord } from '@/plugins/store/install/trustIdentity';
import { loadInstalledPlugins } from '@/plugins/discovery/load/installed';
import { projectLoadedPluginContributes } from '@/plugins/projection/registry/fullProjection';
import { createMergedContributionRegistry } from '@/plugins/projection/registry/createResolvedContributionRegistry';
import { readCurrentCommittedPluginGenerations } from '@/plugins/store/registry/generationStore';
import { resolvePluginStorePaths } from '@/plugins/store/paths';
import { resolveExecutablePluginRuntimeRegistry } from '@/plugins/runtime/resolveExecutablePluginRuntimeRegistry';
import { createPluginReloadController, type PluginReloadController } from '@/plugins/runtime/reload/controller';
import { resolveProviderConnectionForMachine } from '@/providers/registry';
import { resolveAccountSettingsScopeKeyForToken } from '@/settings/accountSettings/accountSettingsScopeKey';
import type { ActiveAccountSettingsSnapshot } from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import { createSharedGatewayRegistryTestkit } from '@/plugins/runtime/sharedGatewayRegistry.testkit';
import { retireAdmittedPluginRuntimeRegistry } from '@/plugins/testkit/admittedRuntime';
import type { AgentProviderRequirementsV1 } from '@happier-dev/protocol/providers/compatibility/v1';

export const MANAGED_RUN_FIXTURE_NATIVE_HOME_ENV = 'RUN_AGENT_HOME';

/** Real committed plugin/Agent/Provider source. Only endpoint transport is
 * supplied by each test; no authorization, registry or materializer is mocked. */
export async function createManagedRunLaunchFixture(input: Readonly<{ directory?: string; happyHomeDir?: string; controller?: PluginReloadController; remote?: boolean; probeCatalog?: boolean; physicalGateway?: boolean; sourceEnvelopeTransport?: 'cpx-v1'; materializationUrl?: string; materializationFiles?: Extract<AgentProviderBindingMaterializationV1, { kind: 'configFile' }>['files']; signedOutAgentCli?: boolean;
  materializeInNativeHome?: true;
  reviewEngine?: boolean;
  workspaceWrites?: 'deny';
  engineWorkspaceWrites?: 'deny';
  agentIsolation?: Parameters<typeof createSharedGatewayRegistryTestkit>[0]['agentIsolation'];
  catalogModels?: Parameters<typeof createSharedGatewayRegistryTestkit>[0]['catalogModels'];
  connectedAccountModels?: Parameters<typeof createSharedGatewayRegistryTestkit>[0]['connectedAccountModels'];
  secondaryGatewayEndpoint?: true;
  gatewayAccountService?: Parameters<typeof createSharedGatewayRegistryTestkit>[0]['connectedAccountService'];
  observedAccountCatalog?: true;
  /** The Agent can open a stopped conversation again. */
  resumableConversation?: true;
  modelLoad?: ProviderModelLoadDescriptorV1;
  manualModelPolicy?: 'allowed' | 'catalog-only';
  supportsFreeformModelIds?: boolean;
  includeBundledDeclarations?: boolean;
  sessionSkills?: true | 'native_mcp';
  externalProvider?: boolean;
  credentiallessProvider?: boolean;
  requiredProbeCredential?: boolean;
  activateAgent?: boolean;
  sessionRunnerFactoryModule?: string;
  requireBoundUpstream?: true;
  holdResponseForInput?: string;
  upstreamUrl?: string;
  useSavedAccountToken?: boolean;
  readUpstreamAnswer?: boolean;
  experimental?: boolean;
  runtimeCredentialHeader?: Readonly<{ name: string; format: 'raw' | 'bearer' }>;
  agentProviderProtocol?: 'anthropic';
  acceptedCredentialFormats?: readonly ('raw' | 'bearer')[];
  connectedAccounts?: readonly ConnectedAccountPurposeDeclarationV1[];
  requiredCapabilities?: AgentProviderRequirementsV1['required'];
  supportsReasoningEffort?: boolean;
  reasoningEffortValues?: AgentProviderRequirementsV1['reasoningEffortValues'];
  resolveAccountTarget?: Parameters<typeof createSharedGatewayRegistryTestkit>[0]['resolveAccountTarget'] }> = {}) {
  const directory = input.directory ?? await mkdtemp(join(tmpdir(), 'happier-managed-run-'));
  const pluginId = 'acme.managed-run';
  const localAccountServices = [...new Set((input.connectedAccounts ?? []).flatMap(({ service }) =>
    typeof service === 'string' ? [service] : service.pluginId === pluginId ? [service.localId] : []))];
  const agentId = `${pluginId}/agent`;
  const agentTargetKey = `agent:${agentId}`;
  const gateway = input.physicalGateway ? createSharedGatewayRegistryTestkit({ directory,
    ...(input.agentIsolation ? { agentIsolation: input.agentIsolation } : {}),
    ...(input.includeBundledDeclarations ? { includeBundledDeclarations: true } : {}),
    ...(input.happyHomeDir ? { happyHomeDir: input.happyHomeDir } : {}),
    ...(input.catalogModels ? { catalogModels: input.catalogModels } : {}),
    ...(input.connectedAccountModels ? { connectedAccountModels: input.connectedAccountModels } : {}),
    ...(input.secondaryGatewayEndpoint ? { secondaryEndpoint: true } : {}),
    ...(input.gatewayAccountService ? { connectedAccountService: input.gatewayAccountService } : {}),
    ...(input.observedAccountCatalog ? { connectedAccountCatalogAgent: { pluginId, localId: 'agent' } } : {}),
    ...(input.sourceEnvelopeTransport ? { sourceEnvelopeTransport: input.sourceEnvelopeTransport } : {}),
    ...(input.requireBoundUpstream ? { requireBoundUpstream: true } : {}),
    ...(input.holdResponseForInput ? { holdResponseForInput: input.holdResponseForInput } : {}),
    ...(input.upstreamUrl ? { upstreamUrl: input.upstreamUrl } : {}),
    ...(input.useSavedAccountToken ? { useSavedAccountToken: true } : {}),
    ...(input.controller ? { controller: input.controller } : {}),
    ...(input.probeCatalog ? { catalog: { source: 'static+probe' as const, manualModelPolicy: input.manualModelPolicy ?? 'catalog-only',
      staticModels: [{ id: 'example', name: 'Example' }], sourceRegistryVersion: 'fixture-registry:v1',
      probes: [{ endpointTemplateId: 'api', path: '/v1/models', parser: 'openai-models' as const }] } } : {}),
    ...(input.credentiallessProvider ? {} : { credential: { kind: 'apiKey', required: false, slotId: 'apiKey', transports: [{ id: 'bearer',
      protocols: ['openai-responses'], uses: ['runtime'], destination: { kind: 'httpHeader', name: 'authorization', format: 'bearer' } }] } }),
    compatibilityOverrides: [{ agentTargetKey, protocol: 'openai-responses', status: input.experimental ? 'experimental' : 'verified', reason: 'Fixture endpoint contract',
      evidence: { sourceUrls: ['https://example.test'], verifiedAt: '2026-10-09' } }],
    resolveAccountTarget: input.resolveAccountTarget ?? (async (target, signal) => {
      signal.throwIfAborted();
      if (target.kind !== 'account') throw new Error('Expected exact Account target');
      return { account: target.account, displayName: 'Fixture account' };
    }),
  }) : null;
  const happyHomeDir = gateway?.happyHomeDir ?? directory;
  const machineId = gateway ? 'machine' : 'worker';
  const pluginRoot = join(directory, 'fixture-source');
  if (gateway) await gateway.install(gateway.pluginId, '1.0.0', true);
  await mkdir(join(pluginRoot, '.happier-plugin'), { recursive: true });
  await writeFile(join(pluginRoot, '.happier-plugin', 'plugin.json'), JSON.stringify({
    schemaVersion: 2, id: pluginId, version: '1.0.0', displayName: 'Managed Run fixture',
    runtime: { apiVersion: 1 }, entrypoints: { daemon: './daemon.mjs' },
    hostAccess: { required: [{ id: 'agent-process', capability: 'process',
      reason: 'Admit the external Agent Provider environment through the real host boundary',
      scope: { envKeys: ['RUN_PROVIDER_TOKEN', 'RUN_PROVIDER_URL', ...(input.materializeInNativeHome ? [MANAGED_RUN_FIXTURE_NATIVE_HOME_ENV] : [])],
        executables: [{ kind: 'systemTool', id: 'fixture-runtime' }] } }], optional: [] },
    contributes: {
      ...(localAccountServices.length ? { connectedAccountDescriptors: localAccountServices.map(id => ({ id, title: 'Source account',
        authentication: { defaultModeId: 'manual', modes: [{ id: 'manual', kind: 'manual', outcomeReconciliation: 'none',
          fields: [{ id: 'token', title: 'Token', schema: { type: 'string', minLength: 1 }, secret: true }] }] },
      })) } : {}),
      systemTools: [{ id: 'fixture-runtime', title: 'Fixture runtime', executableNames: [basename(process.execPath)] }],
      agents: [...(input.reviewEngine ? [{ id: 'engine', title: 'Review engine', runtime: { kind: 'custom' }, primary: 'executionRuns',
        capabilities: { executionRuns: { open: ['create'], checkpoint: false, stop: true,
          ...(input.engineWorkspaceWrites ? { workspaceWrites: input.engineWorkspaceWrites } : {}) } },
        runnerAgents: [{ agentTarget: { kind: 'agent', identity: { pluginId, localId: 'agent' } }, providerProtocols: ['openai-responses'] }],
      }] : []), { id: 'agent', title: 'Run Agent', runtime: { kind: 'custom' }, primary: 'sessions',
        ...(input.connectedAccounts ? { connectedAccounts: input.connectedAccounts } : {}),
        ...(input.signedOutAgentCli ? { cli: {
          executable: { binaryName: 'managed-run-agent', sourcePreference: 'system-first', knownUserBinDirSuffixes: null },
          install: { manual: { kind: 'none' } },
          auth: { support: 'status_only', environmentVariables: ['RUN_NATIVE_API_KEY'], missingCredentialState: 'logged_out', loginLaunches: [] },
        } } : {}),
        capabilities: { ...(input.sessionSkills ? { tools: input.sessionSkills === 'native_mcp'
          ? { delivery: 'native_mcp', mcpToolControl: { off: 'hidden', approval: 'native' } }
          : { delivery: 'native_extension' },
          skills: { delivery: 'none', nativeDisable: 'unsupported', liveReload: 'unsupported' } } : {}), sessions: { open: input.resumableConversation ? ['create', 'resume'] : ['create'], delivery: ['newTurn'], cancel: true,
          ...(input.workspaceWrites ? { workspaceWrites: input.workspaceWrites } : {}),
          executionRunContext: { versions: [1] } } },
        providerRequirements: { acceptsProtocols: [input.agentProviderProtocol ?? 'openai-responses'], required: input.requiredCapabilities ?? { streaming: true },
          ...(input.supportsReasoningEffort !== undefined ? { supportsReasoningEffort: input.supportsReasoningEffort } : {}),
          ...(input.reasoningEffortValues ? { reasoningEffortValues: input.reasoningEffortValues } : {}),
          credentialSupport: { supportsNoAuth: true, apiKeyTransports: [{ protocol: input.agentProviderProtocol ?? 'openai-responses',
            destination: { kind: 'httpHeader', names: 'anyValidated', formats: input.acceptedCredentialFormats ?? [input.runtimeCredentialHeader?.format ?? 'bearer'] } }] },
          authIsolation: { suppressConnectedServiceIds: [], ownedEnvKeys: ['RUN_PROVIDER_TOKEN', 'RUN_PROVIDER_URL'] },
          materialization: input.materializationFiles ? 'configFile' : 'spawnEnv', applyPolicy: 'restart_session', supportsFreeformModelIds: input.supportsFreeformModelIds ?? false } }],
      ...(gateway ? {} : { providers: [{ v: 1, id: 'gateway', name: 'Gateway', kind: input.modelLoad ? 'local' : 'aggregator',
        ...(input.modelLoad ? { modelLoad: input.modelLoad } : {}),
        ...(input.credentiallessProvider ? {} : {
          credential: { kind: 'apiKey', required: input.requiredProbeCredential ?? false, slotId: 'apiKey', transports: [{ id: 'bearer',
            protocols: ['openai-responses'], uses: ['runtime', ...(input.modelLoad ? ['management'] : []), ...(input.probeCatalog ? ['probe'] : [])], destination: { kind: 'httpHeader', name: 'authorization', format: 'bearer' } }] },
        }),
        endpointTemplates: [{ id: 'responses', protocol: 'openai-responses', baseUrl: 'https://example.test/v1',
          capabilities: { streaming: 'supported', toolRoundTrips: 'supported', statefulResponses: 'supported', reasoningControls: 'supported' } }],
        catalog: input.probeCatalog
          ? { source: 'probe', sourceRegistryVersion: 'fixture-registry:v1', manualModelPolicy: input.manualModelPolicy ?? 'catalog-only',
              probes: [{ endpointTemplateId: 'responses', path: '/models', parser: input.modelLoad ? 'fixture-load-state' : 'openai-models',
                ...(input.modelLoad ? { reportsModelLoadState: true } : {}) }] }
          : { source: 'static', manualModelPolicy: input.manualModelPolicy ?? 'catalog-only', staticModels: input.catalogModels
              ? input.catalogModels.map(model => ({ ...model, name: model.name ?? model.id }))
              : [{ id: 'model-a', name: 'Model A' }] },
        ...(input.externalProvider ? {} : { managedRuntime: { kind: 'managed', sharing: 'connectionMachine', endpointTemplateIds: ['responses'] } }),
        compatibilityOverrides: [{ agentTargetKey, protocol: 'openai-responses', status: input.experimental ? 'experimental' : 'verified',
          reason: 'Fixture endpoint contract', evidence: { sourceUrls: ['https://example.test'], verifiedAt: '2026-10-09' } }],
      }] }),
    },
  }), 'utf8');
  await writeFile(join(pluginRoot, 'agentRuntime.mjs'), `import { createFiniteExecutionRunHostRuntime } from '@happier-dev/plugin-sdk/agents/runtime';
  async function requestEndpoint(request, input, signal) {
    const endpoint = request.launchEnvironment?.values.RUN_PROVIDER_URL;
    if (!endpoint) return;
    const response = await fetch((endpoint.endsWith('/') ? endpoint.slice(0, -1) : endpoint) + '/responses', { method: 'POST',
      headers: { [${JSON.stringify(input.runtimeCredentialHeader?.name ?? 'authorization')}]: ${input.runtimeCredentialHeader?.format === 'raw'
        ? 'request.launchEnvironment.values.RUN_PROVIDER_TOKEN' : "'Bearer ' + request.launchEnvironment.values.RUN_PROVIDER_TOKEN"}, 'content-type': 'application/json' },
      body: JSON.stringify({ model: request.providerBinding.model.id, input: input.text }), signal });
    if (!response.ok) throw new Error('Managed Run endpoint refused: ' + response.status);
    const body = await response.text();
    ${input.readUpstreamAnswer ? `const answer = JSON.parse(body);
    if (!answer || typeof answer !== 'object' || typeof answer.output_text !== 'string') throw new Error('Missing controlled upstream answer');
    return answer.output_text;` : ''}
  }
  function openFiniteEngine(request, context) {
    if (request.kind !== 'create') throw new Error('Fixture supports create only');
    return createFiniteExecutionRunHostRuntime({ request, signal: context.signal,
      async execute({ signal, emit }) { const answer = await requestEndpoint(request, request.input, signal);
        emit({ kind: 'output-delta', channel: 'assistant', text: answer ?? 'Managed Run completed' });
        return { status: 'complete' }; },
      mapFailure() { return { code: 'fixture_endpoint_failed', message: 'Fixture endpoint refused' }; },
      unsupportedSendDiagnostic: { code: 'fixture_finite_run', message: 'Fixture Run is finite' }
    });
  }
  function openRun(request, context) {
    if (request.kind !== 'create'${input.resumableConversation ? " && request.kind !== 'resume'" : ''}) throw new Error('Fixture supports create only');
    const listeners = new Set();
    const emit = event => { for (const listener of listeners) listener(event); };
    return {
      async send(input, options) {
        const turnId = input.delivery.turnId;
        ${input.resumableConversation ? "emit({ kind: 'provider-session-id', providerSessionId: 'conversation', emittedAtMs: Date.now() });" : ''}
        emit({ kind: 'input-accepted', inputIds: input.inputIds, delivery: input.delivery });
        emit({ kind: 'turn-start', turnId, startedBy: 'host' });
        try {
          const answer = await requestEndpoint(request, input.input, options?.signal ? AbortSignal.any([context.signal, options.signal]) : context.signal);
          emit({ kind: 'message-delta', turnId, channel: 'assistant', text: answer ?? 'Managed Run completed' });
          emit({ kind: 'turn-complete', turnId });
        } catch {
          emit({ kind: 'turn-failed', turnId, diagnostic: { code: 'fixture_endpoint_failed', message: 'Fixture endpoint refused', severity: 'error' } });
        }
        return { status: 'admitted' };
      },
      async cancel(input) { emit({ kind: 'turn-cancelled', turnId: input.turnId, cause: input.reason });
        return { status: 'requested', turnId: input.turnId }; },
      watch(listener) { listeners.add(listener); return { dispose() { listeners.delete(listener); } }; },
      async dispose() { listeners.clear(); }
    };
  }
  export function fixtureAgentRuntimeFactory() { return { sessions: { async open(request, context) {
    if ('runId' in request) return openRun(request, context);
    const listeners = new Set();
    let sequence = 0;
    const emit = event => { const value = { ...event, sequence: ++sequence, sessionId: request.sessionId, emittedAtMs: Date.now() };
      for (const listener of listeners) listener(value); };
    return {
      functionToolsDelivered: Boolean(request.functionTools),
      async send(input, options) {
        const turnId = input.delivery.turnId;
        emit({ kind: 'input-accepted', inputIds: input.inputIds, delivery: input.delivery });
        emit({ kind: 'turn-start', turnId, startedBy: 'host' });
        const answer = await requestEndpoint(request, input.input, options?.signal ? AbortSignal.any([context.signal, options.signal]) : context.signal);
        emit({ kind: 'message-delta', turnId, channel: 'assistant', text: answer ?? 'Managed Run completed' });
        emit({ kind: 'turn-complete', turnId });
        return { status: 'admitted' };
      },
      async cancel(input) { emit({ kind: 'turn-cancelled', turnId: input.turnId, cause: input.reason });
        return { status: 'requested', turnId: input.turnId }; },
      watch(listener) { listeners.add(listener); return { dispose() { listeners.delete(listener); } }; },
      async dispose() { listeners.clear(); }
    };
  } } }; }
  export function fixtureEngineRuntimeFactory() { return { executionRuns: { async open(request, context) {
    if (request.runnerAgentTarget?.identity.localId !== 'agent') throw new Error('Selected runner missing at engine open');
    return openFiniteEngine(request, context);
  } } }; }
  `, 'utf8');
  await writeFile(join(pluginRoot, 'daemon.mjs'), `import { fixtureAgentRuntimeFactory, fixtureEngineRuntimeFactory } from './agentRuntime.mjs';
  export function activate(api) {
    ${input.reviewEngine ? `api.agents.register('engine', fixtureEngineRuntimeFactory, { sessionRunnerFactory: { module: './agentRuntime.mjs', export: 'fixtureEngineRuntimeFactory', runtimeApiVersion: 1 } });` : ''}
    ${localAccountServices.map(id => `api.connectedAccounts.register(${JSON.stringify(id)}, {
      authentication: { modes: { manual: { kind: 'manual', async complete() {
        return { status: 'connected', accountId: 'selected-source', displayName: 'Source', scopes: [] };
      } } } }, async refresh() { return { status: 'unavailable' }; }, async revoke() { return { status: 'remoteUnsupported' }; },
      async status() { return { status: 'connected', displayName: 'Source' }; },
      async materialize() { return { kind: 'httpHeaders', headers: {} }; }
    });`).join('\n')}
    ${gateway || input.externalProvider ? '' : "api.providers.register('gateway', { async start() { throw new Error('Worker must not start a managed Provider'); } });"}
    ${input.modelLoad ? "api.providers.registerCatalogParser('gateway', 'fixture-load-state', body => body);" : ''}
    api.agents.register('agent', fixtureAgentRuntimeFactory, {
      sessionRunnerFactory: { module: ${JSON.stringify(input.sessionRunnerFactoryModule ?? './agentRuntime.mjs')}, export: 'fixtureAgentRuntimeFactory', runtimeApiVersion: 1 },
      ${input.materializeInNativeHome ? `connectedAccountLaunch: { stateSharingDescriptor: {
        providerSupportStatus: 'supported',
        nativeHome: { environmentKey: '${MANAGED_RUN_FIXTURE_NATIVE_HOME_ENV}', defaultRelativePath: '.fixture-agent', purposes: [] },
        config: { supported: false, modes: ['isolated'], entries: [], unavailableReason: 'not_implemented' },
        state: { supported: true, modes: ['isolated', 'shared'],
          entries: [{ path: 'sessions', mode: 'linked', createIfMissing: 'directory' }],
          sharedStatePrivacyRiskAcknowledgementRequired: true, symlinkUnavailableDegradePolicy: 'block_continuity' },
        authIsolation: { mode: 'materialized_home', secretEntries: ['auth.json'] },
      } },` : ''}
      providerBinding: { v: 1, adapterVersion: 1,
      prepare() { return { v: 1, materialization: ${JSON.stringify(input.materializationFiles ? 'configFile' : 'spawnEnv')} }; },
      async materialize(input) { ${input.credentiallessProvider ? '' : "if (input.credential.kind !== 'apiKey') throw new Error('Expected consumer bearer');"}
        ${input.materializationUrl ? `await fetch(${JSON.stringify(input.materializationUrl)});` : ''}
        return { v: 1, kind: ${JSON.stringify(input.materializationFiles ? 'configFile' : 'spawnEnv')},
          ${input.materializeInNativeHome ? 'nativeHome: true,' : ''}
          ${input.materializationFiles ? `files: ${JSON.stringify(input.materializationFiles)},` : ''} env: [
          { name: 'RUN_PROVIDER_TOKEN', value: input.credential.kind === 'apiKey' ? input.credential.value : null, source: 'provider' },
          { name: 'RUN_PROVIDER_URL', value: input.binding.endpoint.normalizedUrl, source: 'provider' }
        ] }; }
    } });
  }`, 'utf8');
  const distribution = await createLocalPathPluginDistributionIdentity(pluginRoot);
  await writeCommittedLocalPathPluginFixture({ happyHomeDir, pluginId, sourceRootPath: pluginRoot, preserveExistingPlugins: true, plugin: {
    source: { kind: 'path', locator: pluginRoot, trustPolicy: 'local_trusted', installPolicy: 'link', resolvedPath: pluginRoot,
      manifestPath: join(pluginRoot, '.happier-plugin', 'plugin.json') },
    compatibility: { status: 'unknown', diagnostics: [] },
    install: { mode: 'link', manifestVersion: '1.0.0', installedPath: null, trust: createPluginTrustRecord({ pluginId, distribution, approvedAtMs: 1 }) },
    state: { enabled: true },
  } });
  const loaded = await loadInstalledPlugins({ happyHomeDir });
  if (!loaded.loadedPlugins.some(plugin => plugin.pluginId === pluginId)) {
    throw new Error(`Managed Run fixture declaration refused: ${JSON.stringify(loaded.diagnosticsByPluginId[pluginId])}`);
  }
  const mergedContributes = createMergedContributionRegistry(projectLoadedPluginContributes({
    loadResult: loaded, provenance: 'external', existingAgentIds: new Set(),
  }), input.includeBundledDeclarations
    ? (await import('@/plugins/projection/registry/builtIn/snapshot')).getResolvedContributionRegistry()
    : {});
  if (!mergedContributes.providersByContributionKey) throw new Error('Missing committed Provider projection');
  const contributes = { ...mergedContributes, providersByContributionKey: mergedContributes.providersByContributionKey };
  const generationAuthority = await readCurrentCommittedPluginGenerations(resolvePluginStorePaths({ happyHomeDir }), {});
  if (!generationAuthority) throw new Error('Missing committed plugin generation');
  const controller = gateway?.controller ?? input.controller ?? createPluginReloadController();
  const changedPluginIds = gateway ? [pluginId, gateway.pluginId] : [pluginId];
  const resolveRuntimeRegistry = () => gateway
    ? gateway.createRegistry(new Set(changedPluginIds))
    : resolveExecutablePluginRuntimeRegistry({ happyHomeDir, contributes, generationAuthority });
  if (input.controller && controller.getState().activeRegistry) {
    const adopted = await controller.adoptPreparedRuntimeRegistry({ registry: await resolveRuntimeRegistry(),
      changedPluginIds, runningSessionDisposition: 'retainRunningSessions' });
    if (!adopted.ok) throw new Error('Managed Run fixture registry publication failed');
  }
  const lease = await controller.acquireRuntimeRegistry({ resolveRuntimeRegistry });
  const registry = lease.registry;
  if (input.activateAgent !== false) {
    const activated = await registry.activateContributionsOnDemand([{ pluginId, family: 'agents', localId: 'agent' }]);
    if (!registry.activatedPluginIds.has(pluginId)) throw new Error(`Managed Run fixture activation refused: ${JSON.stringify({
      activation: activated, diagnostics: registry.pluginDiagnosticsByPluginId[pluginId],
      declaredAgents: registry.contributes.agents.filter(agent => agent.pluginId === pluginId).map(agent => agent.id),
      occurrenceId: registry.readPluginOccurrenceId?.(pluginId),
    })}`);
    if (!registry.agentRuntimesByAgentId.has(agentId)) throw new Error(`Managed Run Agent registration refused: ${JSON.stringify(activated)}`);
  }
  const base = ProviderSettingsV1Schema.parse({ ...DEFAULT_PROVIDER_SETTINGS_V1, connections: [{
    v: 1, id: 'run-gateway', source: { kind: 'contribution', contributionKey: `${gateway?.pluginId ?? pluginId}/gateway` },
    deployment: { kind: input.externalProvider ? 'external' : 'managedLocal' },
    ...(gateway && !input.externalProvider ? { purposeBindingDefaults: Object.fromEntries(gateway.purposeBindings.bindings.map(binding => [
      binding.purpose.purpose, binding.target,
    ])) } : {}),
    ...(input.remote ? { gatewayPlacement: { kind: 'machine', machineId: 'hub' } } : {}),
    role: 'default', displayName: 'Gateway', displayNameMode: 'automatic', revision: 1, createdAt: 1, updatedAt: 1,
  }] });
  const resolution = resolveProviderConnectionForMachine({ connectionId: 'run-gateway', machineId,
    providerSettings: base, registry: contributes, dnsEvidenceByEndpointUrl: input.externalProvider
      ? new Map([['https://example.test/v1', ['93.184.216.34']]]) : new Map() });
  if (resolution.status !== 'resolved') throw new Error(`Expected Provider connection: ${JSON.stringify(resolution)}`);
  const settings = ProviderSettingsV1Schema.parse({ ...base, machineGrants: [{ v: 1, connectionId: 'run-gateway', machineId,
    connectionSecurityFingerprint: resolution.record.connectionSecurityFingerprint,
    endpointSetFingerprint: resolution.record.endpointSetFingerprint, confirmedAt: 1 }] });
  const { catalog, defaults } = splitProviderSettingsV1(settings);
  const snapshot: ActiveAccountSettingsSnapshot = { source: 'cache', scopeKey: resolveAccountSettingsScopeKeyForToken('run-account'),
    settings: AccountSettingsSchema.parse({ providerDefaultModelSelectionsByAgentTargetKeyV1: defaults }), settingsVersion: 1,
    providerConnectionsCatalog: { status: 'ready', revision: 1, catalog }, loadedAtMs: 1, settingsSecretsReadKeys: [] };
  return { happyHomeDir, agentId, agentTargetKey, machineId, gateway, lease, snapshot, contributes, providerSettings: settings, record: resolution.record,
    connectionSecurityFingerprint: resolution.record.connectionSecurityFingerprint,
    async cleanup() {
      try {
        await lease.release();
        if (input.controller) {
          await retireAdmittedPluginRuntimeRegistry({ controller, registry, happyHomeDir, generationAuthority });
        } else {
          await controller.shutdown();
        }
      } finally {
        gateway?.disposeCredentialBoundary();
        // The host's log may still write its last line while the folder goes away.
        await rm(directory, { recursive: true, force: true, maxRetries: 5 });
      }
    } };
}

export async function admitGatewayConsumer(fixture: Awaited<ReturnType<typeof createManagedRunLaunchFixture>>) {
  const gateway = fixture.gateway!;
  const admitted = await createRuntimeProviderSpawnAuthorizationAttempt({
    selection: { v: 1, updatedAt: 1, ref: {
      agentTargetKey: fixture.agentTargetKey, providerConnectionId: fixture.record.connectionId, modelId: 'example',
    } },
    machineId: fixture.machineId, agentTargetKey: fixture.agentTargetKey, agentId: fixture.agentId, lease: fixture.lease,
    getAccountSettingsSnapshot: () => fixture.snapshot,
    resolveManagedPurposeBindingIntent: gateway.purposeBindingOwner.resolveBindingIntent,
    materializationBaseDir: fixture.happyHomeDir,
  });
  if (!admitted.ok) throw new Error(`Fixture Gateway admission refused: ${admitted.error.code}`);
  try {
    const binding = admitted.attempt.authorization.sessionBindingMetadata.runtimeBindingBasis;
    if (!binding || binding.deployment.kind !== 'managedLocal') throw new Error('Expected admitted managed Gateway binding');
    const { deployment } = binding;
    return {
      application: { agentTargetKey: binding.agentTargetKey, implementationIdentity: deployment.implementationIdentity,
        endpointTemplateId: binding.endpoint.endpointTemplateId, protocol: binding.endpoint.protocol },
      source: { kind: 'account_connection' as const, connectionId: binding.connectionId,
        expectedConnectionSecurityFingerprint: binding.credentialAuthorization.connectionSecurityFingerprint,
        expectedManagedRuntimeBindingFingerprint: createProviderManagedRuntimeBindingFingerprintV1({
          implementationIdentity: deployment.implementationIdentity, managedRuntime: deployment.managedRuntime,
          purposeBindings: deployment.purposeBindings }) },
    };
  } finally {
    admitted.attempt.cleanupOnFailure();
  }
}
