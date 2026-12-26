import { ExternalActionExecutionAuthorizationV1Schema, accountSettingsParse, ingestPluginManifestV2, sealSavedSecretResourceStoredContentV1, type SessionTurnMutationV1 } from '@happier-dev/protocol';
import { findCurrentSessionModel } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import { normalizeRawMessage, type NormalizedMessage } from '@happier-dev/session-core/raw';
import { vi } from 'vitest';
import { readAccountIdFromToken } from '@/cloud/decodeJwtPayload';
import { createRequesterEncryptionResolver, requesterActionContext,
  type RequesterAccountActionTransportContext } from '@/daemon/sessionEncryption/requesterAccountActionContext';

import { AgentStateRequestStore } from '@/agent/permissions/agentStateRequestStore';
import type { PermissionRespondRpcResult } from '@/agent/permissions/BasePermissionHandler';
import { ServerBoundPermissionRpcHandlerManager } from '@/agent/permissions/testkit/serverBoundPermissionRpcHandlerManager';
import { createProviderEnforcedPermissionHandler } from '@/agent/permissions/providerEnforced/createHandler';
import { readAgentCatalogSnapshot } from '@/agent/catalog/snapshot';
import type { SessionPromptPlanResolver } from '@/agent/prompting/coding/sessionPromptPlan';
import { buildExecutionRunProfileCatalog } from '@/agent/executionRuns/profiles/intentRegistry';
import type { ExecutionRunHostRuntimeMessageHandler } from '@/agent/runtime/bridges/executionRun/executionRunHostRuntime';
import { ExecutionRunHostBridge } from '@/agent/runtime/bridges/executionRun/ExecutionRunHostBridge';
import type { StoredCredentials } from '@/persistence';
import { resolveAccountSettingsScopeKeyForToken } from '@/settings/accountSettings/accountSettingsScopeKey';
import { createInvocationSavedSecretOperationContextV1 } from '@/settings/secrets/savedSecretOperationContext';
import { projectExecutionRunGetResponse } from '@/agent/runtime/bridges/executionRun/publicState';
import { createEmptyBackendExecutionSurfaces, type EngineAdapterResolution, type ResolvedCliEngineRegistry } from '@/agent/runtime/registry/engineRegistryTypes';
import { projectEngineRuntimeContributionFromAgent } from '@/agent/runtime/registry/engineRegistry/contributions';
import { createExternalContributionFixtures, createLease, createNativeAgentRuntimeSessionPlanFixture,
  createSessionHostServiceOwners } from '@/agent/runtime/registry/engineRegistry/nativeAgentSession.composed.testkit';
import { resolveAccountConfiguredAcpLaunch } from '@/agent/runtime/registry/engineRegistry/accountConfiguredAcp';
import { resolveBackendRuntimeCore } from '@/agent/runtime/registry/engineRegistry/runtimeCore';
import { resolveBackendRuntimeOwner } from '@/agent/runtime/registry/engineRegistry/runtimeOwnerResolution';
import { createCurrentSessionTranscriptPort } from '@/api/session/createCurrentSessionTranscriptPort';
import type { McpToolPolicyContext } from '@/mcp/runtime/resolveMcpToolIdentity';
import type { PluginServices } from '@happier-dev/plugin-sdk';
import type { AgentRuntime, AgentSessionSendRequest } from '@happier-dev/plugin-sdk/agents/runtime';
import type { AgentInvocationTurnAdmissionWitness } from '@/plugins/runtime/invocation/services/types';
import type { HostCurrentSessionUiServices } from '@/agent/runtime/state/currentSessionUiTypes';
import type { AgentState, Metadata, UserMessage } from '@/api/types';
import { computeSessionConfigOptionControlsFromOverride, resolveSessionConfigOptionOverridesFromMetadata } from '@happier-dev/agents';
import { createSessionRuntimeModelsPublisher } from '@/agent/runtime/controls/sessionRuntimeModelsPublisher';
import { applySessionConfigOptionOverridesToMetadata } from '@happier-dev/agents/session/state/metadataWriters';
import type { HostSessionRuntimeHookRuntime } from '@/agent/runtime/session/loop/runHostSessionRuntime';
import { readReplaySeedV1FromMetadata } from '@/agent/runtime/replaySeed/replaySeedV1';
import { createSessionProviderInputOutcomeBinding, type HostProviderInputOutcomeEvidence } from '@happier-dev/agent-session-host/providerInputOutcome';
import { createPermissionModeQueueState } from '@/agent/runtime/createPermissionModeQueueState';
import { resolveAgentNativeHomeLaunchEnvironment } from '@/agent/runtime/resolveAgentNativeHomeLaunchEnvironment';
import { cleanupBackendRunResources } from '@/agent/runtime/cleanupBackendRunResources';
import { registerRunnerTerminationHandlers } from '@/agent/runtime/lifecycle/runnerTerminationHandlers';
import { runSessionLoopLifecycle } from '@/agent/runtime/session/loop/lifecycle';
import { createLifecycleParams } from '@/agent/runtime/session/loop/lifecycle.testkit';
import { getResolvedContributionRegistry } from '@/plugins/projection/registry/builtIn/snapshot';
import { pluginReloadController } from '@/plugins/runtime/reload/singleton';
import { snapshotActivatedPluginRuntimeAuthority } from '@/plugins/runtime/lifecycle/activation/runtimeAuthority';
import { resolveExecutablePluginRuntimeRegistry } from '@/plugins/runtime/resolveExecutablePluginRuntimeRegistry';
import { installEmptyProjectAccountRowsHttpBoundary } from '@/testkit/http/projectAccountRows';
import { runPermissionModePromptLoop } from '@/agent/runtime/runPermissionModePromptLoop';
import { createMutableApiSessionClientFixture } from '@/testkit/backends/sessionFixtures';
import { createTestMetadata } from '@/testkit/backends/sessionMetadata';
import { createPluginInteractionsService } from '@/plugins/runtime/invocation/services/interactions';
import { projectAgentCliSessionCommandCatalogEntry, projectAgentConnectedAccountLaunchCatalogEntry } from '@/plugins/projection/registry/agentCatalogEntryHooks';
import { readAgentSessionCapabilities } from '@/plugins/projection/registry/agentContributionDefinition';
import { createUnavailablePluginServices } from '@/plugins/runtime/invocation/services/unavailable';
import { buildPluginSessionBindingInput } from '@/plugins/runtime/runtimeCore/plugin/sessionLaunch';
import { createCliRuntimeSessionStateBridge } from '@/agent/runtime/state/bridge';
import { subscribeSessionRuntimePublicationToMetadata } from '@/agent/runtime/identity/metadata/subscription';
import { resolveSessionUserMessageRequestedAction } from '@/session/services/resolveSessionUserMessageRequestedAction';
import { readProviderSessionIdSessionState } from '@happier-dev/agents/session/state/bindings/providerSessionId';
import { resolvePendingPriorityInvocation, type PendingRequestedActionV1 } from '@happier-dev/protocol/sessions/pending/pendingRequestedActionV1';
import type { ExecutionRunSendDelivery } from '@/agent/executionRuns/controllers/types';
import { SESSION_PROVIDER_BINDING_METADATA_KEY_V1 } from '@happier-dev/protocol/providers/sessions/bindingMetadataV1';
import { configuration } from '@/configuration';
import { explainRejectedProviderModel } from '@/providers/lifecycle/explainRejectedProviderModel';
import { createSessionTurnLifecycle } from '@/agent/runtime/session/turn/lifecycle';
import { createRuntimeTranscriptProjector } from '@/agent/runtime/session/transcripts/projectRuntimeTranscriptEvent';
import { createKeyedStreamedTranscriptBridge } from '@/api/session/createKeyedStreamedTranscriptBridge';
import { ProviderEnforcedPermissionHandler } from '@/agent/permissions/providerEnforced/handler';
import { MessageBuffer } from '@/ui/ink/messageBuffer';
import { logger } from '@/ui/logger';
import type { createProtectedFirstInputHomeHarness } from '@/testkit/backends/protectedFirstInputHome.composed.testkit';
import type { CloudEngine, CloudVendor, SimulatedEngine } from './types';

