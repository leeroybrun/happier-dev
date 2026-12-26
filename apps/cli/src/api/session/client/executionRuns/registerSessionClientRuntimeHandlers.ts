import { createActionExecuteFailureError, isActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { buildSessionRunnerUnavailableRefusal } from '@happier-dev/protocol/rpcErrors';
import { actionStartTargetUnavailableV1 } from '@happier-dev/protocol/actions/executor/agentStartAdmission';
import { isOriginalExternalActionCustody } from '@happier-dev/protocol/actions/externalActionBindingAuthority';
import { readHostedSessionScope, sessionProcessEnvironment, sessionWorkingDirectory } from '@/agent/runtime/lifecycle/hostedSessionScope';
import { mapSessionUpdatePostRpcRequest } from '@/session/services/cliMetadataActionDeps';
import { registerDiscussionAgentPublisher } from '@/discussions/discussionAgentPublisher';
import { registerSessionMessageReplyObservation } from '@/rpc/handlers/sessionMessageReply';
import { readSessionManagerSessionIdV1 } from '@happier-dev/protocol/sessions/follow/sessionManagerV1';
import { projectExecutionRunSessionUpdateState } from '@/agent/runtime/bridges/executionRun/publicState';
import type { ExecutionRunSessionUpdateState } from '@happier-dev/protocol/execution/runs/responseSchemas';

import { resolveAgentIdFromSessionMetadata, resolvePermissionIntentFromSessionMetadata } from '@happier-dev/agents';
import { parseSessionPermissionModeAlias } from '@happier-dev/protocol/sessions/metadata/permission-modes';
import { readSessionWorkspaceWritesV1 } from '@happier-dev/protocol/prompts/roles/resolveRoleSelectionV1';
import { SessionAccessGrantSetActionInputV1Schema } from '@happier-dev/protocol/sessions/access/sessionAccessActionsV1';
import type { SessionUpdatePostInputV1 } from '@happier-dev/protocol/sessions/relations/workerUpdateV1';
import type { AccountSettings, ActionExecutorDeps, TeamCredentialProviderModelSelectionV1 } from '@happier-dev/protocol';
import { configuration } from '@/configuration';
import { logger } from '@/ui/logger';
import { callMachineRpc } from '@/session/transport/rpc/machineRpc';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { readLatestUsageLimitFailureIssue } from '@/session/usageLimitRecoveryControls/readLatestUsageLimitFailureIssue';
import { projectUsageLimitRecoveryMachineFailure } from '@/session/usageLimitRecoveryControls/sessionUsageLimitRecoveryOperationResult';
import { createExecutionBudgetRegistry } from '@/daemon/executionBudget/createExecutionBudgetRegistry';
import type { StoredCredentials } from '@/persistence';
import { PluginError } from '@happier-dev/cli-common/plugins/errors';
import {
    createActionSettingsProvider,
    type RuntimeActionSettingsProvider,
} from '@/settings/actionsSettingsProvider';
import { createExecutionRunAccountSettingsSnapshotResolver } from '@/api/machine/resolveExecutionRunAccountSettingsSnapshot';
import { resolveAccountSettingsScopeKeyForToken } from '@/settings/accountSettings/accountSettingsScopeKey';
import { getActiveAccountSettingsSnapshot, getActiveAccountSettingsSnapshotLifetimeToken, readAccountRoleOverridesFromSnapshot,
    type AccountSettingsSnapshotResolver } from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import { prepareActiveAccountRoleOverrides } from '@/settings/prompts/hydratePromptLibraryCatalog';
import { readSessionPreparationFailureDiagnostic } from '@/agent/runtime/session/errors/classifyPrimarySessionRuntimeIssue';
import { readPreparedAccountRoleOverrides } from '@/session/roles/sessionRoleContext';
import { createCredentialedAccountArtifactStore } from '@/api/artifacts/accountArtifactStore';
import type { SavedSecretOperationContextV1 } from '@/settings/secrets/hydrateSavedSecretCatalog';
import { resolveRunnerMcpServers } from '@/mcp/runtime/resolveRunnerMcpServers';
import { refuseMcpExecutionSource, type McpExecutionSource } from '@/mcp/runtime/mcpExecutionSource';
import { hasExplicitlyEmptyManagedMcpSelection } from '@/mcp/servers/resolveSessionCapabilitiesForDirectory';
import { recordDeliveredSkillUse } from '@/prompts/skills/runtime/recordDeliveredSkillUse';
import { recordAdmittedSkillUse as recordRequesterSkillUse } from '@/prompts/skills/store/skillUsage';
import { readRequiredRunSkillFailure, readRunnerDeliveredSkillItems, resolveRunnerSkills, type RunnerSkillsResult } from '@/prompts/skills/runtime/resolveRunnerSkills';
import { createAdmittedSkillReader } from '@/prompts/skills/runtime/createAdmittedSkillReader';
import { renderSkillIndexV1 } from '@happier-dev/protocol/prompts/library/skills/skillIndexV1';
import { publishRunnerSkillNotice } from '@/prompts/skills/runtime/publishRunnerSkillNotice';
import { resolveAgentToolsDelivery } from '@/agent/tools/happierTools/runtime/resolveAgentToolsDelivery';
import { agentReceivesUserMcpServersV1 } from '@happier-dev/protocol/plugins/contributions/agentContributionV2';
import { projectMcpToolLaunchPolicies } from '@/mcp/runtime/projectMcpToolLaunchPolicy';
import { parseAgentPermissionIntentV1Alias } from '@happier-dev/protocol/runtime/permissionIntentV1';
import { applyRunnerMcpSessionContext, type RunnerMcpSessionWithContext } from '@/mcp/runtime/applyRunnerMcpSessionContext';
import type { HappyMcpSessionClient } from '@/mcp/startHappyServer';
import { unavailableWidgetMentions } from '@/agent/runtime/turns/resolveWidgetMentionReferences';
import type { NativeAgentSessionInteractionHostBinding, NativeAgentSessionRunToolBindingRequest } from '@/agent/runtime/registry/engineRegistryTypes';
import {
    REQUESTER_ADMITTED_FACTS_UNAVAILABLE,
    type RunnerAdmittedFacts,
    type RunnerAdmittedFactsDemand,
    type RunnerAdmittedFactsReleaseDemand,
} from '@/agent/runtime/session/process/agentRuntimeDaemonServiceProtocol';

import { registerSessionHandlers } from '@/rpc/handlers/registerSessionHandlers';
import { createFilesystemEffectAdmission } from '@/rpc/handlers/fileSystem/accessPolicy/filesystemEffectAdmission';
import { registerSessionRoleConfigurationHandler } from '@/rpc/handlers/sessionRoleConfiguration';
import { registerActionSpecRpcHandlers } from '@/rpc/handlers/registerActionSpecRpcHandlers';
import { CREW_UPDATE_ACTION_ID_V1 } from '@happier-dev/protocol/sessions/crews/crewActionIdsV1';
import { ROLE_ACTION_IDS_V1 } from '@happier-dev/protocol/prompts/roles/roleActionIdsV1';
import { createRoleSourceReader, type RoleSourceReader } from '@/session/roles/roleSources';
import type { RoleWorkspaceWritesPolicyPreparer } from '@/session/actions/roleActions';
import type { registerCapabilitiesHandlers } from '@/rpc/handlers/capabilities';
import type { SessionRuntimeControls } from '@/rpc/handlers/sessionControls';
import { registerExecutionRunHandlers, type ExecutionRunRpcHandlerContext } from '@/rpc/handlers/executionRuns';
import { createExecutionRunRpcApprovalDeps } from '@/rpc/handlers/executionRuns/createExecutionRunRpcApprovalDeps';
import { createAccountScopedProviderModelProjectionReader } from '@/providers/modelManagement/remoteProjection';
import { createExecutionRunManagedProviderEndpointPreparer, type ExecutionRunManagedProviderEndpointPreparer } from '@/agent/runtime/bridges/executionRun/runtime/managedProvider';
import { createRunnerManagedProviderRunSourceOpener } from '@/agent/runtime/session/process/runnerManagedProviderConsumerAccess';
import type { ResolveManagedProviderPurposeBindingIntent } from '@/providers/managed/resolvePurposeBindingSnapshot';
import { createProviderErrorV1 } from '@happier-dev/protocol/providers/errors';
import { createCliActionExecutor } from '@/session/actions/createCliActionExecutor';
import { createCliActionDeps } from '@/session/actions/createCliActionDeps';
import {
    createRestrictedCurrentSessionListActionDependency,
    createSessionListActionDeps,
} from '@/session/actions/sessionListActionDependency';
import { createAccountServerActionDeps } from '@/api/accountServerActionDeps';
import type { BrowserDaemonControlRoutes } from '@/daemon/browser/control/routes';
import type { BrowserContextRoutes } from '@/daemon/browser/context/routes';
import type { BrowserAutomationRoutes } from '@/daemon/browser/automation/routes';
import type { BrowserUiAutomationRouteOwner } from '@/daemon/runtimeActionExecutor';
import type { BrowserDiagnosticsActionRoutes } from '@/daemon/browser/diagnostics/actionRoutes';
import type { BrowserRecordingRoutes } from '@/daemon/browser/recording/routes';
import type {
    BrowserRecordingComposerAttachInput,
    BrowserRecordingComposerAttachResult,
} from '../../../../daemon/recording/attachToComposer';
import type { LocalServicesRuntimeActionRoutes } from '@/daemon/local/services/actions/runtimeActionExecutor';
import type { DaemonPeerMediationObservabilityRuntimeActionContext } from '@/daemon/peer/mediation/observability/runtimeActionExecutor';
import type { SimulatorPreviewRoutes } from '@/daemon/devices/simulator/previewRoutes.types';
import { readServerIdentityIdFromFeaturesSnapshot, type CliServerFeaturesSnapshot } from '@/features/serverFeaturesClient';
import { resolveUsageLimitRecoveryEnabled } from '@/features/usageLimitRecoveryFeatureGate';
import { fetchSessionById, importHistoricalSessionTranscript } from '@/session/transport/http/sessionsHttp';
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { resolveSessionTransportContext } from '@/session/services/resolveSessionTransportContext';
import { tryDecryptSessionOwnerMetadataView } from '@/session/transport/encryption/sessionEncryptionContext';
import { createServerBackedSessionTranscriptStore } from '@/api/session/createServerBackedSessionTranscriptStore';
import { readOutsideConversation } from '@/api/session/readOutsideConversation';
import {
    DEFAULT_SESSION_TRANSCRIPT_FOLLOW_LEASE_IDLE_TTL_MS,
    createSessionTranscriptFollowLeaseRegistry,
} from '@/api/session/transcriptQueries';
import type { SessionTranscriptActionItem } from '@/api/session/sessionTranscriptActionInput';
import type { RpcHandlerManager } from '@/api/rpc/RpcHandlerManager';
import type { Metadata } from '@/api/types';
import type { ACPMessageData, ACPProvider } from '../../sessionMessageTypes';
import type { TranscriptSessionPort } from '../../transcriptPort';
import { deriveVoiceAgentTurnLocalId, readVoiceAgentTurnPayloadFromMeta } from '@happier-dev/protocol/messages/structured/voiceAgentTurnLocalId';
import { readConnectedServiceMaterializationIdentityV1FromMetadata } from '@happier-dev/protocol/sessions/metadata/connectedServiceMaterializationIdentityV1';
import { readAcpConfiguredBackendV1FromMetadata } from '@happier-dev/protocol/sessions/metadata/acpConfiguredBackendV1';
import type { SessionTranscriptObservationProvenanceV1 } from '@happier-dev/protocol';
import type { ExecutionRunPermissionRequestStoreProvider } from '@/agent/runtime/bridges/executionRun/executionRunPermissionResponseTarget';
import type { RegisteredSessionStateFieldMutationV1 } from '@/api/session/client/transport/mutations/sessionClientDurableMutationTypes';
import type { VoiceAgentTranscriptTurnCommitParams } from '@/api/session/client/transcript/sessionClientTranscriptApi';
import type { SessionStoredContentCryptoContext } from '@/session/transport/encryption/sessionEncryptionContext';
import { createCommittedExecutionRunTranscriptPublisher } from '@/agent/runtime/bridges/executionRun/executionRunTranscriptPublisher';
import { resolveReviewCommentAgentActor } from '@/agent/runtime/bridges/executionRun/backendTargets';
import { isProtectedSessionContributorRun } from '@/agent/runtime/bridges/executionRun/requesterScope';
import type { ApiSessionClient } from '@/api/session/sessionClient';
import type { ExecutionRunHostBridgeContract, ExecutionRunHostDisposeReason } from '@/agent/runtime/bridges/executionRun/executionRunBridgeContract';
import { readAccountIdFromToken } from '@/cloud/decodeJwtPayload';
import { carriesNonLocalRequesterAuthority, readAdmittedActionRequesterAccountId, RequesterWorkAttributionV1Schema, withoutSessionOwnerReceipt } from '@/daemon/lifecycle/requesterWorkAttribution';
import { readRequesterAccountActionContext } from '@/daemon/sessionEncryption/requesterAccountActionContext';
import { projectProtectedSessionRunSettings } from '@/agent/runtime/lifecycle/sessionHostRequesterSettings';
import { findSessionMarkerTrackingKey, hashProcessCommand, readSessionMarker } from '@/daemon/sessionRegistry';
import { processGenerationMatches, readProcessIdentityByPid } from '@/daemon/processIdentity';
import { normalizeServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { createSessionFollowContextReconciler } from '@/agent/runtime/session/follow/sessionFollowContextReconciler';
import { createSessionFollowSourceHydrator, resolveAccountVoiceFollowDisclosure } from '@/agent/runtime/session/follow/sessionFollowSourceHydrator';
import { resolveSessionFollowContextUtf8AllowanceV1 } from '@/agent/runtime/session/follow/sessionFollowContextBudget';
import { createSessionRunReportPolicyReader } from '@/api/sessionFollowCreationPreferences';

export function resolveSessionClientParentProvider(metadata: unknown): ACPProvider {
    const configuredAcpBackendId = typeof readAcpConfiguredBackendV1FromMetadata(metadata)?.backendId === 'string'
        ? String(readAcpConfiguredBackendV1FromMetadata(metadata)?.backendId).trim()
        : '';
    if (configuredAcpBackendId) {
        return configuredAcpBackendId;
    }

    const agentId = resolveAgentIdFromSessionMetadata(metadata);
    if (agentId) return agentId;

    throw new Error('Missing canonical session parent provider identity');
}

export function registerSessionClientRuntimeHandlers(
    params: Readonly<{
        rpcHandlerManager: RpcHandlerManager;
        token: string;
        /** Exact qualified Home captured by the owning Session composition. */
        serverId: string;
        /** Immutable HTTP origin carried by this Session's transport. */
        serverUrl: string;
        /** Verified restricted-runtime principal; absent for ordinary Account clients. */
        runtimePrincipalAccountId?: string;
        /**
         * The Account credentials the owning composition may use for
         * Account-scoped Action policy and approval storage. A restricted
         * Session-runtime composition supplies none, so those consumers return
         * their canonical unavailable outcome instead of borrowing an
         * unrelated Account signed in on that machine.
         */
        readOwnerAccountCredentials: () => Promise<StoredCredentials | null>;
        actionsSettingsProvider?: RuntimeActionSettingsProvider;
        metadataPath: string;
        metadata: unknown;
        /** Machine already bound by the hosting Session's transport composition. */
        localMachineId?: string | null;
        sessionId: string;
        session?: RunnerMcpSessionWithContext<ApiSessionClient>;
        readSessionAttachmentNativeRuntime?: NonNullable<Parameters<typeof registerSessionHandlers>[2]>['readSessionAttachmentNativeRuntime'];
        getSessionMetadata: () => Metadata | null;
        getCurrentSessionSkillItems?: import('@/mcp/runtime/applyRunnerMcpSessionContext').RunnerMcpSessionContextAccessors['getCurrentSessionSkillItems'];
        readRoleSources?: RoleSourceReader;
        getCurrentResolvedRoles?: () => import('@happier-dev/protocol').ResolvedRolesSnapshotV1;
        getCurrentWorkspaceWrites?: () => 'allow' | 'deny' | undefined;
        prepareWorkspaceWritesPolicy?: RoleWorkspaceWritesPolicyPreparer;
        sessionRuntimeControls?: SessionRuntimeControls | null;
        revalidateExplicitUserRequest?: NonNullable<Parameters<typeof registerSessionHandlers>[2]>['revalidateExplicitUserRequest'];
        waitForSessionRuntimeControls?: (signal?: AbortSignal) => Promise<boolean>;
        /** Join the owning Session's initial control installation, without a separate startup deadline. */
        waitForAppliedChildSelectionReader?: (signal: AbortSignal) => Promise<boolean>;
        enqueueSessionUserMessage: (request: Readonly<{
            callerInputAuthorization?: import('@happier-dev/protocol').ExternalActionExecutionAuthorizationV1;
            text: string;
            localId?: string;
            meta?: Record<string, unknown>;
            requestedAction?: import('@happier-dev/protocol').PendingRequestedActionV1;
            recipient?: import('@happier-dev/protocol').ParticipantRecipientV1;
        }>) => Promise<void> | void;
        enqueueUserTextMessageCommitted: (
            text: string,
            opts: { localId: string; meta?: Record<string, unknown>; provenance: SessionTranscriptObservationProvenanceV1 },
        ) => Promise<Readonly<{ persisted: boolean; delivered: boolean }>>;
        enqueueAgentMessageCommitted: NonNullable<TranscriptSessionPort['enqueueAgentMessageCommitted']>;
        enqueueVoiceAgentTranscriptTurnCommitted: (
            provider: ACPProvider,
            params: VoiceAgentTranscriptTurnCommitParams,
        ) => Promise<Readonly<{ persisted: boolean; delivered: boolean }>>;
        sendAgentMessageEphemeral: NonNullable<TranscriptSessionPort['sendAgentMessageEphemeral']>;
        sendAgentMessageEphemeralDelta?: TranscriptSessionPort['sendAgentMessageEphemeralDelta'];
        getEphemeralStreamConnectionEpoch?: () => number;
        enqueueRegisteredSessionStateFieldMutation?: (mutation: RegisteredSessionStateFieldMutationV1) => void | Promise<void>;
        getTranscriptQueryContext: () => Readonly<
            | { encryptionMode: 'plain' }
            | {
                encryptionMode: 'e2ee';
                encryptionKey: Uint8Array;
                encryptionVariant: 'legacy' | 'dataKey';
            }
        >;
        getAgentStateRequestStore?: ExecutionRunPermissionRequestStoreProvider;
        getBrowserDaemonControlRoutes?: (() => BrowserDaemonControlRoutes | null) | null;
        getBrowserDaemonContextRoutes?: (() => BrowserContextRoutes | null) | null;
        getBrowserDaemonAutomationRoutes?: (() => BrowserAutomationRoutes | null) | null;
        getBrowserUiAutomation?: (() => BrowserUiAutomationRouteOwner | null) | null;
        getBrowserDiagnosticsActionRoutes?: (() => BrowserDiagnosticsActionRoutes | null) | null;
        getBrowserRecordingRoutes?: (() => BrowserRecordingRoutes | null) | null;
        attachBrowserRecordingToComposer?: (
            input: BrowserRecordingComposerAttachInput,
        ) => Promise<BrowserRecordingComposerAttachResult>;
        getLocalServicesRuntimeActionRoutes?: (() => LocalServicesRuntimeActionRoutes | null) | null;
        getSimulatorPreviewRoutes?: (() => SimulatorPreviewRoutes | null) | null;
        getPeerMediationObservabilityRuntimeActionContext?: (() => DaemonPeerMediationObservabilityRuntimeActionContext | null) | null;
        getServerFeaturesSnapshot?: (() => CliServerFeaturesSnapshot | undefined) | null;
        createCapabilitiesApiClient?: NonNullable<
            Parameters<typeof registerCapabilitiesHandlers>[1]
        >['createApiClient'];
        persistVoiceAgentRunMetadataFromPublicRun: (run: unknown, welcomedEpoch?: number) => void;
        socketEmitExecutionRunUpdated: (run: ExecutionRunSessionUpdateState) => void;
        observeExecutionRunPublicState?: (run: unknown) => void;
    }>,
): ReturnType<typeof registerSessionHandlers> & Readonly<{
    refreshDemandedMcpCatalog(signal?: AbortSignal): Promise<void>;
    disposeExecutionRuns(reason?: ExecutionRunHostDisposeReason): Promise<void>;
}> {
    if (params.session) {
        registerDiscussionAgentPublisher({ rpcHandlerManager: params.rpcHandlerManager, serverId: params.serverId,
            machineId: params.localMachineId,
            serverUrl: params.serverUrl, session: params.session, readOwnerAccountCredentials: params.readOwnerAccountCredentials,
            getServerIdentityId: () => params.session?.getServerIdentityId(),
            isApprovalExecutionOriginCurrent: args => isApprovalExecutionOriginCurrent(args),
            executeSourceAction: async (actionId, input, context) => {
                if (actionId !== 'session.transcript.get' && actionId !== 'doc.read' && actionId !== 'workflow.run.invocations.get') {
                    return { ok: false, errorCode: 'unsupported_action', error: 'unsupported_action' };
                }
                const credentialed = await resolveCredentialedRoleParams(context.signal);
                if (!credentialed) return { ok: false, errorCode: 'approval_context_unavailable', error: 'approval_context_unavailable' };
                return await createCliActionExecutor(credentialed).execute(actionId, input, context);
            } });
        registerSessionMessageReplyObservation({ rpcHandlerManager: params.rpcHandlerManager, session: params.session });
    }
    const readOwnerAccountCredentials = params.readOwnerAccountCredentials;
    const roleAccountScopeKey = runWithServerHttpBaseUrl(params.serverUrl,
        () => resolveAccountSettingsScopeKeyForToken(params.token));
    const roleAccountLifetimeToken = getActiveAccountSettingsSnapshotLifetimeToken();
    const actionsSettingsProvider: RuntimeActionSettingsProvider = params.actionsSettingsProvider ?? {
        ...createActionSettingsProvider({
        scopeKey: roleAccountScopeKey,
        getAccountSettings: () => ownerAccountSettingsForRuntime,
        }),
        getAccountRoleOverrides: () => {
            const snapshot = ownerAccountSettingsForRuntime ? ownerAccountOperationContext?.readSnapshot() : null;
            return snapshot ? readAccountRoleOverridesFromSnapshot(snapshot)
                : { status: 'unavailable', reason: 'source-unavailable' };
        },
    };
    const approvalServerId = params.serverId;
    const approvalServerApiUrl = params.serverUrl;
    const tokenAccountId = readAccountIdFromToken(params.token);
    const restrictedRuntimeAdmission = params.runtimePrincipalAccountId !== undefined
        && tokenAccountId !== null
        && params.runtimePrincipalAccountId === tokenAccountId
        ? Object.freeze({
            accountId: tokenAccountId,
            credentials: Object.freeze({ token: params.token, encryption: null }),
        })
        : null;
    // Account G's Session on Account M's Machine: G is the runtime principal, the token is M's bearer.
    const guestSession = params.runtimePrincipalAccountId !== undefined && restrictedRuntimeAdmission === null;
    const runtimeAccountId = params.runtimePrincipalAccountId !== undefined
        ? restrictedRuntimeAdmission?.accountId
        : tokenAccountId ?? undefined;
    const markerReadScope = Object.freeze({ happyHomeDir: configuration.happyHomeDir,
        publicReleaseRing: configuration.publicReleaseRing });
    const readRequesterWorkAttributionV1 = async () => {
        if (!runtimeAccountId) return null;
        const credentials = await readOwnerAccountCredentials();
        if (!credentials || credentials.token !== params.token) return null;
        const scope = credentials.requesterSessionCredentialScope;
        if (scope && (scope.serverId !== params.serverId
            || scope.serverHttpBaseUrl !== normalizeServerHttpBaseUrl(params.serverUrl))) return null;
        const child = scope?.requesterSession;
        if (child) {
            return child.sessionId === params.sessionId
                && child.attribution.serverId === params.serverId
                && child.attribution.accountId === runtimeAccountId ? child.attribution : null;
        }
        // Ordinary daemon-launched custody already has a canonical accepted
        // marker. Only its exact live process generation may supply this fact.
        const trackingKey = await findSessionMarkerTrackingKey({ pid: process.pid, sessionId: params.sessionId }, markerReadScope);
        if (!trackingKey) return null;
        const [marker, identity] = await Promise.all([
            readSessionMarker(trackingKey, markerReadScope), readProcessIdentityByPid(process.pid),
        ]);
        const stamp = marker?.requesterWorkAttributionV1;
        if (!marker || !identity || !stamp || marker.pid !== process.pid
            || marker.happySessionId !== params.sessionId
            || stamp.serverId !== params.serverId || stamp.accountId !== runtimeAccountId
            || marker.processStartTimeMs === undefined || identity.processStartTimeMs === undefined
            || !processGenerationMatches(marker.processStartTimeMs, identity.processStartTimeMs)
            || !marker.processCommandHash || marker.processCommandHash !== hashProcessCommand(identity.command)) return null;
        return Object.freeze(RequesterWorkAttributionV1Schema.parse(stamp));
    };
    const transcriptQueryContext = params.getTranscriptQueryContext();
    const transcriptTransportContext: SessionStoredContentCryptoContext =
        transcriptQueryContext.encryptionMode === 'plain'
            ? { mode: 'plain', ctx: null }
            : { mode: 'e2ee', ctx: transcriptQueryContext };
    const sessionTransportMaterial = transcriptQueryContext.encryptionMode === 'plain'
        ? { mode: 'plain' as const }
        : { mode: 'e2ee' as const, dataEncryptionKey: transcriptQueryContext.encryptionKey };
    const parentProvider = resolveSessionClientParentProvider(params.metadata);
    const workingDirectory = params.metadataPath ?? sessionWorkingDirectory();
    const metadataMachineId = typeof (params.metadata as { machineId?: unknown })?.machineId === 'string'
        ? (params.metadata as { machineId: string }).machineId.trim()
        : '';
    const currentMetadataMachineId = params.getSessionMetadata()?.machineId;
    const sessionMachineId = params.localMachineId?.trim()
        || (typeof currentMetadataMachineId === 'string' ? currentMetadataMachineId.trim() : '')
        || metadataMachineId;
    const parentSessionForTools = params.session;
    const accountVoiceFollowReconciler = parentSessionForTools && runtimeAccountId
        ? createSessionFollowContextReconciler({
            session: parentSessionForTools,
            observer: {
                kind: 'account_voice',
                accountId: runtimeAccountId,
                voiceSessionId: parentSessionForTools.sessionId,
            },
            hydrateObservation: async (input) => {
                const credentials = await readOwnerAccountCredentials();
                if (!credentials) return null;
                // The Account's Voice disclosure policy bounds this daemon read
                // exactly as it bounds the foreground Voice path: content switches,
                // update level (`none` discloses nothing), the user-message filter
                // and the snippet count, all from the same Protocol owners.
                const disclosure = resolveAccountVoiceFollowDisclosure(await resolveOwnerAccountSettings());
                return await createSessionFollowSourceHydrator({
                    session: parentSessionForTools,
                    credentials,
                    disclosure,
                })(input);
            },
        })
        : null;
    let ownerAccountSettingsForRuntime: AccountSettings | null = null;
    let ownerAccountOperationContext: SavedSecretOperationContextV1 | undefined;
    let disposed = false;
    const runtimeControlsLifetime = new AbortController();
    const ownerAccountIsCurrent = async () => {
        if (disposed) return false;
        const credentials = await readOwnerAccountCredentials();
        const scope = credentials?.requesterSessionCredentialScope;
        return !disposed && credentials?.token === params.token && (!scope || scope.serverId === params.serverId
            && scope.serverHttpBaseUrl === normalizeServerHttpBaseUrl(params.serverUrl));
    };
    const ownerAccountSnapshots = createExecutionRunAccountSettingsSnapshotResolver({ machineId: sessionMachineId, serverHttpBaseUrl: params.serverUrl,
        readCredentials: async () => await ownerAccountIsCurrent() ? await readOwnerAccountCredentials() : null,
        isOwnerCurrent: () => !disposed, onSettings: settings => { ownerAccountSettingsForRuntime = settings; } });
    const resolveOwnerAccountSettingsSnapshot = Object.assign(async (input?: Parameters<AccountSettingsSnapshotResolver>[0]) => {
        const snapshot = await ownerAccountSnapshots(input).catch((error: unknown) => {
            // The reader refuses because this Session is ending, not because its Account changed.
            if (disposed && !input?.signal?.aborted) {
                throw createActionExecuteFailureError({ ok: false, ...buildSessionRunnerUnavailableRefusal() });
            }
            throw error;
        });
        ownerAccountOperationContext = ownerAccountSnapshots.readOperationContext() ?? undefined;
        return snapshot;
    }, { readOperationContext: ownerAccountSnapshots.readOperationContext });
    // Run material belongs to the original opened Session's Account holder.
    // The registrar's independent settings reader serves other Session Actions;
    // it cannot reconstruct the Agent's identity or isolation preference.
    const readRunAccountResolver = async (signal?: AbortSignal) => {
        signal?.throwIfAborted();
        if (!params.sessionRuntimeControls?.resolveAccountSettingsSnapshot && !disposed) {
            await params.waitForSessionRuntimeControls?.(signal ?? runtimeControlsLifetime.signal);
        }
        signal?.throwIfAborted();
        const resolver = params.sessionRuntimeControls?.resolveAccountSettingsSnapshot;
        if (disposed || !resolver) return refuseMcpExecutionSource('requester_authority_unavailable');
        return resolver;
    };
    const assertRunAccountResolverCurrent = (resolver: AccountSettingsSnapshotResolver, signal?: AbortSignal) => {
        signal?.throwIfAborted();
        if (disposed || params.sessionRuntimeControls?.resolveAccountSettingsSnapshot !== resolver) {
            refuseMcpExecutionSource('requester_authority_unavailable');
        }
    };
    // The Session publishes its runtime controls after this registrar opens.
    // Keep the accessors live across that publication and its later withdrawal.
    const resolveRunAccountSettingsSnapshot: AccountSettingsSnapshotResolver = Object.defineProperties(async (
        demand?: Parameters<AccountSettingsSnapshotResolver>[0],
    ) => {
        const resolver = await readRunAccountResolver(demand?.signal);
        const snapshot = await resolver(demand);
        assertRunAccountResolverCurrent(resolver, demand?.signal);
        return snapshot;
    }, Object.getOwnPropertyDescriptors({
        readOperationContext: () => disposed ? null
            : params.sessionRuntimeControls?.resolveAccountSettingsSnapshot?.readOperationContext?.() ?? null,
        get admittedAccountScopeKey() {
            return disposed ? undefined : params.sessionRuntimeControls?.resolveAccountSettingsSnapshot?.admittedAccountScopeKey;
        },
        get readAdmittedFacts(): AccountSettingsSnapshotResolver['readAdmittedFacts'] {
            const read = disposed ? undefined : params.sessionRuntimeControls?.resolveAccountSettingsSnapshot?.readAdmittedFacts;
            if (!read) return undefined;
            return async (demand: RunnerAdmittedFactsDemand, signal?: AbortSignal): Promise<RunnerAdmittedFacts> => {
                const resolver = await readRunAccountResolver(signal);
                const currentRead = resolver.readAdmittedFacts;
                if (!currentRead) {
                    throw new PluginError({ code: REQUESTER_ADMITTED_FACTS_UNAVAILABLE,
                        message: 'Requester Session facts are unavailable' });
                }
                const facts = await currentRead(demand, signal);
                assertRunAccountResolverCurrent(resolver, signal);
                return facts;
            };
        },
        get releaseAdmittedFacts(): AccountSettingsSnapshotResolver['releaseAdmittedFacts'] {
            const release = disposed ? undefined : params.sessionRuntimeControls?.resolveAccountSettingsSnapshot?.releaseAdmittedFacts;
            if (!release) return undefined;
            return async (demand: RunnerAdmittedFactsReleaseDemand, signal?: AbortSignal): Promise<void> => {
                const resolver = await readRunAccountResolver(signal);
                const currentRelease = resolver.releaseAdmittedFacts;
                if (!currentRelease) {
                    throw new PluginError({ code: REQUESTER_ADMITTED_FACTS_UNAVAILABLE,
                        message: 'Requester Session facts are unavailable' });
                }
                await currentRelease(demand, signal);
                assertRunAccountResolverCurrent(resolver, signal);
            };
        },
        readAgentExecutionContext: async (signal?: AbortSignal) => {
            const resolver = await readRunAccountResolver(signal);
            const context = await resolver.readAgentExecutionContext?.(signal);
            assertRunAccountResolverCurrent(resolver, signal);
            if (!context) return refuseMcpExecutionSource('requester_authority_unavailable');
            return context;
        },
    } satisfies Pick<AccountSettingsSnapshotResolver,
        'readOperationContext' | 'admittedAccountScopeKey' | 'readAdmittedFacts' | 'releaseAdmittedFacts' | 'readAgentExecutionContext'>));
    const resolveOwnerAccountSettings = async (demand?: Parameters<AccountSettingsSnapshotResolver>[0]): Promise<AccountSettings | null> => {
        return (await resolveOwnerAccountSettingsSnapshot(demand))?.settings ?? null;
    };
    const runnerEnvironment = sessionProcessEnvironment();
    const launch = readHostedSessionScope()?.protectedRequesterLaunch;
    const protectedRequesterLaunch = launch?.projection.sessionId === params.sessionId ? launch : undefined;
    // The protected Session's admitted facts belong to its requester. Work another
    // person requested in this Session, or work without a recorded requester, never reads them.
    const isProtectedSessionContributor = (requesterAccountId: string | undefined) => Boolean(protectedRequesterLaunch
        && isProtectedSessionContributorRun(protectedRequesterLaunch.projection.accountId, requesterAccountId));
    const resolveProtectedVoicePromptPreparation: ExecutionRunRpcHandlerContext['resolveProtectedVoicePromptPreparation'] =
        protectedRequesterLaunch ? async ({ sessionId, requesterAccountId, authorization, signal }) => {
            const projection = protectedRequesterLaunch.projection;
            const unavailable = () => new PluginError({ code: REQUESTER_ADMITTED_FACTS_UNAVAILABLE,
                message: 'Requester Voice prompt is unavailable' });
            if (sessionId !== params.sessionId || authorization && authorization.binding.serverIdentityId !== projection.homeServerIdentityId) {
                throw unavailable();
            }
            if (isProtectedSessionContributor(requesterAccountId)) {
                // A contributor reads their own prompt, through their own signed admission only.
                const requester = authorization && authorization.binding.accountId === requesterAccountId
                    ? readRequesterAccountActionContext(authorization) : undefined;
                if (!authorization || !requester || !await requester.savedSecretOperationContext.isCurrent(signal)) throw unavailable();
                const { resolveCliVoicePromptPreparation } = await import('@/agent/prompts/library/resolveCliVoicePromptStackBlocks');
                return await resolveCliVoicePromptPreparation({ sessionId, signal,
                    // The shared part of a Session doesn't name its computer and folder; this process runs there.
                    machineId: sessionMachineId, directory: workingDirectory,
                    serverId: authorization.binding.serverIdentityId, serverUrl: requester.serverHttpBaseUrl,
                    credentials: requester.credentials, operationContext: requester.savedSecretOperationContext });
            }
            const resolver = await readRunAccountResolver(signal);
            const facts = await resolver.readAdmittedFacts?.({ kind: 'session_voice_prompt' }, signal);
            assertRunAccountResolverCurrent(resolver, signal);
            if (facts?.kind !== 'session_voice_prompt') throw unavailable();
            return facts.preparation;
        } : undefined;
    const readProtectedRunSettings: ExecutionRunRpcHandlerContext['readProtectedRunSettings'] =
        protectedRequesterLaunch ? async (context) => {
            const signal = context?.signal;
            const caller = withoutSessionOwnerReceipt(params.sessionId, context);
            const requesterAccountId = readAdmittedActionRequesterAccountId(caller)
                ?? (caller !== context && context?.authority === 'present_user' && !context.agentAuthoredContent
                    && !context.actionRequestAttributionV1 && !carriesNonLocalRequesterAuthority(caller)
                    && (!context.actionCaller || context.actionCaller.kind === 'host')
                    ? protectedRequesterLaunch.projection.accountId : undefined);
            if (isProtectedSessionContributor(requesterAccountId)) {
                const authorization = context?.externalActionExecutionAuthorization ?? context?.callerInputAuthorization;
                const requester = readRequesterAccountActionContext(authorization);
                const snapshot = requester?.savedSecretOperationContext.readSnapshot();
                if (!requester || requester.authorization.binding.accountId !== requesterAccountId
                    || !snapshot || !await requester.savedSecretOperationContext.isCurrent(signal)) {
                    throw new PluginError({ code: REQUESTER_ADMITTED_FACTS_UNAVAILABLE,
                        message: 'Requester Run settings are unavailable' });
                }
                return projectProtectedSessionRunSettings(snapshot);
            }
            const resolver = await readRunAccountResolver(signal);
            const facts = await resolver.readAdmittedFacts?.({ kind: 'execution_run_settings' }, signal);
            assertRunAccountResolverCurrent(resolver, signal);
            if (facts?.kind !== 'execution_run_settings') {
                throw new PluginError({ code: REQUESTER_ADMITTED_FACTS_UNAVAILABLE,
                    message: 'Requester Run settings are unavailable' });
            }
            return facts.settings;
        } : undefined;
    const isSessionRunContributor = (requesterAccountId: string | undefined) => protectedRequesterLaunch
        ? isProtectedSessionContributor(requesterAccountId)
        : requesterAccountId !== undefined && requesterAccountId !== runtimeAccountId;
    const bindRunReferenceReads: NonNullable<NativeAgentSessionInteractionHostBinding['bindRunReferenceReads']> = ({ requesterAccountId, authorization }) => {
        if (!isSessionRunContributor(requesterAccountId)) {
            const readReferenceAction = readRuntimeCallback(() => params.sessionRuntimeControls?.readReferenceAction);
            return { ...(readReferenceAction ? { readReferenceAction } : {}),
                ...(protectedRequesterLaunch ? { readWidgetMentions: async (references, signal) =>
                    await params.sessionRuntimeControls?.readWidgetMentions?.(references, signal)
                        ?? unavailableWidgetMentions(references, REQUESTER_ADMITTED_FACTS_UNAVAILABLE) } : {}) };
        }
        // A contributor's Run reads their own Widgets and Workflows, through their own signed admission only.
        const admission = authorization?.binding.accountId === requesterAccountId ? authorization : undefined;
        return { readReferenceAction: async (actionId, input, signal) => {
            const { readAdmittedRunReference } = await import('@/daemon/agentRuntime/readAdmittedWidgets');
            return await readAdmittedRunReference(admission, actionId, input, signal);
        } };
    };
    const readManagedRunServices = () => disposed ? undefined : params.sessionRuntimeControls?.managedProviderRunServices;
    const resolveManagedPurposeBindingIntent: ResolveManagedProviderPurposeBindingIntent = async input => {
        const managedRunServices = readManagedRunServices();
        if (!managedRunServices) throw createProviderErrorV1('provider_authorization_changed', {});
        const snapshot = await resolveOwnerAccountSettingsSnapshot({ signal: input.signal });
        const isCurrent = async () => await ownerAccountIsCurrent() && readManagedRunServices() === managedRunServices;
        if (!snapshot?.scopeKey || !await isCurrent()) throw createProviderErrorV1('provider_authorization_changed', {});
        const result = await managedRunServices.resolvePurpose({ ...input, serviceRefs: [...input.serviceRefs],
            expectedAccountSettingsScopeKey: snapshot.scopeKey });
        input.signal.throwIfAborted();
        if (!await isCurrent()) throw createProviderErrorV1('provider_authorization_changed', {});
        return result.binding;
    };
    const prepareManagedEndpoint: ExecutionRunManagedProviderEndpointPreparer = async input => {
        const managedRunServices = readManagedRunServices();
        if (!managedRunServices || !runtimeAccountId) throw createProviderErrorV1('provider_authorization_changed', {});
        // A retained endpoint belongs to the services that opened it. Replacement
        // must withdraw that authority rather than switch its reads to a new owner.
        const isOwnerCurrent = async () => await ownerAccountIsCurrent() && readManagedRunServices() === managedRunServices;
        return await createExecutionRunManagedProviderEndpointPreparer({ machineId: sessionMachineId, accountId: runtimeAccountId,
            readAccountSettingsSnapshot: resolveOwnerAccountSettingsSnapshot,
            resolveManagedPurposeBindingIntent,
            openSource: createRunnerManagedProviderRunSourceOpener({ services: managedRunServices, isOwnerCurrent }),
        })(input);
    };
    const readCodingPromptBehavior = () => disposed ? null : params.sessionRuntimeControls?.readCodingPromptBehavior?.() ?? null;
    const readAppliedChildSelection = async (options?: Readonly<{ waitForReady?: boolean; signal?: AbortSignal }>) => {
        if (options?.waitForReady && !params.sessionRuntimeControls?.readAppliedChildSelection && !disposed) {
            await params.waitForAppliedChildSelectionReader?.(runtimeControlsLifetime.signal);
        }
        const controls = params.sessionRuntimeControls;
        const reader = controls?.readAppliedChildSelection;
        if (disposed || !reader) {
            const reason = controls ? 'applied_child_selection_reader_unavailable' : 'session_runtime_controls_unavailable';
            logger.infoFile('[Session] Applied parent selection unavailable', {
                sessionId: params.sessionId, runnerPid: process.pid, reason,
            });
            return { status: 'unavailable' as const };
        }
        const selection = await reader(options);
        return disposed || params.sessionRuntimeControls?.readAppliedChildSelection !== reader
            ? { status: 'unavailable' as const } : selection ?? { status: 'unavailable' as const };
    };
    const permissionOwnerUnavailable = () => Object.assign(new Error('Session permission owner is unavailable'), {
        code: 'execution_run_interaction_unavailable',
    });
    function readRuntimeCallback<Args extends unknown[], Result>(read: () => ((...args: Args) => Promise<Result>) | undefined) {
        const callback = disposed ? undefined : read();
        if (!callback) return undefined;
        return async (...args: Args): Promise<Result> => {
            if (disposed || read() !== callback) throw permissionOwnerUnavailable();
            const result = await callback(...args);
            if (disposed || read() !== callback) throw permissionOwnerUnavailable();
            return result;
        };
    }
    const sessionInteractionHost = parentSessionForTools
        ? {
            session: parentSessionForTools,
            machineId: sessionMachineId,
            readOwnerAccountCredentials,
            readCodingPromptBehavior,
            readAppliedChildSelection,
            readCurrentTurnId: () => disposed ? null : parentSessionForTools.getActiveTurnPermissionWitness?.()?.turnId,
            get readReferenceAction() {
                return readRuntimeCallback(() => params.sessionRuntimeControls?.readReferenceAction);
            },
            bindRunReferenceReads,
            get permissionHandler() {
                const handler = disposed ? null : params.sessionRuntimeControls?.readPermissionHandler?.();
                if (!handler) throw permissionOwnerUnavailable();
                return handler;
            },
            get listSkills() {
                return readRuntimeCallback(() => params.sessionRuntimeControls?.listSkills);
            },
            get listVendorPlugins() {
                return readRuntimeCallback(() => params.sessionRuntimeControls?.listVendorPlugins);
            },
            get resolveComposerReference() {
                return readRuntimeCallback(() => params.sessionRuntimeControls?.resolveComposerReference);
            },
            get resolveComposerAttachmentForDispatch() {
                return readRuntimeCallback(() => params.sessionRuntimeControls?.resolveComposerAttachmentForDispatch);
            },
            prepareRunTeamCredentialProviderBinding: async ({ runId, agentId, selection: explicitSelection }: Readonly<{
                runId: string;
                agentId: string;
                selection?: TeamCredentialProviderModelSelectionV1;
            }>) => {
                const prepare = params.sessionRuntimeControls?.prepareRunTeamCredentialProviderBinding;
                if (!prepare || !explicitSelection) return null;
                return await prepare({
                    runId,
                    agentId,
                    resourceId: explicitSelection.resourceId,
                    modelId: explicitSelection.modelId,
                    selection: explicitSelection,
                });
            },
            ...(accountVoiceFollowReconciler
                ? {
                    prepareAccountVoiceFollowContext: async (input: Readonly<{
                        executionRunId: string;
                        requiredPrompt: string;
                        signal: AbortSignal;
                    }>) => {
                        const allowance = resolveSessionFollowContextUtf8AllowanceV1({
                            requiredPrompt: input.requiredPrompt,
                            activeModelId: null,
                            contextUsage: null,
                        });
                        return await accountVoiceFollowReconciler({
                            signal: input.signal,
                            maxFollowContextUtf8Bytes: allowance.maxUtf8Bytes,
                            executionRunId: input.executionRunId,
                        });
                    },
                }
                : {}),
            /**
             * Composes this parent Session's effective tool profile for one
             * Session-owned Run. Configured third-party servers stay exactly as the
             * Session materialization owner resolved them; only the built-in Happier
             * bridge is rebound to the Run's permission mode, location, lifetime and
             * own admitted turn.
             */
            composeRunToolBinding: (request: NativeAgentSessionRunToolBindingRequest) => runWithServerHttpBaseUrl(params.serverUrl, async () => {
                const ownerCredentials = await readOwnerAccountCredentials();
                const credentials = ownerCredentials ?? restrictedRuntimeAdmission?.credentials ?? null;
                if (!credentials) {
                    logger.infoFile('[Session] Run tool binding unavailable', {
                        sessionId: params.sessionId, runId: request.runId, agentId: request.agentId,
                        credentialKind: 'none', runtimePrincipalAccountId: params.runtimePrincipalAccountId ?? null,
                        catalogEntryPresent: Boolean(request.agentCatalogEntry),
                        agentToolsDelivery: request.agentCatalogEntry?.toolDelivery ?? null,
                    });
                    return { supportedSessionReadActions: [], dispose: (): void => undefined };
                }
                // A contributor's Run gets this Session's tools without its
                // requester's selected MCP servers, their saved secrets or Skills.
                const contributorRun = isSessionRunContributor(request.requesterAccountId);
                const managedMcpExplicitlyEmpty = contributorRun || (request.capabilitySelection?.mcp
                    ? hasExplicitlyEmptyManagedMcpSelection({ mcpSelectionV1: request.capabilitySelection.mcp })
                    : hasExplicitlyEmptyManagedMcpSelection(parentSessionForTools.getMetadataSnapshot()));
                const agentToolsDelivery = resolveAgentToolsDelivery(request.agentId, request.agentCatalogEntry ?? null);
                const agentAcceptsUserMcp = agentReceivesUserMcpServersV1(agentToolsDelivery);
                const readAdmittedFacts = resolveRunAccountSettingsSnapshot.readAdmittedFacts;
                const usesDaemonAdmittedFacts = readAdmittedFacts !== undefined;
                const readsRequesterAccount = !contributorRun && !usesDaemonAdmittedFacts;
                const readAdmittedMcp = usesDaemonAdmittedFacts && agentAcceptsUserMcp && !managedMcpExplicitlyEmpty;
                const readAdmittedSkills = usesDaemonAdmittedFacts && !contributorRun && agentToolsDelivery !== 'unsupported';
                const admittedMcpOccurrence = readAdmittedMcp ? request.readCurrentRunOccurrence(request.runId) : null;
                if (readAdmittedMcp && !admittedMcpOccurrence) {
                    throw new PluginError({ code: 'mcp_request_auth_not_active', message: 'MCP request-auth is unavailable' });
                }
                const capabilities = readAdmittedFacts && (readAdmittedMcp || readAdmittedSkills)
                    ? await readAdmittedFacts({
                        kind: 'selected_run_capabilities',
                        runId: request.runId,
                        agentId: request.agentId,
                        directory: request.cwd,
                        skills: readAdmittedSkills,
                        ...(admittedMcpOccurrence ? { executionRunOccurrenceId: admittedMcpOccurrence.occurrenceId } : {}),
                        ...(request.capabilitySelection ? { capabilitySelection: request.capabilitySelection } : {}),
                        ...(request.projectContext ? { projectContext: request.projectContext } : {}),
                    }, request.signal)
                    : undefined;
                const prepared = capabilities?.kind === 'selected_run_capabilities' ? capabilities : undefined;
                const admittedManagedMcp = prepared?.mcp;
                const admittedSkills = prepared?.skills;
                const releaseAdmittedFacts = resolveRunAccountSettingsSnapshot.releaseAdmittedFacts;
                let releaseAdmittedMcpPromise: Promise<void> | null = null;
                const releaseAdmittedMcp = async () => {
                    if (!admittedManagedMcp?.preparationId) return;
                    if (!releaseAdmittedFacts) {
                        throw new PluginError({ code: REQUESTER_ADMITTED_FACTS_UNAVAILABLE,
                            message: 'Requester Session facts are unavailable' });
                    }
                    releaseAdmittedMcpPromise ??= releaseAdmittedFacts({ kind: 'selected_mcp', runId: request.runId,
                        preparationId: admittedManagedMcp.preparationId }).catch(error => {
                        releaseAdmittedMcpPromise = null;
                        throw error;
                    });
                    await releaseAdmittedMcpPromise;
                };
                if (admittedManagedMcp?.preparationId && !releaseAdmittedFacts) {
                    throw new PluginError({ code: REQUESTER_ADMITTED_FACTS_UNAVAILABLE,
                        message: 'Requester Session facts are unavailable' });
                }
                try {
                if ((readAdmittedMcp && !admittedManagedMcp) || (readAdmittedSkills && !admittedSkills)) {
                    throw new PluginError({ code: REQUESTER_ADMITTED_FACTS_UNAVAILABLE,
                        message: 'Requester Session facts are unavailable' });
                }
                const context = ownerCredentials && !managedMcpExplicitlyEmpty && readsRequesterAccount
                    ? await resolveRunAccountSettingsSnapshot.readAgentExecutionContext?.(request.signal) : null;
                if (ownerCredentials && !managedMcpExplicitlyEmpty && readsRequesterAccount && !context) {
                    return refuseMcpExecutionSource('requester_authority_unavailable');
                }
                const readExecutionSource = !readsRequesterAccount ? undefined : async (signal?: AbortSignal): Promise<McpExecutionSource> => {
                    const current = await resolveRunAccountSettingsSnapshot.readAgentExecutionContext?.(signal);
                    if (!current) return refuseMcpExecutionSource('requester_authority_unavailable');
                    return { kind: 'requester', identity: current.requesterIdentity };
                };
                const { toAgentSessionMcpLaunchConfigs } = await import('@/agent/runtime/registry/engineRegistry/nativeAgentSession');
                const accountSettingsSnapshot = ownerCredentials && readsRequesterAccount
                    ? await resolveRunAccountSettingsSnapshot({ mcpServerCatalog: !managedMcpExplicitlyEmpty, signal: request.signal })
                    : null;
                const runAccountOperationContext = !readsRequesterAccount ? undefined
                    : resolveRunAccountSettingsSnapshot.readOperationContext?.();
                if (ownerCredentials && !managedMcpExplicitlyEmpty && readsRequesterAccount && !runAccountOperationContext) {
                    return refuseMcpExecutionSource('requester_authority_unavailable');
                }
                const accountSettings = accountSettingsSnapshot?.settings ?? null;
                // An explicit view, not a spread of the live client: the durable
                // Session client owns prototype-bound behavior the MCP seam must
                // reach through its real methods.
                let runSkills: RunnerSkillsResult | null = null;
                const parentMcpSession = applyRunnerMcpSessionContext({
                    sessionId: parentSessionForTools.sessionId,
                    ownAccountId: parentSessionForTools.ownAccountId,
                    rpcHandlerManager: params.rpcHandlerManager,
                    updateMetadata: (updater) => parentSessionForTools.updateMetadata(updater),
                    enqueueSessionEventCommitted: (...args) => parentSessionForTools.enqueueSessionEventCommitted(...args),
                    getMetadataSnapshot: () => parentSessionForTools.getMetadataSnapshot(),
                    getBackendTarget: () => parentSessionForTools.getBackendTarget?.() ?? null,
                    ...(admittedSkills && readAdmittedFacts ? {
                        readAdmittedSkill: createAdmittedSkillReader({
                            sessionId: params.sessionId,
                            signal: request.signal,
                            isCurrent: () => request.isCurrent(),
                            readItems: () => readRunnerDeliveredSkillItems(runSkills),
                            readAdmittedFacts,
                        }),
                    } : {}),
                    getPluginMcpRuntimeRegistry: () => parentSessionForTools.getPluginMcpRuntimeRegistry?.() ?? null,
                    getMcpRequestAuthPort: () => parentSessionForTools.getMcpRequestAuthPort?.(),
                    readDaemonPluginToolCatalog: parentSessionForTools.readDaemonPluginToolCatalog,
                    getServerBinding: () => ({
                        serverId: approvalServerId,
                        serverUrl: approvalServerApiUrl,
                    }),
                    getServerFeaturesSnapshot: () => params.getServerFeaturesSnapshot?.(),
                    confirmSessionAction: (confirmation, binding) =>
                        parentSessionForTools.confirmSessionAction(confirmation, binding),
                    // The Run's Board and Discussions are its parent Session's,
                    // opened with the material this client already holds.
                    getStoredContentEncryptionContext: () => transcriptQueryContext.encryptionMode === 'plain'
                        ? { mode: 'plain' as const }
                        : { mode: 'e2ee' as const, ctx: transcriptQueryContext },
                } satisfies HappyMcpSessionClient, {
                    getCurrentSessionSkillItems: () => request.isCurrent() && !request.signal.aborted
                        ? readRunnerDeliveredSkillItems(runSkills)
                        : null,
                    getCurrentSessionLocation: () => ({
                        path: workingDirectory,
                        machineId: sessionMachineId,
                    }),
                });
                const agentToolCapabilities = request.agentCatalogEntry;
                const resolved = await resolveRunnerMcpServers({
                    mcpToolCallIdMetaKey: agentToolCapabilities?.mcpToolCallIdMetaKey,
                    session: parentMcpSession,
                    credentials,
                    accountCredentials: readsRequesterAccount ? ownerCredentials : null,
                    sessionList,
                    accountSettings,
                    accountSettingsSnapshot,
                    ...(readExecutionSource ? { readExecutionSource } : {}),
                    isolationEnabled: context?.isolationEnabled,
                    managedHappierBinaryPath: params.sessionRuntimeControls?.managedHappierBinaryPath,
                    ...(params.actionsSettingsProvider
                        ? { actionsSettingsProvider: params.actionsSettingsProvider }
                        : {}),
                    ...(accountSettingsSnapshot?.savedSecretResources
                        ? { savedSecretResources: accountSettingsSnapshot.savedSecretResources }
                        : {}),
                    ...(accountSettingsSnapshot?.savedSecretCatalogState
                        ? { savedSecretCatalogState: accountSettingsSnapshot.savedSecretCatalogState }
                        : {}),
                    machineId: sessionMachineId,
                    agentId: request.agentId,
                    agentAcceptsUserMcp,
                    includeHappierMcpServer: agentToolsDelivery === 'native_mcp',
                    ...(agentToolsDelivery !== 'unsupported' && process.platform !== 'win32' && typeof process.getuid === 'function'
                        ? { localTransport: { agentUid: process.getuid() } } : {}),
                    mcpPermissionHandler: request.mcpPermissionHandler,
                    unlistedTools: request.unlistedTools,
                    // The Run's admitted selection and Project own resource choice;
                    // parent metadata remains only the default when they are absent.
                    directory: request.cwd,
                    sessionMetadata: parentSessionForTools.getMetadataSnapshot() ?? null,
                    ...(request.capabilitySelection ? { capabilitySelection: request.capabilitySelection } : {}),
                    ...(request.projectContext ? { projectContext: request.projectContext } : {}),
                    executionRun: {
                        ...request,
                        managedMcp: admittedManagedMcp ? { kind: 'prepared', facts: admittedManagedMcp }
                            : ownerCredentials && runAccountOperationContext
                                ? { kind: 'requester', operationContext: runAccountOperationContext }
                                : { kind: 'withheld' },
                        // The host carries a raw mode token; the canonical Session
                        // parser owns its meaning at this boundary.
                        getPermissionMode: () =>
                            parseSessionPermissionModeAlias(request.getPermissionMode()),
                    },
                });
                const mcpServers = toAgentSessionMcpLaunchConfigs(resolved.mcpServers);
                // Admission diagnostics project identity and presence only. Configs,
                // environments and bearer material must never enter the log.
                logger.infoFile('[Session] Run tool binding composed', {
                    sessionId: params.sessionId, runId: request.runId, agentId: request.agentId,
                    credentialKind: ownerCredentials ? 'owner_account' : 'admitted_runtime',
                    credentialAccountId: readAccountIdFromToken(credentials.token),
                    runtimePrincipalAccountId: params.runtimePrincipalAccountId ?? null,
                    catalogEntryPresent: Boolean(agentToolCapabilities), agentToolsDelivery,
                    mcpServerNames: Object.keys(mcpServers ?? {}),
                    sessionMcpContextPresent: Boolean(resolved.sessionMcpContext),
                });
                const capturedMcpAccount = runAccountOperationContext;
                const getMcpToolContext = capturedMcpAccount && capturedMcpAccount.readSnapshot()?.scopeKey === accountSettingsSnapshot?.scopeKey
                    ? () => ({ mcpServerIdentities: resolved.mcpServerIdentities ?? {},
                        catalog: capturedMcpAccount.readSnapshot()?.mcpServerCatalog ?? null })
                    // A protected Run knows only its admitted identities. Its relay decides each call.
                    : admittedManagedMcp ? () => ({ mcpServerIdentities: resolved.mcpServerIdentities ?? {}, catalog: null })
                    : undefined;
                const mcpToolControl = agentToolCapabilities?.mcpToolControl;
                const resolveMcpToolPolicy = () => {
                    const liveCatalog = getMcpToolContext?.().catalog;
                    return getMcpToolContext ? projectMcpToolLaunchPolicies({ catalog: liveCatalog?.status === 'ready' ? liveCatalog.catalog : { v: 1, servers: [], bindings: [] }, mcpServerIdentities: resolved.mcpServerIdentities ?? {},
                        control: mcpToolControl, permissionMode: parseAgentPermissionIntentV1Alias(request.getPermissionMode()) ?? 'default' })
                    : undefined;
                };
                const mcpToolPolicy = admittedManagedMcp ? resolved.mcpToolPolicy : resolveMcpToolPolicy();
                runSkills = admittedSkills
                    ? { plan: admittedSkills.plan, ...(admittedSkills.delivery ? { delivery: admittedSkills.delivery } : {}),
                        indexItems: admittedSkills.indexItems } satisfies RunnerSkillsResult
                    : !usesDaemonAdmittedFacts || contributorRun ? await resolveRunnerSkills({
                        ownerKey: `${params.sessionId}/runs/${request.runId}`,
                        agentId: request.agentId, machineId: sessionMachineId, directory: request.cwd,
                        sessionMetadata: parentSessionForTools.getMetadataSnapshot() ?? null,
                        run: contributorRun
                            ? { kind: 'withheld' }
                            : runAccountOperationContext ? { kind: 'requester', operationContext: runAccountOperationContext }
                            : { kind: 'sealed' },
                        ...(request.capabilitySelection ? { capabilitySelection: request.capabilitySelection } : {}),
                        ...(request.projectContext ? { projectContext: request.projectContext } : {}),
                        agentHasActionChannel: agentToolsDelivery !== 'unsupported',
                        isCurrent: () => request.isCurrent() && !request.signal.aborted,
                    }) : null;
                if (runSkills) {
                    const failure = readRequiredRunSkillFailure(runSkills, request.capabilitySelection);
                    if (failure) throw new PluginError({ code: failure, message: 'Run skill preparation was refused' });
                    await publishRunnerSkillNotice(parentSessionForTools, runSkills);
                }
                const skillDelivery = runSkills?.delivery;
                const recordAdmittedSkillUse = admittedSkills?.delivery && readAdmittedFacts
                    ? async (skillIds: readonly string[]) => {
                        await readAdmittedFacts({ kind: 'record_skill_use', skillIds: [...skillIds] }, request.signal);
                    }
                    : undefined;
                const inheritedProject = admittedSkills ? admittedSkills.inheritedProject : runSkills?.reach?.inheritedProject;
                const skillIndex = runSkills?.plan.plan === 'index'
                    ? renderSkillIndexV1(runSkills.indexItems, params.sessionId) : '';
                return {
                    get agentEnvironment() { return resolved.agentEnvironment; },
                    get sessionMcpContext() { return resolved.sessionMcpContext; },
                    ...(mcpServers ? { mcpServers } : {}),
                    ...(resolved.mcpServersStrictMode !== undefined ? { mcpServersStrictMode: resolved.mcpServersStrictMode } : {}),
                    mcpServerIdentities: resolved.mcpServerIdentities,
                    resolvedMcpServers: resolved.resolvedServers,
                    ...(mcpToolPolicy ? { mcpToolPolicy } : {}),
                    ...(getMcpToolContext ? { getMcpToolContext } : {}),
                    ...(skillDelivery ? { skills: skillDelivery } : {}),
                    ...(skillDelivery && (recordAdmittedSkillUse || runAccountOperationContext) ? {
                        observeSkillUse: async (event: Pick<Extract<import('@happier-dev/protocol').AgentSessionRuntimeEvent, { kind: 'skill-usage' }>, 'skills'>) => {
                            if (!request.isCurrent() || request.signal.aborted) return;
                            await recordDeliveredSkillUse(event.skills, skillDelivery, async skillIds => {
                                if (recordAdmittedSkillUse) await recordAdmittedSkillUse(skillIds);
                                else if (runAccountOperationContext) {
                                    await recordRequesterSkillUse(skillIds, runAccountOperationContext, request.signal);
                                }
                            });
                        },
                    } : {}),
                    ...(skillIndex ? { skillIndex } : {}),
                    ...(inheritedProject ? { inheritedProject } : {}),
                    resolveMcpToolNaming: resolved.resolveMcpToolNaming,
                    supportedSessionReadActions: resolved.happierMcpServer.supportedSessionReadActions,
                    dispose: async () => {
                        let stopError: unknown;
                        try {
                            await resolved.happierMcpServer.stop();
                        } catch (error) {
                            stopError = error;
                        }
                        let releaseError: unknown;
                        try {
                            await releaseAdmittedMcp();
                        } catch (error) {
                            releaseError = error;
                        }
                        if (stopError) {
                            if (releaseError) logger.warnLocalFile('[Session] Attached managed MCP release failed', {
                                sessionId: params.sessionId, runId: request.runId, phase: 'binding_dispose',
                            });
                            throw stopError;
                        }
                        if (releaseError) throw releaseError;
                    },
                };
                } catch (error) {
                    try {
                        await releaseAdmittedMcp();
                    } catch {
                        logger.warnLocalFile('[Session] Attached managed MCP release failed', {
                            sessionId: params.sessionId, runId: request.runId, phase: 'binding_preparation',
                        });
                    }
                    throw error;
                }
            }),
        }
        : null;
    const executionBudgetRegistry = createExecutionBudgetRegistry();
    let executionRunManager: ExecutionRunHostBridgeContract | null = null;
    const sessionList: ActionExecutorDeps['sessionList'] = async (input) => {
        if (
            input.context.sessionListAccess !== 'current_session'
            || input.context.defaultSessionId !== params.sessionId
            || input.context.runtimeAccountId !== runtimeAccountId
        ) {
            return { ok: false, errorCode: 'unsupported_action', error: 'unsupported_action:session.list' };
        }
        const ownerCredentials = await readOwnerAccountCredentials();
        const credentials = ownerCredentials ?? restrictedRuntimeAdmission?.credentials ?? null;
        if (!credentials || credentials.token !== params.token) {
            return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
        }
        // This ad-hoc Run read has no client list-membership owner: it returns the
        // canonical Action result only and cannot replace ordinary/query membership.
        return await (ownerCredentials
            ? createSessionListActionDeps({
                credentials,
                serverId: approvalServerId,
                serverHttpBaseUrl: approvalServerApiUrl,
            }).sessionList
            : createRestrictedCurrentSessionListActionDependency({
                credentials,
                sessionId: params.sessionId,
                serverId: approvalServerId,
                serverHttpBaseUrl: approvalServerApiUrl,
                material: sessionTransportMaterial,
            }))(input);
    };
    const isApprovalExecutionOriginCurrent: NonNullable<
        ActionExecutorDeps['isApprovalExecutionOriginCurrent']
    > = async (args) => {
        const credentials = await readOwnerAccountCredentials();
        if (!credentials || !sessionMachineId) return false;
        // Loaded on the first approved operation: most Sessions never run one.
        const { createDaemonApprovalExecutionOriginCurrentnessFromCredentials } = await import('@/daemon/externalActions/daemonExternalActionTargetResolver');
        const checker = createDaemonApprovalExecutionOriginCurrentnessFromCredentials({
            credentials,
            machineId: sessionMachineId,
            serverId: approvalServerId,
            serverApiUrl: approvalServerApiUrl,
            isSessionCallerCurrent: async ({ caller, signal }) => {
                const lifetime = params.session?.getRuntimeLifetimeSignal?.();
                return caller.sessionId === params.sessionId && Boolean(lifetime && !lifetime.aborted)
                    && !signal?.aborted && await ownerAccountIsCurrent();
            },
            resolveCurrentPermissionMode: async (origin) => {
                if (origin.runId) {
                    const run = executionRunManager?.get(origin.runId);
                    return run?.sessionId === params.sessionId
                        ? parseSessionPermissionModeAlias(run.permissionMode)
                        : null;
                }
                if (origin.sessionId !== params.sessionId) return null;
                return resolvePermissionIntentFromSessionMetadata(params.getSessionMetadata())?.intent ?? null;
            },
            resolveCurrentSessionAgentSpawnPolicyV1: async () => (
                await resolveOwnerAccountSettings()
            )?.sessionAgentSpawnPolicyV1 ?? null,
        });
        return checker ? await checker(args) : false;
    };
    // Session RPCs register before the host installs native policy controls.
    // Resolve the current control at invocation, including after runtime retirement.
    const prepareWorkspaceWritesPolicy: RoleWorkspaceWritesPolicyPreparer = async (workspaceWrites, context) => {
        const prepare = params.prepareWorkspaceWritesPolicy ?? parentSessionForTools?.prepareWorkspaceWritesPolicy;
        return prepare ? await prepare(workspaceWrites, context)
            : { ok: false, errorCode: 'role_policy_unenforceable' };
    };
    const sessionActionParams = {
        token: params.token,
        serverId: approvalServerId,
        // Approval records name this Home by its portable identity; the Session runs under a profile id.
        readServerIdentityId: () => params.session?.getServerIdentityId?.(),
        serverHttpBaseUrl: approvalServerApiUrl,
        ...(params.getServerFeaturesSnapshot
            ? { resolveServerFeaturesSnapshot: params.getServerFeaturesSnapshot }
            : {}),
        sessionId: params.sessionId,
        getCurrentSessionMetadata: params.getSessionMetadata,
        getCurrentSessionProjectKey: () => parentSessionForTools?.getProjectKey(),
        ...(parentSessionForTools ? {
            postSessionUpdate: async (report: SessionUpdatePostInputV1, eventId?: string) => await parentSessionForTools.enqueueSessionEventCommitted({ type: 'worker-report', ...report }, eventId),
            sessionMessageReplyPublisher: parentSessionForTools,
        } : {}),
        getCurrentSessionSkillItems: () => params.getCurrentSessionSkillItems
            ? params.getCurrentSessionSkillItems()
            : parentSessionForTools?.getCurrentSessionSkillItems?.() ?? null,
        getCurrentAppliedChildSelection: readAppliedChildSelection,
        readRoleSources: params.readRoleSources ?? parentSessionForTools?.readRoleSources,
        getCurrentResolvedRoles: params.getCurrentResolvedRoles ?? (parentSessionForTools?.getCurrentResolvedRoles
            ? () => parentSessionForTools.getCurrentResolvedRoles!() : undefined),
        getCurrentWorkspaceWrites: params.getCurrentWorkspaceWrites ?? (parentSessionForTools?.getCurrentWorkspaceWrites
            ? () => parentSessionForTools.getCurrentWorkspaceWrites!() : undefined),
        prepareWorkspaceWritesPolicy,
        ...(params.enqueueRegisteredSessionStateFieldMutation ? {
            stageSessionStateMutation: async (mutation) => { await params.enqueueRegisteredSessionStateFieldMutation!(mutation); },
        } : {}),
        actionsSettingsProvider,
        isApprovalExecutionOriginCurrent,
        ...transcriptTransportContext,
        transcriptSessionId: params.sessionId,
        transcriptStore: readOutsideConversation(parentSessionForTools?.isTranscriptKeptOutsideHome?.() ? {
            sessionId: params.sessionId,
            machineId: sessionMachineId,
            readAddress: () => parentSessionForTools.readOwnConversationAddress(),
            readMaterialization: () => readConnectedServiceMaterializationIdentityV1FromMetadata(params.getSessionMetadata()) ?? undefined,
        } : null, createServerBackedSessionTranscriptStore({
            token: params.token,
            sessionId: params.sessionId,
            ...transcriptTransportContext,
            ...(parentSessionForTools?.isTranscriptKeptOutsideHome?.()
                ? { observeOutsideContent: (listener) => parentSessionForTools.observeOutsideConversationContent(listener) } : {}),
            ...(parentSessionForTools ? { readOpenedSessionState: (versions) => parentSessionForTools.readOpenedSessionStateSnapshot(versions) } : {}),
        })),
        // A.13 watcher bound floor: idle TTL must be >= 600_000 ms (10 min) per packet body section 2.
        transcriptFollowLeaseRegistry: createSessionTranscriptFollowLeaseRegistry({
            idleTtlMs: DEFAULT_SESSION_TRANSCRIPT_FOLLOW_LEASE_IDLE_TTL_MS,
        }),
        writeTranscriptItems: async (_sessionId: string, items: readonly SessionTranscriptActionItem[]) =>
            await importHistoricalSessionTranscript({
                token: params.token,
                sessionId: params.sessionId,
                items,
            }),
        sessionLogAccess: {
            workingDirectory,
            accessPolicy: { kind: 'osUser' },
        },
    } satisfies Parameters<typeof createCliActionExecutor>[0];
    const transcriptActionExecutor = createCliActionExecutor(sessionActionParams);
    const roleOverridesUnavailable = (reason: string) => {
        const error = Object.assign(new Error('account_role_overrides_unavailable'), {
            code: 'account_role_overrides_unavailable', reason, contextSource: 'account_lifetime',
        });
        logger.infoFile('[Session] Role Action refused', readSessionPreparationFailureDiagnostic(error));
        return null;
    };
    // This process holds no Settings of its requester. The background program answers for their Roles and start limits.
    const createWithheldRoleOperationContext = async (credentials: StoredCredentials) => {
        const [{ createInvocationSavedSecretOperationContextV1 }, { createWithheldRequesterAccountSettings }] = await Promise.all([
            import('@/settings/secrets/savedSecretOperationContext'), import('@/settings/accountSettings/withheldRequesterAccountSettings')]);
        return createInvocationSavedSecretOperationContextV1({ credentials, settingsWithheld: true, serverHttpBaseUrl: approvalServerApiUrl,
            snapshot: { ...createWithheldRequesterAccountSettings(credentials, 0), scopeKey: roleAccountScopeKey }, isCurrent: async () => {
                // The daemon renews this sign-in while the Session runs, so the person counts here, not the token.
                const current = await readOwnerAccountCredentials();
                return !disposed && current !== null && readAccountIdFromToken(current.token) === runtimeAccountId;
            } });
    };
    const resolveCredentialedRoleParams = async (signal?: AbortSignal) => runWithServerHttpBaseUrl(approvalServerApiUrl, async () => {
        const credentials = await readOwnerAccountCredentials();
        if (!credentials || readAccountIdFromToken(credentials.token) !== runtimeAccountId) {
            await ownerAccountOperationContext?.isCurrent();
            return roleOverridesUnavailable(credentials ? 'account-mismatch' : 'credentials-unavailable');
        }
        const sessionRoles = parentSessionForTools?.getSessionRoleContext?.();
        // The Session's prepared Account holder is authoritative once installed.
        // Finite/standalone receivers retain their existing credentialed holder.
        if (!sessionRoles && !await resolveOwnerAccountSettings()) return roleOverridesUnavailable('source-unavailable');
        const operationContext = sessionRoles ? sessionRoles.readOperationContext?.() ?? (protectedRequesterLaunch
            ? await createWithheldRoleOperationContext(credentials) : undefined) : ownerAccountOperationContext;
        if (!operationContext) return roleOverridesUnavailable('source-unavailable');
        if (operationContext.credentials.token !== credentials.token
            || operationContext.readSnapshot()?.scopeKey !== roleAccountScopeKey
            || normalizeServerHttpBaseUrl(operationContext.serverHttpBaseUrl) !== normalizeServerHttpBaseUrl(approvalServerApiUrl)
            || !await operationContext.isCurrent()) {
            return roleOverridesUnavailable('not-current');
        }
        const prepareOverrides = async (readSignal?: AbortSignal) => {
            if (sessionRoles) await sessionRoles.prepare(readSignal, true);
            else await prepareActiveAccountRoleOverrides({ credentials, scopeKey: roleAccountScopeKey,
                lifetimeToken: roleAccountLifetimeToken, signal: readSignal, operationContext });
        };
        // Each explicit Action attempt may recover a prior failed demand. A
        // still-running Session demand is joined by its existing Role owner.
        await prepareOverrides(signal);
        const readReadyAccountRoleOverrides = (readSignal?: AbortSignal) => sessionRoles
            ? sessionRoles.readAccountOverrides(readSignal)
            : readPreparedAccountRoleOverrides({
                read: () => {
                    const snapshot = operationContext.readSnapshot();
                    return snapshot ? readAccountRoleOverridesFromSnapshot(snapshot)
                        : { status: 'unavailable', reason: 'scope-retired' };
                },
                prepare: prepareOverrides,
            }, readSignal);
        const overrides = await readReadyAccountRoleOverrides(signal);
        if (overrides.status !== 'ready') return roleOverridesUnavailable(overrides.reason);
        const sourceReader = sessionRoles?.readRoleSources ?? sessionActionParams.readRoleSources ?? createRoleSourceReader({
            artifactStore: createCredentialedAccountArtifactStore(credentials), accountId: runtimeAccountId,
            readRawAccountSettings: async () => {
                const current = operationContext.readSnapshot();
                if (!current || current.source === 'none' || !current.rawSettings) {
                    throw Object.assign(new Error('account_settings_content_unavailable'), { code: 'account_settings_content_unavailable' });
                }
                return current.rawSettings;
            },
        });
        const readRoleSources: RoleSourceReader = async (readSignal) => {
            const prepared = await readReadyAccountRoleOverrides(readSignal);
            if (prepared.status !== 'ready') {
                roleOverridesUnavailable(prepared.reason);
                throw Object.assign(new Error('account_role_overrides_unavailable'), { code: 'account_role_overrides_unavailable', reason: prepared.reason });
            }
            const inventory = await sourceReader(readSignal);
            if (!await operationContext.isCurrent() || !operationContext.readSnapshot()) {
                roleOverridesUnavailable('not-current');
                throw Object.assign(new Error('account_role_overrides_unavailable'), { code: 'account_role_overrides_unavailable', reason: 'not-current' });
            }
            return inventory;
        };
        return { ...sessionActionParams, token: credentials.token, credentials,
            serverId: approvalServerId, serverHttpBaseUrl: approvalServerApiUrl, readRoleSources,
            // A live runner already prepared this Account through its Role holder;
            // do not read the registrar's unused, independent settings holder.
            actionsSettingsProvider: params.actionsSettingsProvider ?? createActionSettingsProvider({
                scopeKey: roleAccountScopeKey, allowEnvironmentOverride: false,
                getAccountSettings: () => operationContext.readSnapshot()?.settings ?? null,
            }),
            ...(sessionRoles ? { getSessionRoleContext: () => sessionRoles, getCurrentWorkspaceWrites: sessionRoles.readWorkspaceWrites } : {}),
            readReadyAccountRoleOverrides,
            ...(operationContext.settingsWithheld ? { readAgentStartPolicy: async (readSignal?: AbortSignal) =>
                await (await import('@/agent/runtime/session/process/agentRuntimeDaemonServiceAuthorityClient'))
                    .readCurrentRunnerAgentStartPolicyV1(params.sessionId, readSignal, runnerEnvironment) } : {}),
            savedSecretOperationContext: operationContext };
    }).catch((error: unknown) => {
        const diagnostic = readSessionPreparationFailureDiagnostic(error);
        if (diagnostic.originalCode === 'context_source_unavailable' || diagnostic.originalCode === 'role_overrides_unavailable') {
            return roleOverridesUnavailable(diagnostic.reason);
        }
        throw error;
    });

    registerActionSpecRpcHandlers({
        rpcHandlerManager: params.rpcHandlerManager,
        resolveActionExecutor: async ({ actionId, ingress }) => {
            if (actionId === 'session.update.post' || actionId === 'session.message.reply') return transcriptActionExecutor;
            if (actionId === 'skills.read') {
                const credentials = await readOwnerAccountCredentials();
                if (!credentials) return {
                    execute: async () => ({ ok: false as const, errorCode: 'not_authenticated', error: 'not_authenticated' }),
                };
                const snapshot = await resolveOwnerAccountSettingsSnapshot();
                return snapshot && ownerAccountOperationContext ? createCliActionExecutor({ ...sessionActionParams, credentials,
                    token: credentials.token, serverId: approvalServerId, serverHttpBaseUrl: approvalServerApiUrl,
                    savedSecretOperationContext: ownerAccountOperationContext }) : {
                    execute: async () => ({ ok: false as const, errorCode: 'catalog_unavailable', error: 'catalog_unavailable' }),
                };
            }
            if (actionId === CREW_UPDATE_ACTION_ID_V1) {
                const authorization = ingress?.authorization;
                const caller = ingress?.callerInputAuthorization;
                const credentials = await readOwnerAccountCredentials();
                if (authorization?.kind !== 'session.write' || authorization.authority !== 'sessionOwner'
                    || authorization.sessionId !== params.sessionId || !credentials || !runtimeAccountId
                    || readAccountIdFromToken(credentials.token) !== runtimeAccountId
                    || caller && caller.binding.accountId !== runtimeAccountId) {
                    return { execute: async () => ({ ok: false as const, errorCode: 'session_target_unavailable',
                        error: 'session_target_unavailable', effectAttempted: false }) };
                }
                return createCliActionExecutor({ ...sessionActionParams, token: credentials.token, credentials,
                    // The daemon that forwards a confirmed Update already records its operation; this Session only runs it.
                    runActionOperation: async operation => operation.execute(operation.context) });
            }
            const roleParams = await resolveCredentialedRoleParams(ingress?.signal);
            return roleParams ? createCliActionExecutor(roleParams) : {
                execute: async () => ({
                    ok: false as const,
                    errorCode: 'account_role_overrides_unavailable',
                    error: 'account_role_overrides_unavailable',
                }),
            };
        },
        mapRequestForMethod: ({ actionId, input }) => actionId === 'session.update.post'
            ? mapSessionUpdatePostRpcRequest(input) : { accepted: true, input },
        actionIds: [...ROLE_ACTION_IDS_V1.filter((actionId) => actionId.startsWith('session.')), 'skills.read', 'session.update.post', 'session.message.reply', CREW_UPDATE_ACTION_ID_V1],
    });
    registerSessionRoleConfigurationHandler({
        rpcHandlerManager: params.rpcHandlerManager,
        sessionId: params.sessionId,
        readSessionMetadata: params.getSessionMetadata,
        readRoleSources: async (signal) => {
            const roleParams = await resolveCredentialedRoleParams(signal);
            if (!roleParams) throw Object.assign(new Error('account_role_overrides_unavailable'), { code: 'account_role_overrides_unavailable' });
            return await runWithServerHttpBaseUrl(approvalServerApiUrl, () => roleParams.readRoleSources(signal));
        },
        prepareWorkspaceWritesPolicy,
        readSettingsOverrides: async signal => {
            const roleParams = await resolveCredentialedRoleParams(signal);
            return roleParams ? await roleParams.readReadyAccountRoleOverrides(signal)
                : { status: 'unavailable', reason: 'source-unavailable' };
        },
        resolveAgentStartContext: async (context, options) => {
            const roleParams = await resolveCredentialedRoleParams(context.signal);
            if (!roleParams) return null;
            return await runWithServerHttpBaseUrl(approvalServerApiUrl, () =>
                createCliActionDeps({ ...roleParams, getCurrentAppliedChildSelection: readAppliedChildSelection })
                    .resolveAgentStartContext?.(context, options) ?? null);
        },
        sessionList: async (input) => {
            const roleParams = await resolveCredentialedRoleParams();
            if (!roleParams) return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' };
            return await createSessionListActionDeps({ credentials: roleParams.credentials,
                serverId: approvalServerId, serverHttpBaseUrl: approvalServerApiUrl }).sessionList(input);
        },
        sessionRead: async (input) => {
            const roleParams = await resolveCredentialedRoleParams(input.signal);
            if (!roleParams) return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' };
            return await createSessionListActionDeps({ credentials: roleParams.credentials,
                serverId: approvalServerId, serverHttpBaseUrl: approvalServerApiUrl }).sessionRead(input);
        },
        readCurrentReportLead: async (signal) => {
            const roleParams = await resolveCredentialedRoleParams(signal);
            if (!roleParams) return null;
            const session = await runWithServerHttpBaseUrl(approvalServerApiUrl, () => fetchSessionById({
                token: roleParams.token, sessionId: params.sessionId, signal, accessProjectionVersion: 1, reason: 'session-action',
            }));
            return session?.effectiveAccess?.level === 'owner' ? readSessionManagerSessionIdV1(session) : null;
        },
        readCallerWorkspaceWrites: async (context) => {
            if (context.actionCaller?.kind !== 'session') return null;
            const roleParams = await resolveCredentialedRoleParams(context.signal);
            if (!roleParams) return null;
            const sessionId = context.actionCaller.sessionId;
            const transport = await runWithServerHttpBaseUrl(approvalServerApiUrl, () => resolveSessionTransportContext({
                credentials: roleParams.credentials, idOrPrefix: sessionId, signal: context.signal, reason: 'session-action',
            }));
            if (!transport.ok || transport.sessionId !== sessionId || transport.rawSession.effectiveAccess?.level !== 'owner') return null;
            const metadata = tryDecryptSessionOwnerMetadataView({ credentials: roleParams.credentials,
                accountEncryptionMode: transport.accountEncryptionCurrentness.mode, rawSession: transport.rawSession });
            if (!metadata) return null;
            const roleSourceInventory = await runWithServerHttpBaseUrl(approvalServerApiUrl,
                async () => await roleParams.readRoleSources(context.signal));
            const overridesRead = actionsSettingsProvider.getAccountRoleOverrides?.();
            if (overridesRead?.status !== 'ready') return null;
            return readSessionWorkspaceWritesV1(metadata, {
                roleSourceInventory,
                settingsOverrides: overridesRead.overrides,
            }) ?? null;
        },
        ...(params.enqueueRegisteredSessionStateFieldMutation ? {
            stageSessionStateMutation: async (mutation) => { await params.enqueueRegisteredSessionStateFieldMutation!(mutation); },
        } : {}),
    });
    const resolveSessionHostHome = async () => readServerIdentityIdFromFeaturesSnapshot(params.getServerFeaturesSnapshot?.()) ?? null;
    const callOwnDaemonForUsageLimit = async (method: string, request: Readonly<Record<string, unknown>>): Promise<unknown> => {
        const machineId = params.getSessionMetadata()?.machineId;
        if (!machineId) return { ok: false, errorCode: 'session_usage_limit_recovery_control_target_machine_unavailable' };
        try {
            const credentials = await readOwnerAccountCredentials();
            if (!credentials) return { ok: false, errorCode: 'session_usage_limit_recovery_control_target_machine_unavailable' };
            return await callMachineRpc({ credentials, machineId, serverUrl: params.serverUrl, method, request });
        } catch (error) {
            return projectUsageLimitRecoveryMachineFailure(error);
        }
    };
    const sessionHandlersRegistration = registerSessionHandlers(params.rpcHandlerManager, workingDirectory, {
        sessionId: params.sessionId,
        readSessionAttachmentNativeRuntime: params.readSessionAttachmentNativeRuntime,
        resolveHostHomeServerIdentityId: resolveSessionHostHome,
        filesystemEffectAdmission: createFilesystemEffectAdmission({ resolveHomeServerIdentityId: resolveSessionHostHome }),
        ...(params.createCapabilitiesApiClient
            ? { createCapabilitiesApiClient: params.createCapabilitiesApiClient }
            : {}),
        getSessionMetadata: () => params.getSessionMetadata(),
        isUsageLimitRecoveryEnabled: () => resolveUsageLimitRecoveryEnabled({ serverUrl: params.serverUrl }),
        sessionRuntimeControls: params.sessionRuntimeControls ?? null,
        revalidateExplicitUserRequest: params.revalidateExplicitUserRequest,
        waitForSessionRuntimeControls: params.waitForSessionRuntimeControls,
        enqueueSessionUserMessage: (request: Readonly<{
            callerInputAuthorization?: import('@happier-dev/protocol').ExternalActionExecutionAuthorizationV1;
            text: string;
            localId?: string;
            meta?: Record<string, unknown>;
            requestedAction?: import('@happier-dev/protocol').PendingRequestedActionV1;
            recipient?: import('@happier-dev/protocol').ParticipantRecipientV1;
        }>) => params.enqueueSessionUserMessage(request),
        transcriptActionExecutor,
        readCurrentUsageLimitRecoveryIssue: async (sessionId) => {
            const credentials = await readOwnerAccountCredentials();
            if (!credentials || !await ownerAccountIsCurrent()) throw new Error('usage_limit_recovery_account_unavailable');
            const rawSession = await runWithServerHttpBaseUrl(params.serverUrl, () => fetchSessionById({
                token: credentials.token, sessionId, reason: 'session-control',
            }));
            if (!rawSession) throw new Error('usage_limit_recovery_session_unavailable');
            return readLatestUsageLimitFailureIssue(rawSession);
        },
        checkRuntimeAuthUsageLimitRecovery: async (request) => await callOwnDaemonForUsageLimit(RPC_METHODS.DAEMON_SESSION_USAGE_LIMIT_CHECK_NOW, {
            sessionId: request.sessionId,
            ...(request.resumePromptMode !== undefined ? { resumePromptMode: request.resumePromptMode } : {}),
        }),
        forwardUsageLimitWaitToDaemon: async (operation, request) => await callOwnDaemonForUsageLimit(operation === 'enable'
            ? RPC_METHODS.DAEMON_SESSION_USAGE_LIMIT_WAIT_RESUME_ENABLE : RPC_METHODS.DAEMON_SESSION_USAGE_LIMIT_WAIT_RESUME_CANCEL, request),
    });

    const transcriptWriter = {
        appendUserTextCommitted: async (
            text: string,
            options: Readonly<{ localId: string; meta: Record<string, unknown> }>,
        ) => {
            const admission = await params.enqueueUserTextMessageCommitted(text, {
                localId: options.localId,
                meta: options.meta,
                provenance: { kind: 'non_dependent', source: 'external' },
            });
            if (!admission.persisted) {
                throw new Error('Execution-run user transcript row was not admitted to durable custody');
            }
            return admission;
        },
        appendAssistantTextCommitted: async (
            text: string,
            options: Readonly<{ localId: string; meta: Record<string, unknown> }>,
        ) => {
            return await params.enqueueAgentMessageCommitted(
                parentProvider as ACPProvider,
                { type: 'message', message: text },
                {
                    localId: options.localId,
                    meta: options.meta,
                    provenance: { kind: 'non_dependent', source: 'external' },
                },
            );
        },
        commitVoiceAgentTranscriptTurn: async (turn: Readonly<{
            turnId: string;
            user: Readonly<{ text: string; localId: string; meta: Record<string, unknown> }>;
            assistant: Readonly<{ text: string; meta: Record<string, unknown> }>;
        }>) => {
            const userTurn = readVoiceAgentTurnPayloadFromMeta(turn.user.meta);
            const assistantTurn = readVoiceAgentTurnPayloadFromMeta(turn.assistant.meta);
            if (!userTurn || !assistantTurn) {
                throw new Error('Voice-agent transcript turn metadata is required for durable pair commit');
            }
            if (
                userTurn.role !== 'user'
                || assistantTurn.role !== 'assistant'
                || userTurn.streamId !== turn.turnId
                || assistantTurn.streamId !== turn.turnId
                || userTurn.voiceAgentId !== assistantTurn.voiceAgentId
                || userTurn.runId !== assistantTurn.runId
                || userTurn.epoch !== assistantTurn.epoch
            ) {
                throw new Error('Voice-agent transcript pair must describe one canonical user/assistant turn');
            }
            return await params.enqueueVoiceAgentTranscriptTurnCommitted(parentProvider as ACPProvider, {
                turnId: turn.turnId,
                user: {
                    text: turn.user.text,
                    localId: turn.user.localId,
                    meta: turn.user.meta,
                },
                assistant: {
                    text: turn.assistant.text,
                    localId: deriveVoiceAgentTurnLocalId(assistantTurn),
                    meta: turn.assistant.meta,
                },
            });
        },
    };

    const executionRunHandlersRegistration = registerExecutionRunHandlers(params.rpcHandlerManager, {
        sessionId: params.sessionId,
        resolveExecutionRunProfileCatalog: async (...input) => {
            // Explicit child selection skips applied-parent model readiness, but
            // native children still consume the owning Session's permission handler.
            if (sessionInteractionHost && !params.sessionRuntimeControls?.readPermissionHandler
                && params.waitForSessionRuntimeControls) {
                if (!await params.waitForSessionRuntimeControls(runtimeControlsLifetime.signal)) {
                    throw permissionOwnerUnavailable();
                }
                void sessionInteractionHost.permissionHandler;
            }
            if (disposed) throw permissionOwnerUnavailable();
            const { createRunnerExecutionRunSnapshotResolver } = await import('@/agent/runtime/session/process/runnerExecutionRunSnapshot');
            if (disposed) throw permissionOwnerUnavailable();
            const resolveExecutionRunProfileCatalog = createRunnerExecutionRunSnapshotResolver({
                sessionId: params.sessionId,
                ...(sessionMachineId ? { machineId: sessionMachineId } : {}),
            });
            return await resolveExecutionRunProfileCatalog(...input);
        },
        readPromptCredentials: readOwnerAccountCredentials,
        resolveOwnAccountActionExecutor: async signal => {
            const roleParams = await resolveCredentialedRoleParams(signal);
            return roleParams ? createCliActionExecutor(roleParams) : null;
        },
        ...(runtimeAccountId ? { resolveRunReportPolicy: createSessionRunReportPolicyReader({
            serverId: params.serverId, serverHttpBaseUrl: params.serverUrl, accountId: runtimeAccountId,
            readCredentials: readOwnerAccountCredentials, isCurrent: ownerAccountIsCurrent,
        }) } : {}),
        readModelProjection: createAccountScopedProviderModelProjectionReader({ serverUrl: params.serverUrl,
            readCredentials: readOwnerAccountCredentials, readAccountSettingsSnapshot: resolveOwnerAccountSettingsSnapshot,
            isCurrent: ownerAccountIsCurrent }),
        resolveManagedPurposeBindingIntent,
        prepareManagedEndpoint,
        resolveAgentStartContext: async (context, options) => {
            // Public Session RPC carries role identity, never private admission
            // facts. Materialize them here from this exact Session/Home owner.
            // The daemon hands over what it admitted from the App or a command line, with that surface.
            const admittedByDaemon = context.actionCaller?.kind === 'host' && context.bypassApprovals === true
                && (context.surface === 'ui' || context.surface === 'cli');
            const accountAutomation = context.authority === 'account_automation' && (context.actionCaller?.kind === 'plugin' || admittedByDaemon
                || context.surface === 'rpc' && (!context.actionCaller || context.actionCaller.kind === 'host'));
            if (context.authority !== 'present_user' && !accountAutomation) return null;
            if (accountAutomation && !parentSessionForTools) return null;
            // Bind the host's causing Turn before asynchronous Role preparation.
            // A missing/retired Turn must not become birth depth or a successor's depth.
            // A start the Home signed from outside has no causing Turn, like a person's own.
            const signedRoot = context.callerInputAuthorization?.binding;
            const mayBeTurnCaused = accountAutomation && !(signedRoot && isOriginalExternalActionCustody(signedRoot));
            const causingTurn = mayBeTurnCaused ? parentSessionForTools?.getActiveTurnPermissionWitness?.() : null;
            // An Agent's own command looks like the person's, so a running Turn counts. Only without one may such a start go on.
            const turnCaused = mayBeTurnCaused && (Boolean(causingTurn) || !admittedByDaemon);
            const readCausingTurnWorkDepth = (expectedTurnId?: string) => {
                if (!causingTurn || expectedTurnId && expectedTurnId !== causingTurn.turnId) return undefined;
                return parentSessionForTools?.getActiveTurnPermissionWitness?.()?.turnId === causingTurn.turnId
                    ? causingTurn.workDepth : undefined;
            };
            const roleParams = await resolveCredentialedRoleParams(context.signal);
            if (!roleParams) {
                return actionStartTargetUnavailableV1(context, 'agent_start_context', 'role_overrides_unavailable');
            }
            const deps = createCliActionDeps({
                ...roleParams,
                rawSession: { machineId: sessionMachineId, path: workingDirectory,
                    workDepth: accountAutomation ? parentSessionForTools!.getWorkDepth() : 0 },
                ...(turnCaused ? { getCurrentTurnWorkDepth: readCausingTurnWorkDepth } : {}),
                getCurrentSessionBackendTarget: () => parentSessionForTools?.getBackendTarget?.() ?? null,
            });
            const prepared = await runWithServerHttpBaseUrl(approvalServerApiUrl, () => deps.resolveAgentStartContext?.({ ...context,
                defaultSessionId: params.sessionId, callerPermissionMode: accountAutomation
                    ? resolvePermissionIntentFromSessionMetadata(params.getSessionMetadata())?.intent ?? 'default'
                    : 'yolo' }, options) ?? null);
            if (turnCaused && readCausingTurnWorkDepth() === undefined) {
                return actionStartTargetUnavailableV1(context, 'agent_start_context', 'caller_depth_unavailable');
            }
            return prepared;
        },
        serverId: approvalServerId,
        resolveReviewCommentActor: () => {
            const target = params.session?.getBackendTarget?.();
            return target ? resolveReviewCommentAgentActor(target, params.sessionId) : null;
        },
        sessionList,
        ...(runtimeAccountId ? { runtimeAccountId } : {}),
        guestSession,
        cwd: workingDirectory,
        ...(sessionMachineId.length > 0
            ? { machineId: sessionMachineId }
            : {}),
        ...(sessionInteractionHost ? { sessionInteractionHost } : {}),
        grantAttachedRunTeamVisibility: async ({ sessionId, teamId, requiredTeamCredential, signal: callerSignal }) => {
            const signal = callerSignal
                ? AbortSignal.any([callerSignal, runtimeControlsLifetime.signal]) : runtimeControlsLifetime.signal;
            if (sessionId !== params.sessionId) {
                return {
                    ok: false,
                    error: 'Execution-run parent Session scope changed',
                    errorCode: 'execution_run_scope_mismatch',
                };
            }
            const credentials = await readOwnerAccountCredentials();
            if (!credentials || credentials.token !== params.token) {
                return {
                    ok: false,
                    error: 'Session owner credentials are unavailable',
                    errorCode: 'execution_run_team_session_binding_unavailable',
                };
            }
            // The same Team grant the Home's own consent path writes
            // (`grantRequiredTeamVisibilityAndValidateBindingInTx`), through the
            // Session access owner's canonical Account adapter.
            const sessionAccessAction = createAccountServerActionDeps({
                token: credentials.token,
                credentials,
                isCredentialCurrent: async () => (await readOwnerAccountCredentials())?.token === credentials.token,
                serverId: approvalServerId,
                serverHttpBaseUrl: approvalServerApiUrl,
                ...(params.getServerFeaturesSnapshot
                    ? { resolveServerFeaturesSnapshot: params.getServerFeaturesSnapshot }
                    : {}),
            }).sessionAccessAction;
            if (!sessionAccessAction) {
                return {
                    ok: false,
                    error: 'Session access owner is unavailable',
                    errorCode: 'execution_run_team_session_binding_unavailable',
                };
            }
            try {
                const result = await sessionAccessAction({
                    actionId: 'session.access.grant.set',
                    input: SessionAccessGrantSetActionInputV1Schema.parse({
                        sessionId,
                        subject: { kind: 'team', teamId },
                        accessLevel: 'edit',
                        canApprovePermissions: false,
                        requiredTeamCredential,
                    }),
                    context: {},
                    signal,
                });
                return isActionExecuteFailure(result) ? result : { ok: true };
            } catch (error) {
                return {
                    ok: false,
                    error: error instanceof Error ? error.message : 'Team visibility grant failed',
                    errorCode: 'execution_run_team_session_binding_rejected',
                };
            }
        },
        onManagerCreated: (manager) => {
            executionRunManager = manager;
            params.session?.setExecutionRunWorkerUpdateSource(manager);
            if (parentSessionForTools?.subscribeExecutionRunPendingTarget) {
                parentSessionForTools.subscribeExecutionRunPendingTarget((runId) =>
                    manager.reconcilePendingExecutionRunTarget(runId));
            }
        },
        serverUrl: approvalServerApiUrl,
        readHomeServerIdentityId: () => params.session?.getServerIdentityId(),
        readRequesterWorkAttributionV1,
        parentProvider,
        browserControl: params.getBrowserDaemonControlRoutes?.() ?? null,
        browserContext: params.getBrowserDaemonContextRoutes?.() ?? null,
        browserAutomation: params.getBrowserDaemonAutomationRoutes?.() ?? null,
        getBrowserUiAutomation: params.getBrowserUiAutomation ?? undefined,
        browserDiagnostics: params.getBrowserDiagnosticsActionRoutes?.() ?? null,
        browserRecording: params.getBrowserRecordingRoutes?.() ?? null,
        attachBrowserRecordingToComposer: params.attachBrowserRecordingToComposer,
        localServices: params.getLocalServicesRuntimeActionRoutes?.() ?? null,
        simulatorPreview: params.getSimulatorPreviewRoutes?.() ?? null,
        peerMediationObservability: params.getPeerMediationObservabilityRuntimeActionContext?.() ?? null,
        // G9-E: forward the daemon-wide cached server-features accessor so the runtime-action front
        // door's feature gate reads the live server bits cold instead of failing closed.
        ...(params.getServerFeaturesSnapshot ? { getServerFeaturesSnapshot: params.getServerFeaturesSnapshot } : {}),
        sendAcp: createCommittedExecutionRunTranscriptPublisher({
            enqueueAgentMessageCommitted: params.enqueueAgentMessageCommitted,
            readParentToolNormalizationSource: () => params.sessionRuntimeControls?.readToolNormalizationSource?.() ?? null,
        }),
        streamedTranscriptSession: {
            sendAgentMessageEphemeral: (provider, body, opts) =>
                params.sendAgentMessageEphemeral(provider as ACPProvider, body as ACPMessageData, opts),
            sendAgentMessageEphemeralDelta:
                typeof params.sendAgentMessageEphemeralDelta === 'function'
                    ? (provider, body, opts) =>
                        params.sendAgentMessageEphemeralDelta!(provider as ACPProvider, body as ACPMessageData, opts)
                    : undefined,
            getEphemeralStreamConnectionEpoch: params.getEphemeralStreamConnectionEpoch,
            enqueueAgentMessageCommitted: (provider, body, opts) =>
                params.enqueueAgentMessageCommitted(provider as ACPProvider, body as ACPMessageData, opts),
        },
        transcriptWriter,
        budgetRegistry: executionBudgetRegistry,
        getPermissionRequestStore: params.getAgentStateRequestStore,
        onExecutionRunPublicStateUpdated: (run) => {
            try {
                params.observeExecutionRunPublicState?.(run);
                params.persistVoiceAgentRunMetadataFromPublicRun(run);
                params.socketEmitExecutionRunUpdated(projectExecutionRunSessionUpdateState(run));
            } catch {
                // best effort
            }
        },
        onExecutionRunVoiceAgentWelcomed: (run, welcomedEpoch) => {
            params.persistVoiceAgentRunMetadataFromPublicRun(run, welcomedEpoch);
        },
        resolveAccountSettings: async (actionId, demand) => {
            // Restricted Session readers carry host-reviewed policy, not owner
            // Account credentials. Their Action owner still admits the exact
            // principal/corpus; resolving policy must not demand owner material.
            if (actionId === 'session.list' && !await ownerAccountIsCurrent() && !disposed) {
                return actionsSettingsProvider.getAccountSettings?.() ?? null;
            }
            return await resolveOwnerAccountSettings(demand);
        },
        resolveAccountSettingsSnapshot: resolveRunAccountSettingsSnapshot,
        ...(readProtectedRunSettings ? { readProtectedRunSettings } : {}),
        ...(resolveProtectedVoicePromptPreparation ? { resolveProtectedVoicePromptPreparation } : {}),
        get savedSecretOperationContext() { return ownerAccountOperationContext; },
        actionsSettingsProvider,
        actionApprovalDeps: createExecutionRunRpcApprovalDeps({
            readCredentials: readOwnerAccountCredentials,
            isApprovalExecutionOriginCurrent,
        }),
    });
    let executionRunsDisposal: Promise<void> | null = null;
    const disposeExecutionRuns = (reason?: ExecutionRunHostDisposeReason): Promise<void> => {
        disposed = true;
        runtimeControlsLifetime.abort();
        executionRunsDisposal ??= Promise.resolve().then(() => executionRunManager?.dispose?.(reason));
        return executionRunsDisposal;
    };
    let disposePromise: Promise<void> | null = null;
    return { refreshDemandedMcpCatalog: ownerAccountSnapshots.refreshDemandedMcpCatalog,
        readSessionAttachmentRequester: sessionHandlersRegistration.readSessionAttachmentRequester,
        resolveSessionAttachment: sessionHandlersRegistration.resolveSessionAttachment,
        disposeExecutionRuns,
        dispose: () => {
            disposePromise ??= (async () => {
                try {
                    // Child native runtimes belong to this Session, including
                    // idle retained Runs. Retire them before their Account and
                    // transport resources are withdrawn by Session close.
                    await disposeExecutionRuns();
                } finally {
                    executionRunHandlersRegistration.dispose();
                    try { await ownerAccountSnapshots.dispose(); }
                    finally { await sessionHandlersRegistration.dispose(); }
                }
            })();
            return disposePromise;
        } };
}
