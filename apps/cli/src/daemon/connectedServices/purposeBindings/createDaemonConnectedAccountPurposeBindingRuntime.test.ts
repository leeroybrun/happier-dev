import { plainShareAdmission } from '@/providers/broker/teamCredentialShareAdmission.testkit';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import axios from 'axios';
import fastify from 'fastify';

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  MAX_INTERACTION_TRANSIENT_CHOICES_V1,
  PluginConnectedAccountAuthenticationV2Schema,
  QualifiedConnectedAccountProfileV4Schema,
  sealQualifiedConnectedAccountContentEnvelope,
  type PluginConnectedAccountAuthenticationV2,
  type QualifiedConnectedAccountGroupV4,
  type QualifiedConnectedAccountProfileV4,
  type QualifiedConnectedAccountPurposeBindingsV1,
} from '@happier-dev/protocol';
import { PluginError } from '@happier-dev/plugin-sdk';
import type { ConnectedAccountBindingEvent } from '@happier-dev/plugin-sdk/connected-accounts';
import { isOwnedQualifiedConnectedAccountGroupMemberV4 } from '@happier-dev/protocol/connect/qualifiedConnectedAccountsV4';
import { DaemonPluginActionFormConnectedAccountOptionsResolveResponseSchema } from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import type {
  HostCurrentSessionInteractionsService,
  HostSessionApprovalRequest,
  HostSessionApprovalResult,
  HostSessionConfirmationRequest,
  HostSessionConfirmationResult,
  HostSessionInteractionRequest,
  HostSessionInteractionResult,
  HostSessionQuestionsRequest,
  HostSessionQuestionsResult,
} from '@/agent/runtime/state/currentSessionUiTypes';
import {
  normalizeConnectedAccountConfiguredBase,
} from '@/plugins/runtime/connectedAccounts/configuredOrigins';
import { createStablePluginConnectedAccountsHost } from '@/plugins/runtime/invocation/services/connectedAccounts';
import { listQualifiedConnectedAccountsV4 } from '@/api/client/qualifiedConnectedAccountApi';
import { readCanonicalPluginManifest } from '@/plugins/manifest/normalize';
import { createResolvedContributionRegistry } from '@/plugins/projection/registry/createResolvedContributionRegistry';
import { resolveExecutablePluginRuntimeRegistry } from '@/plugins/runtime/resolveExecutablePluginRuntimeRegistry';
import { createPluginReloadController } from '@/plugins/runtime/reload/controller';
import { createPluginManifestV2Fixture } from '@/plugins/testkit/manifestV2Fixture';
import { logger } from '@/ui/logger';
import { createManagedRunLaunchFixture } from '@/providers/lifecycle/managedRunLaunch.testkit';
import { createBrokerProviderRegistry } from '@/providers/broker/providerBroker.testkit';
import { createRuntimeProviderModelManagementServices } from '@/providers/modelManagement/runtimeServices';
import { ProviderContributionV1Schema } from '@happier-dev/protocol/providers/contributions';
import { admitTeamCredentialSourceModelRowsV1 } from '@happier-dev/protocol/rpc/providers';
import { TeamCredentialResourceSummaryV1Schema } from '@happier-dev/protocol/teams';
import { resolveRunnerCredentialSelectionCurrentness } from '@/providers/broker/daemonProviderBrokerRuntime';
import { registerRunnerBrokerReadinessApplication } from '@/daemon/peer/mediation/loopback/runnerBrokerReadinessApplication';
import { checkRunnerBrokerNonInferenceReadiness } from '@/ephemeralRunner/runnerBrokerReadinessClient';

import {
  createQualifiedConnectedAccountEstablishedRuntimeOwner,
  type QualifiedConnectedAccountEstablishedRuntimeOwner,
} from '../qualifiedConnectedAccountEstablishedRuntimeOwner';
import { DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2 } from '../accountGroups/selection/selectConnectedServiceAuthGroupCandidate';
import { materializeQualifiedConnectedAccountLaunchUses } from '../materialize/materializeQualifiedConnectedAccountLaunchUses';
import type { ConnectedAccountPurposeBindingStore } from './ConnectedAccountPurposeBindingOwner';
import {
  createDaemonConnectedAccountPurposeBindingRuntime,
  type DaemonConnectedAccountRuntimeRegistry,
} from './createDaemonConnectedAccountPurposeBindingRuntime';

const purpose = {
  consumer: { pluginId: 'happier.agent.codex', localId: 'codex' },
  purpose: 'realtime_upstream',
} as const;
const openAiService = {
  pluginId: 'happier.voice.openai',
  localId: 'openai',
} as const;
const githubService = {
  pluginId: 'happier.scm.forge.github',
  localId: 'github-account',
} as const;
const unavailableDirectMaterial = async (): Promise<never> => {
  throw new Error('direct Team materialization must not be invoked');
};
const resolveDevelopmentSourceAuthority = ({
  pluginId,
  rootPath,
}: Readonly<{ pluginId: string; rootPath: string }>) => Object.freeze({
  kind: 'development' as const,
  registeredRootId: `purpose-binding-fixture:${pluginId}`,
  canonicalRoot: rootPath,
  observedRevision: 1,
});
const testAuthentication = PluginConnectedAccountAuthenticationV2Schema.parse({
  defaultModeId: 'api-key',
  modes: [{
    id: 'api-key',
    kind: 'manual',
    outcomeReconciliation: 'none',
    fields: [{
      id: 'token',
      title: 'Token',
      schema: { type: 'string', minLength: 1 },
      secret: true,
    }],
  }],
});
const accountScopedConfigurationAuthentication =
  PluginConnectedAccountAuthenticationV2Schema.parse({
    defaultModeId: 'configured',
    modes: [{
      id: 'configured',
      kind: 'oauthDeviceCode',
      outcomeReconciliation: 'none',
      configuration: {
        scope: 'account',
        changeBehavior: 'refresh',
        fields: [{
          id: 'tenant',
          title: 'Tenant',
          schema: { type: 'string', minLength: 1 },
          secret: false,
          default: 'main',
          required: true,
          presentation: { control: 'text' },
        }],
      },
    }],
  });
function testQualifiedProfile(input: Readonly<{
  accountId?: string;
  status?: QualifiedConnectedAccountProfileV4['status'];
  expiresAt?: number | null;
  displayName?: string;
  authenticationModeId?: string | null;
  configurationReady?: boolean;
  credentialRevision?: string;
}> = {}): QualifiedConnectedAccountProfileV4 {
  return {
    ref: { service: openAiService, accountId: input.accountId ?? 'standard-openai' },
    status: input.status ?? 'connected',
    authenticationModeId: input.authenticationModeId ?? 'api-key',
    revisionSemantics: 'revisioned',
    credentialRevision: input.credentialRevision ?? 'csr_abcdefghijklmnopqrstuv',
    configurationReady: input.configurationReady ?? true,
    configurationRevision: null,
    kind: 'token',
    expiresAt: input.expiresAt ?? null,
    providerIdentity: {
      accountId: 'acct-standard',
      email: 'user@example.test',
    },
    displayName: input.displayName ?? 'acct-standard',
    scopes: [],
  };
}

function testQualifiedApi(input: Readonly<{
  expiresAt?: number | null;
  accounts?: readonly QualifiedConnectedAccountProfileV4[];
  group?: QualifiedConnectedAccountGroupV4;
  resultService?: QualifiedConnectedAccountProfileV4['ref']['service'];
}> = {}) {
  const accounts = input.accounts ?? [testQualifiedProfile({ expiresAt: input.expiresAt })];
  const group: QualifiedConnectedAccountGroupV4 = input.group ?? {
    v: 1,
    ref: { service: openAiService, groupId: 'primary' },
    incarnation: 'qualified-group-row-primary',
    displayName: 'Primary upstreams',
    policy: DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2,
    activeConnectedAccountId: 'standard-openai',
    generation: 1,
    runtimeStateRevision: 0,
    state: {},
    createdAt: 1,
    updatedAt: 1,
    members: [{
      v: 1,
      connectedAccountId: 'standard-openai',
      priority: 1,
      enabled: true,
      state: {},
      createdAt: 1,
      updatedAt: 1,
    }],
  };
  const listAccounts = vi.fn(async () => ({
      service: input.resultService ?? openAiService,
      accounts,
  }));
  return {
    listAccountsForServices: vi.fn(async (services: readonly QualifiedConnectedAccountProfileV4['ref']['service'][]) => ({
      services, accounts: (await listAccounts()).accounts.filter(profile => services.some(service => service.pluginId === profile.ref.service.pluginId
        && service.localId === profile.ref.service.localId)),
    })),
    listAccounts,
    listGroups: vi.fn(async () => ({ groups: [group] })),
    readGroup: vi.fn(async (_input: Readonly<{ service: QualifiedConnectedAccountProfileV4['ref']['service']; groupId: string }>): Promise<QualifiedConnectedAccountGroupV4 | null> => group),
  };
}

function testQualifiedGroup(input: Readonly<{
  activeAccountId: string;
  generation?: number;
  members: readonly Readonly<{
    accountId: string;
    enabled?: boolean;
  }>[];
}>): QualifiedConnectedAccountGroupV4 {
  return {
    v: 1,
    ref: { service: openAiService, groupId: 'primary' },
    incarnation: 'qualified-group-row-primary',
    displayName: 'Primary upstreams',
    policy: DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2,
    activeConnectedAccountId: input.activeAccountId,
    generation: input.generation ?? 1,
    runtimeStateRevision: 0,
    state: {},
    createdAt: 1,
    updatedAt: 1,
    members: input.members.map((member, index) => ({
      v: 1,
      connectedAccountId: member.accountId,
      priority: index + 1,
      enabled: member.enabled ?? true,
      state: {},
      createdAt: 1,
      updatedAt: 1,
    })),
  };
}

function selectedStore(
  account: Readonly<{
    service: { pluginId: string; localId: string };
    accountId: string;
  }> = {
    service: openAiService,
    accountId: 'standard-openai',
  },
): ConnectedAccountPurposeBindingStore & Readonly<{
  current(): QualifiedConnectedAccountPurposeBindingsV1;
}> {
  let current: QualifiedConnectedAccountPurposeBindingsV1 = {
    v: 1,
    bindings: [{
      purpose,
      target: {
        kind: 'account',
        account,
      },
    }],
  };
  const listeners = new Set<() => void>();
  return {
    read: async () => current,
    update: async (mutate) => {
      current = mutate(current);
      for (const listener of listeners) listener();
      return current;
    },
    subscribe(listener) {
      listeners.add(listener);
      return {
        dispose() {
          listeners.delete(listener);
        },
      };
    },
    current: () => current,
  };
}

function selectedGroupStore(
  groupId = 'primary',
): ConnectedAccountPurposeBindingStore & Readonly<{
  current(): QualifiedConnectedAccountPurposeBindingsV1;
}> {
  let current: QualifiedConnectedAccountPurposeBindingsV1 = {
    v: 1,
    bindings: [{
      purpose,
      target: { kind: 'group', service: openAiService, groupId },
    }],
  };
  const listeners = new Set<() => void>();
  return {
    read: async () => current,
    update: async (mutate) => {
      current = mutate(current);
      for (const listener of listeners) listener();
      return current;
    },
    subscribe(listener) {
      listeners.add(listener);
      return {
        dispose() {
          listeners.delete(listener);
        },
      };
    },
    current: () => current,
  };
}

function emptyStore(): ConnectedAccountPurposeBindingStore & Readonly<{
  current(): QualifiedConnectedAccountPurposeBindingsV1;
}> {
  let current: QualifiedConnectedAccountPurposeBindingsV1 = { v: 1, bindings: [] };
  const listeners = new Set<() => void>();
  return {
    read: async () => current,
    update: async (mutate) => {
      current = mutate(current);
      for (const listener of listeners) listener();
      return current;
    },
    subscribe(listener) {
      listeners.add(listener);
      return {
        dispose() {
          listeners.delete(listener);
        },
      };
    },
    current: () => current,
  };
}

function unavailableConnectedAccountActivationCandidate() {
  const manifest = readCanonicalPluginManifest(createPluginManifestV2Fixture({
    id: 'acme.unavailable.connected-account',
    hostAccess: {
      required: [{
        id: 'maintain-account',
        capability: 'connectedAccounts',
        reason: 'Maintain the selected account',
        scope: {
          serviceRefs: ['account'],
          operations: ['use'],
        },
      }],
      optional: [],
    },
    contributes: {
      connectedAccountDescriptors: [{
        id: 'account',
        title: 'Account',
        authentication: {
          defaultModeId: 'manual',
          modes: [{
            id: 'manual',
            kind: 'manual',
            outcomeReconciliation: 'none',
            fields: [{ id: 'token', title: 'Token', schema: { type: 'string' }, secret: true }],
          }],
        },
      }],
      backgroundServices: [{ id: 'maintain' }],
    },
  }));
  if (!manifest) throw new Error('Expected canonical unavailable-plugin manifest');
  return createResolvedContributionRegistry({
    activationTargets: [{
      pluginId: manifest.id,
      manifestPath: '/fixture/.happier-plugin/plugin.json',
      daemonEntryPath: '/fixture/daemon.mjs',
      manifest,
      source: { kind: 'path' },
      provenance: 'external',
      sourceSpec: {
        kind: 'path',
        locator: '/fixture',
        trustPolicy: 'local_trusted',
        installPolicy: 'link',
      },
    }],
  });
}

class TestInteractions implements HostCurrentSessionInteractionsService {
  constructor(
    private readonly handle: (
      request: HostSessionInteractionRequest,
    ) => Promise<HostSessionInteractionResult>,
  ) {}

  request(request: HostSessionApprovalRequest, options?: { signal?: AbortSignal }): Promise<HostSessionApprovalResult>;
  request(request: HostSessionQuestionsRequest, options?: { signal?: AbortSignal }): Promise<HostSessionQuestionsResult>;
  request(request: HostSessionConfirmationRequest, options?: { signal?: AbortSignal }): Promise<HostSessionConfirmationResult>;
  request(
    request: HostSessionInteractionRequest,
    _options?: { signal?: AbortSignal },
  ): Promise<HostSessionInteractionResult> {
    return this.handle(request);
  }
}

function createSelectionRuntime(
  store: ConnectedAccountPurposeBindingStore,
  v4Support: 'advertised' | 'absent' | 'indeterminate' = 'advertised',
  qualifiedApi = testQualifiedApi(),
  authentication: PluginConnectedAccountAuthenticationV2 = testAuthentication,
) {
  return createDaemonConnectedAccountPurposeBindingRuntime({
    resolveQualifiedConnectedAccountV4Support: () => v4Support,
    establishedRuntimeOwner: {
      async invokeWithReceipt() {
        throw new Error('selection must not materialize a credential');
      },
      invokeDirectMaterial: unavailableDirectMaterial,
    },
    qualifiedApi: v4Support === 'advertised' ? qualifiedApi : undefined,
    store,
    runtimeRegistry: {
      subscribe: () => () => undefined,
      async acquire() {
        return {
          isCurrent: () => true,
          resolveService: (service) => service.pluginId === openAiService.pluginId
            && service.localId === openAiService.localId
            ? {
                service: openAiService,
                availability: 'available' as const,
                authentication,
              }
            : null,
          release: vi.fn(async () => {}),
        };
      },
    },
  });
}

it.each(['account', 'group'] as const)('preserves pending reconnect health for an exact %s until its authority commits recovery or rotation', async kind => {
  const primary = testQualifiedProfile({ status: 'needs_reauth' });
  const backup = testQualifiedProfile({ accountId: 'backup-openai' });
  const group = testQualifiedGroup({ activeAccountId: primary.ref.accountId,
    members: [{ accountId: primary.ref.accountId }, { accountId: backup.ref.accountId }] });
  const api = testQualifiedApi({ accounts: [primary, backup], group });
  const store = kind === 'account' ? selectedStore() : selectedGroupStore();
  const runtime = createSelectionRuntime(store, 'advertised', api);
  const target = store.current().bindings[0]!.target;
  const request = { purpose, target, serviceRefs: [openAiService], signal: new AbortController().signal };

  await expect(runtime.resolveBindingIntentSelection(request)).rejects.toMatchObject({
    code: 'connected_service_credential_reconnect_required',
  });
  // A non-retryable health refusal settles after one authority read, with no
  // credential effect or reader-owned Pool switch. The health coordinator owns
  // rotation; a real reconnect also reaches this consumer on its next request.
  expect(api.listAccounts).toHaveBeenCalledTimes(1);
  expect(group.activeConnectedAccountId).toBe(primary.ref.accountId);
  api.listAccounts.mockResolvedValue({ service: openAiService, accounts: [{ ...primary, status: 'connected' }, backup] });
  await expect(runtime.resolveBindingIntentSelection(request)).resolves.toMatchObject({
    resolved: { account: primary.ref },
  });
  expect(api.listAccounts).toHaveBeenCalledTimes(2);
  expect(store.current().bindings[0]!.target).toEqual(target);
});

