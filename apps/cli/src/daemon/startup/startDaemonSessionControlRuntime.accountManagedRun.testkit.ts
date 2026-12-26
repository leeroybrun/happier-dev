import { mkdtemp, rm } from 'node:fs/promises';
import { emptyPromptLibraryRecordV1 } from '@happier-dev/protocol/prompts/library/promptLibraryCatalogV1';
import { PROMPT_LIBRARY_ROWS_ROUTE_V1, PromptLibraryCatalogKeyV1Schema } from '@happier-dev/protocol/prompts/library/promptLibraryRowsV1';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { onTestFailed, vi } from 'vitest';
import axios from 'axios';
import type { SavedSecretResourceMaterialsResponseV1 } from '@happier-dev/protocol/account/settings/savedSecretCatalogV1';
import { ChangesResponseSchema, type ChangesResponse } from '@happier-dev/protocol/changes';
import { DEFAULT_SESSION_AUTO_FOLLOW_PREFERENCES_V1 } from '@happier-dev/protocol/sessions/follow/accountFollow';
import { SESSION_FOLLOW_HTTP_PATHS_V1, SessionAutoFollowPreferencesResponseSchema } from '@happier-dev/protocol/sessions/follow/api';
import { createSessionRunReportPolicyReader } from '@/api/sessionFollowCreationPreferences';
import { ProviderConnectionIdSchema, type AccountEncryptionCurrentnessResponse, type ProviderRuntimeBindingBasisV1, type SessionExecutionRunBrokerAuthorityRequestV1, type SessionExecutionRunBrokerAuthorityResponseV1 } from '@happier-dev/protocol';
import { encodeRequesterCredentials, type StoredCredentials } from '@/persistence';
import tweetnacl from 'tweetnacl';
import { PROJECT_ACCOUNT_ROWS_ROUTE_V1, ProjectAccountRowListResponseV1Schema } from '@happier-dev/protocol/projects/projectAccountRowsV1';
import { MCP_SERVER_CATALOG_ROWS_ROUTE_V1 } from '@happier-dev/protocol/mcp/servers/serverRowsV1';
import { MachinePublishedRowV1Schema } from '@happier-dev/protocol/machines/machineContentKeyTransitionV1';
import { reloadConfiguration } from '@/configuration';
import { resolvePluginStorePaths } from '@/plugins/store/paths';
import { createEnvKeyScope } from '@/testkit/env/envScope';
import { hostedSessionFixture } from '@/daemon/testkit/hostedSession.testkit';
import { pluginReloadController } from '@/plugins/runtime/reload/singleton';
import { createManagedRunLaunchFixture } from '@/providers/lifecycle/managedRunLaunch.testkit';
import { createRuntimeProviderSpawnAuthorizationAttempt, type ProviderSpawnAuthorizationAttempt } from '@/providers/spawn/authorize';
import { projectProviderRuntimeBindingBasis } from '@/providers/spawn/runtimeBindingBasis';
import { createRuntimeProviderModelManagementServices } from '@/providers/modelManagement/runtimeServices';
import { createDaemonAccountConnectionManagedConsumerOpen } from '@/daemon/providers/accountConnectionManagedConsumerComposition';
import { createManagedProviderExplicitStartCustody } from '@/providers/connections/publicManagedRuntimeStart';
import { AGENT_RUNTIME_DAEMON_SERVICES_PATH, AgentRuntimeDaemonServiceRequestV1Schema, type AgentRuntimeDaemonServiceRequestV1, type AgentRuntimeDaemonServiceResponseV1 } from '@/agent/runtime/session/process/agentRuntimeDaemonServiceProtocol';
import { createCurrentRunnerManagedProviderRunServices } from '@/agent/runtime/session/process/agentRuntimeDaemonServiceAuthorityClient';
import { createAgentRuntimeDaemonServiceAuthorityPath, publishAgentRuntimeDaemonServiceAuthority } from '@/daemon/agentRuntime/sessionBridgeAuthorization';
import { resolveAccountSettingsScopeKey } from '@/settings/accountSettings/accountSettingsScopeKey';
import { commitActiveProviderConnectionsCatalog, getActiveAccountSettingsSnapshot, getActiveAccountSettingsSnapshotLifetimeToken, resetActiveAccountSettingsSnapshotForTests, setActiveAccountSettingsSnapshot, type ActiveAccountSettingsSnapshot } from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import { createSkillUsageRecorder } from '@/prompts/skills/store/skillUsage';
import { createSkillStore } from '@/prompts/skills/store/skillStore';
import type { TrackedSession } from '@/daemon/types';
import type { AgentRuntimeDaemonServiceRoutes, startDaemonControlServer } from '@/daemon/controlServer';
import { startDaemonSessionControlRuntime } from './startDaemonSessionControlRuntime';
import { createSessionRecordFixture } from '@/testkit/backends/sessionFixtures';
import { ConnectedServiceRuntimeRegistry } from '@/daemon/connectedServices/runtimeRegistry/registry';
import { admitRequesterSessionBootstrap, type RequesterSessionRuntimeContext } from '@/daemon/sessionEncryption/requesterSessionCredentials';
import { createRequesterSessionRuntimeContext } from '@/daemon/sessionEncryption/createRequesterSessionRuntimeContext';
import { createRequesterCurrentnessSocketHarness } from '@/testkit/backends/requesterCurrentnessSocketHarness';
import { installAxiosRequestMethodAdapter } from '@/testkit/http/axiosAdapter';
import { legacyPidSessionTrackingKey } from '@/daemon/sessions/sessionTrackingKey';
import type { SpawnResourceCleanupByKey } from '@/daemon/sessions/cleanupSessionResources';