export type CloudHome = Awaited<ReturnType<typeof createProtectedFirstInputHomeHarness>>;
type CloudHomeSession = Awaited<ReturnType<CloudHome['createSession']>>;

/** Rebind the same Home Session and transcript publisher to the shipped Cloud runtime. */
export async function openCloudSession(engine: CloudEngine, vendor: CloudVendor, fixture: CloudHomeSession, resume?: string) {
  const registered = ingestPluginManifestV2(engine.manifest);
  if (!registered.ok) throw new Error('Expected the shipped Cloud declaration');
  const { id: pluginId, version: pluginVersion } = registered.manifest;
  const { agentId } = engine;
  const definition = registered.manifest.contributes.agents?.find(agent => agent.id === agentId);
  if (!definition) throw new Error('Expected the shipped Cloud contribution');
  const runtime = await engine.factory({ agent: { id: agentId }, plugin: { id: pluginId, version: pluginVersion },
    signal: new AbortController().signal });
  const client = fixture.client;
  const runtimeDescriptorV1 = (resume ? await runtime.sessions?.resolveCloudSourceDescriptor?.({ kind: 'resume', providerSessionId: resume }) : null)
    ?? await runtime.sessions?.resolveCloudSourceDescriptor?.({ kind: 'environment', selection: engine.environment });
  if (!runtimeDescriptorV1) throw new Error('Expected the Cloud Session descriptor');
  const directory = fixture.metadata.path;
  const credentials = { token: fixture.token, encryption: null };
  const permissionMode = 'yolo' as const;
  const binding = buildPluginSessionBindingInput({ credentials, directory, permissionMode, ...(resume ? { resume } : {}) });
  const { agent, backend } = createExternalContributionFixtures(agentId);
  const plan = await createNativeAgentRuntimeSessionPlanFixture({
    agent: { ...agent, provenance: 'first_party', source: { kind: 'bundled' }, pluginId,
      richDefinition: { provenance: 'first_party', definition } },
    backend: { ...backend, provenance: 'first_party', source: { kind: 'bundled' }, pluginId },
    lease: { ...createLease(agentId), pluginId, pluginVersion }, runtime, createSessionHostServiceOwners,
    createInvocationServices: async () => ({
      ...vendor.services,
      logger: {
        debug: message => logger.debug(message),
        info: message => logger.infoFile(message),
        warn: message => logger.infoFile(message),
        error: message => logger.infoFile(message),
        diagnostic: issue => logger.infoFile(issue.message ?? issue.code),
      },
    }),
    sessionInput: { ...binding, bootstrap: { ...binding.bootstrap, runtimeDescriptorV1 } },
  });
  const opened = await plan.config.createSessionRuntime({
    directory, metadata: { ...client.getMetadataSnapshot(), runtimeDescriptorV1, sessionDirectoryV1: { v: 1, kind: 'managed' } },
    machineId: fixture.machineId, session: client, transcriptSession: client, messageBuffer: new MessageBuffer(), mcpServers: {},
    permissionHandler: new ProviderEnforcedPermissionHandler(client, { logPrefix: '[Cloud engine fixture]' }),
    getPermissionMode: () => permissionMode, setThinking() {}, memoryRecallGuidanceEnabled: false,
  } as never);
  const { operations } = opened;
  const lifecycle = createSessionTurnLifecycle({ session: client, agentId });
  const projectTranscript = createRuntimeTranscriptProjector();
  const bridge = createKeyedStreamedTranscriptBridge({ provider: agentId, createSessionForStream: () => client });
  let projection = Promise.resolve();
  const unsubscribe = operations.subscribeRuntimeEvents(event => {
    lifecycle.observeRuntimeEvent(event);
    projection = projectTranscript({ session: client, provider: agentId, event, runtimeMessageDeltaBridge: bridge, priorProjection: projection })
      .then(() => undefined);
    void projection.catch(() => undefined);
  });
  let submitted: Promise<unknown> | undefined;
  let submitError: unknown;
  let refusal: Extract<HostProviderInputOutcomeEvidence, { type: 'input-rejected' }> | undefined;
  operations.setOnPromptDeliveryOutcome(outcome => {
    if (outcome.type === 'input-rejected') refusal = outcome;
  });
  return {
    send(turnId: string, text: string) {
      submitError = undefined;
      refusal = undefined;
      submitted = operations.sendTurnPrompt(text, { turnId, localId: `input-${turnId}` });
      void submitted.catch(error => { submitError = error; });
    },
    async readTurn(turnId: string) {
      return (await client.readSessionTurnsProjection()).turns.find(row => row.turnId === turnId);
    },
    waitForTurnPublication: (turnId: string) => client.awaitTurnPublication(turnId, AbortSignal.timeout(30_000)),
    readSubmitError: () => submitError,
    readRefusal: () => refusal?.diagnostic,
    readProviderId: () => operations.readSessionIdentity().sessionId ?? resume,
    async observe() {
      await opened.nativeRuntime?.observeCloudTranscript?.();
      await projection;
    },
    stop: () => operations.cancelTurn('user'),
    async dispose() {
      operations.setOnPromptDeliveryOutcome(null);
      unsubscribe();
      lifecycle.dispose();
      try {
        await operations.resetOrDisposeRuntime('runtime_recovery');
        await submitted?.catch(() => undefined);
        await projection;
      } finally {
        bridge.clear();
      }
    },
  };
}

/** The Machine whose loaded model lists an engine's Provider is compared with. */
export const ENGINE_MACHINE_ID = 'engine-machine';

export type PersonAnswer = 'approved' | 'approved_for_session' | 'denied' | 'abort';

/** What the sender asks for while the Agent works; null is a message without a choice, as Agents, Workflows and the CLI send it. */
export type BusyChoice = 'add to turn' | 'wait for turn' | 'stop and send' | 'steer now' | null;
const SESSION_CHOICE = { 'add to turn': 'steer_if_active', 'wait for turn': 'enqueue', 'stop and send': 'send_now', 'steer now': 'steer_now' } as const;
const RUN_CHOICE = { 'add to turn': 'steer_if_supported', 'wait for turn': 'prompt', 'stop and send': 'interrupt', 'steer now': 'steer' } as const satisfies Record<string, ExecutionRunSendDelivery>;

