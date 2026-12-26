import { describe, expect, it, vi } from 'vitest';
import axios from 'axios';
import { once } from 'node:events';
import { createConnectedAccountPurposeMaterializer } from '@happier-dev/cli-common/connectedAccounts';
import { createConnectedAccountRequestAuthService } from '@/daemon/connectedServices/requestAuth/ConnectedAccountRequestAuthService';
import { createDaemonQualifiedRequestAuthCallbacks } from '@/daemon/connectedServices/requestAuth/createDaemonQualifiedRequestAuthCallbacks';
import { PluginConnectedAccountAuthenticationV2Schema } from '@happier-dev/protocol';
import { QualifiedConnectedAccountGroupV4Schema, QualifiedConnectedAccountProfileV4Schema } from '@happier-dev/protocol/connect/qualified-connected-account-projections';
import { createPurposeTargetResolver } from '@/daemon/connectedServices/purposeBindings/resolveTarget';
import { createConnectedAccountPurposeBindingOwner } from '@/daemon/connectedServices/purposeBindings/ConnectedAccountPurposeBindingOwner';
import { createQualifiedConnectedAccountEstablishedRuntimeOwner } from '@/daemon/connectedServices/qualifiedConnectedAccountEstablishedRuntimeOwner';
import { createAccountSettingsConnectedAccountSecrets, createQualifiedConnectedAccountDaemonPersistence } from '@/daemon/connectedServices/qualifiedConnectedAccountDaemonPersistence';
import { resolveAccountSettingsScopeKey } from '@/settings/accountSettings/accountSettingsScopeKey';
import { QualifiedConnectedAccountCredentialSnapshotV4Schema } from '@happier-dev/protocol/connect/qualifiedConnectedAccountsV4';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { Duplex } from 'node:stream';
import { resolveSessionHolderExecutablePath } from '@happier-dev/iroh-native/node';
import { withConfiguredDaemonTestHome } from '@/daemon/testkit/fakeDaemonLifecycle.testkit';
import { createManagedRunLaunchFixture, MANAGED_RUN_FIXTURE_NATIVE_HOME_ENV } from './managedRunLaunch.testkit';
import { prepareProviderLaunch } from './prepareLaunch';
import { prepareDirectProviderLaunch } from './prepareDirectLaunch';
import { createQwenAgentRuntime } from '../../../../../packages/plugins/qwen/src/agent/factory';
import { QWEN_PROVIDER_BINDING_ADAPTER, QWEN_PROVIDER_SETTINGS_ENV_KEY } from '../../../../../packages/plugins/qwen/src/agent/providerBinding';
import { PLUGIN_MANIFEST as QWEN_MANIFEST } from '../../../../../packages/plugins/qwen/src/manifest';
import { buildPluginSessionBindingInput } from '@/plugins/runtime/runtimeCore/plugin/sessionLaunch';
import { createExternalContributionFixtures, createNativeAgentRuntimeSessionPlanFixture,
  createNativeSessionClientTestPort, createSessionHostServiceOwners } from '@/agent/runtime/registry/engineRegistry/nativeAgentSession.composed.testkit';
import { MODEL_NOT_IN_PROVIDER_LIST_CAUSE } from '@happier-dev/protocol/providers/refusalTextV1';
import { prepareExecutionRunProviderLaunch } from '@/agent/runtime/bridges/executionRun/runtime/providerLaunch';
import { projectConnectedAccountCatalog } from '@/providers/modelManagement/connectedAccountCatalog';
import { resolveProviderContributionRegistryView } from '@/providers/registry/contributions';
import { getProviderContribution } from '@/providers/registry/lookup';
import { readLeasedAgentProviderBindingAdapter } from '@/plugins/runtime/providerBindings/adapter';
import { prepareDaemonProviderLaunch } from '@/daemon/spawn/prepareDaemonProviderLaunch';
import { prepareDaemonSpawnChildEnvironment } from '@/daemon/spawn/prepareDaemonSpawnChildEnvironment';
import { buildSpawnChildProcessEnv } from '@/daemon/spawn/buildSpawnChildProcessEnv';
import { createProviderLaunchResourceScope } from './resourceScope';
import { createProviderRedactionLease } from '@/providers/spawn/redaction';
import { ProviderContributionV1Schema, type ConnectedServiceBindingsV2 } from '@happier-dev/protocol';
import { ConnectedServiceBindingsV2Schema } from '@happier-dev/protocol/connect/connected-service-bindings';
import { HAPPIER_SESSION_CONNECTED_SERVICES_BINDINGS_ENV_KEY, parseSessionConnectedServicesBindingsJson } from '@/agent/runtime/sessionConnectedServicesBindingsEnv';
import { resolveProviderConnectedAccountDeclarationsV1 } from '@happier-dev/protocol/providers/contributions';
import { createRuntimeProviderModelManagementServices } from '@/providers/modelManagement/runtimeServices';
import { serializeProviderBindingLaunchHandoffForEnv, consumeProviderBindingLaunchHandoffFromEnvironments,
  HAPPIER_PROVIDER_BINDING_LAUNCH_MATERIALIZATION_V1_ENV_KEY } from '@/plugins/runtime/providerBindings/handoff';
