import type { ServerContext } from '@/mcp/sdk/server';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { isSessionHappierToolsEnabled } from '@happier-dev/protocol/reach/sessionCapabilityMetadataV1';
import { HappierMcpStructuredContentSchema } from '@/mcp/server/toolSchemas';
import { McpServer, ProtocolError, ProtocolErrorCode } from "@/mcp/sdk/server";
import type { CallToolResult } from "@/mcp/sdk/server";
import { ExternalActionRequestIdV1Schema } from '@happier-dev/protocol/actions/externalActionApi';
import { APPROVAL_REQUEST_GET_ACTION_ID_V1, REVIEW_ENGINES_LIST_ACTION_ID_V1, SESSION_SPAWN_NEW_ACTION_ID_V1, SUBAGENTS_DELEGATE_START_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { readSessionRolesV1, resolveSessionCrewRowStartKindV1, selectSessionCrewRowsV1 } from '@happier-dev/protocol/prompts/roles/sessionRolesSnapshot';
import { createPqAccountForeignMachineFailure } from '@happier-dev/protocol/sessions/creation/sessionMachineEncryptionAdmission';
import { isSessionSpawnNewHomeActionInputV2 } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2';
import { createActionExecuteFailureError } from '@happier-dev/protocol/actions/actionExecutionResult';
import { refuseAgentActionWithoutRequesterSignInV1 } from '@happier-dev/protocol/auth/restrictedMachineCredentialScope';
import { describeWorkflowApprovalReadText } from '@happier-dev/protocol/actions/actionApprovalPresentation';
import { BrowserScreenshotMediaReferenceV1Schema } from '@happier-dev/protocol/browser/context/v1';
import { SessionImageMediaReferenceV1Schema } from '@happier-dev/protocol/sessions/media/imageReferenceV1';
import { decodeTerminalStreamBytesFrame, TerminalStreamReadOkResponseSchema } from '@happier-dev/protocol/terminal/stream';
import { configuration } from '@/configuration';
import {
  BrowserMediaUnavailableError,
  browserMediaToStructuredImageInput,
  SessionMediaUnavailableError,
  sessionMediaToStructuredImageInput,
  verifySessionStructuredImageInput,
} from '@/session/attachments/resolveTrustedSessionAttachmentLocalImagePaths';
import { readSessionMcpToolCallId, SESSION_MCP_ACTION_REQUEST_ID_META_KEY } from '@/mcp/runtime/sessionMcpToolsBridge';
import { prepareActiveDiscussionAgentPublication } from '@/discussions/discussionAgentPublisher';
import { NativeRealtimeInputAdmissionV1Schema, projectAgentRuntimeDaemonServiceTurnWitnessV1 } from '@/agent/runtime/session/process/agentRuntimeDaemonServiceTurnWitness';
import { DiscussionAgentPublisherResponseV1Schema } from '@happier-dev/protocol/discussions/api';
import type { SessionUpdatePostInputV1 } from '@happier-dev/protocol';

import type { HappyMcpSessionClient, HostedRunWaitOptions } from '@/mcp/startHappyServer';
import { logger } from '@/ui/logger';
import type { Metadata } from '@/api/types';
import type { RpcLocalActionContext } from '@/api/rpc/types';

import { listHappierMcpToolNames, registerHappierMcpResources } from '@/mcp/resources/registerHappierMcpResources';
import { createActionToolExecutorBridge } from '@/agent/tools/happierTools/createActionToolExecutorBridge';
import { resolveSessionDefaultWorkspaceAddress } from '@/agent/tools/happierTools/actionToolContext';
import { getActiveProjectAccountRowsSnapshot } from '@/workspaces/projectAccountRows';
import { createSessionAgentTitleWriteGuard, SessionAgentTitleUpdateDenied } from '@/agent/permissions/codingPromptTitlePermission';
import { createHappierActionIngressExecutor } from '@/agent/permissions/happierActionPermission';
import { isAgentStartActionInvocationV1, requiresActionAgentWorkPolicyV1 } from '@happier-dev/protocol/actions/executor/agentStartAdmission';
import { readRecord } from '@happier-dev/protocol/inputs/inputRecords';
import { createChangeTitleToolHandler } from '@/agent/tools/happierTools/createChangeTitleToolHandler';
import { dispatchBuiltInHappierTool, unknownBuiltInHappierToolFailure } from '@/agent/tools/happierTools/dispatchBuiltInHappierTool';
import type { HappierBuiltInToolDispatchResult } from '@/agent/tools/happierTools/types';
import { normalizeExecutionRunRpcPayload } from '@/session/services/executionRuns';
import { registerHappierMcpBuiltInTools, formatHappierMcpToolFailure, formatHappierMcpThrownToolFailure, type HappierMcpToolInventory } from '@/mcp/server/registerHappierMcpBuiltInTools';
import { cacheMcpToolList } from '@/mcp/server/cacheMcpToolList';
import { registerMcpToolsChangedSource } from '@/mcp/sdk/protocolBoundary';
import { mergeRequiredDirectActionIds, resolveProjectComputeDirectActionIds } from '@/mcp/server/projectComputeToolExposure';
import type { SessionMcpCustomToolsBridge } from '@/mcp/runtime/sessionMcpToolsBridge';
import { SESSION_MCP_ACCOUNT_CAPABILITY, SESSION_MCP_CODE_MODE_CAPABILITY, SESSION_MCP_GUEST_TURN_CAPABILITY } from '@/mcp/runtime/sessionMcpLocalContext';
import { isFromAnotherPersonV1 } from '@happier-dev/protocol/actions/actionRequestAttributionV1';
import type { McpWatchSession } from '@/mcp/resources/watchSubscriptions';
import type { StoredCredentials } from '@/persistence';
import { createCliActionExecutorHarness } from '@/session/actions/createCliActionExecutorHarness';
import {
  createDaemonPluginActionExecutor,
  createPluginActionExecutor,
} from '@/session/actions/createDaemonPluginActionExecutor';
import type { AccountExecutionRuntimeRegistryLease as PluginRuntimeRegistryLease } from '@/plugins/runtime/accountExecutionRuntime';
import {
  resolveSessionMetadataCryptoFromCredentials,
  type SessionTransportEncryptionMaterial,
} from '@/session/transport/encryption/sessionEncryptionContext';
import { resolvePermissionIntentFromMetadataSnapshot } from '@/agent/runtime/permissions/modeFromMetadata';
import { resolveExecutionRunPublicBackendId, resolveReviewCommentAgentActor } from '@/agent/runtime/bridges/executionRun/backendTargets';
import { AgentStartSessionCallerV1Schema } from '@happier-dev/protocol/account/settings/admitAgentStartV1';
import type { ActionId, AccountSettings, ActionExecutorContext, ActionExecutorDeps, ApprovalRequestOriginV1, BrowserScreenshotMediaReferenceV1, PersistedBackendTargetRefV2 } from '@happier-dev/protocol';
import { readServerIdentityIdFromFeaturesSnapshot } from '@/features/serverFeaturesClient';
import { RPC_METHODS, SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { isMemorySessionSearchHitV1, negotiateMemorySearchV1 } from '@happier-dev/protocol/memory/memorySearch';
import { MemoryWindowV1Schema } from '@happier-dev/protocol/memory/memoryWindow';
import type { MemorySearchResultV1, MemoryWindowV1, SessionStateCapabilitiesV1 } from '@happier-dev/protocol';
import { createSessionStateSyncEngine, type SessionStateMetadataWriteResult } from '@happier-dev/agents/session/state/syncEngine';
import { getActionSpec, type AdmittedActionInputById } from '@happier-dev/protocol/actions/actionSpecs';
import { completeActionResult, settleActionOutput } from '@happier-dev/protocol/actions/executor/resultProjection';
import { resolveSessionStateFieldActionWrite, SESSION_FIELD_NOT_SAVED_V1 } from '@happier-dev/protocol/actions/sessionStateFieldActions';
import { resolveSessionModeKind } from '@happier-dev/agents/sessionModes';
import { createSessionActionSettingsView } from '@/settings/actionsSettingsProvider';
import {
  createMcpActionEnablementWithServerFeatureAvailability,
  resolveMcpVoiceActionTransport,
  isSessionWakeControlAvailable,
  createMcpActionSettingsProvider,
} from '@/mcp/server/createMcpActionEnablement';
import type { ProjectedPluginToolCatalogEntry } from '@/plugins/runtime/toolCatalog';
import type { RuntimeActionSettingsProvider } from '@/settings/actionsSettingsProvider';
import { isSessionBoundMemoryTarget } from '@/mcp/sessionBoundMemoryTarget';
import { isServerProfileHomeIdentity } from '@/server/serverProfiles';
import { createAccountServerActionDeps } from '@/api/accountServerActionDeps';
import { createSessionFollowActionDeps } from '@/api/sessionFollowActionDeps';
import { createSessionFollowSourceKeyPreparationAfterSet } from '@/agent/runtime/session/follow/createSessionFollowSourceKeyPreparationAfterSet';
import { createSessionAccountActionExecutor, sessionActionTargetUnavailable } from '@/mcp/runtime/createSessionAccountActionExecutor';
import { bindToHostedSessionScope, sessionProcessEnvironment } from '@/agent/runtime/lifecycle/hostedSessionScope';
import { readCurrentRunnerAgentStartPolicyV1 } from '@/agent/runtime/session/process/agentRuntimeDaemonServiceAuthorityClient';
import { HAPPIER_AGENT_RUNTIME_DAEMON_SERVICE_AUTHORITY_FILE_ENV_KEY } from '@/daemon/agentRuntime/sessionBridgeAuthorization';
import { createNativeAgentSessionEffectBoundaryError } from '@/agent/runtime/registry/engineRegistry/nativeAgentSessionBoundaryError';
import { writeSessionAgentStatusV1 } from '@happier-dev/protocol/sessions/metadata/sessionDisplaySchemasV1';
import { readSessionMemoryEnabledV1 } from '@happier-dev/protocol/sessions/context/sessionContextV1';
import type { ConnectedAccountAuthenticationActionPorts, CredentialedConnectedAccountAuthenticationHost } from '@/plugins/runtime/connectedAccounts/authenticationHost';

const MCP_SESSION_STATE_CAPABILITIES: SessionStateCapabilitiesV1 = {
  display: {
    title: {
      supported: true,
      happierToProvider: { supported: false },
      providerToHappier: { supported: false },
    },
    bot: { supported: true, happierToProvider: { supported: false }, providerToHappier: { supported: false } },
    botFace: { supported: true, happierToProvider: { supported: false }, providerToHappier: { supported: false } },
  },
};

function resolveLiveClientPermissionMode(client: HappyMcpSessionClient): string | null {
  const mode = client.getPermissionMode?.();
  return typeof mode === 'string' && mode.trim().length > 0 ? mode.trim() : null;
}

/**
 * The active-turn witness is host-owned. Preserve its raw value through the
 * host-only Action context so the canonical strict parser can reject malformed
 * authority rather than treating it as absent and broadening a call.
 */
function resolveLiveClientActiveTurnPermissionWitness(client: HappyMcpSessionClient): unknown {
  try {
    return client.getActiveTurnPermissionWitness?.() ?? null;
  } catch {
    return null;
  }
}

function resolveLiveClientTurnWorkDepth(client: HappyMcpSessionClient, expectedTurnId?: string): number | undefined {
  const witness = resolveLiveClientActiveTurnPermissionWitness(client);
  if (witness && typeof witness === 'object' && 'turnId' in witness && typeof witness.turnId === 'string') {
    if (expectedTurnId !== undefined && witness.turnId !== expectedTurnId) return undefined;
    const depth = client.getHostTurnWorkDepth?.(witness.turnId);
    if (depth !== undefined) return depth;
  } else if (expectedTurnId !== undefined) return undefined;
  return witness && typeof witness === 'object' && 'workDepth' in witness && typeof witness.workDepth === 'number'
    ? witness.workDepth : undefined;
}

function resolveLiveClientBackendTarget(client: HappyMcpSessionClient): PersistedBackendTargetRefV2 | null {
  return client.getBackendTarget?.() ?? null;
}

function resolveLiveClientAgentId(client: HappyMcpSessionClient): string | null {
  const target = resolveLiveClientBackendTarget(client);
  if (target) return resolveExecutionRunPublicBackendId(target);
  const flavor = client.getMetadataSnapshot?.()?.flavor;
  return typeof flavor === 'string' && flavor.trim().length > 0 ? flavor.trim() : null;
}

function resolveLiveClientLocation(client: HappyMcpSessionClient): Readonly<{
  path?: string | null;
  host?: string | null;
  machineId?: string | null;
}> | null {
  return client.getCurrentSessionLocation?.() ?? null;
}

async function writeMcpSessionStateFieldMetadata(params: Readonly<{
  client: HappyMcpSessionClient;
  write: Parameters<NonNullable<ActionExecutorDeps['sessionStateFieldSet']>>[0];
  metadataReason: string;
  checkMetadata?: (metadata: Metadata) => void;
}>): Promise<SessionStateMetadataWriteResult> {
  const engine = createSessionStateSyncEngine({
    capabilities: MCP_SESSION_STATE_CAPABILITIES,
    facet: null,
    metadataPort: {
      update: async (_sessionId, updater) => {
        await Promise.resolve(params.client.updateMetadata((metadata) => {
          params.checkMetadata?.(metadata);
          return updater(metadata) as Metadata;
        }));
        return { ok: true, version: 0 };
      },
    },
  });
  return await engine.writeHappierField({
    sessionId: params.client.sessionId,
    fieldId: params.write.fieldId,
    value: params.write.value,
    reason: 'user-mutation',
    metadataReason: params.metadataReason,
    mirrorToProvider: false,
  });
}

// Native `tools/list` wire projection depends only on the admitted `toolInventory`.
// Keying by WeakMap lets stateless HTTP/relay servers hit the cache across requests
// while automatically releasing superseded inventories.
const cachedNativeListToolsByInventory = new WeakMap<HappierMcpToolInventory, unknown>();
const registrationMapByInventory = new WeakMap<HappierMcpToolInventory, ReadonlyMap<string, HappierMcpToolInventory['registrations'][number]>>();

const FAST_TOOL_PROGRESS_KEEPALIVE_INTERVAL_MS = 15_000;

function getInventoryRegistrationMap(
  inventory: HappierMcpToolInventory,
): ReadonlyMap<string, HappierMcpToolInventory['registrations'][number]> {
  let map = registrationMapByInventory.get(inventory);
  if (!map) {
    map = new Map(inventory.registrations.map((entry) => [entry.tool.name, entry] as const));
    registrationMapByInventory.set(inventory, map);
  }
  return map;
}

function startFastToolProgressKeepalive(context: ServerContext): () => void {
  const request = context.mcpReq;
  const progressToken = request?._meta?.progressToken;
  const sendNotification = request?.notify;
  const signal = request?.signal;
  if (
    (typeof progressToken !== 'string' && typeof progressToken !== 'number')
    || typeof sendNotification !== 'function'
    || signal?.aborted === true
  ) {
    return () => undefined;
  }
  let progress = 0;
  let stopped = false;
  let timer: ReturnType<typeof setInterval> | null = null;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (timer) clearInterval(timer);
    signal?.removeEventListener('abort', stop);
  };
  timer = setInterval(() => {
    progress += 1;
    void sendNotification({
      method: 'notifications/progress',
      params: { progressToken, progress },
    }).catch((error) => {
      stop();
      logger.debug('[happierMCP] Failed to send tool progress keepalive', error);
    });
  }, FAST_TOOL_PROGRESS_KEEPALIVE_INTERVAL_MS);
  timer.unref?.();
  signal?.addEventListener('abort', stop, { once: true });
  return stop;
}

function readFastToolBrowserResultMedia(value: unknown): readonly BrowserScreenshotMediaReferenceV1[] {
  const references = new Map<string, BrowserScreenshotMediaReferenceV1>();
  const visit = (entry: unknown): void => {
    if (!entry || typeof entry !== 'object') return;
    if (Array.isArray(entry)) { entry.forEach(visit); return; }
    const record = entry as Record<string, unknown>;
    if (record.mediaKind === 'image' && typeof record.mediaId === 'string') {
      const parsed = BrowserScreenshotMediaReferenceV1Schema.safeParse(record);
      if (!parsed.success) throw new BrowserMediaUnavailableError();
      const existing = references.get(parsed.data.mediaId);
      if (existing && !isDeepStrictEqual(existing, parsed.data)) throw new BrowserMediaUnavailableError();
      references.set(parsed.data.mediaId, parsed.data);
      return;
    }
    Object.values(record).forEach(visit);
  };
  visit(value);
  return [...references.values()];
}

function augmentFastToolProjectExecutionOutput(requestedActionId: unknown, result: unknown): unknown {
  if (requestedActionId !== 'projects.execution.output.read') return result;
  if (!result || typeof result !== 'object' || Array.isArray(result)) return result;
  const record = result as Record<string, unknown>;
  const parsed = TerminalStreamReadOkResponseSchema.safeParse(
    Object.prototype.hasOwnProperty.call(record, 'ok') ? record : { ok: true, ...record },
  );
  if (!parsed.success) return result;
  const chunks = parsed.data.frames
    .filter((frame): frame is Extract<typeof frame, { t: 'bytes' }> => frame.t === 'bytes')
    .map((frame) => decodeTerminalStreamBytesFrame(frame));
  return {
    ...record,
    text: Buffer.concat(chunks).toString('utf8'),
  };
}

export type CreateHappierMcpServerOptions = Readonly<{
  subscribeToolsChanged?: (listener: () => Promise<void>) => () => void;
  mcpToolCallIdMetaKey?: string;
  happierToolsEnabled?: boolean;
  /** Session transport authentication; does not grant Account-wide Action authority. */
  sessionCredentials?: StoredCredentials | null;
  savedSecretOperationContext?: import('@/settings/secrets/savedSecretOperationContext').SavedSecretOperationContextV1;
  /** Account-scoped Action authority. Existing callers default this from credentials. */
  credentials?: StoredCredentials | null;
  /** Host-owned requester custody, independent of the captured local login file. */
  isCredentialCurrent?: () => boolean | Promise<boolean>;
  authorityScope?: 'account' | 'session';
  sessionList?: ActionExecutorDeps['sessionList'];
  actionsSettingsProvider?: RuntimeActionSettingsProvider;
  accountSettings?: AccountSettings | null;
  getAccountSettings?: (() => AccountSettings | null) | null;
  pluginToolCatalog?: readonly ProjectedPluginToolCatalogEntry[];
  /** Exact caller-owned registry lease for daemonless scoped runtimes. */
  pluginRuntimeRegistryLease?: PluginRuntimeRegistryLease;
  requiredDirectActionIds?: readonly ActionId[];
  toolInventory?: HappierMcpToolInventory;
  sessionInputVia?: 'action' | 'mcp';
  /** Captured containing host/request scope, independent of the Session runtime lifetime. */
  toolExecutionSignal?: AbortSignal;
  /** The owning runtime's selected profile, never Agent-supplied credentials. */
  sessionToolsBridge?: SessionMcpCustomToolsBridge;
  watchSession?: McpWatchSession;
  /** Whether legacy resource subscriptions can outlive an HTTP request. */
  supportsWatchSubscriptions?: boolean;
  /** Internal fast path for pure `tools/list` HTTP/relay requests whose inventory response is already cached. */
  listToolsOnly?: boolean;
  /** Internal fast path for pure `tools/call` HTTP/relay requests reusing a session-local cached executor. */
  toolCallOnly?: boolean;
  /** Strictly session-local cached tool executor paired with `toolCallOnly`. */
  toolExecutor?: ReturnType<typeof createHappierMcpToolExecutor>;
}>;

export type HappierMcpToolExecuteRequest = Readonly<{
  toolName: string;
  args: unknown;
  toolCallId?: string;
  approvalOrigin?: ApprovalRequestOriginV1 | null;
  actionRequestId?: string;
  signal?: AbortSignal;
}>;

function createHappierMcpToolRuntime(
  client: HappyMcpSessionClient,
  opts?: CreateHappierMcpServerOptions,
  hooks?: Readonly<{
    getActionToolNameToId?: () => ReadonlyMap<string, string> | undefined;
  }>,
) {
  const environment = sessionProcessEnvironment();
  const actionInvocation = client.getRunActionInvocation?.();
  const sessionId = client.sessionId;
  const publishHappierSessionTasks = client.publishHappierSessionTasks;
  const toolSurface = actionInvocation?.surface === 'voice' ? 'voice' as const : 'agent' as const;
  const voiceActionTransport = resolveMcpVoiceActionTransport(actionInvocation, environment);
  const credentials = opts?.authorityScope === 'session' ? null : opts?.credentials ?? null;
  const sessionCredentials = opts?.sessionCredentials ?? opts?.credentials ?? null;
  const sessionToolsBridge = opts?.sessionToolsBridge;
  const sessionMetadataSnapshot = client.getMetadataSnapshot?.() ?? null;
  const happierToolsEnabled = opts?.happierToolsEnabled ?? isSessionHappierToolsEnabled(sessionMetadataSnapshot);
  const sessionToolsBootstrap = happierToolsEnabled && sessionToolsBridge?.codeMode?.bootstrap === true;
  const { serverId, serverUrl: serverHttpBaseUrl } = client.getServerBinding();
  const executionSignalStore = new AsyncLocalStorage<AbortSignal | undefined>();
  const staticToolExecutionSignal = opts?.toolExecutionSignal ?? client.getHostTurnAbortSignal?.() ?? undefined;
  const readExecutionSignal = () => executionSignalStore.getStore() ?? staticToolExecutionSignal;
  const isCredentialCurrent = async () => credentials !== null && !readExecutionSignal()?.aborted
    && (!opts?.isCredentialCurrent || await opts.isCredentialCurrent());
  const serverFeaturesSnapshot = client.getServerFeaturesSnapshot?.();
  const serverIdentityId = readServerIdentityIdFromFeaturesSnapshot(serverFeaturesSnapshot) ?? null;
  const actionSettingsProvider = opts?.actionsSettingsProvider ?? createMcpActionSettingsProvider({
    accountSettings: opts?.accountSettings ?? null,
    getAccountSettings: opts?.getAccountSettings ?? null,
    credentials,
    sessionCredentials,
  });
  const sessionActionSettings = createSessionActionSettingsView(actionSettingsProvider,
    () => client.getMetadataSnapshot?.(), toolSurface, client.readCodingPromptBehavior);
  const readActionsSettings = sessionActionSettings.getActionsSettings;
  const readAgentStartPolicy = async (signal?: AbortSignal) => {
    if (credentials) return { sessionAgentSpawnPolicyV1: actionSettingsProvider.getAccountSettings?.()?.sessionAgentSpawnPolicyV1 };
    const executionSignal = readExecutionSignal();
    const policy = await readCurrentRunnerAgentStartPolicyV1(client.sessionId, executionSignal
      ? signal ? AbortSignal.any([executionSignal, signal]) : executionSignal : signal, environment);
    return policy;
  };
  const isActionEnabled = createMcpActionEnablementWithServerFeatureAvailability({
    actionSettingsProvider: sessionActionSettings,
    surface: toolSurface,
    hasAuthenticatedRuntime: sessionCredentials !== null,
    voiceActionTransport,
    authorityScope: opts?.authorityScope,
    sessionToolsBootstrap,
    readAgentId: () => resolveLiveClientAgentId(client),
    readSessionMemoryEnabled: () => readSessionMemoryEnabledV1(client.getMetadataSnapshot?.()),
    readSessionWakeAvailable: () => isSessionWakeControlAvailable(client),
    readServerFeaturesSnapshot: () => client.getServerFeaturesSnapshot?.(),
  });
  /** The Session's own process writes its shared record and Agent state with the Session key. */
  const sessionStateFieldSet: NonNullable<ActionExecutorDeps['sessionStateFieldSet']> = async (write) => {
    const { sessionId, value, fieldId } = write;
    const normalizedSessionId = String(sessionId ?? '').trim();
    if (!normalizedSessionId) {
      return { ok: false as const, errorCode: 'invalid_parameters' as const, error: 'invalid_parameters' as const };
    }
    if (fieldId === 'display.title' && !value.trim()) {
      return { ok: false as const, errorCode: 'invalid_parameters' as const, error: 'invalid_parameters' as const };
    }
    if (normalizedSessionId !== client.sessionId) {
      return { ok: false as const, errorCode: 'not_authenticated' as const, error: 'not_authenticated' as const };
    }

    try {
      if ((write.fieldId === 'display.statusReason' || write.fieldId === 'display.statusProgress')
        && client.updateSessionKeyRuntimeAgentState && client.hasOwnerMetadataAuthority?.() === false) {
        // The person's private part, where these are kept otherwise, can't be opened here.
        const setAt = Date.now();
        const version = await client.updateSessionKeyRuntimeAgentState(state => writeSessionAgentStatusV1(state, write, setAt));
        return { ok: true as const, sessionId: normalizedSessionId, version,
          ...(write.fieldId === 'display.statusReason' ? { reason: write.value } : { progress: write.value === 'clear' ? null : write.value }) };
      }
      const result = await writeMcpSessionStateFieldMetadata({
        client,
        write,
        metadataReason: `mcp-${write.actionId}`,
        checkMetadata: createSessionAgentTitleWriteGuard(write, () => actionSettingsProvider.getAccountSettings?.(), client.readCodingPromptBehavior),
      });
      if (!result.ok) {
        if (result.reason === 'unsupported') return SESSION_FIELD_NOT_SAVED_V1;
        return { ok: false as const, errorCode: 'metadata_update_failed' as const, error: 'metadata_update_failed' as const };
      }
    } catch (error) {
      if (error instanceof SessionAgentTitleUpdateDenied) {
        return { ok: false as const, errorCode: error.code, error: error.code };
      }
      // The Bot mark also keeps the person's memory choice, which is in their private part.
      if (error instanceof Error && 'code' in error && error.code === 'metadata_privacy_upgrade_required') return SESSION_FIELD_NOT_SAVED_V1;
      logger.debug('[mcp] Failed to update registered metadata via session-scoped bridge', {
        sessionId: normalizedSessionId,
        error,
      });
      return { ok: false as const, errorCode: 'metadata_update_failed' as const, error: 'metadata_update_failed' as const };
    }

    return {
      ok: true as const,
      sessionId: normalizedSessionId,
      ...(fieldId === 'display.title' ? { title: value } : fieldId === 'display.botFace' ? { face: value } : { bot: value }),
      metadataUpdated: true as const,
    };
  };
  const cryptoContext = resolveSessionMetadataCryptoFromCredentials(sessionCredentials);
  // The Board is Session-placed. It needs this Session's
  // transport credentials and its stored-content material, not Account
  // authority: a Session-scoped runtime (a Runner) holds no Account
  // credentials, and its live Session client is the only holder of the key.
  // The material answers for the bound Session only, so another Session keeps
  // the credential resolution, which fails closed without Account material.
  const sessionContentCredentials = credentials ?? sessionCredentials;
  const daemonAuthorityPath = environment[HAPPIER_AGENT_RUNTIME_DAEMON_SERVICE_AUTHORITY_FILE_ENV_KEY];
  const resolveExactSessionEncryptionMaterial = (
    requestedSessionId: string,
  ): SessionTransportEncryptionMaterial | null => {
    if (requestedSessionId !== client.sessionId) return null;
    const stored = client.getStoredContentEncryptionContext?.();
    if (!stored) return null;
    if (stored.mode === 'plain') return { mode: 'plain' };
    return stored.ctx?.encryptionVariant === 'dataKey'
      ? { mode: 'e2ee', dataEncryptionKey: stored.ctx.encryptionKey }
      : null;
  };

  // Only the host-only Action-context arm supplies options; every other method
  // keeps the plain two-argument local invocation it has always used rather than
  // widening the call with an absent third argument.
  const sessionScopedRpc = async (
    method: string,
    params: unknown,
    options?: Parameters<HappyMcpSessionClient['rpcHandlerManager']['invokeLocal']>[2],
  ) => await (options === undefined
    ? client.rpcHandlerManager.invokeLocal(method, params)
    : client.rpcHandlerManager.invokeLocal(method, params, options));
  const resolveAgentCallerPermissionMode = (metadata?: Metadata | null) => resolveLiveClientPermissionMode(client)
    ?? resolvePermissionIntentFromMetadataSnapshot({
      metadata: metadata === undefined ? client.getMetadataSnapshot?.() : metadata,
    })?.intent
    ?? null;
  const sessionLocation = resolveLiveClientLocation(client);
  const readSessionWorkspace = () => {
    const liveLocation = resolveLiveClientLocation(client) ?? sessionLocation;
    const liveServerIdentityId = readServerIdentityIdFromFeaturesSnapshot(client.getServerFeaturesSnapshot?.()) ?? serverIdentityId;
    const projectAccountRows = getActiveProjectAccountRowsSnapshot();
    return resolveSessionDefaultWorkspaceAddress({
      serverId,
      serverIdentityId: liveServerIdentityId,
      metadata: client.getMetadataSnapshot?.() ?? sessionMetadataSnapshot,
      machineId: liveLocation?.machineId ?? null,
      rootPath: liveLocation?.path ?? null,
      workspaceRefs: projectAccountRows?.workspaceRefs,
      workspaceRefsScopeKey: projectAccountRows?.scopeKey ?? null,
    });
  };
  const readRequiredDirectActionIds = (sessionWorkspace?: ReturnType<typeof readSessionWorkspace>) => {
    const liveLocation = resolveLiveClientLocation(client) ?? sessionLocation;
    const effectiveWorkspace = sessionWorkspace === undefined ? readSessionWorkspace() : sessionWorkspace;
    return mergeRequiredDirectActionIds(
      opts?.requiredDirectActionIds,
      resolveProjectComputeDirectActionIds({
        surface: toolSurface,
        sessionRootPath: liveLocation?.path ?? null,
        sessionWorkspace: effectiveWorkspace,
      }),
    );
  };
  const rawSession = sessionMetadataSnapshot || sessionLocation
    ? {
        ...(sessionMetadataSnapshot ? { metadata: sessionMetadataSnapshot } : {}),
        ...(typeof sessionLocation?.path === 'string' ? { path: sessionLocation.path } : {}),
        ...(typeof sessionLocation?.host === 'string' ? { host: sessionLocation.host } : {}),
        ...(typeof sessionLocation?.machineId === 'string' ? { machineId: sessionLocation.machineId } : {}),
      }
    : null;
  const executionRuns = {
    start: async (
      request: unknown,
      localActionContext?: RpcLocalActionContext,
    ) =>
      normalizeExecutionRunRpcPayload(
        await (localActionContext
          ? sessionScopedRpc('execution.run.start', request, { localActionContext })
          : client.executionRuns?.start?.(request) ?? sessionScopedRpc('execution.run.start', request)),
        { executionRunStart: true },
      ),
    list: async (request: unknown, options?: Parameters<HappyMcpSessionClient['rpcHandlerManager']['invokeLocal']>[2]) =>
      normalizeExecutionRunRpcPayload(await (options?.localActionContext
        ? sessionScopedRpc('execution.run.list', request, options)
        : client.executionRuns?.list?.(request) ?? sessionScopedRpc('execution.run.list', request, options))),
    get: async (request: unknown, options?: Parameters<HappyMcpSessionClient['rpcHandlerManager']['invokeLocal']>[2]) =>
      normalizeExecutionRunRpcPayload(await (options?.localActionContext
        ? sessionScopedRpc('execution.run.get', request, options)
        : client.executionRuns?.get?.(request) ?? sessionScopedRpc('execution.run.get', request, options))),
    stop: async (request: unknown) =>
      normalizeExecutionRunRpcPayload(
        await (client.executionRuns?.stop?.(request) ?? sessionScopedRpc('execution.run.stop', request)),
      ),
    action: async (request: unknown, localActionContext?: RpcLocalActionContext) =>
      normalizeExecutionRunRpcPayload(
        await (localActionContext
          ? sessionScopedRpc('execution.run.action', request, { localActionContext })
          : client.executionRuns?.action?.(request) ?? sessionScopedRpc('execution.run.action', request)),
      ),
    // The Session host continues its own Run here; another Session's Run is asked over its transport.
    send: async (request: unknown, localActionContext?: RpcLocalActionContext) =>
      normalizeExecutionRunRpcPayload(await sessionScopedRpc('execution.run.send', request, { localActionContext })),
    streamStart: async (request: unknown, localActionContext?: RpcLocalActionContext) =>
      normalizeExecutionRunRpcPayload(await sessionScopedRpc('execution.run.stream.start', request, { localActionContext })),
    wait: async (request: unknown, options?: HostedRunWaitOptions) =>
      // Wait already returns the canonical observation union. Generic service
      // normalization strips its `ok` discriminant and loses a completed result.
      await (client.executionRuns?.wait?.(request, options)
        ?? sessionScopedRpc('execution.run.wait', request, options)),
  };
  const executionRunScopeMismatch = () => ({
    ok: false as const,
    errorCode: 'execution_run_scope_mismatch' as const,
    error: 'The session-bound MCP bridge cannot operate on a different or detached execution-run scope',
  });
  const runForBoundSession = async <T>(
    requestedSessionId: string | null,
    operation: () => Promise<T>,
  ): Promise<T | ReturnType<typeof executionRunScopeMismatch>> => {
    if (requestedSessionId !== client.sessionId) return executionRunScopeMismatch();
    return await operation();
  };
  const executionRunStartRpc = async (
    sessionId: string | null,
    request: unknown,
    actionOptions?: Parameters<NonNullable<ActionExecutorDeps['executionRunStart']>>[2],
  ) => {
    const hasCausalPermissionAuthority = Boolean(
      actionOptions
      && Object.prototype.hasOwnProperty.call(actionOptions, 'causalPermissionAuthority'),
    );
    const actionRequestAttributionV1 = actionOptions?.runtimeAccountContext?.actionRequestAttributionV1;
    return await runForBoundSession(
      sessionId,
      async () => await executionRuns.start(
        request,
        hasCausalPermissionAuthority || actionOptions?.workDepth !== undefined
          || actionOptions?.workspaceWrites !== undefined || actionOptions?.startedCrewRow !== undefined
          || actionRequestAttributionV1 !== undefined
          ? {
              surface: toolSurface,
              callerPermissionMode: resolveAgentCallerPermissionMode(),
              causalPermissionAuthority: actionOptions?.causalPermissionAuthority ?? null,
              ...(actionRequestAttributionV1 ? { actionRequestAttributionV1 } : {}),
              ...(actionOptions?.agentStartContext ? { agentStartContext: actionOptions.agentStartContext } : {}),
              ...(actionOptions?.workDepth !== undefined ? { agentStartWorkDepth: actionOptions.workDepth } : {}),
              ...(actionOptions?.workspaceWrites !== undefined ? { agentStartWorkspaceWrites: actionOptions.workspaceWrites } : {}),
              ...(actionOptions?.startedCrewRow ? { startedCrewRunRow: actionOptions.startedCrewRow, startedCrewRunRole: actionOptions.startedCrewRole } : {}),
              ...(actionOptions?.sessionAgentSpawnPolicyV1 !== undefined ? { sessionAgentSpawnPolicyV1: actionOptions.sessionAgentSpawnPolicyV1 } : {}),
            }
          : undefined,
      ),
    );
  };

  /** This Session's Run takes its next turn for the person whose work asks for it. */
  const readRunTurnContext = (actionOptions?: Parameters<NonNullable<ActionExecutorDeps['executionRunAction']>>[2]): RpcLocalActionContext | undefined => {
    const actionRequestAttributionV1 = actionOptions?.runtimeAccountContext?.actionRequestAttributionV1;
    return actionRequestAttributionV1 ? { actionRequestAttributionV1, authority: 'account_automation',
      // What this turn was admitted for goes along, never what the Run's first turn was.
      ...(actionOptions?.causalPermissionAuthority !== undefined ? { causalPermissionAuthority: actionOptions.causalPermissionAuthority } : {}),
      ...(actionOptions?.effectiveCallerPermissionMode !== undefined ? { callerPermissionMode: actionOptions.effectiveCallerPermissionMode } : {}),
    } : undefined;
  };

  /** The bound Session's host observes Runs for the requester of this admitted turn. */
  const readRunObservationOptions = (options?: Parameters<NonNullable<ActionExecutorDeps['executionRunWait']>>[2]) => {
    const caller = options?.actionCaller;
    const actionRequestAttributionV1 = options?.runtimeAccountContext?.actionRequestAttributionV1;
    const localActionContext = toolSurface === 'agent' && actionRequestAttributionV1?.requester
      && caller?.kind === 'session' && caller.sessionId === client.sessionId
      ? { surface: 'agent' as const, actionCaller: caller, actionRequestAttributionV1 }
      : undefined;
    return !localActionContext && !options?.signal && !options?.onSnapshot ? undefined : {
      ...(localActionContext ? { localActionContext } : {}),
      ...(options?.signal ? { signal: options.signal } : {}),
      ...(options?.onSnapshot ? { onSnapshot: options.onSnapshot } : {}),
    };
  };

  const machineAdmissionTransport = client.getMachineAdmissionTransport?.();
  const { projectWorkerAction: projectWorkerAccountAction, ...accountServerActionPorts } = credentials
    ? createAccountServerActionDeps({
        token: credentials.token,
        credentials,
        isCredentialCurrent,
        serverId,
        serverHttpBaseUrl,
        ...(serverIdentityId ? { serverIdentityId } : {}),
        ...(client.getServerFeaturesSnapshot
          ? { resolveServerFeaturesSnapshot: () => client.getServerFeaturesSnapshot?.() }
          : {}),
      })
    : {};
  // These Action ports invoke the same ingress that handles direct Session tools.
  let boundSessionToolActionsPromise:
    Promise<ReturnType<typeof import('./runtime/sessionToolActions').bindSessionToolActions>> | undefined;
  const sessionToolActions = sessionToolsBootstrap && sessionToolsBridge
    ? () => (boundSessionToolActionsPromise ??= import('./runtime/sessionToolActions').then(({ bindSessionToolActions }) =>
      bindSessionToolActions({
        bridge: sessionToolsBridge, sessionId, execute: (...args) => actionToolBridge.executeActionByToolName(...args),
      })).catch((error) => {
        boundSessionToolActionsPromise = undefined;
        throw error;
      }))
    : undefined;
  const createHarness = (connectedAccountAuthenticationHost?: ConnectedAccountAuthenticationActionPorts): ReturnType<typeof createCliActionExecutorHarness> => createCliActionExecutorHarness(
    {
      actionsSettingsProvider: actionSettingsProvider,
      ...(connectedAccountAuthenticationHost ? { connectedAccountAuthenticationHost } : {}),
      savedSecretOperationContext: connectedAccountAuthenticationHost?.savedSecretOperationContext ?? opts?.savedSecretOperationContext,
      ...(!credentials ? { readAgentStartPolicy: (signal?: AbortSignal) =>
        readCurrentRunnerAgentStartPolicyV1(client.sessionId, signal, environment) } : {}),
      token: sessionCredentials?.token ?? '',
      ...(credentials ? { credentials } : {}),
      ...(sessionContentCredentials ? { sessionContentCredentials, resolveExactSessionEncryptionMaterial } : {}),
      sessionId: client.sessionId,
      ...(client.runtimeActionMachineId ? { runtimeActionMachineId: client.runtimeActionMachineId } : {}),
      ...(client.postAgentDiscussionMessage ? {
        postAgentDiscussionMessage: async (request, options) => {
          if (request.sessionId !== client.sessionId) return { v: 1 as const, ok: false as const, error: 'discussion_post_denied' as const };
          if (options?.approvedActionReplay) return DiscussionAgentPublisherResponseV1Schema.parse(await sessionScopedRpc(
            SESSION_RPC_METHODS.DISCUSSION_AGENT_POST_V1, { request, approvedActionReplay: options.approvedActionReplay },
            options.signal ? { signal: options.signal } : undefined));
          if (request.attachmentSources?.length) {
            // The actual Session host owns Machine paths and signed byte publication.
            const witness = client.getActiveTurnAdmissionWitness?.();
            if (!witness) return { v: 1 as const, ok: false as const, error: 'discussion_post_denied' as const };
            return DiscussionAgentPublisherResponseV1Schema.parse(await sessionScopedRpc(SESSION_RPC_METHODS.DISCUSSION_AGENT_POST_V1,
              { request, witness: projectAgentRuntimeDaemonServiceTurnWitnessV1(witness) }, options?.signal ? { signal: options.signal } : undefined));
          }
          const publication = prepareActiveDiscussionAgentPublication({ session: client,
            serverIdentityId: readServerIdentityIdFromFeaturesSnapshot(client.getServerFeaturesSnapshot?.()), request });
          if (!publication) return { v: 1 as const, ok: false as const, error: 'discussion_post_denied' as const };
          return await client.postAgentDiscussionMessage!(publication, options);
        },
      } : {}),
      ...(client.mutateSessionMessageReply && client.publishSessionMessageReply ? {
        sessionMessageReplyPublisher: {
          sessionId: client.sessionId,
          mutateSessionMessageReply: (input, options) => client.mutateSessionMessageReply!(input, options),
          publishSessionMessageReply: (input, options) => client.publishSessionMessageReply!(input, options),
        },
      } : {}),
      invokeBoundSessionRpc: async (method, input, signal, origin) => await sessionScopedRpc(
        method,
        input,
        signal || origin ? {
          ...(signal ? { signal } : {}),
          ...(origin ? { rpcContext: { callerAuthority: 'account_automation' as const, sessionActionOrigin: origin } } : {}),
        } : undefined,
      ),
      ...(client.enqueueSessionEventCommitted ? {
        postSessionUpdate: (report: SessionUpdatePostInputV1, eventId?: string) => client.enqueueSessionEventCommitted!({ type: 'worker-report', ...report }, eventId),
      } : {}),
      ...cryptoContext,
      rawSession,
      getCurrentSessionBackendTarget: () => resolveLiveClientBackendTarget(client),
      getCurrentSessionMetadata: () => client.getMetadataSnapshot?.() ?? null,
      getCurrentSessionProjectKey: () => client.getProjectKey?.(),
      ...(client.getSessionRoleContext ? { getSessionRoleContext: () => client.getSessionRoleContext!() } : {}),
      ...(client.getCurrentSessionSkillItems ? { getCurrentSessionSkillItems: () => client.getCurrentSessionSkillItems!() } : {}),
      ...(client.getCurrentResolvedRoles ? { getCurrentResolvedRoles: () => client.getCurrentResolvedRoles!() } : {}),
      ...(client.readRoleSources ? { readRoleSources: (signal, options) => client.readRoleSources!(signal, options) } : {}),
      ...(client.getCurrentWorkspaceWrites ? { getCurrentWorkspaceWrites: () => client.getCurrentWorkspaceWrites!() } : {}),
      ...(client.prepareWorkspaceWritesPolicy ? { prepareWorkspaceWritesPolicy: (workspaceWrites, context) => client.prepareWorkspaceWritesPolicy!(workspaceWrites, context) } : {}),
      ...(client.enqueueRegisteredSessionStateFieldMutation ? {
        stageWorkStateMutation: async (mutation) => { await client.enqueueRegisteredSessionStateFieldMutation!(mutation); },
        stageSessionStateMutation: async (mutation) => { await client.enqueueRegisteredSessionStateFieldMutation!(mutation); },
      } : {}),
      getCurrentSessionWorkDepth: () => client.getWorkDepth?.(),
      ...(client.getAgentStartRunCaller ? { getAgentStartRunCaller: () => client.getAgentStartRunCaller!() } : {}),
      // U6 owns the exact active SessionTurn facts; read by witness identity, never mutable metadata.
      getCurrentTurnWorkDepth: (expectedTurnId) => resolveLiveClientTurnWorkDepth(client, expectedTurnId),
      serverId,
      ...(serverIdentityId ? { serverIdentityId } : {}),
      serverHttpBaseUrl,
      ...(machineAdmissionTransport ? { machineAdmissionTransport } : {}),
      ...(projectWorkerAccountAction ? { projectWorkerAccountAction } : {}),
      ...(client.getServerFeaturesSnapshot
        ? { resolveServerFeaturesSnapshot: () => client.getServerFeaturesSnapshot?.() }
        : {}),
    },
    {
      invokeContributedAction: async (request) => localExecutor.invokeContributedAction(request),
      ...(credentials
        ? {
            ...accountServerActionPorts,
            ...createSessionFollowActionDeps({
              token: credentials.token,
              credentials,
              isCredentialCurrent,
              serverId,
              serverHttpBaseUrl,
              ...(serverIdentityId ? { serverIdentityId } : {}),
              prepareSourceKeyAfterSet: createSessionFollowSourceKeyPreparationAfterSet({
                credentials,
                serverHttpBaseUrl,
                ...(serverIdentityId ? { serverIdentityId } : {}),
                ...(client.getServerFeaturesSnapshot
                  ? { resolveServerFeaturesSnapshot: () => client.getServerFeaturesSnapshot?.() }
                  : {}),
              }),
            }),
          }
        : {}),
      sessionActionConfirmation: async (request) => {
        if (!client.confirmSessionAction) return null;
        if (client.getSessionActionConfirmationBinding) {
          return await client.confirmSessionAction(request, client.getSessionActionConfirmationBinding());
        }
        const witness = client.getActiveTurnPermissionWitness?.();
        const lifetimeSignal = client.getRuntimeLifetimeSignal?.();
        return await client.confirmSessionAction(request, witness && lifetimeSignal ? {
          turnId: witness.turnId,
          lifetimeSignal,
          isCurrent: () => client.getRuntimeLifetimeSignal?.() === lifetimeSignal
            && client.getActiveTurnPermissionWitness?.()?.turnId === witness.turnId,
        } : null);
      },
      ...(client.sessionWakeControl ? { sessionWakeControl: client.sessionWakeControl } : {}),
      ...(publishHappierSessionTasks ? {
        sessionTasksSet: async (input, options) => {
          try {
            await publishHappierSessionTasks(input.items, options?.signal);
            return { sessionId };
          } catch {
            const errorCode = options?.signal?.aborted ? 'cancelled' : 'metadata_update_failed';
            return { ok: false, errorCode, error: errorCode };
          }
        },
      } satisfies Pick<ActionExecutorDeps, 'sessionTasksSet'> : {}),
      sessionStateFieldSet,
      executionRunStart: executionRunStartRpc,
      // Like the registered Run executor, this in-process adapter calls the
      // current V2 owner directly. Only remote transports need negotiation;
      // the Session runner has no daemon-local capability catalog to probe.
      executionRunCheckProtocolV2: async (sessionId) => await runForBoundSession(sessionId, async () => ({ ok: true as const })),
      executionRunList: async (sessionId, request, options) => await runForBoundSession(sessionId, async () =>
        await executionRuns.list(request, readRunObservationOptions(options))),
      executionRunGet: async (sessionId, request, options) => await runForBoundSession(sessionId, async () =>
        await executionRuns.get(request, readRunObservationOptions(options))),
      executionRunStop: async (sessionId, request) => await runForBoundSession(sessionId, async () => await executionRuns.stop(request)),
      executionRunAction: async (sessionId, request, options) => await runForBoundSession(sessionId, async () =>
        await executionRuns.action(request, readRunTurnContext(options))),
      detachedExecutionRunSend: async (sessionId, request, options) => await runForBoundSession(sessionId, async () =>
        await executionRuns.send({ ...request, sessionId }, readRunTurnContext(options))),
      executionRunStreamStart: async (sessionId, request, options) => await runForBoundSession(sessionId, async () =>
        await executionRuns.streamStart(request, readRunTurnContext(options))),
      executionRunWait: async (sessionId, request, options) => await runForBoundSession(sessionId, async () =>
        await executionRuns.wait(request, readRunObservationOptions(options))),

      ...(opts?.sessionList ? { sessionList: opts.sessionList } : {}),
      ...(client.readAdmittedSkill ? { skillsRead: client.readAdmittedSkill } : {}),

      ...(!credentials || daemonAuthorityPath
        ? {
          // Review admission shares discovery's daemon inventory. An Account
          // credential in the runner does not carry the daemon's registry lease.
          reviewEnginesList: async (input, context) => {
            // This bridge carries a Session witness, so it only serves that Session's inventory.
            const target = context?.externalActionTarget;
            if (input.sessionId !== sessionId || input.machineId !== undefined || context?.admittedMachineTarget
              || (target && (target.kind !== 'session' || target.sessionId !== sessionId))) {
              throw createActionExecuteFailureError({ ok: false, errorCode: 'target_mismatch', error: 'target_mismatch' });
            }
            if (context?.serverId && context.serverId !== serverId && !await isServerProfileHomeIdentity(serverId, context.serverId)) {
              throw createActionExecuteFailureError({ ok: false, errorCode: 'server_target_mismatch', error: 'server_target_mismatch' });
            }
            const outcome = await accountExecutor.execute(REVIEW_ENGINES_LIST_ACTION_ID_V1, input, {
              surface: toolSurface, signal: context?.signal,
            });
            if (!outcome.ok) throw createActionExecuteFailureError(outcome);
            const { ReviewEngineInventorySchema } = await import('@happier-dev/protocol/reviews/reviewEngines');
            return ReviewEngineInventorySchema.parse(outcome.result);
          },
        }
        : {}),
      ...(credentials
        ? {}
        : {
          agentsBackendsList: async (input) => {
            const outcome = await accountExecutor.execute('agents.backends.list', input, { surface: toolSurface });
            if (!outcome.ok) throw Object.assign(new Error(outcome.errorCode), { code: outcome.errorCode });
            const { PUBLIC_ACTION_OUTPUT_SCHEMAS } = await import('@happier-dev/protocol/actions/actionSpecs');
            return PUBLIC_ACTION_OUTPUT_SCHEMAS['agents.backends.list'].parse(outcome.result);
          },
          // Compatibility MCP clients without Account credentials can only reach
          // the daemon already bound to their session. Authenticated callers keep
          // the canonical machine-aware dependencies from createCliActionDeps.
          daemonMemorySearch: async ({ query, signal }): Promise<MemorySearchResultV1> => {
            const result = await negotiateMemorySearchV1({
              query,
              // This bridge has Session transport, not Account document-read authority.
              readDocumentSearchSupport: async () => false,
              readProjectSearchSupport: async () => false,
              search: async (request) => await sessionScopedRpc(RPC_METHODS.DAEMON_MEMORY_SEARCH, request),
              ...(signal ? { signal } : {}),
            });
            return result.ok
              ? {
                  ...result,
                  hits: result.hits.filter((hit) => isMemorySessionSearchHitV1(hit) && isSessionBoundMemoryTarget({
                    boundSessionId: client.sessionId,
                    requestedSessionId: hit.sessionId,
                  })),
                }
              : result;
          },
          daemonMemoryGetWindow: async (request): Promise<MemoryWindowV1> => {
            if (request.source !== undefined) throw Object.assign(
              new Error('Native memory windows require authenticated Machine access'), { code: 'not_authenticated' as const });
            const { sessionId, seqFrom, seqTo } = request;
            if (!isSessionBoundMemoryTarget({
              boundSessionId: client.sessionId,
              requestedSessionId: sessionId,
            })) {
              throw Object.assign(
                new Error('Memory window access is limited to the MCP-bound Session'),
                { code: 'not_authenticated' as const },
              );
            }
            const res = await sessionScopedRpc(RPC_METHODS.DAEMON_MEMORY_GET_WINDOW, { v: 1, sessionId, seqFrom, seqTo });
            return MemoryWindowV1Schema.parse(res);
          },
          daemonMemoryEnsureUpToDate: async ({ sessionId }) =>
            await sessionScopedRpc(RPC_METHODS.DAEMON_MEMORY_ENSURE_UP_TO_DATE, sessionId ? { sessionId } : {}),
        }),

      resetGlobalVoiceAgent: async () => {},
      isActionEnabled,
      ...(sessionToolActions ? {
        sessionToolsSearch: async (input, context) => (await sessionToolActions()).sessionToolsSearch(input, context),
        sessionToolsDescribe: async (input, context) => (await sessionToolActions()).sessionToolsDescribe(input, context),
        sessionToolsCall: async (input, context) => (await sessionToolActions()).sessionToolsCall(input, context),
      } : {}),
    },
  );

  // Tool inventory requests share this server composition without executing an
  // Action. Build the executor only when dispatch needs its bound ports.
  let harness: ReturnType<typeof createHarness> | undefined;
  const readHarness = bindToHostedSessionScope(() => harness ??= createHarness());
  const scopedPluginRuntimeRegistryLease = opts?.pluginRuntimeRegistryLease;
  const boundCallerSessionId = client.sessionId.trim();
  const unavailableInitiatingCaller = (reason: Parameters<typeof sessionActionTargetUnavailable>[0]) => ({
    ok: false as const,
    result: { ...sessionActionTargetUnavailable(reason), failureCause: {
      phase: 'mcp.caller_admission', errorClass: 'Error' as const, errorCode: 'target_unavailable', httpStatus: null,
    } },
  });
  const resolveInitiatingActionCaller = (witness = client.getActiveTurnAdmissionWitness?.()) => {
    if (client.getActiveTurnAdmissionWitness && !witness) return unavailableInitiatingCaller('turn_witness_absent');
    if (actionInvocation?.surface === 'voice' && actionInvocation.caller.kind === 'host') {
      return { ok: true as const, caller: actionInvocation.caller };
    }
    if (witness?.nativeRealtimeAdmission) {
      const admission = NativeRealtimeInputAdmissionV1Schema.safeParse(witness.nativeRealtimeAdmission);
      const caller = AgentStartSessionCallerV1Schema.safeParse(witness.agentStartCaller);
      return admission.success && caller.success && caller.data.sessionId === boundCallerSessionId
        && caller.data.turnDepth === 0 && witness.inputId === admission.data.admissionId
        && witness.turnId.trim().length > 0 && witness.userMessageSeq === null && witness.userMessageSeqs.length === 0
        && witness.signal && !witness.signal.aborted
        ? { ok: true as const, caller: caller.data }
        : unavailableInitiatingCaller('native_realtime_caller_invalid');
    }
    // The admitted input already carries the host's caller, including its depth.
    // Older hosts without that projection retain their existing depth adapter.
    const caller = AgentStartSessionCallerV1Schema.safeParse(witness?.agentStartCaller !== undefined
      ? witness.agentStartCaller : { kind: 'session', sessionId: boundCallerSessionId,
      starterDepth: client.getWorkDepth?.(), turnDepth: resolveLiveClientTurnWorkDepth(client) });
    return caller.success && caller.data.sessionId === boundCallerSessionId
      ? { ok: true as const, caller: caller.data }
      : unavailableInitiatingCaller('turn_witness_projection_invalid');
  };
  const getInitiatingActionCaller = () => {
    const admission = resolveInitiatingActionCaller();
    return admission.ok ? admission.caller : null;
  };
  // Built-in Session effects and contributed Actions consume the same live
  // host caller. The plugin adapter alone stamps only its remote requests.
  const sessionActionExecutor = {
    execute: async (actionId: ActionId, input: unknown, context?: ActionExecutorContext) => {
      const admission = resolveInitiatingActionCaller();
      if (!admission.ok) return admission.result;
      return await readHarness().executor.execute(actionId, input, { ...context, actionCaller: admission.caller });
    },
  };
  const executeInCurrentProcess: NonNullable<Parameters<typeof createDaemonPluginActionExecutor>[0]['executeInCurrentProcess']> =
    async (actionId, input, context) => {
      if (!credentials) return { matched: false };
      const admission = resolveInitiatingActionCaller();
      if (!admission.ok) return { matched: true, result: admission.result };
      const { deps, resolveContext } = readHarness();
      const { executeAccountPluginAction } = await import('@/session/actions/executeAccountPluginAction');
      return await executeAccountPluginAction({
          host: { ...cryptoContext, credentials,
            serverId, serverHttpBaseUrl, isCredentialCurrent },
          deps, resolveContext, actionId, input,
          context: { ...context, actionCaller: admission.caller },
          ...(scopedPluginRuntimeRegistryLease?.accountRuntime
            ? { accountRuntime: scopedPluginRuntimeRegistryLease.accountRuntime } : {}),
        });
    };
  const localExecutor = scopedPluginRuntimeRegistryLease
    ? createPluginActionExecutor({
        base: sessionActionExecutor,
        executeInCurrentProcess,
        getInitiatingActionCaller,
        ...(boundCallerSessionId ? { startedBy: 'agent' as const } : {}),
        requestPluginActionExecution: async (request, options, invocation) => {
          const admission = resolveInitiatingActionCaller();
          if (!admission.ok) return { matched: true, result: admission.result };
          const { executeContributedAction } = await import('@/plugins/runtime/invocation/actions/executeContributedAction');
          return await executeContributedAction({
            runtimeRegistry: scopedPluginRuntimeRegistryLease.registry,
            actionId: request.actionId,
            input: request.input,
            actionsSettings: actionSettingsProvider.getActionsSettings(),
            approvalContext: {
              ...invocation?.context,
              surface: request.surface,
              authority: 'account_automation',
              actionCaller: admission.caller,
            },
            ...(request.requiredDangerLevel ? { requiredDangerLevel: request.requiredDangerLevel } : {}),
            ...(request.expectedContributorOccurrenceId
              ? { expectedContributorOccurrenceId: request.expectedContributorOccurrenceId }
              : {}),
            context: {
              surface: request.surface,
              // The client is bound by the Session host; request targets and surfaces do not establish provenance.
              initiatingActionCaller: admission.caller,
              ...(request.startedBy ? { startedBy: request.startedBy } : {}),
              ...(request.defaultSessionId ? { defaultSessionId: request.defaultSessionId } : {}),
              ...(request.actionRequestId ? { actionRequestId: request.actionRequestId } : {}),
              ...(options?.signal ? { signal: options.signal } : {}),
            },
          });
        },
      })
    : createDaemonPluginActionExecutor({ base: sessionActionExecutor, executeInCurrentProcess,
        getInitiatingActionCaller,
        ...(boundCallerSessionId ? { startedBy: 'agent' } : {}),
      });
  const authenticationHost = credentials ? scopedPluginRuntimeRegistryLease?.registry.connectedAccountAuthenticationHost : undefined;
  const authenticationInvocation = new AsyncLocalStorage<{ host: CredentialedConnectedAccountAuthenticationHost | null }>();
  const readAdmittedAuthenticationHost = () => {
    const host = authenticationInvocation.getStore()?.host;
    if (!host) throw Object.assign(new Error('Connected Account Action scope retired'), { code: 'scope-retired' as const });
    return host;
  };
  const savedSecretOperationContext = authenticationHost?.savedSecretOperationContext;
  let authenticationHarness: ReturnType<typeof createHarness> | undefined;
  const readAuthenticationHarness = bindToHostedSessionScope(() => authenticationHarness ??= createHarness({
    ...(savedSecretOperationContext ? { savedSecretOperationContext } : {}),
    authenticationCommand: (...args) => readAdmittedAuthenticationHost().authenticationCommand(...args),
    controlCommand: (...args) => readAdmittedAuthenticationHost().controlCommand(...args),
    observeQuota: (...args) => readAdmittedAuthenticationHost().observeQuota(...args),
  }));
  const accountExecutor = createSessionAccountActionExecutor({ base: localExecutor, client, hasAccountAuthority: credentials !== null,
    hasSessionReader: Boolean(opts?.sessionList),
    writeOwnSessionField: async (actionId, input, context) => {
      const admission = resolveInitiatingActionCaller();
      if (!admission.ok) return admission.result;
      const parsed = getActionSpec(actionId).inputSchema.parse(input) as AdmittedActionInputById[typeof actionId];
      const result = await sessionStateFieldSet({ context: { ...context, actionCaller: admission.caller }, actionId, sessionId: client.sessionId,
        ...resolveSessionStateFieldActionWrite(actionId, parsed) });
      return settleActionOutput(actionId, completeActionResult(result));
    },
    ...(authenticationHost ? { executeInCurrentProcess: (actionId: ActionId, input: unknown, context?: ActionExecutorContext) =>
      authenticationHost.executeAction(actionId, input, context, async (id, operands, admittedContext, host) => {
        const admission = resolveInitiatingActionCaller();
        if (!admission.ok) return admission.result;
        const invocationContext = { ...admittedContext, actionCaller: admission.caller };
        if (host.savedSecretOperationContext !== savedSecretOperationContext) {
          return await createHarness(host).executor.execute(id, operands, invocationContext);
        }
        // The MCP runtime owns the graph. The selected attempt, caller and
        // signal belong to this execution and are resolved again on every call.
        const invocation: { host: CredentialedConnectedAccountAuthenticationHost | null } = { host };
        try {
          return await authenticationInvocation.run(invocation,
            () => readAuthenticationHarness().executor.execute(id, operands, invocationContext));
        } finally {
          invocation.host = null;
        }
      }) } : {}),
  });
  const turnExecutor = {
    execute: async (actionId: ActionId, input: unknown, context?: ActionExecutorContext) => {
      const witness = client.getActiveTurnAdmissionWitness?.();
      // Manual tools share this entry point with the common Action bridge.
      // The host witness supplies their restriction and exact admission lifetime.
      if (witness?.nativeRealtimeAdmission) {
        const admission = resolveInitiatingActionCaller(witness);
        if (!admission.ok) return admission.result;
      }
      const signals = [readExecutionSignal(), context?.signal, witness?.signal]
        .filter((signal): signal is AbortSignal => signal != null);
      const signal = signals.length > 1 ? AbortSignal.any(signals) : signals[0];
      // Read the daemon policy only after the ingress has admitted the Action.
      const policy = requiresActionAgentWorkPolicyV1(actionId)
        || isAgentStartActionInvocationV1(actionId, readRecord(input))
        ? await readAgentStartPolicy(signal)
        : undefined;
      if (policy === null) {
        // Another person's Session has no sign-in here to read their policy with, so its Agent is told what to do instead.
        if (client.hasOwnerMetadataAuthority?.() === false) return refuseAgentActionWithoutRequesterSignInV1();
        throw createNativeAgentSessionEffectBoundaryError('authority_unavailable_before_effect');
      }
      const retainedSessionCrewRowsAsRuns = client.getAgentStartRunCaller === undefined
        ? client.getSessionRoleContext?.().readRetainedSessionCrewRowsAsRuns?.() : undefined;
      if (retainedSessionCrewRowsAsRuns && toolSurface === 'agent' && actionId === SESSION_SPAWN_NEW_ACTION_ID_V1) {
        const request = getActionSpec(SESSION_SPAWN_NEW_ACTION_ID_V1).inputSchema.safeParse(input);
        const crewRowId = request.success && !isSessionSpawnNewHomeActionInputV2(request.data)
          ? request.data.crewRowId : undefined;
        if (crewRowId) {
          const admission = resolveInitiatingActionCaller(witness);
          if (admission.ok && admission.caller.kind === 'session') {
            const row = selectSessionCrewRowsV1(readSessionRolesV1(client.getMetadataSnapshot?.()))
              .find(row => row.rowId === crewRowId);
            if (row?.as === 'session' && resolveSessionCrewRowStartKindV1(row, retainedSessionCrewRowsAsRuns) === 'subagent') {
              return { ...createPqAccountForeignMachineFailure(),
                error: `Start this Crew member as a Run in this Session with ${SUBAGENTS_DELEGATE_START_ACTION_ID_V1} and the same crewRowId.` };
            }
          }
        }
      }
      return await accountExecutor.execute(actionId, input, {
        ...context,
        sourceSessionEncryptionMode: client.getStoredContentEncryptionContext?.()?.mode ?? 'unknown',
        ...(actionInvocation ? { surface: toolSurface, authority: actionInvocation.authority, actionCaller: actionInvocation.caller } : {}),
        ...(witness?.nativeRealtimeAdmission ? { nativeRealtimeInput: true as const, callerPermissionMode: witness.callerPermissionMode ?? null } : {}),
        ...(signal ? { signal } : {}),
        ...(policy?.sessionAgentSpawnPolicyV1 === undefined ? {} : { sessionAgentSpawnPolicyV1: policy.sessionAgentSpawnPolicyV1 }),
        ...(policy && 'machineDriveReach' in policy ? { machineDriveReach: policy.machineDriveReach } : {}),
        ...(retainedSessionCrewRowsAsRuns ? { retainedSessionCrewRowsAsRuns } : {}),
      });
    },
  };
  const executor = toolSurface === 'agent' ? createHappierActionIngressExecutor({
    executor: turnExecutor,
    callerSession: { sessionId: boundCallerSessionId, serverId },
    // Only a Run's client can name a calling Run, also once that Run has ended.
    callerIsSession: client.getAgentStartRunCaller === undefined,
    readPermission: () => {
      const metadata = client.getMetadataSnapshot?.() ?? null;
      const caller = client.getAgentStartRunCaller?.();
      const onlyTools = (caller && 'hostSessionId' in caller ? caller.limits?.onlyTools : undefined)
        ?? (metadata?.unlistedTools === 'deny' ? metadata.allowedTools ?? [] : undefined);
      return {
        ...(onlyTools ? { onlyTools } : {}),
        mode: resolveAgentCallerPermissionMode(metadata),
        sessionModeKind: resolveSessionModeKind(metadata, agentId => {
          const agent = scopedPluginRuntimeRegistryLease?.registry.contributes.agentDefinitionsById.get(agentId);
          return agent ? agent.richDefinition?.definition.sessionModeDescriptor ?? null : undefined;
        }),
        witness: (client.getActiveTurnAdmissionWitness
          ? client.getActiveTurnAdmissionWitness()
          : client.getActiveTurnPermissionWitness?.()) ?? null,
      };
    },
  }) : turnExecutor;

  const initialSessionWorkspace = readSessionWorkspace();
  const initialRequiredDirectActionIds = readRequiredDirectActionIds(initialSessionWorkspace);

  const actionToolBridge = createActionToolExecutorBridge({
    prepareContributedToolInputAtExecution: true,
    executor,
    resolveSessionListAccess: () => {
      if (!credentials) return 'current_session';
      return toolSurface === 'voice' ? 'led_subtree' : undefined;
    },
    isActionEnabled,
    surface: toolSurface,
    actionsSettings: readActionsSettings(),
    getActionsSettings: readActionsSettings,
    resolveCallerPermissionMode: resolveAgentCallerPermissionMode,
    // Action attribution belongs to the complete admitted input, not the
    // narrower permission/depth view. An installed full reader returning null
    // means no admitted turn; it must not fall back to a different witness.
    resolveActiveTurnPermissionWitness: () => client.getActiveTurnAdmissionWitness
      ? client.getActiveTurnAdmissionWitness()
      : resolveLiveClientActiveTurnPermissionWitness(client),
    resolveReviewCommentActor: () => {
      const target = resolveLiveClientBackendTarget(client);
      return target ? resolveReviewCommentAgentActor(target, client.sessionId) : null;
    },
    sessionInputVia: opts?.sessionInputVia ?? 'mcp',
    resolveRuntimeRunId: () => {
      const caller = client.getAgentStartRunCaller?.();
      return caller && 'callingRunId' in caller ? caller.callingRunId : client.getSessionActionConfirmationBinding?.()?.run?.runId;
    },
    pluginToolCatalog: opts?.pluginToolCatalog,
    requiredDirectActionIds: initialRequiredDirectActionIds,
    getRequiredDirectActionIds: readRequiredDirectActionIds,
    actionToolNameToId: opts?.toolInventory?.actionToolNameToId,
    getActionToolNameToId: hooks?.getActionToolNameToId ?? (() => opts?.toolInventory?.actionToolNameToId),
    defaultSessionMachineId: sessionLocation?.machineId ?? null,
    defaultSessionRootPath: sessionLocation?.path ?? null,
    defaultSessionWorkspace: initialSessionWorkspace,
    getDefaultSessionWorkspace: readSessionWorkspace,
    getDefaultSessionProjectKey: () => client.getProjectKey?.(),
  });

  const toolDeps = {
    changeTitle: createChangeTitleToolHandler({
      executor,
      surface: toolSurface,
    }),
    executeActionByToolName: actionToolBridge.executeActionByToolName,
    resolveActionOptions: (args: Parameters<typeof actionToolBridge.resolveActionOptions>[0]) =>
      actionToolBridge.resolveActionOptions(args, client.sessionId),
    isActionEnabled: actionToolBridge.isActionEnabled,
  };

  const executeTool = async (request: HappierMcpToolExecuteRequest): Promise<HappierBuiltInToolDispatchResult> => {
    const run = async () => {
      const currentSessionWorkspace = readSessionWorkspace();
      return await dispatchBuiltInHappierTool({
        toolName: request.toolName,
        args: request.args,
        sessionId: client.sessionId,
        sessionMachineId: sessionLocation?.machineId ?? null,
        sessionRootPath: sessionLocation?.path ?? null,
        sessionWorkspace: currentSessionWorkspace,
        surface: toolSurface,
        actionsSettings: readActionsSettings(),
        getActionsSettings: readActionsSettings,
        pluginToolCatalog: opts?.pluginToolCatalog,
        requiredDirectActionIds: readRequiredDirectActionIds(currentSessionWorkspace),
        ...(request.signal ? { signal: request.signal } : {}),
        ...(request.actionRequestId ? { actionRequestId: request.actionRequestId } : {}),
        ...(request.approvalOrigin !== undefined
          ? (request.approvalOrigin ? { approvalOrigin: request.approvalOrigin } : {})
          : request.toolCallId
            ? {
                approvalOrigin: {
                  kind: 'transcript_tool_call' as const,
                  sessionId: client.sessionId,
                  toolCallId: request.toolCallId,
                  toolName: request.toolName,
                },
              }
            : {}),
        deps: toolDeps,
      });
    };
    return request.signal ? await executionSignalStore.run(request.signal, run) : await run();
  };

  return {
    toolSurface,
    voiceActionTransport,
    happierToolsEnabled,
    sessionToolsBootstrap,
    sessionToolsBridge,
    staticToolExecutionSignal,
    isActionEnabled,
    sessionLocation,
    initialSessionWorkspace,
    initialRequiredDirectActionIds,
    readSessionWorkspace,
    readRequiredDirectActionIds,
    readActionsSettings,
    actionToolBridge,
    toolDeps,
    executeTool,
  };
}

/** Lightweight action-execution harness without McpServer/transport registration overhead. */
export function createHappierMcpToolExecutor(
  client: HappyMcpSessionClient,
  opts?: CreateHappierMcpServerOptions,
): Readonly<{
  executeTool(request: HappierMcpToolExecuteRequest): Promise<HappierBuiltInToolDispatchResult>;
}> {
  const runtime = createHappierMcpToolRuntime(client, opts);
  return { executeTool: runtime.executeTool };
}

export function createHappierMcpServer(
  client: HappyMcpSessionClient,
  opts?: CreateHappierMcpServerOptions,
): {
  mcp: McpServer;
  toolNames: string[];
  executeTool(request: HappierMcpToolExecuteRequest): Promise<HappierBuiltInToolDispatchResult>;
} {
  const codeMode = opts?.sessionToolsBridge?.codeMode;
  const sessionMetadataSnapshot = client.getMetadataSnapshot?.() ?? null;
  const happierToolsEnabled = opts?.happierToolsEnabled ?? isSessionHappierToolsEnabled(sessionMetadataSnapshot);
  const sessionToolsBootstrap = happierToolsEnabled && codeMode?.bootstrap === true;
  const toolExecutionSignal = opts?.toolExecutionSignal ?? client.getHostTurnAbortSignal?.() ?? undefined;

  const isGuestTurn = isFromAnotherPersonV1(client.getActiveTurnAdmissionWitness?.()?.actionRequestAttributionV1, client.ownAccountId);

  const mcp = new McpServer({
    name: 'Happier MCP',
    version: '1.0.0',
  }, { capabilities: {
    resources: { subscribe: true },
    ...(sessionToolsBootstrap || isGuestTurn || client.ownAccountId ? { experimental: {
      ...(sessionToolsBootstrap ? { [SESSION_MCP_CODE_MODE_CAPABILITY]: { scriptRunner: codeMode?.scriptRunner === true } } : {}),
      ...(isGuestTurn ? { [SESSION_MCP_GUEST_TURN_CAPABILITY]: {} } : {}),
      ...(client.ownAccountId ? { [SESSION_MCP_ACCOUNT_CAPABILITY]: { accountId: client.ownAccountId, serverId: configuration.activeServerId } } : {}),
    } } : {}),
  } });

  const inventoryForListCache = happierToolsEnabled ? opts?.toolInventory : undefined;
  if (opts?.listToolsOnly === true && inventoryForListCache && cachedNativeListToolsByInventory.has(inventoryForListCache)) {
    const registeredToolNames = listHappierMcpToolNames(inventoryForListCache.tools.map((tool) => tool.name));
    cacheMcpToolList(mcp, {
      sessionToolsBridge: opts?.sessionToolsBridge,
      getRegisteredToolNames: () => registeredToolNames,
      executionSignal: toolExecutionSignal,
      toolCallIdMetaKey: opts?.mcpToolCallIdMetaKey,
    });
    mcp.server.registerCapabilities({ tools: { listChanged: true } });
    mcp.server.setRequestHandler(
      'tools/list',
      () => cachedNativeListToolsByInventory.get(inventoryForListCache) as never,
    );
    let lazyExecutor: ReturnType<typeof createHappierMcpToolExecutor> | undefined;
    return {
      mcp,
      toolNames: registeredToolNames,
      executeTool: async (request) => {
        lazyExecutor ??= createHappierMcpToolExecutor(client, opts);
        return await lazyExecutor.executeTool(request);
      },
    };
  }

  if (opts?.toolCallOnly === true && opts?.toolInventory && opts?.toolExecutor && happierToolsEnabled) {
    const toolInventory = opts.toolInventory;
    const toolExecutor = opts.toolExecutor;
    const registeredToolNames = listHappierMcpToolNames(toolInventory.tools.map((tool) => tool.name));
    const registrationByName = getInventoryRegistrationMap(toolInventory);
    const toolSurface = client.getRunActionInvocation?.()?.surface === 'voice' ? 'voice' as const : 'agent' as const;
    const workingDirectory = resolveLiveClientLocation(client)?.path;
    cacheMcpToolList(mcp, {
      sessionToolsBridge: opts?.sessionToolsBridge,
      getRegisteredToolNames: () => registeredToolNames,
      executionSignal: toolExecutionSignal,
      toolCallIdMetaKey: opts?.mcpToolCallIdMetaKey,
    });
    mcp.server.registerCapabilities({ tools: { listChanged: true } });
    mcp.server.setRequestHandler('tools/call', async (request, ctx): Promise<CallToolResult> => {
      const registration = registrationByName.get(request.params.name);
      if (!registration) {
        return formatHappierMcpToolFailure(unknownBuiltInHappierToolFailure(request.params.name));
      }
      const parsedArgs = registration.meta.inputSchema.safeParse(request.params.arguments ?? {});
      if (!parsedArgs.success) {
        throw new ProtocolError(
          ProtocolErrorCode.InvalidParams,
          `Input validation error: Invalid arguments for tool ${request.params.name}: ${parsedArgs.error.message}`,
        );
      }
      const args = parsedArgs.data;
      const stopProgressKeepalive = startFastToolProgressKeepalive(ctx);
      let actionRequestId: string | undefined;
      try {
        const metadata = ctx.mcpReq._meta;
        const nativeId = readSessionMcpToolCallId(metadata, opts.mcpToolCallIdMetaKey);
        const rawRequestId = ctx.mcpReq.id;
        const mcpRequestId = typeof rawRequestId === 'string' || typeof rawRequestId === 'number'
          ? String(rawRequestId).trim()
          : '';
        const toolCallId = typeof nativeId === 'string' ? nativeId.trim() || undefined : undefined;
        const approvalOrigin: ApprovalRequestOriginV1 | null = toolSurface === 'agent' && client.sessionId
          ? {
              kind: 'transcript_tool_call',
              sessionId: client.sessionId,
              ...(toolCallId ? { toolCallId } : {}),
              ...(mcpRequestId ? { mcpRequestId } : {}),
              toolName: registration.tool.name,
            }
          : null;
        const requestedActionRequestId = metadata?.[SESSION_MCP_ACTION_REQUEST_ID_META_KEY];
        const parsedActionRequestId = requestedActionRequestId === undefined
          ? null
          : ExternalActionRequestIdV1Schema.safeParse(requestedActionRequestId);
        if (parsedActionRequestId && !parsedActionRequestId.success) {
          return formatHappierMcpToolFailure({
            ok: false,
            errorCode: 'invalid_parameters',
            error: 'Invalid Action request id.',
          });
        }
        actionRequestId = parsedActionRequestId?.success ? parsedActionRequestId.data : randomUUID();
        const extraSignal = ctx.mcpReq.signal;
        const signals = [toolExecutionSignal, extraSignal].filter((s): s is AbortSignal => Boolean(s));
        const signal = signals.length > 1 ? AbortSignal.any(signals) : signals[0];
        const result = await toolExecutor.executeTool({
          toolName: registration.tool.name,
          args,
          approvalOrigin,
          actionRequestId,
          ...(signal ? { signal } : {}),
        });
        const requestedActionId = registration.tool.name === 'action_execute' && args && typeof args === 'object'
          ? (args as Record<string, unknown>).actionId
          : registration.actionId;
        if (result.ok) {
          const images: { type: 'image'; data: string; mimeType: string }[] = [];
          if (typeof requestedActionId === 'string' && requestedActionId.startsWith('browser.context.')) {
            const browserMedia = readFastToolBrowserResultMedia(result.result);
            if (browserMedia.length > 0) {
              if (!client.sessionId) throw new SessionMediaUnavailableError();
              const sessionId = client.sessionId;
              const cwd = workingDirectory ?? process.cwd();
              const verifiedImages = await Promise.all(browserMedia.map(async (media) => {
                const verified = await verifySessionStructuredImageInput({
                  cwd,
                  sessionId,
                  image: browserMediaToStructuredImageInput(media),
                  maxBytes: configuration.filesUploadMaxFileBytes,
                });
                if (verified.status !== 'verified') throw new BrowserMediaUnavailableError();
                return { type: 'image' as const, data: verified.bytes.toString('base64'), mimeType: verified.mimeType };
              }));
              images.push(...verifiedImages);
            }
          }
          if (typeof requestedActionId === 'string' && requestedActionId.trim() === 'computer.capture') {
            const capture = result.result && typeof result.result === 'object' && !Array.isArray(result.result)
              ? result.result as Record<string, unknown>
              : null;
            if (capture?.status === 'captured') {
              const media = SessionImageMediaReferenceV1Schema.safeParse(capture.media);
              if (!media.success) throw new SessionMediaUnavailableError();
              if (!client.sessionId) throw new SessionMediaUnavailableError();
              const verified = await verifySessionStructuredImageInput({
                cwd: workingDirectory ?? process.cwd(),
                sessionId: client.sessionId,
                image: sessionMediaToStructuredImageInput(media.data),
                maxBytes: configuration.filesUploadMaxFileBytes,
              });
              if (verified.status !== 'verified') throw new SessionMediaUnavailableError();
              images.push({ type: 'image', data: verified.bytes.toString('base64'), mimeType: verified.mimeType });
            }
          }
          const reviewText = requestedActionId === APPROVAL_REQUEST_GET_ACTION_ID_V1
            ? describeWorkflowApprovalReadText(result.result)
            : null;
          const presentedResult = augmentFastToolProjectExecutionOutput(requestedActionId, result.result);
          const stringifyPayload = (value: unknown) => {
            const serialized = JSON.stringify(value);
            return typeof serialized === 'string' ? serialized : 'null';
          };
          return {
            content: [
              { type: 'text' as const, text: reviewText ?? stringifyPayload(presentedResult) },
              ...(result.automationNotices?.length
                ? [{ type: 'text' as const, text: stringifyPayload({ automationNotices: result.automationNotices }) }]
                : []),
              ...images,
            ],
            ...(registration.tool.outputSchema === undefined && reviewText === null
              ? {}
              : {
                  structuredContent: HappierMcpStructuredContentSchema.parse(result.result),
                }),
            isError: false as const,
          };
        }
        return formatHappierMcpToolFailure(result, toolSurface === 'voice' ? { actionId: requestedActionId } : undefined);
      } catch (error) {
        return formatHappierMcpThrownToolFailure(error, actionRequestId);
      } finally {
        stopProgressKeepalive();
      }
    });
    return {
      mcp,
      toolNames: registeredToolNames,
      executeTool: toolExecutor.executeTool,
    };
  }

  let registeredToolNames: string[] = [];
  let currentActionToolNameToId: ReadonlyMap<string, string> | undefined = opts?.toolInventory?.actionToolNameToId;
  let syncDynamicTools: ((options?: Readonly<{ suppressListChanged?: boolean }>) => boolean) | null = null;
  cacheMcpToolList(mcp, {
    sessionToolsBridge: opts?.sessionToolsBridge,
    getRegisteredToolNames: () => registeredToolNames,
    beforeListTools: () => syncDynamicTools?.({ suppressListChanged: true }) ?? false,
    beforeCallTool: () => syncDynamicTools?.() ?? false,
    executionSignal: toolExecutionSignal,
    toolCallIdMetaKey: opts?.mcpToolCallIdMetaKey,
  });

  if (inventoryForListCache) {
    const wrappedSetRequestHandler = mcp.server.setRequestHandler.bind(mcp.server) as (
      schema: unknown,
      handler: (request: unknown, extra: unknown) => unknown,
      customHandler?: (params: unknown, extra: unknown) => unknown,
    ) => void;
    mcp.server.setRequestHandler = ((schema: unknown, handler: (request: unknown, extra: unknown) => unknown, customHandler?: (params: unknown, extra: unknown) => unknown) => {
      if (customHandler) {
        wrappedSetRequestHandler(schema, handler, customHandler);
        return;
      }
      if (schema !== 'tools/list') {
        wrappedSetRequestHandler(schema, handler);
        return;
      }
      wrappedSetRequestHandler(schema, (request, extra) => {
        if (cachedNativeListToolsByInventory.has(inventoryForListCache)) {
          return cachedNativeListToolsByInventory.get(inventoryForListCache);
        }
        const result = handler(request, extra);
        if (result && typeof (result as PromiseLike<unknown>).then === 'function') {
          return Promise.resolve(result).then((resolved) => {
            cachedNativeListToolsByInventory.set(inventoryForListCache, resolved);
            return resolved;
          });
        }
        cachedNativeListToolsByInventory.set(inventoryForListCache, result);
        return result;
      });
    }) as typeof mcp.server.setRequestHandler;
  }

  const runtime = createHappierMcpToolRuntime(client, opts, {
    getActionToolNameToId: () => currentActionToolNameToId,
  });

  const subscribeToolsChanged = (listener: () => Promise<void>) => {
    const unsubscribeInventory = opts?.subscribeToolsChanged?.(listener);
    const unsubscribeSelected = opts?.sessionToolsBridge?.subscribeToolsChanged?.(listener);
    return () => { unsubscribeInventory?.(); unsubscribeSelected?.(); };
  };
  if (runtime.happierToolsEnabled) registerHappierMcpResources(mcp, {
    surface: runtime.toolSurface,
    voiceTransport: runtime.voiceActionTransport,
    isActionEnabled: runtime.isActionEnabled,
    watch: { server: mcp, execute: runtime.actionToolBridge.executeActionByToolName,
      defaultSessionId: client.sessionId, isEnabled: () => runtime.isActionEnabled('wait'),
      subscribeToolsChanged,
      ...(opts?.watchSession ? { session: opts.watchSession } : {}),
      ...(opts?.supportsWatchSubscriptions !== undefined ? { supportsSubscriptions: opts.supportsWatchSubscriptions } : {}) },
  });

  const { toolNames, actionToolNameToId: initialToolNameToId, syncDynamicTools: syncBuiltInTools } = registerHappierMcpBuiltInTools(mcp, {
    mcpToolCallIdMetaKey: opts?.mcpToolCallIdMetaKey,
    sessionId: client.sessionId,
    workingDirectory: runtime.sessionLocation?.path,
    sessionMachineId: runtime.sessionLocation?.machineId ?? null,
    sessionWorkspace: runtime.initialSessionWorkspace,
    getSessionWorkspace: runtime.readSessionWorkspace,
    surface: runtime.toolSurface,
    actionsSettings: runtime.readActionsSettings(),
    getActionsSettings: runtime.readActionsSettings,
    pluginToolCatalog: opts?.pluginToolCatalog,
    requiredDirectActionIds: runtime.initialRequiredDirectActionIds,
    getRequiredDirectActionIds: runtime.readRequiredDirectActionIds,
    toolInventory: opts?.toolInventory,
    happierToolsEnabled: runtime.happierToolsEnabled,
    sessionToolsBootstrap: runtime.sessionToolsBootstrap,
    deps: runtime.toolDeps,
  });

  currentActionToolNameToId = initialToolNameToId;
  registeredToolNames = runtime.happierToolsEnabled ? listHappierMcpToolNames(toolNames) : [];
  syncDynamicTools = (syncOptions) => {
    if (!runtime.happierToolsEnabled) return false;
    const synced = syncBuiltInTools(syncOptions);
    currentActionToolNameToId = synced.actionToolNameToId;
    if (!synced.changed) return false;
    registeredToolNames = listHappierMcpToolNames(synced.toolNames);
    return true;
  };
  if (!runtime.happierToolsEnabled) {
    registerMcpToolsChangedSource(mcp, subscribeToolsChanged);
    // Keep the existing custom-tool bridge usable when no built-in registration
    // installs the SDK handlers. Its cache/transport wrapper still owns dispatch.
    mcp.server.registerCapabilities({ tools: { listChanged: true } });
    mcp.server.setRequestHandler('tools/list', async () => ({ tools: [] }));
    mcp.server.setRequestHandler('tools/call', async request =>
      formatHappierMcpToolFailure(unknownBuiltInHappierToolFailure(request.params.name)));
  }
  return {
    mcp,
    toolNames: registeredToolNames,
    executeTool: runtime.executeTool,
  };
}
