import { once } from 'node:events';
import { mkdir, readFile, readdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { buildBackendTargetKeyV2, createPlainSessionOwnerMetadataEnvelopeV1, createSessionOwnerMetadataV1, projectSessionOwnerCompatibilityViewV1, ProviderContributionV1Schema } from '@happier-dev/protocol';
import { resolveProviderConnectedAccountDeclarationsV1 } from '@happier-dev/protocol/providers/contributions';
import { resolveSessionModelSelectionFromMetadata } from '@happier-dev/agents/session/state/metadataReaders';
import { resolveAgentCliOverrideEnvKey } from '@happier-dev/cli-common/agents/resolution';
import type { AgentSessionRuntimeEvent } from '@happier-dev/plugin-sdk/agents/runtime';
import { projectSessionModelTransitionRequestedSelectionV1 } from '@happier-dev/protocol/sessions/control/modelTransitionV1';
import { projectAgentSessionProviderBindingV1 } from '@happier-dev/protocol/providers/sessions/bindingMetadataV1';
import { createSessionModelIntentCandidate } from '@/agent/runtime/identity/metadata/ownerRuntimeFacts';
import { ProviderEnforcedPermissionHandler } from '@/agent/permissions/providerEnforced/handler';
import { runInHostedSessionScope } from '@/agent/runtime/lifecycle/hostedSessionScope';
import {
  createExternalContributionFixtures,
  createLease,
  createNativeAgentRuntimeSessionPlanFixture,
  createSessionHostServiceOwners,
} from '@/agent/runtime/registry/engineRegistry/nativeAgentSession.composed.testkit';
import { createSessionProviderInputConsumer } from '@/agent/runtime/session/input/sessionProviderInputConsumer';
import { createSessionModelTransitionRpc } from '@/agent/runtime/session/loop/createSessionModelTransitionRpc';
import { RunnerDaemonPluginServiceOperationV1Schema } from '@/agent/runtime/session/process/agentRuntimeDaemonPluginServicesProtocol';
import { prepareRunnerProviderBindingReplacement } from '@/agent/runtime/session/process/runnerDaemonPluginServices';
import { MessageQueue2 } from '@/agent/runtime/modeMessageQueue';
import { createRuntimeOverrideSynchronizers, createRuntimeOverrideTarget } from '@/agent/runtime/createRuntimeOverrideSynchronizers';
import { combinePermissionModeQueuedPrompts, type PermissionModeQueuedPrompt, type PermissionModeQueuedPromptMode } from '@/agent/runtime/permissions/queuedPrompt';
import { runPermissionModePromptLoop } from '@/agent/runtime/runPermissionModePromptLoop';
import { createSessionProviderInputConsumerSessionAdapter } from '@/agent/runtime/waitForNextPermissionModeMessage';
import { prepareRunnerProviderTransition } from '@/daemon/spawn/prepareRunnerProviderTransition';
import { prepareDaemonProviderLaunch } from '@/daemon/spawn/prepareDaemonProviderLaunch';
import { prepareDaemonSpawnChildEnvironment } from '@/daemon/spawn/prepareDaemonSpawnChildEnvironment';
import { withConfiguredDaemonTestHome } from '@/daemon/testkit/fakeDaemonLifecycle.testkit';
import { createManagedRunLaunchFixture, MANAGED_RUN_FIXTURE_NATIVE_HOME_ENV } from '@/providers/lifecycle/managedRunLaunch.testkit';
import { createProviderLaunchResourceScope } from '@/providers/lifecycle/resourceScope';
import { createRuntimeProviderModelManagementServices } from '@/providers/modelManagement/runtimeServices';
import {
  assertProviderBindingHandoffMatchesSelection,
  consumeProviderBindingLaunchHandoffFromEnvironments,
  HAPPIER_PROVIDER_BINDING_LAUNCH_MATERIALIZATION_V1_ENV_KEY,
  serializeProviderBindingLaunchHandoffForEnv,
  type ProviderBindingLaunchHandoffV1,
} from '@/plugins/runtime/providerBindings/handoff';
import { buildPluginSessionBindingInput } from '@/plugins/runtime/runtimeCore/plugin/sessionLaunch';
import { createSessionModelTransitionCoordinator, type AuthorizedSessionModelTransitionTarget } from '@/providers/sessions/sessionModelTransitionCoordinator';
import { authorizeSessionModelTransitionProviderTargetWithLease, createSessionModelTransitionAuthorizer } from '@/providers/sessions/authorizeSessionModelTransitionTarget';
import { createProviderRedactionLease } from '@/providers/spawn/redaction';
import { createInvocationSavedSecretOperationContextV1 } from '@/settings/secrets/savedSecretOperationContext';
import { createTestMetadata } from '@/testkit/backends/sessionMetadata';
import { createMutableApiSessionClientFixture } from '@/testkit/backends/sessionFixtures';
import { writeExecutableShim } from '@/testkit/fs/executableShim';
import { MessageBuffer } from '@/ui/ink/messageBuffer';

const { fetchSessionById, patchSessionMetadataEnvelopeTuple, fetchAccountEncryptionCurrentness, callSessionRpc } = vi.hoisted(() => ({
  fetchSessionById: vi.fn(), patchSessionMetadataEnvelopeTuple: vi.fn(), fetchAccountEncryptionCurrentness: vi.fn(), callSessionRpc: vi.fn(),
}));
vi.mock('node:dns/promises', async importOriginal => ({
  ...await importOriginal<typeof import('node:dns/promises')>(),
  lookup: async (hostname: string) => {
    if (hostname !== 'example.test') throw new Error('Unexpected external DNS lookup');
    return [{ address: '93.184.216.34', family: 4 }];
  },
}));
// The Home transport is the boundary for both the Session record and the running Session RPC.
vi.mock('@/session/transport/http/sessionsHttp', async importOriginal => ({
  ...await importOriginal<typeof import('@/session/transport/http/sessionsHttp')>(),
  fetchSessionById, fetchSessionByIdCompat: fetchSessionById, patchSessionMetadataEnvelopeTuple,
}));
vi.mock('@/api/client/accountEncryptionCurrentness', async importOriginal => ({
  ...await importOriginal<typeof import('@/api/client/accountEncryptionCurrentness')>(), fetchAccountEncryptionCurrentness,
}));
vi.mock('@/session/transport/rpc/sessionRpc', () => ({ callSessionRpc }));
import { setSessionModel } from './setSessionModel';

const purpose = { consumer: { pluginId: 'acme.shared-registry', localId: 'gateway' }, purpose: 'upstream' };
const accountModels: Readonly<Record<string, readonly string[]>> = {
  'first-account': ['shared', 'first-only'],
  'second-account': ['shared', 'second-only'],
};

it.each([
  { route: 'own environment-only account', nativeFiles: false, startedBy: 'terminal', bundledAgent: null },
  { route: 'member native-file account', nativeFiles: true, startedBy: 'terminal', bundledAgent: null },
  { route: 'App-started Pi with its own gateway account', nativeFiles: false, startedBy: 'daemon', bundledAgent: 'pi' },
  { route: 'App-started Oh My Pi with its own gateway account', nativeFiles: false, startedBy: 'daemon', bundledAgent: 'ohMyPi' },
] as const)('preserves the Session binding and its custody for $route', async ({ nativeFiles, startedBy, bundledAgent }) => {
  const sessionEnvironment: NodeJS.ProcessEnv = {};
  await withConfiguredDaemonTestHome({ prefix: 'session-account-model-',
    env: { [MANAGED_RUN_FIXTURE_NATIVE_HOME_ENV]: undefined, PI_CODING_AGENT_DIR: undefined } }, ({ homeDir }) => runInHostedSessionScope({ environment: sessionEnvironment }, async () => {
    const nativeHomeKey = bundledAgent ? 'PI_CODING_AGENT_DIR' : MANAGED_RUN_FIXTURE_NATIVE_HOME_ENV;
    const nativeHome = join(homeDir, 'custodian-native');
    const processEnv: NodeJS.ProcessEnv = { [nativeHomeKey]: nativeHome };
    await mkdir(nativeHome);
    sessionEnvironment[nativeHomeKey] = nativeHome;
    process.env[nativeHomeKey] = nativeHome;
    if (bundledAgent) {
      // The daemon performs its actual CLI prerequisite check. Only the vendor executable is a stand-in.
      const executableName = bundledAgent === 'pi' ? 'pi' : 'omp';
      processEnv[resolveAgentCliOverrideEnvKey(bundledAgent)] = await writeExecutableShim({
        dir: homeDir,
        fileName: process.platform === 'win32' ? executableName + '.cmd' : executableName,
        contents: process.platform === 'win32' ? '@echo off\r\necho 1.0.0\r\n' : '#!/bin/sh\necho 1.0.0\n',
      });
    }
    let accountOf: (capability: unknown) => string | null = () => null;
    const requests: { account: string | null; model: string; input: string }[] = [];
    const upstream = createServer(async (request, response) => {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const { model, input } = JSON.parse(Buffer.concat(chunks).toString()) as { model: string; input: string };
      requests.push({ account: accountOf(request.headers['x-fixture-capability']), model, input });
      response.writeHead(200).end('answered');
    });
    upstream.listen(0, '127.0.0.1');
    await once(upstream, 'listening');
    const address = upstream.address();
    if (!address || typeof address === 'string') throw new Error('Expected TCP Provider fixture');
    const installed = await createManagedRunLaunchFixture({ directory: join(homeDir, 'fixture'), happyHomeDir: homeDir,
      physicalGateway: true, sourceEnvelopeTransport: 'cpx-v1', upstreamUrl: `http://127.0.0.1:${address.port}/responses`,
      externalProvider: !nativeFiles, credentiallessProvider: !nativeFiles,
      connectedAccountModels: [{ id: 'shared', name: 'Shared' }],
      ...(bundledAgent ? { secondaryGatewayEndpoint: true, includeBundledDeclarations: true } : {}),
      ...(nativeFiles ? { materializeInNativeHome: true, materializationFiles: [{ relativePath: 'models.json', utf8: '{}' }] } : {}),
    });
    const fixture = bundledAgent ? { ...installed, agentId: bundledAgent,
      agentTargetKey: buildBackendTargetKeyV2({ kind: 'backend', backendId: bundledAgent }) } : installed;
    const gateway = fixture.gateway!;
    accountOf = capability => {
      const target = gateway.requestAuthRegistry.authenticate(capability)?.resolvePurposeUse(purpose)?.binding.target;
      return target?.kind === 'account' ? target.account.accountId : null;
    };
    const registry = { ...fixture.lease.registry, contributes: { ...fixture.lease.registry.contributes,
      providersByContributionKey: new Map([...fixture.lease.registry.contributes.providersByContributionKey].map(([key, row]) => {
        if (row.identity.pluginId !== gateway.pluginId) return [key, row];
        const definition = ProviderContributionV1Schema.parse({ ...row.definition,
          connectedAccounts: row.definition.connectedAccounts?.map(family => ({ ...family,
            catalogObservation: { agent: fixture.lease.registry.contributes.agentDefinitionsById.get(fixture.agentId)!.identity } })) });
        return [key, { ...row, definition,
          connectedAccountDeclarations: resolveProviderConnectedAccountDeclarationsV1({ identity: row.identity, definition }) }];
      })),
    } };
    const lease = { ...fixture.lease, registry };
    const catalogs = createRuntimeProviderModelManagementServices({ machineId: fixture.machineId,
      acquireRuntimeLease: async () => lease, featureGate: { isEnabled: () => true },
      getAccountSettingsSnapshot: () => fixture.snapshot,
      resolveManagedPurposeBindingIntentSelection: gateway.purposeBindingOwner.resolveBindingIntentSelection,
      modelSettingsMutation: async (): Promise<never> => { throw new Error('Unexpected catalog mutation'); },
      // The vendor's own model listing is the external boundary: each account has its own.
      invokeConnectedAccountNativeModels: async request => {
        const asked = JSON.stringify(request.params);
        const account = Object.keys(accountModels).find(id => asked.includes(`"${id}"`));
        if (!account) throw new Error('Expected an exact account listing');
        return { ok: true, result: { agentId: fixture.agentId, source: 'dynamic', supportsFreeform: false,
          availableModels: accountModels[account]!.map(id => ({ id, name: id })) } };
      },
    });
    const connectedServices = { v: 2 as const, bindingsByServiceId: {
      'acme.shared-registry/accounts': { source: 'connected' as const, profileId: 'second-account' } } };
    const chosen = { source: 'connected_account' as const, purpose, endpointTemplateId: startedBy === 'daemon' ? 'api-secondary' : 'api',
      agentTargetKey: fixture.agentTargetKey, modelId: 'shared' };
    const converted = createSessionOwnerMetadataV1({ metadata: { flavor: fixture.agentId, connectedServices,
      modelSelectionIntentV2: { v: 2, updatedAt: 10, ref: chosen } } });
    if (!converted.ok) throw new Error(JSON.stringify(converted));
    const rawSession = { id: 'cmwdryqwk00inmcwxg5822z0k', active: false, activeAt: 1,
      metadataLayoutVersion: 1, encryptionMode: 'plain', metadata: JSON.stringify({ v: 1 }), metadataVersion: 1,
      ownerMetadata: createPlainSessionOwnerMetadataEnvelopeV1(converted.ownerMetadata), ownerMetadataVersion: 1,
      agentState: null, agentStateVersion: 0 };
    fetchSessionById.mockResolvedValue(rawSession);
    fetchAccountEncryptionCurrentness.mockResolvedValue({ mode: 'plain', version: 1,
      signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1 });
    patchSessionMetadataEnvelopeTuple.mockResolvedValue({ success: true,
      sharedMetadata: { version: 2 }, ownerMetadata: { version: 2 }, agentState: { version: 1 } });
    const resources = createProviderLaunchResourceScope();
    const replacementScopes = new Map<string, ReturnType<typeof createProviderLaunchResourceScope>>();
    const redaction = createProviderRedactionLease({ values: [] });
    const backendTarget = { kind: 'backend' as const, backendId: fixture.agentId };
    const launchInput = {
      options: { directory: homeDir, backendTarget, machineId: fixture.machineId, connectedServices },
      effectiveBackendTarget: backendTarget, catalogAgentId: fixture.agentId,
      profileEnvironmentVariables: {}, daemonSpawnHooks: null, persistedProviderBinding: null,
      normalizedExistingSessionId: rawSession.id, processEnv, accountSettingsSnapshot: fixture.snapshot,
      providerRuntimeHomeDir: homeDir, resolveProvidersFeatureEnabled: () => true,
      resolveManagedPurposeBindingIntentSelection: gateway.purposeBindingOwner.resolveBindingIntentSelection,
      readModelProjection: catalogs.projectModels,
      pluginRuntimeLease: { currentRegistry: registry, acquire: async () => lease, release: async () => {} },
      launchResourceScope: resources,
    };
    // Each launch reads the choice the Session kept, as Home stored it.
    const change = async (modelId: string) => {
      patchSessionMetadataEnvelopeTuple.mockClear();
      await expect(setSessionModel({ credentials: { token: 'fixture', encryption: null },
        idOrPrefix: 'cmwdryqwk00inmcwxg5822z0k', modelId })).resolves.toMatchObject({ ok: true, status: 'intent_updated' });
      const kept = resolveSessionModelSelectionFromMetadata(projectSessionOwnerCompatibilityViewV1({
        sharedMetadata: { v: 1 }, ownerMetadata: patchSessionMetadataEnvelopeTuple.mock.calls[0]?.[0]?.patch.ownerMetadata.v }), fixture.agentTargetKey);
      if (!kept) throw new Error('Expected a stored model choice');
      return kept;
    };
    try {
      const unavailable = await change('first-only');
      const other = await prepareDaemonProviderLaunch({ ...launchInput, modelSelection: unavailable });
      expect.soft(other).toMatchObject({ ok: false,
        result: { errorDetail: { providerError: { code: 'provider_model_not_found' } } } });

      const kept = await change('shared');
      if (kept.v !== 2 || kept.ref.source !== 'connected_account') throw new Error('Expected the stored Connected Account model');
      const prepared = await prepareDaemonProviderLaunch({ ...launchInput, modelSelection: kept });
      if (!prepared.ok || !prepared.managedPurpose) throw new Error('Expected the Session account to serve the new model');
      const child = await prepareDaemonSpawnChildEnvironment({
        options: { ...prepared.options, existingSessionId: rawSession.id },
        effectiveModelSelection: kept, terminal: undefined, resolvedAgentId: fixture.agentId,
        profileEnvironmentVariables: {}, daemonSpawnHooks: null, pluginRuntimeRegistry: fixture.lease.registry,
        processEnv, connectedServiceAuth: null, connectedServiceMaterializationIdentity: null,
        providerBindingAttempt: null, managedPurpose: prepared.managedPurpose,
        providerAgentTargetKey: prepared.agentTargetKey, providerDiagnosticRedactionLease: redaction,
        launchResourceScope: resources });
      if (!child.ok) throw new Error(JSON.stringify(child.result));
      const daemonHandoff = child.spawnEnvironment.providerBindingLaunchHandoff;
      if (!daemonHandoff) throw new Error('Expected the daemon’s Connected Account launch');
      const initialHandoff = consumeProviderBindingLaunchHandoffFromEnvironments([{
        [HAPPIER_PROVIDER_BINDING_LAUNCH_MATERIALIZATION_V1_ENV_KEY]: serializeProviderBindingLaunchHandoffForEnv(daemonHandoff),
      }]);
      const connectedAccountBinding = initialHandoff?.connectedAccountBinding;
      expect(initialHandoff).toMatchObject({ connectedAccountBinding: { target: { kind: 'account',
        account: { accountId: 'second-account' } } }, providerBinding: {
        source: { kind: 'connected_account', account: { accountId: 'second-account' } }, model: { id: 'shared' } } });
      const send = async (url: string, token: string, path: string, model: string, input: string) => {
        const response = await fetch(url + path, { method: 'POST', headers: {
          authorization: 'Bearer ' + token, 'content-type': 'application/json',
        }, body: JSON.stringify({ model, input }) });
        expect(await response.text()).toBe('answered');
      };
      if (!initialHandoff?.selection || !connectedAccountBinding) throw new Error('Expected the runner’s Connected Account launch');
      const replacement = (selection: Parameters<typeof prepareRunnerProviderBindingReplacement>[0]['selection'],
        options = child.trackedSpawnOptions, signal = new AbortController().signal) => prepareRunnerProviderBindingReplacement({
        selection, signal,
        dispatch: async rawOperation => {
          const operation = RunnerDaemonPluginServiceOperationV1Schema.parse(JSON.parse(JSON.stringify(rawOperation)));
          if (operation.kind === 'plugin_services.close_v1') {
            await replacementScopes.get(operation.invocationId)?.retire();
            replacementScopes.delete(operation.invocationId);
            return;
          }
          if (operation.kind !== 'plugin_services.prepare_v1' || !operation.providerTransition) {
            throw new Error('Expected a Provider replacement from the runner');
          }
          const selection = operation.providerTransition;
          const replacementResources = createProviderLaunchResourceScope();
          replacementScopes.set(operation.invocationId, replacementResources);
          const providerTransition = await prepareRunnerProviderTransition({
            ...launchInput, options,
            ...('connectedAccountBinding' in selection ? {
              modelSelection: { v: 2, updatedAt: 20, ref: selection.connectedAccountSelection },
              connectedAccountBinding: selection.connectedAccountBinding,
            } : { modelSelection: { v: 1, updatedAt: 20, ref: selection } }),
            launchResourceScope: replacementResources, memberLaunch: nativeFiles,
            ...(nativeFiles ? { isolatedNativeHomeSourceRoot: null } : {}),
          });
          return JSON.parse(JSON.stringify({ providerTransition }));
        },
      });
      if (nativeFiles) {
        const changed = await change('second-only');
        if (changed.v !== 2 || changed.ref.source !== 'connected_account') throw new Error('Expected a Connected Account model');
        const materializedDir = join(homeDir, 'providers', 'materialized');
        const before = (await readdir(materializedDir)).sort();
        await expect(replacement({ connectedAccountSelection: changed.ref, connectedAccountBinding })).rejects.toMatchObject({
          code: 'provider_switch_unsupported',
        });
        expect((await readdir(materializedDir)).sort()).toEqual(before);
        return;
      }
      await expect(replacement({ connectedAccountSelection: initialHandoff.selection, connectedAccountBinding }, {
        ...child.trackedSpawnOptions, connectedServices: { v: 2, bindingsByServiceId: {
          'acme.shared-registry/accounts': { source: 'connected', profileId: 'first-account' },
        } },
      })).rejects.toMatchObject({ code: 'provider_binding_changed' });

      const targetFromHandoff = (handoff: ProviderBindingLaunchHandoffV1): AuthorizedSessionModelTransitionTarget => {
        if (!handoff.selection || !handoff.connectedAccountBinding) throw new Error('Expected a Connected Account model');
        const selection = projectSessionModelTransitionRequestedSelectionV1(handoff.selection);
        assertProviderBindingHandoffMatchesSelection({ selection, connectedAccountSelection: handoff.selection, handoff });
        return { selection, policy: 'live', providerBinding: handoff.providerBinding,
          connectedAccountSelection: handoff.selection, connectedAccountBinding: handoff.connectedAccountBinding,
          sessionBindingMetadata: null, runtimeBindingBasis: null, revalidateBeforeEffect: async () => true };
      };
      const session = createMutableApiSessionClientFixture({ sessionId: rawSession.id,
        metadata: createTestMetadata({ modelSelectionIntentV2: kept }), overrides: {
          enqueueSessionEventCommitted: async () => ({ persisted: true, delivered: false }),
          enqueueAgentMessageCommitted: async () => ({ persisted: true, delivered: false }),
        } });
      const conversationId = 'retained-native-conversation';
      const nativeOpens: { kind: string; model: string }[] = [];
      const nativeInputs: string[] = [];
      const namedProviderInputs: string[] = [];
      const namedConnectionId = fixture.providerSettings.connections[0]!.id;
      const { backend } = createExternalContributionFixtures(fixture.agentId);
      const agent = registry.contributes.agentDefinitionsById.get(fixture.agentId);
      if (!agent?.identity) throw new Error('Expected the installed fixture Agent identity');
      const bindingProtocols: string[] = [];
      const plan = await createNativeAgentRuntimeSessionPlanFixture({
        agent, backend: { ...backend, pluginId: agent.identity.pluginId,
          ...(bundledAgent ? { provenance: 'first_party' as const, source: { kind: 'bundled' as const } } : {}) },
        lease: { ...createLease(fixture.agentId), pluginId: agent.identity.pluginId, localAgentId: agent.identity.localId },
        createSessionHostServiceOwners,
        sessionCapabilities: { open: ['create', 'resume'], delivery: ['newTurn'], cancel: false },
        sessionInput: buildPluginSessionBindingInput({ credentials: { token: 'fixture', encryption: null },
          directory: homeDir, backendTarget, modelSelection: kept, startedBy,
          resolveLateEnvironment: async () => ({ environmentVariables: { ...child.extraEnvForChild,
            [HAPPIER_PROVIDER_BINDING_LAUNCH_MATERIALIZATION_V1_ENV_KEY]: serializeProviderBindingLaunchHandoffForEnv(daemonHandoff) },
            unsetEnvironmentVariables: [], sensitiveEnvironmentVariableNames: [] }), }),
        prepareProviderBindingReplacement: ({ selection, signal }) => replacement(selection, child.trackedSpawnOptions, signal),
        runtime: { sessions: { async open(request, context) {
          const model = request.providerBinding?.model.id ?? request.configuration.model.value;
          const launchEnvironment = request.launchEnvironment?.values;
          if (!model || !launchEnvironment) throw new Error('Expected the native model and launch environment');
          const providerBinding = request.providerBinding;
          if (bundledAgent) {
            if (providerBinding?.materialization.kind !== 'configFile') throw new Error('Expected the bundled Agent Provider files');
            bindingProtocols.push(providerBinding.upstream.protocol);
            const { rootPath, relativePaths } = providerBinding.materialization;
            expect(await readFile(join(rootPath, relativePaths[0]!), 'utf8')).toContain(model);
          }
          if (model === 'default') {
            expect(request.providerBinding).toBeUndefined();
            expect(launchEnvironment.RUN_PROVIDER_URL).toBeUndefined();
            expect(launchEnvironment.RUN_PROVIDER_TOKEN).toBeUndefined();
          }
          if (model === 'example') {
            expect(request.providerBinding?.model.id).toBe('example');
            expect(launchEnvironment.RUN_PROVIDER_URL).toBe('https://example.test/v1');
            expect(launchEnvironment.RUN_PROVIDER_TOKEN).toBeUndefined();
          }
          if (request.kind === 'resume') expect(request.providerSessionId).toBe(conversationId);
          nativeOpens.push({ kind: request.kind, model });
          const models = context.session.services.models.bind({
            read: () => ({ models: null, currentModelId: model }), subscribe: () => ({ dispose() {} }),
          });
          let listener: ((event: AgentSessionRuntimeEvent) => void) | undefined;
          let sequence = 0;
          return {
            async send(input) {
              if (model === 'default') nativeInputs.push(input.input.text);
              else if (model === 'example') namedProviderInputs.push(input.input.text);
              else if (bundledAgent && providerBinding) {
                const token = launchEnvironment[bundledAgent === 'pi'
                  ? 'HAPPIER_PI_PROVIDER_API_KEY' : 'HAPPIER_OH_MY_PI_PROVIDER_API_KEY'];
                const { protocol, normalizedUrl } = providerBinding.upstream;
                await send(normalizedUrl, token!, protocol === 'openai-chat' ? '/chat/completions' : '/responses', model, input.input.text);
              } else await send(launchEnvironment.RUN_PROVIDER_URL!, launchEnvironment.RUN_PROVIDER_TOKEN!, '/responses', model, input.input.text);
              const emit = (event: Record<string, unknown>) => listener?.({ sessionId: context.session.id,
                emittedAtMs: ++sequence, sequence, ...event } as AgentSessionRuntimeEvent);
              emit({ kind: 'provider-session-id', providerSessionId: conversationId });
              emit({ kind: 'input-accepted', inputIds: input.inputIds, delivery: input.delivery });
              if (input.delivery.kind === 'newTurn') {
                emit({ kind: 'turn-start', turnId: input.delivery.turnId, startedBy: 'host' });
                emit({ kind: 'turn-complete', turnId: input.delivery.turnId });
              }
              return { status: 'admitted' };
            },
            watch(value) { listener = value; return { dispose() { listener = undefined; } }; },
            async dispose() { models.dispose(); },
          };
        } } },
      });
      const permissionHandler = new ProviderEnforcedPermissionHandler(session, { logPrefix: '[ConnectedAccountModel]' });
      const { operations: runtime } = await plan.config.createSessionRuntime({
        directory: homeDir, metadata: session.getMetadataSnapshot() ?? createTestMetadata(), machineId: fixture.machineId,
        agentTargetKey: fixture.agentTargetKey, providerBindingLaunchHandoff: initialHandoff,
        session, transcriptSession: session, messageBuffer: new MessageBuffer(), mcpServers: {},
        permissionHandler,
        getPermissionMode: () => 'default', memoryRecallGuidanceEnabled: false, runnerProcessIdentity: null,
        startupModelSelection: null, runWithTerminalModelSelection: async () => { throw new Error('Expected a remote Session'); },
      });
      const queue = new MessageQueue2<PermissionModeQueuedPromptMode, PermissionModeQueuedPrompt>(
        mode => mode.permissionMode, { batcher: combinePermissionModeQueuedPrompts });
      const input = createSessionProviderInputConsumer({ messageQueue: queue,
        session: createSessionProviderInputConsumerSessionAdapter(session),
        reconcileWhenEmpty: 'skip', refreshBeforeQueuedBatch: false });
      const admission = (epochId: string) => ({ kind: 'action_required' as const, reason: 'generation_pending' as const,
        serviceId: 'host-runtime', groupId: 'model-transition', epochId });
      const savedSecretOperationContext = createInvocationSavedSecretOperationContextV1({
        credentials: { token: 'run-account', encryption: null },
        snapshot: fixture.snapshot, serverHttpBaseUrl: 'http://127.0.0.1', isCurrent: async () => true,
      });
      const transitionIdentity = { sessionId: rawSession.id, machineId: fixture.machineId, agentId: fixture.agentId,
        agentTargetKey: fixture.agentTargetKey };
      const authorizer = createSessionModelTransitionAuthorizer({
        ...transitionIdentity,
        nativeModelApplyPolicy: 'restart_session',
        readActiveTarget: (): AuthorizedSessionModelTransitionTarget => coordinator.readActiveTarget(),
        authorizeProviderTarget: (input, signal) => authorizeSessionModelTransitionProviderTargetWithLease({
          ...transitionIdentity, signal, input, lease, savedSecretOperationContext, readModelProjection: catalogs.projectModels,
        }),
      });
      const coordinator = createSessionModelTransitionCoordinator({
        runId: 'connected-account-host', agentTargetKey: fixture.agentTargetKey,
        initialActiveTarget: targetFromHandoff(initialHandoff), initialActiveTargetConfirmed: true, startedInTerminal: startedBy === 'terminal',
        getRuntimeLifetimeSignal: runtime.getRuntimeLifetimeSignal,
        readModelSelectionIntent: () => resolveSessionModelSelectionFromMetadata(session.getMetadataSnapshot(), fixture.agentTargetKey) ?? null,
        isCurrentRun: () => true, checkCurrentPublisherAuthority: async () => true,
        authorize: authorizer,
        publishIntent: async (selection, expected) => {
          const candidate = createSessionModelIntentCandidate({ selection, expected, notBefore: 20 }, undefined);
          session.updateMetadata(metadata => candidate.update(metadata ?? createTestMetadata()));
          const state = candidate.readState();
          return { accepted: state.accepted, updatedAt: state.updatedAt ?? 0 };
        },
        applyRuntime: async target => ({ status: target.selection.modelId === runtime.models?.read().currentModelId ? 'applied' : 'failed' }),
        publishActive: async () => {}, revokeActiveSelectionProof: async () => {},
        fencePromptAdmission: async epochId => { await input.enforceProviderInputAdmission(admission(epochId)); },
        clearPromptAdmission: async epochId => { await input.clearProviderInputAdmission(admission(epochId)); },
        transferPromptAdmission: (epochId, opts) => input.runProviderInputDispatchFromAdmission({ admission: admission(epochId), ...opts }),
      });
      runtime.setRuntimeReplacementLifecycle?.({
        beforeReplacement: async () => {}, onSuccessorBound: () => {}, onSuccessorUsable: async () => {},
        readPersonalModelSelection: coordinator.readReplacementPersonalModelSelection,
        onSuccessorProviderBindingAdmitted: async handoff => {
          if (handoff.selection) {
            expect(handoff).toMatchObject({ connectedAccountBinding, providerBinding: {
              source: { kind: 'connected_account', account: { accountId: 'second-account' } },
            } });
            await coordinator.admitReplacementTarget(targetFromHandoff(handoff));
          } else {
            expect(handoff.sessionBindingMetadata?.connectionId).toBe(namedConnectionId);
            await coordinator.admitReplacementTarget(authorizer.bindCurrentAuthorizationProof({ ...coordinator.readReplacementTarget(),
              providerBinding: projectAgentSessionProviderBindingV1({ metadata: handoff.sessionBindingMetadata, materialization: handoff.materialization }),
              sessionBindingMetadata: handoff.sessionBindingMetadata ?? null,
              runtimeBindingBasis: handoff.sessionBindingMetadata?.runtimeBindingBasis ?? null,
            }));
          }
        },
      });
      try {
        fetchSessionById.mockResolvedValue({ ...rawSession, active: true });
        const modelRpc = createSessionModelTransitionRpc({ signal: new AbortController().signal,
          readAuthorityPreparation: async () => ({ status: 'claimed' }) });
        modelRpc.settle(coordinator);
        callSessionRpc.mockImplementation(async ({ request }) => modelRpc.handler(JSON.parse(JSON.stringify(request))));
        if (startedBy === 'daemon') {
          const projection = await catalogs.projectModels({ machineId: fixture.machineId, agentTargetKey: fixture.agentTargetKey,
            connectedServices, includeSavedConnections: true });
          if (projection.status === 'error') throw new Error(JSON.stringify(projection.error));
          // A running Session keeps the saved endpoint for the old model. The same account offers the next
          // model under the gateway's first compatible endpoint, just as in the App model picker.
          const row = projection.groups.flatMap(group => group.rows).find(row =>
            'source' in row.ref && row.ref.source === 'connected_account' && row.ref.modelId === 'second-only');
          const picked = row?.ref;
          if (!picked || !('source' in picked) || picked.source !== 'connected_account' || !row?.gatewaySlots?.[0]) {
            throw new Error('The model catalog did not offer another model on the account');
          }
          expect(picked.endpointTemplateId).toBe('api');
          expect(row.gatewaySlots[0]).toEqual(connectedAccountBinding);
          const abort = new AbortController();
          const failures: unknown[] = [];
          let ready = 0;
          queue.push({ text: 'first message', localId: 'first' }, { permissionMode: 'default' });
          await runPermissionModePromptLoop({
            providerName: fixture.agentId, agentMessageType: bundledAgent ?? 'codex', explicitPermissionMode: undefined,
            session, messageQueue: queue, inputConsumer: input, permissionHandler, runtime,
            createOverrideSynchronizer: isStarted => createRuntimeOverrideSynchronizers({
              agentTargetKey: fixture.agentTargetKey, session, isStarted,
              runtime: createRuntimeOverrideTarget({ runtime,
                transitionModelSelection: (selection, source) => coordinator.submit(selection, { source }) }),
            }),
            transitionModelSelectionBeforePrompt: (selection, runWithActiveSelection, restartRuntime) =>
              coordinator.submit(selection, { source: 'prompt', runWithActiveSelection, restartRuntime }),
            readArmedModelSelection: coordinator.readArmedSelection,
            readActiveModelSelection: coordinator.readEffectiveModelSelection,
            messageBuffer: new MessageBuffer(), shouldExit: () => abort.signal.aborted, getAbortSignal: () => abort.signal,
            keepAlive() {}, setThinking() {},
            async sendReady() {
              if (++ready !== 1) { abort.abort(); return; }
              expect(runtime.readSessionIdentity().sessionId).toBe(conversationId);
              await expect.soft(setSessionModel({ credentials: { token: 'fixture', encryption: null },
                idOrPrefix: rawSession.id, modelSelection: picked, connectedAccountBinding: row.gatewaySlots?.[0],
                applyTiming: 'next_prompt' })).resolves.toMatchObject({ ok: true, status: 'armed' });
              queue.push({ text: 'next message', localId: 'second' }, { permissionMode: 'default' });
            },
            currentPermissionModeUpdatedAt: 0, setCurrentPermissionMode() {}, setCurrentPermissionModeUpdatedAt() {},
            formatPromptErrorMessage: String, registerProviderAcceptedEffect: () => undefined,
            onPromptFailure: async error => { failures.push(error); },
          });
          expect(failures).toEqual([]);
          expect(coordinator.readEffectiveModelSelection()).toEqual(picked);
          expect(bindingProtocols).toEqual(['openai-chat', 'openai-responses']);
          expect(nativeOpens).toEqual([{ kind: 'create', model: 'shared' }, { kind: 'resume', model: 'second-only' }]);
          expect(requests).toEqual([
            { account: 'second-account', model: 'shared', input: 'first message' },
            { account: 'second-account', model: 'second-only', input: 'next message' },
          ]);
          return;
        }
        await runtime.sendTurnPrompt('first message', { localId: 'first', turnId: 'first' });
        const resumeId = runtime.readSessionIdentity().sessionId;
        expect(resumeId).toBe(conversationId);
        if (!resumeId) throw new Error('Expected the original native conversation identity');
        await expect(setSessionModel({ credentials: { token: 'fixture', encryption: null },
          idOrPrefix: rawSession.id, modelSelection: { ...initialHandoff.selection, modelId: 'second-only' },
          connectedAccountBinding, applyTiming: 'next_prompt' })).resolves.toMatchObject({ ok: true, status: 'armed' });
        const prompt = async (id: string, text: string) => {
          const intent = resolveSessionModelSelectionFromMetadata(session.getMetadataSnapshot(), fixture.agentTargetKey);
          if (!intent) throw new Error('Expected a stored model pick');
          return coordinator.submit(intent.ref, { source: 'prompt',
            restartRuntime: { required: false,
              run: () => runtime.resetOrDisposeRuntime(undefined, { kind: 'resume', providerSessionId: resumeId }) },
            runWithActiveSelection: async transfer => { await transfer({
              abortSignal: new AbortController().signal,
              dispatch: () => runtime.sendTurnPrompt(text, { localId: id, turnId: id }),
            }); },
          });
        };
        await expect(prompt('second', 'next message')).resolves.toMatchObject({ ok: true, activeSelection: { modelId: 'second-only' } });
        await expect(setSessionModel({ credentials: { token: 'fixture', encryption: null }, idOrPrefix: rawSession.id,
          modelId: 'default', providerConnectionId: null,
          applyTiming: 'next_prompt',
        })).resolves.toMatchObject({ status: 'restart_required' });
        await expect(prompt('native', 'native message')).resolves.toMatchObject({ ok: true, activeSelection: { modelId: 'default' } });
        await expect(setSessionModel({ credentials: { token: 'fixture', encryption: null }, idOrPrefix: rawSession.id,
          modelSelection: initialHandoff.selection, connectedAccountBinding, applyTiming: 'next_prompt',
        })).resolves.toMatchObject({ ok: true, status: 'armed' });
        const returned = await prompt('return', 'return to gateway');
        expect(returned, JSON.stringify(returned)).toMatchObject({ ok: true, activeSelection: { modelId: 'shared' } });
        await expect(setSessionModel({ credentials: { token: 'fixture', encryption: null }, idOrPrefix: rawSession.id,
          modelId: 'example', providerConnectionId: namedConnectionId, applyTiming: 'next_prompt',
        })).resolves.toMatchObject({ status: 'restart_required' });
        const named = await prompt('named', 'send to named Provider');
        expect(named, JSON.stringify(named)).toMatchObject({ ok: true, activeSelection: { modelId: 'example' } });
        await expect(setSessionModel({ credentials: { token: 'fixture', encryption: null }, idOrPrefix: rawSession.id,
          modelSelection: initialHandoff.selection, connectedAccountBinding, applyTiming: 'next_prompt',
        })).resolves.toMatchObject({ ok: true, status: 'armed' });
        const back = await prompt('back', 'back from named Provider');
        expect(back, JSON.stringify(back)).toMatchObject({ ok: true, activeSelection: { modelId: 'shared' } });

        await expect(setSessionModel({ credentials: { token: 'fixture', encryption: null }, idOrPrefix: rawSession.id,
          modelId: 'unavailable-on-provider', providerConnectionId: namedConnectionId,
          applyTiming: 'next_prompt',
        })).resolves.toMatchObject({ status: 'restart_required' });
        const refused = await prompt('refused', 'retry this message');
        expect(refused, JSON.stringify(refused)).toMatchObject({ ok: false, promptInputRejectedBeforeDispatch: true });
        await expect(setSessionModel({ credentials: { token: 'fixture', encryption: null }, idOrPrefix: rawSession.id,
          modelSelection: initialHandoff.selection, connectedAccountBinding, applyTiming: 'next_prompt',
        })).resolves.toMatchObject({ ok: true, status: 'armed' });
        const retried = await prompt('retried', 'retry this message');
        expect(retried, JSON.stringify(retried)).toMatchObject({ ok: true, activeSelection: { modelId: 'shared' } });
      } finally {
        await coordinator.dispose();
        await runtime.resetOrDisposeRuntime();
      }
      expect(nativeOpens).toEqual([{ kind: 'create', model: 'shared' }, { kind: 'resume', model: 'second-only' },
        { kind: 'resume', model: 'default' }, { kind: 'resume', model: 'shared' },
        { kind: 'resume', model: 'example' }, { kind: 'resume', model: 'shared' }, { kind: 'resume', model: 'shared' }]);
      expect(nativeInputs).toEqual(['native message']);
      expect(namedProviderInputs).toEqual(['send to named Provider']);
      expect(requests).toEqual([
        { account: 'second-account', model: 'shared', input: 'first message' },
        { account: 'second-account', model: 'second-only', input: 'next message' },
        { account: 'second-account', model: 'shared', input: 'return to gateway' },
        { account: 'second-account', model: 'shared', input: 'back from named Provider' },
        { account: 'second-account', model: 'shared', input: 'retry this message' },
      ]);
    } finally {
      await Promise.all([...replacementScopes.values()].map(scope => scope.retire()));
      await resources.retire();
      redaction.close();
      await fixture.cleanup();
      upstream.closeAllConnections();
      await new Promise<void>(resolve => upstream.close(() => resolve()));
    }
  }));
});