it.each(['account', 'group'] as const)('projects real %s reauthentication through source catalog and broker eligibility, then recovers', async kind => {
  const worker = await createManagedRunLaunchFixture();
  const primary = testQualifiedProfile({ status: 'needs_reauth' });
  const group = testQualifiedGroup({ activeAccountId: primary.ref.accountId, members: [{ accountId: primary.ref.accountId }] });
  const api = testQualifiedApi({ accounts: [primary], group });
  const store = kind === 'account' ? selectedStore() : selectedGroupStore();
  const runtime = createSelectionRuntime(store, 'advertised', api);
  const target = store.current().bindings[0]!.target;
  const providers = [...createBrokerProviderRegistry().providersByContributionKey.values()].map(provider => ({
      ...provider, definition: ProviderContributionV1Schema.parse({ ...provider.definition, connectedAccounts: [{ purpose: 'openai-upstream', service: openAiService,
          endpointTemplateIds: ['cliproxyapi-openai-responses'],
          catalogObservation: { agent: worker.lease.registry.contributes.agentDefinitionsById.get(worker.agentId)!.identity } }] }),
  }));
  const registry = { ...worker.lease.registry, contributes: { ...worker.lease.registry.contributes,
    providersByContributionKey: createResolvedContributionRegistry({ providers }).providersByContributionKey,
  } };
  const application = { agentTargetKey: worker.agentTargetKey,
    implementationIdentity: { pluginId: 'happier.provider.cliproxyapi', localId: 'cliproxyapi' },
    endpointTemplateId: 'cliproxyapi-openai-responses', protocol: 'openai-responses' as const };
  const services = createRuntimeProviderModelManagementServices({ teamCredentialShareAdmission: plainShareAdmission(), machineId: worker.machineId,
    featureGate: { isEnabled: () => true },
    getAccountSettingsSnapshot: () => { throw new Error('Source projection must not read a personal Provider catalog'); },
    acquireRuntimeLease: async () => ({ ...worker.lease, registry }),
    resolveManagedPurposeBindingIntentSelection: runtime.resolveBindingIntentSelection,
    // The Agent's own model probe is the boundary; only a model seen on this account can be shared.
    invokeConnectedAccountNativeModels: async () => ({ ok: true, result: { agentId: worker.agentId, source: 'dynamic', observedAt: 1,
      supportsFreeform: false, availableModels: [{ id: 'gpt-5.5', name: 'GPT-5.5' }] } }),
    modelSettingsMutation: async () => { throw new Error('No settings mutation during source projection'); },
  });
  const request = { machineId: worker.machineId, agentTargetKey: worker.agentTargetKey, application,
    sourceCatalog: true as const, refreshPolicy: 'current_only' as const, connectedAccountTarget: target };
  const source = target.kind === 'account'
    ? { v: 1 as const, kind: 'connected_account' as const, target, credentialIncarnation: 'source-incarnation' }
    : { v: 1 as const, kind: 'connected_pool' as const, target, poolIncarnation: group.incarnation };
  const selection = { v: 1 as const, resourceId: 'resource', brokerMachineId: worker.machineId,
    revision: 1, application, sourceRevision: 'source-revision-before-reconnect' };
  const resource = TeamCredentialResourceSummaryV1Schema.parse({
    id: selection.resourceId, teamId: 'team', custodianAccountId: 'custodian',
    displayName: { content: { t: 'plain', v: 'Shared account' }, recipientEnvelope: null }, enabled: true,
    revision: 1, deliveryPolicy: { preferredAllowedModes: ['brokered'] }, sessionUsePolicy: 'personal_allowed', source,
    sourcePresentation: { kind: 'connected_service', service: openAiService }, requestPolicy: null,
    brokerPlacement: { kind: 'machine', machineId: worker.machineId }, allMembersAllowedRoutes: null, groupGrants: [], memberGrants: [],
    readiness: { kind: 'available' }, recoveryAction: null,
    brokerPresentation: { selectedTarget: null, eligibleTargets: [], selectedPool: null, eligiblePools: [] }, createdAt: '', updatedAt: '',
  });
  const readResource = vi.fn(async () => resource);
  const app = fastify();
  registerRunnerBrokerReadinessApplication(app, {
    // Home authorization is the network boundary. The local eligibility,
    // actual HTTP application, strict response reader and health producer stay real.
    authorize: async request => ({ v: 1, binding: {
      homeServerIdentityId: request.homeServerIdentityId, activationId: request.activationId,
      launchManifestCommitment: request.launchManifestCommitment, resourceId: request.resourceId,
      agentTargetKey: request.agentTargetKey, protocol: request.protocol, modelId: request.modelId,
      initiator: request.initiator, target: request.target,
    }, credentialSelectionBinding: selection, readiness: { kind: 'available' } }),
    checkLocalCurrentness: async ({ selection: current, modelId }, signal) => resolveRunnerCredentialSelectionCurrentness({
      registeredMachineId: worker.machineId, selection: current, modelId, signal, readResource,
      resolveEligibility: services.resolveTeamCredentialBrokerEligibility,
    }),
  });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const address = app.server.address();
  if (!address || typeof address === 'string') throw new Error('Runner readiness fixture did not listen');
  const closeTunnel = vi.fn(async () => undefined);
  const shutdown = vi.fn(async () => undefined);
  const createRuntime: NonNullable<Parameters<typeof checkRunnerBrokerNonInferenceReadiness>[0]['createRuntime']> = async () => ({
    available: true, endpoint: { endpointId: 'a'.repeat(64) }, shutdown,
    openHttpTunnel: async () => ({ localPort: address.port, localCapability: 'f'.repeat(64),
      remoteEndpointId: 'b'.repeat(64), observedPath: 'direct', close: closeTunnel }),
  });
  const runnerReadiness = () => checkRunnerBrokerNonInferenceReadiness({
    target: { endpointId: 'b'.repeat(64) }, happyHomeDir: worker.happyHomeDir, signal: new AbortController().signal, createRuntime,
    createRequest: endpointId => ({ v: 1, kind: 'provider_broker_readiness', homeServerIdentityId: 'srv_home',
      activationId: '00000000-0000-4000-8000-000000000010', launchManifestCommitment: 'A'.repeat(43),
      resourceId: selection.resourceId, agentTargetKey: application.agentTargetKey, protocol: application.protocol, modelId: 'gpt-5.5',
      initiator: { installationId: 'runner-installation', endpointId }, target: { machineId: worker.machineId, endpointId: 'b'.repeat(64) },
      activationSignature: 'A'.repeat(86), installationSignature: 'A'.repeat(86) }),
  });
  try {
    const response = await services.projectModels(request);
    expect(response).toMatchObject({ status: 'error', error: { code: 'connected_service_credential_reconnect_required', retryable: false } });
    expect(admitTeamCredentialSourceModelRowsV1(response)).toMatchObject({ status: 'unavailable', reason: 'connected_service_credential_reconnect_required' });
    expect(api.listAccounts).toHaveBeenCalledTimes(1);
    await expect(services.resolveTeamCredentialBrokerEligibility({ machineId: worker.machineId, teamId: 'team', resourceId: 'resource',
      expectedResourceRevision: 1, scope: 'source_any', source })).resolves.toEqual({
        status: 'unavailable', reason: 'connected_service_credential_reconnect_required',
      });
    expect(api.listAccounts).toHaveBeenCalledTimes(2);
    await expect(runnerReadiness()).resolves.toEqual({ kind: 'source_unavailable', reason: 'connected_service_credential_reconnect_required' });
    expect(api.listAccounts).toHaveBeenCalledTimes(3);
    expect(readResource).toHaveBeenCalledTimes(1);
    expect(closeTunnel).toHaveBeenCalledTimes(1);
    expect(shutdown).toHaveBeenCalledTimes(1);
    api.listAccounts.mockResolvedValue({ service: openAiService, accounts: [{ ...primary, status: 'connected' }] });
    const recovered = await services.projectModels(request);
    expect(admitTeamCredentialSourceModelRowsV1(recovered)).toMatchObject({ status: 'success', rows: [{ row: { ref: { modelId: 'gpt-5.5' } } }] });
    if (recovered.status !== 'success' || !recovered.groups[0]?.sourceRevision) throw new Error('Recovered source revision is missing');
    selection.sourceRevision = recovered.groups[0].sourceRevision;
    await expect(runnerReadiness()).resolves.toEqual({ kind: 'available' });
    expect(readResource).toHaveBeenCalledTimes(2);
    expect(closeTunnel).toHaveBeenCalledTimes(2);
    expect(shutdown).toHaveBeenCalledTimes(2);
    expect(group.activeConnectedAccountId).toBe(primary.ref.accountId);
    expect(store.current().bindings[0]!.target).toEqual(target);
  } finally { await app.close(); await worker.cleanup(); }
});