const boundary = vi.hoisted(() => ({ control: null as Parameters<typeof startDaemonControlServer>[0] | null,
  resolveRunAuthority: null as ((request: SessionExecutionRunBrokerAuthorityRequestV1, signal?: AbortSignal) => SessionExecutionRunBrokerAuthorityResponseV1 | Promise<SessionExecutionRunBrokerAuthorityResponseV1>) | null,
  refusedRegistryPath: '', registryReadFailures: 0, refusedCapabilityRoot: '', blockedCapabilityPaths: new Set<string>() }));
// The genuine filesystem boundary owns retirement and initial-policy read faults.
vi.mock('node:fs/promises', async importOriginal => {
  const original = await importOriginal<typeof import('node:fs/promises')>();
  return { ...original, readFile: async (...args: Parameters<typeof original.readFile>) => {
    if (boundary.refusedRegistryPath && String(args[0]) === boundary.refusedRegistryPath) {
      boundary.registryReadFailures += 1;
      throw Object.assign(new Error('Fixture registry read refused'), { code: 'EACCES' });
    }
    return await original.readFile(...args);
  }, rm: async (...args: Parameters<typeof original.rm>) => {
    const path = String(args[0]);
    if (boundary.refusedCapabilityRoot && path.startsWith(boundary.refusedCapabilityRoot)) {
      boundary.blockedCapabilityPaths.add(path);
      throw Object.assign(new Error('Fixture capability cleanup refused'), { code: 'EACCES' });
    }
    return await original.rm(...args);
  } };
});
// Only the private loopback control server and authenticated Home reads are
// substituted. The actual dispatcher, Account source, catalog, custody and OS
// child remain production owners.
vi.mock('@/daemon/controlServer', () => ({ startDaemonControlServer: async (input: Parameters<typeof startDaemonControlServer>[0]) => {
  boundary.control = input;
  return { port: 43127, stop: async () => {} };
} }));
vi.mock('@/session/transport/http/sessionsHttp', async importOriginal => {
  const fetchSessionById = vi.fn(async ({ sessionId }: { sessionId: string }) => createSessionRecordFixture({
    id: sessionId, encryptionMode: 'plain', metadata: JSON.stringify({ machineId: 'machine' }), dataEncryptionKey: null, share: null,
  }));
  return { ...await importOriginal<typeof import('@/session/transport/http/sessionsHttp')>(),
    fetchSessionById, fetchSessionByIdCompat: fetchSessionById };
});
vi.mock('@/api/client/connectedServiceCredentialApi', async importOriginal => ({
  ...await importOriginal<typeof import('@/api/client/connectedServiceCredentialApi')>(),
  fetchAccountEncryptionCurrentness: async (): Promise<AccountEncryptionCurrentnessResponse> => ({
    mode: 'plain', version: 1, signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1,
    recipientEnvelopeReadiness: { status: 'unavailable', reason: 'plain_account' },
  }),
}));
// Reads that may reuse a recent answer ask the Home through this owner. Only the installed Account is
// answered here; an issued requester keeps its own Home answer below.
vi.mock('@/api/client/accountEncryptionCurrentness', async importOriginal => {
  const original = await importOriginal<typeof import('@/api/client/accountEncryptionCurrentness')>();
  return { ...original, fetchAccountEncryptionCurrentnessFromServer: async (
    read: Parameters<typeof original.fetchAccountEncryptionCurrentnessFromServer>[0],
  ): Promise<AccountEncryptionCurrentnessResponse> => read.token !== INSTALLED_ACCOUNT_TOKEN
    ? await original.fetchAccountEncryptionCurrentnessFromServer(read)
    : { mode: 'plain', version: 1, signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1,
      recipientEnvelopeReadiness: { status: 'unavailable', reason: 'plain_account' } } };
});
vi.mock('@/session/transport/rpc/sessionRpc', () => ({ callSessionRpc: async (input: { request: SessionExecutionRunBrokerAuthorityRequestV1; signal?: AbortSignal }) => boundary.resolveRunAuthority?.(input.request, input.signal) ?? ({
  status: 'current', executionRunId: input.request.executionRunId, occurrenceId: input.request.expectedOccurrenceId,
  parentSessionId: 'parent-session', intent: 'review', runtimeState: 'idle', teamCredentialProviderModel: null,
}) }));

const INSTALLED_ACCOUNT_TOKEN = `e30.${Buffer.from(JSON.stringify({ sub: 'account' })).toString('base64url')}.fixture`;

type ManagedRunLaunchFixture = Awaited<ReturnType<typeof createManagedRunLaunchFixture>>;
type AgentRuntimeDaemonServiceDispatchContext = Parameters<AgentRuntimeDaemonServiceRoutes['dispatch']>[1];

