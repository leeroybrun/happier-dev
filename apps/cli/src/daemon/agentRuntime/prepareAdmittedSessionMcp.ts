import { z } from 'zod/mini';

import type { RunnerAdmittedFacts } from '@/agent/runtime/session/process/agentRuntimeDaemonServiceProtocol';
import {
  AgentRuntimeDaemonServiceTurnWitnessV1Schema,
  type AgentRuntimeDaemonServiceTurnWitnessInputV1,
} from '@/agent/runtime/session/process/agentRuntimeDaemonServiceTurnWitness';
import { SelectedMcpFactsSchema } from '@/agent/runtime/session/process/selectedSessionMcpFacts';
import { sessionProcessEnvironment } from '@/agent/runtime/lifecycle/hostedSessionScope';
import { RpcHandlerManager } from '@/api/rpc/RpcHandlerManager';
import { refuseMcpExecutionSource } from '@/mcp/runtime/mcpExecutionSource';
import { projectMcpToolApprovalSettings } from '@/mcp/runtime/resolveMcpToolIdentity';
import { selectRequesterMcpEnvironment } from '@/mcp/runtime/requesterMcpEnvironment';
import { resolveRunnerMcpServers } from '@/mcp/runtime/resolveRunnerMcpServers';
import { SESSION_MCP_ADMITTED_TURN_META_KEY } from '@/mcp/runtime/sessionMcpLocalContext';
import { hasExplicitlyEmptyManagedMcpSelection } from '@/mcp/servers/resolveSessionCapabilitiesForDirectory';
import { readCurrentMcpServerCatalogForOperation } from '@/settings/mcp/mcpServerStore';
import { logger } from '@/ui/logger';

import { readAdmittedSessionCapabilitySource, type AdmittedSessionCapabilitySource } from './readAdmittedSessionCapabilitySource';
import type { McpServerCatalogSnapshotV1 } from '@happier-dev/protocol/mcp/servers/serverCatalogV1';
import { listToolServerSecretRefsV1, type RestrictedStartToolServersV1 } from '@happier-dev/protocol/sessions/creation/restrictedStartToolServersV1';
import { SESSION_ON_OTHERS_MACHINE_NOTICE_CODE_V1 } from '@happier-dev/protocol/sessions/messages/sessionCapabilityNoticeV1';
import { selectHostRequesterExecutionIdentity } from '../agentIsolation/agentIsolationLaunchPolicy';
import { SESSION_RESTART_REFUSAL } from '../connectedServices/sessionGrants/lentConnectedAccounts';

type SelectedMcpFacts = Extract<RunnerAdmittedFacts, { kind: 'selected_mcp' }>;
const PreparedApprovalRequestSchema = z.strictObject({ toolName: z.string(), turn: AgentRuntimeDaemonServiceTurnWitnessV1Schema });
type McpPreparationInput = Parameters<typeof resolveRunnerMcpServers>[0];
type StartToolServers = RestrictedStartToolServersV1['servers'];
type PublishNotice = NonNullable<McpPreparationInput['publishAdmittedCapabilityNotice']>;

const WITHOUT_SERVERS: SelectedMcpFacts = { kind: 'selected_mcp', mcpServers: {}, mcpServerIdentities: {}, mcpToolApprovalSettings: {},
  mcpServersStrictMode: false };

const UNREADABLE_CATALOG = { kind: 'mcp_server', name: 'Saved MCP servers', code: 'mcp_catalog_unavailable' } as const;

const notStarted = (servers: StartToolServers, code: string) => servers.map(({ id, name }) => ({ kind: 'mcp_server' as const, name, itemId: id, code }));

/** A Session without its person's sign-in starts none of their servers. It says so once. */
export async function refuseStartToolServers(tools: RestrictedStartToolServersV1 | undefined, publishNotice: PublishNotice): Promise<SelectedMcpFacts> {
  if (tools) await publishNotice({ v: 1, items: 'unreadable' in tools ? [UNREADABLE_CATALOG]
    : notStarted(tools.servers, SESSION_ON_OTHERS_MACHINE_NOTICE_CODE_V1) });
  return WITHOUT_SERVERS;
}

