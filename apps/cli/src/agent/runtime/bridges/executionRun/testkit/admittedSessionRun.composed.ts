import { createFixtureConversationOpener } from '@/testkit/backends/createFixtureConversationOpener';
import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { projectSessionAccessCapabilitiesV1 } from '@happier-dev/protocol/sessions/access/sessionEffectiveAccessV1';
import { afterEach, beforeEach, expect, onTestFinished, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { selectHostRequesterExecutionIdentity } from '@/daemon/agentIsolation/agentIsolationLaunchPolicy';
import { isDeepStrictEqual } from 'node:util';
import { mkdir, readFile } from 'node:fs/promises';
import fastify, { type FastifyInstance } from 'fastify';
import { Server as SocketIoServer } from 'socket.io';
import { createSessionRuntimeActivityHomeStub, createSessionTranscriptHomeStub, createSessionTurnMutationAppliedSocketAck } from '@/testkit/backends/apiSessionSocketHarness';
import { configuration, reloadConfiguration } from '@/configuration';
import { logger } from '@/ui/logger';
import { ApiSessionClient } from '@/api/session/sessionClient';
import { resolveSessionSnapshotRequestPurpose } from '@/api/session/sessionSnapshotRefreshReason';
import { createTestApiSessionClient } from '@/testkit/backends/createTestApiSessionClient';
import { createPlainSessionFixture, createSessionRecordFixture } from '@/testkit/backends/sessionFixtures';
import { buildSessionMetadataEnvelopeFields } from '@/session/metadata/buildSessionMetadataEnvelopeCreateFields';
import { createRequesterSessionCredentialCustody, readRequesterSessionCredentialsForChild, REQUESTER_SESSION_CREDENTIAL_FILE_ENV, REQUESTER_SESSION_ID_ENV } from '@/daemon/sessionEncryption/requesterSessionCredentials';
import { createExecutionRunLiveWorkProducer } from '@/daemon/executionRunRegistry';
import { createManagedActivityInventory } from '@/daemon/lifecycle/managedActivity';
import { projectMachineWorkSummary } from '@/daemon/machines/machineWorkSummary';
import { RPC_METHODS, SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { SOCKET_RPC_EVENTS } from '@happier-dev/protocol/socketRpc';
import { writeSessionCapabilitySelectionToMetadataV1 } from '@happier-dev/protocol/reach/sessionCapabilityMetadataV1';
import { CURRENT_PENDING_INPUT_PROTOCOL_VERSION, SESSION_SYNC_PROTOCOL_VERSION_RUNTIME_ACTIVITY } from '@happier-dev/protocol/clientCompatibility/primitives';
import { ExecutionRunGetResponseSchema, ExecutionRunStartResponseSchema, FeaturesResponseSchema, SessionTurnMutationV1Schema, SessionMetadataTuplePatchV1Schema, SessionMetadataTuplePatchSuccessV1Schema, materializeWorkflowAcceptedSnapshotV1,
  openWorkflowAcceptedSnapshotStoredEnvelopeV1, sealWorkflowAcceptedSnapshotStoredEnvelopeV1, type HookEventEnvelopeV1 } from '@happier-dev/protocol';
import { AccountEncryptionModeResponseSchema, AccountEncryptionCurrentnessResponseSchema } from '@happier-dev/protocol/account/encryptionMode';
import { AccountProfileResponseSchema } from '@happier-dev/protocol/account/profile';
import { ChangesResponseSchema } from '@happier-dev/protocol/changes';
import { PluginAccountSettingsReadResponseV1Schema } from '@happier-dev/protocol/plugins/settings/accountSettingsV1';
import { PluginAvailabilityActionHttpPathsV1,
  PluginAvailabilityIntentsListActionOutputV1Schema } from '@happier-dev/protocol/plugins/availability';
import { PROMPT_LIBRARY_ROWS_ROUTE_V1, PromptLibraryRowsListResponseV1Schema } from '@happier-dev/protocol/prompts/library/promptLibraryRowsV1';
import { ACP_CATALOG_ROWS_ROUTE_V1, AcpCatalogRecordV1Schema, AcpCatalogRowReadResponseV1Schema } from '@happier-dev/protocol/acp/catalog/catalogRowsV1';
import { MCP_SERVER_CATALOG_ROWS_ROUTE_V1, McpServerCatalogRowReadResponseV1Schema } from '@happier-dev/protocol/mcp/servers/serverRowsV1';
import { createAuthoredAdmittedPluginRuntimeFixture } from '@/plugins/testkit/admittedRuntime';
import type { PluginDaemonModuleNamespace } from '@/plugins/runtime/types';
import { pluginReloadController } from '@/plugins/runtime/reload/singleton';
import { writeSessionMarker, hashProcessCommand, updateSessionMarkerAgentRuntimeDaemonServiceAuthorityPath } from '@/daemon/sessionRegistry';
import { legacyPidSessionTrackingKey } from '@/daemon/sessions/sessionTrackingKey';
import * as processIdentity from '@/daemon/processIdentity';
import { installAxiosFastifyAdapter } from '@/testkit/http/axiosAdapter';
import { createDaemonControlApp } from '@/daemon/controlServer';
import { CONNECTED_SERVICE_RUN_MATERIALIZATION_ERROR_CODES } from '@/daemon/connectedServices/runs/materializeContract';
import type { CatalogAgentId } from '@/agent/catalog/types';
import { isValidConnectedServiceRunMaterializeToken } from '@/daemon/connectedServices/runs/capabilityToken';
import { readStoredCredentials, writeCredentialsTokenOnly, writeDaemonState } from '@/persistence';
import { readOrCreateInstallationIdentitySync } from '@/daemon/identity/store';
import { MachinePublishedRowV1Schema } from '@happier-dev/protocol/machines/machineContentKeyTransitionV1';
import { bootstrapAccountSettingsContext } from '@/settings/accountSettings/bootstrapAccountSettingsContext';
import { getActiveAccountSettingsSnapshot, getActiveAccountSettingsSnapshotLifetimeToken } from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import { createInvocationSavedSecretOperationContextV1 } from '@/settings/secrets/savedSecretOperationContext';
import { refreshActiveAcpCatalog } from '@/agent/acp/catalog/hydrateAcpCatalog';
import { prepareActiveMcpServerCatalog } from '@/settings/mcp/hydrateMcpServerCatalog';
import { createDaemonPluginChangeService } from '@/plugins/daemon/changeService';
import { definePlugin } from '@happier-dev/plugin-sdk';
import type { ExecutionRunManagerStartParams } from '../executionRunTypes';
import type { AgentExecutionRunOpenRequest, AgentExecutionRunConversationEventV1,
  AgentExecutionRunConversationRuntimeV1, AgentExecutionRunRuntimeContextV1,
  AgentSessionOpenRequest, AgentSessionRuntime, AgentSessionRuntimeContext, AgentSessionRuntimeEvent } from '@happier-dev/plugin-sdk/agents/runtime';
import { RpcHandlerManager } from '@/api/rpc/RpcHandlerManager';
import { createSkillStore } from '@/prompts/skills/store/skillStore';
import { captureSessionLaunchControlMetadata, createSessionMetadata } from '@/agent/runtime/createSessionMetadata';
import { FIRST_PARTY_SKILLS_V1, buildFirstPartySkillSeedRuleV1 } from '@happier-dev/protocol/prompts/library/skills/firstPartySkillsV1';
import { emptyPromptLibraryRecordV1 } from '@happier-dev/protocol/prompts/library/promptLibraryCatalogV1';
import { prepareActiveAccountRoleOverrides } from '@/settings/prompts/hydratePromptLibraryCatalog';
import { PromptLibraryCatalogKeyV1Schema } from '@happier-dev/protocol/prompts/library/promptLibraryRowsV1';
import { ARTIFACT_PLAIN_DATA_KEY_MARKER, encodePlainArtifactStoredContent } from '@happier-dev/protocol/storage/artifactStoredContent';
import { createRunnerExecutionRunSnapshots } from '@/daemon/agentRuntime/runnerExecutionRunSnapshots';
import { createRunnerDaemonPluginServicesHost, projectRunnerDaemonPluginServicesFailure, type RunnerDaemonCurrentGlobalActionExecutor } from '@/daemon/agentRuntime/runnerDaemonPluginServicesHost';
import { authorizeTrackedRunnerAgentDaemonServiceOperation } from '@/daemon/agentRuntime/authorizeTrackedRunnerAgentDaemonServiceOperation';
import { createAgentRuntimeDaemonServiceAuthorityPath, publishAgentRuntimeDaemonServiceAuthority,
  HAPPIER_AGENT_RUNTIME_DAEMON_SERVICE_AUTHORITY_FILE_ENV_KEY } from '@/daemon/agentRuntime/sessionBridgeAuthorization';
import type { TrackedSession } from '@/daemon/types';
import { readBackendTargetRefV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { resolveRunnerAgentSessionDescriptorForLease } from '@/daemon/spawn/prepareAgentRuntimeSessionBridge';
import { RunnerDaemonPluginServiceOperationV1Schema } from '@/agent/runtime/session/process/agentRuntimeDaemonPluginServicesProtocol';
import { AGENT_RUNTIME_DAEMON_SERVICES_PATH, AgentRuntimeDaemonServiceRequestV1Schema,
  AgentRuntimeDaemonServiceResponseV1Schema } from '@/agent/runtime/session/process/agentRuntimeDaemonServiceProtocol';
import { indexAgentRoutingIdsByContributionIdentity, readAgentRoutingIdForContributionIdentity } from '@/plugins/projection/registry/agentRoutingIdentity';
import { PROJECT_ACCOUNT_ROWS_ROUTE_V1 } from '@happier-dev/protocol/projects/projectAccountRowsV1';
import { createPlainProjectAccountRefRow, projectAccountRowsReadHttpResponse } from '@/workspaces/projectAccountRows.testkit';
import { acquireAuthoritativePluginRuntimeRegistryLease } from '@/plugins/runtime/reload/runtimeLease';
import { dispatchPluginHookEvent } from '@/plugins/runtime/hooks/execution/dispatchPluginHookEvent';
import { resolveAgentCompositionThroughRuntimeRegistry, resolvePluginToolPromptContributionsThroughRuntimeRegistry,
  transformAgentRequestThroughRuntimeRegistry } from '@/plugins/runtime/hooks/execution/dispatchAgentTurnHooks';
import { AgentRuntimeDaemonTurnContributionsResultV1Schema } from '@/agent/runtime/session/process/agentRuntimeRunnerProtocol';
import { createProviderEnforcedPermissionHandler } from '@/agent/permissions/providerEnforced/createHandler';
import { createInitialHostRuntimeActivityMutation } from '@/agent/runtime/session/activity/createHostRuntimeActivityProjection';
import { ExecutionRunHostBridge } from '../ExecutionRunHostBridge';
import { acquireExecutionRunRuntimeSnapshot } from '@/rpc/handlers/executionRuns/acquireExecutionRunRuntimeSnapshot';
import { createRunnerExecutionRunSnapshotResolver } from '@/agent/runtime/session/process/runnerExecutionRunSnapshot';
import { createCommittedExecutionRunTranscriptPublisher } from '../executionRunTranscriptPublisher';
import { randomUUID } from 'node:crypto';
import { recordTrackedRunnerAgentSessionOpenAttestation } from '@/daemon/agentRuntime/runnerAgentSessionOpenAttestation';
import { prepareProjectAgentLaunch } from '@/workspaces/projectSetup/projectAgentLaunch';
import { resolveCliVoicePromptPreparation } from '@/agent/prompts/library/resolveCliVoicePromptStackBlocks';
import type { HostAgentNativeLaunchPreparation } from '@/plugins/runtime/invocation/services/exec';
import { createSessionRunReportPolicyReader } from '@/api/sessionFollowCreationPreferences';
import { SESSION_PENDING_EXECUTION_RUN_MATERIALIZE_NEXT_EVENT_V2 } from '@happier-dev/protocol/sessions/messages/sessionPendingExecutionRunMachineAdmissionV2';
import { createRetainedPendingHome } from './retainedPendingHome';
import { SessionInputAdmissionReceiptV1Schema, withSessionInputRequestV1 } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { SESSION_HUMAN_PRESENCE_VISIBLE_REPLACE_EVENT, SessionHumanPresenceVisibleReplaceV1Schema } from '@happier-dev/protocol/sessions/presence/sessionHumanPresenceV1';
import type { SessionMessageContent } from '@/api/types';
import type { SessionMessageDeliveryResolutionV1 } from '@happier-dev/protocol/sessions/messages/sessionMessageDeliveryResolutionV1';
import { SESSION_TRANSCRIPT_OBSERVATION_BATCH_EVENT_V1, SESSION_TRANSCRIPT_OBSERVATION_EVENT_V1,
  SessionTranscriptObservationBatchInputV1Schema } from '@happier-dev/protocol/sessions/messages/transcriptObservationV1';
import { readRequestedIntentPluginIds } from '@/testkit/http/accountPluginAvailability';

// This is a host attribution contract, not Claude codec/process certification.
// An authored public-SDK Agent supplies the external sessions.open/send behavior;
// source admission, activation, registry, Run factory and host context stay real.

const nativeOpen = vi.fn<(request: AgentSessionOpenRequest, context: AgentSessionRuntimeContext) => Promise<AgentSessionRuntime>>();
const nativeConversationOpen = vi.fn<(request: AgentExecutionRunOpenRequest, context: AgentExecutionRunRuntimeContextV1) => Promise<AgentExecutionRunConversationRuntimeV1>>();
type AdmittedSessionRunOptions = Readonly<{
  /** The parent Session's own directory; the fixture home when omitted. */
  sessionDirectory?: string;
  /** What a `directOwner` Run host answers when it opens the person's Settings itself. */
  openAccountSettings?: () => Record<string, unknown> | null;
  resume?: boolean;
  /** The Agent takes a message into its working turn. */
  steer?: true;
  /** The Agent receives this Session's tools over MCP. */
  tools?: Readonly<{
    /** An Account Action a Run's Agent hands to the daemon, after the daemon matched it to that Run. */
    executeAccountAction(operation: Extract<import('@/agent/runtime/session/process/agentRuntimeDaemonServiceProtocol')
      .AgentRuntimeDaemonServiceRequestV1['operation'], { kind: 'action.execute' }>): Promise<import('@happier-dev/protocol').ActionExecuteResult>;
  }>;
  fork?: boolean;
  parentConnectedServices?: import('@happier-dev/protocol').ConnectedServiceBindingsV2;
  /** The model the Session runs on. Without it the Agent's default. */
  parentModel?: Pick<Extract<import('../runtime/openInputs').ExecutionRunAppliedParentSelection, { status: 'applied' }>,
    'modelId' | 'modelSelection' | 'teamCredentialModel'>;
  profile?: boolean;
  profileIntent?: 'memory_hints' | 'review';
  directOwner?: boolean;
  /** The daemon's answer to a `directOwner` Run that names a Provider connection. */
  providerLaunch?: import('../runtime/providerLaunch').ExecutionRunProviderLaunchServices;
  /** Whose computer the protected child runs on, when that is another Account than the Session's own person. */
  computerOwnerAccountId?: string;
  machineRunOwner?: boolean;
  /** Native launch authority provided by a contracted Machine OS boundary. */
  machineRunAgentIsolation?: (requester: AdmittedSessionRunFixture['requesterWorkAttributionV1']) =>
    import('@/daemon/agentIsolation/agentIsolationLaunchPolicy').HostAgentIsolationLaunchContext;
  registerHomeRoutes?: (home: FastifyInstance, owner: Readonly<{ token: string }>) => void;
  /** Account settings returned by the real Home settings boundary. */
  accountSettings?: Readonly<Record<string, unknown>>;
  prepareAccountRoleOverrides?: boolean;
  reviewComments?: ConstructorParameters<typeof ExecutionRunHostBridge>[0]['reviewComments'];
  registerArtifactHome?: (home: import('fastify').FastifyInstance, owner: Readonly<{ accountId: string; token: string }>) => void;
  runReportPolicy?: import('@happier-dev/protocol/sessions/follow/sessionFollowPolicyV1').FollowPolicyV1;
  runReportPreferencesUnavailable?: boolean;
  beforeRunReportPreferencesRead?: () => Promise<void>;
  beforeTranscriptAck?: () => Promise<void>;
  observeTranscriptObservation?: (payload: unknown) => void;
  observePublicRunState?: ConstructorParameters<typeof ExecutionRunHostBridge>[0]['onPublicStateUpdated'];
  observeLiveTranscript?: (body: unknown) => void;
  busyParentTurn?: Readonly<{ id: string; observeMutation(mutation: unknown): void }>;
  replayTranscript?: Readonly<{
    guestToken: string;
    rows: readonly import('@happier-dev/protocol').SessionMessageV1[];
    observeRead(path: string, authorization: string | undefined, rowCount?: number): void;
    /** The guest's Account and the shared Session are encrypted: how Home stores both for them. */
    guestEncrypted?: Readonly<{ settings: string; row: Readonly<{ metadata: string; dataEncryptionKey: string }> }>;
    /** The guest reads through a Team. Home shows that only to a reader that asks for the current access projection. */
    throughTeam?: true;
  }>;
  observeUsagePost?: (authorization: string | undefined, body: unknown) => void;
  observeSessionUsageEmit?: (body: unknown) => void;
  runtimePluginIds?: readonly string[];
  parentCapabilitySelection?: import('@happier-dev/protocol').SessionCapabilitySelectionV1;
  parentMetadata?: Partial<import('@/api/types').Metadata>;
  parentAgentState?: import('@/api/types').AgentState;
  /** The Session's own permission mode, which its Runs never go beyond. */
  parentPermissionMode?: import('@/api/types').PermissionMode;
  /** The Account's checkouts and their Projects, read from the Home on each request. */
  projectWorkspaces?: (binding: Readonly<{ serverId: string; machineId: string; directory: string }>) =>
    readonly import('@happier-dev/protocol/workspaces/workspaceRefV1').WorkspaceRefV1[];
  /** Stored rules for the fixture's `skill-parent` and `skill-child` items. */
  skillRules?: readonly import('@happier-dev/protocol/reach/reachRuleV1').SkillRuleV1[];
  /** Consume ordinary host startup's captured Account reader and runtime controls. */
  parentRuntime?: boolean;
  /** What an earlier host of this Session left behind; runs before `parentRuntime` starts the next host. */
  beforeHostStart?(left: Readonly<{ directory: string; agentIdentity: Readonly<{ pluginId: string; localId: string }>;
    nativeOpen: typeof nativeOpen;
    /** Puts a person's message into Home's queue for a Run and names that Run in the Session row, as Home does. */
    leaveMessage(runId: string, text: string): void }>): Promise<void>;
  /** Home reports the parent as hosted, so a Session-bound Start does not resume it. */
  parentActive?: boolean;
  verifiedRunPendingSender?: 'authenticatedAccount' | 'authenticatedMachine';
  /** Home's admitted receipt and author for a different sender in the same Run. */
  runPendingSender?: 'shared editor' | 'unverified owner' | 'plugin caller';
  /** The limits Home keeps in the receipt: an API token's, or what sharing allows a collaborator. */
  runPendingLimits?: import('@happier-dev/protocol/auth/apiTokenGrant').CallerInputConstraintsV1;
  /** External executable lookup/process environment; native host composition stays real. */
  nativeToolEnvironment?: Readonly<Record<string, string>>;
  nativeSandboxAvailable?: boolean;
  /** The Agent declares a native home, so the daemon can prepare a separate one for another person's Run. */
  agentNativeHome?: true;
  /** What the daemon opens the Connected Accounts of this request with, or why it can't. */
  connectedAccounts?(request: import('@/daemon/connectedServices/runs/materializeContract').ConnectedServiceRunMaterializeRequest): Readonly<Record<string, string>>
    | Readonly<{ refused: import('zod/mini').infer<typeof import('@/daemon/connectedServices/runs/materializeContract').ConnectedServiceRunMaterializationFailureResponseSchema> }>;
  /** Whether the accounts this Run was opened with are still the ones it would get now. */
  connectedAccountsCurrent?(runId: string): boolean;
  /** The own Agents the daemon holds for this Session's Runs. */
  readBroughtAgents?: import('@/daemon/connectedServices/runs/materializeContract').ConnectedServiceRunBroughtAgentsReader;
  /** The daemon's preparation of the Project before a Run's Agent starts, and whether it waits for a person's answer. */
  projectSetup?: Readonly<{ prepare(signal: AbortSignal): Promise<void>;
    watchQuestion(listener: (open: boolean) => void): Readonly<{ dispose(): void }> }>;
  machineMetadata?: Readonly<Record<string, unknown>>;
  acpCatalog?(directory: string): ReturnType<typeof AcpCatalogRecordV1Schema.parse>;
  run(fixture: AdmittedSessionRunFixture): Promise<void>;
}>;

/** Marks a request of the person's own device, which keeps reaching the Home while this computer can't. */
export const OTHER_DEVICE_HEADER = 'x-fixture-other-device';

export type AdmittedSessionRunFixture = Readonly<{
  credentials: import('@/persistence').StoredCredentials;
  serverHttpBaseUrl: string;
  requesterWorkAttributionV1: NonNullable<ExecutionRunManagerStartParams['requesterWorkAttributionV1']>;
  rpc: RpcHandlerManager;
  session: ApiSessionClient;
  trackedSessions: readonly TrackedSession[];
  directory: string;
  agentIdentity: Readonly<{ pluginId: string; localId: string }>;
  nativeOpen: typeof nativeOpen;
  nativeDetachedOpen: typeof nativeConversationOpen;
  daemonObservations: readonly Readonly<{ operation: string; status: number; errorCode?: string; schemaIssuePaths?: readonly string[] }>[];
  readHomeBoundary(): readonly Readonly<{ operation: string; count: number }>[];
  /**
   * Cuts this computer off from its Home until the returned call; other devices still reach the Home.
   * `onClaim` cuts it while the Home hands out the next Run message, so that answer is lost.
   */
  loseHome(when?: 'onClaim'): () => void;
  /** The Home ended this computer's sign-in. Its public feature list stays readable. */
  refuseSignIn(): void;
  bridge?: ExecutionRunHostBridge;
  lifecycleEvents: readonly HookEventEnvelopeV1[];
  activationDisposals: readonly string[];
  admittedRuntime: Awaited<ReturnType<typeof createAuthoredAdmittedPluginRuntimeFixture>>;
  restartDaemon(): Promise<void>;
  replaceAgent(options: Readonly<{ profile?: boolean; resume?: boolean }>): Promise<void>;
  start(input?: Partial<ExecutionRunManagerStartParams>): Promise<ReturnType<typeof ExecutionRunStartResponseSchema.parse>>;
}>;

const AGENT_HOME_KEY = 'ATTRIBUTION_AGENT_HOME';
const agentNativeHomeLaunch = { stateSharingDescriptor: { providerSupportStatus: 'supported',
  config: { supported: true, modes: ['isolated'], entries: [] },
  state: { supported: true, modes: ['isolated'], entries: [], symlinkUnavailableDegradePolicy: 'block_continuity' },
  authIsolation: { mode: 'materialized_home', secretEntries: [] },
  nativeHome: { environmentKey: AGENT_HOME_KEY, defaultRelativePath: '.attribution-agent' } } } as const;
const createTestAgentPlugin = (skills: boolean, options?: Omit<AdmittedSessionRunOptions, 'run'>) => definePlugin({
  id: skills ? 'test.skills.own-set' : 'test.c42.attribution', version: '0.0.0', displayName: 'Attribution test Agent',
  entrypoints: { daemon: './daemon.mjs' },
  ...(options?.agentNativeHome ? { hostAccess: { required: [{ id: 'native-home', capability: 'environment',
    reason: 'Select the Agent native home', scope: { keys: [AGENT_HOME_KEY] } }], optional: [] } } as const : {}),
  ...(options?.profile ? {
    executionRunProfiles: { memory: { id: 'memory', intent: options.profileIntent ?? 'memory_hints', title: 'Admitted memory policy',
      promptAsset: 'memory-prompt', compatibleAgents: ['agent'],
      ...(options.profileIntent === 'review' ? { optionsSchema: { type: 'object', additionalProperties: false,
        properties: { effort: { type: 'string', enum: ['deep', 'fast'] } } } } : {}),
      defaults: { retention: 'ephemeral', runClass: 'bounded', io: 'streaming' } } },
    resources: { 'memory-prompt-resource': { kind: 'prompt', path: './resources/memory.md', contentType: 'text/markdown' } },
    promptAssets: { 'memory-prompt': { kind: 'systemPrompt', resource: 'memory-prompt-resource', target: { kind: 'agent', agent: 'agent' } } },
  } as const : {}),
  agents: {
    agent: {
      declaration: { title: 'Attribution test Agent', runtime: { kind: 'custom' }, primary: 'sessions',
        capabilities: { sessions: { open: ['create', ...(options?.resume ? ['resume' as const] : []), ...(options?.fork ? ['fork' as const] : [])], delivery: ['newTurn', ...(options?.steer ? ['steer' as const] : [])], cancel: true,
          // This external SDK leaf emits observations only; it has no workspace effects.
          workspaceWrites: 'deny',
          executionRunContext: { versions: [1] } },
          ...(options?.tools ? { tools: { delivery: 'native_mcp' as const } } : {}),
          ...(options?.nativeSandboxAvailable ? { nativeSandbox: { off: true } } : {}), skills: {
            delivery: skills ? 'session_dir' : 'none', nativeDisable: 'unsupported', liveReload: 'unsupported',
          } },
        ...(options?.connectedAccounts ? { connectedAccounts: [{ purpose: 'upstream', service: { pluginId: 'happier.agent.codex', localId: 'openai-codex' },
          required: false, materializationKinds: ['environment' as const], credentialKinds: ['oauth' as const] }] } : {}) },
      factory: () => ({ sessions: { open: createFixtureConversationOpener(nativeConversationOpen, nativeOpen) } }),
      sessionRunnerFactory: { module: './agent-runtime.mjs', export: 'createRuntime', runtimeApiVersion: 1 },
      ...(options?.agentNativeHome ? { connectedAccountLaunch: agentNativeHomeLaunch } : {}),
    },
  },
});
const testAgentPlugin = createTestAgentPlugin(false);
const skillsAgentPlugin = createTestAgentPlugin(true);
const nativeHomeAgentPlugin = createTestAgentPlugin(false, { agentNativeHome: true });
const testAgentIdentity = { pluginId: testAgentPlugin.manifest.id, localId: 'agent' };
let directory: string;
let admittedRuntimeFixture: Awaited<ReturnType<typeof createAuthoredAdmittedPluginRuntimeFixture>> | undefined;
let home: FastifyInstance | undefined;
let socketHome: SocketIoServer | undefined;
let daemon: FastifyInstance | undefined;
let restoreHttp: (() => void) | undefined;
let pluginChanges: ReturnType<typeof createDaemonPluginChangeService> | undefined;
let skillStore: ReturnType<typeof createSkillStore> | undefined;
let runnerSnapshots: ReturnType<typeof createRunnerExecutionRunSnapshots> | undefined;
let runnerServices: ReturnType<typeof createRunnerDaemonPluginServicesHost> | undefined;
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'happier-run-attribution-'));
  vi.stubEnv('HAPPIER_HOME_DIR', directory);
  reloadConfiguration();
});
afterEach(async () => {
  vi.restoreAllMocks();
  nativeOpen.mockReset();
  nativeConversationOpen.mockReset();
  restoreHttp?.(); restoreHttp = undefined;
  if (socketHome) {
    const socketsClosed = new Promise<void>(resolve => socketHome!.close(() => resolve()));
    // Socket.IO also closes the underlying HTTP listener. Release HTTP clients
    // owned by this fixture so keep-alive connections cannot strand teardown.
    home?.server.closeAllConnections();
    await socketsClosed;
  }
  socketHome = undefined;
  await home?.close(); home = undefined;
  // The Session and Run have finished. Release their fixture-owned daemon
  // HTTP connections before waiting for Fastify to close its listener.
  daemon?.server.closeAllConnections();
  await daemon?.close(); daemon = undefined;
  await runnerServices?.dispose(); runnerServices = undefined;
  await runnerSnapshots?.dispose(); runnerSnapshots = undefined;
  await admittedRuntimeFixture?.dispose(); admittedRuntimeFixture = undefined;
  await pluginChanges?.shutdown(); pluginChanges = undefined;
  await skillStore?.releaseSkillSessionDirs('admitted-session');
  await skillStore?.collectSkillCache({ libraryDigests: [] });
  skillStore = undefined;
  vi.unstubAllEnvs();
  reloadConfiguration();
  rmSync(directory, { recursive: true, force: true });
});