const service = { pluginId: 'acme.shared-registry', localId: 'accounts' };
const provider = { pluginId: 'acme.shared-registry', localId: 'gateway' };
const purpose = { consumer: provider, purpose: 'upstream' };
const connectedAccountTarget = { kind: 'account' as const, account: { service, accountId: 'upstream-account' } };
const retainedServices = { v: 2 as const, bindingsByServiceId: {
  'acme.shared-registry/accounts': { source: 'connected' as const, profileId: 'upstream-account' },
} };
const selectSource = (agentTargetKey: string, modelId: string) => ({ v: 2 as const, updatedAt: 1, ref: {
  source: 'connected_account' as const, purpose, endpointTemplateId: 'api', agentTargetKey, modelId,
} });
describe('Provider-managed Connected Account purpose launch', () => {
  it('launches a pool Session on the account whose native catalog offers the chosen model', async () => {
    await withConfiguredDaemonTestHome({ prefix: 'purpose-pool-model-' }, async ({ homeDir }) => {
      const accountIds = ['first', 'second'];
      const target = { kind: 'group' as const, service, groupId: 'source-pool' };
      const resolveTarget = createPurposeTargetResolver({
        available: true,
        resolveService: async service => ({ service, authentication: PluginConnectedAccountAuthenticationV2Schema.parse({
          defaultModeId: 'manual', modes: [{ id: 'manual', kind: 'manual', outcomeReconciliation: 'none',
            fields: [{ id: 'token', title: 'Token', schema: { type: 'string' }, secret: true }] }],
        }) }),
        listAccounts: async service => accountIds.map(accountId => QualifiedConnectedAccountProfileV4Schema.parse({
          ref: { service, accountId }, status: 'connected', authenticationModeId: 'manual', revisionSemantics: 'revisioned',
          credentialRevision: 'csr_aaaaaaaaaaaaaaaaaaaaaa', configurationReady: true, configurationRevision: null,
          kind: 'token', expiresAt: null, scopes: [],
        })),
        readGroup: async () => QualifiedConnectedAccountGroupV4Schema.parse({
          v: 1, ref: { service, groupId: target.groupId }, incarnation: 'fixture-pool', displayName: 'Pool', policy: { v: 2, strategy: 'priority' },
          activeConnectedAccountId: 'first', generation: 1, runtimeStateRevision: 0, state: {}, createdAt: 0, updatedAt: 0,
          members: accountIds.map((connectedAccountId, priority) => ({
            v: 1, connectedAccountId, priority, enabled: true, state: {}, createdAt: 0, updatedAt: 0,
          })),
        }),
      });
      expect(await resolveTarget(target, new AbortController().signal)).toMatchObject({ account: { accountId: 'first' } });
      const fixture = await createManagedRunLaunchFixture({ directory: join(homeDir, 'fixture'), happyHomeDir: homeDir,
        physicalGateway: true, sourceEnvelopeTransport: 'cpx-v1', observedAccountCatalog: true, resolveAccountTarget: resolveTarget });
      try {
        const observed: string[] = [];
        const resolveSelection = fixture.gateway!.purposeBindingOwner.resolveBindingIntentSelection;
        const catalogs = createRuntimeProviderModelManagementServices({
          machineId: fixture.machineId, acquireRuntimeLease: async () => fixture.lease,
          featureGate: { isEnabled: () => true }, getAccountSettingsSnapshot: () => fixture.snapshot,
          resolveManagedPurposeBindingIntentSelection: resolveSelection,
          modelSettingsMutation: async (): Promise<never> => { throw new Error('Unexpected catalog mutation'); },
          invokeConnectedAccountNativeModels: async request => {
            const bindings = ConnectedServiceBindingsV2Schema.parse(
              typeof request.params === 'object' && request.params !== null && 'connectedServices' in request.params ? request.params.connectedServices : null);
            const binding = bindings.bindingsByServiceId['acme.shared-registry/accounts'];
            if (binding?.source !== 'connected' || !('profileId' in binding)) throw new Error('Expected an exact Account probe');
            observed.push(binding.profileId);
            const id = binding.profileId === 'first' ? 'model-a' : 'model-b';
            return { ok: true, result: { agentId: fixture.agentId, source: 'dynamic', supportsFreeform: false,
              availableModels: [{ id, name: id }] } };
          },
        });
        const connectedServices = { v: 2 as const, bindingsByServiceId: {
          'acme.shared-registry/accounts': { source: 'connected' as const, selection: 'group' as const, groupId: target.groupId },
        } };
        const unexpected = async (): Promise<never> => { throw new Error('Unexpected saved connection acquisition'); };
        const launch = (modelId: string) => prepareProviderLaunch({
          selection: selectSource(fixture.agentTargetKey, modelId),
          backendTarget: { kind: 'agent', identity: { pluginId: 'acme.managed-run', localId: 'agent' } },
          machineId: fixture.machineId, agentId: fixture.agentId, previousBinding: null, connectedServices,
          featureEnabled: true, resolvePrerequisites: unexpected, createAuthorizationAttempt: unexpected,
          managedPurposeContext: { lease: fixture.lease, happyHomeDir: homeDir,
            resolveManagedPurposeBindingIntentSelection: resolveSelection,
            readModelProjection: (request, signal) => catalogs.projectModels(request, signal) },
        });
        const prepared = await launch('model-b');
        if (!prepared.ok) throw new Error(JSON.stringify({ error: prepared.error, observed }));
        expect(prepared).toMatchObject({ ok: true, kind: 'managedPurpose', connectedServices });
        if (prepared.kind !== 'managedPurpose') throw new Error('Expected a managed pool launch');
        expect(observed.slice(0, 2)).toEqual(['first', 'second']);
        const materialized = await prepared.materialize({ kind: 'session', sessionId: 'pool-session' });
        expect(materialized).toMatchObject({ ok: true, providerBinding: {
          source: { kind: 'connected_account', account: { service, accountId: 'second' } }, model: { id: 'model-b' },
        } });
        if (!materialized.ok) throw new Error(JSON.stringify(materialized.error));
        try {
          const endpoint = materialized.environmentOverlay.find(entry => entry.name === 'RUN_PROVIDER_URL')!.value!;
          const token = materialized.environmentOverlay.find(entry => entry.name === 'RUN_PROVIDER_TOKEN')!.value!;
          const response = await fetch(endpoint + '/responses', { method: 'POST', headers: {
            authorization: 'Bearer ' + token, 'content-type': 'application/json',
          }, body: JSON.stringify({ model: 'model-b', input: 'pool source request' }) });
          expect(await response.text()).toBe('ok');
        } finally { await materialized.cleanup(); }
        expect(await resolveTarget(target, new AbortController().signal)).toMatchObject({ account: { accountId: 'first' } });
        expect(await launch('missing')).toMatchObject({ ok: false, error: {
          code: 'provider_model_not_found', failureCause: MODEL_NOT_IN_PROVIDER_LIST_CAUSE,
        } });
      } finally { await fixture.cleanup(); }
    });
  });
  it.each([true, false])('uses the recorded pool reset before observing an account catalog (both spent: %s)', async (bothSpent) => {
    await withConfiguredDaemonTestHome({ prefix: 'purpose-pool-quota-' }, async ({ homeDir }) => {
      let exhausted = bothSpent;
      let vendorStatus = 200;
      const upstream = createServer((request, response) => {
        request.resume();
        request.on('end', () => {
          if (vendorStatus === 200) {
            response.writeHead(200).end('ok');
            return;
          }
          const error = vendorStatus === 403 ? { code: 'permission_denied' } : { code: 'insufficient_quota' };
          response.writeHead(vendorStatus, { 'content-type': 'application/json' }).end(JSON.stringify({ error }));
        });
      });
      upstream.listen(0, '127.0.0.1');
      await once(upstream, 'listening');
      using upstreamCleanup = { [Symbol.dispose]: () => upstream.close() };
      const address = upstream.address();
      if (!address || typeof address === 'string') throw new Error('Expected TCP Provider fixture');
      const accountIds = ['first', 'second'];
      const now = Date.now();
      const resets = [now + 60_000, now + 120_000];
      const pool = { kind: 'group' as const, service, groupId: 'source-pool' };
      const resolveTarget = createPurposeTargetResolver({
        available: true,
        resolveService: async service => ({ service, authentication: PluginConnectedAccountAuthenticationV2Schema.parse({
          defaultModeId: 'manual', modes: [{ id: 'manual', kind: 'manual', outcomeReconciliation: 'none',
            fields: [{ id: 'token', title: 'Token', schema: { type: 'string' }, secret: true }] }],
        }) }),
        listAccounts: async service => accountIds.map(accountId => QualifiedConnectedAccountProfileV4Schema.parse({
          ref: { service, accountId }, status: 'connected', authenticationModeId: 'manual', revisionSemantics: 'revisioned',
          credentialRevision: 'csr_aaaaaaaaaaaaaaaaaaaaaa', configurationReady: true, configurationRevision: null,
          kind: 'token', expiresAt: null, scopes: [],
        })),
        readGroup: async () => QualifiedConnectedAccountGroupV4Schema.parse({
          v: 1, ref: { service, groupId: pool.groupId }, incarnation: 'fixture-pool', displayName: 'Pool',
          policy: { v: 2, strategy: 'priority' }, activeConnectedAccountId: 'first', generation: 1,
          runtimeStateRevision: 1, state: {}, createdAt: 0, updatedAt: 0,
          members: accountIds.map((connectedAccountId, priority) => ({
            v: 1, connectedAccountId, priority, enabled: true, createdAt: 0, updatedAt: 0,
            state: priority === 0 || exhausted ? { quotaExhaustedUntilMs: resets[priority],
              lastFailureKind: 'usage_limit', lastObservedAtMs: now } : {},
          })),
        }),
      });
      const fixture = await createManagedRunLaunchFixture({ directory: join(homeDir, 'fixture'), happyHomeDir: homeDir,
        physicalGateway: true, sourceEnvelopeTransport: 'cpx-v1', observedAccountCatalog: true, resolveAccountTarget: resolveTarget,
        upstreamUrl: `http://127.0.0.1:${address.port}/responses` });
      try {
        const observed: string[] = [];
        const resolveSelection = fixture.gateway!.purposeBindingOwner.resolveBindingIntentSelection;
        const unexpected = async (): Promise<never> => { throw new Error('Unexpected saved connection acquisition'); };
        const catalogs = createRuntimeProviderModelManagementServices({
          machineId: fixture.machineId, acquireRuntimeLease: async () => fixture.lease,
          featureGate: { isEnabled: () => true }, getAccountSettingsSnapshot: () => fixture.snapshot,
          resolveManagedPurposeBindingIntentSelection: resolveSelection,
          modelSettingsMutation: unexpected,
          invokeConnectedAccountNativeModels: async request => {
            const bindings = ConnectedServiceBindingsV2Schema.parse(
              typeof request.params === 'object' && request.params !== null && 'connectedServices' in request.params ? request.params.connectedServices : null);
            const binding = bindings.bindingsByServiceId['acme.shared-registry/accounts'];
            if (binding?.source !== 'connected' || !('profileId' in binding)) throw new Error('Expected an exact Account probe');
            observed.push(binding.profileId);
            return { ok: true, result: { agentId: fixture.agentId, source: 'dynamic', supportsFreeform: false,
              availableModels: [{ id: 'example', name: 'Example' }] } };
          },
        });
        const result = await prepareProviderLaunch({
          selection: selectSource(fixture.agentTargetKey, 'example'),
          backendTarget: { kind: 'agent', identity: { pluginId: 'acme.managed-run', localId: 'agent' } },
          machineId: fixture.machineId, agentId: fixture.agentId, previousBinding: null,
          connectedServices: { v: 2, bindingsByServiceId: {
            'acme.shared-registry/accounts': { source: 'connected', selection: 'group', groupId: pool.groupId },
          } },
          featureEnabled: true, resolvePrerequisites: unexpected, createAuthorizationAttempt: unexpected,
          managedPurposeContext: { lease: fixture.lease, happyHomeDir: homeDir,
            resolveManagedPurposeBindingIntentSelection: resolveSelection,
            readModelProjection: (request, signal) => catalogs.projectModels(request, signal) },
        });
        if (bothSpent) {
          expect(result).toMatchObject({ ok: false, poolRefusal: {
            failureCause: { code: 'usage_limit', failureReason: 'usage_limit', resetAtMs: resets[0] },
          } });
          expect(observed).toEqual([]);
        } else {
          expect(result).toMatchObject({ ok: true, kind: 'managedPurpose' });
          expect(observed).toEqual(['second']);
          if (!result.ok || result.kind !== 'managedPurpose') throw new Error('Expected pool launch admission');
          const materialized = await result.materialize({ kind: 'session', sessionId: 'quota-session' });
          if (!materialized.ok) throw new Error(materialized.error.code);
          try {
            const endpoint = materialized.environmentOverlay.find(entry => entry.name === 'RUN_PROVIDER_URL')!.value!;
            const token = materialized.environmentOverlay.find(entry => entry.name === 'RUN_PROVIDER_TOKEN')!.value!;
            const send = (input: string) => fetch(endpoint + '/responses', { method: 'POST', headers: {
              authorization: 'Bearer ' + token, 'content-type': 'application/json',
            }, body: JSON.stringify({ model: 'example', input }) });
            expect(await (await send('before exhaustion')).text()).toBe('ok');
            exhausted = true;
            vendorStatus = 402;
            const refusal = await send('during exhaustion');
            expect(refusal.status).toBe(402);
            expect(await refusal.json()).toEqual({ error: { code: 'insufficient_quota' } });
            vendorStatus = 200;
            const recovered = await send('after vendor recovery');
            expect(recovered.status).toBe(200);
            expect(await recovered.text()).toBe('ok');

            vendorStatus = 403;
            const permissionRefusal = await send('permission denied');
            expect(permissionRefusal.status).toBe(403);
            expect(await permissionRefusal.json()).toEqual({ error: { code: 'permission_denied' } });
            expect((await readFile(join(homeDir, 'fixture', 'gateway-inputs'), 'utf8')).trim().split('\n')).toEqual([
              'before exhaustion', 'during exhaustion', 'after vendor recovery', 'permission denied',
            ]);
          } finally { await materialized.cleanup(); }
        }
      } finally { await fixture.cleanup(); }
    });
  });
  it('reopens terminal Qwen with the settings of the same connected account', async () => {
    await withConfiguredDaemonTestHome({ prefix: 'purpose-qwen-reopen-' }, async ({ homeDir }) => {
      const fixture = await createManagedRunLaunchFixture({ directory: join(homeDir, 'fixture'), happyHomeDir: homeDir,
        physicalGateway: true, connectedAccountModels: [{ id: 'example', name: 'Example' }] });
      try {
        const { registry } = fixture.lease;
        const { agentId } = fixture;
        const registration = registry.agentRuntimesByAgentId.get(agentId);
        const definition = registry.contributes.agentDefinitionsById.get(agentId);
        if (!registration?.hasPrimaryRuntime || !definition) throw new Error('Expected the Agent fixture registration');
        const agent = { ...definition, definition: { ...definition.definition,
          providerRequirements: QWEN_MANIFEST.contributes.agents[0].providerRequirements } };
        const lease = { ...fixture.lease, registry: { ...registry,
          contributes: { ...registry.contributes, agentDefinitionsById: new Map(registry.contributes.agentDefinitionsById).set(agentId, agent) },
          agentRuntimesByAgentId: new Map(registry.agentRuntimesByAgentId).set(agentId, { ...registration, providerBinding: QWEN_PROVIDER_BINDING_ADAPTER }),
        } };
        const backendTarget = { kind: 'agent' as const, identity: { pluginId: registration.pluginId, localId: registration.localAgentId } };
        const sessionId = 'terminal-qwen';
        const selection = selectSource(fixture.agentTargetKey, 'example');
        const unexpected = async (): Promise<never> => { throw new Error('Expected connected account preparation'); };
        const prepared = await prepareDirectProviderLaunch({
          selection, backendTarget, machineId: fixture.machineId, agentId, scope: { kind: 'session', sessionId },
          previousBinding: null, connectedServices: retainedServices, featureEnabled: true,
          managedPurposeContext: { lease, happyHomeDir: homeDir,
            resolveManagedPurposeBindingIntentSelection: fixture.gateway!.purposeBindingOwner.resolveBindingIntentSelection },
        }, { resolvePrerequisites: unexpected, createAuthorizationAttempt: unexpected });
        if (!prepared.ok) throw new Error(`Connected account preparation refused: ${JSON.stringify(prepared.error)}`);
        if (prepared.kind !== 'managedPurpose' || prepared.launchMaterialization.kind !== 'configFile') {
          throw new Error('Expected a managed connected account settings file');
        }
        const settingsPath = join(prepared.launchMaterialization.rootPath, 'settings.json');
        try {
          const qwen = createQwenAgentRuntime({ plugin: { id: registration.pluginId, version: registration.pluginVersion },
            agent: { id: agentId }, signal: registration.retirementSignal });
          const openedSettings: unknown[] = [];
          const contributions = createExternalContributionFixtures(agentId);
          const plan = await createNativeAgentRuntimeSessionPlanFixture({
            backend: { ...contributions.backend, pluginId: registration.pluginId },
            agent: { ...agent, richDefinition: contributions.agent.richDefinition }, lease: registration,
            createSessionHostServiceOwners: () => createSessionHostServiceOwners(),
            runtime: { sessions: { async open(request, context) {
              return await qwen.sessions.open(request, { ...context,
                services: { ...context.services, connectedAccounts: { ...context.services.connectedAccounts,
                  async getBinding() { return null; }, // The selected account is behind the Provider.
                } },
                protocols: { ...context.protocols,
                acp: { ...context.protocols.acp, async open(launch) {
                  // Read the file at the ACP process boundary that Qwen would read on startup.
                  const path = launch.launchEnvironment?.values[QWEN_PROVIDER_SETTINGS_ENV_KEY];
                  expect(path).toBe(settingsPath);
                  openedSettings.push(JSON.parse(await readFile(settingsPath, 'utf8')));
                  return { async send() { return { status: 'admitted' }; }, watch() { return { dispose() {} }; }, async dispose() {} };
                } },
              } });
            } } },
            sessionInput: buildPluginSessionBindingInput({
              credentials: { token: 'synthetic', encryption: { type: 'legacy', secret: new Uint8Array([1, 2, 3]) } },
              directory: homeDir, backendTarget, startedBy: 'terminal', modelSelection: selection,
              resolveLateEnvironment: async () => ({ environmentVariables: { ...prepared.environment,
                [HAPPIER_PROVIDER_BINDING_LAUNCH_MATERIALIZATION_V1_ENV_KEY]: serializeProviderBindingLaunchHandoffForEnv({ v: 1,
                  materialization: prepared.launchMaterialization, providerBinding: prepared.providerBinding,
                  selection: prepared.selection, connectedAccountBinding: prepared.connectedAccountBinding }),
              }, unsetEnvironmentVariables: prepared.unsetEnvKeys, sensitiveEnvironmentVariableNames: [] }),
            }),
          });
          const created = await plan.config.createSessionRuntime({ directory: homeDir, metadata: {}, machineId: fixture.machineId,
            session: createNativeSessionClientTestPort(sessionId), transcriptSession: {}, messageBuffer: {}, mcpServers: {},
            permissionHandler: {}, getPermissionMode: () => 'default', setThinking: () => undefined, memoryRecallGuidanceEnabled: false,
          } as never);
          try {
            expect(openedSettings).toEqual([expect.objectContaining({ model: { name: 'example', baseUrl: expect.any(String) } })]);
            await created.operations.resetOrDisposeRuntime('runtime_recovery', { kind: 'create' });
            expect(openedSettings).toEqual([openedSettings[0], openedSettings[0]]);
          } finally { await created.operations.resetOrDisposeRuntime(); }
        } finally { await prepared.cleanupOnExit?.(); }
        await expect(readFile(settingsPath)).rejects.toMatchObject({ code: 'ENOENT' });
      } finally { await fixture.cleanup(); }
    });
  });

  it('keeps unbound native Session admission independent of Provider feature acquisition', async () => {
    await withConfiguredDaemonTestHome({ prefix: 'purpose-native-' }, async ({ homeDir }) => {
      const fixture = await createManagedRunLaunchFixture({ directory: join(homeDir, 'fixture'), happyHomeDir: homeDir });
      const resources = createProviderLaunchResourceScope();
      try {
        const backendTarget = { kind: 'backend' as const, backendId: fixture.agentId };
        const result = await prepareDaemonProviderLaunch({ options: { directory: homeDir, backendTarget },
          effectiveBackendTarget: backendTarget, catalogAgentId: fixture.agentId,
          profileEnvironmentVariables: {}, daemonSpawnHooks: null, persistedProviderBinding: null,
          normalizedExistingSessionId: '', processEnv: {}, pluginRuntimeLease: {
            currentRegistry: fixture.lease.registry, acquire: async () => fixture.lease, release: async () => {} },
          launchResourceScope: resources,
          resolveProvidersFeatureEnabled: () => { throw new Error('Native launch must not acquire Provider features'); } });
        expect(result).toMatchObject({ ok: true, attempt: null });
      } finally { await resources.retire(); await fixture.cleanup(); }
    });
  });
  it.each([{ guest: false, placed: false }, { guest: true, placed: false }, { guest: false, placed: true }])(
    'uses the source catalog through daemon launch and child materialization (guest=$guest, placed=$placed)', async ({ guest, placed }, context) => {
    const holderPath = resolveSessionHolderExecutablePath();
    if (placed && (process.platform === 'win32' || !holderPath)) return context.skip();
    await withConfiguredDaemonTestHome({ prefix: 'purpose-daemon-' }, async ({ homeDir }) => {
      const fixture = await createManagedRunLaunchFixture({ directory: join(homeDir, 'fixture'), happyHomeDir: homeDir,
        physicalGateway: true, sourceEnvelopeTransport: 'cpx-v1', connectedAccountModels: [
          { id: 'example', name: 'Example' }, { id: 'key-only', name: 'Key only' }] });
      const resources = createProviderLaunchResourceScope();
      const redaction = createProviderRedactionLease({ values: [] });
      const targetLifetime = new AbortController();
      let targetBytes = Buffer.alloc(0);
      // The native process/channel stands in for an admitted Machine provider;
      // all Provider admission, materialization and forwarding remain real.
      const managedTarget = placed ? { home: homeDir, holderPath: holderPath!, lifetime: targetLifetime.signal,
        openChannel: (argv: readonly string[], signal: AbortSignal) => {
          const child = spawn(argv[0]!, argv.slice(1), { stdio: ['pipe', 'pipe', 'ignore'] });
          const channel = Duplex.from({ readable: child.stdout, writable: child.stdin });
          child.stdout.on('data', (bytes: Buffer) => { targetBytes = Buffer.concat([targetBytes, bytes]); });
          child.once('error', error => channel.destroy(error));
          const stop = () => { child.kill(); };
          signal.addEventListener('abort', stop, { once: true });
          child.once('close', () => { signal.removeEventListener('abort', stop); channel.destroy(); });
          return channel;
        } } : undefined;
      const backendTarget = { kind: 'backend' as const, backendId: fixture.agentId };
      const selection = selectSource(fixture.agentTargetKey, 'example');
      const registry = { ...fixture.lease.registry, contributes: { ...fixture.lease.registry.contributes,
        providersByContributionKey: new Map([...fixture.lease.registry.contributes.providersByContributionKey].map(([key, row]) => {
          const definition = ProviderContributionV1Schema.parse({ ...row.definition,
            connectedAccounts: row.definition.connectedAccounts?.map(family => ({
              ...family, catalogObservation: { agent: fixture.lease.registry.contributes.agentDefinitionsById.get(fixture.agentId)!.identity },
            })),
          });
          const connectedAccountDeclarations = resolveProviderConnectedAccountDeclarationsV1({ identity: row.identity, definition });
          return [key, { ...row, definition, connectedAccountDeclarations }];
        })),
      } };
      const lease = { ...fixture.lease, registry };
      let offeredModels = [{ id: 'example', name: 'Example' }, { id: 'key-only', name: 'Key only' }];
      const runtimeOptions = { acquireRuntimeLease: async () => lease, featureGate: { isEnabled: () => true },
        getAccountSettingsSnapshot: () => fixture.snapshot,
        resolveManagedPurposeBindingIntentSelection: fixture.gateway!.purposeBindingOwner.resolveBindingIntentSelection,
        modelSettingsMutation: async (): Promise<never> => { throw new Error('Unexpected catalog mutation'); },
      };
      const controllerMachineId = guest ? 'controller' : fixture.machineId;
      const controller = createRuntimeProviderModelManagementServices({ ...runtimeOptions, machineId: controllerMachineId,
        // Installed native model invocation is the external boundary. Admission, source
        // observation and both catalog readers below use their real production owners.
        invokeConnectedAccountNativeModels: async () => ({ ok: true, result: { agentId: fixture.agentId,
          source: 'dynamic', supportsFreeform: false, availableModels: offeredModels } }),
      });
      let guestObservations = 0;
      const catalogs = guest ? createRuntimeProviderModelManagementServices({
        ...runtimeOptions, machineId: fixture.machineId,
        readConnectedAccountCatalogCustodianMachineId: () => controllerMachineId,
        readModelProjection: (request, signal) => controller.projectModels(request, signal),
        invokeConnectedAccountNativeModels: async () => { guestObservations++; return { ok: false }; },
      }) : controller;
      try {
        const before = await catalogs.projectModels({ machineId: fixture.machineId, agentTargetKey: fixture.agentTargetKey,
          connectedServices: retainedServices });
        if (before.status !== 'success') throw new Error(JSON.stringify(before));
        expect(before.groups).toMatchObject([expect.objectContaining({ catalogObserved: true })]);
        offeredModels = [{ id: 'example', name: 'Example' }];
        const prepared = await prepareDaemonProviderLaunch({
          options: { directory: homeDir, backendTarget, machineId: fixture.machineId, connectedServices: retainedServices },
          effectiveBackendTarget: backendTarget, catalogAgentId: fixture.agentId, modelSelection: selection,
          profileEnvironmentVariables: {}, daemonSpawnHooks: null, persistedProviderBinding: null,
          normalizedExistingSessionId: '', processEnv: {}, accountSettingsSnapshot: fixture.snapshot,
          providerRuntimeHomeDir: homeDir, resolveProvidersFeatureEnabled: () => true,
          resolveManagedPurposeBindingIntentSelection: fixture.gateway!.purposeBindingOwner.resolveBindingIntentSelection,
          readModelProjection: (request, signal) => catalogs.projectModels(request, signal),
          pluginRuntimeLease: { currentRegistry: registry, acquire: async () => lease, release: async () => {} },
          launchResourceScope: resources });
        expect(prepared).toMatchObject({ ok: true, managedPurpose: { kind: 'managedPurpose' }, attempt: null });
        if (!prepared.ok || !prepared.managedPurpose) throw new Error('Expected declared source admission');
        const refused = await prepareDaemonProviderLaunch({ options: { ...prepared.options },
          modelSelection: { ...selection, ref: { ...selection.ref, modelId: 'key-only' } },
          effectiveBackendTarget: backendTarget, catalogAgentId: fixture.agentId,
          profileEnvironmentVariables: {}, daemonSpawnHooks: null, persistedProviderBinding: null,
          normalizedExistingSessionId: '', processEnv: {}, accountSettingsSnapshot: fixture.snapshot,
          providerRuntimeHomeDir: homeDir, resolveProvidersFeatureEnabled: () => true,
          resolveManagedPurposeBindingIntentSelection: fixture.gateway!.purposeBindingOwner.resolveBindingIntentSelection,
          readModelProjection: (request, signal) => catalogs.projectModels(request, signal),
          pluginRuntimeLease: { currentRegistry: registry, acquire: async () => lease, release: async () => {} },
          launchResourceScope: resources });
        expect(refused).toMatchObject({ ok: false, result: { errorDetail: { providerError: { code: 'provider_model_not_found' } } } });
        await expect(readFile(join(homeDir, 'fixture', 'gateway-starts'))).rejects.toMatchObject({ code: 'ENOENT' });
        const child = await prepareDaemonSpawnChildEnvironment({
          options: { ...prepared.options, existingSessionId: 'committed-source-session' },
          effectiveModelSelection: selection, terminal: undefined, resolvedAgentId: fixture.agentId,
          profileEnvironmentVariables: {}, daemonSpawnHooks: null, pluginRuntimeRegistry: fixture.lease.registry,
          processEnv: {}, connectedServiceAuth: null, connectedServiceMaterializationIdentity: null,
          providerBindingAttempt: null, managedPurpose: prepared.managedPurpose, managedTarget,
          providerAgentTargetKey: prepared.agentTargetKey, providerDiagnosticRedactionLease: redaction,
          launchResourceScope: resources });
        expect(child).toMatchObject({ ok: true });
        if (!child.ok) throw new Error(JSON.stringify(child.result));
        await expect(child.revalidateManagedProviderBeforeCommit?.()).resolves.toEqual({ ok: true });
        const handoff = child.spawnEnvironment.providerBindingLaunchHandoff;
        if (!handoff) throw new Error('Expected source handoff from late materialization');
        const environment = { [HAPPIER_PROVIDER_BINDING_LAUNCH_MATERIALIZATION_V1_ENV_KEY]: serializeProviderBindingLaunchHandoffForEnv(handoff) };
        const consumed = consumeProviderBindingLaunchHandoffFromEnvironments([environment]);
        expect(consumed).toMatchObject({ selection: selection.ref,
          providerBinding: { source: { kind: 'connected_account', account: { service, accountId: 'upstream-account' } }, model: { id: 'example' } } });
        expect(environment).toEqual({});
        const endpoint = child.extraEnvForChild.RUN_PROVIDER_URL;
        const response = await fetch(endpoint + '/responses', { method: 'POST', headers: {
          authorization: 'Bearer ' + child.extraEnvForChild.RUN_PROVIDER_TOKEN, 'content-type': 'application/json' },
          body: JSON.stringify({ model: consumed!.providerBinding!.model.id, input: 'committed Session source' }) });
        expect(response.status).toBe(200);
        expect(await response.text()).toBe('ok');
        if (placed) {
          expect(targetBytes.includes(Buffer.from('committed Session source'))).toBe(true);
          const unauthorized = await fetch(endpoint + '/responses', { method: 'POST', headers: {
            authorization: 'Bearer synthetic-not-admitted', 'content-type': 'application/json' },
            body: JSON.stringify({ model: 'example', input: 'must-not-reach-source' }) });
          expect(unauthorized.status).toBe(403);
          await unauthorized.text();
        }
        expect((await readFile(join(homeDir, 'fixture', 'gateway-inputs'), 'utf8')).trim()).toBe('committed Session source');
        expect(guestObservations).toBe(0);
        if (placed) {
          targetLifetime.abort();
          await expect(child.revalidateManagedProviderBeforeCommit?.()).resolves.toMatchObject({
            ok: false, error: { code: 'provider_authorization_changed' },
          });
        }
        await resources.retire();
        await expect(child.revalidateManagedProviderBeforeCommit?.()).resolves.toMatchObject({
          ok: false, error: { code: 'provider_authorization_changed' },
        });
        await expect(fetch(endpoint)).rejects.toThrow();
      } finally { await resources.retire(); targetLifetime.abort(); redaction.close(); await fixture.cleanup(); }
    });
  });
  it('materializes a managed purpose in a Provider home backed by the requester’s prepared Session state', async () => {
    await withConfiguredDaemonTestHome({ prefix: 'purpose-requester-home-' }, async ({ homeDir }) => {
      const fixture = await createManagedRunLaunchFixture({
        directory: join(homeDir, 'fixture'), happyHomeDir: homeDir,
        physicalGateway: true, sourceEnvelopeTransport: 'cpx-v1',
        connectedAccountModels: [{ id: 'example', name: 'Example' }],
        materializationFiles: [{ relativePath: 'models.json', utf8: '{}' }],
        materializeInNativeHome: true,
      });
      const resources = createProviderLaunchResourceScope();
      const redaction = createProviderRedactionLease({ values: [] });
      try {
        const backendTarget = { kind: 'backend' as const, backendId: fixture.agentId };
        const selection = selectSource(fixture.agentTargetKey, 'example');
        const requesterHome = join(homeDir, 'requester-session');
        const custodianHome = join(homeDir, 'custodian-native');
        await mkdir(join(requesterHome, 'sessions'), { recursive: true });
        await mkdir(join(custodianHome, 'sessions'), { recursive: true });
        await writeFile(join(requesterHome, 'sessions', 'requester.jsonl'), 'requester history');
        await writeFile(join(custodianHome, 'sessions', 'custodian.jsonl'), 'custodian history');
        await writeFile(join(custodianHome, 'auth.json'), 'custodian auth');
        const homeKey = MANAGED_RUN_FIXTURE_NATIVE_HOME_ENV;
        const processEnv = { [homeKey]: custodianHome, CUSTODIAN_TOKEN: 'synthetic-custodian-token' };
        const prepared = await prepareDaemonProviderLaunch({
          options: { directory: homeDir, backendTarget, machineId: fixture.machineId, connectedServices: retainedServices },
          effectiveBackendTarget: backendTarget, catalogAgentId: fixture.agentId, modelSelection: selection,
          profileEnvironmentVariables: {}, daemonSpawnHooks: null, persistedProviderBinding: null,
          normalizedExistingSessionId: '', processEnv, accountSettingsSnapshot: fixture.snapshot,
          providerRuntimeHomeDir: homeDir, resolveProvidersFeatureEnabled: () => true,
          resolveManagedPurposeBindingIntentSelection: fixture.gateway!.purposeBindingOwner.resolveBindingIntentSelection,
          pluginRuntimeLease: { currentRegistry: fixture.lease.registry, acquire: async () => fixture.lease, release: async () => {} },
          launchResourceScope: resources,
        });
        if (!prepared.ok || !prepared.managedPurpose) throw new Error('Expected managed source admission');
        // The external Provider launch test covers the Connected Services producer.
        // Start from its prepared home here to exercise the other materialization consumer.
        const child = await prepareDaemonSpawnChildEnvironment({
          options: { ...prepared.options, existingSessionId: 'requester-session' },
          effectiveModelSelection: selection, terminal: undefined, resolvedAgentId: fixture.agentId,
          allowNativeAccountCredentials: false,
          profileEnvironmentVariables: {}, daemonSpawnHooks: null, pluginRuntimeRegistry: fixture.lease.registry,
          processEnv, connectedServiceMaterializationIdentity: null,
          connectedServiceAuth: { env: { [homeKey]: requesterHome }, targetMaterializedRoot: requesterHome,
            cleanupOnFailure: null, cleanupOnExit: null, connectedServicesBindings: { v: 2, bindingsByServiceId: {} },
            qualifiedPurposeBindingSnapshot: null },
          providerBindingAttempt: null, managedPurpose: prepared.managedPurpose,
          providerAgentTargetKey: prepared.agentTargetKey, providerDiagnosticRedactionLease: redaction,
          launchResourceScope: resources,
        });
        expect(child, child.ok ? undefined : JSON.stringify(child.result)).toMatchObject({ ok: true });
        if (!child.ok) return;
        const env = buildSpawnChildProcessEnv({
          processEnv, extraEnv: child.extraEnvForChild, unsetEnvKeys: child.spawnEnvironment.unsetEnvKeys,
        });
        const providerHome = env[homeKey];
        if (!providerHome) throw new Error('Expected managed Provider native home');
        expect(await realpath(providerHome)).not.toBe(await realpath(requesterHome));
        expect(await realpath(join(providerHome, 'sessions'))).toBe(await realpath(join(requesterHome, 'sessions')));
        expect(await readFile(join(providerHome, 'sessions', 'requester.jsonl'), 'utf8')).toBe('requester history');
        expect(await readFile(join(providerHome, 'models.json'), 'utf8')).toBe('{}');
        await expect(readFile(join(providerHome, 'sessions', 'custodian.jsonl'))).rejects.toMatchObject({ code: 'ENOENT' });
        await expect(readFile(join(providerHome, 'auth.json'))).rejects.toMatchObject({ code: 'ENOENT' });
        expect(env.CUSTODIAN_TOKEN).toBeUndefined();
        await expect(child.revalidateManagedProviderBeforeCommit?.()).resolves.toEqual({ ok: true });
      } finally { await resources.retire(); redaction.close(); await fixture.cleanup(); }
    });
  });

  it('refuses the exact requester Provider launch when V4 withdraws an otherwise listed grant before restart', async () => {
    await withConfiguredDaemonTestHome({ prefix: 'purpose-restart-grant-' }, async ({ homeDir }) => {
      const directory = join(homeDir, 'fixture');
      let authenticateRequest: (capability: unknown) => Promise<boolean> = async () => false;
      let upstreamEffects = 0;
      const upstream = createServer(async (request, response) => {
        request.resume();
        if (!await authenticateRequest(request.headers['x-fixture-capability'])) {
          response.writeHead(403).end();
          return;
        }
        upstreamEffects++;
        response.writeHead(200).end('authorized Bob');
      });
      upstream.listen(0, '127.0.0.1');
      await once(upstream, 'listening');
      const address = upstream.address();
      if (!address || typeof address === 'string') throw new Error('Expected TCP Provider fixture');
      const fixture = await createManagedRunLaunchFixture({ directory, happyHomeDir: homeDir,
        physicalGateway: true, sourceEnvelopeTransport: 'cpx-v1',
        useSavedAccountToken: true, upstreamUrl: `http://127.0.0.1:${address.port}/responses`,
        connectedAccountModels: [{ id: 'example', name: 'Example' }] });
      const gateway = fixture.gateway!;
      const credentials = { token: 'bob-token', encryption: null };
      const getAccountEncryptionMode = async () => 'plain' as const;
      const persistence = createQualifiedConnectedAccountDaemonPersistence({ credentials, getAccountEncryptionMode,
        secrets: createAccountSettingsConnectedAccountSecrets({ expectedScopeKey: resolveAccountSettingsScopeKey(credentials) }) });
      const established = createQualifiedConnectedAccountEstablishedRuntimeOwner({ credentials,
        reloadController: gateway.controller, getAccountEncryptionMode, configuration: persistence.configuration });
      const unused = async (): Promise<never> => { throw new Error('Unrelated Account operation'); };
      const accountTarget = connectedAccountTarget.account;
      const bob = createConnectedAccountPurposeBindingOwner({ credentialOwnerAccountId: 'bob',
        store: { read: async () => ({ v: 1, bindings: [] }), update: unused, subscribe: () => ({ dispose() {} }) },
        selectTarget: unused,
        resolveTarget: async (target, signal) => (await gateway.purposeBindingOwner.resolveBindingIntentSelection({
          purpose, target, serviceRefs: [service], signal,
        })).resolved,
        resolveCredentialRevision: (ref, signal) => established.readCredentialRevision({ account: ref, signal }),
        materializeAccount: createConnectedAccountPurposeMaterializer(established),
        projectTargetAccounts: unused, assertTargetAccountMaterializable: unused,
      });
      const readSession = vi.fn(unused);
      const callbacks = createDaemonQualifiedRequestAuthCallbacks({ withSessionAccountContext: readSession });
      const materializeHeaders = vi.fn(callbacks.materializeHeaders);
      const requestAuth = createConnectedAccountRequestAuthService({ ...callbacks, materializeHeaders,
        refreshAfterAuthFailure: unused, reportQuotaFailure: unused });
      const expectedToken = 'synthetic-requester-credential';
      authenticateRequest = async capability => {
        const subject = gateway.requestAuthRegistry.authenticate(capability);
        if (!subject) return false;
        try {
          const material = await requestAuth.lookupRequestAuth({ subject, purpose });
          return material.headers.authorization === `Bearer ${expectedToken}`;
        } catch { return false; }
      };
      let revoked = false;
      const snapshotAccounts: unknown[] = [];
      const transport = vi.spyOn(axios, 'get').mockImplementation(async (url, config) => {
        expect(new URL(String(url)).pathname).toBe('/v4/connect/qualified/credential');
        snapshotAccounts.push(config?.headers?.Authorization);
        if (revoked) return { status: 404, data: null };
        return { status: 200, data: QualifiedConnectedAccountCredentialSnapshotV4Schema.parse({ ref: accountTarget,
          authenticationModeId: 'manual', revisionSemantics: 'revisioned', credentialRevision: 'csr_aaaaaaaaaaaaaaaaaaaaaa',
          configurationRevision: null, metadata: { scopes: [] }, content: { t: 'plain', v: { v: 1,
            values: { token: expectedToken } } } }) };
      });
      const prepare = (exactRestart: boolean, connectedServices: ConnectedServiceBindingsV2 | null = exactRestart ? null : retainedServices, joinsSavedAccounts = true) => {
        const managedPurposeContext = { lease: fixture.lease, happyHomeDir: homeDir,
          resolveManagedPurposeBindingIntentSelection: bob.resolveBindingIntentSelection,
          purposeBindings: bob,
          accountAuthority: { readCredentials: async () => credentials, connectedAccountsOwner: bob,
            operationAuthority: gateway.operationAuthority.forPurposeBindingOwner(bob) },
          ...(exactRestart ? { restartCredentialAdmission: { operationId: 'alice-session:previous-runner', joinsSavedAccounts,
            binding: { purpose, target: connectedAccountTarget }, requestAuth } } : {}) };
        return prepareProviderLaunch({ selection: selectSource(fixture.agentTargetKey, 'example'),
          backendTarget: { kind: 'agent', identity: { pluginId: 'acme.managed-run', localId: 'agent' } },
          machineId: fixture.machineId, agentId: fixture.agentId, previousBinding: null,
          connectedServices, featureEnabled: true, resolvePrerequisites: async () => ({ ok: true }),
          createAuthorizationAttempt: unused, managedPurposeContext });
      };
      try {
        revoked = true;
        await expect(prepare(false)).resolves.toMatchObject({ ok: true, kind: 'managedPurpose' });
        expect(snapshotAccounts).toEqual([]);
        await expect(prepare(true)).resolves.toMatchObject({ ok: false, error: { code: 'provider_authorization_changed',
          failureCause: { phase: 'providers.restart_credential_admission', errorCode: 'request_auth_binding_unavailable' } } });
        revoked = false;
        // Somebody else's pick runs on their account and leaves the Session's saved accounts alone.
        const ownerAccounts = ConnectedServiceBindingsV2Schema.parse({ v: 2, bindingsByServiceId: {
          'acme.shared-registry/accounts': { source: 'connected', selection: 'profile', profileId: 'owner-account' } } });
        const guestPick = await prepare(true, ownerAccounts, false);
        expect(guestPick).toMatchObject({ ok: true, connectedServices: ownerAccounts, connectedAccountBinding: { target: connectedAccountTarget } });
        expect(guestPick).not.toHaveProperty('connectedServicesUpdatedAt');
        snapshotAccounts.pop();
        const prepared = await prepare(true);
        expect(prepared).toMatchObject({ ok: true, kind: 'managedPurpose',
          selection: { source: 'connected_account', purpose, modelId: 'example' } });
        if (!prepared.ok || prepared.kind !== 'managedPurpose') throw new Error('Requester launch unavailable');
        expect(snapshotAccounts).toEqual(['Bearer bob-token', 'Bearer bob-token']);
        expect(readSession).not.toHaveBeenCalled();
        expect(materializeHeaders).not.toHaveBeenCalled();
        await expect(readFile(join(directory, 'gateway-starts'))).rejects.toMatchObject({ code: 'ENOENT' });

        // The retiring Session's Account still owns durable options. Its catalog
        // and current model must not answer the requester-authored restart again.
        const backendTarget = { kind: 'backend' as const, backendId: fixture.agentId };
        const resources = createProviderLaunchResourceScope();
        const redaction = createProviderRedactionLease({ values: [] });
        const oldCatalog = vi.fn(async () => { throw new Error('Retiring Session catalog is unavailable'); });
        const input = { options: { directory: homeDir, backendTarget, machineId: fixture.machineId,
          existingSessionId: 'alice-session', connectedServices: { v: 2 as const, bindingsByServiceId: {} } },
          effectiveBackendTarget: backendTarget, catalogAgentId: fixture.agentId,
          modelSelection: selectSource(fixture.agentTargetKey, 'retiring-model'),
          profileEnvironmentVariables: {}, daemonSpawnHooks: null, persistedProviderBinding: null,
          normalizedExistingSessionId: 'alice-session', processEnv: {}, accountSettingsSnapshot: fixture.snapshot,
          providerRuntimeHomeDir: homeDir, resolveProvidersFeatureEnabled: () => true,
          resolveManagedPurposeBindingIntentSelection: oldCatalog,
          pluginRuntimeLease: { currentRegistry: fixture.lease.registry, acquire: async () => fixture.lease, release: async () => {} },
          launchResourceScope: resources,
          preparedManagedPurpose: prepared };
        try {
          const replacement = await prepareDaemonProviderLaunch(input);
          expect(replacement).toMatchObject({ ok: true, managedPurpose: prepared });
          expect(oldCatalog).not.toHaveBeenCalled();
          if (!replacement.ok || !replacement.managedPurpose) throw new Error('Captured launch unavailable');
          const child = await prepareDaemonSpawnChildEnvironment({ options: replacement.options,
            effectiveModelSelection: selectSource(fixture.agentTargetKey, 'example'), terminal: undefined,
            resolvedAgentId: fixture.agentId, profileEnvironmentVariables: {}, daemonSpawnHooks: null,
            pluginRuntimeRegistry: fixture.lease.registry, processEnv: {}, connectedServiceAuth: null,
            connectedServiceMaterializationIdentity: null, providerBindingAttempt: null,
            managedPurpose: replacement.managedPurpose, providerAgentTargetKey: replacement.agentTargetKey,
            providerDiagnosticRedactionLease: redaction, launchResourceScope: resources });
          if (!child.ok) throw new Error(JSON.stringify({ code: child.result.errorCode, detail: child.result.errorDetail, message: child.result.errorMessage }));
          expect(child.spawnEnvironment.providerBindingLaunchHandoff).toMatchObject({
            selection: { modelId: 'example' }, providerBinding: { source: { account: accountTarget }, model: { id: 'example' } },
          });
          // The Session had no such account before. A later start, after a Stop or a crash, needs the picked one again.
          const publishedByRunner = parseSessionConnectedServicesBindingsJson(
            child.extraEnvForChild[HAPPIER_SESSION_CONNECTED_SERVICES_BINDINGS_ENV_KEY] ?? null);
          for (const kept of [publishedByRunner, ConnectedServiceBindingsV2Schema.parse(child.trackedSpawnOptions.connectedServices)]) {
            await expect(prepare(false, kept)).resolves.toMatchObject({ ok: true, connectedAccountBinding: { target: connectedAccountTarget } });
          }
          expect(snapshotAccounts.every(account => account === 'Bearer bob-token')).toBe(true);
          const readsBeforeVendor = snapshotAccounts.length;
          expect(readsBeforeVendor).toBe(4);
          expect((await readFile(join(directory, 'gateway-starts'), 'utf8')).trim().split('\n')).toHaveLength(1);
          const response = await fetch(child.extraEnvForChild.RUN_PROVIDER_URL + '/responses', {
            method: 'POST', headers: { authorization: 'Bearer ' + child.extraEnvForChild.RUN_PROVIDER_TOKEN,
              'content-type': 'application/json' }, body: JSON.stringify({ model: 'example', input: 'after retirement' }) });
          expect(response.status).toBe(200);
          expect(await response.text()).toBe('authorized Bob');
          expect(upstreamEffects).toBe(1);
          expect(materializeHeaders).toHaveBeenCalledTimes(1);
          // The vendor got the account's key from the gateway. The Agent was given only the gateway's own token, which is hidden.
          expect(JSON.stringify({ start: child.extraEnvForChild, handoff: child.spawnEnvironment.providerBindingLaunchHandoff })
            .includes(expectedToken)).toBe(false);
          expect(redaction.values().includes(child.extraEnvForChild.RUN_PROVIDER_TOKEN ?? '')).toBe(true);
          expect(snapshotAccounts.slice(readsBeforeVendor)).toEqual(Array(4).fill('Bearer bob-token'));
          expect(readSession).not.toHaveBeenCalled();
        } finally { await resources.retire(); redaction.close(); }
      } finally {
        transport.mockRestore();
        await fixture.cleanup();
        upstream.closeAllConnections();
        await new Promise<void>(resolve => upstream.close(() => resolve()));
      }
    });
  });

  it('refuses a managed source selected for a mismatched Agent target', async () => {
    await withConfiguredDaemonTestHome({ prefix: 'purpose-target-' }, async ({ homeDir }) => {
      const fixture = await createManagedRunLaunchFixture({ directory: join(homeDir, 'fixture'), happyHomeDir: homeDir,
        physicalGateway: true, connectedAccountModels: [{ id: 'example', name: 'Example' }] });
      try {
        const result = await prepareProviderLaunch({
          selection: selectSource('agent:acme.other/agent', 'example'),
          backendTarget: { kind: 'agent', identity: { pluginId: 'acme.managed-run', localId: 'agent' } },
          machineId: fixture.machineId, agentId: fixture.agentId, previousBinding: null,
          connectedServices: retainedServices,
          featureEnabled: true, resolvePrerequisites: async () => ({ ok: true }),
          createAuthorizationAttempt: async () => { throw new Error('Saved connection path'); },
          managedPurposeContext: { lease: fixture.lease, happyHomeDir: homeDir,
            resolveManagedPurposeBindingIntentSelection: fixture.gateway!.purposeBindingOwner.resolveBindingIntentSelection },
        });
        expect(result).toMatchObject({ ok: false, error: { code: 'provider_incompatible_with_agent' } });
      } finally { await fixture.cleanup(); }
    });
  });
  it('starts an experimental source the person chose without a further question', async () => {
    await withConfiguredDaemonTestHome({ prefix: 'purpose-experimental-' }, async ({ homeDir }) => {
      const fixture = await createManagedRunLaunchFixture({ directory: join(homeDir, 'fixture'), happyHomeDir: homeDir,
        physicalGateway: true, experimental: true, connectedAccountModels: [{ id: 'example', name: 'Example' }] });
      let cleanup: (() => Promise<void>) | undefined;
      try {
        const registry = resolveProviderContributionRegistryView(fixture.lease.registry.contributes, undefined);
        const implementation = getProviderContribution(registry, 'acme.shared-registry/gateway');
        const adapter = readLeasedAgentProviderBindingAdapter({ lease: fixture.lease, agentId: fixture.agentId });
        if (!implementation || !adapter) throw new Error('Missing real catalog fixture declarations');
        const projected = await projectConnectedAccountCatalog({ registry, provider: implementation, purpose: 'upstream', sessionPurpose: purpose,
          request: { machineId: fixture.machineId, agentTargetKey: fixture.agentTargetKey, includeDirectMaterialization: true,
            connectedAccountTarget },
          support: adapter.support, adapterVersion: adapter.adapter.adapterVersion,
          resolveSelection: fixture.gateway!.purposeBindingOwner.resolveBindingIntentSelection });
        expect(projected.groups.flatMap(group => group.rows).find(row => row.descriptor.id === 'example')?.compatibility.result.status).toBe('experimental');
        const launched = await prepareProviderLaunch({
          selection: selectSource(fixture.agentTargetKey, 'example'),
          backendTarget: { kind: 'agent', identity: { pluginId: 'acme.managed-run', localId: 'agent' } },
          machineId: fixture.machineId, agentId: fixture.agentId, previousBinding: null,
          connectedServices: retainedServices,
          featureEnabled: true, resolvePrerequisites: async () => ({ ok: true }),
          createAuthorizationAttempt: async () => { throw new Error('Saved connection path'); },
          managedPurposeContext: { lease: fixture.lease, happyHomeDir: homeDir,
            resolveManagedPurposeBindingIntentSelection: fixture.gateway!.purposeBindingOwner.resolveBindingIntentSelection },
        });
        expect(launched).toMatchObject({ ok: true, kind: 'managedPurpose' });
        if (!launched.ok || launched.kind !== 'managedPurpose') throw new Error('Expected the experimental source to start');
        const materialized = await launched.materialize({ kind: 'session', sessionId: 'experimental-source-session' });
        expect(materialized).toMatchObject({ ok: true, providerBinding: {
          source: { kind: 'connected_account', account: { service, accountId: 'upstream-account' } }, model: { id: 'example' } } });
        if (!materialized.ok) throw new Error(JSON.stringify(materialized.error));
        cleanup = materialized.cleanup;
      } finally { await cleanup?.(); await fixture.cleanup(); }
    });
  });
  it('keeps a reopened Session answering when the ended runner is cleaned up after the new one started', async () => {
    await withConfiguredDaemonTestHome({ prefix: 'purpose-reopen-' }, async ({ homeDir }) => {
      const fixture = await createManagedRunLaunchFixture({ directory: join(homeDir, 'fixture'), happyHomeDir: homeDir,
        physicalGateway: true, connectedAccountModels: [{ id: 'example', name: 'Example' }] });
      const unexpected = async (): Promise<never> => { throw new Error('Persisted Provider connection path must not run'); };
      const launch = async () => {
        const admitted = await prepareProviderLaunch({
          selection: selectSource(fixture.agentTargetKey, 'example'),
          backendTarget: { kind: 'agent', identity: { pluginId: 'acme.managed-run', localId: 'agent' } },
          machineId: fixture.machineId, agentId: fixture.agentId, previousBinding: null,
          connectedServices: retainedServices, featureEnabled: true,
          resolvePrerequisites: unexpected, createAuthorizationAttempt: unexpected,
          managedPurposeContext: { lease: fixture.lease, happyHomeDir: homeDir,
            resolveManagedPurposeBindingIntentSelection: fixture.gateway!.purposeBindingOwner.resolveBindingIntentSelection },
        });
        if (!admitted.ok || admitted.kind !== 'managedPurpose') throw new Error('Expected managed-purpose admission');
        const materialized = await admitted.materialize({ kind: 'session', sessionId: 'reopened-session' });
        if (!materialized.ok) throw new Error(JSON.stringify(materialized.error));
        const read = (name: string) => materialized.environmentOverlay.find(entry => entry.name === name)!.value!;
        return { cleanup: materialized.cleanup, request: () => fetch(read('RUN_PROVIDER_URL') + '/responses', { method: 'POST',
          headers: { authorization: 'Bearer ' + read('RUN_PROVIDER_TOKEN'), 'content-type': 'application/json' },
          body: JSON.stringify({ model: 'example', input: 'after reopening' }) }) };
      };
      try {
        const ended = await launch();
        const reopened = await launch();
        await ended.cleanup();
        for (const _turn of ['first', 'second']) {
          const response = await reopened.request();
          expect(response.status).toBe(200);
          expect(await response.text()).toBe('ok');
        }
        // One gateway for the ended runner, one for every later turn.
        expect((await readFile(join(homeDir, 'fixture', 'gateway-starts'), 'utf8')).trim().split('\n')).toHaveLength(2);
        await reopened.cleanup();
        await expect(reopened.request()).rejects.toThrow();
      } finally { await fixture.cleanup(); }
    });
  });
  it.each([
    { list: 'lacks it', connectedAccountModels: [{ id: 'example', name: 'Example' }], message: /^The Provider "[^"]+" has no model "missing" in its model list\. Choose/u },
    { list: 'does not exist', connectedAccountModels: undefined, message: /^provider_model_not_found$/u },
  ])('tells a Run on a connected account about its missing model when the list $list', async ({ connectedAccountModels, message }) => {
    await withConfiguredDaemonTestHome({ prefix: 'purpose-missing-' }, async ({ homeDir }) => {
      const fixture = await createManagedRunLaunchFixture({ directory: join(homeDir, 'fixture'), happyHomeDir: homeDir,
        physicalGateway: true, ...(connectedAccountModels ? { connectedAccountModels } : {}) });
      try {
        await expect(prepareExecutionRunProviderLaunch({
          selection: selectSource(fixture.agentTargetKey, 'missing').ref,
          backendTarget: { kind: 'agent', identity: { pluginId: 'acme.managed-run', localId: 'agent' } },
          machineId: fixture.machineId, agentId: fixture.agentId, runId: 'run-missing', connectedServices: retainedServices,
          featureEnabled: true, happyHomeDir: homeDir, runtimeRegistryLease: fixture.lease,
          accountSettingsSnapshot: fixture.snapshot,
          resolveManagedPurposeBindingIntentSelection: fixture.gateway!.purposeBindingOwner.resolveBindingIntentSelection,
        })).rejects.toMatchObject({ code: 'provider_model_not_found', message: expect.stringMatching(message) });
      } finally { await fixture.cleanup(); }
    });
  });
  it.each(['session', 'execution_run'] as const)('admits %s through managed custody, refuses a missing model, and recovers on a fresh launch', async kind => {
    await withConfiguredDaemonTestHome({ prefix: 'purpose-launch-' }, async ({ homeDir }) => {
      const fixture = await createManagedRunLaunchFixture({ directory: join(homeDir, 'fixture'), happyHomeDir: homeDir,
        physicalGateway: true, connectedAccountModels: [{ id: 'example', name: 'Example' }],
        resolveAccountTarget: async (target, signal) => { signal.throwIfAborted();
          return { account: { service, accountId: 'upstream-account' }, displayName: 'Selected source',
            ...(target.kind === 'group' ? { group: { groupId: target.groupId, generation: 1 } } : {}) }; },
      });
      const unexpected = async (): Promise<never> => { throw new Error('Persisted Provider connection path must not run'); };
      try {
        let selections = 0;
        const connectedServices = { v: 2 as const, bindingsByServiceId: {
          'acme.shared-registry/accounts': kind === 'session'
            ? { source: 'connected' as const, profileId: 'upstream-account' }
            : { source: 'connected' as const, selection: 'group' as const, groupId: 'source-pool' } } };
        const launch = (modelId: string, featureEnabled = true, retainedSource = true) => prepareProviderLaunch({
          selection: selectSource(fixture.agentTargetKey, modelId),
          backendTarget: { kind: 'agent', identity: { pluginId: 'acme.managed-run', localId: 'agent' } },
          machineId: fixture.machineId, agentId: fixture.agentId, previousBinding: null,
          connectedServices: retainedSource ? connectedServices : null,
          featureEnabled, resolvePrerequisites: unexpected, createAuthorizationAttempt: unexpected,
          managedPurposeContext: { lease: fixture.lease, happyHomeDir: homeDir,
            resolveManagedPurposeBindingIntentSelection: async request => { selections++; return await fixture.gateway!.purposeBindingOwner.resolveBindingIntentSelection(request); } },
        });
        expect(await launch('example', false)).toMatchObject({ ok: false, error: { code: 'provider_feature_disabled' } });
        expect(selections).toBe(0);
        expect(await launch('example', true, false)).toMatchObject({ ok: false, error: { code: 'provider_authorization_changed' } });
        expect(selections).toBe(0);
        expect(await launch('missing')).toMatchObject({ ok: false, error: { code: 'provider_model_not_found',
          failureCause: MODEL_NOT_IN_PROVIDER_LIST_CAUSE } });
        const admitted = await launch('example');
        expect(admitted).toMatchObject({ ok: true, kind: 'managedPurpose',
          model: { id: 'example' },
          connectedServices });
        if (!admitted.ok || admitted.kind !== 'managedPurpose') throw new Error('Expected managed purpose');
        const materialized = await admitted.materialize(kind === 'session' ? { kind, sessionId: 'session-purpose' } : { kind, executionRunId: 'run-purpose' });
        expect(materialized).toMatchObject({ ok: true, providerBinding: { source: { kind: 'connected_account', account: { service, accountId: 'upstream-account' } }, model: { id: 'example' } } });
        if (!materialized.ok) throw new Error(JSON.stringify(materialized.error));
        expect(selections).toBe(2);
        const endpoint = materialized.environmentOverlay.find(entry => entry.name === 'RUN_PROVIDER_URL')!.value!;
        const credential = materialized.environmentOverlay.find(entry => entry.name === 'RUN_PROVIDER_TOKEN')!.value!;
        expect(new URL(endpoint).hostname).toBe('127.0.0.1');
        const request = () => fetch(endpoint + '/responses', { method: 'POST', headers: {
          authorization: 'Bearer ' + credential, 'content-type': 'application/json' },
          body: JSON.stringify({ model: materialized.providerBinding.model.id, input: 'managed source request' }) });
        const response = await request();
        expect(response.status).toBe(200);
        expect(await response.text()).toBe('ok');
        expect((await readFile(join(homeDir, 'fixture', 'gateway-inputs'), 'utf8')).trim()).toBe('managed source request');
        expect((await readFile(join(homeDir, 'fixture', 'gateway-starts'), 'utf8')).trim().split('\n')).toHaveLength(1);
        expect(await materialized.revalidateBeforeCommit()).toEqual({ ok: true });
        await materialized.cleanup();
        await expect(request()).rejects.toThrow();
      } finally { await fixture.cleanup(); }
    });
  });
});