/** Named so declaration emit references the composed owners instead of
 * serializing their inferred shapes. */
export type AttachedManagedRunFixture = Readonly<{
  directory: string;
  fixture: ManagedRunLaunchFixture;
  runtime: Awaited<ReturnType<typeof startDaemonSessionControlRuntime>>;
  control: Parameters<typeof startDaemonControlServer>[0] | null;
  attempt: ProviderSpawnAuthorizationAttempt;
  authorization: ProviderSpawnAuthorizationAttempt['authorization'];
  credentials: StoredCredentials;
  snapshot: ActiveAccountSettingsSnapshot & Readonly<{ scopeKey: string }>;
  projectProviderModels: ReturnType<typeof createRuntimeProviderModelManagementServices>['projectModels'];
  proof: Readonly<{ executionRunId: string; executionRunOccurrenceId: string; agentId: ManagedRunLaunchFixture['agentId']; modelId: string;
    runtimeBindingBasis: ProviderRuntimeBindingBasisV1; expectedAccountSettingsScopeKey: string }>;
  dispatch(operation: unknown): Promise<AgentRuntimeDaemonServiceResponseV1>;
  dispatchRequest(request: unknown, signal?: AbortSignal): Promise<AgentRuntimeDaemonServiceResponseV1>;
  context: AgentRuntimeDaemonServiceDispatchContext;
  tracked: TrackedSession;
  spawnResourceCleanupByKey: SpawnResourceCleanupByKey;
  initialPolicyFilesystem: Readonly<{ refuse(): void; restore(): void; readFailures(): number }>;
  capabilityCleanupFilesystem: Readonly<{ refuse(): void; restore(): void; readBlockedPaths(): string[] }>;
  resolveRunReportPolicy: ReturnType<typeof createSessionRunReportPolicyReader>;
  requester: RequesterSessionRuntimeContext | null;
  hintRequesterAccountChange(cursor: number): Promise<void>;
  sourceDiagnostics: { stage: string; error: string | null };
  cleanup(): Promise<void>;
}>;

/** A genuine installed Agent/Provider and live daemon service dispatcher for
 * consumer delivery tests. No source projection, runtime owner or token is
 * fabricated by this fixture. */