/** What a person can do with one Agent conversation, whichever way the host runs it. */
export interface EngineConversation {
  /** Starts a turn; resolves once the host has handed the message over. */
  send(text: string): Promise<void>;
  /** Sends while the Agent works; rejects with the reason when the host refuses the message. */
  sendWhileBusy(text: string, choice: BusyChoice): Promise<void>;
  /** Answers the one request that is open now. */
  answer(answer: PersonAnswer, feedback?: string): Promise<void>;
  answerQuestions?(labels: readonly string[]): Promise<void>;
  /** Whether the App shows the Agent at work. */
  readonly working: boolean;
  /** How many requests wait for the person now. */
  readonly openAsks: number;
  readonly pendingAsks: NonNullable<AgentState['requests']>;
  /** How often a person was asked so far. */
  readonly asked: number;
  stop(): Promise<void>;
  /** Closes this conversation and opens it again, from nothing but what was stored, with a further message. */
  reopen(text: string): Promise<EngineConversation>;
  /** Everything this opening has written for the person to read: the Session's transcript, or the Run's own output. */
  shown(): string;
  /** The model and effort the App names for this conversation. */
  shownChoice(): Readonly<{ model: string | null; effort: string | null }>;
  /** Waits until the running turn has ended and says how, as a person would see it. */
  outcome(): Promise<Readonly<{ status: 'completed' | 'cancelled' | 'failed'; reason: string }>>;
  dispose(): Promise<void>;
}

function readAgent(engine: SimulatedEngine) {
  const declared = readAgentCatalogSnapshot().agentDefinitionsById.get(engine.agentId as never);
  if (!declared?.pluginId) throw new Error(`Agent '${engine.agentId}' is not in the catalog`);
  const { pluginId } = declared;
  const agent = declared.catalogEntry && (engine.cliSessionCommand || engine.connectedAccountLaunch) ? {
    ...declared, catalogEntry: {
      ...declared.catalogEntry,
      ...(engine.cliSessionCommand ? projectAgentCliSessionCommandCatalogEntry({ agentId: declared.id, cliSessionCommand: engine.cliSessionCommand }) : {}),
      ...(engine.connectedAccountLaunch ? projectAgentConnectedAccountLaunchCatalogEntry({ pluginId, agentId: declared.id,
        connectedAccountLaunch: engine.connectedAccountLaunch, hostAccess: declared.hostAccess, isCurrent: () => true }) : {}),
    },
  } : declared;
  return { agent, pluginId, backend: projectEngineRuntimeContributionFromAgent(agent, agent.id) };
}

/** A configured Agent starts from the definition that came with the start; no Account is signed in here. */
const readConfigured = async ({ configuredAcp }: SimulatedEngine) => configuredAcp
  ? await resolveAccountConfiguredAcpLaunch(configuredAcp.id, undefined, { definition: configuredAcp, accountId: 'engine-account' }) : null;

const services = (engine: SimulatedEngine) => async (input: Readonly<{ signal: AbortSignal; session?: Readonly<{ id: string; current: HostCurrentSessionUiServices }>;
  readActiveTurnAdmissionWitness?: () => AgentInvocationTurnAdmissionWitness | null }>) => ({ ...createUnavailablePluginServices(), ...engine.services,
  // The person's side of a Session reaches the plugin through the same interaction service as in the App.
  ...(input.session ? { interactions: createPluginInteractionsService({ currentSession: input.session.current, signal: input.signal,
    isOccurrenceCurrent: () => true, readActiveTurnAdmissionWitness: input.readActiveTurnAdmissionWitness,
    requester: { pluginId: readAgent(engine).pluginId, contributionId: engine.agentId, occurrenceId: 'engine-test', invocationId: 'engine-test' } }) } : {}) }) as PluginServices;

const options = ({ effort, effortOption }: SimulatedEngine) => ({ v: 1 as const, updatedAt: 1, overrides: effort === null ? {} : { [effortOption]: { value: effort, updatedAt: 1 } } });

function normalizeEngineTranscriptRow(row: unknown, index: number): NormalizedMessage[] {
  if (!Array.isArray(row) || typeof row[0] !== 'string' || !row[1] || typeof row[1] !== 'object') return [];
  const body: Record<string, unknown> = row[1];
  const sidechainId = typeof body.sidechainId === 'string' ? body.sidechainId : undefined;
  const normalized = normalizeRawMessage(`row-${index}`, null, index + 1,
    { role: 'agent', content: { type: 'acp', agentId: row[0], data: body }, meta: row[2]?.meta },
    { seq: index + 1, sidechainId });
  return normalized ? [normalized] : [];
}

export function createRunParentSession(engine: SimulatedEngine, flush?: () => Promise<void>) {
  let store: AgentStateRequestStore | null = null;
  const sessionId = 'engine-run-parent';
  const rpc = new ServerBoundPermissionRpcHandlerManager(sessionId);
  const session = createMutableApiSessionClientFixture({
    sessionId,
    metadata: createTestMetadata({ path: engine.cwd, machineId: ENGINE_MACHINE_ID, permissionMode: 'default' }),
    overrides: { bindAgentStateRequestStore: value => { store = value; }, getAgentStateRequestStore: () => store,
      rpcHandlerManager: rpc as never,
      ...(flush ? { flush } : {}) },
  });
  const permissionHandler = new ProviderEnforcedPermissionHandler(session, { logPrefix: '[engine Run test]', getWorkspaceWrites: () => undefined });
  return { session, permissionHandler, rpc, getStore: () => store };
}

function createAskStore() {
  let state: AgentState = {};
  const store = new AgentStateRequestStore({ logPrefix: '[engine test]', target: {
    scopeId: 'engine-test', readState: () => state, updateState: async update => { state = update(state); },
  } });
  return { store, read: () => state };
}

/** Picks the person's answer from the one open request, in the form the App sends for it. */
const readAnswer = (read: () => AgentState, answer: PersonAnswer) => vi.waitFor(() => {
  const open = Object.entries(read().requests ?? {});
  if (open.length !== 1) throw new Error(`Expected one open request, found ${open.length}`);
  const [requestId, { nativeChoices }] = open[0]!;
  if (!nativeChoices) return { requestId };
  const choice = nativeChoices.choices.find(({ decision, scope }) => answer === 'approved_for_session'
    ? scope !== 'once' && (decision === 'approved' || decision === answer) : scope === 'once' && decision === answer)
    // Some Agents offer a single "Reject", which they call an abort.
    ?? (answer === 'denied' ? nativeChoices.choices.find(({ decision }) => decision === 'abort') : undefined);
  if (!choice) throw new Error(`The person is not offered '${answer}', only: ${nativeChoices.choices.map(offered => offered.label).join(', ')}`);
  return { requestId, nativeChoice: { requirementId: nativeChoices.requirementId, choiceId: choice.id } };
});

const countOpenAsks = (state: AgentState) => Object.keys(state.requests ?? {}).length;