export async function withAdmittedSessionRun(options: AdmittedSessionRunOptions): Promise<void> {
  await runRequesterAttributionCase('ordinary accepted marker', false, options);
}

export async function expectAcceptedWorkflowStorageCompatibility(): Promise<void> {
  const binding = { v: 1 as const, purpose: 'accepted_snapshot' as const, accountId: 'bob', runId: '7be4d65c-d3b7-4868-a416-b18d9ee29c1c' };
  const machineId = 'admitted-machine';
  const admitted = await materializeWorkflowAcceptedSnapshotV1({
    definition: { version: 1, inputs: [], defaults: {}, blocks: [{ kind: 'step', id: 'inspect',
      document: { text: 'Inspect.', references: [], attachments: [] }, input: [],
      execution: { agentTarget: { kind: 'agent', identity: testAgentIdentity }, permissionMode: 'read-only' },
      result: { kind: 'text' } }] },
    context: { source: { kind: 'inline' }, inputs: {}, machineId, executionTarget: { kind: 'detached_run' },
      metadata: { title: 'Detached inspection' },
      workspaceTarget: { project: { machineId, directory, checkoutRootPath: directory } },
      origin: { kind: 'direct' }, authorization: { principal: { kind: 'host' }, admittedPermissionCeiling: 'read-only' } },
    admission: { kind: 'user' }, effects: { resolveTargetAvailability: async () => true },
  });
  if (!admitted.ok) throw new Error(admitted.error.code);
  const accepted = admitted.snapshot;
  const sealed = sealWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain', binding, acceptedSnapshot: accepted });
  if (sealed.t !== 'plain' || !sealed.v || typeof sealed.v !== 'object' || Array.isArray(sealed.v)) {
    throw new Error('Missing canonical plain Workflow payload');
  }
  // Only the stored reader tolerates future display metadata from another writer.
  const persisted = { ...sealed, v: { ...sealed.v, content: { ...accepted, metadata: { ...accepted.metadata,
    requesterWorkAttributionV1: { serverId: 'server', accountId: 'alice', machineId: 'authored-decoy-machine', installationId: 'installation' },
  } } } };
  expect(openWorkflowAcceptedSnapshotStoredEnvelopeV1({ mode: 'plain', binding, envelope: persisted }))
    .toEqual({ kind: 'available', content: accepted });
}

