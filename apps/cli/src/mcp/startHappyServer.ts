import { isSessionHappierToolsEnabled } from '@happier-dev/protocol/reach/sessionCapabilityMetadataV1';
import type { IncomingMessage, OutgoingHttpHeaders, ServerResponse } from "node:http";
import { json } from 'node:stream/consumers';
import { randomUUID } from 'node:crypto';
import { NodeStreamableHTTPServerTransport, toNodeHandler, toWebRequest } from "@/mcp/sdk/node";
import { isInitializeRequest } from "@/mcp/sdk/server";
import { logger } from "@/ui/logger";
import { createHappierMcpServer, createHappierMcpToolExecutor } from "@/mcp/createHappierMcpServer";
import { listHappierMcpToolNames } from "@/mcp/resources/registerHappierMcpResources";
import {
    listAdmittedSessionRunReadActionIds,
} from "@/agent/tools/happierTools/listBuiltInHappierTools";
import type { RpcHandlerManagerLike } from "@/api/rpc/types";
import type { Metadata } from "@/api/types";
import type { PermissionMode } from "@/api/types";
import { configuration } from "@/configuration";
import type { StoredCredentials } from '@/persistence';
import type { AgentCompositionToolSelection } from '@/plugins/runtime/hooks/execution/dispatchAgentTurnHooks';
import {
    type ProjectedPluginToolCatalogEntry,
} from '@/plugins/runtime/toolCatalog';
import type { AccountExecutionRuntimeRegistryLease as PluginRuntimeRegistryLease } from '@/plugins/runtime/accountExecutionRuntime';
import type { ExecutionRunServiceResult, WaitForExecutionRunResult } from "@/session/services/executionRuns";
import type {
    ActionId,
    AccountSettings,
    ActionExecutorDeps,
    PersistedBackendTargetRefV2,
} from '@happier-dev/protocol';
import type { RuntimeActiveTurnPermissionWitness } from '@happier-dev/agent-session-host/runtimeTurnOperations';
import {
    createMcpActionSettingsProvider,
} from '@/mcp/server/createMcpActionEnablement';
import { readCurrentPluginToolCatalog, readMcpToolExecutionSignal, resolveSessionMcpRequiredDirectActionIds } from './sessionMcpToolContext';
import type { RuntimeActionSettingsProvider } from '@/settings/actionsSettingsProvider';
import type { CliServerFeaturesSnapshot } from '@/features/serverFeaturesClient';
import type { SessionClientServerBinding } from '@/api/session/client/transport/sessionClientTransport';
import type { SessionClientPort } from '@/api/session/sessionClientPort';
import { DaemonPluginToolCatalogUnavailableError } from './pluginToolCatalogError';
import { createSessionMcpToolInventory } from './server/sessionMcpToolInventory';
import { SessionCapabilityNoticeV1Schema, SESSION_CAPABILITY_NOTICE_SIDECAR_KEY } from '@happier-dev/protocol/sessions/messages/sessionCapabilityNoticeV1';
import type { SessionMcpLocalTransportOptions } from './runtime/sessionMcpLocalTransport';
import { registerSessionMcpEndpointSession, type SessionMcpEndpointRegistration } from './runtime/sessionMcpHostEndpoint';
import { createManagedMcpNativeRequestServer, type ManagedSessionMcpToolsBridge,
    type SessionMcpCustomToolsBridge } from './runtime/sessionMcpToolsBridge';
import { createMcpWatchSession, type McpWatchSession } from './resources/watchSubscriptions';
import { createMcpHttpHandler } from './sdk/protocolBoundary';
import { isLegacyRequest } from '@/mcp/sdk/server';
import { serveSessionMcpRelayConnection, serveSessionMcpRelayUpgrade } from './runtime/sessionMcpRelayEndpoint';
import type { ForwardingMcpUpstreamKind } from './bridges/forwardingMcpServer';
import { currentSessionHolderScope, registerSessionMcpRelayAcceptor, type SessionMcpRelayAcceptor } from '@/subprocess/supervision/sessionHolder';
import { sessionMcpRegistrationId } from './runtime/sessionMcpLocalContext';

export type HostedRunWaitOptions = Pick<NonNullable<Parameters<NonNullable<ActionExecutorDeps['executionRunWait']>>[2]>,
    'signal' | 'onSnapshot'> & Pick<NonNullable<Parameters<RpcHandlerManagerLike['invokeLocal']>[2]>, 'localActionContext'>;

export type HappyMcpExecutionRunService = Readonly<{
    start: (request: unknown) => Promise<ExecutionRunServiceResult<unknown>>;
    list: (request: unknown) => Promise<ExecutionRunServiceResult<unknown>>;
    get: (request: unknown) => Promise<ExecutionRunServiceResult<unknown>>;
    send: (request: unknown) => Promise<ExecutionRunServiceResult<unknown>>;
    stop: (request: unknown) => Promise<ExecutionRunServiceResult<unknown>>;
    action: (request: unknown) => Promise<ExecutionRunServiceResult<unknown>>;
    wait?: (request: unknown, options?: HostedRunWaitOptions) => Promise<ExecutionRunServiceResult<unknown> | WaitForExecutionRunResult>;
}>;

