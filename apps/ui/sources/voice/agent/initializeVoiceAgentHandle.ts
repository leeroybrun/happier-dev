import {
    type PermissionIntent,
} from '@happier-dev/agents';
import {
    storage,
} from '@/sync/domains/state/storage';
import { sync } from '@/sync/sync';
import { t } from '@/text';
import { appendVoiceConversationNoteText } from '@/voice/transcript/voiceConversationTranscript';
import { registerVoiceRunActionReverseHandler } from './voiceRunActionReverseHandler';
import {
    ConnectedServiceBindingsV2Schema} from '@happier-dev/protocol/connect/connected-service-bindings';
import {
    type BackendTargetRefV1} from '@happier-dev/protocol/backends/targets/backendTargetRef';
import {
    type ExecutionRunPublicState} from '@happier-dev/protocol/execution/runs/responseSchemas';
import {
    type ProviderBoundModelRef,
} from '@happier-dev/protocol/providers/selection/v1';
import { resolveDaemonVoiceAgentModelIds } from '@/voice/agent/resolveDaemonVoiceAgentModels';
import { ensureVoiceAgentInstallablesBackground } from '@/voice/agent/ensureVoiceAgentInstallablesBackground';
import { refreshMachineAgentsAfterLaunchRefusal } from '@/agents/machineAgents/useMachineAgents';
import { resolveVoiceAgentInitialContexts } from '@/voice/agent/resolveVoiceAgentInitialContexts';
import type {
    VoiceAgentClient,
    VoiceAgentHandle,
    VoiceAgentStartParams,
} from '@/voice/agent/types';
import { VOICE_AGENT_GLOBAL_SESSION_ID } from '@/voice/agent/voiceAgentGlobalSessionId';
import { takeVoiceCarrierPreparation } from '@/voice/binding/voiceConversationBindingRuntime';
import { ensureVoiceConversationRuntime, ensureVoiceConversationSessionId, readVoiceCarrierProjectionInputs, resolveVoiceConversationBackendTarget, type VoiceCarrierPreparation } from '@/voice/persistence/voiceConversationSession';
import {
    doesVoiceAgentRunMetadataMatchBackendTarget,
} from '@/voice/persistence/voiceAgentRunMetadata';
import { backendTargetKeysMatch } from '@/agents/backendCatalog/backendTargetKeyV2';
import { resolveBackendTargetOperationalAgentId } from '@/agents/backendCatalog/getResolvedBackendCatalogEntries';
import { resolveDisabledVoiceActionIdsFromState } from '@/voice/tools/resolveDisabledVoiceActionIds';
import {
    DEFAULT_AGENT_ID,
} from '@/agents/catalog/catalog';
import { sessionExecutionRunGet, sessionExecutionRunList, sessionExecutionRunStop,
    type SessionExecutionRunGetResult, type SessionExecutionRunListResult } from '@/sync/ops/sessionExecutionRuns';