export async function runRequesterAttributionCase(source: 'protected child' | 'ordinary accepted marker' | 'legacy metadata only', skillsScenario = false, options?: AdmittedSessionRunOptions) {
  vi.stubEnv('HAPPIER_FEATURE_EXECUTION_RUNS__ENABLED', '1');
  for (const [key, value] of Object.entries(options?.nativeToolEnvironment ?? {})) vi.stubEnv(key, value);
  home = fastify();
  await new Promise<void>(resolve => home!.server.listen(0, '127.0.0.1', resolve));
  const homeAddress = home.server.address();
  if (!homeAddress || typeof homeAddress === 'string') throw new Error('Missing composed Home address');
  const origin = `http://127.0.0.1:${homeAddress.port}`;
  let parentSessionRow: ReturnType<typeof createSessionRecordFixture> | undefined;
  vi.stubEnv('HAPPIER_SERVER_URL', origin);
  reloadConfiguration();
  const accountId = source === 'ordinary accepted marker' ? 'alice' : 'bob';
  // A released terminal-session credential is what ordinary CLI sign-in stores;
  // sub-only legacy Account bearers are intentionally invalidated by its reader.
  const token = `header.${Buffer.from(JSON.stringify({ sub: accountId, session: 'run-attribution-terminal' })).toString('base64url')}.signature`;
  const installationId = options?.parentRuntime ? readOrCreateInstallationIdentitySync().installationId : 'admitted-installation';
  const attribution = { serverId: configuration.activeServerId, accountId, machineId: 'admitted-machine', installationId };
  // Custody that names no computer owner doesn't make the computer the child's own: its Run needs a separate Agent home.
  const agentNativeHome = options ? options.agentNativeHome : source === 'protected child' && !skillsScenario;
  const agentPlugin = options ? createTestAgentPlugin(skillsScenario, options) : skillsScenario ? skillsAgentPlugin
    : agentNativeHome ? nativeHomeAgentPlugin : testAgentPlugin;
  const agentIdentity = { pluginId: agentPlugin.manifest.id, localId: 'agent' };
  // Vitest is not a Session runner. Substitute only that OS observation while
  // retaining its real PID and process generation for authority and markers.
  const actualIdentity = await processIdentity.readProcessIdentityByPid(process.pid);
  if (actualIdentity?.processStartTimeMs === undefined) throw new Error('Missing actual fixture process generation');
  const command = 'node /runtime/.runner-snapshots/requester-attribution/dist/index.mjs';
  vi.spyOn(processIdentity, 'readProcessIdentityByPid').mockResolvedValue({ ...actualIdentity, command });
  const runDirectory = skillsScenario ? join(directory, 'child-workspace') : directory;
  if (skillsScenario) await mkdir(runDirectory);
  const artifacts = ['parent', 'child'].map(name => ({ id: `skill-${name}`, ownerAccountId: accountId,
    access: 'owner', publicAudience: 'none', encryptionMode: 'plain',
    header: encodePlainArtifactStoredContent({ v: 1, kind: 'prompt_bundle.v2', title: name, bundleSchemaId: 'skills.skill_md_v1' }),
    body: encodePlainArtifactStoredContent({ body: JSON.stringify({ v: 1, createdAtMs: 1, updatedAtMs: 1, entries: [
      { path: 'SKILL.md', contentKind: 'utf8', contentBase64: Buffer.from(`---\nname: ${name}\ndescription: ${name} only\n---\nPrivate body`).toString('base64') },
      { path: 'references/note.md', contentKind: 'utf8', contentBase64: Buffer.from(`${name} supporting file`).toString('base64') },
    ] }) }), dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER, headerVersion: 1, bodyVersion: 1, seq: 1, createdAt: 1, updatedAt: 1 }));
  // The actual Session registrar resolves Account settings before Run admission.
  // Native invocation settings read their separate Account plugin record and
  // explicit Account mode through this same authenticated Home boundary.
  const lifecycleEvents: HookEventEnvelopeV1[] = [];
  const activationDisposals: string[] = [];
  const homeBoundary = new Map<string, number>();
  if (options?.observeUsagePost) home.post('/v2/usage-events', async (request, reply) => {
    options.observeUsagePost?.(request.headers.authorization, request.body);
    if (request.headers.authorization !== `Bearer ${options.replayTranscript?.guestToken ?? token}`) return reply.code(403).send();
    return { success: true, eventId: 'fixture-usage-event', createdAt: Date.now() };
  });
  const unansweredHomeEvents = new Set<string>();
  let homeAway: boolean | 'onClaim' = false;
  let signInRefused = false;
  home.addHook('onRequest', async (request, reply) => {
    if (homeAway === true && !request.headers[OTHER_DEVICE_HEADER]) return reply.code(503).send({ error: 'fixture_home_away' });
    if (signInRefused && !request.headers[OTHER_DEVICE_HEADER] && !request.url.startsWith('/v1/features')) return reply.code(401).send({ error: 'invalid-token' });
  });
  home.addHook('onResponse', async (request, reply) => {
    const operation = `${request.method} ${new URL(request.url, origin).pathname} ${reply.statusCode}`;
    homeBoundary.set(operation, (homeBoundary.get(operation) ?? 0) + 1);
  });
  const activityHome = createSessionRuntimeActivityHomeStub({ machineId: attribution.machineId });
  const transcriptHome = createSessionTranscriptHomeStub();
  const committedPendingInputs: Array<{ id: string; seq: number; localId: string; content: SessionMessageContent;
    sidechainId: string; deliveryResolution?: SessionMessageDeliveryResolutionV1; createdAt: number; updatedAt: number }> = [];
  const runPendingSender = options?.runPendingSender;
  const pendingAuthor = runPendingSender === 'shared editor' ? randomUUID() : accountId;
  // Home always answers a Run's queue; a finishing one-shot Run asks it for waiting messages.
  const pendingHome = createRetainedPendingHome({
    sessionId: 'admitted-session', authorAccountId: pendingAuthor,
    inputAdmissionReceipt: SessionInputAdmissionReceiptV1Schema.parse({
      v: 1, issuer: runPendingSender === 'plugin caller' ? 'authenticatedMachine'
        : options?.verifiedRunPendingSender ?? 'authenticatedAccount',
      ...(options?.verifiedRunPendingSender || runPendingSender === 'shared editor' || runPendingSender === 'plugin caller'
        ? { verifiedPresentUser: true } : {}),
      actorAccountId: pendingAuthor, sessionRelationship: runPendingSender === 'shared editor' ? 'sharedEditor' : 'owner',
      ...(options?.runPendingLimits ? { callerInputConstraints: options.runPendingLimits } : {}), admittedTarget: {
        homeId: 'srv_admitted_home', accountId, sessionId: 'admitted-session',
        machineId: attribution.machineId, installationId: attribution.installationId } }),
    onEnqueued: (runId, pendingVersion) => {
      // Home keeps one change per Session for a client that was away; an open connection gets the update itself.
      if (options?.parentRuntime) sessionChange = { cursor: (sessionChange?.cursor ?? 0) + 1, runId };
      socketHome?.emit('update', { id: randomUUID(), seq: pendingVersion, createdAt: 1,
        body: { t: 'pending-changed', sid: 'admitted-session', recipient: { kind: 'execution_run', runId },
          pendingCount: 1, pendingBlockedCount: 0, pendingVersion } });
    },
    commit: input => {
      const message = { localId: input.localId, content: input.content,
        ...(input.deliveryResolution ? { deliveryResolution: input.deliveryResolution } : {}),
        id: randomUUID(), seq: committedPendingInputs.length + 1, createdAt: 1, updatedAt: 1 };
      committedPendingInputs.push({ ...message, sidechainId: input.sidechainId });
      return message;
    },
  });
  let sessionChange: Readonly<{ cursor: number; runId: string }> | undefined;
  const leftRunIds = new Set<string>();
  const sessionMethodHosts = new Map<string, import('socket.io').Socket>();
  socketHome = new SocketIoServer(home.server, { path: '/v1/updates/' });
  socketHome.use((socket, next) => next(signInRefused
    ? Object.assign(new Error('invalid-token'), { data: { statusCode: 401, error: 'invalid-token' } })
    : homeAway !== true && socket.handshake.auth.token === token
    || (options?.replayTranscript && socket.handshake.auth.token === options.replayTranscript.guestToken)
    ? undefined : new Error('Unauthorized fixture socket')));
  socketHome.on('connection', socket => {
    socket.onAny(async (event: string, ...args: unknown[]) => {
      if (event === SOCKET_RPC_EVENTS.REGISTER) {
        const registration = args[0];
        if (registration && typeof registration === 'object' && 'method' in registration
          && typeof registration.method === 'string'
          && registration.method.startsWith('admitted-session:')) {
          sessionMethodHosts.set(registration.method, socket);
          socket.emit(SOCKET_RPC_EVENTS.REGISTERED, { method: registration.method });
        }
        return;
      }
      const callback = args.at(-1);
      const call = args[0] as { method?: string; params?: unknown; authorization?: object } | undefined;
      const host = event === SOCKET_RPC_EVENTS.CALL && options?.parentRuntime ? sessionMethodHosts.get(call?.method ?? '') : undefined;
      if (host && typeof callback === 'function') {
        // Home hands a Session call to the process hosting that Session, with the caller it authenticated.
        const result: unknown = await host.emitWithAck(SOCKET_RPC_EVENTS.REQUEST, { method: call!.method, params: call!.params,
          callerAuthority: 'present_user', ...(call!.authorization ? { authorization: { ...call!.authorization,
            actor: { kind: 'accountUser', accountId: accountId, relationship: 'owner' } } } : {}) });
        callback({ ok: true, result });
        return;
      }
      if (event === 'usage-event' && options?.observeSessionUsageEmit) {
        options.observeSessionUsageEmit(args[0]);
        if (typeof callback === 'function') callback({ success: true });
        return;
      }
      if (event === SESSION_HUMAN_PRESENCE_VISIBLE_REPLACE_EVENT && typeof callback === 'function') {
        const declaration = SessionHumanPresenceVisibleReplaceV1Schema.parse(args[0]);
        callback({ v: 1, ok: true, admittedSessionIds: declaration.sessionIds });
        return;
      }
      if (homeAway === 'onClaim' && event === SESSION_PENDING_EXECUTION_RUN_MATERIALIZE_NEXT_EVENT_V2
        && (pendingHome.answer(event, args[0]) as Readonly<{ didMaterialize: boolean }>).didMaterialize) {
        homeAway = true;
        socketHome?.disconnectSockets(true);
        return;
      }
      if (event === 'session-turn-mutation') options?.busyParentTurn?.observeMutation(args[0]);
      const answer = event === 'session-turn-mutation'
        ? createSessionTurnMutationAppliedSocketAck(SessionTurnMutationV1Schema.parse(args[0]))
        : pendingHome.answer(event, args[0]) ?? activityHome.answer(event, args[0]) ?? transcriptHome.answer(event, args[0]);
      const observations = event === SESSION_TRANSCRIPT_OBSERVATION_BATCH_EVENT_V1
        ? SessionTranscriptObservationBatchInputV1Schema.parse(args[0]).observations
        : event === SESSION_TRANSCRIPT_OBSERVATION_EVENT_V1 ? [args[0]] : [];
      for (const observation of observations) {
        options?.observeTranscriptObservation?.(observation);
        await options?.beforeTranscriptAck?.();
      }
      if (answer !== null && typeof callback === 'function') callback(answer);
      else if (options?.parentRuntime && typeof callback === 'function' && !unansweredHomeEvents.has(event)) {
        unansweredHomeEvents.add(event);
        console.error('Actual unanswered parent Home ACK', { event });
      }
    });
  });
  home.addHook('preHandler', async (request, reply) => {
    if (request.url === '/v1/features') return;
    // Home checks an installed Machine's signature here, not a sign-in.
    if (options?.replayTranscript && request.url.endsWith('/execution-authorization/verify')) return;
    if (options?.replayTranscript && request.headers.authorization === `Bearer ${options.replayTranscript.guestToken}`) return;
    if (request.headers.authorization !== `Bearer ${token}`) {
      return reply.code(401).send({ error: 'Unauthorized' });
    }
  });
  const features = FeaturesResponseSchema.parse({ features: { execution: { enabled: true, runs: { enabled: true } },
    ...(options?.replayTranscript?.throughTeam ? { sharing: { session: { enabled: true } } } : {}) },
    capabilities: { serverIdentity: { serverIdentityId: 'srv_admitted_home' },
      session: { runtimeActivity: { protocolVersion: SESSION_SYNC_PROTOCOL_VERSION_RUNTIME_ACTIVITY },
      pendingInput: { protocolVersion: CURRENT_PENDING_INPUT_PROTOCOL_VERSION },
      publisherAuthority: { protocolVersion: 1 } } },
  });
  home.get('/v1/features', async () => features);
  home.get('/v1/features/authenticated', async () => features);
  home.get('/v1/account/profile', async request => AccountProfileResponseSchema.parse({
    id: options?.replayTranscript && request.headers.authorization === `Bearer ${options.replayTranscript.guestToken}`
      ? 'guest-account' : accountId,
  }));
  if (options?.replayTranscript) {
    const replay = options.replayTranscript;
    home.post('/v1/actions/:actionId/execution-authorization/verify', async () => ({ ok: true }));
    if (!options.parentRuntime) home.get('/v2/sessions/admitted-session', async (request, reply) => {
      if (request.headers['x-happier-request-purpose'] === resolveSessionSnapshotRequestPurpose('session-replay')) {
        replay.observeRead(request.url, request.headers.authorization);
      }
      if (!parentSessionRow) return reply.code(404).send({ error: 'session-not-found' });
      if (request.headers.authorization === `Bearer ${replay.guestToken}`) {
        const { ownerMetadata: _ownerMetadata, ...sharedRow } = parentSessionRow;
        const currentAccess = new URL(request.url, origin).searchParams.get('accessProjectionVersion') === '1';
        if (replay.throughTeam && !currentAccess) return reply.code(404).send({ error: 'Session not found' });
        return { session: { ...sharedRow, ...(replay.guestEncrypted ? { ...replay.guestEncrypted.row, encryptionMode: 'e2ee' } : {}),
          ...(replay.throughTeam ? { responsibleAccountId: null, responsibleAccount: null, effectiveAccess: { v: 1, level: 'view',
            sources: [{ kind: 'team', teamId: 'team-1', requiredByTeamPolicy: false }], capabilities: projectSessionAccessCapabilitiesV1({ owner: false,
              grants: [{ accessLevel: 'view', canApprovePermissions: false }] }) } } : {}),
          agentState: null, share: replay.throughTeam ? undefined : { accessLevel: 'edit', canApprovePermissions: false } } };
      }
      return { session: parentSessionRow };
    });
    if (!options.parentRuntime) home.get<{ Querystring: { beforeSeq?: string; limit?: string } }>(
      '/v1/sessions/admitted-session/messages', async request => {
        const beforeSeq = Number(request.query.beforeSeq ?? Infinity);
        const requestedRows = replay.rows.filter(row => row.seq < beforeSeq);
        const messages = requestedRows.slice(0, Number(request.query.limit ?? 100));
        const hasMore = messages.length < requestedRows.length;
        replay.observeRead(request.url, request.headers.authorization, messages.length);
        return { messages, hasMore, nextBeforeSeq: hasMore ? messages.at(-1)?.seq ?? null : null, nextAfterSeq: null };
      });
    home.get('/v2/sessions/admitted-session/system-records/latest', async request => {
      replay.observeRead(request.url, request.headers.authorization);
      return { record: null };
    });
  }
  if (options?.parentRuntime) {
    home.get('/v1/machines/admitted-machine', async () => ({ machine: MachinePublishedRowV1Schema.parse({
      id: attribution.machineId, installationId: attribution.installationId,
      metadata: null, metadataVersion: 0, daemonState: null, daemonStateVersion: 0, storageMode: 'plain',
      kind: 'persistent', keyBasis: { dataEncryptionKey: null, metadataVersion: 0, daemonStateVersion: 0 },
      access: { custodian: { accountId, displayName: 'Owner' }, role: 'manage', resourceMode: 'plain', accessState: 'ready' },
    }) }));
    home.get('/v1/auth/ping', async () => ({}));
    home.post<{ Params: { runId: string } }>('/v2/sessions/admitted-session/execution-runs/:runId/pending', async request =>
      pendingHome.enqueue(request.params.runId, request.body));
    home.get<{ Params: { runId: string } }>('/v2/sessions/admitted-session/execution-runs/:runId/pending', async request => {
      const runId = request.params.runId;
      // Materialization moves the row to delivery custody before native acceptance.
      return { recipient: { kind: 'execution_run', runId }, pending: pendingHome.readRows(runId) };
    });
    home.get<{ Params: { localId: string } }>('/v2/sessions/admitted-session/messages/by-local-id/:localId', async (request, reply) => {
      const message = committedPendingInputs.find(row => row.localId === request.params.localId);
      return message ? { message } : reply.code(404).send({ error: 'Message not found' });
    });
    home.get('/v1/sessions/admitted-session/messages', async () => ({ messages: committedPendingInputs }));
    home.get('/v2/sessions/admitted-session', async (_request, reply) => parentSessionRow
      ? { session: { ...parentSessionRow, ...(leftRunIds.size ? { pendingExecutionRunIds: [...leftRunIds]
        .filter(runId => pendingHome.readRows(runId).some(row => row.deliveryStatus.status === 'queued')) } : {}) } }
      : reply.code(404).send({ error: 'session-not-found' }));
    home.patch('/v2/sessions/admitted-session', async (request, reply) => {
      if (!parentSessionRow) return reply.code(404).send({ error: 'session-not-found' });
      const patch = SessionMetadataTuplePatchV1Schema.parse(request.body);
      if (patch.mode !== 'owner') throw new Error('The fixture parent has owner tuple authority');
      if (patch.sharedMetadata.expectedVersion !== parentSessionRow.metadataVersion
        || patch.agentState.expectedVersion !== parentSessionRow.agentStateVersion) {
        return reply.code(409).send({ code: 'session_metadata_version_conflict', metadataLayoutVersion: 1,
          sharedMetadata: { version: parentSessionRow.metadataVersion }, agentState: { version: parentSessionRow.agentStateVersion } });
      }
      parentSessionRow.metadata = patch.sharedMetadata.ciphertext;
      parentSessionRow.ownerMetadata = patch.ownerMetadata;
      parentSessionRow.metadataVersion += 1;
      parentSessionRow.agentState = patch.agentState.ciphertext;
      parentSessionRow.agentStateVersion = (parentSessionRow.agentStateVersion ?? 0) + 1;
      return SessionMetadataTuplePatchSuccessV1Schema.parse({ success: true, metadataLayoutVersion: 1,
        sharedMetadata: { version: parentSessionRow.metadataVersion }, agentState: { version: parentSessionRow.agentStateVersion } });
    });
  }
  // This owned Session starts with no queued inputs. Child input enters through
  // the real Run RPC, not a fabricated pending row or provider admission.
  home.get('/v2/sessions/admitted-session/pending', async () => ({ pending: [], pendingCount: 0, pendingBlockedCount: 0, pendingVersion: 0 }));
  home.get<{ Querystring: { sessionAccessSessionId?: string; after?: string } }>('/v2/changes', async (request, reply) => {
    const sessionId = request.query.sessionAccessSessionId;
    if (sessionId && sessionId !== 'admitted-session') return reply.code(404).send({ error: 'session-not-found' });
    const change = sessionChange && sessionChange.cursor > Number(request.query.after ?? 0) ? sessionChange : undefined;
    return ChangesResponseSchema.parse({ changes: change ? [{ cursor: change.cursor, kind: 'session', entityId: 'admitted-session',
      changedAt: change.cursor, hint: { pendingExecutionRunIds: [change.runId] } }] : [], nextCursor: sessionChange?.cursor ?? 0,
      ...(sessionId ? { sessionAccessProbe: { v: 1, sessionId, throughCursor: 0, status: 'available' } } : {}),
    });
  });
  const encryptedGuest = (authorization: string | undefined) => authorization === `Bearer ${options?.replayTranscript?.guestToken}`
    ? options?.replayTranscript?.guestEncrypted : undefined;
  home.get('/v2/account/settings', async request => {
    const guest = encryptedGuest(request.headers.authorization);
    return { content: guest ? { t: 'encrypted', c: guest.settings } : { t: 'plain', v: options?.accountSettings ?? {} }, version: 1 };
  });
  home.get('/v2/account/session-follow-preferences', async (_request, reply) => {
    await options?.beforeRunReportPreferencesRead?.();
    return options?.runReportPreferencesUnavailable
      ? reply.code(503).send({ error: 'preferences_unavailable' })
      : { assigned: true, direct: false, team: false, group: false,
        managerPolicy: { preset: 'important' }, runReportPolicy: options?.runReportPolicy ?? { preset: 'important' },
        discussionReceivePolicy: { preset: 'important' } };
  });
  home.get('/v1/account/plugin-settings/:pluginId', async () =>
    PluginAccountSettingsReadResponseV1Schema.parse({ status: 'absent' }));
  home.post(PluginAvailabilityActionHttpPathsV1['account.plugins.availability.intents.list'], async request => {
    const ids = readRequestedIntentPluginIds(request.body);
    return PluginAvailabilityIntentsListActionOutputV1Schema.parse({ availabilityCursor: 1,
      pluginIds: ids, failedPluginIds: [], intentReads: ids.map(pluginId => ({ pluginId,
        response: { availabilityCursor: 1, hostingCapability: { enabled: false }, intent: null,
          release: null, uiArtifacts: [], packageAssets: [] },
      })) });
  });
  home.get('/v1/account/encryption', async request =>
    AccountEncryptionModeResponseSchema.parse({ mode: encryptedGuest(request.headers.authorization) ? 'e2ee' : 'plain', updatedAt: 1 }));
  // Every executable catalog row admits the persisted Account mode/currentness,
  // including ordinary Session startup, before opening its plain content.
  home.get('/v1/account/encryption/currentness', async request => AccountEncryptionCurrentnessResponseSchema.parse({
    mode: encryptedGuest(request.headers.authorization) ? 'e2ee' : 'plain', version: 1, signingKeyFingerprint: null, contentKeyFingerprint: null, updatedAt: 1,
  }));
  // The ordinary Account transport connects with its exact local Machine's
  // control binding. This opaque control key is separate from E2EE material.
  home.get('/v1/access-keys/admitted-session/admitted-machine', async () => ({
    accessKey: { id: 'admitted-session-machine-control' },
  }));
  // Independent executable catalogs are observed through their Account row
  // owners, not inferred from the empty legacy Settings object or Agent id.
  const acpRecord = options?.acpCatalog?.(directory) ?? { v: 1, definitions: [] };
  home.get(ACP_CATALOG_ROWS_ROUTE_V1, async () => AcpCatalogRowReadResponseV1Schema.parse({
    status: 'present', revision: 1, content: { t: 'plain', v: acpRecord },
  }));
  home.get(MCP_SERVER_CATALOG_ROWS_ROUTE_V1, async () => McpServerCatalogRowReadResponseV1Schema.parse({
    status: 'present', revision: 1, content: { t: 'plain', v: { v: 1, servers: [], bindings: [] } },
  }));
  // Without checkouts this Account has no Project association. Skills must observe that
  // actual Home response rather than treating an unsupported Project route as empty.
  for (const route of ['list', 'read']) home.post(`${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/${route}`, async request =>
    projectAccountRowsReadHttpResponse((options?.projectWorkspaces?.({ serverId: attribution.serverId,
      machineId: attribution.machineId, directory }) ?? []).map(ref => createPlainProjectAccountRefRow(ref)), request.url, request.body).data);
  {
    if (options?.registerArtifactHome) options.registerArtifactHome(home, { accountId, token });
    else {
      // Fresh host Agent-start admission reads real Account Role sources before
      // supplying the child context.
      home.get('/v1/artifacts', async () => skillsScenario ? artifacts : []);
      if (skillsScenario) home.get<{ Params: { id: string } }>('/v1/artifacts/:id', async request =>
        artifacts.find(artifact => artifact.id === request.params.id));
    }
    home.get(PROMPT_LIBRARY_ROWS_ROUTE_V1, async () => PromptLibraryRowsListResponseV1Schema.parse({
      status: 'listed', rows: skillsScenario ? PromptLibraryCatalogKeyV1Schema.options.map(key => ({ key, revision: 1,
        content: { t: 'plain', v: key === 'skill-rules' ? { key, value: { v: 1, rules: options?.skillRules ?? [
          // Built-in Skills have their own coverage; this case shows only the Account's.
          ...FIRST_PARTY_SKILLS_V1.filter(skill => !skill.requiresFeature)
            .map(skill => ({ ...buildFirstPartySkillSeedRuleV1(skill.skillId, 1), enabled: false })),
          { id: 'parent', skillId: 'skill-parent', target: { t: 'allMachines' }, agentId: 'claude', enabled: true, createdAt: 1, updatedAt: 1 },
          { id: 'child', skillId: 'skill-child', target: { t: 'workspace', machineId: attribution.machineId, workspaceRoot: runDirectory },
            agentId: `${agentIdentity.pluginId}/${agentIdentity.localId}`, enabled: true, createdAt: 1, updatedAt: 1 },
        ] } } : emptyPromptLibraryRecordV1(key) } })) : [{ key: 'role-overrides', revision: 1,
        content: { t: 'plain', v: { key: 'role-overrides', value: { v: 1, overrides: {} } } } }],
    }));
  }
  options?.registerHomeRoutes?.(home, { token });
  await home.ready();
  restoreHttp = installAxiosFastifyAdapter({ app: home, origin });
  // Run admission uses the real local daemon HTTP owner and scoped capability.
  // Child process spawning is an OS boundary unused by this Session-owned Run.
  const controlToken = 'run-attribution-test-control';
  pluginChanges = createDaemonPluginChangeService({
    prepare: async () => { throw new Error('Unexpected plugin installation'); },
  });
  skillStore = skillsScenario ? createSkillStore({ happyHomeDir: directory }) : undefined;
  const tracked: TrackedSession[] = [];
  runnerSnapshots = createRunnerExecutionRunSnapshots({ controller: pluginReloadController,
    withNativeModelAccount: async (_context, read) => read({
      accountSettings: getActiveAccountSettingsSnapshot()?.rawSettings ?? null, promptCredentials: credentials,
    }),
    // The daemon prepares a Run that names Connected Accounts; the fixture stands in only for its Account lookup.
    ...(options?.connectedAccounts ? { resolveProviderPreparation: async () => ({ providerAccountId: accountId, machineId: attribution.machineId,
      happyHomeDir: configuration.happyHomeDir, accountSettingsSnapshot: getActiveAccountSettingsSnapshot(),
      readAccountSettingsSnapshot: getActiveAccountSettingsSnapshot, featureEnabled: true, readCurrentnessRefusal: async () => null }) } : {}),
  });
  const snapshots = runnerSnapshots;
  runnerServices = createRunnerDaemonPluginServicesHost({ createInvocation: async input => {
    const parent = tracked.find(session => session.happySessionId === input.sessionId);
    const retained = input.executionRunSnapshotId && input.runnerRetainedAgent
      ? snapshots.read(input.executionRunSnapshotId, { sessionId: input.sessionId,
        runner: input.runner, retainedAgent: input.runnerRetainedAgent }) : null;
    if (!parent || !retained || !input.executionRunCwd
      || !isDeepStrictEqual(retained.projection.agent?.binding, input.retainedAgent)) {
      throw new Error('Missing retained Run service custody');
    }
    const authorizeOperation = (witness: Parameters<typeof authorizeTrackedRunnerAgentDaemonServiceOperation>[0]['witness']) =>
      snapshots.read(input.executionRunSnapshotId!, { sessionId: input.sessionId, runner: input.runner,
        retainedAgent: input.runnerRetainedAgent! }) === retained
      && authorizeTrackedRunnerAgentDaemonServiceOperation({ tracked: parent, sessionId: input.sessionId,
        runner: input.runner, retainedAgent: input.runnerRetainedAgent!, witness, allowIdleCurrentGeneration: true });
    const registry = retained.snapshot.runtimeRegistry;
    const createServices = registry.createRetainedRunnerAgentInvocationServices;
    if (!createServices || !authorizeOperation(undefined)) throw new Error('Missing exact Run invocation authority');
    const projection = await createServices({ binding: input.retainedAgent, runnerSnapshotIdentity: input.runner.snapshotIdentity,
      sessionId: input.sessionId, correlationId: input.invocationId, cwd: input.executionRunCwd,
      environment: {}, providerBindingActive: false, signal: input.signal,
      isOccurrenceCurrent: () => authorizeOperation(undefined) });
    // The real Actions service validates action-specific input at this wire boundary.
    const executeAction = projection.services.actions.execute as (
      action: Parameters<RunnerDaemonCurrentGlobalActionExecutor>[0], value: unknown,
      options: Parameters<RunnerDaemonCurrentGlobalActionExecutor>[2],
    ) => Promise<unknown>;
    // This Home has no accepted Project rows. Resolve that fact through the
    // real launch owner before the real Exec host admits the ACP subprocess.
    const prepareAgentNativeLaunch: HostAgentNativeLaunchPreparation = async (signal, _cwd, environment) => {
        await options?.projectSetup?.prepare(signal);
        const prepared = await prepareProjectAgentLaunch({ cwd: input.executionRunCwd!,
          machineId: attribution.machineId, serverId: attribution.serverId, serverHttpBaseUrl: origin,
          account: { credentials, sessionCustody: { serverId: attribution.serverId, accountId,
            serverHttpBaseUrl: origin, isCurrent: async () => authorizeOperation(undefined) } }, signal,
          ...(environment ? { configEnvironment: environment } : {}) });
        expect(prepared).toEqual({ kind: 'notAssociated' });
        return undefined;
    };
    return { ...projection, authorizeOperation, dispose() {}, prepareAgentNativeLaunch,
      ...(options?.projectSetup ? { watchProjectSetupQuestion: options.projectSetup.watchQuestion } : {}),
      executeCurrentGlobalAction: (action, value, options) => executeAction(action, value, options),
      currentGlobalMcp: projection.services.mcp, currentGlobalExternalSessions: projection.services.sessions.external };
  } });
  const services = runnerServices;
  const daemonObservations: Array<{ operation: string; status: number; errorCode?: string; schemaIssuePaths?: readonly string[] }> = [];
  const daemonDispatchFailures = new Map<string, { errorCode?: string; schemaIssuePaths: string[] }>();
  const createDaemon = () => createDaemonControlApp({
    ...(skillStore ? { skillStore } : {}),
    getChildren: () => tracked, machineId: 'admitted-machine', controlToken,
    agentRuntimeDaemonServices: { ...(options?.tools ? { authorizeExecutionRunAction: async () => true } : {}), dispatch: async (request, context) => {
      if (request.operation.kind === 'action.execute' && options?.tools) return { ok: true as const, result: { kind: 'action.execution' as const,
        requestId: request.operation.requestId, outcome: await options.tools.executeAccountAction(request.operation) } };
      if (request.operation.kind === 'session.open.attest') {
        const tracked = context.trackedSession;
        const attestation = tracked && await recordTrackedRunnerAgentSessionOpenAttestation({ tracked,
          retainedAgent: context.retainedAgent, runner: context.runner, phase: request.operation.phase,
          request: request.operation.request, providerSessionId: request.operation.providerSessionId });
        if (!attestation) throw new Error('The exact runner Session-open attestation was refused');
        return { ok: true as const, result: { kind: 'session.open.attestation' as const,
          status: request.operation.phase === 'prepare' ? 'accepted' as const : 'recorded' as const } };
      }
      if (request.operation.kind === 'turn_contributions.resolve') {
        const retained = request.context.executionRunSnapshotId
          ? snapshots.read(request.context.executionRunSnapshotId, context) : null;
        if (!await context.isCurrent()) throw new Error('The fixture runner is no longer current');
        const lease = retained?.snapshot.runtimeRegistryLease
          ?? await acquireAuthoritativePluginRuntimeRegistryLease({ controller: pluginReloadController });
        const operation = request.operation.request;
        const agentId = retained?.projection.agent?.descriptor.agentId ?? context.retainedAgent.agentId;
        if (operation.kind === 'lifecycleHook') lifecycleEvents.push(operation.event);
        try {
          if (operation.kind === 'transformAgentRequest') {
            const payload = await transformAgentRequestThroughRuntimeRegistry(lease.registry, {
              ...operation.payload, sessionId: context.sessionId, agentId,
              runtimeFamily: 'acpSession', method: 'session/prompt', timestampMs: Date.now(),
            }, context.signal ? { signal: context.signal } : undefined);
            return { ok: true as const, result: { kind: 'turn_contributions' as const, status: 'resolved' as const,
              contributions: AgentRuntimeDaemonTurnContributionsResultV1Schema.parse({ kind: operation.kind, payload }) } };
          }
          const contributions = operation.kind === 'lifecycleHook'
            ? { kind: 'lifecycleHook' as const, result: await dispatchPluginHookEvent({ runtimeRegistry: lease.registry, event: operation.event }) }
            : operation.kind === 'composition'
              ? { kind: 'composition' as const, ...await resolveAgentCompositionThroughRuntimeRegistry(lease.registry, {
                sessionId: context.sessionId, agentId, runtimeFamily: operation.runtimeFamily,
                ...(operation.machineId ? { machineId: operation.machineId } : {}),
                ...(operation.featureIds ? { featureIds: operation.featureIds } : {}),
                ...(context.signal ? { signal: context.signal } : {}),
              }) }
              : operation.kind === 'prompt'
                ? { kind: 'prompt' as const, promptAssetBlocks: await lease.registry.resolvePromptAssetBlocks({
                  sessionId: context.sessionId, agentId,
                  ...(operation.selectedAsset ? { selectedAsset: operation.selectedAsset } : {}),
                  ...(operation.machineId ? { machineId: operation.machineId } : {}),
                  ...(operation.featureIds ? { featureIds: operation.featureIds } : {}),
                  ...(operation.excludePluginIds ? { excludePluginIds: operation.excludePluginIds } : {}),
                  ...(context.signal ? { signal: context.signal } : {}),
                }), toolPromptContributions: resolvePluginToolPromptContributionsThroughRuntimeRegistry(lease.registry,
                  operation.excludePluginIds ? { excludePluginIds: operation.excludePluginIds } : undefined)
                  .map(({ pluginId: _pluginId, ...contribution }) => contribution) }
                : null;
          if (!contributions) throw new Error(`Unexpected fixture turn contribution: ${operation.kind}`);
          return { ok: true as const, result: { kind: 'turn_contributions' as const, status: 'resolved' as const,
            contributions: AgentRuntimeDaemonTurnContributionsResultV1Schema.parse(contributions) } };
        } finally {
          if (!retained) await lease.release();
        }
      }
      if (request.operation.kind.startsWith('execution_run.')) {
        try { return await snapshots.dispatch(request, context); }
        catch (error) {
          const issues = error && typeof error === 'object' && 'issues' in error ? error.issues : undefined;
          const schemaIssuePaths = Array.isArray(issues) ? issues.flatMap((issue: unknown) =>
            issue && typeof issue === 'object' && 'path' in issue && Array.isArray(issue.path)
              ? [issue.path.map(String).join('.')] : []) : [];
          const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
          daemonDispatchFailures.set(request.operation.kind, { schemaIssuePaths,
            ...(typeof code === 'string' ? { errorCode: code } : {}) });
          throw error;
        }
      }
      if (request.operation.kind === 'admitted_facts.read' && request.operation.demand.kind === 'session_home') {
        if (!await context.isCurrent()) throw new Error('The fixture runner is no longer current');
        return { ok: true as const, result: { kind: 'admitted_facts' as const, facts: {
          kind: 'session_home' as const, homeServerIdentityId: 'srv_admitted_home', serverHttpBaseUrl: origin } } };
      }
      const serviceOperation = RunnerDaemonPluginServiceOperationV1Schema.safeParse(request.operation);
      if (serviceOperation.success) {
        const closesPluginServices = serviceOperation.data.kind === 'plugin_services.close_v1';
        const retained = request.context.executionRunSnapshotId && !closesPluginServices
          ? snapshots.read(request.context.executionRunSnapshotId, context) : null;
        if ((!closesPluginServices && !retained?.projection.agent) || !await context.isCurrent()) throw new Error('Missing retained Run snapshot');
        const serviceRequest = { ...context, operation: serviceOperation.data,
          retainedAgent: retained?.projection.agent?.binding ?? context.retainedAgent, runnerRetainedAgent: context.retainedAgent,
          executionRunSnapshotId: request.context.executionRunSnapshotId };
        // The daemon answers a refused service call with the service's own error.
        try { return { ok: true as const, result: await services.dispatch(serviceRequest) }; }
        catch (error) { return { ok: false as const, error: projectRunnerDaemonPluginServicesFailure(error, 'dispatch') }; }
      }
      if (request.operation.kind === 'agent_start.policy.read') {
        const { accountSettingsParse } = await import('@happier-dev/protocol');
        const { projectRequesterAgentStartPolicyV1 } = await import('@/daemon/sessionEncryption/requesterAgentStartPolicy');
        return { ok: true as const, result: { kind: 'agent_start.policy' as const, policy: {
          ...projectRequesterAgentStartPolicyV1(accountSettingsParse(options?.accountSettings ?? {})), machineDriveReach: { kind: 'own_machine' as const } } } };
      }
      if (request.operation.kind === 'voice.authority.snapshot') return { ok: true as const, result: { kind: 'voice.authority.snapshot' as const,
        agentSourceCustody: context.retainedAgent.sourceCustody, providers: [] } };
      throw new Error(`Unexpected runner operation: ${request.operation.kind}`);
    } },
    stopSession: async () => ({ status: 'not_found' as const }),
    spawnSession: async () => { throw new Error('Unexpected child spawn'); },
    requestShutdown: () => undefined, onHappySessionWebhook: () => undefined,
    ...(options?.readBroughtAgents ? { readBroughtAgentsForExecutionRun: options.readBroughtAgents } : {}),
    // The real home preparation; the fixture stands in only for the daemon's identity lookup.
    materializeConnectedServicesForExecutionRun: async input => {
      if (!input.requesterHome && !options?.connectedAccounts) return { ok: false, errorCode: CONNECTED_SERVICE_RUN_MATERIALIZATION_ERROR_CODES.unavailable };
      const { createExecutionRunRequesterHomePreparer } = await import('@/daemon/connectedServices/runs/requesterHome');
      const accounts = input.requesterHome ? null : options!.connectedAccounts!(input);
      if (accounts && 'refused' in accounts && typeof accounts.refused === 'object') return accounts.refused;
      const home = accounts ? { env: accounts as Readonly<Record<string, string>>, targetMaterializedRoot: null } : await createExecutionRunRequesterHomePreparer({ activeServerDir: configuration.activeServerDir,
        readIsolation: () => options?.machineRunAgentIsolation?.(attribution).read(),
        resolveBaseDir: async () => join(directory, 'requester-homes') })({ runKey: input.runId, agentId: input.agentId as CatalogAgentId,
        parentSessionId: null, sessionDirectory: input.cwd });
      const connectedServicesBindings = options?.connectedAccounts ? input.connectedServices : { v: 2 as const, bindingsByServiceId: {} };
      return { ok: true, activationId: input.activationId, env: home?.env ?? {}, connectedServicesBindings, registration: {
        v: 1, activationId: input.activationId, runKey: input.runId, agentId: input.agentId, materializationKey: input.runId,
        connectedServicesBindings, connectedServiceSelectionsEnv: {}, sessionDirectory: input.cwd,
        materializedRoot: home?.targetMaterializedRoot ?? null } };
    },
    ...(options?.connectedAccountsCurrent ? { checkConnectedServicesGenerationForExecutionRun: async ({ runId }) =>
      ({ ok: true as const, current: options.connectedAccountsCurrent!(runId) }) } : {}),
    releaseConnectedServicesForExecutionRun: async () => ({ ok: true, released: true }),
    verifyRunMaterializeToken: provided => isValidConnectedServiceRunMaterializeToken(provided, controlToken),
    pluginChangeService: pluginChanges,
  });
  const observeDaemon = (daemon: FastifyInstance) => {
    // Observe only the real daemon HTTP response contract. No request values,
    // response content, credentials, or native arguments enter this diagnostic.
    daemon.addHook('onSend', async (request, reply, payload) => {
      if (request.url !== AGENT_RUNTIME_DAEMON_SERVICES_PATH) return payload;
      const issued = AgentRuntimeDaemonServiceRequestV1Schema.safeParse(request.body);
      if (!issued.success) return payload;
      let candidate: unknown;
      try { candidate = JSON.parse(typeof payload === 'string' ? payload : Buffer.isBuffer(payload) ? payload.toString('utf8') : 'null'); }
      catch { candidate = null; }
      const response = AgentRuntimeDaemonServiceResponseV1Schema.safeParse(candidate);
      const dispatchFailure = daemonDispatchFailures.get(issued.data.operation.kind);
      daemonObservations.push({ operation: issued.data.operation.kind, status: reply.statusCode,
        ...(response.success ? response.data.ok ? {} : { errorCode: response.data.error.code }
          : { schemaIssuePaths: [...response.error.issues.map(issue => issue.path.join('.')),
            ...(dispatchFailure?.schemaIssuePaths.map(path => `dispatch.${path}`) ?? [])] }),
        ...(dispatchFailure?.errorCode ? { errorCode: dispatchFailure.errorCode } : {}),
      });
      return payload;
    });
  };
  const startDaemon = async () => {
    const next = createDaemon();
    observeDaemon(next);
    await next.listen({ host: '127.0.0.1', port: 0 });
    const address = next.server.address();
    if (!address || typeof address === 'string') throw new Error('Missing test daemon TCP address');
    writeDaemonState({ pid: process.pid, httpPort: address.port, startedAt: Date.now(),
      startedWithCliVersion: '0.0.0-test', controlToken });
    daemon = next;
    return address.port;
  };
  const daemonPort = await startDaemon();
  let credentials: import('@/persistence').StoredCredentials = { token, encryption: null };
  if (source === 'protected child') {
    const custody = await createRequesterSessionCredentialCustody({ happyHomeDir: directory, sessionId: 'admitted-session', attribution, credentials,
      ...(options?.computerOwnerAccountId ? { homeServerIdentityId: 'srv_admitted_home',
        machineAdmission: { custodianAccountId: options.computerOwnerAccountId, role: 'use' as const, encryptionMode: 'plain' as const } } : {}) });
    vi.stubEnv(REQUESTER_SESSION_ID_ENV, 'admitted-session');
    vi.stubEnv(REQUESTER_SESSION_CREDENTIAL_FILE_ENV, custody.path);
    const child = await readRequesterSessionCredentialsForChild(custody.path);
    if (!child) throw new Error('Missing exact protected child custody');
    credentials = child;
  } else {
    await writeCredentialsTokenOnly({ token });
    if (source === 'ordinary accepted marker') {
      const identity = await processIdentity.readProcessIdentityByPid(process.pid);
      if (identity?.processStartTimeMs === undefined) throw new Error('Missing actual child process generation');
      await writeSessionMarker({ trackingKey: legacyPidSessionTrackingKey(process.pid), pid: process.pid, happySessionId: 'admitted-session',
        createdAt: Date.now(), updatedAt: Date.now(), startedBy: 'daemon', requesterWorkAttributionV1: attribution,
        processStartTimeMs: identity.processStartTimeMs, processCommandHash: hashProcessCommand(identity.command) });
    }
  }
  const storedCredentials = await readStoredCredentials();
  expect(storedCredentials?.token).toBe(token);
  if (options?.parentRuntime) {
    if (!storedCredentials) throw new Error('Missing stored parent Account credentials');
    credentials = storedCredentials;
  }
  // Ordinary Session startup establishes its current Account before registering
  // Run handlers. Complete that real HTTP bootstrap rather than leaving a fast
  // refresh in flight across this fixture's Account/Home teardown.
  const accountBootstrap = await bootstrapAccountSettingsContext({ credentials, mode: 'blocking', refresh: 'force' });
  if (!accountBootstrap.scopeKey) throw new Error('Missing authenticated fixture Account settings scope');
  const accountLifetime = getActiveAccountSettingsSnapshotLifetimeToken();
  // This direct host fixture skips ordinary Session/daemon startup demand.
  // Observe executable catalog rows through the real captured Account owners
  // before passing that same admitted snapshot to the detached registrar.
  const [acpCatalog, mcpCatalog] = await Promise.all([
    refreshActiveAcpCatalog({ credentials }),
    prepareActiveMcpServerCatalog({ credentials, scopeKey: accountBootstrap.scopeKey, lifetimeToken: accountLifetime }),
  ]);
  expect(acpCatalog, `Observed ACP catalog: ${JSON.stringify(acpCatalog)}`).toMatchObject({ status: 'ready' });
  expect(mcpCatalog, `Observed MCP catalog: ${JSON.stringify(mcpCatalog)}`).toMatchObject({ status: 'ready' });
  if (options?.prepareAccountRoleOverrides) {
    expect(await prepareActiveAccountRoleOverrides({ credentials, scopeKey: accountBootstrap.scopeKey,
      lifetimeToken: accountLifetime })).toMatchObject({ status: 'ready' });
  }
  const accountSettings = getActiveAccountSettingsSnapshot();
  if (!accountSettings || accountSettings.scopeKey !== accountBootstrap.scopeKey
    || getActiveAccountSettingsSnapshotLifetimeToken() !== accountLifetime) {
    throw new Error('Fixture Account retired during executable catalog admission');
  }
  const admitAgent = (plugin: ReturnType<typeof createTestAgentPlugin>, replaceExisting = false) => createAuthoredAdmittedPluginRuntimeFixture({
    happyHomeDir: directory,
    controller: pluginReloadController,
    runtimeOptions: {
      ...(options?.runtimePluginIds ? { pluginIds: [plugin.manifest.id, ...options.runtimePluginIds] } : {}),
      ...(options?.machineRunAgentIsolation ? { agentIsolation: options.machineRunAgentIsolation(attribution) } : {}),
    },
    plugins: [{
      manifest: plugin.manifest,
      replaceExisting,
      files: {
        ...(plugin.manifest.contributes?.executionRunProfiles?.length ? { 'resources/memory.md': 'Contributed memory policy' } : {}),
        'agent-runtime.mjs': `let openSession, openRun;
          export function configureUnitOpen(session, run) { openSession = session; openRun = run; }
          export function createRuntime() { return { sessions: {
            open(request, context) { return 'runId' in request ? openRun(request, context) : openSession(request, context); }
          } }; }`,
        'daemon.mjs': `import * as leaf from './agent-runtime.mjs'; let onDispose;
          export function activate(api) {
            api.agents.register('agent', leaf.createRuntime, {
              sessionRunnerFactory: { module: './agent-runtime.mjs', export: 'createRuntime', runtimeApiVersion: 1 },
              ${agentNativeHome ? `connectedAccountLaunch: ${JSON.stringify(agentNativeHomeLaunch)},` : ''}
            });
            return () => onDispose();
          }
          export function createActivationUnitModule(openSession, openRun, dispose) { onDispose = dispose;
            leaf.configureUnitOpen(openSession, openRun); return { activate }; }`,
      },
      // Same actual file-module callback boundary as targetAgents.testkit.ts.
      // The committed module authors registration; only its external SDK leaf is
      // supplied by the test. This does not certify callback byte behavior.
      instantiateCommittedModule(module) {
        const factory = module.createActivationUnitModule;
        if (typeof factory !== 'function') throw new Error('Missing authored SDK fixture boundary');
        const instantiated: unknown = factory((request: AgentSessionOpenRequest, context: AgentSessionRuntimeContext) => nativeOpen(request, context),
          (request: AgentExecutionRunOpenRequest, context: AgentExecutionRunRuntimeContextV1) => nativeConversationOpen(request, context),
          () => { activationDisposals.push(plugin.manifest.id); });
        if (!instantiated || typeof instantiated !== 'object' || !('activate' in instantiated)) {
          throw new Error('Missing authored Agent activation');
        }
        return instantiated as PluginDaemonModuleNamespace;
      },
    }],
  });
  const admittedFixture = await admitAgent(agentPlugin);
  admittedRuntimeFixture = admittedFixture;
  const backendId = readAgentRoutingIdForContributionIdentity(
    indexAgentRoutingIdsByContributionIdentity(admittedFixture.registry.contributes.agents), agentIdentity);
  if (!backendId) throw new Error('Missing admitted Agent routing identity');
  const descriptor = await resolveRunnerAgentSessionDescriptorForLease({
    target: readBackendTargetRefV2({ kind: 'backend', backendId }), lease: admittedFixture.lease });
  const binding = descriptor && admittedFixture.registry.agentRuntimesByAgentId.get(descriptor.agentId)?.sessionRunnerFactoryBinding;
  if (!binding) throw new Error('Missing admitted Session runner factory');
  const runner = { pid: process.pid, processStartTimeMs: actualIdentity.processStartTimeMs,
    processCommandHash: hashProcessCommand(command), snapshotIdentity: 'snapshot:requester-attribution' };
  const path = await createAgentRuntimeDaemonServiceAuthorityPath(configuration);
  const published = await publishAgentRuntimeDaemonServiceAuthority({ ...configuration, path,
    sessionId: 'admitted-session', runner, retainedAgent: binding, httpPort: daemonPort });
  tracked.push({ trackingKey: legacyPidSessionTrackingKey(runner.pid), startedBy: 'daemon', happySessionId: 'admitted-session', ...runner,
    agentRuntimeDaemonServiceAuthorityFilePath: path, agentRuntimeDaemonServiceCapabilityHash: published.capabilityDigest,
    runnerAgentSourceCustodyV1: binding.sourceCustody,
    runnerAgentInvocationContext: { cwd: options?.sessionDirectory ?? directory, environment: {}, providerBindingActive: false } });
  vi.stubEnv(HAPPIER_AGENT_RUNTIME_DAEMON_SERVICE_AUTHORITY_FILE_ENV_KEY, path);
  if (source === 'ordinary accepted marker') {
    expect(await updateSessionMarkerAgentRuntimeDaemonServiceAuthorityPath({ trackingKey: legacyPidSessionTrackingKey(process.pid), pid: process.pid,
      sessionId: 'admitted-session', processCommandHash: hashProcessCommand(command),
      processStartTimeMs: actualIdentity.processStartTimeMs, authorityFilePath: path })).toBe(true);
  }
  let resolveNativeOpened!: () => void;
  let rejectNativeStartup!: (error: Error) => void;
  const nativeStartup = new Promise<void>((resolve, reject) => {
    resolveNativeOpened = resolve;
    rejectNativeStartup = reject;
  });
  void nativeStartup.catch(() => undefined);
  let emit: ((event: AgentSessionRuntimeEvent) => void) | undefined;
  nativeOpen.mockImplementation(async (opened) => {
    resolveNativeOpened();
    return {
      watch(next) { emit = next; next({ kind: 'provider-session-id', providerSessionId: 'native-session', sequence: 1, sessionId: opened.sessionId, emittedAtMs: 1 }); return { dispose() {} }; },
      async send(request) {
        emit?.({ kind: 'input-accepted', sessionId: opened.sessionId, sequence: 2, emittedAtMs: 2,
          inputIds: request.inputIds, delivery: request.delivery });
        emit?.({ kind: 'turn-start', sessionId: opened.sessionId, sequence: 3, emittedAtMs: 3,
          turnId: request.delivery.turnId, startedBy: 'host' });
        return { status: 'admitted' as const };
      },
      async cancel(request) {
        emit?.({ kind: 'turn-cancelled', sessionId: opened.sessionId, sequence: 4, emittedAtMs: 4,
          turnId: request.turnId, cause: request.reason });
        return { status: 'requested' as const, turnId: request.turnId };
      },
      async dispose() {},
    };
  });
  nativeConversationOpen.mockImplementation(async request => {
    if (request.kind === 'fork') throw new Error('The fixture does not declare detached fork support');
    // A detached Run opens a scope-neutral native conversation, never the
    // Session factory with a fabricated Session id. Keep the SDK's real Run
    // replay, admission, cancellation and terminal projection underneath it.
    let emitConversation: ((event: AgentExecutionRunConversationEventV1) => void) | undefined;
    const conversation: AgentExecutionRunConversationRuntimeV1 = {
        watch(listener) { emitConversation = listener; return { dispose() {} }; },
        async send(input) {
          emitConversation?.({ kind: 'input-accepted', inputIds: input.inputIds, delivery: input.delivery });
          emitConversation?.({ kind: 'turn-start', turnId: input.delivery.turnId, startedBy: 'host' });
          return { status: 'admitted' as const };
        },
        async cancel(input) {
          emitConversation?.({ kind: 'turn-cancelled', turnId: input.turnId, cause: input.reason });
          return { status: 'requested' as const, turnId: input.turnId };
        },
        async dispose() {},
      };
    resolveNativeOpened();
    return conversation;
  });
  const parentProcessIdentity = skillsScenario || options?.parentRuntime ? await processIdentity.readProcessIdentityByPid(process.pid) : null;
  if ((skillsScenario || options?.parentRuntime) && parentProcessIdentity?.processStartTimeMs === undefined) {
    throw new Error('Missing actual parent process generation for Session-owned Run');
  }
  const defaultParentMetadata = skillsScenario || options?.parentRuntime ? createSessionMetadata({
    flavor: 'claude', machineId: attribution.machineId, directory, startedBy: 'daemon',
    hostProcessStartTimeMs: parentProcessIdentity?.processStartTimeMs,
    launchControlMetadata: captureSessionLaunchControlMetadata({ processEnvironment: {} }),
    augmentMetadata: metadata => ({ ...metadata, homeDir: directory }),
  }).metadata : { path: directory, host: 'host', homeDir: directory, happyHomeDir: directory, happyLibDir: directory,
    happyToolsDir: directory, flavor: 'claude', machineId: 'metadata-decoy-machine' };
  const parentMetadata = { ...defaultParentMetadata, ...options?.parentMetadata };
  const parentTurn = options?.busyParentTurn ? {
    latestTurnId: options.busyParentTurn.id, latestTurnStatus: 'in_progress' as const, latestTurnStatusObservedAt: Date.now(),
  } : {};
  const initialParentSession = { ...createPlainSessionFixture({ id: 'admitted-session',
    ...(options?.parentAgentState ? { agentState: options.parentAgentState } : {}),
    metadata: options?.parentCapabilitySelection
      ? writeSessionCapabilitySelectionToMetadataV1(parentMetadata, options.parentCapabilitySelection, { sessionActive: false })
      : parentMetadata,
  }), ...parentTurn };
  const parentTuple = options?.parentRuntime || options?.replayTranscript ? buildSessionMetadataEnvelopeFields({ writePolicy: admitAccountWritePolicy({ mode: 'plain', accountScopedWriteV2At: null }), credentials,
    accountEncryptionMode: 'plain', metadata: initialParentSession.metadata,
    agentState: initialParentSession.agentState, storedContentMode: 'plain' }) : null;
  if (parentTuple) parentSessionRow = createSessionRecordFixture({ id: initialParentSession.id,
    ...(options?.replayTranscript ? { seq: options.replayTranscript.rows.reduce((head, row) => Math.max(head, row.seq), 0) } : {}),
    metadataLayoutVersion: 1, metadata: parentTuple.sharedMetadata.ciphertext,
    metadataVersion: initialParentSession.metadataVersion, ownerMetadata: parentTuple.ownerMetadata,
    agentState: parentTuple.agentState, agentStateVersion: initialParentSession.agentStateVersion,
    encryptionMode: 'plain', share: null, ...(options?.parentActive ? { active: true } : {}), ...parentTurn });
  const session = createTestApiSessionClient(ApiSessionClient, token,
    parentTuple ? { ...initialParentSession, metadataLayoutVersion: 1,
      ownerMetadata: parentTuple.ownerMetadataValue, ownerMetadataEnvelope: parentTuple.ownerMetadata } : initialParentSession,
    { localMachineId: attribution.machineId,
    // A Run's own first message goes through this computer's daemon, which hands it to the same Home queue.
    machineAdmissionTransport: async request => {
      if (request.v !== 2) return { status: 'rejected', code: 'session_input_target_unavailable' };
      pendingHome.admit(request.recipient.runId, request);
      return { status: 'accepted', localId: request.localId };
    },
    initialRegisteredSessionStateFieldMutations: [createInitialHostRuntimeActivityMutation({
      sessionId: 'admitted-session', agentRuntimeApplicability: 'not_applicable' })],
    metadataAuthority: { kind: 'owner', credentials, readCurrentCredentials: async () => credentials } });
  let parentPermissionHandler: import('@/agent/acp/permissions/acpPermissionHandler').AcpPermissionHandler | undefined;
  let sessionOpenAccountOperation: ReturnType<typeof createInvocationSavedSecretOperationContextV1> | undefined;
  // The Session host publishes this reader with its runtime controls. Its Runs
  // read their Account, and the person they run for, through it.
  const resolveSessionAccountSettingsSnapshot = Object.assign(async () => accountSettings, {
    readOperationContext: () => sessionOpenAccountOperation ??= createInvocationSavedSecretOperationContextV1({ credentials,
      snapshot: accountSettings, serverHttpBaseUrl: origin, isCurrent: async () => true }),
    readAgentExecutionContext: async () => {
      const identity = selectHostRequesterExecutionIdentity({ hostHomeServerIdentityId: 'srv_admitted_home',
        hostAccountAgent: { accountId, custodianAccountId: accountId, machineId: attribution.machineId, installationId } });
      if (identity.kind !== 'isolated') throw new Error('Missing fixture Session Agent identity');
      return { requesterIdentity: { kind: 'isolated' as const, requester: identity.requester,
        separationRequired: identity.separationRequired }, isolationEnabled: false };
    },
  });
  if (session && !options?.parentRuntime) {
    // Ordinary host startup installs this real permission owner before child
    // admission. Explicit child selections need no fabricated parent model.
    const permissionHandler = createProviderEnforcedPermissionHandler({ session,
      logPrefix: '[admitted-session-test]', getAccountSettings: () => accountSettings.settings,
      // This Session has no Role, so none holds its Runs back from writing.
      getWorkspaceWrites: () => undefined });
    permissionHandler.setPermissionMode(options?.parentPermissionMode ?? 'read-only');
    parentPermissionHandler = permissionHandler;
    session.setSessionRuntimeControls({ readPermissionHandler: () => permissionHandler,
      ...(options?.resume ? { readAppliedChildSelection: async () => ({ status: 'applied' as const,
        backendTarget: { kind: 'agent' as const, identity: agentIdentity }, modelId: null, ...options.parentModel, connectedServices: options.parentConnectedServices ?? null }) } : {}),
      resolveAccountSettingsSnapshot: resolveSessionAccountSettingsSnapshot });
  }
  const rpc = session.rpcHandlerManager;
  const inventory = createManagedActivityInventory({ producers: [createExecutionRunLiveWorkProducer()] });
  let runId: string | undefined;
  let stopObservingRun: (() => void) | undefined;
  let stopParentRuntime: (() => Promise<void>) | undefined;
  let phase = 'admission';
  let completed = false;
  let bridge: ExecutionRunHostBridge | undefined;
  const withProviderLaunch = (resolve: ReturnType<typeof createRunnerExecutionRunSnapshotResolver>): typeof resolve =>
    options?.providerLaunch ? async (...args) => ({ ...await resolve(...args), providerLaunch: options.providerLaunch }) : resolve;
  const createDirectBridge = () => options?.directOwner && session && parentPermissionHandler ? new ExecutionRunHostBridge({
    onPublicStateUpdated: options.observePublicRunState,
    ...(options.observeLiveTranscript ? { streamedTranscriptSession: {
      sendAgentMessageEphemeral: (provider, body, opts) => {
        options.observeLiveTranscript?.(body);
        return session.sendAgentMessageEphemeral(provider, body, opts);
      },
      getEphemeralStreamConnectionEpoch: () => session.getEphemeralStreamConnectionEpoch(),
      enqueueAgentMessageCommitted: session.enqueueAgentMessageCommitted.bind(session),
    } } : {}),
    ...(options.reviewComments ? { reviewComments: options.reviewComments } : {}),
    getPermissionRequestStore: () => session.getAgentStateRequestStore(),
    parentProvider: readAgentRoutingIdForContributionIdentity(indexAgentRoutingIdsByContributionIdentity(
      admittedFixture.registry.contributes.agents), agentIdentity)!,
    cwd: directory, machineId: attribution.machineId,
    ...(options.machineMetadata ? { readMachineMetadataSnapshot: () => ({ status: 'ready' as const,
      metadata: { ...options.machineMetadata }, metadataVersion: 1 }) } : {}),
    resolveExecutionRunProfileCatalog: options.machineRunOwner
      ? () => acquireExecutionRunRuntimeSnapshot({ sessionId: null, machineId: attribution.machineId })
      : withProviderLaunch(createRunnerExecutionRunSnapshotResolver({ sessionId: session.sessionId, machineId: attribution.machineId })),
    resolveAccountSettings: options.openAccountSettings ?? (() => accountSettings.rawSettings ?? null),
    resolveRunReportPolicy: createSessionRunReportPolicyReader({ serverId: attribution.serverId, serverHttpBaseUrl: origin,
      accountId, readCredentials: async () => credentials, isCurrent: () => true }),
    // A Session's Run host reads its own Account through the Session-open
    // operation (runHostSessionRuntime) and knows that Account's id.
    runtimeAccountId: accountId,
    resolveAccountSettingsSnapshot: resolveSessionAccountSettingsSnapshot,
    // This authored fixture has no prompt-library or Project entries. Bind
    // the real Voice owner to its genuine parent and Account credentials.
    resolveVoicePromptPreparation: async args => await resolveCliVoicePromptPreparation({ ...args, credentials,
      serverId: attribution.serverId, sessionMetadata: parentMetadata, machineId: attribution.machineId,
      directory, accountEntries: [], profileEntries: [], projectEntries: [] }),
    sessionInteractionHost: { session, machineId: attribution.machineId, permissionHandler: parentPermissionHandler,
      readOwnerAccountCredentials: async () => credentials,
      ...(options.parentModel ? { readAppliedChildSelection: () => ({ status: 'applied' as const,
        backendTarget: { kind: 'agent' as const, identity: agentIdentity }, modelId: null, ...options.parentModel,
        connectedServices: options.parentConnectedServices ?? null }) } : options.fork ? { readAppliedChildSelection: () => {
        const agentId = readAgentRoutingIdForContributionIdentity(indexAgentRoutingIdsByContributionIdentity(
          admittedFixture.registry.contributes.agents), agentIdentity);
        if (!agentId) throw new Error('Missing applied fixture Agent identity');
        return { status: 'applied' as const, backendTarget: { kind: 'builtInAgent' as const, agentId },
          modelId: 'parent-applied-model', connectedServices: options.parentConnectedServices ?? null };
      } } : {}) },
    sendAcp: createCommittedExecutionRunTranscriptPublisher({
      enqueueAgentMessageCommitted: (...args) => session.enqueueAgentMessageCommitted(...args),
      readParentToolNormalizationSource: () => null,
    }),
  }) : undefined;
  onTestFinished(async () => {
    if (completed) return;
    let nativeRun: unknown = null;
    try {
      if (runId) {
        const raw = await rpc.invokeLocal(SESSION_RPC_METHODS.EXECUTION_RUN_GET,
          { runId }, { verifiedPeerAuthority: 'present_user' });
        const parsed = ExecutionRunGetResponseSchema.safeParse(raw);
        nativeRun = parsed.success ? { runId: parsed.data.run.runId, status: parsed.data.run.status,
          error: parsed.data.run.error, inputTurns: parsed.data.run.inputTurns } : JSON.stringify(raw);
      }
    } catch (error) { nativeRun = { readFailure: error instanceof Error ? error.message : JSON.stringify(error) }; }
    let parentStartup: readonly string[] = [];
    if (options?.parentRuntime) {
      logger.flushSync();
      const ownLog = await readFile(logger.logFilePath, 'utf8').catch(() => '');
      parentStartup = ownLog.split('\n').filter(line => line.includes('[MCP parent fixture] Startup'));
    }
    console.error('Actual requester Run fixture failure phase', JSON.stringify({ source, phase, nativeRun,
      ...(options?.parentRuntime ? { homeBoundary: [...homeBoundary], unansweredHomeEvents: [...unansweredHomeEvents], parentStartup } : {}),
      nativeOpenCount: nativeOpen.mock.calls.length }));
  });
  try {
    if (options?.parentRuntime) {
      if (!session) throw new Error('Ordinary parent startup requires a real Session');
      phase = 'parent_startup';
      await options.beforeHostStart?.({ directory, agentIdentity, nativeOpen, leaveMessage(leftRunId, text) {
        leftRunIds.add(leftRunId);
        pendingHome.enqueue(leftRunId, { v: 1, localId: text, targetMachineId: attribution.machineId,
          requestedAction: { v: 1, kind: 'enqueue' }, content: { t: 'plain', v: { role: 'user', content: { type: 'text', text },
            meta: withSessionInputRequestV1({}, { v: 1, producer: 'happierApp', caller: { kind: 'host' }, permission: {} }) } } });
      } });
      expect(configuration.apiServerUrl).toBe(origin);
      expect(session.getServerBinding().serverUrl).toBe(origin);
      const [{ ApiClient }, { startMcpRequesterParent }] = await Promise.all([
        import('@/api/api'), import('@/agent/runtime/session/loop/runHostSessionRuntime.mcpRequester.composed.testkit'),
      ]);
      const parent = await startMcpRequesterParent({ credentials, session,
        api: await ApiClient.create(credentials), machineId: attribution.machineId,
        snapshot: accountSettings, pluginRuntimeRegistryLease: admittedFixture.lease,
        // A guest's Session process asks this computer's daemon which Home it belongs to.
        ...(options.computerOwnerAccountId ? { daemonTurnContributionsBridge: {
          readAdmittedFacts: async (demand, signal) => {
            const { dispatchCurrentAgentRuntimeDaemonServiceRequest } = await import('@/agent/runtime/session/process/agentRuntimeDaemonServiceAuthorityClient');
            const answer = await dispatchCurrentAgentRuntimeDaemonServiceRequest({ timeoutMs: null, signal,
              authority: { ...configuration, path, sessionId: session.sessionId, runner, retainedAgent: binding },
              createRequest: capability => ({ v: 1, context: { token: capability, sessionId: session.sessionId },
                operation: { kind: 'admitted_facts.read', demand } }) });
            if (!answer.ok || answer.result.kind !== 'admitted_facts') throw new Error(JSON.stringify(answer));
            return answer.result.facts;
          },
          resolvePrompt: async () => ({ kind: 'prompt', promptAssetBlocks: [], toolPromptContributions: [] }),
          resolveAgentComposition: async () => ({ kind: 'composition', managedPluginIds: [], selectedTools: [], selectedToolBindings: [],
            promptAssetBlocks: [], toolPromptContributions: [], additionalInstructions: [] }),
          resolveComposerReference: async () => { throw new Error('Unexpected composer reference'); },
          resolveComposerAttachment: async () => { throw new Error('Unexpected composer attachment'); },
          afterComposerAttachmentMessageAccepted: async () => undefined,
          transformAgentContext: async ({ payload }) => payload,
          transformSessionInput: async ({ payload }) => payload,
          transformAgentRequest: async ({ payload }) => payload,
        } } : {}) });
      stopParentRuntime = parent.stop;
      // Bind the incumbent owner after startup has installed its request store
      // and response RPC; an earlier handler would publish into a retired store.
      parentPermissionHandler = parent.readControls()?.readPermissionHandler?.() ?? undefined;
      if (!parentPermissionHandler) throw new Error('Missing started parent permission owner');
    }
    bridge = createDirectBridge();
    if (options) {
      if (!session) throw new Error('The composed Session Run fixture requires a real Session');
      await options.run({ credentials, serverHttpBaseUrl: origin, requesterWorkAttributionV1: attribution, rpc, session, trackedSessions: tracked, directory, agentIdentity, nativeOpen, nativeDetachedOpen: nativeConversationOpen, daemonObservations, bridge, lifecycleEvents, activationDisposals,
        readHomeBoundary: () => [...homeBoundary].map(([operation, count]) => ({ operation, count })),
        loseHome(when) {
          homeAway = when ?? true;
          if (!when) socketHome?.disconnectSockets(true);
          return () => { homeAway = false; };
        },
        refuseSignIn() {
          signInRefused = true;
          socketHome?.disconnectSockets(true);
        },
        get admittedRuntime() { return admittedRuntimeFixture!; },
        async restartDaemon() {
          // The old daemon's process is gone, and with it every answer somebody still waited for.
          daemon?.server.closeAllConnections();
          await daemon?.close();
          const httpPort = await startDaemon();
          const replacement = await publishAgentRuntimeDaemonServiceAuthority({ ...configuration, path,
            sessionId: session.sessionId, runner, retainedAgent: binding, httpPort });
          tracked[0]!.agentRuntimeDaemonServiceCapabilityHash = replacement.capabilityDigest;
        },
        async replaceAgent(selection) {
          const previous = admittedRuntimeFixture;
          admittedRuntimeFixture = await admitAgent(createTestAgentPlugin(skillsScenario, { ...options, ...selection }), true);
          await previous?.dispose();
        },
        async start(input = {}) {
          phase = 'registry_start';
          if (bridge) {
            const agentId = readAgentRoutingIdForContributionIdentity(indexAgentRoutingIdsByContributionIdentity(
              admittedFixture.registry.contributes.agents), agentIdentity);
            if (!agentId) throw new Error('Missing admitted direct-owner Agent identity');
            const started = await bridge.start({ sessionId: session.sessionId, intent: 'delegate',
              backendTarget: { kind: 'builtInAgent', agentId }, instructions: 'Inspect.', permissionMode: 'read_only',
              retentionPolicy: 'ephemeral', runClass: 'bounded', ioMode: 'request_response', modelSelection: null,
              connectedServices: null, promptCredentials: credentials,
              accountSettings: accountSettings.rawSettings ?? undefined, ...input });
            runId = started.runId;
            return started;
          }
          const raw = await rpc.invokeLocal(SESSION_RPC_METHODS.EXECUTION_RUN_START, {
            sessionId: session.sessionId, intent: 'delegate', backendTarget: { kind: 'agent', identity: agentIdentity },
            instructions: 'Inspect.', permissionMode: 'read_only', retentionPolicy: 'ephemeral',
            runClass: 'bounded', ioMode: 'request_response', modelSelection: null, connectedServices: null,
            ...input,
          }, { verifiedPeerAuthority: 'present_user' });
          expect(raw, `Actual public Run admission: ${JSON.stringify(raw)}`).toMatchObject({ runId: expect.any(String) });
          const started = ExecutionRunStartResponseSchema.parse(raw);
          runId = started.runId;
          phase = 'registry_started';
          return started;
        },
      });
      return;
    }
    const raw = await rpc.invokeLocal(SESSION_RPC_METHODS.EXECUTION_RUN_START, {
      sessionId: 'admitted-session', intent: 'delegate', backendTarget: { kind: 'agent', identity: agentIdentity },
      ...(skillsScenario ? { cwd: runDirectory } : {}),
      instructions: 'Inspect.', permissionMode: 'read_only', retentionPolicy: 'ephemeral', runClass: 'bounded', ioMode: 'request_response',
      modelSelection: null, connectedServices: null,
      requesterWorkAttributionV1: { ...attribution, accountId: 'alice', machineId: 'authored-decoy-machine' },
    }, { verifiedPeerAuthority: 'present_user' });
    expect(raw, `Actual Session Run admission: ${JSON.stringify(raw)}`).toMatchObject({
      runId: expect.any(String), callId: expect.any(String), sidechainId: expect.any(String),
    });
    const started = ExecutionRunStartResponseSchema.parse(raw);
    runId = started.runId;
    // The local Session observer sees real host updates even while Socket.IO
    // is disconnected. Read the public Run owner on those edges, including its
    // immediate snapshot, so failed provisioning cannot hide behind a wire gate.
    stopObservingRun = session!.subscribeExecutionRunActivitySnapshots(() => {
      void rpc.invokeLocal(SESSION_RPC_METHODS.EXECUTION_RUN_GET,
        { runId: started.runId }, { verifiedPeerAuthority: 'present_user' }).then(rawRun => {
        const observed = ExecutionRunGetResponseSchema.parse(rawRun);
        if (observed.run.status !== 'running') {
          rejectNativeStartup(new Error(`Actual native Run startup: ${JSON.stringify(observed)}`));
        }
      }).catch(rejectNativeStartup);
    });
    phase = 'native_startup';
    await nativeStartup;
    if (skillsScenario) {
      const opened = nativeOpen.mock.calls[0]?.[0];
      expect(opened?.cwd).toBe(runDirectory);
      expect(opened?.skills?.pluginRoot).toBe(join(directory, 'skills', 'sessions', 'admitted-session', 'runs', runId!));
      expect(opened?.skills?.items).toEqual([expect.objectContaining({ skillId: 'skill-child', name: 'child' })]);
      expect(await readFile(join(opened!.skills!.skillsRoot, 'child', 'references', 'note.md'), 'utf8')).toBe('child supporting file');
    }
    stopObservingRun?.(); stopObservingRun = undefined;
    phase = 'inventory_observation';
    const observed = await vi.waitFor(async () => {
      expect(runId).toEqual(expect.any(String));
      const publicState = ExecutionRunGetResponseSchema.parse(await rpc.invokeLocal(
        SESSION_RPC_METHODS.EXECUTION_RUN_GET, { runId }, { verifiedPeerAuthority: 'present_user' }));
      expect(publicState.run.status).toBe('running');
      const snapshot = await inventory.read();
      expect(snapshot.coverage).toBe('complete');
      return snapshot;
    });
    phase = 'attribution_assertion';
    expect(observed).toEqual({ coverage: 'complete', items: [
      { category: 'execution_run', ownerRef: runId,
        attribution: source === 'legacy metadata only' ? { kind: 'unknown' } : attribution, state: 'active' },
    ] });
    expect(projectMachineWorkSummary({ inventory: observed, target: attribution, custodianAccountId: 'alice',
      requesterIdentities: new Map([['bob', { accountId: 'bob', displayName: 'Bob' }]]) }))
      .toEqual(source === 'legacy metadata only' ? { kind: 'unavailable' }
        : { kind: 'current', requesters: source === 'ordinary accepted marker' ? []
          : [{ accountId: 'bob', displayName: 'Bob', sessions: 0, tasks: 1, terminals: 0 }] });
  } finally {
    stopObservingRun?.();
    try {
      if (runId) {
        phase = 'cleanup_run_stop';
        if (bridge) await bridge.stop(runId);
        else await rpc.invokeLocal(SESSION_RPC_METHODS.EXECUTION_RUN_STOP,
          { runId }, { verifiedPeerAuthority: 'present_user' });
        phase = 'cleanup_run_wait';
        if (bridge) await bridge.waitForTerminal(runId);
        else await rpc.invokeLocal(SESSION_RPC_METHODS.EXECUTION_RUN_WAIT,
          { runId }, { verifiedPeerAuthority: 'present_user' });
      }
    } finally {
      await bridge?.dispose();
      inventory.dispose();
      phase = 'cleanup_session';
      try { await stopParentRuntime?.(); }
      finally { await session?.close(); }
      completed = true;
    }
  }
}