export type HappyMcpSessionClient = {
    sessionWakeControl?: import('@happier-dev/protocol').ActionExecutorDeps['sessionWakeControl'];
    readCodingPromptBehavior?: import('@/mcp/runtime/applyRunnerMcpSessionContext').RunnerMcpSessionContextAccessors['readCodingPromptBehavior'];
    publishHappierSessionTasks?: import('@/mcp/runtime/applyRunnerMcpSessionContext').RunnerMcpSessionContextAccessors['publishHappierSessionTasks'];
    /** Installed host identity, supplied by runtime startup rather than Session target metadata. */
    runtimeActionMachineId?: string;
    getProjectKey?: import('@/api/session/sessionClient').ApiSessionClient['getProjectKey'];
    /** Immutable context from this exact Run's signed Account Voice admission. */
    getRunActionInvocation?(): import('@happier-dev/protocol/sessions/creation/externalActionRequesterInvocationBaseV1').ExternalActionRequesterInvocationBaseV1 | undefined;
    getSessionRoleContext?: import('@/mcp/runtime/applyRunnerMcpSessionContext').RunnerMcpSessionContextAccessors['getSessionRoleContext'];
    readAdmittedSkill?: NonNullable<ActionExecutorDeps['skillsRead']>;
    getCurrentSessionSkillItems?: import('@/mcp/runtime/applyRunnerMcpSessionContext').RunnerMcpSessionContextAccessors['getCurrentSessionSkillItems'];
    getPluginMcpRuntimeRegistry?: import('@/mcp/runtime/applyRunnerMcpSessionContext').RunnerMcpSessionContextAccessors['getPluginMcpRuntimeRegistry'];
    getPluginMcpPort?: import('@/mcp/runtime/applyRunnerMcpSessionContext').RunnerMcpSessionContextAccessors['getPluginMcpPort'];
    getCurrentResolvedRoles?(): import('@happier-dev/protocol').ResolvedRolesSnapshotV1;
    readRoleSources?: import('@/session/roles/roleSources').RoleSourceReader;
    getCurrentWorkspaceWrites?(): 'allow' | 'deny' | undefined;
    prepareWorkspaceWritesPolicy?: import('@/mcp/runtime/applyRunnerMcpSessionContext').RunnerMcpSessionContextAccessors['prepareWorkspaceWritesPolicy'];
    sessionId: string;
    /** The Account this Session belongs to. */
    ownAccountId?: string | null;
    getServerBinding(): SessionClientServerBinding;
    /** False when another person started this Session without a sign-in on this Machine. */
    hasOwnerMetadataAuthority?: import('@/api/session/sessionClient').ApiSessionClient['hasOwnerMetadataAuthority'];
    getMachineAdmissionTransport?: import('@/api/session/sessionClient').ApiSessionClient['getMachineAdmissionTransport'];
    mutateSessionMessageReply?: import('@/api/session/sessionClient').ApiSessionClient['mutateSessionMessageReply'];
    publishSessionMessageReply?: import('@/api/session/sessionClient').ApiSessionClient['publishSessionMessageReply'];
    getMcpRequestAuthPort?: import('@/api/session/sessionClient').ApiSessionClient['getMcpRequestAuthPort'];
    rpcHandlerManager: RpcHandlerManagerLike;
    updateMetadata(updater: (metadata: Metadata) => Metadata): void | Promise<void>;
    updateSessionKeyRuntimeAgentState?: import('@/api/session/sessionClient').ApiSessionClient['updateSessionKeyRuntimeAgentState'];
    enqueueRegisteredSessionStateFieldMutation?: import('@/api/session/sessionClient').ApiSessionClient['enqueueRegisteredSessionStateFieldMutation'];
    enqueueSessionEventCommitted?: import('@/api/session/sessionClient').ApiSessionClient['enqueueSessionEventCommitted'];
    getMetadataSnapshot?(): Metadata | null;
    getPermissionMode?(): PermissionMode | null | undefined;
    /** Host-owned absolute starter depth, never a tool request field. */
    getWorkDepth?(): number;
    /** Depth stamped by the host for this exact admitted turn. */
    getHostTurnWorkDepth?(turnId: string): number | undefined;
    /** Host-stamped Run caller, independent of confirmation/active-turn UI state. */
    getAgentStartRunCaller?(): import('@/session/actions/resolveCliAgentStartContextV1').AgentStartRunCallerBinding | null;
    getActiveTurnPermissionWitness?(): RuntimeActiveTurnPermissionWitness | null | undefined;
    /** Full host admission identity for the existing authenticated daemon channel. */
    getActiveTurnAdmissionWitness?(): import('@/plugins/runtime/invocation/services/types').AgentInvocationTurnAdmissionWitness | null;
    getRuntimeLifetimeSignal?(): AbortSignal | null | undefined;
    /** Existing host prompt/turn cancellation scope; capture before asynchronous tool admission. */
    getHostTurnAbortSignal?(): AbortSignal | null | undefined;
    readDaemonPluginToolCatalog?: import('@/api/session/sessionClient').ApiSessionClient['readDaemonPluginToolCatalog'];
    getEphemeralStreamConnectionEpoch?: import('@/api/session/sessionClient').ApiSessionClient['getEphemeralStreamConnectionEpoch'];
    subscribeDaemonPluginCatalogChanges?: import('@/api/session/sessionClient').ApiSessionClient['subscribeDaemonPluginCatalogChanges'];
    isDaemonPluginCatalogSignalReady?: import('@/api/session/sessionClient').ApiSessionClient['isDaemonPluginCatalogSignalReady'];
    getServerFeaturesSnapshot?(): CliServerFeaturesSnapshot | undefined;
    getSessionActionConfirmationBinding?(): import('@/session/actions/approvals/sessionActionConfirmation').SessionActionConfirmationRuntimeBinding | null;
    confirmSessionAction?: import('@/api/session/sessionClient').ApiSessionClient['confirmSessionAction'];
    postAgentDiscussionMessage?: import('@/api/session/sessionClient').ApiSessionClient['postAgentDiscussionMessage'];
    getBackendTarget?(): PersistedBackendTargetRefV2 | null | undefined;
    getCurrentSessionLocation?(): Readonly<{
        path?: string | null;
        host?: string | null;
        machineId?: string | null;
    }> | null | undefined;
    getActiveAgentCompositionToolSelection?(): AgentCompositionToolSelection | null | undefined;
    executionRuns?: HappyMcpExecutionRunService;
    /**
     * Stored-content material the live Session client already holds for this
     * exact Session. A Session-scoped runtime (a Runner) has no Account
     * material, so this is what opens its own Board.
     */
    getStoredContentEncryptionContext?: SessionClientPort['getStoredContentEncryptionContext'];
};