import { assertDaemonVoiceAgentRuntimeSupported } from '@/voice/agent/assertDaemonVoiceAgentRuntimeSupported';
import { recoverUnavailableGlobalVoiceAutoMachine } from '@/voice/agent/recoverUnavailableGlobalVoiceAutoMachine';
import { applyRecoveredGlobalVoiceMachineDecision } from '@/voice/agent/applyRecoveredGlobalVoiceMachineDecision';
import {
    clearVoiceAgentMachineSwitch,
    readVoiceAgentMachineSwitch,
} from '@/voice/agent/voiceAgentRecoveryReplayState';
import { shouldRecoverUnavailableGlobalVoiceAutoMachine } from '@/voice/agent/shouldRecoverUnavailableGlobalVoiceAutoMachine';
import { normalizeNonEmptyString } from '@/voice/shared/normalizeNonEmptyString';
import { readPersistedVoiceConversationRuntimeState, type PersistedVoiceConversationRuntimeState } from '@/voice/binding/voiceConversationBindingPersistence';
import {
    assertActiveDaemonTargetSession,
    clearVoiceAgentRunMetadata,
    resolveBoundConversationSessionId,
    persistVoiceAgentRunMetadata,
    resolveBoundTargetSessionAddress,
    resolveVoiceExecutionRoot,
    resolvePersistedDaemonConversationSessionId,
    resolveVoiceRunMetadataSessionId,
} from '@/voice/agent/voiceAgentRunState';
import { readLocalConversationSettingsFromAccountSettings } from '@/voice/local/localVoiceSettings';
import { voiceSettingsParse } from '@/sync/domains/settings/voiceSettings';
import { readVoiceSessionOwnerMetadataFromState } from '@/voice/shared/readVoiceSessionOwnerMetadata';
import { buildAgentUniverseBackendTargetKey } from '@/agents/catalog/agentUniverse';
import { sessionAddressKey, normalizeSessionAddress, type SessionAddress } from '@/sync/domains/session/sessionAddress';
import { areServerProfileIdentifiersEquivalent } from '@/sync/domains/server/serverProfiles';
import { getActiveServerSnapshot } from '@/sync/domains/server/serverRuntime';
import { captureActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import type { ServerAccountScope, ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import type { LazyActionAccountContext } from '@/sync/ops/actions/actionAccountContext';
import { resolveSelectedVoiceWelcomeText } from '@/voice/agent/voiceWelcomeText';
import { readSessionDisplayTitle } from '@/utils/sessions/sessionDisplayTitle';
import { resolveVoiceSessionModelSelection } from '@/voice/agent/resolveVoiceSessionModelSelection';
import { projectSessionModelSelectionV2ToV1 } from '@happier-dev/protocol/providers/selection/v2';
import { resolveSessionActionDefaultBackend, resolveSessionActionDefaultTarget } from '@/sync/domains/session/resolveSessionActionDefaultBackend';
import { buildBackendTargetKeyV2, convertBackendTargetRefV2ToV1, readBackendTargetRefV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { resolveVoiceConfiguredAgentTarget, resolveVoiceExecutionAgentCatalogEntry } from '@/voice/agent/resolveVoiceConfiguredAgentTarget';
import { requireVoiceSessionAgentSelection, resolveVoiceSessionAgentSelection } from '@/voice/agent/resolveVoiceSessionAgentSelection';
import { isVoiceConversationSystemSessionMetadata } from '@/voice/persistence/voiceConversationSystemSessionLookup';
import { projectVoiceAgentConnectedServices } from '@happier-dev/protocol/voice/settings/localConversation';
import { readPersistentVoiceTranscriptEpoch } from '@/voice/persistence/voiceTranscriptMemory';
import { createRpcCallError, readRpcErrorCode } from '@/sync/runtime/rpcErrors';
import { buildVoiceAgentRunMetadataV1 } from '@happier-dev/protocol/voice/voiceAgentRunMetadataV1';
import { fireAndForget } from '@/utils/system/fireAndForget';

function throwIfVoiceCarrierEncryptionUnavailable(result: SessionExecutionRunGetResult | SessionExecutionRunListResult | null): void {
    const code = result && 'errorCode' in result ? result.errorCode : undefined;
    if (code === 'scoped_session_encryption_unavailable' || code === 'session_encryption_not_found') {
        // Run reads return typed refusals as values. An unreadable carrier is
        // not an absent Run and cannot authorize a fresh Start or attachment.
        throw createRpcCallError({ error: code, errorCode: code });
    }
}

type InitializeVoiceAgentHandleParams = Readonly<{
    sessionId: string;
    signal?: AbortSignal;
    admittedSessionAgentTarget?: BackendTargetRefV1;
    admittedAgentSource?: 'session' | 'agent';
    carrierPreparation?: VoiceCarrierPreparation;
    getDaemonVoiceAgentClient: (scope: ServerAccountScope) => VoiceAgentClient;
    getCleanupSignal?: () => AbortSignal | undefined;
    setDeferredTargetSessionContext: (sessionId: string, project: () => string) => void;
    onPreparedInstructionsFor?: (target: SessionAddress) => void;
}>;

type VoiceAgentBootstrapConfig = Readonly<{
    bootstrapMode: 'ready_handshake' | 'none';
    disabledActionIds: readonly string[];
    initialContext: string;
}>;

function resolveVoiceAgentBootstrapConfig(args: Readonly<{
    initialContext: string;
}>): VoiceAgentBootstrapConfig {
    return {
        // The first real turn seeds instructions; a discarded handshake delays Start.
        bootstrapMode: 'none',
        disabledActionIds: resolveDisabledVoiceActionIdsFromState(storage.getState() as any),
        initialContext: args.initialContext,
    };
}

function buildVoiceAgentStartArgsBase(args: Readonly<{
    agentSource: 'session' | 'agent';
    launchProfileId: string | null;
    verbosity: 'short' | 'balanced';
    permissionIntent: PermissionIntent;
    idleTtlSeconds: number;
    bootstrap: VoiceAgentBootstrapConfig;
}>): Omit<
    VoiceAgentStartParams,
    'sessionId'
    | 'agentId'
    | 'chatModelId'
    | 'commitModelId'
    | 'commitIsolation'
    | 'existingRunId'
    | 'resumeWhenInactive'
    | 'resumeHandle'
    | 'retentionPolicy'
> {
    return {
        agentSource: args.agentSource,
        launchProfileId: args.launchProfileId,
        verbosity: args.verbosity,
        permissionIntent: args.permissionIntent,
        idleTtlSeconds: args.idleTtlSeconds,
        initialContext: args.bootstrap.initialContext,
        bootstrapMode: args.bootstrap.bootstrapMode,
        disabledActionIds: args.bootstrap.disabledActionIds,
    };
}

function resolveVoiceSessionConnectedServices(
    metadata: ReturnType<typeof readVoiceSessionOwnerMetadataFromState>,
    backendTarget: BackendTargetRefV1,
): VoiceAgentStartParams['connectedServices'] {
    const sessionTarget = resolveSessionActionDefaultTarget(resolveSessionActionDefaultBackend({ session: { metadata } }));
    if (!metadata || !sessionTarget || !backendTargetKeysMatch(sessionTarget, backendTarget)) return undefined;
    const connectedServices = metadata.connectedServices;
    return connectedServices === null || connectedServices === undefined
        ? undefined
        : ConnectedServiceBindingsV2Schema.parse(connectedServices);
}

export async function initializeVoiceAgentHandle(params: InitializeVoiceAgentHandleParams): Promise<VoiceAgentHandle> {
    const accountLifetime = captureActiveServerAccountScopeLifetime();
    if (!accountLifetime) throw new Error('voice_agent_account_scope_unavailable');
    let sharedActionAccountPromise: Promise<LazyActionAccountContext> | undefined;
    const getSharedActionAccount = () => {
        if (!sharedActionAccountPromise) {
            sharedActionAccountPromise = import('@/sync/ops/actions/actionAccountContext')
                .then(({ captureLazyActionAccountContext }) =>
                    captureLazyActionAccountContext(accountLifetime.scope.serverId, params.signal),
                )
                .catch(error => {
                    sharedActionAccountPromise = undefined;
                    throw error;
                });
        }
        return sharedActionAccountPromise;
    };
    try {
        return await initializeVoiceAgentHandleWithAccount(params, accountLifetime, getSharedActionAccount);
    } finally {
        if (sharedActionAccountPromise) void sharedActionAccountPromise.then(account => account.dispose(), () => {});
    }
}

async function initializeVoiceAgentHandleWithAccount(
    {
        sessionId,
        signal,
        admittedSessionAgentTarget,
        admittedAgentSource,
        carrierPreparation = takeVoiceCarrierPreparation(sessionId),
        getDaemonVoiceAgentClient,
        getCleanupSignal,
        setDeferredTargetSessionContext,
        onPreparedInstructionsFor,
    }: InitializeVoiceAgentHandleParams,
    accountLifetime: ServerAccountScopeLifetime,
    getSharedActionAccount: () => Promise<LazyActionAccountContext>,
): Promise<VoiceAgentHandle> {
    const assertAccountCurrent = () => {
        signal?.throwIfAborted();
        if (!accountLifetime.isCurrent()) throw new Error('voice_agent_account_scope_retired');
    };
    const runOptions = { scope: accountLifetime.scope, signal };
    const settings: any = storage.getState().settings;
    const voiceCfg = readLocalConversationSettingsFromAccountSettings(settings);
    const agentCfg = voiceCfg.agent;
    const providerChatState = agentCfg?.providerChat ?? null;
    if (providerChatState?.status === 'needs_selection') {
        throw Object.assign(new Error('voice_agent_selection_required'), {
            code: 'VOICE_AGENT_SELECTION_REQUIRED',
        });
    }
    if (providerChatState?.status === 'migration_required') {
        throw Object.assign(new Error('voice_agent_provider_chat_migration_required'), {
            code: 'VOICE_AGENT_PROVIDER_CHAT_MIGRATION_REQUIRED',
        });
    }
    const providerChat = providerChatState?.status === 'configured' ? providerChatState : null;
    const backend = 'daemon' as const;
    const permissionIntent = agentCfg.permissionIntent;
    const idleTtlSeconds = agentCfg.idleTtlSeconds;
    const verbosity = (agentCfg?.verbosity ?? 'short') as 'short' | 'balanced';
    const admittedVoice = voiceSettingsParse(settings.voice);
    const agentSource = admittedSessionAgentTarget ? (admittedAgentSource ?? 'session') : providerChat
        ? 'agent' as const
        : (agentCfg?.agentSource ?? 'session') as 'session' | 'agent';
    const agentId = agentSource === 'agent' ? (agentCfg?.agentId ?? DEFAULT_AGENT_ID) : null;
    if (providerChat) {
        const selectedAgentId = String(agentId ?? '').trim();
        const expectedTargetKey = selectedAgentId
            ? buildAgentUniverseBackendTargetKey(selectedAgentId)
            : null;
        if (
            !expectedTargetKey
            || !backendTargetKeysMatch(providerChat.chat.agentTargetKey, expectedTargetKey)
            || !backendTargetKeysMatch(providerChat.commit.agentTargetKey, expectedTargetKey)
        ) {
            throw Object.assign(new Error('voice_agent_provider_selection_mismatch'), {
                code: 'VOICE_AGENT_PROVIDER_SELECTION_MISMATCH',
            });
        }
    }

    const transcriptCfg = agentCfg?.transcript ?? null;
    const configuredTranscriptPersistenceMode =
        transcriptCfg?.persistenceMode === 'persistent' ? 'persistent' : 'ephemeral';
    const resolveTranscriptConfig = (backend: 'daemon') => {
        if (backend === 'daemon') {
            return { persistenceMode: 'persistent' as const, epoch: transcriptEpoch };
        }
        if (configuredTranscriptPersistenceMode === 'persistent' || transcriptEpoch > 0) {
            return { persistenceMode: configuredTranscriptPersistenceMode, epoch: transcriptEpoch } as const;
        }
        return undefined;
    };

    const hydratedSessions = new Set<string>();
    const ensureSessionContextReady = async (
        target: SessionAddress | string | null,
        options?: Readonly<{ forceRefresh?: boolean; hydrateMessages?: boolean }>,
    ): Promise<void> => {
        const normalizedSessionId = normalizeNonEmptyString(
            typeof target === 'string' ? target : target?.sessionId,
        );
        if (!normalizedSessionId) {
            return;
        }
        const serverId = typeof target === 'object' && target
            ? normalizeNonEmptyString(target.serverId)
            : null;
        const hydrationKey = serverId
            ? sessionAddressKey({ serverId, sessionId: normalizedSessionId })
            : JSON.stringify(['legacy_unscoped_session', normalizedSessionId]);
        if (hydratedSessions.has(hydrationKey)) return;
        hydratedSessions.add(hydrationKey);
        await Promise.resolve(
            sync.ensureSessionVisibleForMessageRoute(normalizedSessionId, {
                ...options,
                // This preparation owns the awaited refresh below. Letting
                // route hydration also kick its initial queue reads it twice.
                hydrateMessages: false,
                ...(serverId ? { serverId } : {}),
            }),
        ).catch(() => {});
        if (options?.hydrateMessages !== false
            && (!serverId || areServerProfileIdentifiersEquivalent(serverId, getActiveServerSnapshot().serverId))) {
            // The transcript only enriches the first turn: one that cannot be read must not hold Start.
            await Promise.resolve(sync.refreshSessionMessages(normalizedSessionId, { settleOnFirstAttempt: true })).catch(() => {});
        }
    };

    const throwVoiceAgentSelectionUnavailable = (): never => {
        throw Object.assign(new Error('voice_agent_selection_unavailable'), {
            code: 'VOICE_AGENT_SELECTION_UNAVAILABLE',
        });
    };

    const resolveModelIds = (
        backend: 'daemon',
        daemonSessionId: string,
        targetAddress?: SessionAddress | null,
    ) => {
        if (providerChat) {
            return {
                chatModelId: providerChat.chat.modelId,
                commitModelId: providerChat.commit.modelId,
            };
        }

        return resolveDaemonVoiceAgentModelIds({
            metadata: readVoiceSessionOwnerMetadataFromState(storage.getState(), targetAddress ?? daemonSessionId),
            admittedAgentTarget: admittedBackendTarget,
            agent: agentCfg ?? {},
        }) ?? throwVoiceAgentSelectionUnavailable();
    };

    const boundTargetSessionAddress = resolveBoundTargetSessionAddress(sessionId);
    const boundTargetSessionId = boundTargetSessionAddress?.sessionId ?? null;
    const boundConversationSessionId = resolveBoundConversationSessionId(sessionId);
    const globalConversationSessionId = resolvePersistedDaemonConversationSessionId();
    const isGlobalVoiceAgent =
        sessionId === VOICE_AGENT_GLOBAL_SESSION_ID
        || sessionId === globalConversationSessionId;
    const personaTarget = boundTargetSessionAddress
        ?? (isGlobalVoiceAgent ? null : normalizeSessionAddress(accountLifetime.scope.serverId, sessionId));
    const assertWelcomeInputsCurrent = () => {
        assertAccountCurrent();
        const currentTarget = resolveBoundTargetSessionAddress(sessionId);
        if ((currentTarget ? sessionAddressKey(currentTarget) : null)
            !== (boundTargetSessionAddress ? sessionAddressKey(boundTargetSessionAddress) : null)) {
            throw new Error('voice_agent_binding_changed');
        }
    };
    const daemonTargetSessionId = normalizeNonEmptyString(
        boundTargetSessionId ?? (isGlobalVoiceAgent ? null : sessionId),
    );
    assertAccountCurrent();
    const [epochRead, targetReady, carrierReady, runtimeSupported] = await Promise.allSettled([
        getSharedActionAccount().then(accountContext =>
            readPersistentVoiceTranscriptEpoch({ accountLifetime, signal, accountContext })),
        (async () => {
            if (daemonTargetSessionId) {
                const target = boundTargetSessionAddress?.sessionId === daemonTargetSessionId
                    ? boundTargetSessionAddress
                    : daemonTargetSessionId;
                await ensureSessionContextReady(target, { forceRefresh: true });
                // Keep the bound target's Home: capability is answered by that Home's daemon projection.
                await assertActiveDaemonTargetSession(target, signal);
            } else if (boundTargetSessionId) {
                await ensureSessionContextReady(boundTargetSessionId);
            }
        })(),
        // The carrier supplies owner metadata; daemon replay owns its transcript.
        carrierPreparation?.hydratedInCurrentAttempt ? Promise.resolve()
            : ensureSessionContextReady(boundConversationSessionId, { forceRefresh: !carrierPreparation?.newlyCreated, hydrateMessages: false }),
        assertDaemonVoiceAgentRuntimeSupported(),
    ]);
    // Independent reads overlap, while refusals retain their original precedence.
    if (epochRead.status === 'rejected') throw epochRead.reason;
    const transcriptEpoch = epochRead.value;
    assertAccountCurrent();
    if (targetReady.status === 'rejected') throw targetReady.reason;
    if (carrierReady.status === 'rejected') throw carrierReady.reason;

    const {
        bootstrapInitialContext,
        deferredTargetSessionContext,
    } = resolveVoiceAgentInitialContexts(sessionId, {
        targetSessionAddress: boundTargetSessionAddress,
    });

    const shouldFallbackFromDaemon = (error: unknown) => shouldRecoverUnavailableGlobalVoiceAutoMachine(error);

    if (daemonTargetSessionId == null) {
        await assertActiveDaemonTargetSession(sessionId, signal);
    }
    if (runtimeSupported.status === 'rejected') throw runtimeSupported.reason;

    let daemonConversationSessionId =
        backend === 'daemon' && isGlobalVoiceAgent
            ? normalizeNonEmptyString(boundConversationSessionId ?? globalConversationSessionId)
            : null;

    if (backend === 'daemon' && isGlobalVoiceAgent && !daemonConversationSessionId) {
        try {
            daemonConversationSessionId = await ensureVoiceConversationSessionId(signal);
        } catch (error) {
            const recoveryDecision = await recoverUnavailableGlobalVoiceAutoMachine();
            if (recoveryDecision.kind === 'retry' || recoveryDecision.kind === 'switch') {
                applyRecoveredGlobalVoiceMachineDecision(recoveryDecision);
                daemonConversationSessionId = await ensureVoiceConversationSessionId(signal);
            } else {
                throw error;
            }
        }
    }

    if (backend === 'daemon' && isGlobalVoiceAgent && !daemonConversationSessionId) {
        throw Object.assign(new Error('voice_agent_requires_session'), { code: 'VOICE_AGENT_REQUIRES_SESSION' });
    }

    if (backend === 'daemon' && !carrierPreparation?.hydratedInCurrentAttempt) {
        await ensureSessionContextReady(daemonConversationSessionId, { forceRefresh: true, hydrateMessages: false });
    }

    const replayCfg = agentCfg?.replay ?? null;
    const replayStrategy: NonNullable<VoiceAgentStartParams['replay']>['strategy'] =
        replayCfg?.strategy === 'summary_plus_recent' ? 'summary_plus_recent' : 'recent_messages';
    const replayRecentMessagesCountRaw = Number(replayCfg?.recentMessagesCount ?? 16);
    const replayRecentMessagesCount =
        Number.isFinite(replayRecentMessagesCountRaw) && replayRecentMessagesCountRaw > 0
            ? Math.max(1, Math.floor(replayRecentMessagesCountRaw))
            : 16;

    const resumabilityMode =
        backend === 'daemon' && agentCfg?.resumabilityMode === 'provider_resume' ? 'provider_resume' : 'replay';
    const fallbackToReplay = agentCfg?.providerResume?.fallbackToReplay !== false;
    const shouldIncludeReplaySeed = resumabilityMode === 'replay' || (resumabilityMode === 'provider_resume' && fallbackToReplay);
    const replaySummaryRunner =
        replayStrategy === 'summary_plus_recent' ? ((settings as any)?.sessionReplaySummaryRunnerV1 ?? null) : null;
    const resolveReplaySeedRequest = (): VoiceAgentStartParams['replay'] => {
        const replaySeedConversationSessionId = readVoiceAgentMachineSwitch(sessionId)?.replaySourceConversationSessionId
            ?? daemonConversationSessionId;
        if (
            !shouldIncludeReplaySeed
            || !isGlobalVoiceAgent
            || configuredTranscriptPersistenceMode !== 'persistent'
            || !replaySeedConversationSessionId
        ) {
            return null;
        }
        return {
            kind: 'voice_session.v1' as const,
            previousSessionId: replaySeedConversationSessionId,
            transcriptEpoch,
            strategy: replayStrategy,
            recentMessagesCount: replayRecentMessagesCount,
            ...(replaySummaryRunner ? { summaryRunner: replaySummaryRunner } : {}),
        };
    };
    const effectiveInitialContext = bootstrapInitialContext;

    let rpcSessionId =
        backend === 'daemon'
            ? (isGlobalVoiceAgent ? (daemonConversationSessionId ?? sessionId) : sessionId)
            : sessionId;

    // Session inheritance consumes the canonical Session backend reader, including
    // configured ACP definitions. Only the explicit fixed source reads the saved Agent.
    // Start admits this fact before capture; text-only entry points admit here.
    // Recovery consumes the admitted Agent rather than reading a different one.
    let admittedBackendTarget: BackendTargetRefV1;
    const executionRootAddress = resolveVoiceExecutionRoot(boundTargetSessionAddress);
    const homeCarrierMetadata = readVoiceSessionOwnerMetadataFromState(
        storage.getState(), daemonConversationSessionId ?? rpcSessionId,
    );
    const homeDefaultBackendTarget = !admittedSessionAgentTarget && isGlobalVoiceAgent && agentSource === 'session' && !executionRootAddress
        && isVoiceConversationSystemSessionMetadata(homeCarrierMetadata)
        ? convertBackendTargetRefV2ToV1(await resolveVoiceConversationBackendTarget(
            storage.getState(),
            homeCarrierMetadata?.machineId ?? throwVoiceAgentSelectionUnavailable(),
            signal,
            undefined,
            undefined,
            readVoiceCarrierProjectionInputs(carrierPreparation, homeCarrierMetadata?.machineId, accountLifetime.scope.serverId),
        ))
        : null;
    if (admittedSessionAgentTarget) {
        admittedBackendTarget = admittedSessionAgentTarget;
    } else if (agentSource === 'agent') {
        const resolved = await resolveVoiceConfiguredAgentTarget({
            machineId: readVoiceSessionOwnerMetadataFromState(
                storage.getState(), rpcSessionId,
            )?.machineId,
            accountScope: accountLifetime.scope,
            signal,
            projectionInputs: rpcSessionId === boundConversationSessionId
                ? readVoiceCarrierProjectionInputs(carrierPreparation, homeCarrierMetadata?.machineId, accountLifetime.scope.serverId)
                : undefined,
            selection: {
                agentId: String(agentId ?? '').trim() || DEFAULT_AGENT_ID,
                agentTargetKey: agentCfg?.agentTargetKey ?? null,
                agentIdentity: agentCfg?.agentIdentity ?? null,
            },
        });
        if (!resolved.ok) throw createRpcCallError({ errorCode: resolved.errorCode, error: resolved.errorCode });
        admittedBackendTarget = convertBackendTargetRefV2ToV1(resolved.backendTarget);
    } else {
        admittedBackendTarget = admittedSessionAgentTarget ?? homeDefaultBackendTarget ?? requireVoiceSessionAgentSelection(resolveVoiceSessionAgentSelection(
            readVoiceSessionOwnerMetadataFromState(storage.getState(), executionRootAddress ?? rpcSessionId),
        ));
    }
    let chatModelId: string | undefined;
    let commitModelId: string | undefined;
    let chatModelSelection: ProviderBoundModelRef | undefined;
    let commitModelSelection: ProviderBoundModelRef | undefined;
    let chatTeamCredentialModel: VoiceAgentStartParams['chatTeamCredentialModel'];
    let commitTeamCredentialModel: VoiceAgentStartParams['commitTeamCredentialModel'];
    let connectedServices: VoiceAgentStartParams['connectedServices'];
    let resolvedAgentId: string | null = null;
    let resolvedBackendTarget: BackendTargetRefV1 | null = null;
    const refreshRefusedAgent = async (failureCode: string | null | undefined) => {
        if (!resolvedBackendTarget) return;
        const machineId = readVoiceSessionOwnerMetadataFromState(storage.getState(), {
            serverId: accountLifetime.scope.serverId, sessionId: rpcSessionId,
        })?.machineId;
        if (machineId) await refreshMachineAgentsAfterLaunchRefusal({ accountLifetime, machineId,
            target: readBackendTargetRefV2(resolvedBackendTarget), failureCode, signal });
    };
    let runMetadataSessionId: string | null = null;
    let persistedRuntimePublication: PersistedVoiceConversationRuntimeState['runtimePublication'] | null = null;
    let persistedRunMeta: PersistedVoiceConversationRuntimeState['runMetadata'] = null;
    let existingRunId: VoiceAgentStartParams['existingRunId'] = null;
    let retainedRunState: ExecutionRunPublicState | null = null;
    let startResumeHandle: VoiceAgentStartParams['resumeHandle'] = null;
    const retentionPolicy: NonNullable<VoiceAgentStartParams['retentionPolicy']> =
        resolveTranscriptConfig(backend)?.persistenceMode === 'persistent' ? 'resumable' : 'ephemeral';
    const runtimePublicationSupportsTranscriptSource = () =>
        persistedRuntimePublication?.facets?.transcriptSource?.supported === true;
    const shouldUseProviderResume = () =>
        backend === 'daemon'
        && configuredTranscriptPersistenceMode === 'persistent'
        && resumabilityMode === 'provider_resume'
        && runtimePublicationSupportsTranscriptSource();

    const refreshPersistedRunState = (metadataSessionId: string | null) => {
        const persisted = readPersistedVoiceConversationRuntimeState({
            managedSessionId: sessionId,
            conversationSessionId: metadataSessionId ?? daemonConversationSessionId,
        });
        persistedRuntimePublication = persisted?.runtimePublication ?? null;
        persistedRunMeta = persisted?.runMetadata ?? null;
        const allowPersistedRunIdReuse =
            configuredTranscriptPersistenceMode !== 'persistent' || shouldUseProviderResume();
        const matchesResolvedBackend =
            resolvedBackendTarget != null
                ? doesVoiceAgentRunMetadataMatchBackendTarget(persistedRunMeta, resolvedBackendTarget)
                : false;
        existingRunId =
            allowPersistedRunIdReuse && persistedRunMeta && matchesResolvedBackend
                ? persistedRunMeta.runId
                : null;
        const resumeHandle = persistedRunMeta && matchesResolvedBackend ? persistedRunMeta.resumeHandle : null;
        startResumeHandle = shouldUseProviderResume() ? resumeHandle : null;
    };

    const requiresPersistentHiddenVoiceTranscript = () =>
        backend === 'daemon'
        && sessionId === VOICE_AGENT_GLOBAL_SESSION_ID
        && configuredTranscriptPersistenceMode === 'persistent';
    const hasPersistentTranscript = (run: ExecutionRunPublicState | null | undefined) =>
        run?.transcript?.persistenceMode === 'persistent';
    const doesRunMatchResolvedBackendTarget = (run: ExecutionRunPublicState): boolean => {
        if (!resolvedBackendTarget) return false;
        return backendTargetKeysMatch(run.backendTarget, resolvedBackendTarget);
    };

    const refreshStartState = async (nextBackend: 'daemon', nextRpcSessionId: string) => {
        assertAccountCurrent();
        retainedRunState = null;
        rpcSessionId = nextRpcSessionId;
        // The carrier owns RPC/transcript custody; a bound coding root owns
        // session-sourced execution choices even when their ids differ.
        const targetAddress = agentSource === 'session' || boundTargetSessionAddress?.sessionId === nextRpcSessionId
            ? executionRootAddress
            : null;
        ({ chatModelId, commitModelId } = resolveModelIds(nextBackend, nextRpcSessionId, targetAddress));
        chatModelSelection = undefined;
        commitModelSelection = undefined;
        chatTeamCredentialModel = undefined;
        commitTeamCredentialModel = undefined;
        let chatChoice = agentCfg.chatModelSource === 'custom' ? agentCfg.chatModelSelection : null;
        let commitChoice = agentCfg.commitModelSource === 'custom' ? agentCfg.commitModelSelection : null;
        if (nextBackend !== 'daemon') {
            resolvedAgentId = String(agentId ?? '').trim() || null;
            connectedServices = undefined;
            runMetadataSessionId = null;
            persistedRuntimePublication = null;
            persistedRunMeta = null;
            existingRunId = null;
            startResumeHandle = null;
            return;
        }

        const sessionOwnerMetadata = readVoiceSessionOwnerMetadataFromState(
            storage.getState(),
            targetAddress ?? nextRpcSessionId,
        );
        resolvedBackendTarget = admittedBackendTarget;
        const operationalTarget = resolvedBackendTarget ? readBackendTargetRefV2(resolvedBackendTarget) : null;
        resolvedAgentId = operationalTarget ? resolveBackendTargetOperationalAgentId({
            backendTarget: operationalTarget,
            selectedEntry: resolvedBackendTarget?.kind === 'builtInAgent' ? { agentId: resolvedBackendTarget.agentId } : null,
        }) : null;
        // Session-sourced starts follow their coding root. A fixed Agent uses
        // its saved choice, then its exact carrier's admitted choice, otherwise
        // the daemon's Account default.
        connectedServices = resolvedAgentId && resolvedBackendTarget && (agentSource === 'session'
            || isVoiceConversationSystemSessionMetadata(sessionOwnerMetadata))
            ? resolveVoiceSessionConnectedServices(sessionOwnerMetadata, resolvedBackendTarget)
            : undefined;
        if (agentSource === 'agent' && operationalTarget) {
            const bindings = agentCfg.connectedServices === undefined ? connectedServices : agentCfg.connectedServices;
            let connectedAccounts;
            if (bindings && Object.keys(bindings.bindingsByServiceId).length > 0) {
                const catalog = await resolveVoiceExecutionAgentCatalogEntry({
                    backendTarget: operationalTarget,
                    machineId: readVoiceSessionOwnerMetadataFromState(storage.getState(), nextRpcSessionId)?.machineId,
                    serverId: accountLifetime.scope.serverId, signal,
                    projectionInputs: nextRpcSessionId === boundConversationSessionId
                        ? readVoiceCarrierProjectionInputs(carrierPreparation, sessionOwnerMetadata?.machineId, accountLifetime.scope.serverId)
                        : undefined,
                });
                assertAccountCurrent();
                connectedAccounts = catalog?.entry.identity ? catalog.entry.connectedAccounts : undefined;
            }
            connectedServices = projectVoiceAgentConnectedServices({ connectedServices: bindings }, connectedAccounts);
        }
        if (agentSource === 'session' && resolvedAgentId && operationalTarget && targetAddress
            && targetAddress.sessionId !== nextRpcSessionId
            && (agentCfg.chatModelSource === 'session' || agentCfg.commitModelSource === 'session')) {
            const sessionSelection = await resolveVoiceSessionModelSelection({
                sessionAddress: targetAddress,
                signal,
                agentId: resolvedAgentId,
                agentTargetKey: buildBackendTargetKeyV2(operationalTarget),
            });
            let selection: NonNullable<typeof chatChoice> | undefined;
            if (sessionSelection?.v === 2) {
                if (sessionSelection.ref.source === 'team_resource') {
                    const { source: _source, ...ref } = sessionSelection.ref;
                    selection = { kind: 'team_credential_provider_model', ...ref };
                } else {
                    selection = projectSessionModelSelectionV2ToV1(sessionSelection)?.ref;
                }
            } else {
                selection = sessionSelection?.ref;
            }
            assertAccountCurrent();
            if (!selection) return throwVoiceAgentSelectionUnavailable();
            if (agentCfg.chatModelSource === 'session') {
                chatChoice = selection;
            }
            if (agentCfg.commitModelSource === 'session'
                || (agentCfg.commitModelSource === 'chat' && chatChoice)) {
                commitChoice = selection;
            }
        }
        if (agentCfg.commitModelSource === 'chat') commitChoice = chatChoice;
        if (chatChoice) {
            chatModelId = chatChoice.modelId;
            if ('kind' in chatChoice) chatTeamCredentialModel = chatChoice;
            else chatModelSelection = chatChoice;
        }
        if (commitChoice) {
            commitModelId = commitChoice.modelId;
            if ('kind' in commitChoice) commitTeamCredentialModel = commitChoice;
            else commitModelSelection = commitChoice;
        }
        runMetadataSessionId =
            resolveVoiceRunMetadataSessionId(sessionId, nextBackend, daemonConversationSessionId);
        refreshPersistedRunState(runMetadataSessionId);
    };
    await refreshStartState(backend, rpcSessionId);
    assertAccountCurrent();
    const ensureInstallablesForCurrentStartState = () => {
        fireAndForget(ensureVoiceAgentInstallablesBackground({
            agentId: backend === 'daemon' ? resolvedAgentId : null,
            sessionId: rpcSessionId,
            signal,
        }), { tag: 'initializeVoiceAgentHandle.installables', logError: false });
    };
    const bootstrap = resolveVoiceAgentBootstrapConfig({
        initialContext: effectiveInitialContext,
    });

    assertAccountCurrent();
    const client: VoiceAgentClient = getDaemonVoiceAgentClient(accountLifetime.scope);

    const resolveFreshVoicePolicy = async () => {
        assertWelcomeInputsCurrent();
        const options = {
            assistantLanguage: admittedVoice.assistantLanguage,
            welcome: admittedVoice.welcome,
            targetDisplayName: personaTarget ? readSessionDisplayTitle(personaTarget) : null,
            serverId: accountLifetime.scope.serverId,
        };
        let welcomeText: string | undefined;
        if (admittedVoice.welcome.enabled && admittedVoice.welcome.templateId !== null) {
            assertWelcomeInputsCurrent();
            const account = await getSharedActionAccount();
            assertWelcomeInputsCurrent();
            welcomeText = await resolveSelectedVoiceWelcomeText({ ...options, accountContext: account, signal });
        } else {
            welcomeText = await resolveSelectedVoiceWelcomeText(options);
        }
        assertWelcomeInputsCurrent();
        return {
            assistantLanguage: normalizeNonEmptyString(admittedVoice.assistantLanguage),
            welcome: { enabled: admittedVoice.welcome.enabled, mode: admittedVoice.welcome.mode,
                ...(typeof welcomeText === 'string' ? { text: welcomeText } : {}) },
        } satisfies NonNullable<VoiceAgentStartParams['voicePolicy']>;
    };
    let voicePolicy: VoiceAgentStartParams['voicePolicy'];

    const startArgsBase = buildVoiceAgentStartArgsBase({
        agentSource,
        launchProfileId: personaTarget ? normalizeNonEmptyString(
            readVoiceSessionOwnerMetadataFromState(storage.getState(), personaTarget)?.profileId,
        ) : null,
        verbosity,
        permissionIntent,
        idleTtlSeconds,
        bootstrap,
    });
    const buildStartTranscript = (nextBackend: 'daemon') => resolveTranscriptConfig(nextBackend);
    const persistCurrentRunMetadata = async (
        runId: string,
        resumeHandle: VoiceAgentStartParams['resumeHandle'],
    ) => {
        if (!runMetadataSessionId || !resolvedBackendTarget) return;
        const next = buildVoiceAgentRunMetadataV1({
            runId,
            backendTarget: resolvedBackendTarget,
            resumeHandle: resumeHandle ?? null,
            updatedAtMs: Date.now(),
            welcomedEpoch: persistedRunMeta?.welcomedEpoch,
            previous: persistedRunMeta,
        });
        if (next === persistedRunMeta) return;
        await persistVoiceAgentRunMetadata(runMetadataSessionId, {
            accountLifetime, runId, backendTarget: resolvedBackendTarget, resumeHandle,
        });
        persistedRunMeta = next;
    };

    const started = await (async () => {
        const ensureExistingGlobalDaemonRunHasPersistentTranscript = async () => {
            if (!requiresPersistentHiddenVoiceTranscript() || !existingRunId) return;
            const existingRunGet = await sessionExecutionRunGet(rpcSessionId, {
                runId: existingRunId,
                includeStructured: false,
            }, runOptions).catch(() => null);
            throwIfVoiceCarrierEncryptionUnavailable(existingRunGet);
            if (existingRunGet && 'run' in existingRunGet && hasPersistentTranscript(existingRunGet.run)) {
                retainedRunState = existingRunGet.run;
                return;
            }
            await sessionExecutionRunStop(rpcSessionId, { runId: existingRunId }, runOptions).catch(() => {});
            await clearVoiceAgentRunMetadata(runMetadataSessionId, accountLifetime).catch(() => {});
            persistedRunMeta = null;
            existingRunId = null;
            startResumeHandle = null;
        };

        const reconcileExistingDaemonRuns = async () => {
            if (backend !== 'daemon' || !runMetadataSessionId || !resolvedBackendTarget) return;
            const listed = await sessionExecutionRunList(rpcSessionId, {}, runOptions);
            throwIfVoiceCarrierEncryptionUnavailable(listed);
            if (!('runs' in listed)) return;

            const matchingRuns = listed.runs
                .filter((run) =>
                    run.intent === 'voice_agent'
                    && run.status === 'running'
                    && doesRunMatchResolvedBackendTarget(run),
                )
                .sort((left, right) => {
                    if (right.startedAtMs !== left.startedAtMs) return right.startedAtMs - left.startedAtMs;
                    return left.runId.localeCompare(right.runId);
                });
            if (matchingRuns.length === 0) return;

            const adoptedRun = matchingRuns[0]!;
            let adoptedRunState = retainedRunState?.runId === adoptedRun.runId && retainedRunState.status === 'running'
                ? retainedRunState
                : null;
            if (!adoptedRunState) {
                const adoptedRunGet = await sessionExecutionRunGet(rpcSessionId, {
                    runId: adoptedRun.runId,
                    includeStructured: false,
                }, runOptions);
                throwIfVoiceCarrierEncryptionUnavailable(adoptedRunGet);
                adoptedRunState = 'run' in adoptedRunGet ? adoptedRunGet.run : null;
            }
            if (requiresPersistentHiddenVoiceTranscript() && !hasPersistentTranscript(adoptedRunState)) {
                for (const matchingRun of matchingRuns) {
                    await sessionExecutionRunStop(rpcSessionId, { runId: matchingRun.runId }, runOptions).catch(() => {});
                }
                await clearVoiceAgentRunMetadata(runMetadataSessionId, accountLifetime).catch(() => {});
                persistedRunMeta = null;
                existingRunId = null;
                startResumeHandle = null;
                return;
            }
            if (
                configuredTranscriptPersistenceMode === 'persistent'
                && resumabilityMode === 'provider_resume'
                && !runtimePublicationSupportsTranscriptSource()
            ) {
                for (const matchingRun of matchingRuns) {
                    await sessionExecutionRunStop(rpcSessionId, { runId: matchingRun.runId }, runOptions).catch(() => {});
                }
                await clearVoiceAgentRunMetadata(runMetadataSessionId, accountLifetime).catch(() => {});
                persistedRunMeta = null;
                existingRunId = null;
                startResumeHandle = null;
                return;
            }
            existingRunId = adoptedRun.runId;
            retainedRunState = adoptedRunState ?? adoptedRun;
            const adoptedResumeHandle = adoptedRunState?.resumeHandle ?? adoptedRun.resumeHandle ?? null;
            startResumeHandle = shouldUseProviderResume() ? adoptedResumeHandle : null;
            await persistCurrentRunMetadata(adoptedRun.runId, adoptedResumeHandle);

            const duplicateRuns = matchingRuns.slice(1);
            for (const duplicateRun of duplicateRuns) {
                await sessionExecutionRunStop(rpcSessionId, { runId: duplicateRun.runId }, runOptions).catch(() => {});
            }
        };

        const buildStartParams = (overrides?: Partial<Pick<VoiceAgentStartParams, 'existingRunId' | 'resumeWhenInactive' | 'resumeHandle'>>) =>
            ({
                sessionId: rpcSessionId,
                ...startArgsBase,
                voicePolicy,
                initialContext: effectiveInitialContext,
                ...(backend === 'daemon' ? { replay: resolveReplaySeedRequest() } : {}),
                ...(resolvedAgentId ? { agentId: resolvedAgentId } : {}),
                ...(resolvedBackendTarget ? { backendTarget: readBackendTargetRefV2(resolvedBackendTarget) } : {}),
                chatModelId,
                commitModelId,
                ...(chatModelSelection ? { chatModelSelection } : {}),
                ...(commitModelSelection ? { commitModelSelection } : {}),
                ...(chatTeamCredentialModel ? { chatTeamCredentialModel } : {}),
                ...(commitTeamCredentialModel ? { commitTeamCredentialModel } : {}),
                ...(connectedServices ? { connectedServices } : {}),
                ...(agentCfg.sessionConfigOptionOverrides
                    ? { sessionConfigOptionOverrides: agentCfg.sessionConfigOptionOverrides }
                    : {}),
                ...(providerChat
                    ? {
                        chatModelSelection: providerChat.chat,
                        commitModelSelection: providerChat.commit,
                    }
                    : {}),
                ...(buildStartTranscript(backend) ? { transcript: buildStartTranscript(backend) } : {}),
                ...(backend === 'daemon'
                    ? {
                        commitIsolation: agentCfg?.commitIsolation === true,
                        existingRunId,
                        resumeWhenInactive: shouldUseProviderResume(),
                        resumeHandle: startResumeHandle,
                        retentionPolicy,
                    }
                    : {}),
                ...(overrides ?? {}),
            }) satisfies VoiceAgentStartParams;

        const startOnce = async (overrides?: Partial<Pick<VoiceAgentStartParams, 'existingRunId' | 'resumeWhenInactive' | 'resumeHandle'>>) => {
            const requestedRunId = overrides?.existingRunId === null ? null : overrides?.existingRunId ?? existingRunId;
            const retainedPolicy = requestedRunId && retainedRunState?.runId === requestedRunId
                ? retainedRunState.voicePolicy
                : undefined;
            voicePolicy = retainedPolicy ?? await resolveFreshVoicePolicy();
            assertWelcomeInputsCurrent();
            try {
                return await client.start(buildStartParams(overrides));
            } catch (error) {
                await refreshRefusedAgent(readRpcErrorCode(error));
                throw error;
            }
        };

        const startDaemonForCurrentSession = async () => {
            try {
                return await startOnce();
            } catch (error) {
                const err: any = error;
                const canRetryFreshStart = backend === 'daemon' && Boolean(existingRunId);
                const isNotFound = typeof err?.rpcErrorCode === 'string' && err.rpcErrorCode === 'execution_run_not_found';
                const isNotAllowed = typeof err?.rpcErrorCode === 'string' && err.rpcErrorCode === 'execution_run_not_allowed';

                if (canRetryFreshStart && isNotFound) {
                    if (shouldUseProviderResume()) {
                        if (!startResumeHandle && !fallbackToReplay) throw error;
                        return await startOnce({ existingRunId: null, resumeWhenInactive: true, resumeHandle: startResumeHandle });
                    }
                    return await startOnce({ existingRunId: null, resumeWhenInactive: false, resumeHandle: null });
                }
                if (canRetryFreshStart && isNotAllowed && shouldUseProviderResume() && startResumeHandle) {
                    return await startOnce({ existingRunId: null, resumeWhenInactive: true, resumeHandle: startResumeHandle });
                }
                if (canRetryFreshStart && isNotAllowed) {
                    return await startOnce({ existingRunId: null, resumeWhenInactive: false, resumeHandle: null });
                }
                throw error;
            }
        };

        let attemptedGlobalMachineRecovery = false;
        try {
            await ensureExistingGlobalDaemonRunHasPersistentTranscript();
            if (!carrierPreparation?.newlyCreated) await reconcileExistingDaemonRuns();
            return await startDaemonForCurrentSession();
        } catch (initialError) {
            let error = initialError;
            const code = readRpcErrorCode(error);
            if (code === 'RPC_METHOD_NOT_AVAILABLE' || code === 'execution_run_not_found') {
                try {
                    await ensureVoiceConversationRuntime({ sessionId: rpcSessionId, accountLifetime, signal, forceResume: true });
                    await ensureExistingGlobalDaemonRunHasPersistentTranscript();
                    await reconcileExistingDaemonRuns();
                    return await startDaemonForCurrentSession();
                } catch (recoveryError) {
                    error = recoveryError;
                }
            }
            if (
                !attemptedGlobalMachineRecovery
                && backend === 'daemon'
                && isGlobalVoiceAgent
                && sessionId === VOICE_AGENT_GLOBAL_SESSION_ID
                && shouldFallbackFromDaemon(error)
            ) {
                attemptedGlobalMachineRecovery = true;
                const recoveryDecision = await recoverUnavailableGlobalVoiceAutoMachine();
                if (recoveryDecision.kind === 'retry' || recoveryDecision.kind === 'switch') {
                    applyRecoveredGlobalVoiceMachineDecision(recoveryDecision);
                    daemonConversationSessionId = await ensureVoiceConversationSessionId(signal);
                    await refreshStartState('daemon', daemonConversationSessionId ?? sessionId);
                    assertAccountCurrent();
                    await ensureExistingGlobalDaemonRunHasPersistentTranscript();
                    await reconcileExistingDaemonRuns();
                    return await startDaemonForCurrentSession();
                }
            }
            throw error;
        }
    })();

    ensureInstallablesForCurrentStartState();

    if (runMetadataSessionId && resolvedBackendTarget) {
        let resumeHandle = started.voiceReady?.resumeHandle ?? null;
        if (!started.voiceReady) {
            // Adoption and older hosts can return an identity-only receipt.
            const retainedStartedRun = retainedRunState as ExecutionRunPublicState | null;
            const getRes = retainedStartedRun?.runId === started.voiceAgentId && retainedStartedRun.status === 'running'
                ? { run: retainedStartedRun }
                : await sessionExecutionRunGet(rpcSessionId, { runId: started.voiceAgentId, includeStructured: false }, runOptions).catch(() => null);
            throwIfVoiceCarrierEncryptionUnavailable(getRes);
            if (getRes && 'run' in getRes) {
                retainedRunState = getRes.run;
                resumeHandle = retainedRunState.resumeHandle ?? null;
                if (retainedRunState.runId === started.voiceAgentId && retainedRunState.status === 'failed') {
                    const failure = retainedRunState.error;
                    await refreshRefusedAgent(failure?.code);
                    throw Object.assign(createRpcCallError({
                        error: failure?.message ?? 'Execution Run startup failed',
                        errorCode: failure?.code ?? 'execution_run_failed',
                        failureCause: failure?.failureCause,
                    }), {
                        providerError: failure?.providerError,
                        runtimeIssueV1: failure?.runtimeIssueV1,
                        uxDiagnostic: failure?.uxDiagnostic,
                    });
                }
            }
        }
        try {
            await persistCurrentRunMetadata(started.voiceAgentId, resumeHandle);
        } catch {
            // best-effort; persistence should not block voice usage
        }
    }

    try {
        assertWelcomeInputsCurrent();
    } catch (error) {
        // Preparation may already be cancelled while its acknowledged run
        // still needs retirement. The coalesced Stop owns that cleanup's
        // cancellation; standalone callers retain their live caller signal.
        const cleanupSignal = getCleanupSignal?.() ?? (signal?.aborted ? undefined : signal);
        await client.stop({ sessionId: rpcSessionId, voiceAgentId: started.voiceAgentId,
            signal: cleanupSignal }).catch(() => {});
        throw error;
    }

    if (started.voiceAgentId === existingRunId && retainedRunState?.runId !== started.voiceAgentId) {
        // Do not present fresh preferences as the retained daemon's policy.
        // Leave that Run intact so a later initialization can retry the read.
        throw Object.assign(new Error('The retained Voice policy is unavailable; retry the connection'), {
            code: 'VOICE_AGENT_POLICY_UNAVAILABLE' as const,
        });
    }

    if (deferredTargetSessionContext) {
        setDeferredTargetSessionContext(sessionId, deferredTargetSessionContext);
    }

    const machineSwitch = readVoiceAgentMachineSwitch(sessionId);
    if (machineSwitch && daemonConversationSessionId) {
        const leftBehind = machineSwitch.replaySourceConversationSessionId !== null && resolveReplaySeedRequest() === null;
        appendVoiceConversationNoteText({
            conversationSessionId: daemonConversationSessionId,
            text: t(leftBehind ? 'voiceMoments.startedFreshOn' : 'voiceMoments.continuedOn', { device: machineSwitch.machineName }),
        });
    }
    clearVoiceAgentMachineSwitch(sessionId);

    if (started.preparedInstructionsFor) onPreparedInstructionsFor?.(started.preparedInstructionsFor);

    const handle: VoiceAgentHandle = {
        accountLifetime,
        transcriptEpoch,
        signal,
        actionInvocation: started.actionInvocation,
        toolTurnContext: {},
        // A fresh fallback start uses its new admission. Only this exact
        // retained Run can override the current Account preference snapshot.
        voicePolicy: started.voiceReady?.voicePolicy ?? (retainedRunState?.runId === started.voiceAgentId
            ? retainedRunState.voicePolicy ?? voicePolicy
            : voicePolicy),
        voiceImageDestination: started.voiceImageDestination ?? (retainedRunState?.runId === started.voiceAgentId
            ? retainedRunState.voiceImageDestination : undefined),
        metadataSessionId: runMetadataSessionId,
        client,
        voiceAgentId: started.voiceAgentId,
        backend,
        rpcSessionId,
        agentBackendId: backend === 'daemon' ? resolvedAgentId : null,
        ...(resolvedBackendTarget ? { agentBackendTarget: resolvedBackendTarget } : {}),
    };
    const machineId = readVoiceSessionOwnerMetadataFromState(storage.getState(), {
        serverId: accountLifetime.scope.serverId, sessionId: rpcSessionId,
    })?.machineId;
    if (machineId) registerVoiceRunActionReverseHandler(handle, sessionId, machineId);
    return handle;
}