export async function createAttachedManagedRunFixture(input: Readonly<{ directory?: string; issuedRequester?: boolean; coldProviderCatalog?: boolean; includeBundledDeclarations?: boolean;
  upstreamUrl?: string;
  retainRetiringRunner?: boolean;
  materializationFiles?: NonNullable<Parameters<typeof createManagedRunLaunchFixture>[0]>['materializationFiles'];
  materializeInNativeHome?: true;
  resolveRunAuthority?(request: SessionExecutionRunBrokerAuthorityRequestV1, signal?: AbortSignal): SessionExecutionRunBrokerAuthorityResponseV1 | Promise<SessionExecutionRunBrokerAuthorityResponseV1>;
  requesterAccountId?: string;
  onEnsureRequesterSettingsCurrent?(): void;
  requesterChanges?: (after: number) => ChangesResponse;
  sessionSkills?: NonNullable<Parameters<typeof createManagedRunLaunchFixture>[0]>['sessionSkills'];
  /** An E2EE requester Account on another person's Machine; its Settings are withheld from this installation. */
  requesterEncryption?: 'e2ee';
  /** The requester's current Role override row; absent, the prompt-library read refuses. */
  requesterReviewerRole?: () => Readonly<{ revision: number; instructions: string }>;
  requesterSettings?: Partial<ActiveAccountSettingsSnapshot['settings']>;
  requesterSavedSecrets?: SavedSecretResourceMaterialsResponseV1;
  providerConnectionsCatalog?: (fixture: ManagedRunLaunchFixture) => NonNullable<ActiveAccountSettingsSnapshot['providerConnectionsCatalog']>;
  requesterInstallationId?: () => Promise<string>;
  browserStartup?: Partial<Pick<Parameters<typeof startDaemonSessionControlRuntime>[0],
    'browserSidecarControlAdapterFactory' | 'resolveServerFeaturesSnapshot' | 'onBrowserControlRoutesReady'
    | 'resolveCurrentMachineExecutionOriginContext' | 'agentIsolation' | 'getApiMachineForSessions'
    | 'openTeamCredentialProviderBinding'>>;
}> = {}): Promise<AttachedManagedRunFixture> {
  let preparationPhase = 'managed Run fixture';
  onTestFailed(() => { console.info('Attached managed Run fixture phase:', preparationPhase); });
  boundary.resolveRunAuthority = input.resolveRunAuthority ?? null;
  const directory = input.directory ?? await mkdtemp(join(tmpdir(), 'happier-attached-managed-run-'));
  const env = createEnvKeyScope(['HAPPIER_HOME_DIR']);
  env.patch({ HAPPIER_HOME_DIR: join(directory, 'home') });
  reloadConfiguration();
  const fixture = await createManagedRunLaunchFixture({ directory, controller: pluginReloadController, physicalGateway: true,
    ...(input.upstreamUrl ? { upstreamUrl: input.upstreamUrl } : {}),
    ...(input.materializationFiles ? { materializationFiles: input.materializationFiles } : {}),
    ...(input.materializeInNativeHome ? { materializeInNativeHome: true } : {}),
    ...(input.includeBundledDeclarations ? { includeBundledDeclarations: true } : {}),
    ...(input.sessionSkills ? { sessionSkills: input.sessionSkills } : {}) });
  preparationPhase = 'initial Provider authorization';
  const credentials: StoredCredentials = { token: INSTALLED_ACCOUNT_TOKEN, encryption: null };
  const snapshot = { ...fixture.snapshot, scopeKey: resolveAccountSettingsScopeKey(credentials) };
  setActiveAccountSettingsSnapshot(snapshot);
  let daemon: Awaited<ReturnType<typeof startDaemonSessionControlRuntime>> | null = null;
  let requester: RequesterSessionRuntimeContext | null = null;
  let restoreHome: (() => void) | null = null;
  let requesterChannel: Awaited<ReturnType<typeof createRequesterCurrentnessSocketHarness>> | null = null;
  let skillStore: ReturnType<typeof createSkillStore> | null = null;
  const sourceDiagnostics: { stage: string; error: string | null } = { stage: 'not_opened', error: null };
  let releaseAuthorization: (() => void | Promise<void>) | null = null;
  const cleanup = async () => {
    boundary.refusedRegistryPath = '';
    boundary.registryReadFailures = 0;
    boundary.refusedCapabilityRoot = '';
    try { await requester?.dispose(); await requesterChannel?.close(); await daemon?.stopControlServer(); await skillStore?.retire(); await releaseAuthorization?.(); await fixture.cleanup(); }
    finally {
      restoreHome?.();
      resetActiveAccountSettingsSnapshotForTests(); env.restore(); reloadConfiguration(); boundary.control = null; boundary.resolveRunAuthority = null;
      boundary.blockedCapabilityPaths.clear();
      await rm(directory, { recursive: true, force: true });
    }
  };
  try {
    const providerConnectionsCatalog = input.providerConnectionsCatalog?.(fixture);
    if (!fixture.gateway) throw new Error('Expected canonical physical source');
    const authorization = await createRuntimeProviderSpawnAuthorizationAttempt({ selection: { v: 1, updatedAt: 1,
      ref: { agentTargetKey: fixture.agentTargetKey, providerConnectionId: ProviderConnectionIdSchema.parse('run-gateway'), modelId: 'example' } },
      machineId: fixture.machineId, agentTargetKey: fixture.agentTargetKey, agentId: fixture.agentId, lease: fixture.lease,
      getAccountSettingsSnapshot: () => snapshot, materializationBaseDir: fixture.happyHomeDir,
      scope: { kind: 'execution_run', executionRunId: 'run-private' },
      resolveManagedPurposeBindingIntent: fixture.gateway.purposeBindingOwner.resolveBindingIntent });
    if (!authorization.ok) throw new Error(authorization.error.code);
    releaseAuthorization = authorization.attempt.cleanupOnFailure;
    const basis = projectProviderRuntimeBindingBasis(authorization.attempt.authorization);
    const models = createRuntimeProviderModelManagementServices({ machineId: fixture.machineId, happyHomeDir: fixture.happyHomeDir,
      getAccountSettingsSnapshot: getActiveAccountSettingsSnapshot,
      featureGate: { isEnabled: () => true }, acquireRuntimeLease: async () => {
        const lease = pluginReloadController.tryAcquireRuntimeRegistry();
        if (!lease) throw new Error('Expected immutable registry');
        return lease;
      }, resolveManagedPurposeBindingIntent: fixture.gateway.purposeBindingOwner.resolveBindingIntent,
      modelSettingsMutation: async (): Promise<never> => { throw new Error('No settings mutation'); } });
    const retainedAgent = fixture.lease.registry.agentRuntimesByAgentId.get(fixture.agentId)?.sessionRunnerFactoryBinding;
    if (!retainedAgent) throw new Error('Expected genuine retained Agent');
    const tracked: TrackedSession = { trackingKey: legacyPidSessionTrackingKey(process.pid), pid: process.pid, sessionRunnerPid: process.pid, startedBy: 'daemon', happySessionId: 'parent-session',
      runnerProcessIdentity: { pid: process.pid, processStartTimeMs: 1, processCommandHash: 'a'.repeat(64) },
      runnerAgentSourceCustodyV1: retainedAgent.sourceCustody,
      // The attached-Run dispatcher is served by the Session host. Its process
      // boundary is outside this fixture; the real dispatcher below consumes
      // the same hosted-session marker that the host registrar publishes.
      hostedSession: hostedSessionFixture({ observed: new Promise<void>(() => {}) }),
      spawnOptions: { directory: fixture.happyHomeDir, backendTarget: { kind: 'backend', backendId: fixture.agentId } },
      runnerAgentInvocationContext: { cwd: fixture.happyHomeDir, environment: {}, providerBindingActive: false },
      runnerAgentBootstrapIdentity: { agentId: fixture.agentId, backendId: fixture.agentId } };
    const trackedSessionsByKey = new Map<TrackedSession['trackingKey'], TrackedSession>();
    if (input.retainRetiringRunner) {
      const exitedPid = 2_147_483_647;
      const trackingKey = legacyPidSessionTrackingKey(exitedPid);
      trackedSessionsByKey.set(trackingKey, { trackingKey, pid: exitedPid, sessionRunnerPid: exitedPid,
        startedBy: 'daemon', happySessionId: tracked.happySessionId,
        reportMarkerCustody: { pending: new Promise(() => {}), retiring: true } });
    }
    trackedSessionsByKey.set(tracked.trackingKey, tracked);
    const spawnResourceCleanupByKey: SpawnResourceCleanupByKey = new Map();
    const connectedServiceRuntimeRegistry = new ConnectedServiceRuntimeRegistry();
    const daemonSkillStore = createSkillStore({ happyHomeDir: fixture.happyHomeDir });
    skillStore = daemonSkillStore;
    preparationPhase = 'daemon control composition';
    daemon = await startDaemonSessionControlRuntime({ machineId: fixture.machineId, serverId: 'home', serverBaseUrl: 'https://home.test',
      // The daemon answers admitted facts only for its own Home and Machine.
      ...input.browserStartup,
      resolveCurrentMachineExecutionOriginContext: input.browserStartup?.resolveCurrentMachineExecutionOriginContext
        ?? (async () => ({ machineId: fixture.machineId, serverIdentityId: 'home' })),
      externalActionAccountId: 'account', credentials, api: {} as never,
      projectProviderModels: models.projectModels,
      projectProviderModelsForAccount: models.projectModelsForAccount,
      resolveManagedPurposeBindingIntent: fixture.gateway.purposeBindingOwner.resolveBindingIntent,
      ...(input.issuedRequester ? { resolveRequesterSessionRuntimeContext: async (sessionId: string) =>
        requester?.bootstrap.getBoundSessionId() === sessionId ? requester : null,
        // This fixture lends its shared requester; cleanup above owns its disposal.
        releaseRequesterSessionRuntimeContext: async () => {} } : {
        resolveRequesterSessionRuntimeContext: undefined,
        releaseRequesterSessionRuntimeContext: undefined,
      }),
      connectedServiceRuntimeRegistry,
      skillStore: daemonSkillStore,
      skillUsageRecorder: createSkillUsageRecorder({ credentials }),
      openAccountConnectionManagedConsumerSource: async (context, admittedRequester) => {
        sourceDiagnostics.stage = 'opening_source';
        try {
          if (input.issuedRequester && admittedRequester?.bootstrap !== requester?.bootstrap) {
            throw new Error('The attached Run source did not receive the admitted requester');
          }
          const access = await createDaemonAccountConnectionManagedConsumerOpen({
            homeId: 'home', accountId: admittedRequester?.bootstrap.attribution.accountId ?? 'account',
            machineId: () => fixture.machineId, isHomeCurrent: () => true,
            custody: machineId => createManagedProviderExplicitStartCustody({ machineId, happyHomeDir: fixture.happyHomeDir,
              controller: pluginReloadController,
              ...(admittedRequester ? { accountAuthority: admittedRequester.createManagedProviderAccountAuthority(fixture.gateway!.operationAuthority) } : {}),
            }),
            withRegistry: async read => {
              const contributes = fixture.lease.registry.contributes;
              if (!contributes.providersByContributionKey) throw new Error('Missing committed Provider projection');
              return await read({ ...contributes, providersByContributionKey: contributes.providersByContributionKey });
            },
            projectModelsForAccount: models.projectModelsForAccount,
            openRemote: async () => { throw new Error('Unexpected peer source'); },
          })(context);
          sourceDiagnostics.stage = access ? 'source_opened' : 'source_refused';
          return access;
        } catch (error) { sourceDiagnostics.error = error instanceof Error ? error.message : String(error); throw error; }
      },
      daemonSessionMutationCustody: { stageTranscriptMessage: async (): Promise<never> => { throw new Error('No transcript mutation'); },
        stageTranscriptEvent: async () => ({ persisted: true, delivered: true }) },
      connectedServicesMaterializationBaseDir: join(fixture.happyHomeDir, 'connected-services'),
      getConnectedServiceRefreshCoordinator: () => null, getConnectedServiceQuotasCoordinator: () => null,
      trackedSessionsByKey, spawnAwaiterByKey: new Map(), spawnResultResolverByKey: new Map(), spawnWebhookTimeoutByKey: new Map(),
      getApiMachineForSessions: input.browserStartup?.getApiMachineForSessions ?? (() => null), spawnResourceCleanupByKey, sessionAttachCleanupByKey: new Map(),
      connectedServicesRestartRequestedSessions: new Set(), beforeShutdown: async () => {}, onHappySessionWebhook: async () => {},
      requestShutdown: () => {}, processEnv: { NODE_ENV: 'test' } });
    if (input.issuedRequester) {
      preparationPhase = 'requester bootstrap';
      const requesterAccountId = input.requesterAccountId ?? 'account';
      const issuedToken = `e30.${Buffer.from(JSON.stringify({ sub: requesterAccountId, jti: 'issued-requester' })).toString('base64url')}.fixture`;
      const requesterMode = input.requesterEncryption ?? 'plain';
      const requesterKeys = tweetnacl.box.keyPair.fromSecretKey(new Uint8Array(32).fill(23));
      const requesterCredentials = requesterMode === 'e2ee' ? await encodeRequesterCredentials({ token: issuedToken,
        encryption: { type: 'dataKey', publicKey: requesterKeys.publicKey, machineKey: requesterKeys.secretKey } }) : { token: issuedToken };
      const restoreAxiosRequest = installAxiosRequestMethodAdapter();
      const service = { pluginId: fixture.gateway.pluginId, localId: 'accounts' };
      const ref = { service, accountId: 'upstream-account' };
      const authentication = { authenticationModeId: 'manual', revisionSemantics: 'revisioned',
        credentialRevision: 'csr_0123456789ABCDEFGHJKMNPQRS', configurationRevision: null };
      const catalog = providerConnectionsCatalog ?? fixture.snapshot.providerConnectionsCatalog;
      const home = vi.spyOn(axios, 'get').mockImplementation(async (url: string, config) => {
        const { origin, pathname: path, searchParams } = new URL(url);
        if (origin !== 'https://home.test') throw new Error('Unexpected requester Home');
        if (config?.headers?.Authorization !== `Bearer ${issuedToken}`) throw new Error('Wrong requester credential');
        if (path === '/v1/account/saved-secrets/resources/materials' && input.requesterSavedSecrets) {
          return { status: 200, data: input.requesterSavedSecrets };
        }
        if (path === '/v2/changes' && input.requesterChanges) return { status: 200,
          data: ChangesResponseSchema.parse(input.requesterChanges(Number(searchParams.get('after')))) };
        if (path === SESSION_FOLLOW_HTTP_PATHS_V1.preferences) return { status: 200,
          data: SessionAutoFollowPreferencesResponseSchema.parse({ ...DEFAULT_SESSION_AUTO_FOLLOW_PREFERENCES_V1,
            runReportPolicy: { preset: 'important' } }) };
        if (path.endsWith('/profile')) return { status: 200, data: { id: requesterAccountId } };
        if (path.endsWith('/account/encryption')) return { status: 200, data: { mode: requesterMode, updatedAt: 1 } };
        if (path === '/v1/account/encryption/currentness') return { status: 200, data: {
          mode: requesterMode, version: 1, settingsVersion: 1, signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1,
          ...(requesterMode === 'e2ee' ? { accountScopedWriteV2At: 1 } : {}),
        } };
        // The requester's Home publishes this Machine with the installed Account as custodian.
        if (path === `/v1/machines/${fixture.machineId}`) return { status: 200, data: { machine: MachinePublishedRowV1Schema.parse({
          id: fixture.machineId, installationId: 'installation', metadata: null, metadataVersion: 0,
          daemonState: null, daemonStateVersion: 0, storageMode: 'plain',
          access: { custodian: { accountId: 'account', displayName: 'Fixture custodian' }, role: 'use', resourceMode: 'plain', accessState: 'ready' },
        }) } };
        if (path === '/v1/artifacts') return { status: 200, data: [] };
        if (path === '/v1/account/entity-rows/provider-connections') return { status: 200, data: {
          status: 'present', revision: 1, content: { t: 'plain', v: catalog?.status === 'ready' ? catalog.catalog : null },
        } };
        if (path === MCP_SERVER_CATALOG_ROWS_ROUTE_V1) return { status: 200, data: {
          status: 'present', revision: 1, content: { t: 'plain', v: { v: 1, servers: [], bindings: [] } },
        } };
        if (path === '/v2/account/settings/history') return { status: 200, data: { snapshots: [] } };
        if (path === PROMPT_LIBRARY_ROWS_ROUTE_V1) {
          const role = input.requesterReviewerRole?.();
          if (!role) return { status: 503, data: { error: 'unavailable' } };
          return { status: 200, data: { status: 'listed', rows: PromptLibraryCatalogKeyV1Schema.options.map(key => ({
            key, revision: key === 'role-overrides' ? role.revision : 1, content: { t: 'plain', v: key === 'role-overrides'
              ? { key, value: { v: 1, overrides: { reviewer: { roleId: 'reviewer', instructionsOverride: role.instructions } } } }
              : emptyPromptLibraryRecordV1(key) },
          })) } };
        }
        if (path === '/v4/connect/qualified/accounts') return { status: 200, data: {
          service, accounts: [{ ref, ...authentication, status: 'connected', configurationReady: true, scopes: [], displayName: 'Fixture account' }],
        } };
        if (path === '/v4/connect/qualified/credential') return { status: 200, data: { ref, ...authentication,
          metadata: { scopes: [] }, content: { t: 'plain', v: { v: 1, values: { token: 'requester-upstream-fixture' } } },
        } };
        if (path === '/v4/connect/qualified/configuration') return { status: 404, data: null };
        return { status: 200, data: { content: { t: 'plain',
          v: { ...fixture.snapshot.settings, ...input.requesterSettings } }, version: 1 } };
      });
      const projectRows = vi.spyOn(axios, 'post').mockImplementation(async (url: string, _body, config) => {
        if (new URL(url).origin !== 'https://home.test') throw new Error('Unexpected requester Home');
        if (config?.headers?.Authorization !== `Bearer ${issuedToken}`) throw new Error('Wrong requester credential');
        if (new URL(url).pathname === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`) return { status: 200,
          data: ProjectAccountRowListResponseV1Schema.parse({ status: 'listed', coverage: 'complete', rows: [] }) };
        throw new Error(`Unexpected requester Home POST: ${new URL(url).pathname}`);
      });
      restoreHome = () => { home.mockRestore(); projectRows.mockRestore(); restoreAxiosRequest(); };
      requesterChannel = await createRequesterCurrentnessSocketHarness();
      const admission = await admitRequesterSessionBootstrap({ bootstrap: { v: 1, disposition: 'ordinary_requester', credentials: requesterCredentials },
        provenRequest: { request: null }, existingSessionId: 'parent-session', boundary: { serverId: 'home', serverHttpBaseUrl: 'https://home.test',
          // The Account this computer is signed in to decides whose computer it is.
          installedCredentials: credentials,
          happyHomeDir: fixture.happyHomeDir, getObservedServerIdentityId: () => 'home' },
        context: { signal: new AbortController().signal, machineAdmission: { actorAccountId: requesterAccountId, custodianAccountId: 'account',
          machineId: fixture.machineId, installationId: await input.requesterInstallationId?.() ?? 'installation', role: 'use', encryptionMode: requesterMode },
          verifyMachineAdmissionCurrent: async () => true } });
      if (!admission) throw new Error('Expected actual requester bootstrap admission');
      if (!input.coldProviderCatalog && (!catalog || !await admission.admitted.savedSecretOperationContext.commitProviderConnectionsCatalog({
        expectedSettingsVersion: admission.admitted.accountSettingsContext!.settingsVersion, catalog,
      }))) throw new Error('Expected owned Provider catalog admission');
      preparationPhase = 'requester runtime';
      const admitted = admission.admitted;
      requester = await createRequesterSessionRuntimeContext({ bootstrap: input.onEnsureRequesterSettingsCurrent ? {
        ...admitted,
        async ensureAccountSettingsCurrent(signal) {
          input.onEnsureRequesterSettingsCurrent?.();
          return await admitted.ensureAccountSettingsCurrent(signal);
        },
      } : admitted,
        providerAccountUsageStore: daemon.resolveProviderAccountUsageStore(admission.admitted.attribution),
        activeServerDir: fixture.happyHomeDir, connectedServicesMaterializationBaseDir: join(fixture.happyHomeDir, 'issued-connected-services'),
        resolveQualifiedConnectedAccountV4Support: () => 'advertised', coordinatorInput: {
          machineId: fixture.machineId, machineIdProvider: () => fixture.machineId, runtimeId: 'issued-runtime', happyHomeDir: fixture.happyHomeDir,
          logger: { debug: () => {}, info: () => {}, warn: () => {} }, processEnv: { NODE_ENV: 'test',
            HAPPIER_CONNECTED_SERVICES_REFRESH_ENABLED: '0', HAPPIER_CONNECTED_SERVICES_QUOTAS_ENABLED: '0' },
          trackedSessionsByKey, connectedServiceRuntimeRegistry,
          connectedServiceAuthGroupPreTurnSwitchCoordinator: daemon.connectedServiceAuthGroupPreTurnSwitchCoordinator,
        } });
      if (!requester) throw new Error('Expected actual issued requester runtime');
      tracked.requesterSessionRuntimeContext = requester;
      tracked.requesterWorkAttributionV1 = requester.bootstrap.attribution;
    } else if (providerConnectionsCatalog) {
      if (!commitActiveProviderConnectionsCatalog({ scopeKey: snapshot.scopeKey,
        lifetimeToken: getActiveAccountSettingsSnapshotLifetimeToken(), catalog: providerConnectionsCatalog })) {
        throw new Error('Expected installed Account Provider catalog admission');
      }
    }
    const service = boundary.control?.agentRuntimeDaemonServices;
    preparationPhase = 'ready';
    if (!service) throw new Error('Expected genuine private service dispatcher');
    const signal = new AbortController().signal;
    const runner = { pid: process.pid, processStartTimeMs: 1, processCommandHash: 'a'.repeat(64), snapshotIdentity: 'fixture-runner' };
    const context: Parameters<AgentRuntimeDaemonServiceRoutes['dispatch']>[1] = { sessionId: 'parent-session', runner, retainedAgent,
      invocationContext: tracked.runnerAgentInvocationContext!, trackedSession: tracked,
      isCurrent: async () => trackedSessionsByKey.get(tracked.trackingKey) === tracked, signal };
    const dispatchRequest = async (request: unknown, signal?: AbortSignal) => await service.dispatch(AgentRuntimeDaemonServiceRequestV1Schema.parse(request),
      signal ? { ...context, signal } : context);
    const dispatch = async (operation: unknown) => await dispatchRequest({ v: 1,
      context: { token: 'a'.repeat(43), sessionId: 'parent-session' }, operation });
    const proof = { executionRunId: 'run-private', executionRunOccurrenceId: 'run-occurrence', agentId: fixture.agentId, modelId: 'example',
      runtimeBindingBasis: basis, expectedAccountSettingsScopeKey: requester?.readAccountSettingsSnapshot().scopeKey ?? snapshot.scopeKey };
    return { directory, fixture, runtime: daemon, control: boundary.control, attempt: authorization.attempt, authorization: authorization.attempt.authorization, credentials, snapshot, proof,
      projectProviderModels: models.projectModels,
      dispatch, dispatchRequest, context, tracked, spawnResourceCleanupByKey,
      initialPolicyFilesystem: {
        refuse: () => { boundary.refusedRegistryPath = resolvePluginStorePaths({ happyHomeDir: fixture.happyHomeDir }).registryCurrentFilePath; },
        restore: () => { boundary.refusedRegistryPath = ''; },
        readFailures: () => boundary.registryReadFailures,
      },
      capabilityCleanupFilesystem: {
        refuse: () => { boundary.refusedCapabilityRoot = join(directory, 'request-auth'); },
        restore: () => { boundary.refusedCapabilityRoot = ''; },
        readBlockedPaths: () => [...boundary.blockedCapabilityPaths],
      },
      resolveRunReportPolicy: createSessionRunReportPolicyReader({ serverId: 'home', serverHttpBaseUrl: 'https://home.test',
        accountId: requester?.bootstrap.attribution.accountId ?? 'account', readCredentials: async () => requester?.bootstrap.credentials ?? null,
        isCurrent: async () => await requester?.isCurrent() ?? false }),
      requester, sourceDiagnostics,
      hintRequesterAccountChange: async cursor => {
        if (!requesterChannel) throw new Error('Requester fixture has no Home channel');
        await requesterChannel.hintAccountChange(cursor);
      },
      cleanup };
  } catch (error) { await cleanup(); throw error; }
}

/** The real private authority client above the fixture's captured control HTTP
 * boundary. Fault hooks substitute transport responses, never source cleanup. */
export async function createAttachedManagedRunControlTransport(
  fixture: AttachedManagedRunFixture,
  input: Readonly<{
    beforeDispatch?(request: AgentRuntimeDaemonServiceRequestV1): Response | null | Promise<Response | null>;
    afterDispatch?(request: AgentRuntimeDaemonServiceRequestV1, response: AgentRuntimeDaemonServiceResponseV1): void | Promise<void>;
  }> = {},
) {
  const authority = {
    happyHomeDir: fixture.fixture.happyHomeDir, publicReleaseRing: 'stable' as const,
    path: await createAgentRuntimeDaemonServiceAuthorityPath({ happyHomeDir: fixture.fixture.happyHomeDir, publicReleaseRing: 'stable' }),
    sessionId: 'parent-session', runner: { ...fixture.context.runner, snapshotIdentity: 'fixture-runner' },
    retainedAgent: fixture.context.retainedAgent,
  };
  type Binding = Extract<Extract<AgentRuntimeDaemonServiceResponseV1, { ok: true }>['result'], { kind: 'provider_managed.binding' }>;
  let binding: Binding | null = null;
  // The control client owns its Undici dispatcher, so exercise its real HTTP
  // boundary instead of substituting the unrelated global fetch function.
  const server = createServer(async (incoming, outgoing) => {
    const cancellation = new AbortController();
    outgoing.once('close', () => { if (!outgoing.writableEnded) cancellation.abort(); });
    try {
      if (incoming.url !== AGENT_RUNTIME_DAEMON_SERVICES_PATH) { outgoing.writeHead(404).end(); return; }
      if (incoming.headers['x-happier-daemon-token'] !== 'a'.repeat(43)) { outgoing.writeHead(401).end(); return; }
      const chunks: Buffer[] = [];
      for await (const chunk of incoming) chunks.push(Buffer.from(chunk));
      const request = AgentRuntimeDaemonServiceRequestV1Schema.parse(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      const refused = await input.beforeDispatch?.(request);
      if (refused) {
        outgoing.writeHead(refused.status, Object.fromEntries(refused.headers)).end(await refused.text());
        return;
      }
      const response = await fixture.dispatchRequest(request, cancellation.signal);
      if (response.ok && response.result.kind === 'provider_managed.binding') binding = response.result;
      await input.afterDispatch?.(request, response);
      outgoing.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(response));
    } catch {
      outgoing.writeHead(500).end();
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected private control listener');
  try {
    await publishAgentRuntimeDaemonServiceAuthority({ ...authority, httpPort: address.port, capability: 'a'.repeat(43) });
  } catch (error) {
    await new Promise<void>(resolve => server.close(() => resolve()));
    throw error;
  }
  return { authority, services: createCurrentRunnerManagedProviderRunServices(authority),
    readBinding() {
      if (!binding) throw new Error('Expected real daemon binding response');
      return binding;
    },
    async cleanup() {
      try {
        if (binding) await fixture.dispatch({ kind: 'provider_managed.binding.close', requestId: 'finally-close', bindingId: binding.bindingId });
      } finally {
        await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      }
    },
  };
}