/** Prepare upstream connections using the incumbent managed MCP resolver. The
 * returned relays are private to the admitted runtime that owns user approval. */
export async function prepareAdmittedSessionMcp(input: Parameters<typeof readAdmittedSessionCapabilitySource>[0] & Readonly<{
  machineId: string;
  isCurrent(): Promise<boolean>;
  directory: string;
  agentId: string;
  detectedMcpServers?: McpPreparationInput['detectedMcpServers'];
  capabilitySelection?: McpPreparationInput['capabilitySelection'];
  /** The servers a guest's start brought along, and the keys this daemon still holds for them. `announce`: say which can't start here. */
  startTools?: Readonly<{ selection?: RestrictedStartToolServersV1; keys?: ReadonlyMap<string, string>; announce: boolean }>;
  projectContext?: McpPreparationInput['projectContext'];
  /** The attached Run has already captured the Session source and admitted Settings. */
  admittedSource?: AdmittedSessionCapabilitySource;
  /** Canonical attached Run occurrence used only for OAuth issuance. */
  executionRunOccurrence?: Readonly<{ runId: string; occurrenceId: string }>;
  lifetime: AbortSignal;
  readServerFeaturesSnapshot(): Promise<ReturnType<NonNullable<McpPreparationInput['session']['getServerFeaturesSnapshot']>>>;
  isPlacementIsolated: boolean;
  isRuntimeCurrent(signal?: AbortSignal): Promise<boolean>;
  authorizeTurn(witness: AgentRuntimeDaemonServiceTurnWitnessInputV1, signal: AbortSignal): Promise<boolean>;
  nativeStdio?: McpPreparationInput['admittedStdio'];
  registry?: McpPreparationInput['pluginMcpRuntimeRegistry'];
  toolControl?: McpPreparationInput['mcpToolControl'];
  requestAuth?: ReturnType<NonNullable<McpPreparationInput['session']['getMcpRequestAuthPort']>>;
  publishNotice: PublishNotice;
}>): Promise<Readonly<{ facts: SelectedMcpFacts; dispose(): Promise<void> }> | null> {
  const { bootstrap, sessionId, machineId, directory, agentId, lifetime } = input;
  const withoutServers = { facts: WITHOUT_SERVERS, dispose: async () => {} };
  // The person's list and their choice stay sealed for this Machine, so their work here has the servers its start brought.
  const askedFor = input.capabilitySelection?.mcp;
  if (askedFor && hasExplicitlyEmptyManagedMcpSelection({ mcpSelectionV1: askedFor })) return withoutServers;
  let startCatalog: Extract<McpServerCatalogSnapshotV1, { status: 'ready' }> | undefined;
  if (bootstrap.settingsWithheld) {
    const { selection, keys, announce = false } = input.startTools ?? {};
    const servers = selection?.servers ?? [];
    const startable = servers.flatMap(({ entry }) => entry && listToolServerSecretRefsV1(entry).every(ref => keys?.has(ref)) ? [entry] : []);
    const startableIds = new Set(startable.map(({ id }) => id));
    const missing = servers.filter(({ id }) => !startableIds.has(id)
      && (askedFor?.managedServersEnabled !== false || askedFor.forceIncludeServerIds.includes(id))
      && !askedFor?.forceExcludeServerIds.includes(id));
    // One that came whole lost its key when Happier restarted here, and the next start of the Session brings it again.
    // If that start was without it too, its saved secret is another one now or gone, as the Session said when it started.
    const items = [...(announce || !keys ? notStarted(missing.filter(({ entry }) => entry), keys ? 'saved_secret_unavailable' : SESSION_RESTART_REFUSAL.code) : []),
      ...(announce ? notStarted(missing.filter(({ entry }) => !entry), SESSION_ON_OTHERS_MACHINE_NOTICE_CODE_V1) : [])];
    if (announce && selection && 'unreadable' in selection) await input.publishNotice({ v: 1, items: [UNREADABLE_CATALOG] });
    else if (items.length > 0) await input.publishNotice({ v: 1, items });
    // Nothing a Run was asked for with goes missing without a word.
    if (askedFor?.forceIncludeServerIds.some(id => !startableIds.has(id))) return null;
    if (startable.length === 0) return withoutServers;
    // The start already applied the person's rules, so each of them is on.
    startCatalog = { status: 'ready', authority: 'active', revision: 'absent', diagnostics: [], catalog: { v: 1, servers: startable,
      bindings: startable.map(({ id }) => ({ id, serverId: id, enabled: true, target: { t: 'allMachines' }, createdAt: 0, updatedAt: 0 })) } };
  }
  const source = startCatalog ? { metadata: null } : input.admittedSource ?? await readAdmittedSessionCapabilitySource(input);
  if (!source) return null;
  if (!askedFor && hasExplicitlyEmptyManagedMcpSelection(source.metadata)) return withoutServers;
  if (!startCatalog && !input.admittedSource && !await bootstrap.ensureAccountSettingsCurrent(input.signal)) return null;
  const operationContext = startCatalog ? { ...bootstrap.savedSecretOperationContext, readSnapshot: () => {
    const settings = bootstrap.savedSecretOperationContext.readSnapshot();
    return settings && { ...settings, mcpServerCatalog: startCatalog };
  } } : bootstrap.savedSecretOperationContext;
  const serverBinding = { serverId: bootstrap.attribution.serverId, serverUrl: bootstrap.serverHttpBaseUrl };
  const readCurrentMcpCatalog = async (signal: AbortSignal) => startCatalog ?? await readCurrentMcpServerCatalogForOperation({
    operationContext, serverId: serverBinding.serverId, signal,
    observedRevision: bootstrap.readLaunchCatalogRevisions?.().mcp,
  });
  const catalog = await readCurrentMcpCatalog(input.signal);
  const snapshot = operationContext.readSnapshot();
  const publishedCatalog = snapshot?.mcpServerCatalog;
  if (!snapshot || !publishedCatalog || publishedCatalog.status !== catalog.status
    || ('revision' in catalog && (!('revision' in publishedCatalog)
      || publishedCatalog.revision !== catalog.revision || publishedCatalog.authority !== catalog.authority))) return null;
  let publishedFacts: SelectedMcpFacts | undefined;
  const isAdmittedTurn = async (rawWitness: unknown, signal: AbortSignal) => {
    const witness = AgentRuntimeDaemonServiceTurnWitnessV1Schema.safeParse(rawWitness);
    return witness.success && await input.authorizeTurn(witness.data, signal);
  };
  const environment = await selectRequesterMcpEnvironment({ machineEnvironment: sessionProcessEnvironment(),
    requester: { accountId: bootstrap.attribution.accountId, machineAdmission: operationContext.machineAdmission },
    ...(input.executionRunOccurrence ? { scope: { kind: 'execution_run' as const } } : { scope: undefined }) });
  const serverFeaturesSnapshot = await input.readServerFeaturesSnapshot();
  const result = await resolveRunnerMcpServers({
    session: {
      sessionId, getServerBinding: () => serverBinding, getRuntimeLifetimeSignal: () => lifetime,
      getServerFeaturesSnapshot: () => serverFeaturesSnapshot,
      getMcpRequestAuthPort: () => input.requestAuth,
      rpcHandlerManager: new RpcHandlerManager({ scopePrefix: sessionId, encryptionMode: 'plain', logger: () => {} }),
      enqueueSessionEventCommitted: async () => ({ persisted: false, delivered: false }),
      updateMetadata: () => { throw new Error('Selected MCP does not own Session metadata writes'); },
    },
    credentials: bootstrap.credentials, accountCredentials: bootstrap.credentials, accountSettings: snapshot.settings,
    operationContext, sessionMetadata: source.metadata, agentId, machineId, directory,
    ...(input.capabilitySelection ? { capabilitySelection: input.capabilitySelection } : {}),
    ...(input.projectContext ? { projectContext: input.projectContext } : {}),
    ...(input.executionRunOccurrence ? { requestAuthExecutionRun: {
      ...input.executionRunOccurrence, signal: lifetime, operationContext,
      isCurrent: () => !lifetime.aborted && !input.signal.aborted,
    } } : {}),
    ...(startCatalog ? { savedSecretMaterializer: { resolve: (ref: string) => {
      const value = input.startTools?.keys?.get(ref);
      return value === undefined ? { status: 'temporarily_unavailable' as const }
        : { status: 'ready' as const, value, fingerprint: '', source: 'shared_resource' as const };
    } } } : { pluginMcpRuntimeRegistry: input.registry }), mcpToolControl: input.toolControl, includeHappierMcpServer: false,
    agentAcceptsUserMcp: true, persistCapabilityNoticeInOwnerMetadata: false,
    publishAdmittedCapabilityNotice: input.publishNotice,
    detectedMcpServers: bootstrap.allowNativeAccountCredentials ? input.detectedMcpServers : [],
    env: environment.env, expansionEnv: environment.expansionEnv,
    admittedStdio: input.nativeStdio, isolationEnabled: input.isPlacementIsolated,
    readExecutionSource: async signal => {
      const homeServerIdentityId = bootstrap.homeServerIdentityId;
      if (!homeServerIdentityId || !await input.isRuntimeCurrent(signal)) return refuseMcpExecutionSource('requester_authority_unavailable');
      const identity = selectHostRequesterExecutionIdentity({ sessionRequester: bootstrap.attribution,
        sessionRequesterHomeServerIdentityId: homeServerIdentityId, hostHomeServerIdentityId: homeServerIdentityId,
        sessionCustodianAccountId: operationContext.machineAdmission?.custodianAccountId });
      return { kind: 'requester', identity, credentials: bootstrap.credentials, hostHomeServerIdentityId: homeServerIdentityId,
        ...(operationContext.machineAdmission?.custodianAccountId !== undefined
          ? { admittedSessionCustodianAccountId: operationContext.machineAdmission.custodianAccountId }
          : {}) };
    },
    async readPreparedApprovalSettings(source, rawRequest, signal) {
      const identities = publishedFacts?.mcpServerIdentities;
      const request = PreparedApprovalRequestSchema.safeParse(rawRequest);
      if (!identities || !Object.hasOwn(identities, source) || !request.success
        || !await input.authorizeTurn(request.data.turn, signal)) return null;
      const current = await readCurrentMcpCatalog(signal);
      return projectMcpToolApprovalSettings(current, { [source]: identities[source]! }, request.data.toolName);
    },
    async authorizePreparedRelay(request, signal) {
      const { [SESSION_MCP_ADMITTED_TURN_META_KEY]: rawWitness, ...metadata } = request.requestMetadata ?? {};
      if (!await isAdmittedTurn(rawWitness, signal)) {
        return { ok: false, errorCode: 'permission_denied', error: 'The prepared MCP relay has no current tool approval.' };
      }
      return { ok: true, projectRequestMetadata: () => metadata };
    },
  });
  const dispose = () => Promise.resolve(result.happierMcpServer.stop());
  const disposeUnpublished = () => dispose().catch(() => {
    logger.debug('[mcp] Prepared Session MCP relay retirement failed');
  });
  try {
    lifetime.throwIfAborted();
    input.signal.throwIfAborted();
    if (!await input.isCurrent()) {
      await disposeUnpublished();
      return null;
    }
    const identities = result.mcpServerIdentities ?? {};
    publishedFacts = SelectedMcpFactsSchema.parse({ kind: 'selected_mcp', mcpServers: result.mcpServers,
      mcpServerIdentities: identities, mcpToolPolicy: result.mcpToolPolicy,
      ...(result.admittedOnDemandServers ? { onDemandServers: result.admittedOnDemandServers } : {}),
      mcpToolApprovalSettings: projectMcpToolApprovalSettings(operationContext.readSnapshot()?.mcpServerCatalog ?? null, identities),
      mcpServersStrictMode: result.mcpServersStrictMode ?? snapshot.settings.mcpServersStrictMode === true });
    return { facts: publishedFacts, dispose };
  } catch (error) {
    await disposeUnpublished();
    throw error;
  }
}