/** The MCP server the person has connected; an Agent that asks only for such tools uses it. */
const MCP_TOOLS: McpToolPolicyContext = {
  catalog: { status: 'ready', authority: 'active', revision: 1, diagnostics: [], catalog: { v: 1, bindings: [],
    servers: [{ id: 'workspace-id', name: 'workspace', title: 'Workspace', tools: { default: 'ask', overrides: {} } }] } } as unknown as McpToolPolicyContext['catalog'],
  mcpServerIdentities: { workspace: { serverId: 'workspace-id', serverTitle: 'Workspace' } },
};

/** The ordinary Session path: authored declaration, real plugin runtime, the host's Session owner, message queue and turn loop. Without a text it only opens, as for a turn that goes on. */
export async function openSession(
  engine: SimulatedEngine,
  text: string | null,
  stored?: Metadata,
  authorizeNewTurn?: Parameters<typeof createNativeAgentRuntimeSessionPlanFixture>[0]['authorizeNewTurn'],
  homeSession?: CloudHomeSession,
): Promise<EngineConversation & {
  readMetadata(): Metadata | null;
  readRefusals(): readonly string[];
  readOutcomes(): readonly Awaited<ReturnType<EngineConversation['outcome']>>[];
  /** What the App builds this Session's transcript from. */
  readTranscriptSources(): Readonly<{ rows: NormalizedMessage[]; agentState: AgentState }>;
  /** Answers the one open question form with a choice for each of its questions, as the App sends it. */
  answerQuestions(labels: readonly string[]): Promise<void>;
  chooseEffort(effort: string): Promise<void>;
  updateConfiguration: HostSessionRuntimeHookRuntime['updateSessionRuntimeConfig'];
}> {
  const { agent, pluginId, backend } = readAgent(engine);
  const resume = stored ? readProviderSessionIdSessionState(stored).value : null;
  // After a change of Agent there is no conversation with the new vendor yet; the hand-over is stored instead.
  if (stored && !resume && !readReplaySeedV1FromMetadata(stored)) throw new Error('The vendor conversation was not stored with the Session');
  const credentials = homeSession?.credentials ?? { token: `header.${Buffer.from(JSON.stringify({ sub: 'engine-account' })).toString('base64url')}.signature`, encryption: null };
  const rpc = new ServerBoundPermissionRpcHandlerManager('engine-session');
  const written: unknown[] = [];
  let receive: ((message: UserMessage) => void) | undefined;
  let answered = 0;
  const outcomes: Awaited<ReturnType<EngineConversation['outcome']>>[] = [];
  let lastMessage = '';
  let turnOpen = false;
  const writeAgentRow = async (
    provider: unknown, body: { type?: unknown; message?: unknown }, options?: { meta?: { runtimeIssueV1?: { inputRejected?: true } } },
  ) => {
    const receipt = await write(provider, body, options);
    if (body.type === 'message') {
      lastMessage = String(body.message);
      if (options?.meta?.runtimeIssueV1?.inputRejected) outcomes.push({ status: 'failed', reason: lastMessage });
    }
    return receipt;
  };
  const write = async (...row: unknown[]) => ({ persisted: true, delivered: true, committedSequence: written.push(row) });
  // Home's boundary: how a turn ended is read from the turn record and message the Session writes for the person.
  const writeTurn = async (mutation: SessionTurnMutationV1) => {
    written.push(mutation);
    const status = mutation.action === 'complete' ? 'completed' : mutation.action === 'cancel' ? 'cancelled' : mutation.action === 'fail' ? 'failed' : null;
    if (mutation.action === 'begin') turnOpen = true;
    if (!status) return;
    turnOpen = false;
    outcomes.push({ status, reason: status === 'failed' ? lastMessage : '' });
  };
  const session = homeSession?.client ?? createMutableApiSessionClientFixture({ sessionId: 'engine-session',
    metadata: stored ?? applySessionConfigOptionOverridesToMetadata(createTestMetadata({ permissionMode: 'default', permissionModeUpdatedAt: 0,
      ...(engine.providerBinding ? { machineId: ENGINE_MACHINE_ID, [SESSION_PROVIDER_BINDING_METADATA_KEY_V1]: engine.providerBinding } : {}) }), options(engine)), overrides: { ownAccountId: readAccountIdFromToken(credentials.token), rpcHandlerManager: rpc as never,
      enqueueAgentMessageCommitted: writeAgentRow as never, enqueueUserTextMessageCommitted: write, enqueueSessionEventCommitted: write, enqueueSessionTurnMutation: writeTurn,
      reconcileSessionInputForProviderDispatch: async () => 'admitted', onUserMessage: next => { receive = next; } } });
  let stopTurn: (() => void | Promise<void>) | null = null;
  const permissionHandler = createProviderEnforcedPermissionHandler({ session, logPrefix: '[engine test]',
    // This Session has no Role that could forbid writing.
    getWorkspaceWrites: () => undefined, getMcpToolContext: () => MCP_TOOLS, onAbortRequested: () => stopTurn?.() });
  const readState = () => session.getAgentStateSnapshot() ?? {};
  // Happier's own instructions have their own owner and tests; without them the vendor gets just the person's text.
  const resolveFreshSessionSystemPrompt = (async () => '') as unknown as SessionPromptPlanResolver;
  const configured = await readConfigured(engine);
  const nativeHome = await resolveAgentNativeHomeLaunchEnvironment({
    agent: agent.catalogEntry, settings: {}, environment: engine.env ?? {}, directory: engine.cwd,
  });
  const plan = await createNativeAgentRuntimeSessionPlanFixture({
    ...(configured ? { sessionCapabilities: configured.sessionCapabilities, sessionProjection: configured.sessionProjection,
      resolveAcpHostLaunch: configured.resolveHostLaunch, acpRuntimeDefinition: configured.runtimeDefinition } : {}),
    runtime: engine.runtime, agent, backend, lease: { ...createLease(agent.id), pluginId },
    authorizeNewTurn,
    createInvocationServices: services(engine), createSessionHostServiceOwners: () => ({ ...createSessionHostServiceOwners(), ...engine.sessionOwners }),
    sessionInput: buildPluginSessionBindingInput({
      credentials, directory: engine.cwd,
      backendTarget: configured?.agentTarget ?? { kind: 'backend', backendId: agent.id }, ...(configured ? { runtimeDescriptorV1: configured.runtimeDescriptorV1 } : {}), modelId: engine.model, permissionMode: 'default', sessionConfigOptionOverrides: options(engine),
      ...(resume ? { resume } : {}),
      environmentVariables: { ...nativeHome, ...engine.env, ...(engine.launchSecret ? { [engine.launchSecret.name]: engine.launchSecret.value } : {}) },
    }),
  });
  const opened = await plan.config.createSessionRuntime({
    directory: engine.cwd, metadata: {}, machineId: homeSession?.machineId ?? 'machine', session, transcriptSession: createCurrentSessionTranscriptPort(() => session as never), messageBuffer: {}, mcpServers: {},
    permissionHandler, getPermissionMode: () => 'default', setThinking: () => undefined, readCredentials: async () => credentials, memoryRecallGuidanceEnabled: false, resolveFreshSessionSystemPrompt,
  } as never);
  const operations = opened.operations as typeof opened.operations & HostSessionRuntimeHookRuntime;
  const isTurnInFlight = () => operations.isTurnInFlight?.() === true;
  const models = operations.models ? createSessionRuntimeModelsPublisher({ agentId: agent.id, session, source: operations.models }) : null;
  // Home's boundary: what the Session keeps for its next opening goes into its stored metadata.
  const state = createCliRuntimeSessionStateBridge({ credentials: credentials as never, session, metadataPort: { update: async (_id, update) => {
    await session.updateMetadata(metadata => update(metadata as never) as never);
    return { ok: true, version: 1 };
  } } });
  if (opened.runtimeDescriptorV1) await state.engine.writeHappierField({ sessionId: session.sessionId, fieldId: 'identity.runtimeDescriptor',
    value: opened.runtimeDescriptorV1, reason: 'reconciliation', metadataReason: 'runtime-identity-publication' });
  const identity = subscribeSessionRuntimePublicationToMetadata({ session: session as never, sessionState: state.engine, runtime: operations,
    providerSessionMetadataKey: plan.config.providerSessionMetadataKey });
  const stopIdentityEvents = operations.subscribeRuntimeEvents(identity.observeRuntimeEvent);
  const refused = new Map<string, string>();
  // Home's boundary: this Session keeps no waiting messages of its own, so an accepted one has only its effects to settle.
  const accepted = createSessionProviderInputOutcomeBinding({ getTarget: () => homeSession?.client ?? ({ sessionId: session.sessionId,
    hasPendingProviderInput: () => false, observeProviderInputSettlement: () => undefined }) });
  const queue = createPermissionModeQueueState({ session, agentTargetKey: agent.id, initialPermissionMode: 'default', inFlightSteer: {
    isTurnInFlight, supportsInFlightSteer: () => operations.supportsInFlightSteer?.() === true,
    canSteerPrompt: () => operations.canSteerPrompt?.() ?? isTurnInFlight(),
    isProviderNativeCommand: prompt => operations.isProviderNativeCommand?.(prompt) === true,
    steerText: async (steered, meta) => { await operations.steerInFlightTurn!(steered, meta); }, registerProviderAcceptedEffect: accepted.registerProviderAcceptedEffect,
    rejectPromptBeforeProvider: ({ localIds, reason }) => { for (const id of localIds ?? []) refused.set(id, reason ?? 'refused'); },
    reportPromptEffectMayHaveOccurred: ({ localIds }) => { for (const id of localIds ?? []) refused.set(id, 'delivery_outcome_uncertain'); },
    interruptActiveTurn: async () => {
      if (operations.canInterruptForPendingInput?.() === false) return { status: 'deferred_until_turn_end' };
      await stopTurn!();
      return { status: 'interrupted' };
    },
    readStructuredInputDispatchServices: () => ({ sessionId: session.sessionId,
      reconcileSessionInputForProviderDispatch: input => session.reconcileSessionInputForProviderDispatch(input) }),
  } });
  // A message of which nobody knows whether it arrived starts no turn; the person sees it on the message itself.
  operations.setOnPromptDeliveryOutcome?.(outcome => {
    accepted.observeProviderInputOutcome(outcome);
    if (outcome.type === 'input-custody-unknown') outcomes.push({ status: 'failed', reason: 'It is unknown whether the message arrived' });
  });
  const restoreHttp = homeSession ? () => undefined : installEmptyProjectAccountRowsHttpBoundary();
  const registry = await pluginReloadController.acquireRuntimeRegistry({
    resolveRuntimeRegistry: async () => resolveExecutablePluginRuntimeRegistry({ contributes: getResolvedContributionRegistry(), pluginIds: [] }),
  });
  const base = createLifecycleParams({ policyAgentId: agent.id, runPermissionModePromptLoopFn: runPermissionModePromptLoop });
  let termination: ReturnType<typeof registerRunnerTerminationHandlers> | undefined;
  const running = runSessionLoopLifecycle({ ...base, opts: { ...base.opts, credentials, ...(configured ? { backendTarget: configured.agentTarget } : {}) }, session, runtime: operations, hookRuntime: operations, permissionHandler, permissionModeState: queue,
    registerProviderAcceptedEffect: accepted.registerProviderAcceptedEffect,
    resolveFreshSessionSystemPrompt, runtimeDirectory: engine.cwd, initialResumeId: resume ?? '',
    setAbortRequestedCallback: callback => { stopTurn = callback; },
    config: { ...base.config, formatPromptErrorMessage: error => error instanceof Error ? error.message : String(error) },
    deps: { ...base.deps, cleanupBackendRunResourcesFn: cleanupBackendRunResources, registerRunnerTerminationHandlersFn: options =>
      termination = registerRunnerTerminationHandlers({ ...options, processLifecycleOwnership: 'caller', sessionExitReport: null, exit: () => undefined }) },
  });
  void running.catch(() => undefined);
  let inputs = 0;
  let read = 0;
  const deliver = (message: string, pending: object = {}) => {
    const seq = ++inputs;
    const localId = `input-${seq}`;
    receive!({ role: 'user', content: { type: 'text', text: message }, localId, seq, ...pending, meta: {
      happierInputAuthorityV1: { v: 1, producer: 'cli', caller: { kind: 'host' }, permission: { admittedPermissionCeiling: 'default' } } } } as UserMessage);
    return localId;
  };
  const send = async (message: string) => { deliver(message); };
  // Home keeps a message until its own rule hands it over; the rule reads the Session's turn record.
  const sendWhileBusy = async (message: string, choice: BusyChoice) => {
    const pendingRequestedAction: PendingRequestedActionV1 = resolveSessionUserMessageRequestedAction(choice ? { requestedAction: { v: 1, kind: SESSION_CHOICE[choice] } } : {});
    const localId = await vi.waitFor(() => {
      const foreground = !turnOpen ? 'ready'
        : operations.supportsInFlightSteer?.() === true && operations.canSteerPrompt?.() !== false ? 'active_steerable' : 'active_unsteerable';
      const pendingProviderAction = resolvePendingPriorityInvocation(pendingRequestedAction.kind, foreground, true) ?? (foreground === 'ready' ? 'send' : null);
      if (!pendingProviderAction) throw new Error('The message still waits for the end of the turn');
      return deliver(message, { pendingRequestedAction, pendingProviderAction });
    }, { timeout: 5_000 });
    await vi.waitFor(() => { if (!refused.has(localId) && queue.messageQueue.size()) throw new Error('The message is still in the queue'); }, { timeout: 5_000 });
    if (refused.has(localId)) throw new Error(`The Session refused the message: ${refused.get(localId)}`);
  };
  const close = async () => {
    await vi.waitFor(() => { if (!termination) throw new Error('The Session has not started'); });
    termination!.requestTermination({ kind: 'signal', signal: 'SIGTERM' });
    await running.catch(() => undefined);
    stopIdentityEvents();
    identity();
    models?.dispose();
    await registry.release();
    restoreHttp();
  };
  if (text !== null) await send(text);
  return {
    send, sendWhileBusy,
    async answer(answer, feedback) {
      const { requestId: id, nativeChoice } = await readAnswer(readState, answer);
      const result = await rpc.handlers.get('permission')!(nativeChoice
        ? { id, nativeChoice: { ...nativeChoice, ...(feedback === undefined ? {} : { feedback }) } }
        : { id, approved: answer !== 'denied' && answer !== 'abort', decision: answer });
      if ((result as { ok?: boolean })?.ok === false) throw new Error(`The answer was refused: ${JSON.stringify(result)}`);
      answered++;
    },
    get working() { return turnOpen; },
    get openAsks() { return countOpenAsks(readState()); },
    get pendingAsks() { return readState().requests ?? {}; },
    get asked() { return answered + countOpenAsks(readState()); },
    stop: async () => { await stopTurn!(); },
    async reopen(message) {
      await close();
      return await openSession(engine, message, session.getMetadataSnapshot() as Metadata);
    },
    shown: () => JSON.stringify(written),
    readOutcomes: () => outcomes.slice(),
    readMetadata: () => session.getMetadataSnapshot(),
    readRefusals: () => [...refused.values()],
    readTranscriptSources: () => ({ agentState: structuredClone(readState()), rows: written.flatMap((row, index) => {
      return normalizeEngineTranscriptRow(row, index);
    }) }),
    async answerQuestions(labels) {
      const { requestId: id } = await readAnswer(readState, 'approved');
      const answers = readQuestionAnswers(readState().requests![id]!.arguments, labels);
      const result = await rpc.handlers.get('session.user_action.answer')!({ id, approved: true, answers });
      if ((result as { ok?: boolean })?.ok === false) throw new Error(`The answer was refused: ${JSON.stringify(result)}`);
      answered++;
    },
    updateConfiguration: update => operations.updateSessionRuntimeConfig(update),
    chooseEffort: async effort => {
      const updatedAt = Date.now();
      await session.updateMetadata(metadata => metadata && applySessionConfigOptionOverridesToMetadata(metadata,
        { v: 1, updatedAt, overrides: { [engine.effortOption]: { value: effort, updatedAt } } }));
    },
    shownChoice() {
      const metadata = session.getMetadataSnapshot() as Metadata;
      const model = metadata.sessionModelsV1?.currentModelId ?? null;
      const configOptions = findCurrentSessionModel(metadata.sessionModelsV1)?.modelOptions ?? null;
      const control = computeSessionConfigOptionControlsFromOverride({ agentId: agent.id, configOptions, modelScope: { modelId: model ?? '', activeMetadata: metadata },
        overrides: resolveSessionConfigOptionOverridesFromMetadata({ metadata, configOptions }) })?.find(({ option }) => option.id === engine.effortOption);
      return { model, effort: control?.option.currentValue ?? null };
    },
    outcome: () => vi.waitFor(() => {
      if (outcomes.length <= read || isTurnInFlight() || queue.messageQueue.size()) throw new Error('The turn is still running');
      read = outcomes.length;
      return outcomes.at(-1)!;
    }, { timeout: 5_000 }),
    dispose: close,
  };
}