export type HappyMcpServerStartupPhase = 'tool_inventory' | 'endpoint_registration';

export type HappySessionToolRuntimeOptions = Readonly<{
    happierToolsEnabled?: boolean;
    managedNativeOnly?: boolean;
    onStartupPhase?: (phase: HappyMcpServerStartupPhase, startedAt: number) => void;
    localTransport?: SessionMcpLocalTransportOptions;
    /** Also offers the tools at a loopback address where the Agent normally reaches them over a socket. */
    offerAddress?: boolean;
    sessionToolsBridge?: SessionMcpCustomToolsBridge;
    mcpToolCallIdMetaKey?: string;
    sessionCredentials?: StoredCredentials | null;
    credentials?: StoredCredentials | null;
    isCredentialCurrent?: () => boolean | Promise<boolean>;
    authorityScope?: 'account' | 'session';
    sessionList?: ActionExecutorDeps['sessionList'];
    actionsSettingsProvider?: RuntimeActionSettingsProvider;
    accountSettings?: AccountSettings | null;
    getAccountSettings?: (() => AccountSettings | null) | null;
    savedSecretOperationContext?: import('@/settings/secrets/savedSecretOperationContext').SavedSecretOperationContextV1;
    requiredDirectActionIds?: readonly ActionId[];
    /** Exact caller-owned registry lease for daemonless scoped runtimes. */
    pluginRuntimeRegistryLease?: PluginRuntimeRegistryLease;
}>;