it.each([false, true])('retains a managed-purpose materialization transport cause (placement cleanup fails: %s)', async (cleanupFails) => {
  await withConfiguredDaemonTestHome({ prefix: 'purpose-cause-' }, async ({ homeDir }) => {
    const fixture = await createManagedRunLaunchFixture({ directory: join(homeDir, 'fixture'), happyHomeDir: homeDir,
      physicalGateway: true, materializationUrl: 'http://127.0.0.1:0',
      connectedAccountModels: [{ id: 'example', name: 'Example' }] });
    try {
      const unexpected = async (): Promise<never> => { throw new Error('Persisted Provider connection path must not run'); };
      const admitted = await prepareProviderLaunch({
        selection: selectSource(fixture.agentTargetKey, 'example'),
        backendTarget: { kind: 'agent', identity: { pluginId: 'acme.managed-run', localId: 'agent' } },
        machineId: fixture.machineId, agentId: fixture.agentId, previousBinding: null,
        connectedServices: retainedServices,
        featureEnabled: true, resolvePrerequisites: unexpected, createAuthorizationAttempt: unexpected,
        managedPurposeContext: { lease: fixture.lease, happyHomeDir: homeDir,
          resolveManagedPurposeBindingIntentSelection: fixture.gateway!.purposeBindingOwner.resolveBindingIntentSelection },
      });
      expect(admitted).toMatchObject({ ok: true, kind: 'managedPurpose' });
      if (!admitted.ok || admitted.kind !== 'managedPurpose') throw new Error('Expected managed-purpose admission');
      const exposeEndpoint = cleanupFails ? async ({ endpointUrl }: { endpointUrl: string }) => ({
        endpointUrl,
        async cleanup() { throw Object.assign(new Error('Placement endpoint release failed'), { code: 'EIO' }); },
      }) : undefined;
      expect(await admitted.materialize({ kind: 'session', sessionId: 'cause-session' }, exposeEndpoint)).toMatchObject({ ok: false,
        error: { code: 'provider_materialization_failed', failureCause: { errorClass: 'TypeError', errorCode: 'ECONNREFUSED' } } });
    } finally { await fixture.cleanup(); }
  });
});