/** What the host resolves for a Run of this Agent; plugin discovery on disk is the one step a simulated engine skips. */
export async function resolveRunEngine(engine: SimulatedEngine, observeRunMessage?: ExecutionRunHostRuntimeMessageHandler) {
  const { agent, pluginId, backend } = readAgent(engine);
  const runtimeAuthority = snapshotActivatedPluginRuntimeAuthority(pluginReloadController.getState().activeRegistry, pluginId);
  const runtimeOwner = resolveBackendRuntimeOwner({ backend, agent, runnerAgentSessionRuntimeSource: true, manifestOnlyPluginRuntime: false });
  const executionSurfaces = createEmptyBackendExecutionSurfaces();
  const configured = await readConfigured(engine);
  const engineAdapter = await resolveBackendRuntimeCore({
    backend, agent, executionSurfaces, runtimeOwner, runtimeRegistry: null, nativeAgentRuntime: engine.runtime,
    ...(configured ? { startupRuntimeDescriptorV1: configured.runtimeDescriptorV1, nativeAgentSessionCapabilities: configured.sessionCapabilities,
      nativeAgentSessionProjection: configured.sessionProjection, nativeAgentAcpRuntimeDefinition: configured.runtimeDefinition,
      resolveNativeAgentAcpHostLaunch: configured.resolveHostLaunch } : {}),
    createNativeAgentInvocationServices: services(engine),
    nativeAgentRuntimeIdentity: { pluginId, pluginVersion: '0.0.0', agentId: agent.id,
      localAgentId: agent.identity?.localId ?? agent.id, occurrenceId: 'engine-test', isCurrent: () => true,
      ...(runtimeAuthority ? { runtimeAuthority } : {}) },
  });
  if (!engineAdapter) throw new Error(`The host cannot run Agent '${engine.agentId}'`);
  const { providerBinding } = engine;
  const observedAdapter = observeRunMessage || providerBinding ? {
    ...engineAdapter,
    runtimeCore: {
      ...engineAdapter.runtimeCore,
      createExecutionRunBackend(options: Parameters<typeof engineAdapter.runtimeCore.createExecutionRunBackend>[0]) {
        // Preparing the Provider's sign-in and address is the step a simulated engine skips.
        const run = engineAdapter.runtimeCore.createExecutionRunBackend({ ...options, ...(providerBinding ? {
          explainProviderFailure: cause => explainRejectedProviderModel(cause, { happyHomeDir: configuration.happyHomeDir,
            machineId: ENGINE_MACHINE_ID, binding: providerBinding }) } : {}) });
        if (observeRunMessage) run?.subscribeMessages(observeRunMessage);
        return run;
      },
    },
  } : engineAdapter;
  const resolution: EngineAdapterResolution = { backendId: backend.id, agentId: agent.id, provenance: 'first_party', runtimeOwner,
    backend, agent, engineAdapter: observedAdapter, executionSurfaces, diagnostics: [] };
  const profileCatalog = buildExecutionRunProfileCatalog();
  const engineRegistry = { contributions: readAgentCatalogSnapshot(), resolveExecutionRunProfileCatalog: async () => profileCatalog,
    resolveForBackendId: async () => resolution, resolveForAgentTarget: async () => resolution,
    resolveExecutionSurfaces: async () => executionSurfaces } as unknown as ResolvedCliEngineRegistry;
  return { agent, profileCatalog, engineRegistry };
}