export async function startHappyServer(
    client: HappyMcpSessionClient,
    opts?: HappySessionToolRuntimeOptions,
) {
    // Transports remain request-local; reuse the bridge's admitted inventory.
    // The bridge survives native runtime replacement. Discovery cannot inherit
    // the retiring incarnation's signal while its successor is still opening.
    const bridgeLifetime = new AbortController();
    // The Session whose Agent tree may reach this endpoint through relays (captured at start).
    const holderScope = currentSessionHolderScope();
    // Invocation-only bridges already have a containing Run at construction;
    // ordinary Session bridges are prepared before the first native open.
    const ownerSignal = client.getRuntimeLifetimeSignal?.();
    const bridgeSignal = ownerSignal ? AbortSignal.any([bridgeLifetime.signal, ownerSignal]) : bridgeLifetime.signal;
    const inventoryStartedAt = performance.now();
    const actionSettingsProvider = opts?.actionsSettingsProvider ?? createMcpActionSettingsProvider({
        accountSettings: opts?.accountSettings ?? null,
        getAccountSettings: opts?.getAccountSettings ?? null,
        credentials: opts?.credentials,
        sessionCredentials: opts?.sessionCredentials,
        authorityScope: opts?.authorityScope,
    });
    const requiredDirectActionIds = resolveSessionMcpRequiredDirectActionIds(client, opts?.requiredDirectActionIds, opts?.credentials);
    const readToolInventory = createSessionMcpToolInventory({
        client, actionSettingsProvider,
        happierToolsEnabled: opts?.happierToolsEnabled,
        hasAuthenticatedRuntime: (opts?.sessionCredentials ?? opts?.credentials ?? null) !== null,
        readSessionToolsBootstrap: () => opts?.sessionToolsBridge?.codeMode?.bootstrap === true,
        authorityScope: opts?.authorityScope,
        requiredDirectActionIds,
        pluginRuntimeRegistryLease: opts?.pluginRuntimeRegistryLease,
        lifetimeSignal: bridgeSignal,
    });
    const startupSignal = bridgeSignal;
    let initialPluginToolCatalog: readonly ProjectedPluginToolCatalogEntry[];
    try {
        initialPluginToolCatalog = opts?.managedNativeOnly ? [] : await readCurrentPluginToolCatalog(client, readToolInventory, startupSignal)
            .catch(async (error: unknown) => {
                startupSignal?.throwIfAborted();
                if (!(error instanceof DaemonPluginToolCatalogUnavailableError) || !client.enqueueSessionEventCommitted) throw error;
                const notice = SessionCapabilityNoticeV1Schema.parse({ v: 1, items: [{
                    kind: 'mcp_server', name: 'MCP plugin tools', code: error.code,
                }] });
                await client.enqueueSessionEventCommitted({ type: 'message',
                    message: `MCP plugin tools couldn't start · ${error.message}`,
                    [SESSION_CAPABILITY_NOTICE_SIDECAR_KEY]: notice });
                // This is only the startup projection. The inventory's catalog
                // remains unadmitted; every POST and native tool call still
                // reads its exact current authority through the same owner.
                return [];
            });
        startupSignal?.throwIfAborted();
    } catch (error) {
        bridgeLifetime.abort(error);
        readToolInventory.dispose();
        throw error;
    }
    const initialToolInventory = opts?.managedNativeOnly ? undefined : readToolInventory(initialPluginToolCatalog);
    const toolsSnapshot = initialToolInventory?.tools ?? [];
    const happierToolsEnabled = opts?.happierToolsEnabled ?? isSessionHappierToolsEnabled(client.getMetadataSnapshot?.());
    const toolNamesSnapshot = happierToolsEnabled ? listHappierMcpToolNames(toolsSnapshot.map((tool) => tool.name)) : [];
    const supportedSessionReadActions = listAdmittedSessionRunReadActionIds(toolsSnapshot);
    opts?.onStartupPhase?.('tool_inventory', inventoryStartedAt);
    const keepAliveIntervalMs = configuration.mcpSseKeepAliveIntervalMs;
    // This Session is served by its host's one Session MCP endpoint (the Unix socket where supported,
    // else the Windows 127.0.0.1 endpoint), which dispatches here only connections it resolved to this
    // Session: this Session's bearer, or a kernel-proven peer in this Session's Agent tree.
    // MCP notification sessions stay on the socket transport, as before; loopback stays stateless.
    const notificationSessionsEnabled = Boolean(opts?.localTransport);

    // The SDK issues the local MCP session id at initialize. Only passive
    // observations and its notification stream span requests: executable tool
    // catalogs still bind afresh below, and headerless clients stay stateless.
    const notificationSessions = new Map<string, {
        watch: ReturnType<typeof createMcpWatchSession>;
        stream?: ServerResponse;
    }>();
    // Session-local cached tool executor keyed by exact admitted toolInventory identity.
    // Strictly scoped to this single Session bridge — never shared across Sessions or Accounts.
    let cachedToolExecutor: Readonly<{
        toolInventory: ReturnType<typeof readToolInventory>;
        executor: ReturnType<typeof createHappierMcpToolExecutor>;
    }> | undefined;
    const getOrCreateToolExecutor = (
        pluginToolCatalog: readonly ProjectedPluginToolCatalogEntry[],
        toolInventory: ReturnType<typeof readToolInventory>,
    ) => {
        if (!cachedToolExecutor || cachedToolExecutor.toolInventory !== toolInventory) {
            cachedToolExecutor = {
                toolInventory,
                executor: createHappierMcpToolExecutor(client, {
                    ...(opts?.sessionToolsBridge ? { sessionToolsBridge: opts.sessionToolsBridge } : {}),
                    mcpToolCallIdMetaKey: opts?.mcpToolCallIdMetaKey,
                    happierToolsEnabled: opts?.happierToolsEnabled,
                    sessionCredentials: opts?.sessionCredentials ?? opts?.credentials ?? null,
                    credentials: opts?.credentials ?? null,
                    isCredentialCurrent: opts?.isCredentialCurrent,
                    savedSecretOperationContext: opts?.savedSecretOperationContext,
                    authorityScope: opts?.authorityScope ?? 'account',
                    ...(opts?.sessionList ? { sessionList: opts.sessionList } : {}),
                    actionsSettingsProvider: actionSettingsProvider,
                    accountSettings: opts?.accountSettings ?? null,
                    getAccountSettings: opts?.getAccountSettings ?? null,
                    pluginToolCatalog,
                    toolInventory,
                    ...(opts?.pluginRuntimeRegistryLease
                        ? { pluginRuntimeRegistryLease: opts.pluginRuntimeRegistryLease }
                        : {}),
                    requiredDirectActionIds,
                }),
            };
        }
        return cachedToolExecutor.executor;
    };
    // One request server per MCP request, bound to the current executable catalog: shared by
    // HTTP requests and Agent relay connections (one MCP session per relay connection).
    const createRequestServer = (request: Readonly<{
        watchSession?: McpWatchSession;
        supportsWatchSubscriptions?: boolean;
        pluginToolCatalog: readonly ProjectedPluginToolCatalogEntry[];
        toolExecutionSignal?: AbortSignal;
        toolInventory: ReturnType<typeof readToolInventory>;
        listToolsOnly?: boolean;
        toolCallOnly?: boolean;
    }>) => createHappierMcpServer(client, {
        subscribeToolsChanged: readToolInventory.subscribeChanges,
        ...(request.watchSession ? { watchSession: request.watchSession } : {}),
        ...(request.supportsWatchSubscriptions !== undefined
            ? { supportsWatchSubscriptions: request.supportsWatchSubscriptions }
            : {}),
        ...(opts?.sessionToolsBridge ? { sessionToolsBridge: opts.sessionToolsBridge } : {}),
        mcpToolCallIdMetaKey: opts?.mcpToolCallIdMetaKey,
        happierToolsEnabled: opts?.happierToolsEnabled,
        sessionCredentials: opts?.sessionCredentials ?? opts?.credentials ?? null,
        credentials: opts?.credentials ?? null,
        isCredentialCurrent: opts?.isCredentialCurrent,
        authorityScope: opts?.authorityScope ?? 'account',
        ...(opts?.sessionList ? { sessionList: opts.sessionList } : {}),
        actionsSettingsProvider: actionSettingsProvider,
        accountSettings: opts?.accountSettings ?? null,
        getAccountSettings: opts?.getAccountSettings ?? null,
        pluginToolCatalog: request.pluginToolCatalog,
        ...(request.toolExecutionSignal ? { toolExecutionSignal: request.toolExecutionSignal } : {}),
        toolInventory: request.toolInventory,
        ...(request.listToolsOnly ? { listToolsOnly: true } : {}),
        ...(request.toolCallOnly
            ? {
                toolCallOnly: true,
                toolExecutor: getOrCreateToolExecutor(request.pluginToolCatalog, request.toolInventory),
            }
            : {}),
        ...(opts?.pluginRuntimeRegistryLease
            ? { pluginRuntimeRegistryLease: opts.pluginRuntimeRegistryLease }
            : {}),
        requiredDirectActionIds,
        savedSecretOperationContext: opts?.savedSecretOperationContext,
    }).mcp;
    const createRelayRequestServer = async (request: Readonly<{ kind: ForwardingMcpUpstreamKind; watchSession: McpWatchSession }>) => {
        // Same per-request binding as an HTTP POST: tool calls inherit turn cancellation.
        const toolExecutionSignal = request.kind === 'call' ? readMcpToolExecutionSignal(client, bridgeSignal) : bridgeSignal;
        const pluginToolCatalog = await readCurrentPluginToolCatalog(client, readToolInventory, toolExecutionSignal)
            .catch(() => { throw new DaemonPluginToolCatalogUnavailableError(); });
        return createRequestServer({
            watchSession: request.watchSession,
            supportsWatchSubscriptions: true,
            pluginToolCatalog,
            ...(toolExecutionSignal ? { toolExecutionSignal } : {}),
            toolInventory: readToolInventory(pluginToolCatalog),
            ...(request.kind === 'list_tools' ? { listToolsOnly: true } : {}),
            ...(request.kind === 'call' ? { toolCallOnly: true } : {}),
        });
    };
    const closeNotificationSession = async (id: string) => {
        const session = notificationSessions.get(id);
        if (!session) return;
        notificationSessions.delete(id);
        session.stream?.end();
        await session.watch.close();
    };
    // Requests the host endpoint resolved to this Session (bearer or Agent-tree peer proof).
    const handleRequest = async (req: IncomingMessage, res: ServerResponse) => {
        if (bridgeSignal.aborted) {
            res.writeHead(401, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'unauthorized' }));
            return;
        }
        let parsedBody: unknown;
        if (req.method === 'POST') {
            try {
                parsedBody = await json(req);
            } catch {
                res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({
                    jsonrpc: '2.0', error: { code: -32700, message: 'Parse error: Invalid JSON' }, id: null,
                }));
                return;
            }
        }
        const initializing = req.method === 'POST' && isInitializeRequest(parsedBody);
        const sessionId = req.headers['mcp-session-id'];
        const notificationSession = notificationSessionsEnabled && !initializing && typeof sessionId === 'string'
            ? notificationSessions.get(sessionId) : undefined;
        if (notificationSessionsEnabled && !initializing && sessionId !== undefined && !notificationSession) {
            res.writeHead(404).end();
            return;
        }
        if (notificationSession && req.method === 'DELETE' && typeof sessionId === 'string') {
            await closeNotificationSession(sessionId);
            res.writeHead(200).end();
            return;
        }
        if (notificationSession?.stream && req.method === 'GET') {
            res.writeHead(409).end();
            return;
        }
        // Codex resumes and lists tools before admitting its next host turn.
        // Discovery belongs to the bridge; tools/call also inherits native/turn cancellation.
        // The MCP SDK still validates and dispatches the parsed JSON-RPC message.
        const messages: readonly unknown[] = Array.isArray(parsedBody) ? parsedBody : [parsedBody];
        const isToolCall = messages.some(
            message => message !== null && typeof message === 'object' && 'method' in message
                && message.method === 'tools/call',
        );
        const isListToolsOnly = req.method === 'POST'
            && messages.length > 0
            && messages.every(
                message => message !== null && typeof message === 'object' && 'method' in message
                    && message.method === 'tools/list',
            );
        const isToolCallOnly = req.method === 'POST'
            && messages.length > 0
            && messages.every(
                message => message !== null && typeof message === 'object' && 'method' in message
                    && message.method === 'tools/call',
            );
        const toolExecutionSignal = isToolCall
            ? readMcpToolExecutionSignal(client, bridgeSignal)
            : bridgeSignal;
        // Claude Code keeps a long-lived standalone GET SSE stream open for MCP notifications.
        // Without periodic bytes on that stream, the client times out and reconnects every ~5 minutes.
        // Keepalives are only needed for the standalone GET stream (POST response streams are short-lived).
        const stopKeepAlive = req.method === 'GET' ? startMcpSseKeepAlive(res, keepAliveIntervalMs) : () => {};

        let pluginToolCatalog: readonly ProjectedPluginToolCatalogEntry[];
        try {
            // GET only opens the notification stream; the SDK cannot dispatch
            // tools from it. Keep its already-admitted startup registrations
            // without making notification transport depend on a fresh catalog.
            // POST requests still bind the current executable catalog.
            pluginToolCatalog = req.method === 'GET'
                ? initialPluginToolCatalog
                : await readCurrentPluginToolCatalog(client, readToolInventory, toolExecutionSignal);
        } catch (error) {
            stopKeepAlive();
            const cancelled = toolExecutionSignal?.aborted === true;
            logger.debug('[happierMCP] Plugin catalog unavailable', { error: cancelled ? 'cancelled' : 'daemon_plugin_catalog_unavailable' });
            if (!res.headersSent && !res.destroyed) {
                const failure = new DaemonPluginToolCatalogUnavailableError();
                res.writeHead(503, { 'content-type': 'application/json' }).end(JSON.stringify({
                    ok: false, errorCode: cancelled ? 'cancelled' : failure.code, error: cancelled ? 'cancelled' : failure.message,
                }));
            } else if (!res.destroyed) {
                res.end();
            }
            return;
        }

        if (!(await isLegacyRequest(await toWebRequest(req, parsedBody), parsedBody))) {
            const watch = createMcpWatchSession();
            const handler = createMcpHttpHandler(() => createRequestServer({
                watchSession: watch,
                supportsWatchSubscriptions: true,
                pluginToolCatalog,
                ...(toolExecutionSignal ? { toolExecutionSignal } : {}),
                toolInventory: readToolInventory(pluginToolCatalog),
                ...(isListToolsOnly ? { listToolsOnly: true } : {}),
                ...(isToolCallOnly ? { toolCallOnly: true } : {}),
            }));
            res.once('close', () => {
                void handler.close().catch(error => logger.debug('[happierMCP] Error closing native handler', error));
                void watch.close().catch(error => logger.debug('[happierMCP] Error closing watch feed', error));
            });
            await toNodeHandler(handler)(req, res, parsedBody);
            return;
        }

        // Build a fresh MCP server + transport per legacy request.
        //
        // Request servers remain disposable because some clients re-send
        // initialize and do not keep MCP session headers. Only local clients'
        // passive watch scope is retained across responses.
        // In newer MCP SDK versions, stateless transports are single-use; reusing
        // one transport across requests can surface as client-side "Error POSTing to endpoint".
        const mcp = createRequestServer({
            ...(notificationSession ? { watchSession: notificationSession.watch } : {}),
            supportsWatchSubscriptions: Boolean(notificationSession),
            pluginToolCatalog,
            ...(toolExecutionSignal ? { toolExecutionSignal } : {}),
            toolInventory: req.method === 'GET' && initialToolInventory ? initialToolInventory : readToolInventory(pluginToolCatalog),
            ...(isListToolsOnly ? { listToolsOnly: true } : {}),
            ...(isToolCallOnly ? { toolCallOnly: true } : {}),
        });

        const transport = new NodeStreamableHTTPServerTransport({
            // Local SDK clients retain this standard header for notifications.
            // Reinitialize still gets a fresh request server; the loopback
            // (Windows) transport and headerless clients retain the stateless path.
            sessionIdGenerator: notificationSessionsEnabled && initializing ? randomUUID : undefined,
            onsessioninitialized: id => { notificationSessions.set(id, { watch: createMcpWatchSession() }); },
        });

        if (notificationSession && req.method === 'GET') {
            const notifyToolsChanged = () => notificationSession.watch.notifyListChanged('tools');
            const unsubscribeInventory = readToolInventory.subscribeChanges(notifyToolsChanged);
            const unsubscribeSelected = opts?.sessionToolsBridge?.subscribeToolsChanged?.(notifyToolsChanged);
            res.once('close', () => { unsubscribeInventory(); unsubscribeSelected?.(); });
            notificationSession.stream = res;
            notificationSession.watch.attachNotificationStream(async uri => {
                if (!bridgeSignal.aborted) await mcp.server.sendResourceUpdated({ uri });
            });
            notificationSession.watch.attachListChangedStream(async method => {
                if (!bridgeSignal.aborted) await mcp.server.notification({ method });
            });
        }

        let cleanedUp = false;
        const cleanup = async () => {
            if (cleanedUp) {
                return;
            }
            cleanedUp = true;

            if (notificationSession && req.method === 'GET' && typeof sessionId === 'string') {
                await closeNotificationSession(sessionId);
            }

            stopKeepAlive();

            try {
                await transport.close();
            } catch (error) {
                logger.debug('[happierMCP] Error closing transport:', error);
            }

            try {
                await Promise.resolve(mcp.close());
            } catch (error) {
                logger.debug('[happierMCP] Error closing server:', error);
            }
        };

        res.once('close', () => {
            cleanup().catch((error) => {
                logger.debug('[happierMCP] Error during request cleanup:', error);
            });
        });

        try {
            await mcp.connect(transport);
            await transport.handleRequest(req, res, parsedBody);
        } catch (error) {
            logger.debug('[happierMCP] Error handling request:', error);
            if (!res.headersSent) {
                res.writeHead(500).end();
            }
            await cleanup();
        }
    };

    const relayRetirements = new Set<() => Promise<void>>();
    const registerRelay = async (createRequestServer: typeof createRelayRequestServer,
        httpHandler?: typeof handleRequest, isAddress = false): Promise<SessionMcpEndpointRegistration> => {
        bridgeSignal.throwIfAborted();
        const relayHost = { createRequestServer, forwardResources: httpHandler ? true : 'read' as const, lifetimeSignal: bridgeSignal, sessionId: client.sessionId };
        const registration = await registerSessionMcpEndpointSession(isAddress ? undefined : opts?.localTransport, {
            holderScope,
            handleRequest: httpHandler,
            handleUpgrade(request, socket, head) {
                return serveSessionMcpRelayUpgrade(request, socket, head, { ...relayHost, admit: async () => !bridgeSignal.aborted })
                    .catch(error => {
                        logger.debug('[happierMCP] Session MCP relay failed', { error: error instanceof Error ? error.message : String(error) });
                        socket.destroy();
                    });
            },
        });
        // Target relays arrive on the holder channel already admitted by its Agent-tree proof.
        const acceptHeldRelay: SessionMcpRelayAcceptor = (relay, relayOptions) => {
            let closed = false;
            relay.once('exit', () => { closed = true; });
            relay.stdin.on('error', () => undefined);
            void serveSessionMcpRelayConnection({ input: relay.stdout, output: relay.stdin,
                close: () => { if (!closed) { closed = true; relay.stdin.end(); } }, isClosed: () => closed,
                onClose: listener => relay.once('exit', listener) }, relayOptions, relayHost).catch(error => {
                logger.debug('[happierMCP] Session MCP held relay failed', { error: error instanceof Error ? error.message : String(error) });
                relay.stdin.end();
            });
        };
        const unregisterHeld = registration.localContext && !isAddress
            ? registerSessionMcpRelayAcceptor(holderScope, acceptHeldRelay, sessionMcpRegistrationId(registration.localContext))
            : undefined;
        const retire = async () => {
            unregisterHeld?.();
            await registration.retire();
            relayRetirements.delete(retire);
        };
        relayRetirements.add(retire);
        if (bridgeSignal.aborted) {
            await retire();
            bridgeSignal.throwIfAborted();
        }
        return registration;
    };
    let stopPromise: Promise<void> | undefined;
    const stop = (): Promise<void> => {
        if (stopPromise) return stopPromise;
        stopPromise = Promise.resolve().then(async () => {
            bridgeSignal.removeEventListener('abort', onOwnerAbort);
            bridgeLifetime.abort();
            cachedToolExecutor = undefined;
            readToolInventory.dispose();
            await Promise.all([...notificationSessions.keys()].map(closeNotificationSession));
            await Promise.all([...relayRetirements].map(retire => retire()));
        }).catch(error => {
            // Revoked authority stays revoked; a failed physical removal still
            // belongs to this same owner for the next explicit cleanup attempt.
            stopPromise = undefined;
            throw error;
        });
        return stopPromise;
    };
    const onOwnerAbort = () => { void stop(); };
    let registration: SessionMcpEndpointRegistration | undefined;
    let address: SessionMcpEndpointRegistration | undefined;
    let baseUrl = '';
    const registrationStartedAt = performance.now();
    try {
        if (!opts?.managedNativeOnly) {
            registration = await registerRelay(createRelayRequestServer, handleRequest);
            // Socket transport: the URL is nominal (the SDK requires one); the dispatcher uses the socket.
            baseUrl = new URL(registration.url!).toString();
            if (opts?.offerAddress && !registration.streamableHttpContext) {
                address = await registerRelay(createRelayRequestServer, handleRequest, true);
            }
        }
        bridgeSignal.addEventListener('abort', onOwnerAbort, { once: true });
        bridgeSignal.throwIfAborted();
        opts?.onStartupPhase?.('endpoint_registration', registrationStartedAt);
    } catch (error) {
        await stop();
        throw error;
    }

    return {
        url: baseUrl,
        get localContext() { return registration?.localContext; },
        get streamableHttpContext() { return registration?.streamableHttpContext ?? address?.streamableHttpContext; },
        ...(registration?.contextFilePath ? { contextFilePath: registration.contextFilePath } : {}),
        toolNames: toolNamesSnapshot,
        readToolNames: async (signal?: AbortSignal) => {
            if (opts?.managedNativeOnly) return [];
            const operationSignal = signal ? AbortSignal.any([bridgeSignal, signal]) : bridgeSignal;
            operationSignal?.throwIfAborted();
            const catalog = await readCurrentPluginToolCatalog(client, readToolInventory, operationSignal);
            operationSignal?.throwIfAborted();
            return happierToolsEnabled ? listHappierMcpToolNames(readToolInventory(catalog).tools.map(tool => tool.name)) : [];
        },
        registerManagedRelay: (source: string, bridge: ManagedSessionMcpToolsBridge) => registerRelay(async request =>
            createManagedMcpNativeRequestServer({ source, bridge, toolCallIdMetaKey: opts?.mcpToolCallIdMetaKey,
                executionSignal: request.kind === 'call' ? readMcpToolExecutionSignal(client, bridgeSignal) : bridgeSignal })),
        supportedSessionReadActions,
        stop,
    }
}