function createInventoryRuntime(input: Readonly<{
  credentialOwnerAccountId?: string;
  accounts?: readonly QualifiedConnectedAccountProfileV4[];
  group?: QualifiedConnectedAccountGroupV4;
  store?: ConnectedAccountPurposeBindingStore;
  authentication?: PluginConnectedAccountAuthenticationV2;
  originsByAccountId?: Readonly<Record<string, readonly string[]>>;
  omitOriginReader?: boolean;
  invokeWithReceipt?: () => Promise<unknown>;
  invokeDirectMaterial?: (
    input: Parameters<QualifiedConnectedAccountEstablishedRuntimeOwner['invokeDirectMaterial']>[0],
  ) => Promise<unknown>;
  openTeamDirect?: Parameters<typeof createDaemonConnectedAccountPurposeBindingRuntime>[0]['openTeamDirect'];
  onOriginsRead?: () => void;
}> = {}) {
  const qualifiedApi = testQualifiedApi(
    input.accounts || input.group
      ? {
          ...(input.accounts ? { accounts: input.accounts } : {}),
          ...(input.group ? { group: input.group } : {}),
        }
      : {},
  );
  const invokeWithReceipt = vi.fn(input.invokeWithReceipt ?? (async () => ({
    result: { kind: 'environment' as const, env: { OPENAI_API_KEY: 'sk-listed' } },
    basis: { credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS' },
  })));
  const invokeDirectMaterial = vi.fn(input.invokeDirectMaterial ?? (async () => ({
    kind: 'environment' as const,
    env: { OPENAI_API_KEY: 'sk-team-direct' },
  })));
  const resolveConnectedAccountEndpoints = vi.fn(async (
    request: Readonly<{ account: { accountId: string } }>,
  ) => {
    input.onOriginsRead?.();
    return (input.originsByAccountId?.[request.account.accountId] ?? [])
      .map((value) => normalizeConnectedAccountConfiguredBase(value));
  });
  const runtime = createDaemonConnectedAccountPurposeBindingRuntime({
    credentialOwnerAccountId: input.credentialOwnerAccountId,
    resolveQualifiedConnectedAccountV4Support: () => 'advertised',
    establishedRuntimeOwner: { invokeWithReceipt, invokeDirectMaterial } as unknown as Pick<
      QualifiedConnectedAccountEstablishedRuntimeOwner,
      'invokeWithReceipt' | 'invokeDirectMaterial'
    >,
    ...(input.openTeamDirect ? { openTeamDirect: input.openTeamDirect } : {}),
    qualifiedApi,
    ...(input.omitOriginReader ? {} : { resolveConnectedAccountEndpoints }),
    store: input.store ?? selectedStore(),
    runtimeRegistry: {
      subscribe: () => () => undefined,
      async acquire() {
        return {
          isCurrent: () => true,
          resolveService: (service) => service.pluginId === openAiService.pluginId
            && service.localId === openAiService.localId
            ? {
                service: openAiService,
                availability: 'available' as const,
                authentication: input.authentication ?? testAuthentication,
              }
            : null,
          release: vi.fn(async () => {}),
        };
      },
    },
  });
  return { runtime, qualifiedApi, invokeWithReceipt, invokeDirectMaterial, resolveConnectedAccountEndpoints };
}

function createActionFormRuntime(input: Readonly<{
  qualifiedApi?: ReturnType<typeof testQualifiedApi>;
  runtimeRegistry?: DaemonConnectedAccountRuntimeRegistry;
  allowNativeAccountCredentials?: boolean;
}> = {}) {
  return createDaemonConnectedAccountPurposeBindingRuntime({
    resolveQualifiedConnectedAccountV4Support: () => 'advertised',
    establishedRuntimeOwner: {
      async invokeWithReceipt() {
        throw new Error('Action-form option listing must not materialize a credential');
      },
      invokeDirectMaterial: unavailableDirectMaterial,
    },
    qualifiedApi: input.qualifiedApi ?? testQualifiedApi(),
    allowNativeAccountCredentials: input.allowNativeAccountCredentials,
    store: emptyStore(),
    runtimeRegistry: input.runtimeRegistry ?? {
      subscribe: () => () => undefined,
      async acquire() {
        return {
          isCurrent: () => true,
          resolveService: (service) => service.pluginId === openAiService.pluginId
            && service.localId === openAiService.localId
            ? {
                service: openAiService,
                availability: 'available' as const,
                authentication: testAuthentication,
              }
            : null,
          release: vi.fn(async () => {}),
        };
      },
    },
  });
}

describe('createDaemonConnectedAccountPurposeBindingRuntime', () => {
  const coordinatorCleanups: Array<() => Promise<void>> = [];
  afterEach(async () => {
    for (const cleanup of coordinatorCleanups.splice(0)) await cleanup();
  });

  it.each([undefined, 'authority-session'])('keeps credential saves within an admitted Session observer with session %s', async (sessionId) => {
    const store = selectedStore();
    const { runtime, qualifiedApi } = createInventoryRuntime({ store });
    const sessionLease = sessionId ? runtime.activateSessionPurposeBindings({
      sessionId, purposes: [purpose], bindings: store.current().bindings,
    }) : undefined;
    const retire = vi.fn();
    const controller = new AbortController();
    const connectedAccounts = createStablePluginConnectedAccountsHost(runtime.owner).bind({
      plugin: { id: purpose.consumer.pluginId, version: '1.0.0' },
      contribution: { id: purpose.consumer.localId, qualifiedId: `${purpose.consumer.pluginId}/agents/${purpose.consumer.localId}` },
      occurrenceId: 'authority-read', correlationId: 'authority-read', surface: 'agent',
      ...(sessionId ? { session: { id: sessionId } } : {}),
      signal: controller.signal, isOccurrenceCurrent: () => !controller.signal.aborted,
      retireReadObservation: retire,
    }, [{ purpose: purpose.purpose, serviceRefs: [openAiService], operations: ['use'] }]);
    const summaries: Array<string | undefined> = [];
    const refresh = vi.fn(async (_event: ConnectedAccountBindingEvent) => {
      summaries.push((await connectedAccounts.getBinding(purpose.purpose))?.target.displayName);
    });
    const watch = connectedAccounts.watch(purpose.purpose, refresh);
    try {
      await vi.waitFor(() => expect(summaries).toEqual(['acct-standard']));
      for (let index = 0; index < 24; index++) runtime.invalidate({ services: [openAiService] });
      await new Promise<void>(resolve => setImmediate(resolve));
      expect(refresh).toHaveBeenCalledOnce();
      expect(retire).not.toHaveBeenCalled();

      qualifiedApi.listAccounts.mockResolvedValue({ service: openAiService, accounts: [testQualifiedProfile({ displayName: 'Renamed' })] });
      runtime.invalidate({ services: [openAiService] });
      await vi.waitFor(() => expect(summaries).toEqual(['acct-standard', 'Renamed']));
      expect(retire).not.toHaveBeenCalled();

      qualifiedApi.listAccounts.mockResolvedValue({ service: openAiService, accounts: [
        testQualifiedProfile({ displayName: 'Renamed', credentialRevision: 'csr_bcdefghijklmnopqrstuvw' }),
      ] });
      runtime.invalidate({ services: [openAiService] }, 'credential-updated');
      if (sessionId) {
        await vi.waitFor(() => expect(summaries).toEqual(['acct-standard', 'Renamed', 'Renamed']));
        expect(refresh).toHaveBeenLastCalledWith({ kind: 'resync', authorityChanged: false });
        expect(retire).not.toHaveBeenCalled();
        qualifiedApi.listAccounts.mockResolvedValue({ service: openAiService, accounts: [] });
        runtime.invalidate({ services: [openAiService] }, 'credential-updated');
        await vi.waitFor(() => expect(retire).toHaveBeenCalledOnce());
        expect(refresh).toHaveBeenCalledTimes(3);
      } else {
        await vi.waitFor(() => expect(retire).toHaveBeenCalledOnce());
        expect(refresh).toHaveBeenCalledTimes(2);
      }
    } finally {
      watch.dispose();
      sessionLease?.dispose();
      controller.abort();
    }
  });

  async function coordinatorFixture(observed = true, serviceRef: QualifiedConnectedAccountProfileV4['ref']['service'] = openAiService,
    additionalPluginIds: readonly string[] = [], store: ConnectedAccountPurposeBindingStore = emptyStore(), http = false) {
    const qualifiedApi = testQualifiedApi();
    const happyHomeDir = await mkdtemp(join(tmpdir(), 'happier-coordinator-inventory-'));
    const resolveRegistry = () => resolveExecutablePluginRuntimeRegistry({
      happyHomeDir,
      pluginIds: [serviceRef.pluginId, ...additionalPluginIds],
      resolveDevelopmentSourceAuthority,
    });
    const reloadController = createPluginReloadController({ happyHomeDir, resolveRuntimeRegistry: resolveRegistry });
    const inventoryReads = vi.fn(async (service: QualifiedConnectedAccountProfileV4['ref']['service']) => {
      // HTTP boundary: other real registry services have no saved profiles.
      return service.pluginId === serviceRef.pluginId && service.localId === serviceRef.localId
        ? await qualifiedApi.listAccounts()
        : { service, accounts: [] };
    });
    const inventoryBatchReads = vi.fn(async (services: readonly QualifiedConnectedAccountProfileV4['ref']['service'][]) => ({
      services,
      accounts: services.some(service => service.pluginId === serviceRef.pluginId && service.localId === serviceRef.localId)
        ? (await qualifiedApi.listAccounts()).accounts : [],
    }));
    coordinatorCleanups.push(async () => {
      await reloadController.shutdown();
      await rm(happyHomeDir, { recursive: true, force: true });
    });
    const runtime = createDaemonConnectedAccountPurposeBindingRuntime({
      coordinatorInventoryIsObserved: () => observed,
      resolveQualifiedConnectedAccountV4Support: () => 'advertised',
      establishedRuntimeOwner: {
        invokeWithReceipt: async () => { throw new Error('Inventory must not open credentials'); },
        invokeDirectMaterial: unavailableDirectMaterial,
      },
      qualifiedApi: http ? {
        ...qualifiedApi,
        listAccounts: async (service, signal) => await listQualifiedConnectedAccountsV4({ token: 'fixture', service, signal }),
        listAccountsForServices: async (services: readonly QualifiedConnectedAccountProfileV4['ref']['service'][], signal: AbortSignal) =>
          await listQualifiedConnectedAccountsV4({ token: 'fixture', services, signal }),
      } : {
        ...qualifiedApi,
        listAccounts: inventoryReads,
        listAccountsForServices: inventoryBatchReads,
      },
      store,
      reloadController,
    });
    return { runtime, qualifiedApi, inventoryReads, inventoryBatchReads, setObserved: (value: boolean) => { observed = value; }, replaceRegistry: async () => {
      const result = await reloadController.adoptPreparedRuntimeRegistry({
        registry: await resolveRegistry(),
        changedPluginIds: [serviceRef.pluginId],
        runningSessionDisposition: 'retainRunningSessions',
      });
      expect(result.ok).toBe(true);
    } };
  }

  it.each([false, true])('resolves all requested fresh-group quota targets without an active Session (observed=%s)', async observed => {
    const { runtime, qualifiedApi } = await coordinatorFixture(observed);
    const accountIds = Array.from({ length: 5 }, (_, index) => `fresh-account-${index}`);
    const group = {
      ...testQualifiedGroup({ activeAccountId: accountIds[0], generation: 7,
        members: accountIds.map(accountId => ({ accountId })) }),
      ref: { service: openAiService, groupId: 'untracked-fresh-group' },
    };
    qualifiedApi.readGroup.mockResolvedValue(group);
    qualifiedApi.listAccounts.mockResolvedValue({ service: openAiService, accounts: [
      ...accountIds.map(accountId => testQualifiedProfile({ accountId })),
      testQualifiedProfile({ accountId: 'outside-requested-group' }),
    ] });

    const targets = await runtime.listGroupQuotaTargets({
      service: openAiService, groupId: group.ref.groupId,
      accountIds: [...accountIds, 'outside-requested-group'], signal: new AbortController().signal,
    });

    expect(targets.map(target => ({ accountId: target.profile.ref.accountId, generation: target.groupGeneration })))
      .toEqual(accountIds.map(accountId => ({ accountId, generation: 7 })));
  });

  it.each([false, true])('lists the declared coordinator services in one HTTP request and preserves scoped demand (observed=%s)', async observed => {
    const profile = testQualifiedProfile();
    const reads = vi.spyOn(axios, 'get').mockImplementation(async value => {
      const url = new URL(String(value));
      if (url.pathname !== '/v4/connect/qualified/accounts') throw new Error('Unexpected inventory HTTP request');
      const services = url.searchParams.has('services')
        ? JSON.parse(url.searchParams.get('services')!)
        : [JSON.parse(url.searchParams.get('service')!)];
      const accounts = services.some((service: QualifiedConnectedAccountProfileV4['ref']['service']) =>
        service.pluginId === profile.ref.service.pluginId && service.localId === profile.ref.service.localId) ? [profile] : [];
      return { status: 200, data: url.searchParams.has('services') ? { services, accounts } : { service: services[0], accounts } };
    });
    const { runtime } = await coordinatorFixture(observed, openAiService, ['happier.agent.codex'], emptyStore(), true);
    expect(await runtime.listCoordinatorAccounts()).toEqual([profile]);
    expect(reads).toHaveBeenCalledTimes(1);
    const full = new URL(String(reads.mock.calls[0][0]));
    expect(JSON.parse(full.searchParams.get('services')!)).toContainEqual(openAiService);
    expect(JSON.parse(full.searchParams.get('services')!).length).toBeGreaterThan(1);
    for (let demand = 0; demand < 25; demand++) {
      await runtime.listCoordinatorAccounts();
      await runtime.listCoordinatorAccounts(undefined, openAiService);
    }
    // Current observation reuses the first HTTP acquisition. With no observer,
    // each demand may be the first opportunity to see an Account change.
    expect(reads).toHaveBeenCalledTimes(observed ? 1 : 51);
    runtime.invalidate({ services: [openAiService] });
    reads.mockClear();
    expect(await runtime.listCoordinatorAccounts(undefined, openAiService)).toEqual([profile]);
    expect(reads).toHaveBeenCalledTimes(1);
    const scoped = new URL(String(reads.mock.calls[0][0]));
    expect(JSON.parse(scoped.searchParams.get('service')!)).toEqual(openAiService);
    expect(scoped.searchParams.has('services')).toBe(false);
  });

  it('shares demanded service inventory across quota groups and refreshes actual membership and revisions', async () => {
    const { runtime, qualifiedApi, inventoryReads, inventoryBatchReads } = await coordinatorFixture();
    const profiles = Array.from({ length: 40 }, (_, index) => testQualifiedProfile({ accountId: `account-${index}` }));
    qualifiedApi.listAccounts.mockResolvedValue({ service: openAiService, accounts: profiles });
    const groups = Array.from({ length: 4 }, (_, index) => ({
      ...testQualifiedGroup({ activeAccountId: `account-${index}`, generation: 1,
        members: [{ accountId: `account-${index}` }, { accountId: `account-${index + 4}` }] }),
      ref: { service: openAiService, groupId: `group-${index}` },
    }));
    qualifiedApi.readGroup.mockImplementation(async input => groups.find(group => group.ref.groupId === input.groupId) ?? null);
    const signal = new AbortController().signal;
    await runtime.listCoordinatorAccounts(signal, openAiService);
    for (const group of groups) {
      const targets = await runtime.listGroupQuotaTargets({ service: openAiService, groupId: group.ref.groupId, signal });
      expect(targets.map(target => target.profile.ref.accountId)).toEqual(group.members.filter(isOwnedQualifiedConnectedAccountGroupMemberV4).map(member => member.connectedAccountId));
    }
    expect(inventoryBatchReads).toHaveBeenCalledTimes(1);
    expect(inventoryBatchReads.mock.calls[0][0]).toEqual([openAiService]);
    expect(inventoryReads).not.toHaveBeenCalled();

    const revision = 'csr_zyxwvutsrqponmlkjihgfe';
    const original = profiles[8];
    if (original?.revisionSemantics !== 'revisioned') throw new Error('Fixture profiles are revisioned');
    const changedProfile = { ...original, credentialRevision: revision };
    qualifiedApi.listAccounts.mockResolvedValue({ service: openAiService, accounts: [...profiles.slice(0, 8), changedProfile, ...profiles.slice(9)] });
    groups[0] = { ...groups[0]!, generation: 2, members: [
      { ...groups[0]!.members[0]!, connectedAccountId: changedProfile.ref.accountId },
    ] };
    runtime.invalidate({ services: [openAiService] });
    expect(await runtime.listGroupQuotaTargets({ service: openAiService, groupId: 'group-0', signal })).toEqual([
      { profile: changedProfile, groupGeneration: 2 },
    ]);
    expect(inventoryBatchReads).toHaveBeenCalledTimes(2);
    expect(await runtime.listGroupQuotaTargets({ service: openAiService, groupId: 'group-0', accountIds: ['account-0'], signal })).toEqual([]);
    qualifiedApi.readGroup.mockResolvedValue(null);
    expect(await runtime.listGroupQuotaTargets({ service: openAiService, groupId: 'missing', signal })).toEqual([]);
    expect(inventoryBatchReads).toHaveBeenCalledTimes(2);
  });

  it('observes a pool as available while its own or its borrowed active member exists', async () => {
    const { runtime, qualifiedApi } = await coordinatorFixture();
    const target = { kind: 'group' as const, service: openAiService, groupId: 'primary' };
    const signal = new AbortController().signal;
    await expect(runtime.observeTargetAvailability(target, signal)).resolves.toBe(true);
    const own = testQualifiedGroup({ activeAccountId: 'standard-openai', members: [{ accountId: 'standard-openai' }] });
    qualifiedApi.readGroup.mockResolvedValue({ ...own, activeConnectedAccountId: null, activeTeamCredentialMemberKey: 'borrowed-member', members: [] });
    await expect(runtime.observeTargetAvailability(target, signal)).resolves.toBe(true);
    qualifiedApi.readGroup.mockResolvedValue(null);
    await expect(runtime.observeTargetAvailability(target, signal)).resolves.toBe(false);
  });

  it('records payload-free inventory invalidation scope and reason at the inventory owner', async () => {
    const diagnostic = vi.spyOn(logger, 'debug');
    const { runtime } = await coordinatorFixture(true);
    try {
      runtime.invalidate({ services: [openAiService] }, 'machine-account-changes');
      runtime.invalidate();
      runtime.invalidate({ quotaRefreshOnly: true });
      expect(diagnostic.mock.calls.filter(([event]) => event === '[ConnectedAccounts] inventory invalidated')).toEqual([
        ['[ConnectedAccounts] inventory invalidated', {
          scope: 'services', serviceCount: 1, serviceKinds: ['openai'], reason: 'machine-account-changes',
        }],
        ['[ConnectedAccounts] inventory invalidated', {
          scope: 'all', serviceCount: null, serviceKinds: [], reason: 'unspecified',
        }],
      ]);
    } finally {
      diagnostic.mockRestore();
    }
  });

  it.each([false, true])('keeps quota and unrelated service changes out of settled binding watches for 25 minutes (configured=%s)', async configured => {
    const store = selectedStore();
    const selected = store.current();
    if (!configured) await store.update(() => ({ v: 1, bindings: [] }));
    const { runtime, inventoryReads, inventoryBatchReads } = await coordinatorFixture(true, openAiService, [], store);
    const reads = vi.spyOn(store, 'read'); // The persisted purpose row is the system boundary.
    const changed = vi.fn();
    const quotaEvents: unknown[] = [];
    const unsubscribe = runtime.subscribeInvalidations(event => { quotaEvents.push(event); });
    const watch = runtime.owner.watch({ purpose, serviceRefs: [openAiService], listener: changed });
    const signal = new AbortController().signal;
    try {
      // Join initial admission at the same consumer lock before measuring idle.
      await runtime.owner.getBinding({ purpose, serviceRefs: [openAiService], signal });
      await runtime.listCoordinatorAccounts(undefined, openAiService);
      vi.useFakeTimers();
      await vi.advanceTimersByTimeAsync(0);
      reads.mockClear();
      inventoryReads.mockClear();
      inventoryBatchReads.mockClear();
      // Initial registry admission can invalidate unbound native authority.
      // Measure only arrivals after the initial admission has settled.
      changed.mockClear();
      for (let arrival = 0; arrival < 375; arrival += 1) {
        runtime.invalidate({ quotaRefreshRecordIds: ['usage-record'], quotaRefreshOnly: true });
        runtime.invalidate({ services: [githubService] });
        await runtime.listCoordinatorAccounts(undefined, openAiService);
        await vi.advanceTimersByTimeAsync(4_000);
      }
      expect(reads).not.toHaveBeenCalled();
      expect(inventoryReads).not.toHaveBeenCalled();
      expect(inventoryBatchReads).not.toHaveBeenCalled();
      expect(changed).not.toHaveBeenCalled();
      expect(quotaEvents).toHaveLength(750);
      expect(quotaEvents.at(-2)).toMatchObject({ quotaRefreshRecordIds: ['usage-record'] });

      // Real matching, broad, and mixed changes still recheck credential authority.
      for (const event of [
        { services: [openAiService] },
        undefined,
        { services: [githubService, openAiService], quotaRefreshRecordIds: ['usage-record'] },
      ]) {
        reads.mockClear();
        runtime.invalidate(event);
        await vi.advanceTimersByTimeAsync(0);
        expect(reads).toHaveBeenCalled();
      }
      // Unbound native authority has no credential revision proving that a
      // matching source invalidation is only presentation. Quota/unrelated
      // arrivals above remain silent for both selected and unbound watches.
      expect(changed).toHaveBeenCalledTimes(configured ? 0 : 3);

      await store.update(() => configured ? { v: 1, bindings: [] } : selected);
      await vi.advanceTimersByTimeAsync(0);
      expect(reads).toHaveBeenCalled();
      expect(changed).toHaveBeenCalledTimes(configured ? 1 : 4);
      expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ authorityChanged: true }));

      reads.mockClear();
      // Mixed/unknown invalidations still recheck credential authority.
      runtime.invalidate({ quotaRefreshRecordIds: ['usage-record'] });
      await vi.advanceTimersByTimeAsync(0);
      expect(reads).toHaveBeenCalled();
    } finally {
      watch.dispose();
      unsubscribe();
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });

  it('shares one current list per service across binding watches and scoped/full coordinator demand', async () => {
    const { runtime, inventoryReads, inventoryBatchReads, qualifiedApi } = await coordinatorFixture(true, openAiService, ['happier.agent.codex'], selectedStore());
    const signal = new AbortController().signal;
    await runtime.listCoordinatorAccounts();
    const services = inventoryBatchReads.mock.calls.flatMap(([services]) => [...services]);
    expect(services.length).toBeGreaterThan(1);
    expect(inventoryBatchReads).toHaveBeenCalledTimes(1);
    const changed = vi.fn();
    const watches = Array.from({ length: 24 }, () => runtime.owner.watch({ purpose, serviceRefs: [openAiService], listener: changed }));
    try {
      // The explicit read joins the same consumer lock after all initial watches.
      await runtime.owner.getBinding({ purpose, serviceRefs: [openAiService], signal });
      inventoryReads.mockClear();
      inventoryBatchReads.mockClear();
      qualifiedApi.listAccounts.mockResolvedValue({ service: openAiService, accounts: [] });
      runtime.invalidate();
      await Promise.all([
        runtime.listCoordinatorAccounts(),
        ...services.map(service => runtime.listCoordinatorAccounts(undefined, service)),
      ]);
      await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(watches.length));
      const acquired = [...inventoryReads.mock.calls.map(([service]) => service),
        ...inventoryBatchReads.mock.calls.flatMap(([services]) => [...services])];
      expect(acquired).toHaveLength(services.length);
      expect(new Set(acquired.map(service => JSON.stringify(service))).size).toBe(services.length);

      inventoryReads.mockClear();
      inventoryBatchReads.mockClear();
      qualifiedApi.listAccounts.mockResolvedValue({ service: openAiService, accounts: [testQualifiedProfile()] });
      runtime.invalidate({ services: [openAiService] });
      expect(await runtime.listCoordinatorAccounts()).toEqual([testQualifiedProfile()]);
      expect(inventoryReads).not.toHaveBeenCalled();
      expect(inventoryBatchReads.mock.calls.map(([services]) => services)).toEqual([[openAiService]]);
    } finally {
      watches.forEach(watch => watch.dispose());
    }

    // Explicit authority reads must not reuse settled scheduling/watch facts.
    qualifiedApi.listAccounts.mockResolvedValue({ service: openAiService, accounts: [] });
    expect(await runtime.owner.getBinding({ purpose, serviceRefs: [openAiService], signal })).toBeNull();

    qualifiedApi.listAccounts.mockResolvedValue({ service: openAiService, accounts: [testQualifiedProfile()] });
    runtime.invalidate({ services: [openAiService] });
    expect(await runtime.owner.getBinding({ purpose, serviceRefs: [openAiService], signal })).not.toBeNull();
    inventoryReads.mockClear();
    inventoryBatchReads.mockClear();
    runtime.invalidate({ resetQuotaSchedule: true });
    await runtime.listCoordinatorAccounts();
    expect(inventoryReads).not.toHaveBeenCalled();
    expect(inventoryBatchReads.mock.calls.map(([services]) => services)).toEqual([services]);
  });

  it('offers the real saved Email profile after a retryable refresh failure through the declared service inventory', async () => {
    const service = { pluginId: 'happier.channel.email', localId: 'email-imap-smtp' };
    const { runtime, qualifiedApi } = await coordinatorFixture(true, service);
    // FIX-LIVE3: copied credential-free profile facts from the live QA Account.
    // The registry resolves authentication from the actual bundled Email manifest.
    const profile = QualifiedConnectedAccountProfileV4Schema.parse({
      ref: { service, accountId: 'wilson@test.local' }, status: 'refresh_failed_retryable',
      authenticationModeId: 'password', revisionSemantics: 'revisioned',
      credentialRevision: 'csr_FnS1ntP-z0kzYA9uadRAVifp7mo6tiOB',
      configurationRevision: 'cscr_rweHXZ4CLrKLH_f328DltcGSmoL6KFoB',
      configurationReady: true, expiresAt: null, kind: null, scopes: [],
    });
    qualifiedApi.listAccounts.mockResolvedValue({ service, accounts: [profile] });
    const request = { purpose: { consumer: { pluginId: service.pluginId, localId: 'channel/setup-v1' }, purpose: 'email-mailbox' },
      serviceRefs: [service], signal: new AbortController().signal };
    expect(await runtime.listActionFormConnectedAccountOptions(request)).toEqual([{
      value: profile.ref, label: 'wilson@test.local',
    }]);
    // A permanent reconnect requirement must still withdraw the same choice.
    qualifiedApi.listAccounts.mockResolvedValue({ service, accounts: [{ ...profile, status: 'needs_reauth' }] });
    expect(await runtime.listActionFormConnectedAccountOptions(request)).toEqual([]);
  });

  it('shares the observed coordinator inventory until an owner invalidation, including empty inventories', async () => {
    const { runtime, qualifiedApi, inventoryReads, inventoryBatchReads } = await coordinatorFixture();
    qualifiedApi.listAccounts.mockResolvedValue({ service: openAiService, accounts: [] });
    const [quotas, refresh] = await Promise.all([runtime.listCoordinatorAccounts(), runtime.listCoordinatorAccounts()]);
    expect(quotas).toEqual([]);
    expect(refresh).toEqual(quotas);
    expect(inventoryReads).not.toHaveBeenCalled();
    expect(inventoryBatchReads).toHaveBeenCalledTimes(1);
    // K scheduler/health consumers with unchanged observed authority reuse even
    // an empty census; demand alone must not become K * M network reads.
    for (let tick = 0; tick < 25; tick++) {
      await runtime.listCoordinatorAccounts();
      await runtime.listCoordinatorAccounts(undefined, openAiService);
    }
    expect(inventoryReads).not.toHaveBeenCalled();
    expect(inventoryBatchReads).toHaveBeenCalledTimes(1);
    expect(qualifiedApi.listAccounts).toHaveBeenCalledTimes(1);
    qualifiedApi.listAccounts.mockResolvedValue({ service: openAiService, accounts: [testQualifiedProfile()] });
    runtime.invalidate();
    expect(await runtime.listCoordinatorAccounts()).toEqual([testQualifiedProfile()]);
    expect(qualifiedApi.listAccounts).toHaveBeenCalledTimes(2);
  });

  it.each([false, true])('reads only the demanded refresh service while preserving independent inventory and invalidation (observed=%s)', async (observed) => {
    const { runtime, qualifiedApi, inventoryBatchReads } = await coordinatorFixture(observed, openAiService, ['happier.agent.codex']);
    expect(await runtime.listCoordinatorAccounts(undefined, openAiService)).toEqual([testQualifiedProfile()]);
    expect(inventoryBatchReads.mock.calls.map(([services]) => services)).toEqual([[openAiService]]);
    inventoryBatchReads.mockClear();
    const all = await runtime.listCoordinatorAccounts();
    expect(all).toEqual([testQualifiedProfile()]);
    expect(inventoryBatchReads).toHaveBeenCalledTimes(1);
    expect(inventoryBatchReads.mock.calls[0][0].length).toBeGreaterThan(1);
    inventoryBatchReads.mockClear();
    runtime.invalidate();
    qualifiedApi.listAccounts.mockImplementationOnce(async () => {
      runtime.invalidate();
      return { service: openAiService, accounts: [testQualifiedProfile()] };
    });
    qualifiedApi.listAccounts.mockResolvedValueOnce({ service: openAiService, accounts: [] });
    expect(await runtime.listCoordinatorAccounts(undefined, openAiService)).toEqual([]);
    expect(inventoryBatchReads.mock.calls.map(([services]) => services)).toEqual([[openAiService], [openAiService]]);
  });

  it('reads several addressed services in one inventory batch and preserves scoped membership invalidation', async () => {
    let accounts = [testQualifiedProfile()];
    const reads = vi.spyOn(axios, 'get').mockImplementation(async value => {
      const url = new URL(String(value));
      if (url.pathname !== '/v4/connect/qualified/accounts') throw new Error('Unexpected inventory HTTP request');
      const services = url.searchParams.has('services')
        ? JSON.parse(url.searchParams.get('services')!)
        : [JSON.parse(url.searchParams.get('service')!)];
      return { status: 200, data: url.searchParams.has('services') ? { services, accounts } : { service: services[0], accounts } };
    });
    const { runtime } = await coordinatorFixture(true, openAiService, ['happier.agent.codex'], emptyStore(), true);
    await runtime.listCoordinatorAccounts();
    const services = JSON.parse(new URL(String(reads.mock.calls[0][0])).searchParams.get('services')!);
    expect(services.length).toBeGreaterThan(1);
    runtime.invalidate();
    reads.mockClear();
    expect(await runtime.listCoordinatorAccounts(undefined, services)).toEqual([testQualifiedProfile()]);
    expect(reads).toHaveBeenCalledTimes(1);
    expect(JSON.parse(new URL(String(reads.mock.calls[0][0])).searchParams.get('services')!)).toEqual(services);
    runtime.invalidate({ services: [openAiService] });
    accounts = [];
    expect(await runtime.listCoordinatorAccounts(undefined, services)).toEqual([]);
    expect(reads).toHaveBeenCalledTimes(2);
    expect(JSON.parse(new URL(String(reads.mock.calls[1][0])).searchParams.get('service')!)).toEqual(openAiService);
  });

  it('reuses an already observed complete inventory for a scoped refresh without another acquisition', async () => {
    const { runtime, inventoryReads, inventoryBatchReads } = await coordinatorFixture(true, openAiService, ['happier.agent.codex']);
    expect(await runtime.listCoordinatorAccounts()).toEqual([testQualifiedProfile()]);
    expect(inventoryBatchReads).toHaveBeenCalledTimes(1);
    expect(inventoryBatchReads.mock.calls[0][0].length).toBeGreaterThan(1);
    inventoryReads.mockClear();
    inventoryBatchReads.mockClear();
    expect(await runtime.listCoordinatorAccounts(undefined, openAiService)).toEqual([testQualifiedProfile()]);
    expect(inventoryReads).not.toHaveBeenCalled();
    expect(inventoryBatchReads).not.toHaveBeenCalled();
  });

  it('does not publish inventory invalidated during the read and retries failed reads', async () => {
    const { runtime, qualifiedApi } = await coordinatorFixture();
    qualifiedApi.listAccounts.mockImplementationOnce(async () => {
      runtime.invalidate();
      return { service: openAiService, accounts: [] };
    });
    expect(await runtime.listCoordinatorAccounts()).toEqual([testQualifiedProfile()]);
    runtime.invalidate();
    qualifiedApi.listAccounts.mockRejectedValueOnce(new Error('transport unavailable'));
    await expect(runtime.listCoordinatorAccounts()).rejects.toThrow('transport unavailable');
    expect(await runtime.listCoordinatorAccounts()).toEqual([testQualifiedProfile()]);
  });

  it('rereads after registry replacement and keeps unobserved requester inventories fresh', async () => {
    const { runtime, qualifiedApi, replaceRegistry } = await coordinatorFixture();
    await runtime.listCoordinatorAccounts();
    qualifiedApi.listAccounts.mockResolvedValue({ service: openAiService, accounts: [] });
    await replaceRegistry();
    expect(await runtime.listCoordinatorAccounts()).toEqual([]);
    expect(qualifiedApi.listAccounts).toHaveBeenCalledTimes(2);
    const requester = await coordinatorFixture(false);
    await requester.runtime.listCoordinatorAccounts();
    requester.qualifiedApi.listAccounts.mockResolvedValue({ service: openAiService, accounts: [] });
    expect(await requester.runtime.listCoordinatorAccounts()).toEqual([]);
  });

  it('lets a coordinator abort without cancelling the inventory shared with another coordinator', async () => {
    const { runtime, qualifiedApi } = await coordinatorFixture();
    let finish!: () => void;
    const read = new Promise<void>((resolve) => { finish = resolve; });
    let started!: () => void;
    const reading = new Promise<void>((resolve) => { started = resolve; });
    qualifiedApi.listAccounts.mockImplementationOnce(async () => {
      started();
      await read;
      return { service: openAiService, accounts: [testQualifiedProfile()] };
    });
    const controller = new AbortController();
    const cancelled = runtime.listCoordinatorAccounts(controller.signal);
    const active = runtime.listCoordinatorAccounts();
    await reading;
    try {
      expect(qualifiedApi.listAccounts).toHaveBeenCalledTimes(1);
      controller.abort(new Error('coordinator stopped'));
      await expect(cancelled).rejects.toThrow('coordinator stopped');
    } finally {
      finish();
      await Promise.allSettled([cancelled, active]);
    }
    expect(await active).toEqual([testQualifiedProfile()]);
    expect(qualifiedApi.listAccounts).toHaveBeenCalledTimes(1);
  });

  it('reads fresh when the Account changes observer becomes unavailable', async () => {
    const { runtime, qualifiedApi, setObserved } = await coordinatorFixture();
    await runtime.listCoordinatorAccounts();
    qualifiedApi.listAccounts.mockResolvedValue({ service: openAiService, accounts: [] });
    setObserved(false);
    expect(await runtime.listCoordinatorAccounts()).toEqual([]);
    expect(qualifiedApi.listAccounts).toHaveBeenCalledTimes(2);
  });

  it.each(['isolated requester', 'guest with an unbound admitted purpose'] as const)('refuses the custodian native login before invoking the OS credential owner for %s', async mode => {
    const acquireNativeCredentials = vi.fn(async () => ({ kind: 'httpHeaders' as const, headers: { Authorization: 'Bearer fixture-native-token' } }));
    const isolated = mode === 'isolated requester';
    const runtime = createDaemonConnectedAccountPurposeBindingRuntime({
      store: emptyStore(), credentialOwnerAccountId: 'machine-owner', allowNativeAccountCredentials: !isolated,
      establishedRuntimeOwner: { invokeWithReceipt: async () => { throw new Error('Unexpected stored Account read'); },
        invokeDirectMaterial: unavailableDirectMaterial },
      resolveQualifiedConnectedAccountV4Support: () => 'advertised',
      runtimeRegistry: { subscribe: () => () => undefined, acquire: async () => ({
        isCurrent: () => true, resolveService: () => ({ service: githubService, availability: 'available' as const,
          authentication: { ...testAuthentication, native: { systemTool: 'gh' as const } } }), materializeNative: acquireNativeCredentials, release: async () => undefined,
      }) },
    });
    const lease = isolated ? undefined : runtime.activatePurposeBindings({
      subject: { kind: 'operation', operationId: 'native-action', consumer: purpose.consumer, isCurrent: () => true },
      purposes: [purpose], bindings: [],
    });
    try {
      await expect(runtime.owner.materialize({ purpose, serviceRefs: [githubService], nativeService: githubService,
        ...(lease ? { requesterAccountId: 'guest', exactPurposeBindingSubjectId: lease.subjectId } : {}),
        request: { kind: 'httpHeaders', origin: 'https://api.github.com', headerNames: ['authorization'] },
        signal: new AbortController().signal,
      })).rejects.toMatchObject(isolated
        ? { code: 'plugin_connected_account_native_unavailable', remediation: { kind: 'selectAccount', service: githubService } }
        : { code: 'plugin_host_access_resource_not_selected' });
      expect(acquireNativeCredentials).not.toHaveBeenCalled();
    } finally {
      lease?.dispose();
    }
  });
  it('materializes a contributed non-GitHub native login without reading or writing server credentials', async () => {
    const service = { pluginId: 'acme.native', localId: 'work' };
    const origin = 'https://acme.example.test';
    const store = emptyStore();
    let nativeToken = 'ephemeral-gh-token';
    // Native acquisition is the external credential boundary supplied by this test contribution.
    const acquireNativeCredentials = vi.fn(async () => ({ kind: 'httpHeaders' as const,
      headers: { Authorization: `Bearer ${nativeToken}` } }));
    const runtime = createDaemonConnectedAccountPurposeBindingRuntime({
      store,
      establishedRuntimeOwner: {
        invokeWithReceipt: async () => { throw new Error('Native login must not materialize a stored account'); },
        invokeDirectMaterial: unavailableDirectMaterial,
      },
      resolveQualifiedConnectedAccountV4Support: () => 'advertised',
      runtimeRegistry: {
        subscribe: () => () => undefined,
        acquire: async () => ({
          isCurrent: () => true,
          resolveService: () => ({
            service: service, availability: 'available' as const,
            authentication: { ...testAuthentication, native: { systemTool: 'acme-login' } },
          }),
          materializeNative: acquireNativeCredentials,
          release: async () => undefined,
        }),
      },
    });
    await expect(runtime.owner.materialize({
      purpose, serviceRefs: [service], nativeService: service,
      request: { kind: 'httpHeaders', origin: origin, headerNames: ['authorization'] },
      signal: new AbortController().signal,
    })).resolves.toEqual({ kind: 'httpHeaders', headers: { Authorization: 'Bearer ephemeral-gh-token' } });
    expect(store.current()).toEqual({ v: 1, bindings: [] });
    const controller = new AbortController();
    const retire = vi.fn();
    const connectedAccounts = createStablePluginConnectedAccountsHost(runtime.owner).bind({
      plugin: { id: purpose.consumer.pluginId, version: '1.0.0' },
      contribution: { id: purpose.consumer.localId, qualifiedId: `${purpose.consumer.pluginId}/agents/${purpose.consumer.localId}` },
      occurrenceId: 'native-read', correlationId: 'native-read', surface: 'agent',
      signal: controller.signal, isOccurrenceCurrent: () => !controller.signal.aborted, retireReadObservation: retire,
    }, [{ purpose: purpose.purpose, serviceRefs: [service], operations: ['use'] }]);
    const refresh = vi.fn();
    const watch = connectedAccounts.watch(purpose.purpose, refresh);
    try {
      await vi.waitFor(() => expect(refresh).toHaveBeenCalledOnce());
      acquireNativeCredentials.mockClear();
      for (let index = 0; index < 24; index++) {
        runtime.invalidate({ services: [openAiService] });
        await store.update(current => current);
      }
      await new Promise<void>(resolve => setImmediate(resolve));
      expect(refresh).toHaveBeenCalledOnce();
      expect(retire).not.toHaveBeenCalled();
      nativeToken = 'rotated-native-token';
      runtime.invalidate({ services: [service] }, 'credential-updated');
      await vi.waitFor(() => expect(retire).toHaveBeenCalledOnce());
      expect(refresh).toHaveBeenCalledOnce();
      // Currentness observes only the source invalidation, never credential material.
      expect(acquireNativeCredentials).not.toHaveBeenCalled();
      await expect(connectedAccounts.getBinding(purpose.purpose)).resolves.toBeNull();
      await expect(runtime.owner.materialize({ purpose, serviceRefs: [service], nativeService: service,
        request: { kind: 'httpHeaders', origin: origin, headerNames: ['authorization'] }, signal: controller.signal,
      })).resolves.toEqual({ kind: 'httpHeaders', headers: { Authorization: 'Bearer rotated-native-token' } });
      expect(store.current()).toEqual({ v: 1, bindings: [] });
    } finally {
      watch.dispose();
      controller.abort();
    }
  });

  it('preserves Team authentication operation errors through Connected Service materialization', async () => {
    const { runtime, invokeDirectMaterial } = createInventoryRuntime({
      openTeamDirect: async () => ({
        ok: false,
        operationError: { error: 'team_authentication_policy_unavailable' },
      }),
    });
    const sessionLease = runtime.activateSessionPurposeBindings({
      sessionId: 'session-team-direct-auth', purposes: [purpose],
      bindings: [{ purpose, target: { kind: 'account', account: { service: openAiService, accountId: 'standard-openai' } } }],
      directMaterialOrigins: [{
        purpose, resourceId: 'resource-1',
        disclosedMember: { service: openAiService, accountId: 'standard-openai' },
      }],
    });

    await expect(runtime.owner.materialize({
      purpose, serviceRefs: [openAiService], sessionId: 'session-team-direct-auth',
      request: { kind: 'environment', keys: ['OPENAI_API_KEY'] }, signal: new AbortController().signal,
    })).rejects.toMatchObject({
      code: 'team_authentication_policy_unavailable',
      retryable: false,
      remediation: { kind: 'openSettings', path: '/settings/teams/authentication' },
    });
    expect(invokeDirectMaterial).not.toHaveBeenCalled();
    sessionLease.dispose();
  });

  it.each([
    ['temporarily_unavailable', 'plugin_connected_account_direct_material_temporarily_unavailable', true, { kind: 'retry' }],
    ['source_changed', 'plugin_connected_account_direct_material_source_changed', true, { kind: 'retry' }],
    ['recipient_binding_changed', 'plugin_connected_account_direct_material_recipient_binding_changed', false, { kind: 'openSettings', path: '/settings/account/security' }],
    ['team_seat_required', 'team_seat_required', false, undefined],
    ['access_removed', 'plugin_connected_account_direct_access_removed', false, { kind: 'selectAccount', service: openAiService }],
    ['unsupported_direct_source', 'plugin_connected_account_direct_material_unsupported', false, { kind: 'selectAccount', service: openAiService }],
    ['resource_corrupt', 'plugin_connected_account_direct_resource_corrupt', false, undefined],
  ] as const)(
    'preserves Team direct failure %s as Connected Account outcome %s without materialization',
    async (reason, code, retryable, remediation) => {
      const { runtime, invokeDirectMaterial } = createInventoryRuntime({
        openTeamDirect: async () => ({ ok: false, reason }),
      });
      const sessionLease = runtime.activateSessionPurposeBindings({
        sessionId: 'session-team-direct',
        purposes: [purpose],
        bindings: [{
          purpose,
          target: {
            kind: 'account',
            account: { service: openAiService, accountId: 'standard-openai' },
          },
        }],
        directMaterialOrigins: [{
          purpose,
          resourceId: 'resource-1',
          disclosedMember: { service: openAiService, accountId: 'standard-openai' },
        }],
      });

      await expect(runtime.owner.materialize({
        purpose,
        serviceRefs: [openAiService],
        sessionId: 'session-team-direct',
        request: { kind: 'environment', keys: ['OPENAI_API_KEY'] },
        signal: new AbortController().signal,
      })).rejects.toMatchObject({
        code,
        retryable,
        ...(remediation ? { remediation } : {}),
      } satisfies Partial<PluginError>);
      expect(invokeDirectMaterial).not.toHaveBeenCalled();
      sessionLease.dispose();
    },
  );

  it('preserves a typed Team direct failure from the materialization currentness check', async () => {
    let openCount = 0;
    const recordOperationCredentialUse = vi.fn();
    const { runtime } = createInventoryRuntime({
      openTeamDirect: async () => {
        openCount += 1;
        if (openCount > 1) return { ok: false, reason: 'source_changed' } as const;
        return {
          ok: true,
          payload: {
            v: 1,
            domain: 'happier.team-credential-direct-material',
            homeServerIdentityId: 'home-1',
            teamId: 'team-1',
            resourceId: 'resource-1',
            resourceRevision: 1,
            recipientAccountId: 'recipient-1',
            sourceMember: {
              kind: 'connected_account',
              service: openAiService,
              connectedAccountId: 'standard-openai',
            },
            sourceVersion: 'source-version-1',
            material: {
              kind: 'qualified_connected_account',
              credential: { v: 1, values: { token: 'direct-token' } },
              configuration: null,
              authenticationModeId: 'api_key',
            },
          },
        } as const;
      },
      invokeDirectMaterial: async (input) => {
        await input.isCurrent();
        return { kind: 'environment', env: { OPENAI_API_KEY: 'should-not-return' } };
      },
    });
    const sessionLease = runtime.activatePurposeBindings({
      subject: { kind: 'operation', operationId: 'team-direct-currentness', sessionId: 'session-team-direct-currentness', consumer: purpose.consumer, isCurrent: () => true },
      recordOperationCredentialUse,
      purposes: [purpose],
      bindings: [{
        purpose,
        target: {
          kind: 'account',
          account: { service: openAiService, accountId: 'standard-openai' },
        },
      }],
      directMaterialOrigins: [{
        purpose,
        resourceId: 'resource-1',
        disclosedMember: { service: openAiService, accountId: 'standard-openai' },
      }],
    });

    await expect(runtime.owner.materialize({
      purpose,
      serviceRefs: [openAiService],
      exactPurposeBindingSubjectId: sessionLease.subjectId,
      request: { kind: 'environment', keys: ['OPENAI_API_KEY'] },
      signal: new AbortController().signal,
    })).rejects.toMatchObject({
      code: 'plugin_connected_account_direct_material_source_changed',
      retryable: true,
      remediation: { kind: 'retry' },
    } satisfies Partial<PluginError>);
    expect(openCount).toBe(2);
    expect(recordOperationCredentialUse).not.toHaveBeenCalled();
    sessionLease.dispose();
  });

  it.each([true, false])('materializes a Session direct Team selection only through its materialization origin and the Session Team-binding admission (Team identity available: %s)', async hasTeamIdentity => {
    const opened: unknown[] = [];
    const recordOperationCredentialUse = vi.fn();
    const disclosedMember = { service: openAiService, accountId: 'source-member' };
    const { runtime, invokeDirectMaterial } = createInventoryRuntime({
      openTeamDirect: async (request) => {
        if (!('disclosedMember' in request)) {
          throw new Error('expected a Connected Account purpose direct-material request');
        }
        opened.push({
          resourceId: request.resourceId,
          consumer: request.consumer,
          slot: request.slot,
          disclosedMember: request.disclosedMember,
        });
        return {
          ok: true,
          ...(hasTeamIdentity ? { admittedResource: { teamId: 'team-1' } } : {}),
          payload: {
            v: 1,
            domain: 'happier.team-credential-direct-material',
            homeServerIdentityId: 'home-1',
            teamId: 'team-1',
            resourceId: 'resource-1',
            resourceRevision: 1,
            recipientAccountId: 'recipient-1',
            sourceMember: {
              kind: 'connected_account',
              service: openAiService,
              connectedAccountId: 'source-member',
            },
            sourceVersion: 'source-version-1',
            material: {
              kind: 'qualified_connected_account',
              credential: { v: 1, values: { token: 'direct-token' } },
              configuration: null,
              authenticationModeId: 'api_key',
            },
          },
        } as const;
      },
    });
    const sessionLease = runtime.activatePurposeBindings({
      subject: { kind: 'operation', operationId: 'team-action', sessionId: 'session-team-purpose', consumer: purpose.consumer, isCurrent: () => true },
      purposes: [purpose],
      bindings: [{ purpose, target: { kind: 'account', account: disclosedMember } }],
      directMaterialOrigins: [{ purpose, resourceId: 'resource-1', disclosedMember }],
      recordOperationCredentialUse,
    });

    await expect(runtime.owner.materialize({
      purpose,
      serviceRefs: [openAiService],
      exactPurposeBindingSubjectId: sessionLease.subjectId,
      request: { kind: 'environment', keys: ['OPENAI_API_KEY'] },
      signal: new AbortController().signal,
    })).resolves.toEqual({ kind: 'environment', env: { OPENAI_API_KEY: 'sk-team-direct' } });
    expect(opened[0]).toEqual({
      resourceId: 'resource-1',
      consumer: { kind: 'session', sessionId: 'session-team-purpose' },
      slot: { kind: 'connected_service_purpose', purpose },
      disclosedMember,
    });
    expect(invokeDirectMaterial).toHaveBeenCalledOnce();
    expect(recordOperationCredentialUse.mock.calls).toEqual([[{
      v: 1, kind: 'team_resource', label: null,
      owner: { kind: 'team', teamId: 'team-1' }, service: openAiService,
      why: { kind: 'purpose_binding', purpose, target: 'account' },
      currentness: { kind: 'current_at_materialization', resourceRevision: 1 },
    }]]);
    sessionLease.dispose();
  });

  it('opens a direct Team purpose target at pre-spawn launch materialization through the Session it launches', async () => {
    const opened: unknown[] = [];
    const disclosedMember = { service: openAiService, accountId: 'source-member' };
    const { runtime, invokeDirectMaterial } = createInventoryRuntime({
      openTeamDirect: async (request) => {
        opened.push({ consumer: request.consumer, resourceId: request.resourceId });
        return {
          ok: true,
          payload: {
            v: 1,
            domain: 'happier.team-credential-direct-material',
            homeServerIdentityId: 'home-1',
            teamId: 'team-1',
            resourceId: 'resource-1',
            resourceRevision: 1,
            recipientAccountId: 'recipient-1',
            sourceMember: {
              kind: 'connected_account',
              service: openAiService,
              connectedAccountId: 'source-member',
            },
            sourceVersion: 'source-version-1',
            material: {
              kind: 'qualified_connected_account',
              credential: { v: 1, values: { token: 'direct-token' } },
              configuration: null,
              authenticationModeId: 'api_key',
            },
          },
        } as const;
      },
    });
    const bindings = [{ purpose, target: { kind: 'account' as const, account: disclosedMember } }];
    const directMaterialOrigins = [{ purpose, resourceId: 'resource-1', disclosedMember }];
    // The exact pre-spawn subject the daemon spawn owner activates: one
    // launch operation, whose direct material belongs to the committed Session.
    const launchLease = runtime.activatePurposeBindings({
      subject: {
        kind: 'operation',
        operationId: 'materialization-identity-1',
        consumer: purpose.consumer,
        sessionId: 'session-committed-before-launch',
        isCurrent: () => true,
      },
      purposes: [purpose],
      bindings,
      directMaterialOrigins,
    });

    await expect(materializeQualifiedConnectedAccountLaunchUses({
      connectedAccountsOwner: runtime.owner,
      snapshot: {
        purposes: [purpose],
        bindings,
        environmentUses: [{ purpose, serviceRefs: [openAiService], environmentKey: 'OPENAI_API_KEY' }],
      },
      exactPurposeBindingSubjectId: launchLease.subjectId,
      signal: new AbortController().signal,
    })).resolves.toMatchObject({ env: { OPENAI_API_KEY: 'sk-team-direct' }, unsetEnvKeys: [] });
    expect(opened[0]).toEqual({
      consumer: { kind: 'session', sessionId: 'session-committed-before-launch' },
      resourceId: 'resource-1',
    });
    expect(invokeDirectMaterial).toHaveBeenCalledOnce();
    launchLease.dispose();

    // An operation that launches no Session has no Home-admitted consumer.
    expect(() => runtime.activatePurposeBindings({
      subject: {
        kind: 'operation',
        operationId: 'materialization-identity-2',
        consumer: purpose.consumer,
        isCurrent: () => true,
      },
      purposes: [purpose],
      bindings,
      directMaterialOrigins,
    })).toThrow('connected_account_operation_binding_direct_material_consumer_unsupported');
  });

  it.each([true, false])('offers non-GitHub declared native services only when requester custody allows them (%s)', async allowNativeAccountCredentials => {
    const service = { pluginId: 'acme.native', localId: 'work' };
    const runtimeRegistry: DaemonConnectedAccountRuntimeRegistry = {
      subscribe: () => () => undefined, acquire: async () => ({ isCurrent: () => true,
        resolveService: () => ({ service, availability: 'available' as const,
          authentication: PluginConnectedAccountAuthenticationV2Schema.parse({ ...testAuthentication, native: { systemTool: 'acme-login' } }) }),
        release: async () => undefined,
      }),
    };
    const runtime = createActionFormRuntime({ allowNativeAccountCredentials, runtimeRegistry, qualifiedApi: testQualifiedApi({ resultService: service, accounts: [] }) });
    await expect(runtime.listActionFormConnectedAccountOptions({ purpose, serviceRefs: [service],
      nativeServicePath: 'nativeService', signal: new AbortController().signal,
    })).resolves.toEqual(allowNativeAccountCredentials ? [{ value: service, label: 'acme-login', nativeServicePath: 'nativeService' }] : []);
    await expect(runtime.listActionFormConnectedAccountOptions({ purpose, serviceRefs: [service],
      signal: new AbortController().signal,
    })).resolves.toEqual([]);
  });

  it('projects the current bundled GitHub native declaration through the strict form-option reader', async () => {
    const service = githubService;
    const { runtime, qualifiedApi } = await coordinatorFixture(true, service);
    qualifiedApi.listAccounts.mockResolvedValue({ service, accounts: [] });
    const options = await runtime.listActionFormConnectedAccountOptions({ purpose,
      serviceRefs: [service], nativeServicePath: 'nativeService', signal: new AbortController().signal });
    expect(DaemonPluginActionFormConnectedAccountOptionsResolveResponseSchema.parse({ ok: true, options }))
      .toEqual({ ok: true, options: [{ value: service, label: 'gh', nativeServicePath: 'nativeService' }] });
  });

  it('lists only safe exact refs for an Action form purpose scope', async () => {
    const runtimeOwner = createSelectionRuntime(emptyStore());

    await expect(runtimeOwner.listActionFormConnectedAccountOptions({
      purpose,
      serviceRefs: [openAiService],
      signal: new AbortController().signal,
    })).resolves.toEqual([{
      value: {
        service: openAiService,
        accountId: 'standard-openai',
      },
      label: 'acct-standard',
    }]);
  });

  it('omits disconnected and expired accounts from Action-form options', async () => {
    const runtimeOwner = createActionFormRuntime({
      qualifiedApi: testQualifiedApi({
        accounts: [
          testQualifiedProfile({ accountId: 'expired', expiresAt: Date.now() - 1 }),
          testQualifiedProfile({ accountId: 'reauth', status: 'needs_reauth' }),
        ],
      }),
    });

    await expect(runtimeOwner.listActionFormConnectedAccountOptions({
      purpose,
      serviceRefs: [openAiService],
      signal: new AbortController().signal,
    })).resolves.toEqual([]);
  });

  it('omits legacy-unfenced V4 accounts from Action-form options', async () => {
    const legacyUnfenced: QualifiedConnectedAccountProfileV4 = {
      ...testQualifiedProfile(),
      revisionSemantics: 'legacy_unfenced',
      credentialRevision: null,
    };
    const runtimeOwner = createActionFormRuntime({
      qualifiedApi: testQualifiedApi({ accounts: [legacyUnfenced] }),
    });

    await expect(runtimeOwner.listActionFormConnectedAccountOptions({
      purpose,
      serviceRefs: [openAiService],
      signal: new AbortController().signal,
    })).resolves.toEqual([]);
  });

  it('deduplicates repeated authorized service inventory results by exact qualified ref', async () => {
    const qualifiedApi = testQualifiedApi();
    const runtimeOwner = createActionFormRuntime({ qualifiedApi });

    await expect(runtimeOwner.listActionFormConnectedAccountOptions({
      purpose,
      serviceRefs: [openAiService, openAiService],
      signal: new AbortController().signal,
    })).resolves.toEqual([{
      value: { service: openAiService, accountId: 'standard-openai' },
      label: 'acct-standard',
    }]);
    expect(qualifiedApi.listAccounts).toHaveBeenCalledTimes(2);
  });

  it('fails closed when the authorized Action-form inventory exceeds its bounded response', async () => {
    const runtimeOwner = createActionFormRuntime({
      qualifiedApi: testQualifiedApi({
        accounts: Array.from({ length: 257 }, (_, index) => testQualifiedProfile({
          accountId: `account-${index}`,
          displayName: `Account ${index}`,
        })),
      }),
    });

    await expect(runtimeOwner.listActionFormConnectedAccountOptions({
      purpose,
      serviceRefs: [openAiService],
      signal: new AbortController().signal,
    })).rejects.toMatchObject({
      code: 'plugin_ui_unavailable',
    } satisfies Partial<PluginError>);
  });

  it('rejects inventory that is no longer current after an account-list await', async () => {
    let current = true;
    const runtimeRegistry: DaemonConnectedAccountRuntimeRegistry = {
      subscribe: () => () => undefined,
      async acquire() {
        return {
          isCurrent: () => current,
          resolveService: () => ({
            service: openAiService,
            availability: 'available',
            authentication: testAuthentication,
          }),
          release: vi.fn(async () => {}),
        };
      },
    };
    const qualifiedApi = testQualifiedApi();
    qualifiedApi.listAccounts.mockImplementation(async () => {
      current = false;
      return {
        service: openAiService,
        accounts: [testQualifiedProfile()],
      };
    });
    const runtimeOwner = createActionFormRuntime({ runtimeRegistry, qualifiedApi });

    await expect(runtimeOwner.listActionFormConnectedAccountOptions({
      purpose,
      serviceRefs: [openAiService],
      signal: new AbortController().signal,
    })).rejects.toThrow('no longer current');
  });

  it('rejects an inventory response for a different Connected Account service', async () => {
    const runtimeOwner = createActionFormRuntime({
      qualifiedApi: testQualifiedApi({ resultService: githubService }),
    });

    await expect(runtimeOwner.listActionFormConnectedAccountOptions({
      purpose,
      serviceRefs: [openAiService],
      signal: new AbortController().signal,
    })).rejects.toThrow('different service');
  });

  it('publishes projection invalidation through the canonical host subscription and detaches it', () => {
    const runtimeOwner = createSelectionRuntime(selectedStore());
    const listener = vi.fn();
    const detach = runtimeOwner.subscribeInvalidations(listener);

    runtimeOwner.invalidate();
    expect(listener).toHaveBeenCalledOnce();

    detach();
    runtimeOwner.invalidate();
    expect(listener).toHaveBeenCalledOnce();
  });

  it('preserves a machine B binding omitted from machine A\'s cold registry before publishing', async () => {
    const backingStore = selectedStore();
    let updateCalls = 0;
    const store: ConnectedAccountPurposeBindingStore & Readonly<{
      current(): QualifiedConnectedAccountPurposeBindingsV1;
    }> = {
      read: backingStore.read,
      async update(mutate, signal) {
        updateCalls += 1;
        return await backingStore.update(mutate, signal);
      },
      subscribe: backingStore.subscribe,
      current: backingStore.current,
    };
    const runtimeOwner = createSelectionRuntime(store);
    const publish = vi.fn();
    const persisted = store.current();

    await runtimeOwner.reconcileRegistryPublication({
      previous: null,
      candidate: createResolvedContributionRegistry({}),
      resolveOptionalAccess: () => [],
      publish,
    });

    expect(publish).toHaveBeenCalledOnce();
    expect(updateCalls).toBe(0);
    expect(store.current()).toEqual(persisted);
  });

  it('contracts a persisted binding after an authoritative local uninstall', async () => {
    const previous = unavailableConnectedAccountActivationCandidate();
    const consumer = {
      pluginId: 'acme.unavailable.connected-account',
      localId: 'maintain',
    } as const;
    const persisted: QualifiedConnectedAccountPurposeBindingsV1 = {
      v: 1,
      bindings: [{
        purpose: {
          consumer,
          purpose: 'maintain-account',
        },
        target: {
          kind: 'account',
          account: {
            service: { pluginId: consumer.pluginId, localId: 'account' },
            accountId: 'retained-account',
          },
        },
      }],
    };
    let current = persisted;
    let updateCalls = 0;
    const store: ConnectedAccountPurposeBindingStore = {
      read: async () => current,
      async update(mutate, signal) {
        updateCalls += 1;
        current = mutate(current);
        signal?.throwIfAborted();
        return current;
      },
      subscribe() {
        return { dispose() {} };
      },
    };
    const runtimeOwner = createSelectionRuntime(store);
    const publish = vi.fn();

    await runtimeOwner.reconcileRegistryPublication({
      previous,
      candidate: createResolvedContributionRegistry({}),
      resolveOptionalAccess: () => [],
      publish,
    });

    expect(updateCalls).toBe(1);
    expect(current.bindings).toEqual([]);
    expect(publish).toHaveBeenCalledOnce();
  });

  it('publishes cold startup without a Settings mutation for a declared but unavailable plugin consumer', async () => {
    const candidate = unavailableConnectedAccountActivationCandidate();
    const consumer = {
      pluginId: 'acme.unavailable.connected-account',
      localId: 'maintain',
    } as const;
    const persisted: QualifiedConnectedAccountPurposeBindingsV1 = {
      v: 1,
      bindings: [{
        purpose: {
          consumer,
          purpose: 'maintain-account',
        },
        target: {
          kind: 'account',
          account: {
            service: { pluginId: consumer.pluginId, localId: 'account' },
            accountId: 'retained-account',
          },
        },
      }],
    };
    let updateCalls = 0;
    const store: ConnectedAccountPurposeBindingStore = {
      read: async () => persisted,
      async update() {
        updateCalls += 1;
        throw new Error('Connected Account binding settings are unavailable');
      },
      subscribe() {
        return { dispose() {} };
      },
    };
    const runtimeOwner = createSelectionRuntime(store);
    const publish = vi.fn();

    await expect(runtimeOwner.reconcileRegistryPublication({
      previous: null,
      candidate,
      candidateActivePluginIds: new Set(),
      resolveOptionalAccess: () => [],
      publish,
    })).resolves.toBeUndefined();

    expect(updateCalls).toBe(0);
    expect(publish).toHaveBeenCalledOnce();
  });

  it('materializes the exact selected qualified OpenAI account through the current plugin generation', async () => {
    const listeners = new Set<() => void>();
    const store = selectedStore();
    let generationCurrent = true;
    const invokeWithReceipt = vi.fn(async () => ({
      result: { kind: 'environment' as const, env: { OPENAI_API_KEY: 'sk-standard' } },
      basis: { credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS' },
    }));
    const runtimeOwner = createDaemonConnectedAccountPurposeBindingRuntime({
      resolveQualifiedConnectedAccountV4Support: () => 'advertised',
      // This fixture exercises only environment materialization.
      establishedRuntimeOwner: { invokeWithReceipt, invokeDirectMaterial: unavailableDirectMaterial } as unknown as Pick<
        QualifiedConnectedAccountEstablishedRuntimeOwner,
        'invokeWithReceipt' | 'invokeDirectMaterial'
      >,
      qualifiedApi: testQualifiedApi(),
      store,
      runtimeRegistry: {
        subscribe(listener) {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        async acquire() {
          return {
            isCurrent: () => generationCurrent,
            resolveService: (service) => service.pluginId === openAiService.pluginId
              && service.localId === openAiService.localId
              ? {
                  service: openAiService,
                  availability: 'available' as const,
                  authentication: testAuthentication,
                }
              : null,
            release: vi.fn(async () => {}),
          };
        },
      },
    });
    const signal = new AbortController().signal;

    await expect(runtimeOwner.owner.getBinding({
      purpose,
      serviceRefs: [openAiService],
      signal,
    })).resolves.toEqual({
      purpose: 'realtime_upstream',
      service: openAiService,
      account: { service: openAiService, accountId: 'standard-openai' },
      target: { kind: 'account', displayName: 'acct-standard' },
    });
    await expect(runtimeOwner.owner.materialize({
      purpose,
      serviceRefs: [openAiService],
      request: { kind: 'environment', keys: ['OPENAI_API_KEY'] },
      signal,
    })).resolves.toEqual({
      kind: 'environment',
      env: { OPENAI_API_KEY: 'sk-standard' },
    });
    expect(invokeWithReceipt).toHaveBeenCalledOnce();
    expect(invokeWithReceipt).toHaveBeenCalledWith(expect.objectContaining({
      account: { service: openAiService, accountId: 'standard-openai' },
      operation: {
        kind: 'materialize',
        request: { kind: 'environment', keys: ['OPENAI_API_KEY'] },
      },
    }));

    const deliveryReleases: Array<() => void> = [];
    const invalidated = vi.fn(() => new Promise<void>((resolve) => {
      deliveryReleases.push(resolve);
    }));
    const invocationController = new AbortController();
    const connectedAccounts = createStablePluginConnectedAccountsHost(runtimeOwner.owner).bind({
      plugin: { id: purpose.consumer.pluginId, version: '1.0.0' },
      contribution: {
        id: purpose.consumer.localId,
        qualifiedId: `${purpose.consumer.pluginId}/agents/${purpose.consumer.localId}`,
      },
      occurrenceId: 'generation-1',
      correlationId: 'correlation-1',
      surface: 'agent',
      session: { id: 'session-1' },
      signal: invocationController.signal,
      isOccurrenceCurrent: () => !invocationController.signal.aborted,
    }, [{
      purpose: purpose.purpose,
      serviceRefs: [openAiService],
      operations: ['use'],
    }]);
    const watch = connectedAccounts.watch(purpose.purpose, invalidated);
    await vi.waitFor(() => expect(invalidated).toHaveBeenCalledOnce());
    deliveryReleases.shift()?.();
    await Promise.resolve();

    runtimeOwner.invalidate();
    await new Promise<void>(resolve => setImmediate(resolve));
    expect(invalidated).toHaveBeenCalledOnce();

    // Removing the selected purpose publishes a change to the live observer.
    const selected = store.current();
    await store.update(() => ({ v: 1, bindings: [] }));
    runtimeOwner.invalidate();
    for (const listener of listeners) listener();
    await vi.waitFor(() => expect(invalidated).toHaveBeenCalledTimes(2));
    deliveryReleases.shift()?.();
    watch.dispose();
    await store.update(() => selected);

    generationCurrent = false;
    await expect(runtimeOwner.owner.materialize({
      purpose,
      serviceRefs: [openAiService],
      request: { kind: 'environment', keys: ['OPENAI_API_KEY'] },
      signal,
    })).rejects.toThrow('no longer current');
  });

  it('rejects a connected but expired exact qualified account before V4 materialization', async () => {
    const invokeWithReceipt = vi.fn(async () => ({
      result: {
        kind: 'environment' as const,
        env: { OPENAI_API_KEY: 'must-not-materialize' },
      },
      basis: { credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS' },
    }));
    const runtimeOwner = createDaemonConnectedAccountPurposeBindingRuntime({
      resolveQualifiedConnectedAccountV4Support: () => 'advertised',
      // This fixture rejects before any established operation can run.
      establishedRuntimeOwner: { invokeWithReceipt, invokeDirectMaterial: unavailableDirectMaterial } as unknown as Pick<
        QualifiedConnectedAccountEstablishedRuntimeOwner,
        'invokeWithReceipt' | 'invokeDirectMaterial'
      >,
      qualifiedApi: testQualifiedApi({ expiresAt: Date.now() - 1 }),
      store: selectedStore(),
      runtimeRegistry: {
        subscribe: () => () => undefined,
        async acquire() {
          return {
            isCurrent: () => true,
            resolveService: (service) => service.pluginId === openAiService.pluginId
              && service.localId === openAiService.localId
              ? {
                  service: openAiService,
                  availability: 'available' as const,
                  authentication: testAuthentication,
                }
              : null,
            release: vi.fn(async () => {}),
          };
        },
      },
    });

    await expect(runtimeOwner.owner.materialize({
      purpose,
      serviceRefs: [openAiService],
      expectedAccount: { service: openAiService, accountId: 'standard-openai' },
      request: { kind: 'environment', keys: ['OPENAI_API_KEY'] },
      signal: new AbortController().signal,
    })).rejects.toMatchObject({
      code: 'plugin_host_access_resource_not_selected',
    });
    expect(invokeWithReceipt).not.toHaveBeenCalled();
  });

  it('fails owned-account materialization closed when the qualified inventory is unavailable', async () => {
    const runtimeOwner = createSelectionRuntime(selectedStore(), 'absent');

    await expect(runtimeOwner.owner.materialize({
      purpose,
      serviceRefs: [openAiService],
      request: { kind: 'environment', keys: ['OPENAI_API_KEY'] },
      signal: new AbortController().signal,
    })).rejects.toMatchObject({
      name: 'PluginError',
      code: 'plugin_host_access_resource_not_selected',
      retryable: false,
    });
  });

  it('reads current qualified GitHub credentials through the real purpose owner and registered runtime leaf', async () => {
    const happyHomeDir = await mkdtemp(
      join(tmpdir(), 'happier-purpose-github-account-'),
    );
    const registry = await resolveExecutablePluginRuntimeRegistry({
      happyHomeDir,
      pluginIds: [githubService.pluginId],
      resolveDevelopmentSourceAuthority,
    });
    let generationCurrent = true;
    const release = vi.fn(async () => undefined);
    const reloadController = {
      async acquireRuntimeRegistry() {
        return {
          registry,
          source: 'active' as const,
          durableRevision: registry.durableRevision ?? -1,
          release,
        };
      },
      isRuntimeRegistryCurrent(candidate: typeof registry) {
        return generationCurrent && candidate === registry;
      },
      subscribe() {
        return () => undefined;
      },
    };
    const account = { service: githubService, accountId: 'github-work' };
    const profile: QualifiedConnectedAccountProfileV4 = {
      ref: account,
      authenticationModeId: 'fine-grained-pat',
      status: 'connected',
      kind: 'token',
      revisionSemantics: 'revisioned',
      credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS',
      configurationRevision: null,
      configurationReady: true,
      expiresAt: null,
      providerIdentity: { accountId: 'github-account-id' },
      scopes: [],
    };
    const credentialContent = sealQualifiedConnectedAccountContentEnvelope({
      kind: 'credential',
      accountMode: 'plain',
      payload: { v: 1, values: { token: 'github-token' } },
      randomBytes: (length) => new Uint8Array(length),
    });
    let credentialReads = 0;
    // HTTP is the boundary: keep the qualified parser, persistence reader and runtime real.
    const credentialHttp = vi.spyOn(axios, 'get').mockImplementation(async (url) => {
      if (url.includes('/v4/connect/qualified/accounts?')) {
        return { status: 200, data: { service: githubService, accounts: [profile] } };
      }
      if (!url.includes('/v4/connect/qualified/credential?')) {
        throw new Error(`Unexpected Connected Account route: ${url}`);
      }
      credentialReads += 1;
      return {
        status: 200,
        data: {
          ref: account,
          authenticationModeId: 'fine-grained-pat',
          revisionSemantics: 'revisioned',
          credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS',
          configurationRevision: null,
          content: credentialContent,
          metadata: { scopes: [] },
        },
      };
    });
    const configuration = {
      read: vi.fn(async () => null),
      secrets: {
        admit: vi.fn(async () => undefined),
        has: vi.fn(async () => false),
        read: vi.fn(async () => null),
      },
    };
    const credentials = {
      token: 'happier-token',
      encryption: {
        type: 'legacy' as const,
        secret: new Uint8Array([1, 2, 3]),
      },
    };
    const establishedRuntimeOwner =
      createQualifiedConnectedAccountEstablishedRuntimeOwner({
        reloadController,
        credentials,
        getAccountEncryptionMode: async () => 'plain',
        configuration,
      });
    const runtimeOwner = createDaemonConnectedAccountPurposeBindingRuntime({
      establishedRuntimeOwner,
      resolveQualifiedConnectedAccountV4Support: () => 'advertised',
      qualifiedApi: {
        ...testQualifiedApi(),
        async listAccounts(service, signal) {
          return await listQualifiedConnectedAccountsV4({
            token: credentials.token,
            service,
            signal,
          });
        },
      },
      store: selectedStore({
        service: githubService,
        accountId: 'github-work',
      }),
      reloadController,
    });
    const materializationRequest = {
      kind: 'httpHeaders' as const,
      origin: 'https://github.com',
      headerNames: ['authorization'],
    };

    try {
      await expect(runtimeOwner.owner.materialize({
        purpose,
        serviceRefs: [githubService],
        request: materializationRequest,
        signal: new AbortController().signal,
      })).resolves.toEqual({
        kind: 'httpHeaders',
        headers: { Authorization: 'Bearer github-token' },
      });
      // The admitted credential is the one that's handed out; nothing rereads it on the way.
      expect(credentialReads).toBe(1);

      const profileReadsBeforeRetirement =
        credentialHttp.mock.calls.length;
      generationCurrent = false;
      await expect(runtimeOwner.owner.materialize({
        purpose,
        serviceRefs: [githubService],
        request: materializationRequest,
        signal: new AbortController().signal,
      })).rejects.toThrow('no longer current');
      expect(credentialHttp).toHaveBeenCalledTimes(
        profileReadsBeforeRetirement,
      );
    } finally {
      credentialHttp.mockRestore();
      await registry.dispose();
      await rm(happyHomeDir, { recursive: true, force: true });
    }
  });

  it('materializes the declared OpenAI API-key descriptor through its registered plugin runtime', async () => {
    const happyHomeDir = await mkdtemp(join(tmpdir(), 'happier-purpose-account-'));
    const registry = await resolveExecutablePluginRuntimeRegistry({
      happyHomeDir,
      pluginIds: [openAiService.pluginId],
      resolveDevelopmentSourceAuthority,
    });
    let generationCurrent = true;
    const release = vi.fn(async () => undefined);
    const reloadController = {
      async acquireRuntimeRegistry() {
        return {
          registry,
          source: 'active' as const,
          durableRevision: registry.durableRevision ?? -1,
          release,
        };
      },
      isRuntimeRegistryCurrent(candidate: typeof registry) {
        return generationCurrent && candidate === registry;
      },
      subscribe() {
        return () => undefined;
      },
    };
    const credentialContent = sealQualifiedConnectedAccountContentEnvelope({
      kind: 'credential',
      accountMode: 'plain',
      payload: {
        v: 1,
        values: { token: 'sk-host-adapter' },
      },
      randomBytes: (length) => new Uint8Array(length),
    });
    const readCredential = vi.fn(async () => ({
      ref: {
        service: openAiService,
        accountId: 'standard-openai',
      },
      authenticationModeId: 'api-key',
      revisionSemantics: 'revisioned' as const,
      credentialRevision: 'credential-1',
      configurationRevision: null,
      content: credentialContent,
      metadata: { scopes: [] },
    }));
    const readConfiguration = vi.fn(async () => null);
    const establishedRuntimeOwner =
      createQualifiedConnectedAccountEstablishedRuntimeOwner({
        reloadController,
        credentials: {
          token: 'happier-token',
          encryption: { type: 'legacy', secret: new Uint8Array([1, 2, 3]) },
        },
        getAccountEncryptionMode: vi.fn(async () => 'plain' as const),
        readCredential,
        readConfiguration,
        configuration: {
          read: vi.fn(async () => null),
          secrets: {
            admit: vi.fn(async () => undefined),
            has: vi.fn(async () => false),
            read: vi.fn(async () => null),
          },
        },
      });
    const runtimeOwner = createDaemonConnectedAccountPurposeBindingRuntime({
      resolveQualifiedConnectedAccountV4Support: () => 'advertised',
      establishedRuntimeOwner,
      qualifiedApi: testQualifiedApi(),
      store: selectedStore(),
      reloadController,
    });
    const signal = new AbortController().signal;

    try {
      await expect(runtimeOwner.owner.materialize({
        purpose,
        serviceRefs: [openAiService],
        request: { kind: 'environment', keys: ['OPENAI_API_KEY'] },
        signal,
      })).resolves.toEqual({
        kind: 'environment',
        env: { OPENAI_API_KEY: 'sk-host-adapter' },
      });
      await expect(runtimeOwner.owner.materialize({
        purpose,
        serviceRefs: [openAiService],
        request: {
          kind: 'httpHeaders',
          origin: 'https://api.openai.com',
          headerNames: ['authorization'],
        },
        signal,
      })).resolves.toEqual({
        kind: 'httpHeaders',
        headers: { Authorization: 'Bearer sk-host-adapter' },
      });
      await expect(runtimeOwner.owner.materialize({
        purpose,
        serviceRefs: [openAiService],
        request: {
          kind: 'httpHeaders',
          origin: 'https://example.test',
          headerNames: ['authorization'],
        },
        signal,
      })).rejects.toThrow(/origin/i);
      expect(readCredential).toHaveBeenCalled();
      expect(readConfiguration).not.toHaveBeenCalled();
      expect(release).toHaveBeenCalled();

      generationCurrent = false;
      await expect(runtimeOwner.owner.materialize({
        purpose,
        serviceRefs: [openAiService],
        request: { kind: 'environment', keys: ['OPENAI_API_KEY'] },
        signal,
      })).rejects.toThrow('no longer current');
    } finally {
      await registry.dispose();
      await rm(happyHomeDir, { recursive: true, force: true });
    }
  });

  it('asks through the current-session interaction owner and persists the exact authorized target', async () => {
    const store = emptyStore();
    const seenRequests: HostSessionInteractionRequest[] = [];
    const interactions = new TestInteractions(async (request) => {
      seenRequests.push(request);
      if (request.kind !== 'questions') throw new Error('questions expected');
      const question = request.questions[0];
      if (!question || question.type !== 'singleChoice') throw new Error('single choice expected');
      const chosen = question.choices.find((choice) => choice.label === 'Primary upstreams');
      if (!chosen) throw new Error('group choice expected');
      return {
        requestId: 'test-request-1',
        kind: 'questions',
        status: 'answered',
        answers: {
          [question.id]: {
            kind: 'singleChoice',
            answer: { kind: 'choice', choiceId: chosen.id },
          },
        },
      };
    });
    const runtimeOwner = createSelectionRuntime(store);

    await expect(runtimeOwner.owner.requestSelection({
      purpose,
      serviceRefs: [openAiService],
      currentSession: { interactions },
      assertGenerationCurrent: () => undefined,
      reason: 'Choose realtime auth',
      signal: new AbortController().signal,
    })).resolves.toEqual({
      purpose: 'realtime_upstream',
      service: openAiService,
      account: {
        service: openAiService,
        accountId: 'standard-openai',
      },
      target: { kind: 'group', displayName: 'Primary upstreams' },
    });

    expect(seenRequests).toHaveLength(1);
    expect(JSON.stringify(seenRequests[0])).not.toContain('needs-reauth');
    expect(store.current()).toEqual({
      v: 1,
      bindings: [{
        purpose,
        target: {
          kind: 'group',
          service: openAiService,
          groupId: 'primary',
        },
      }],
    });
  });

  it.each([64, 65, 256, 501])(
    'pages %i authorized targets through bounded transient questions',
    async (candidateCount) => {
      const store = emptyStore();
      const seenRequests: HostSessionQuestionsRequest[] = [];
      const interactions = new TestInteractions(async (request) => {
        if (request.kind !== 'questions') throw new Error('questions expected');
        seenRequests.push(request);
        const question = request.questions[0];
        if (!question || question.type !== 'singleChoice') {
          throw new Error('single choice expected');
        }
        expect(question.choices.length).toBeLessThanOrEqual(
          MAX_INTERACTION_TRANSIENT_CHOICES_V1,
        );
        const target = question.choices.find(
          (choice) => choice.label === `Account ${candidateCount - 1}`,
        );
        const choice = target ?? question.choices.find((candidate) => candidate.label === 'Next page');
        if (!choice) throw new Error('target or next-page choice expected');
        return {
          requestId: `test-request-${seenRequests.length}`,
          kind: 'questions',
          status: 'answered',
          answers: {
            [question.id]: {
              kind: 'singleChoice',
              answer: { kind: 'choice', choiceId: choice.id },
            },
          },
        };
      });
      const runtimeOwner = createSelectionRuntime(
        store,
        'advertised',
        testQualifiedApi({
          accounts: Array.from({ length: candidateCount }, (_, index) =>
            testQualifiedProfile({
              accountId: `account-${index}`,
              displayName: `Account ${index}`,
            })),
        }),
      );

      await expect(runtimeOwner.owner.requestSelection({
        purpose,
        serviceRefs: [openAiService],
        currentSession: { interactions },
        assertGenerationCurrent: () => undefined,
        reason: 'Choose realtime auth',
        signal: new AbortController().signal,
      })).resolves.toMatchObject({
        account: { accountId: `account-${candidateCount - 1}` },
      });

      expect(seenRequests).toHaveLength(
        candidateCount <= MAX_INTERACTION_TRANSIENT_CHOICES_V1
          ? 1
          : Math.ceil(candidateCount / (MAX_INTERACTION_TRANSIENT_CHOICES_V1 - 2)),
      );
      expect(store.current().bindings).toEqual([{
        purpose,
        target: {
          kind: 'account',
          account: {
            service: openAiService,
            accountId: `account-${candidateCount - 1}`,
          },
        },
      }]);
    },
  );

  it('supports previous and next navigation without changing candidate authority', async () => {
    const store = emptyStore();
    const visitedPages: string[][] = [];
    const interactions = new TestInteractions(async (request) => {
      if (request.kind !== 'questions') throw new Error('questions expected');
      const question = request.questions[0];
      if (!question || question.type !== 'singleChoice') throw new Error('single choice expected');
      visitedPages.push(question.choices.map((choice) => choice.label ?? choice.id));
      const desiredLabel = visitedPages.length === 1
        ? 'Next page'
        : visitedPages.length === 2
          ? 'Previous page'
          : visitedPages.length === 3
            ? 'Next page'
            : 'Account 64';
      const choice = question.choices.find((candidate) => candidate.label === desiredLabel);
      if (!choice) throw new Error(`${desiredLabel} choice expected`);
      return {
        requestId: `test-request-${visitedPages.length}`,
        kind: 'questions',
        status: 'answered',
        answers: {
          [question.id]: {
            kind: 'singleChoice',
            answer: { kind: 'choice', choiceId: choice.id },
          },
        },
      };
    });
    const runtimeOwner = createSelectionRuntime(
      store,
      'advertised',
      testQualifiedApi({
        accounts: Array.from({ length: 65 }, (_, index) => testQualifiedProfile({
          accountId: `account-${index}`,
          displayName: `Account ${index}`,
        })),
      }),
    );

    await expect(runtimeOwner.owner.requestSelection({
      purpose,
      serviceRefs: [openAiService],
      currentSession: { interactions },
      assertGenerationCurrent: () => undefined,
      reason: 'Choose realtime auth',
      signal: new AbortController().signal,
    })).resolves.toMatchObject({ account: { accountId: 'account-64' } });
    expect(visitedPages).toHaveLength(4);
  });

  it('rejects a choice id replayed from a different page', async () => {
    const store = emptyStore();
    let firstPageTargetId: string | null = null;
    let requestCount = 0;
    const interactions = new TestInteractions(async (request) => {
      if (request.kind !== 'questions') throw new Error('questions expected');
      const question = request.questions[0];
      if (!question || question.type !== 'singleChoice') throw new Error('single choice expected');
      requestCount += 1;
      if (requestCount === 1) {
        firstPageTargetId = question.choices[0]?.id ?? null;
        const next = question.choices.find((choice) => choice.label === 'Next page');
        if (!next) throw new Error('next-page choice expected');
        return {
          requestId: 'test-request-1',
          kind: 'questions',
          status: 'answered',
          answers: {
            [question.id]: {
              kind: 'singleChoice',
              answer: { kind: 'choice', choiceId: next.id },
            },
          },
        };
      }
      if (!firstPageTargetId) throw new Error('first-page target id expected');
      return {
        requestId: 'test-request-2',
        kind: 'questions',
        status: 'answered',
        answers: {
          [question.id]: {
            kind: 'singleChoice',
            answer: { kind: 'choice', choiceId: firstPageTargetId },
          },
        },
      };
    });
    const runtimeOwner = createSelectionRuntime(
      store,
      'advertised',
      testQualifiedApi({
        accounts: Array.from({ length: 65 }, (_, index) => testQualifiedProfile({
          accountId: `account-${index}`,
          displayName: `Account ${index}`,
        })),
      }),
    );

    await expect(runtimeOwner.owner.requestSelection({
      purpose,
      serviceRefs: [openAiService],
      currentSession: { interactions },
      assertGenerationCurrent: () => undefined,
      reason: 'Choose realtime auth',
      signal: new AbortController().signal,
    })).rejects.toMatchObject({
      code: 'plugin_connected_account_binding_out_of_scope',
    } satisfies Partial<PluginError>);
    expect(store.current().bindings).toEqual([]);
  });

  it('preserves typed cancellation on a later selection page', async () => {
    const store = emptyStore();
    let requestCount = 0;
    const interactions = new TestInteractions(async (request) => {
      if (request.kind !== 'questions') throw new Error('questions expected');
      requestCount += 1;
      if (requestCount === 2) {
        return { requestId: 'test-request-2', kind: 'questions', status: 'userCancelled' };
      }
      const question = request.questions[0];
      if (!question || question.type !== 'singleChoice') throw new Error('single choice expected');
      const next = question.choices.find((choice) => choice.label === 'Next page');
      if (!next) throw new Error('next-page choice expected');
      return {
        requestId: 'test-request-1',
        kind: 'questions',
        status: 'answered',
        answers: {
          [question.id]: {
            kind: 'singleChoice',
            answer: { kind: 'choice', choiceId: next.id },
          },
        },
      };
    });
    const runtimeOwner = createSelectionRuntime(
      store,
      'advertised',
      testQualifiedApi({
        accounts: Array.from({ length: 65 }, (_, index) => testQualifiedProfile({
          accountId: `account-${index}`,
        })),
      }),
    );

    await expect(runtimeOwner.owner.requestSelection({
      purpose,
      serviceRefs: [openAiService],
      currentSession: { interactions },
      assertGenerationCurrent: () => undefined,
      reason: 'Choose realtime auth',
      signal: new AbortController().signal,
    })).rejects.toMatchObject({ code: 'plugin_ui_cancelled' } satisfies Partial<PluginError>);
    expect(requestCount).toBe(2);
    expect(store.current().bindings).toEqual([]);
  });

  it('stops paging with the exact generation-retirement failure', async () => {
    const store = emptyStore();
    let current = true;
    let requestCount = 0;
    const retired = new PluginError({
      code: 'plugin_final_generation_retired',
      message: 'Plugin generation is no longer current',
    });
    const interactions = new TestInteractions(async (request) => {
      if (request.kind !== 'questions') throw new Error('questions expected');
      requestCount += 1;
      const question = request.questions[0];
      if (!question || question.type !== 'singleChoice') throw new Error('single choice expected');
      const next = question.choices.find((choice) => choice.label === 'Next page');
      if (!next) throw new Error('next-page choice expected');
      current = false;
      return {
        requestId: 'test-request-1',
        kind: 'questions',
        status: 'answered',
        answers: {
          [question.id]: {
            kind: 'singleChoice',
            answer: { kind: 'choice', choiceId: next.id },
          },
        },
      };
    });
    const runtimeOwner = createSelectionRuntime(
      store,
      'advertised',
      testQualifiedApi({
        accounts: Array.from({ length: 65 }, (_, index) => testQualifiedProfile({
          accountId: `account-${index}`,
        })),
      }),
    );

    await expect(runtimeOwner.owner.requestSelection({
      purpose,
      serviceRefs: [openAiService],
      currentSession: { interactions },
      assertGenerationCurrent: () => {
        if (!current) throw retired;
      },
      reason: 'Choose realtime auth',
      signal: new AbortController().signal,
    })).rejects.toBe(retired);
    expect(requestCount).toBe(1);
    expect(store.current().bindings).toEqual([]);
  });

  it('preserves requester abort while advancing pages', async () => {
    const store = emptyStore();
    const abort = new AbortController();
    let requestCount = 0;
    const interactions = new TestInteractions(async (request) => {
      if (request.kind !== 'questions') throw new Error('questions expected');
      requestCount += 1;
      const question = request.questions[0];
      if (!question || question.type !== 'singleChoice') throw new Error('single choice expected');
      const next = question.choices.find((choice) => choice.label === 'Next page');
      if (!next) throw new Error('next-page choice expected');
      abort.abort();
      return {
        requestId: 'test-request-1',
        kind: 'questions',
        status: 'answered',
        answers: {
          [question.id]: {
            kind: 'singleChoice',
            answer: { kind: 'choice', choiceId: next.id },
          },
        },
      };
    });
    const runtimeOwner = createSelectionRuntime(
      store,
      'advertised',
      testQualifiedApi({
        accounts: Array.from({ length: 65 }, (_, index) => testQualifiedProfile({
          accountId: `account-${index}`,
        })),
      }),
    );

    await expect(runtimeOwner.owner.requestSelection({
      purpose,
      serviceRefs: [openAiService],
      currentSession: { interactions },
      assertGenerationCurrent: () => undefined,
      reason: 'Choose realtime auth',
      signal: abort.signal,
    })).rejects.toMatchObject({ name: 'AbortError' });
    expect(requestCount).toBe(1);
    expect(store.current().bindings).toEqual([]);
  });

  it('does not offer an expired account through the incumbent interactive selection path', async () => {
    const interactions = new TestInteractions(async () => {
      throw new Error('Expired accounts must be filtered before a question is presented');
    });
    const runtimeOwner = createSelectionRuntime(
      emptyStore(),
      'advertised',
      testQualifiedApi({ expiresAt: Date.now() - 1 }),
    );

    await expect(runtimeOwner.owner.requestSelection({
      purpose,
      serviceRefs: [openAiService],
      currentSession: { interactions },
      assertGenerationCurrent: () => undefined,
      reason: 'Choose realtime auth',
      signal: new AbortController().signal,
    })).rejects.toMatchObject({
      code: 'plugin_host_access_resource_not_selected',
    } satisfies Partial<PluginError>);
  });

  it('returns typed cancellation and never persists a selection', async () => {
    const store = emptyStore();
    const runtimeOwner = createSelectionRuntime(store);
    const interactions = new TestInteractions(async (request) => {
      if (request.kind !== 'questions') throw new Error('questions expected');
      return { requestId: 'test-request-1', kind: 'questions', status: 'userCancelled' };
    });

    await expect(runtimeOwner.owner.requestSelection({
      purpose,
      serviceRefs: [openAiService],
      currentSession: { interactions },
      assertGenerationCurrent: () => undefined,
      reason: 'Choose realtime auth',
      signal: new AbortController().signal,
    })).rejects.toMatchObject({
      code: 'plugin_ui_cancelled',
    } satisfies Partial<PluginError>);
    expect(store.current().bindings).toEqual([]);
  });

  it('rejects an unknown opaque choice and never persists a selection', async () => {
    const store = emptyStore();
    const runtimeOwner = createSelectionRuntime(store);
    const interactions = new TestInteractions(async (request) => {
      if (request.kind !== 'questions') throw new Error('questions expected');
      return {
        requestId: 'test-request-1',
        kind: 'questions',
        status: 'answered',
        answers: {
          [request.questions[0].id]: {
            kind: 'singleChoice',
            answer: { kind: 'choice', choiceId: 'target-0-forged-suffix' },
          },
        },
      };
    });

    await expect(runtimeOwner.owner.requestSelection({
      purpose,
      serviceRefs: [openAiService],
      currentSession: { interactions },
      assertGenerationCurrent: () => undefined,
      reason: 'Choose realtime auth',
      signal: new AbortController().signal,
    })).rejects.toMatchObject({
      code: 'plugin_connected_account_binding_out_of_scope',
    } satisfies Partial<PluginError>);
    expect(store.current().bindings).toEqual([]);
  });

  it('does not persist the answered choice after the consumer generation retires', async () => {
    const store = emptyStore();
    const runtimeOwner = createSelectionRuntime(store);
    const interactions = new TestInteractions(async (request) => {
      if (request.kind !== 'questions') throw new Error('questions expected');
      const question = request.questions[0];
      if (question.type !== 'singleChoice') throw new Error('single choice expected');
      return {
        requestId: 'test-request-1',
        kind: 'questions',
        status: 'answered',
        answers: {
          [question.id]: {
            kind: 'singleChoice',
            answer: { kind: 'choice', choiceId: question.choices[0].id },
          },
        },
      };
    });
    const generationRetired = new PluginError({
      code: 'plugin_final_generation_retired',
      message: 'Plugin generation is no longer current',
    });

    await expect(runtimeOwner.owner.requestSelection({
      purpose,
      serviceRefs: [openAiService],
      currentSession: { interactions },
      assertGenerationCurrent: () => {
        throw generationRetired;
      },
      reason: 'Choose realtime auth',
      signal: new AbortController().signal,
    })).rejects.toBe(generationRetired);
    expect(store.current().bindings).toEqual([]);
  });

  it('fails selection typed and leaves no binding without a current session', async () => {
    const store = emptyStore();
    const runtimeOwner = createDaemonConnectedAccountPurposeBindingRuntime({
      resolveQualifiedConnectedAccountV4Support: () => 'advertised',
      establishedRuntimeOwner: {
        async invokeWithReceipt() {
          throw new Error('no-session selection must fail before materialization');
        },
        invokeDirectMaterial: unavailableDirectMaterial,
      },
      store,
      runtimeRegistry: {
        subscribe: () => () => undefined,
        async acquire() {
          throw new Error('no-session selection must fail before inventory access');
        },
      },
    });

    await expect(runtimeOwner.owner.requestSelection({
      purpose,
      serviceRefs: [openAiService],
      assertGenerationCurrent: () => undefined,
      reason: 'Choose realtime auth',
      signal: new AbortController().signal,
    })).rejects.toMatchObject({
      code: 'plugin_ui_unavailable',
    } satisfies Partial<PluginError>);
    expect(store.current().bindings).toEqual([]);
  });
  it('projects only the exact current account target and never admits a same-service account', async () => {
    const store = selectedStore();
    const { runtime, resolveConnectedAccountEndpoints } = createInventoryRuntime({
      accounts: [
        testQualifiedProfile({ accountId: 'standard-openai', displayName: 'Selected account' }),
        testQualifiedProfile({ accountId: 'second-openai', displayName: 'Other account' }),
      ],
      originsByAccountId: {
        'standard-openai': ['https://eu.example.test'],
        // A path-prefixed deployment publishes both facts: HostAccess still
        // governs by the origin while a source routes by the configured base.
        'second-openai': ['https://us.example.test/acme'],
      },
      store,
    });

    await expect(runtime.owner.listAccounts({
      purpose,
      serviceRefs: [openAiService],
      limit: 256,
      signal: new AbortController().signal,
    })).resolves.toEqual({
      status: 'complete',
      accounts: [
        {
          account: { service: openAiService, accountId: 'standard-openai' },
          displayName: 'Selected account',
          state: 'connected',
          connectedAccountOrigins: ['https://eu.example.test'],
          connectedAccountBases: ['https://eu.example.test'],
        },
      ],
    });
    expect(resolveConnectedAccountEndpoints).toHaveBeenCalledTimes(1);

    await expect(runtime.owner.materializeListedAccount({
      purpose,
      serviceRefs: [openAiService],
      account: { service: openAiService, accountId: 'second-openai' },
      request: { kind: 'environment', keys: ['OPENAI_API_KEY'] },
      signal: new AbortController().signal,
    })).rejects.toMatchObject({
      code: 'plugin_connected_account_binding_out_of_scope',
    } satisfies Partial<PluginError>);
  });

  it('projects only the current enabled members of a group target', async () => {
    const group: QualifiedConnectedAccountGroupV4 = {
      v: 1,
      ref: { service: openAiService, groupId: 'primary' },
      incarnation: 'qualified-group-row-primary',
      displayName: 'Primary upstreams',
      policy: DEFAULT_CONNECTED_SERVICE_AUTH_GROUP_POLICY_V2,
      activeConnectedAccountId: 'standard-openai',
      generation: 1,
      runtimeStateRevision: 0,
      state: {},
      createdAt: 1,
      updatedAt: 1,
      members: [{
        v: 1,
        connectedAccountId: 'standard-openai',
        priority: 1,
        enabled: true,
        state: {},
        createdAt: 1,
        updatedAt: 1,
      }, {
        v: 1,
        connectedAccountId: 'backup-openai',
        priority: 2,
        enabled: true,
        state: {},
        createdAt: 1,
        updatedAt: 1,
      }, {
        v: 1,
        connectedAccountId: 'disabled-openai',
        priority: 3,
        enabled: false,
        state: {},
        createdAt: 1,
        updatedAt: 1,
      }],
    };
    const store: ConnectedAccountPurposeBindingStore = {
      read: async () => ({
        v: 1,
        bindings: [{
          purpose,
          target: { kind: 'group', service: openAiService, groupId: 'primary' },
        }],
      }),
      update: async (mutate) => mutate({
        v: 1,
        bindings: [{
          purpose,
          target: { kind: 'group', service: openAiService, groupId: 'primary' },
        }],
      }),
      subscribe: () => ({ dispose() {} }),
    };
    const { runtime } = createInventoryRuntime({
      accounts: [
        testQualifiedProfile({ accountId: 'standard-openai' }),
        testQualifiedProfile({ accountId: 'backup-openai' }),
        testQualifiedProfile({ accountId: 'disabled-openai' }),
        testQualifiedProfile({ accountId: 'unrelated-openai' }),
      ],
      group,
      store,
    });

    await expect(runtime.owner.listAccounts({
      purpose,
      serviceRefs: [openAiService],
      limit: 256,
      signal: new AbortController().signal,
    })).resolves.toMatchObject({
      status: 'complete',
      accounts: [
        { account: { service: openAiService, accountId: 'backup-openai' } },
        { account: { service: openAiService, accountId: 'standard-openai' } },
      ],
    });

    await expect(runtime.owner.materializeListedAccount({
      purpose,
      serviceRefs: [openAiService],
      account: { service: openAiService, accountId: 'unrelated-openai' },
      request: { kind: 'environment', keys: ['OPENAI_API_KEY'] },
      signal: new AbortController().signal,
    })).rejects.toMatchObject({
      code: 'plugin_connected_account_binding_out_of_scope',
    } satisfies Partial<PluginError>);
  });

  it('finishes one admitted listed acquisition without postread metadata or authority acquisitions', async () => {
    const store = selectedStore();
    const readBindings = vi.spyOn(store, 'read');
    let readsAtAcquisition: Readonly<{ inventory: number; bindings: number; origins: number }> | undefined;
    const { runtime, qualifiedApi, invokeWithReceipt, resolveConnectedAccountEndpoints } = createInventoryRuntime({
      accounts: [
        testQualifiedProfile({ accountId: 'standard-openai' }),
        testQualifiedProfile({ accountId: 'second-openai' }),
      ],
      store,
      originsByAccountId: { 'standard-openai': ['https://cloud.example.test'] },
      invokeWithReceipt: async () => {
        readsAtAcquisition = { inventory: qualifiedApi.listAccounts.mock.calls.length,
          bindings: readBindings.mock.calls.length, origins: resolveConnectedAccountEndpoints.mock.calls.length };
        await store.update(() => ({
          v: 1,
          bindings: [{
            purpose,
            target: {
              kind: 'account',
              account: { service: openAiService, accountId: 'second-openai' },
            },
          }],
        }));
        return {
          result: { kind: 'httpHeaders' as const, headers: { authorization: 'Bearer listed' } },
          basis: { credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS' },
        };
      },
    });

    await expect(runtime.owner.listAccounts({ purpose, serviceRefs: [openAiService],
      signal: new AbortController().signal })).resolves.toMatchObject({ status: 'complete' });
    expect.soft(readBindings).toHaveBeenCalledOnce();
    readBindings.mockClear();
    resolveConnectedAccountEndpoints.mockClear();
    const inventoryBeforeMaterialization = qualifiedApi.listAccounts.mock.calls.length;

    await expect(runtime.owner.materializeListedAccount({
      purpose,
      serviceRefs: [openAiService],
      account: { service: openAiService, accountId: 'standard-openai' },
      request: { kind: 'httpHeaders', origin: 'https://cloud.example.test', headerNames: ['authorization'] },
      signal: new AbortController().signal,
    })).resolves.toEqual({ kind: 'httpHeaders', headers: { authorization: 'Bearer listed' } });
    expect(invokeWithReceipt).toHaveBeenCalledOnce();
    expect(readsAtAcquisition).toBeDefined();
    expect(readsAtAcquisition!.inventory - inventoryBeforeMaterialization).toBe(1);
    expect({ inventory: qualifiedApi.listAccounts.mock.calls.length,
      bindings: readBindings.mock.calls.length, origins: resolveConnectedAccountEndpoints.mock.calls.length }).toEqual(readsAtAcquisition);
    expect(resolveConnectedAccountEndpoints).not.toHaveBeenCalled();
  });

  it('records the admitted listed group member when its generation changes after acquisition', async () => {
    const recordOperationCredentialUse = vi.fn();
    let currentGroup = testQualifiedGroup({
      activeAccountId: 'standard-openai',
      members: [{ accountId: 'standard-openai' }, { accountId: 'backup-openai' }],
    });
    const { runtime, qualifiedApi, invokeWithReceipt } = createInventoryRuntime({
      accounts: [
        testQualifiedProfile({ accountId: 'standard-openai' }),
        testQualifiedProfile({ accountId: 'backup-openai' }),
      ],
      group: currentGroup,
      store: selectedGroupStore(),
      invokeWithReceipt: async () => {
        currentGroup = testQualifiedGroup({
          activeAccountId: 'standard-openai',
          generation: 2,
          members: [{ accountId: 'standard-openai' }, { accountId: 'backup-openai' }],
        });
        return {
          result: { kind: 'environment' as const, env: { OPENAI_API_KEY: 'sk-listed' } },
          basis: { credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS' },
        };
      },
    });
    qualifiedApi.readGroup.mockImplementation(async () => currentGroup);
    const lease = runtime.activatePurposeBindings({
      subject: { kind: 'operation', operationId: 'listed-generation-change', consumer: purpose.consumer, isCurrent: () => true },
      purposes: [purpose], bindings: [{ purpose, target: { kind: 'group', service: openAiService, groupId: 'primary' } }],
      recordOperationCredentialUse,
    });

    await expect(runtime.owner.materializeListedAccount({
      purpose,
      serviceRefs: [openAiService],
      exactPurposeBindingSubjectId: lease.subjectId,
      account: { service: openAiService, accountId: 'standard-openai' },
      request: { kind: 'environment', keys: ['OPENAI_API_KEY'] },
      signal: new AbortController().signal,
    })).resolves.toEqual({ kind: 'environment', env: { OPENAI_API_KEY: 'sk-listed' } });
    expect(invokeWithReceipt).toHaveBeenCalledOnce();
    expect(recordOperationCredentialUse).toHaveBeenCalledOnce();
    lease.dispose();
  });

  it('retains physical listed-account refusal for a disclosed Team member without a local observation', async () => {
    const disclosedMember = { service: openAiService, accountId: 'team-source-member' };
    const { runtime, qualifiedApi, invokeWithReceipt, invokeDirectMaterial } = createInventoryRuntime({ accounts: [] });
    const lease = runtime.activateSessionPurposeBindings({ sessionId: 'team-listed-inventory', purposes: [purpose],
      bindings: [{ purpose, target: { kind: 'account', account: disclosedMember } }],
      directMaterialOrigins: [{ purpose, resourceId: 'team-resource', disclosedMember }],
    });
    const input = { purpose, serviceRefs: [openAiService], sessionId: 'team-listed-inventory',
      signal: new AbortController().signal };
    try {
      await expect(runtime.owner.listAccounts(input)).resolves.toEqual({ status: 'complete', accounts: [] });
      await expect(runtime.owner.materializeListedAccount({ ...input, account: disclosedMember,
        request: { kind: 'environment', keys: ['OPENAI_API_KEY'] } }))
        .rejects.toMatchObject({ code: 'plugin_connected_account_binding_out_of_scope' });
      expect(qualifiedApi.listAccounts).toHaveBeenCalledTimes(2);
      expect(invokeWithReceipt).not.toHaveBeenCalled();
      expect(invokeDirectMaterial).not.toHaveBeenCalled();
    } finally { lease.dispose(); }
  });

  it('keeps a configuration-free V4 account usable when its configuration projection is absent', async () => {
    const profile = testQualifiedProfile({ configurationReady: false });
    const selectionStore = emptyStore();
    const selectionRuntime = createSelectionRuntime(
      selectionStore,
      'advertised',
      testQualifiedApi({ accounts: [profile] }),
      testAuthentication,
    );
    const interactions = new TestInteractions(async (request) => {
      if (request.kind !== 'questions') throw new Error('questions expected');
      const question = request.questions[0];
      if (!question || question.type !== 'singleChoice') {
        throw new Error('single choice expected');
      }
      const choice = question.choices.find((candidate) => (
        candidate.label === 'acct-standard'
      ));
      if (!choice) throw new Error('configuration-free account choice expected');
      return {
        requestId: 'configuration-free-selection',
        kind: 'questions',
        status: 'answered',
        answers: {
          [question.id]: {
            kind: 'singleChoice',
            answer: { kind: 'choice', choiceId: choice.id },
          },
        },
      };
    });

    await expect(selectionRuntime.owner.requestSelection({
      purpose,
      serviceRefs: [openAiService],
      currentSession: { interactions },
      assertGenerationCurrent: () => undefined,
      reason: 'Choose configuration-free auth',
      signal: new AbortController().signal,
    })).resolves.toMatchObject({
      account: { service: openAiService, accountId: 'standard-openai' },
      target: { kind: 'account' },
    });
    expect(selectionStore.current().bindings).toEqual([{
      purpose,
      target: {
        kind: 'account',
        account: { service: openAiService, accountId: 'standard-openai' },
      },
    }]);

    const { runtime, invokeWithReceipt } = createInventoryRuntime({
      accounts: [profile],
      authentication: testAuthentication,
    });
    const listed = await runtime.owner.listAccounts({
      purpose,
      serviceRefs: [openAiService],
      limit: 256,
      signal: new AbortController().signal,
    });

    expect(listed).toMatchObject({
      status: 'complete',
      accounts: [{
        account: { service: openAiService, accountId: 'standard-openai' },
        state: 'connected',
      }],
    });
    await expect(runtime.owner.materializeListedAccount({
      purpose,
      serviceRefs: [openAiService],
      account: { service: openAiService, accountId: 'standard-openai' },
      request: { kind: 'environment', keys: ['OPENAI_API_KEY'] },
      signal: new AbortController().signal,
    })).resolves.toEqual({
      kind: 'environment',
      env: { OPENAI_API_KEY: 'sk-listed' },
    });
    expect(invokeWithReceipt).toHaveBeenCalledOnce();
  });

  it('excludes an unconfigured account-scoped V4 mode from selection and group resolution', async () => {
    const profile = testQualifiedProfile({
      authenticationModeId: 'configured',
      configurationReady: false,
    });
    const interactions = new TestInteractions(async () => {
      throw new Error('An account-scoped unconfigured profile must not be offered');
    });
    const selectionRuntime = createSelectionRuntime(
      emptyStore(),
      'advertised',
      testQualifiedApi({ accounts: [profile] }),
      accountScopedConfigurationAuthentication,
    );

    await expect(selectionRuntime.owner.requestSelection({
      purpose,
      serviceRefs: [openAiService],
      currentSession: { interactions },
      assertGenerationCurrent: () => undefined,
      reason: 'Choose realtime auth',
      signal: new AbortController().signal,
    })).rejects.toMatchObject({
      code: 'plugin_host_access_resource_not_selected',
    } satisfies Partial<PluginError>);

    const { runtime } = createInventoryRuntime({
      accounts: [profile],
      authentication: accountScopedConfigurationAuthentication,
      store: selectedGroupStore(),
    });
    await expect(runtime.owner.getBinding({
      purpose,
      serviceRefs: [openAiService],
      signal: new AbortController().signal,
    })).resolves.toBeNull();
  });

  it('reports retained account availability while keeping refreshing credentials usable', async () => {
    const group = testQualifiedGroup({
      activeAccountId: 'standard-openai',
      members: [
        { accountId: 'standard-openai' },
        { accountId: 'expired' },
        { accountId: 'reauth' },
        { accountId: 'refreshing' },
      ],
    });
    const { runtime } = createInventoryRuntime({
      accounts: [
        testQualifiedProfile({ accountId: 'standard-openai' }),
        testQualifiedProfile({ accountId: 'expired', expiresAt: 1 }),
        testQualifiedProfile({ accountId: 'reauth', status: 'needs_reauth' }),
        testQualifiedProfile({ accountId: 'refreshing', status: 'refreshing' }),
      ],
      group,
      store: selectedGroupStore(),
    });

    const result = await runtime.owner.listAccounts({
      purpose,
      serviceRefs: [openAiService],
      limit: 256,
      signal: new AbortController().signal,
    });

    expect(result.status).toBe('complete');
    expect(result.accounts.map((account) => [account.account.accountId, account.state]))
      .toEqual([
        ['expired', 'expired'],
        ['reauth', 'reconnectRequired'],
        ['refreshing', 'connected'],
        ['standard-openai', 'connected'],
      ]);
  });

  it('reports an explicitly truncated listing rather than a silently short complete one', async () => {
    const group = testQualifiedGroup({
      activeAccountId: 'a',
      members: [{ accountId: 'a' }, { accountId: 'b' }, { accountId: 'c' }],
    });
    const { runtime } = createInventoryRuntime({
      accounts: [
        testQualifiedProfile({ accountId: 'a' }),
        testQualifiedProfile({ accountId: 'b' }),
        testQualifiedProfile({ accountId: 'c' }),
      ],
      group,
      store: selectedGroupStore(),
    });

    await expect(runtime.owner.listAccounts({
      purpose,
      serviceRefs: [openAiService],
      limit: 2,
      signal: new AbortController().signal,
    })).resolves.toMatchObject({
      status: 'truncated',
      accounts: [
        { account: { service: openAiService, accountId: 'a' } },
        { account: { service: openAiService, accountId: 'b' } },
      ],
    });
  });

  it('reports a complete retained inventory above the removed upstream response cap', async () => {
    const accountIds = Array.from({ length: 501 }, (_unused, index) => (
      `account-${String(index).padStart(3, '0')}`
    ));
    const group = testQualifiedGroup({
      activeAccountId: accountIds[0],
      members: accountIds.map((accountId) => ({ accountId })),
    });
    const { runtime } = createInventoryRuntime({
      accounts: accountIds.map((accountId) => testQualifiedProfile({ accountId })),
      group,
      store: selectedGroupStore(),
    });

    const result = await runtime.owner.listAccounts({
      purpose,
      serviceRefs: [openAiService],
      limit: 501,
      signal: new AbortController().signal,
    });

    expect(result.status).toBe('complete');
    expect(result.accounts).toHaveLength(501);
  });

  it('fails a listing closed when no host-owned configured-origin projection is available', async () => {
    const { runtime } = createInventoryRuntime({ omitOriginReader: true });

    await expect(runtime.owner.listAccounts({
      purpose,
      serviceRefs: [openAiService],
      limit: 256,
      signal: new AbortController().signal,
    })).rejects.toMatchObject({
      code: 'connected_account_configured_origins_unavailable',
    } satisfies Partial<PluginError>);
  });

  it('materializes the exact direct listed target without mutating its selected binding', async () => {
    const store = selectedStore();
    const { runtime, invokeWithReceipt } = createInventoryRuntime({
      accounts: [
        testQualifiedProfile({ accountId: 'standard-openai' }),
        testQualifiedProfile({ accountId: 'second-openai' }),
      ],
      store,
    });

    await expect(runtime.owner.materializeListedAccount({
      purpose,
      serviceRefs: [openAiService],
      account: { service: openAiService, accountId: 'standard-openai' },
      request: { kind: 'environment', keys: ['OPENAI_API_KEY'] },
      signal: new AbortController().signal,
    })).resolves.toEqual({ kind: 'environment', env: { OPENAI_API_KEY: 'sk-listed' } });

    expect(invokeWithReceipt).toHaveBeenCalledWith(expect.objectContaining({
      account: { service: openAiService, accountId: 'standard-openai' },
    }));
    expect(store.current().bindings).toEqual([{
      purpose,
      target: { kind: 'account', account: { service: openAiService, accountId: 'standard-openai' } },
    }]);
  });

  it('uses the admitted inventory for listed credential acquisitions within an exact operation', async () => {
    const account = { service: openAiService, accountId: 'standard-openai' };
    const { runtime, qualifiedApi, invokeWithReceipt } = createInventoryRuntime({
      accounts: [testQualifiedProfile({ accountId: account.accountId }), testQualifiedProfile({ accountId: 'foreign' })],
      store: selectedStore(),
    });
    const signal = new AbortController().signal;
    const selection = await runtime.resolveBindingIntentSelection({
      purpose, target: { kind: 'account', account }, serviceRefs: [openAiService], signal,
    });
    const lease = runtime.activatePurposeBindings({
      subject: { kind: 'operation', operationId: 'exact-listed', consumer: purpose.consumer, isCurrent: () => true },
      purposes: [purpose], bindings: [selection.binding], bindingSelections: [selection],
    });
    const request = { purpose, serviceRefs: [openAiService], account, exactPurposeBindingSubjectId: lease.subjectId,
      request: { kind: 'environment' as const, keys: ['OPENAI_API_KEY'] }, signal };
    try {
      for (let acquisition = 0; acquisition < 2; acquisition++) {
        await expect(runtime.owner.materializeListedAccount(request)).resolves.toMatchObject({ kind: 'environment' });
      }
      expect(qualifiedApi.listAccounts).toHaveBeenCalledOnce();
      await expect(runtime.owner.materializeListedAccount({ ...request, account: { ...account, accountId: 'foreign' } })).rejects.toMatchObject({
        code: 'plugin_connected_account_binding_out_of_scope',
      });
    } finally { lease.dispose(); }
    await expect(runtime.owner.materializeListedAccount(request)).rejects.toMatchObject({ code: 'plugin_connected_account_binding_out_of_scope' });
    expect(invokeWithReceipt).toHaveBeenCalledTimes(2);
    expect(qualifiedApi.listAccounts).toHaveBeenCalledOnce();
  });

  it.each(['displayName', 'email', 'providerAccount', 'unknown'] as const)('records an exact listed group member using its own authorized label and materialization Account: %s', async identity => {
    const recordOperationCredentialUse = vi.fn();
    const { displayName: _displayName, ...profile } = testQualifiedProfile({ accountId: 'backup-openai' });
    const backupProfile = { ...profile,
      ...(identity === 'displayName' ? { displayName: 'Backup actor' } : {}),
      providerIdentity: identity === 'email' ? { email: 'backup@example.test' }
        : identity === 'providerAccount' ? { accountId: 'backup-provider-account' } : {},
    };
    const { runtime } = createInventoryRuntime({
      credentialOwnerAccountId: 'authenticated-materialization-account',
      accounts: [testQualifiedProfile({ accountId: 'standard-openai', displayName: 'Primary actor' }),
        backupProfile],
      group: testQualifiedGroup({ activeAccountId: 'standard-openai', members: [{ accountId: 'standard-openai' }, { accountId: 'backup-openai' }] }),
      store: selectedGroupStore(),
    });
    const lease = runtime.activatePurposeBindings({
      subject: { kind: 'operation', operationId: 'listed-action', consumer: purpose.consumer, isCurrent: () => true },
      purposes: [purpose], bindings: [{ purpose, target: { kind: 'group', service: openAiService, groupId: 'primary' } }],
      recordOperationCredentialUse,
    });
    await runtime.owner.materializeListedAccount({ purpose, serviceRefs: [openAiService],
      exactPurposeBindingSubjectId: lease.subjectId, account: { service: openAiService, accountId: 'backup-openai' },
      request: { kind: 'environment', keys: ['OPENAI_API_KEY'] }, signal: new AbortController().signal });
    expect(recordOperationCredentialUse.mock.calls).toEqual([[{
      v: 1, kind: 'connected_account', label: identity === 'displayName' ? 'Backup actor'
        : identity === 'email' ? 'backup@example.test' : identity === 'providerAccount' ? 'backup-provider-account' : null,
      owner: { kind: 'account', accountId: 'authenticated-materialization-account' }, service: openAiService,
      why: { kind: 'purpose_binding', purpose, target: 'listed_account' },
      currentness: { kind: 'current_at_materialization' },
    }]]);
    lease.dispose();
  });

  it('rejects an exact-listed materialization for an account outside the authorized set', async () => {
    const { runtime, invokeWithReceipt } = createInventoryRuntime({
      accounts: [testQualifiedProfile({ accountId: 'standard-openai' })],
    });

    await expect(runtime.owner.materializeListedAccount({
      purpose,
      serviceRefs: [openAiService],
      account: { service: openAiService, accountId: 'unlisted-openai' },
      request: { kind: 'environment', keys: ['OPENAI_API_KEY'] },
      signal: new AbortController().signal,
    })).rejects.toMatchObject({
      code: 'plugin_connected_account_binding_out_of_scope',
    } satisfies Partial<PluginError>);
    expect(invokeWithReceipt).not.toHaveBeenCalled();
  });

  it('rejects an exact-listed materialization for an undeclared service', async () => {
    const { runtime, invokeWithReceipt } = createInventoryRuntime();

    await expect(runtime.owner.materializeListedAccount({
      purpose,
      serviceRefs: [openAiService],
      account: { service: githubService, accountId: 'standard-openai' },
      request: { kind: 'environment', keys: ['OPENAI_API_KEY'] },
      signal: new AbortController().signal,
    })).rejects.toMatchObject({
      code: 'plugin_connected_account_binding_out_of_scope',
    } satisfies Partial<PluginError>);
    expect(invokeWithReceipt).not.toHaveBeenCalled();
  });

  it.each([false, true])('retains admitted listed materialization while membership changes, with local cancellation=%s', async cancelled => {
    let listedAccountIds = ['standard-openai'];
    const cancellation = new AbortController();
    let readsAtAcquisition = 0;
    const qualifiedApi = testQualifiedApi();
    qualifiedApi.listAccounts.mockImplementation(async () => ({
      service: openAiService,
      accounts: listedAccountIds.map((accountId) => testQualifiedProfile({ accountId })),
    }));
    const invokeWithReceipt = vi.fn(async () => {
      readsAtAcquisition = qualifiedApi.listAccounts.mock.calls.length;
      listedAccountIds = [];
      if (cancelled) cancellation.abort();
      return {
        result: { kind: 'environment' as const, env: { OPENAI_API_KEY: 'sk-listed' } },
        basis: { credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS' },
      };
    });
    const runtime = createDaemonConnectedAccountPurposeBindingRuntime({
      resolveQualifiedConnectedAccountV4Support: () => 'advertised',
      establishedRuntimeOwner: { invokeWithReceipt, invokeDirectMaterial: unavailableDirectMaterial } as unknown as Pick<
        QualifiedConnectedAccountEstablishedRuntimeOwner,
        'invokeWithReceipt' | 'invokeDirectMaterial'
      >,
      qualifiedApi,
      resolveConnectedAccountEndpoints: async () => [],
      store: selectedStore(),
      runtimeRegistry: {
        subscribe: () => () => undefined,
        async acquire() {
          return {
            isCurrent: () => true,
            resolveService: () => ({
              service: openAiService,
              availability: 'available' as const,
              authentication: testAuthentication,
            }),
            release: vi.fn(async () => {}),
          };
        },
      },
    });

    const result = runtime.owner.materializeListedAccount({
      purpose,
      serviceRefs: [openAiService],
      account: { service: openAiService, accountId: 'standard-openai' },
      request: { kind: 'environment', keys: ['OPENAI_API_KEY'] },
      signal: cancellation.signal,
    });
    if (cancelled) await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    else await expect(result).resolves.toEqual({ kind: 'environment', env: { OPENAI_API_KEY: 'sk-listed' } });
    expect(invokeWithReceipt).toHaveBeenCalledOnce();
    expect(qualifiedApi.listAccounts.mock.calls.length).toBe(readsAtAcquisition);
  });
});