/** The background Run path: the Run owner a person's or Workflow's start reaches, with the same declaration and plugin runtime. */
function readQuestionAnswers(input: unknown, labels: readonly string[]): Record<string, string[]> {
  const form = input as { questions: readonly { id: string; options: readonly { id: string; label: string }[] }[] };
  return Object.fromEntries(form.questions.map((question, index) => [question.id,
    [question.options.find(({ label }) => label === labels[index])!.id]]));
}

export async function startRun(
  engine: SimulatedEngine,
  text: string,
  runOptions?: Readonly<{ bounded?: true; observeMessage?: ExecutionRunHostRuntimeMessageHandler;
    /** The Workflow whose step started the Run. */
    workflowRunId?: string;
    /** The Home of the person who started it, which keeps their usage. */
    homeUrl?: string;
    accountId?: string;
    requesterAccountId?: string;
    machineId?: string;
    sessionTitle?: true;
    attached?: ReturnType<typeof createRunParentSession> }>,
) {
  const { agent, profileCatalog, engineRegistry } = await resolveRunEngine(engine, runOptions?.observeMessage);
  const asks = createAskStore();
  let answered = 0;
  const launchSecret = engine.launchSecret;
  const secretId = 'vendor-key';
  const displayName = 'Vendor key';
  const revision = 1;
  const accountId = runOptions?.accountId ?? 'fixture-account';
  const requesterAccountId = runOptions?.requesterAccountId ?? accountId;
  const machineId = runOptions?.machineId ?? ENGINE_MACHINE_ID;
  const homeUrl = runOptions?.homeUrl;
  const makeCredentials = (id: string): StoredCredentials => ({
    token: `e30.${Buffer.from(JSON.stringify({ sub: id })).toString('base64url')}.signature`, encryption: null,
  });
  const attribution = { serverId: configuration.activeServerId, accountId: requesterAccountId, machineId,
    installationId: 'engine-installation' };
  const authorization = homeUrl && requesterAccountId !== accountId ? (() => {
    // The test Home authenticates synthetic tokens. Carry the admission it issued across the real Run bridge.
    const admitted = ExternalActionExecutionAuthorizationV1Schema.parse({ v: 1, token: 'fixture-admission', binding: {
      accountId: requesterAccountId, custodianAccountId: accountId, authentication: { kind: 'account', tokenEpoch: 0 },
      accountEncryptionMode: 'plain', serverIdentityId: 'fixture-home', machineId, installationId: attribution.installationId,
      actionId: 'execution.run.start', admittedMachineRole: 'use', requestId: 'fixture-request',
      requestEnvelopeDigest: 'a'.repeat(43), target: { kind: 'machine', machineId },
    } });
    const credentials = makeCredentials(requesterAccountId);
    const isCurrent = async () => true;
    const context: RequesterAccountActionTransportContext = { authorization: admitted, credentials, isCurrent,
      serverHttpBaseUrl: homeUrl, resolveEncryption: createRequesterEncryptionResolver(credentials, 'fixture-home', isCurrent) };
    const projection = { accountId: requesterAccountId, serverId: attribution.serverId, accountEncryptionMode: 'plain' as const, isCurrent };
    Object.defineProperty(projection, requesterActionContext, { value: context });
    Object.defineProperty(admitted, 'requesterAccountProjection', { value: projection });
    return admitted;
  })() : undefined;
  const accountSnapshot = { source: 'network' as const, settings: accountSettingsParse({}), settingsVersion: 1, loadedAtMs: 1,
    settingsSecretsReadKeys: [], savedSecretCatalogState: 'ready' as const, savedSecretResources: [],
    mcpServerCatalog: { status: 'ready' as const, authority: 'active' as const, revision: 1, diagnostics: [], catalog: { v: 1 as const, servers: [], bindings: [] } } };
  const signIn = homeUrl ? ((credentials: StoredCredentials) => {
    const snapshot = { ...accountSnapshot,
      scopeKey: resolveAccountSettingsScopeKeyForToken(credentials.token) };
    const operation = createInvocationSavedSecretOperationContextV1({ credentials, snapshot, serverHttpBaseUrl: homeUrl, isCurrent: async () => true });
    return { resolveAccountSettingsSnapshot: Object.assign(async () => snapshot, { readOperationContext: () => operation }) };
  })(makeCredentials(accountId)) : {};
  const openHost = (written: unknown[]) => new ExecutionRunHostBridge({ ...signIn, parentProvider: agent.id as never, cwd: engine.cwd, runtimeAccountId: accountId,
    sendAcp: async (...row) => { written.push(row); },
    ...(session && permissionHandler ? { getPermissionRequestStore: readAskStore, sessionInteractionHost: {
      session, machineId, permissionHandler, readAppliedChildSelection: async () => ({ status: 'applied' as const,
        backendTarget: { kind: 'builtInAgent' as const, agentId: agent.id }, modelId: engine.model, connectedServices: null }),
    } } : {}),
    resolveExecutionRunProfileCatalog: async () => ({ profileCatalog, engineRegistry }),
    ...(launchSecret ? { resolveAccountSettingsSnapshot: async () => ({
      ...accountSnapshot,
      savedSecretResources: [{
        resourceId: secretId, ownerAccountId: accountId, displayName, kind: 'apiKey',
        encryptionMode: 'plain', revision, materialStatus: 'ready',
        storedContent: sealSavedSecretResourceStoredContentV1({
          resourceId: secretId, mode: 'plain', content: { v: 1, name: displayName, kind: 'apiKey', value: launchSecret.value },
        }),
      }],
    }) } : {}),
  });
  const session = runOptions?.attached?.session;
  const permissionHandler = runOptions?.attached?.permissionHandler;
  const readAskState = () => session ? session.getAgentStateSnapshot() ?? {} : asks.read();
  const readAskStore = () => runOptions?.attached?.getStore() ?? asks.store;
  let inputs = 0;
  const nextInput = () => `input-${++inputs}`;
  const written: unknown[] = [];
  const host = openHost(written);
  const { runId } = await host.start({ localInputId: nextInput(), sessionId: session?.sessionId ?? null, admittedAccountId: requesterAccountId,
    ...(runOptions?.sessionTitle
      ? { intent: 'task', intentInput: { taskId: 'session_title', input: { userText: text, currentTitle: null } } } as const
      : { intent: 'agent' } as const),
    modelSelection: null, modelId: engine.model,
    backendTarget: engine.configuredAcp ? { kind: 'configuredAcpBackend', backendId: engine.configuredAcp.id } : { kind: 'builtInAgent', agentId: agent.id as never }, instructions: text, permissionMode: 'default', sessionConfigOptionOverrides: options(engine),
    ...(runOptions?.bounded
      ? { retentionPolicy: 'ephemeral', runClass: 'bounded' } as const
      : { retentionPolicy: 'resumable', runClass: 'long_lived' } as const),
    ...(session ? { initialInput: { kind: 'deferred_session_pending' as const } } : {}),
    ioMode: 'request_response',
    ...(homeUrl ? { requesterWorkAttributionV1: attribution } : {}),
    // The guest explicitly starts with no Connected Account defaults.
    ...(authorization ? { requesterExecutionAuthorization: authorization, connectedServices: null } : {}),
    ...(runOptions?.workflowRunId ? { workflowRunId: runOptions.workflowRunId } : {}),
    ...(launchSecret ? { secretReferenceOverlay: { v: 1, bindings: {
      [launchSecret.name]: { ref: `happier:shared-secret:v1:${secretId}`, revision },
    } } } : {}),
    getPermissionRequestStore: readAskStore });
  if (session) {
    const result = await host.send(runId, { message: text, localInputId: nextInput(), permissionRequestStore: readAskStore(),
      causalPermissionAuthority: { kind: 'admittedSessionInputV1', admittedPermissionCeiling: 'default' },
      effectiveCallerPermissionMode: 'default',
    });
    if (!result.ok) {
      await host.dispose();
      throw new Error(`Attached Run could not start: ${JSON.stringify(result)}`);
    }
  }
  return Object.assign(converse(host, written), { readRun: () => host.getPublic(runId),
    readUsage: async () => (await projectExecutionRunGetResponse(host.get(runId)!, {}, host)).usage,
    readRunResponse: () => projectExecutionRunGetResponse(host.get(runId)!, {}, host),
    readRunAgentState: readAskState,
    readRunTranscriptSources: () => ({ rows: written.flatMap(normalizeEngineTranscriptRow), agentState: readAskState() }),
    stopRun: () => host.stop(runId),
    waitForRunTerminal: () => host.waitForTerminal(runId),
    reopenAfterHostExit: async (message: string) => {
      await host.dispose();
      const rows: unknown[] = [];
      const next = openHost(rows);
      await next.recoverRetainedRuns();
      const reopened = converse(next, rows);
      try {
        await reopened.send(message);
        return reopened;
      } catch (error) {
        await reopened.dispose();
        throw error;
      }
    },
  });

  function converse(host: ExecutionRunHostBridge, written: readonly unknown[]): EngineConversation {
    const send = async (message: string, options: Partial<Parameters<typeof host.send>[1]> = { localInputId: nextInput() }) => {
      const result = await host.send(runId, { message, ...options });
      if (!result.ok) throw new Error(`${result.errorCode}: ${result.error}`, { cause: result.failureCause });
    };
    const readTurn = () => {
      const run = host.getPublic(runId);
      return { run, turn: run?.inputTurns?.current ?? run?.inputTurns?.last };
    };
    // A resumed Run counts its turns from one again.
    const turnKey = (run: NonNullable<ReturnType<typeof readTurn>['run']>, turn: { turnId: string }) => `${run.inputTurns!.occurrenceId}:${turn.turnId}`;
    const reported = new Set<string>();
    const conversation: EngineConversation = {
      // A Run that ended, for example at a usage limit, is taken up again by its next message.
      send: text => send(text, { localInputId: nextInput(), ...(host.getPublic(runId)?.status === 'running' ? {} : { resume: true }) }),
      sendWhileBusy: (text, choice) => send(text, choice ? { delivery: RUN_CHOICE[choice] } : {}),
      async answerQuestions(labels) {
        const { requestId } = await readAnswer(readAskState, 'approved');
        const answers = readQuestionAnswers(readAskState().requests![requestId]!.arguments, labels);
        const result = await host.completePermissionRequest(runId, { requestId, answers });
        if (!result.ok) throw new Error(`The answer was refused: ${result.errorCode}`);
        answered++;
      },
      async answer(answer, feedback) {
        const { requestId, nativeChoice } = await readAnswer(readAskState, answer);
        if (answer === 'approved_for_session' && !nativeChoice) {
          throw new Error('The background Run does not offer a session approval choice');
        }
        const response = nativeChoice
          ? { nativeChoice: { ...nativeChoice, ...(feedback === undefined ? {} : { feedback }) } }
          : { approved: answer === 'approved' };
        const result = runOptions?.attached
          ? await runOptions.attached.rpc.handlers.get('session.permission.respond')!({ id: requestId, ...response }) as PermissionRespondRpcResult
          : await host.completePermissionRequest(runId, { requestId, ...response });
        if (result?.ok === false) throw new Error(`The answer was refused: ${result.errorCode}`);
        answered++;
      },
      get working() { return host.getPublic(runId)?.turnInFlight === true; },
      get openAsks() { return countOpenAsks(readAskState()); },
      get pendingAsks() { return readAskState().requests ?? {}; },
      get asked() { return answered + countOpenAsks(readAskState()); },
      async stop() {
        const { run, turn } = readTurn();
        if (!run?.inputTurns || !turn) throw new Error('No turn is running');
        const result = await host.cancelCurrentTurn(runId, { occurrenceId: run.inputTurns.occurrenceId, turnId: turn.turnId });
        if (!result.ok) throw new Error(`Stop was refused: ${JSON.stringify(result)}`);
      },
      async reopen(text) {
        await host.stop(runId);
        await host.dispose();
        // Another process of the computer knows this Run only from what was stored.
        const rows: unknown[] = [];
        const next = openHost(rows);
        await next.recoverRetainedRuns();
        const reopened = converse(next, rows);
        await reopened.send(text);
        return reopened;
      },
      shown: () => JSON.stringify([written, host.getPublic(runId)]),
      shownChoice() {
        // As the App names them: the model the Run was launched with before the one asked for, and the effort it was started with.
        const { resolvedSelection, requestedConfiguration } = host.getPublic(runId) ?? {};
        return { model: resolvedSelection?.modelSelection?.modelId ?? resolvedSelection?.modelId ?? requestedConfiguration?.modelId ?? null,
          effort: requestedConfiguration?.reasoningEffort ?? null };
      },
      outcome: () => vi.waitFor(() => {
        const { run, turn } = readTurn();
        if (!run) throw new Error('The Run is gone');
        if (run.lifecycle?.state === 'recovering') throw new Error('The Run is still being closed');
        if (run.status === 'running' && (!turn || turn.state === 'active' || reported.has(turnKey(run, turn)))) throw new Error('The turn is still running');
        if (turn) reported.add(turnKey(run, turn));
        const state = turn && turn.state !== 'active' ? turn.state : run.status === 'cancelled' ? 'cancelled' : 'failed';
        return { status: state, reason: turn?.error?.message ?? run.error?.message ?? '' };
      }, { timeout: 5_000 }),
      dispose: () => host.dispose(),
    };
    return conversation;
  }
}