function startMcpSseKeepAlive(res: ServerResponse, keepAliveIntervalMs: number | null): () => void {
    if (!keepAliveIntervalMs) {
        return () => {};
    }

    let stopped = false;
    let keepAliveTimer: NodeJS.Timeout | null = null;

    const originalSetHeader = res.setHeader.bind(res);
    const originalWriteHead = res.writeHead.bind(res);

    const stop = () => {
        if (stopped) return;
        stopped = true;
        if (keepAliveTimer) {
            clearInterval(keepAliveTimer);
            keepAliveTimer = null;
        }
        // Restore patched methods (defense-in-depth; these response objects are per-request).
        try {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (res as any).setHeader = originalSetHeader;
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            (res as any).writeHead = originalWriteHead;
        } catch {
            // best-effort
        }
    };

    let started = false;

    const tryWriteKeepAlive = () => {
        if (stopped) return;
        if (res.writableEnded || res.destroyed) {
            stop();
            return;
        }
        try {
            // SSE comment (":") is ignored by clients and safe to interleave with message events.
            res.write(':\n\n');
        } catch {
            stop();
        }
    };

    const startKeepAlive = () => {
        if (started) return;
        started = true;
        // Defer the first write to avoid racing the underlying transport's SSE setup.
        const immediate = setTimeout(tryWriteKeepAlive, 0);
        immediate.unref?.();
        keepAliveTimer = setInterval(tryWriteKeepAlive, keepAliveIntervalMs);
        keepAliveTimer.unref?.();
    };

    const maybeStartFromHeader = (name: unknown, value: unknown) => {
        if (stopped || started) return;
        const headerName = typeof name === 'string' ? name.toLowerCase() : '';
        if (headerName && headerName !== 'content-type') return;
        const serialized = Array.isArray(value) ? value.map((v) => String(v)).join(',') : String(value ?? '');
        if (!serialized.includes('text/event-stream')) return;
        startKeepAlive();
    };

    // Start keepalives as soon as the underlying transport configures an SSE response.
    // This prevents clients with idle timeouts from dropping the stream during long periods of inactivity.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (res as any).setHeader = (name: string, value: unknown) => {
        originalSetHeader(name, value as any);
        maybeStartFromHeader(name, value);
        return res;
    };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (res as any).writeHead = (...args: unknown[]) => {
        const result = (originalWriteHead as unknown as (...inner: any[]) => unknown)(...(args as any[]));

        let headersArg: Record<string, unknown> | null = null;
        for (let i = args.length - 1; i >= 0; i--) {
            const value = args[i];
            if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
            headersArg = value as Record<string, unknown>;
            break;
        }

        if (headersArg) {
            for (const [k, v] of Object.entries(headersArg)) {
                maybeStartFromHeader(k, v);
            }
        }

        if (!started) {
            maybeStartFromHeader('content-type', res.getHeader('content-type'));
        }

        return result;
    };

    res.once('close', stop);
    res.once('finish', stop);

    return stop;
}