type NativeCall = (...input: unknown[]) => unknown;

/** The same engine, whose conversations throw when the host closes them. */
export const withFailingClose = (engine: SimulatedEngine, onFailed: () => void) => withConversationCall(engine, 'dispose', close => async (...input) => {
  await close(...input);
  onFailed();
  throw new Error('The engine could not clean up');
});

/** The same engine, which takes nothing into its running turn for now and says so, as an Agent that waits for an answer can. */
export const withRefusedSteers = (engine: SimulatedEngine, onRefused: () => void) => withConversationCall(engine, 'send', send => async (...input) => {
  if ((input[0] as AgentSessionSendRequest).delivery.kind !== 'steer') return await send(...input);
  onRefused();
  return { status: 'rejected', retryable: true, diagnostic: { code: 'fixture_steer_refused', severity: 'warning' } };
});

function withConversationCall(engine: SimulatedEngine, name: string, replace: (call: NativeCall) => NativeCall): SimulatedEngine {
  // The runtime objects are frozen, so the stand-in answers for them instead of wrapping them.
  const standIn = <T extends object>(target: T): T => new Proxy({} as T, { has: (_, key) => key in target, get(_, key) {
    const value: unknown = Reflect.get(target, key, target);
    if (typeof value !== 'function') return value;
    const call: NativeCall = value.bind(target);
    return key === name ? replace(call) : call;
  } });
  const sessions = engine.runtime.sessions!;
  return { ...engine, runtime: { ...engine.runtime, sessions: { ...sessions,
    open: new Proxy(sessions.open, {
      async apply(open, _receiver, input) {
        return standIn(await Reflect.apply(open, sessions, input));
      },
    }),
  } } as AgentRuntime };
}

/** Whether the Agent's own declaration says that a message can join its running turn. */
export const canSteer = async (engine: SimulatedEngine) => {
  const configured = await readConfigured(engine);
  const capabilities = configured?.sessionCapabilities ?? readAgentSessionCapabilities(readAgent(engine).agent.richDefinition?.definition);
  return capabilities?.delivery.includes('steer') === true;
};
