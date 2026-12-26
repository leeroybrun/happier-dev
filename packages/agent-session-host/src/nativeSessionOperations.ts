import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { createNativeAgentInputRequest, isNativeAgentTurnTerminal, matchesNativeAgentInput, parsePermissionIntentAlias } from '@happier-dev/agents';
import type { AgentStartSessionCallerV1, SessionRollbackRpcParams, SessionRollbackRpcResult, SessionRuntimeIssueV1 } from '@happier-dev/protocol';
import { AgentStartSessionCallerV1Schema } from '@happier-dev/protocol/account/settings/admitAgentStartV1';
import { readActionErrorCodeV1 } from '@happier-dev/protocol/actions/actionErrorClassV1';
import { readSessionGoalControlDiagnosticDetails } from '@happier-dev/protocol/actions/actionExecutionResult';
import { armDeadlineTimer } from '@happier-dev/protocol/common/deadlineTimer';
import type { ManagedSessionHookRequestV1, ManagedSessionHookResultV1 } from '@happier-dev/protocol/sessions/external/hookManagementV1';
import { findCurrentSessionModel, isSessionModeSelectionUnavailable } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import type { SessionRollbackRangeV1 } from '@happier-dev/protocol/sessions/metadata/sessionRollbackRangesV1';
import { readLeadingSlashCommandName } from '@happier-dev/protocol/sessions/slashCommands';
import { SessionGoalControlFailureV1Schema } from '@happier-dev/protocol/sessions/work/state/sessionWorkStateRpc';
import { supportsAgentWorkspaceWriteDenial } from '@happier-dev/protocol/plugins/contributions/agentSessionCapabilities';
import { readSessionRuntimeFailureCause } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import { readNonBlankOpaqueIdentifier } from '@happier-dev/protocol/strings/opaqueIdentifier';
import { UsageRequestAttributionSchema, type UsageRequestAttribution } from '@happier-dev/protocol/usage/usageAnalyticsContracts';
import { PluginError } from '@happier-dev/plugin-sdk';
import {
    assertAgentSessionRealtimeRuntime,
    type AgentRuntime,
    type AgentSessionCatalogControl,
    type AgentSessionConfigurationSnapshot,
    type AgentSessionControlContext,
    type AgentSessionGoalControl,
    type AgentSessionGoalControlContext,
    type AgentSessionGoalMutation,
    type AgentSessionGoalMutationResult,
    type AgentSessionModelsSnapshot,
    type AgentSessionOpenRequest,
    type AgentSessionRuntime,
    type AgentSessionRuntimeContext,
    type AgentSessionRuntimeEvent,
    type AgentSessionUsageLimitRecoveryControl,
    type AgentSessionUsageLimitRecoveryResult,
} from '@happier-dev/plugin-sdk/agents/runtime';

import { resolveAgentSessionRollbackControl } from './agentSessionRollbackControl.js';
import { createAgentSessionTurnInvariant } from './agentSessionTurnInvariant.js';
import { AsyncLock } from './asyncLock.js';
import { createCloudTranscriptObservation } from './cloudTranscriptObservation.js';
import type { NativeAgentSessionPublications } from './nativeAgentSessionPublications.js';
import { createNativeAgentRuntimeEndedError, NATIVE_AGENT_RUNTIME_ENDED_CODE, projectPublicNativeAgentRuntimeEvent } from './nativeRuntimeDiagnostic.js';
import type { AgentSessionCapabilities, NativeAgentSessionCancellation, NativeAgentSessionCompaction, NativeAgentSessionConfiguration } from './nativeSessionCapabilities.js';
import { applyNativeAgentConfigurationUpdate, diagnosticMessage, toHostConfigurationOutcome } from './nativeSessionConfiguration.js';
import {
    copyCausalPermissionAuthorityForNativeRuntime,
    createNativeAgentTurnAdmissionWitness,
    parseNativeStructuredInput,
    resolveNativeInputCorrelation,
    resolveNativeSteerAuthority,
    resolveSingleNativeInputId,
    type NativeAgentNewTurnAdmissionOptions,
    type NativeAgentNewTurnAdmissionWitness,
    type NativeInputCorrelation,
    type NativeTurnAuthority,
} from './nativeSessionInput.js';
import { projectNativeSkillCatalog } from './nativeSkillCatalog.js';
import { projectNativeVendorPluginCatalog } from './nativeVendorPluginCatalog.js';
import type { NativeSessionGoalOptions, NativeSessionOperations, PluginRuntimePromptDeliveryOutcome, SelfStartedTurnLimit, TurnTypedInTerminal, TurnWithoutCause } from './nativeSessionOperationTypes.js';
import type { RuntimeExactProviderInputOutcome } from './providerInputOutcome.js';
import { isForegroundTurnRuntimeTranscriptEvent } from './runtimeTranscriptScope.js';
import { INPUT_STOPPED_BEFORE_READ, STEER_REQUIRES_OWN_TURN } from '@happier-dev/protocol/sessions/messages/pendingDeliveryBlockedReason';
import { createRuntimeTurnFailureAlreadySurfacedError, nativePendingVerifiedPresentOwner, RuntimeInputRejectionError, type RuntimeConfigUpdateOutcomeV1, type RuntimeRollbackBoundaryObservation, type RuntimeSteerCandidate, type RuntimeTurnCompletionOptions, type RuntimeTurnPromptMeta } from './runtimeTurnOperations.js';
import type { SessionControlMetadataProjection } from './sessionControlsMetadata.js';
import { normalizeAvailableCommands, type SlashCommandDetail } from './slashCommands.js';

type NativeRuntimeUsagePort = Readonly<{
    captureRequestAttribution?: (turnId: string) => UsageRequestAttribution | undefined;
    observe(isCurrent: () => boolean, incarnationId: string): (
        event: Extract<AgentSessionRuntimeEvent, { kind: 'usage-observed' }>, attribution?: UsageRequestAttribution,
    ) => void;
}>;

export type NativeSessionOperationsHost = Readonly<{
    takeAdoptedTurnId?: Parameters<typeof createAgentSessionTurnInvariant>[0]['takeAdoptedTurnId'];
    logger: Readonly<{
        debug(message: string, ...args: unknown[]): void;
        warn(message: string, ...args: unknown[]): void;
        infoFile(message: string, ...args: unknown[]): void;
    }>;
    classifyRuntimeIssue(input: Readonly<{
        diagnostic: Extract<AgentSessionRuntimeEvent, { kind: 'turn-failed' }>['diagnostic'];
        emittedAtMs: number;
    }>): SessionRuntimeIssueV1;
    projectPublicAuthClassification?: Parameters<typeof projectPublicNativeAgentRuntimeEvent>[1];
    classifyNativeAgentSessionEffectBoundaryError?: (
        error: unknown,
    ) => 'authority_unavailable_before_effect' | 'outcome_unknown_after_dispatch' | null;
    isStaleTeamEndpointAdmissionRefusal?: (error: unknown) => boolean;
    bindManagedSessionHooks?(input: Readonly<{
        sessionId: string;
        operations: NonNullable<AgentSessionRuntime['managedSessionHooks']>;
    }>): (request: ManagedSessionHookRequestV1, options?: Readonly<{ signal?: AbortSignal }>) => Promise<ManagedSessionHookResultV1>;
}>;

export type NativeAgentSessionDirectFacets = Readonly<{
    createCloudTranscriptProjection?: () => Omit<Parameters<typeof createCloudTranscriptObservation>[0],
        'lifetime' | 'readCloudTranscript' | 'observeTerminalTurn'>;
    readAppliedTeamCredentialModel?: () => import('@happier-dev/protocol').TeamCredentialProviderModelSelectionV1 | null | undefined;
    openedWithoutConnectedServices?: () => boolean;
    providerBinding?: AgentSessionOpenRequest['providerBinding'];
    projectModelId?: (modelId: AgentSessionModelsSnapshot['currentModelId']) => AgentSessionModelsSnapshot['currentModelId'];
    getWorkspaceWrites?: () => 'allow' | 'deny' | undefined;
    goals?: AgentSessionGoalControl;
    goalTurnAuthority?: Readonly<{
        readSetter: () => string | undefined;
        beginWrite: (setter?: NativeSessionGoalOptions['setter']) => () => void;
    }>;
    prepareNativeGoalOwner?: (signal: AbortSignal) => Promise<void>;
    catalog?: AgentSessionCatalogControl;
    usageLimitRecovery?: AgentSessionUsageLimitRecoveryControl;
    context: AgentSessionRuntimeContext;
    cwd: string;
    connectedAccounts: NonNullable<AgentSessionOpenRequest['connectedAccounts']>;
    launchEnvironment?: AgentSessionOpenRequest['launchEnvironment'];
    capabilities: AgentSessionCapabilities;
    rollback?: ReturnType<typeof resolveAgentSessionRollbackControl>;
    cancellation: NativeAgentSessionCancellation;
    configuration: NativeAgentSessionConfiguration;
    compaction: NativeAgentSessionCompaction;
    /** Host observer of every native session id the runtime reports. */
    observeProviderSessionId?: (providerSessionId: string, nativeSessionLogPath: string | null, replacesProviderSessionId?: string) => void;
    observeProviderSessionIdOnStartup?: boolean;
}>;

export type NativeAgentSessionInteractionLifecycle = Readonly<{
    onTurnTerminal(
        event: Extract<
            AgentSessionRuntimeEvent,
            { kind: 'turn-complete' | 'turn-failed' | 'turn-cancelled' }
        >,
        admissionWitness:
            NativeAgentNewTurnAdmissionWitness | null,
    ): void | Promise<void>;
    /** Whose limits a turn has that nobody typed; null when that can't be told. Again when a message sent meanwhile was refused. */
    onSelfStartedTurn?(turnId: string, limit: ReturnType<SelfStartedTurnLimit>): void;
    subscribeCommittedUserMessageSeq?(
        listener: (observation: Readonly<{ localId: string; seq: number }>) => void,
    ): () => void;
    subscribePendingProviderInputRetirement?(listener: (localId: string) => void): () => void;
    getCommittedUserMessageSeq?(localId: string): number | null;
    getLastObservedMessageSeq?(): number;
    publishControlsMetadata?(projection: SessionControlMetadataProjection): Promise<void>;
    publishAvailableCommands?(commands: SlashCommandDetail[]): void;
    /** Records the ranges a rollback removed, through the daemon when this runner can't write owner metadata. */
    publishRollbackRanges?(ranges: readonly SessionRollbackRangeV1[]): Promise<void | 'kept' | 'not_kept'>;
    onRollbackBoundary?(input: RuntimeRollbackBoundaryObservation): void | Promise<void>;
    onRollbackApplied?(input: Readonly<{
        turnId: string;
        restoredToTurnId: string;
        observedAtMs: number;
        agentTurnId?: string;
        agentRollbackOrdinal?: number;
    }>): void | Promise<void>;
}>;

type NativeAgentSessionDirectHostControls = Readonly<{
    readAppliedTeamCredentialModel?: () => import('@happier-dev/protocol').TeamCredentialProviderModelSelectionV1 | null | undefined;
    openedWithoutConnectedServices?: () => boolean;
    rollbackConversation?: (request: SessionRollbackRpcParams) => Promise<SessionRollbackRpcResult>;
    refreshGoal?: () => Promise<unknown>;
    setGoal?: (
        objective: string | undefined,
        options?: NativeSessionGoalOptions,
    ) => Promise<unknown>;
    clearGoal?: (options?: Pick<NativeSessionGoalOptions, 'onWaitsForTurn'>) => Promise<unknown>;
    listVendorPlugins?: () => Promise<unknown>;
    listSkills?: () => Promise<unknown>;
    checkUsageLimitRecoveryNow?: (request: Readonly<{
        sessionId: string;
        agentId?: string;
        resumePromptMode?: 'standard' | 'off' | 'custom';
    }>) => Promise<unknown>;
    consumeUsageLimitResetCredit?: (request: Readonly<{
        sessionId: string;
        agentId?: string;
        issueFingerprint?: string;
        resumePromptMode?: 'standard' | 'off' | 'custom';
    }>) => Promise<unknown>;
}>;

export function createNativeAgentSessionControlContext(params: Readonly<{
    context: AgentSessionRuntimeContext;
    cwd: string;
    activity: 'active' | 'inactive';
    connectedAccounts: NonNullable<AgentSessionOpenRequest['connectedAccounts']>;
    providerSessionId?: string;
    launchEnvironment?: AgentSessionOpenRequest['launchEnvironment'];
}>): AgentSessionControlContext {
    return Object.freeze({
        plugin: params.context.plugin,
        contribution: params.context.contribution,
        surface: params.context.surface,
        invokedAtMs: params.context.invokedAtMs,
        signal: params.context.signal,
        services: params.context.services,
        ui: params.context.ui,
        agent: params.context.agent,
        protocols: params.context.protocols,
        session: Object.freeze({
            id: params.context.session.id,
            cwd: params.cwd,
            activity: params.activity,
            ...(params.launchEnvironment ? { launchEnvironment: params.launchEnvironment } : {}),
            // Controls reach the Session's native store only as its own launch identity
            // (a separated member UID); the daemon UID cannot read that home.
            ...(params.context.session.services.nativeLaunch
                ? { nativeLaunch: params.context.session.services.nativeLaunch } : {}),
            ...(params.context.session.services.nativeHome
                ? { nativeHome: params.context.session.services.nativeHome } : {}),
            ...(params.providerSessionId ? { providerSessionId: params.providerSessionId } : {}),
            connectedAccounts: Object.freeze([...params.connectedAccounts]),
        }),
    });
}

export function projectNativeUsageLimitRecoveryResult(result: AgentSessionUsageLimitRecoveryResult) {
  if (result.status !== 'unsupported' && result.status !== 'unavailable' && result.status !== 'rejected') {
    // A settled result can carry a fact beside its status, such as a reset that spent nothing.
    return result.diagnostic ? { ...result, diagnostics: { diagnosticCode: result.diagnostic.code } } : result;
  }
  return Object.freeze({
    ok: false as const,
    errorCode: result.diagnostic.code,
    error: result.diagnostic.message ?? result.diagnostic.code,
  });
}

function directControlFailureResult(
    result: Readonly<{ status: string; diagnostic?: Readonly<{ code: string; message?: string; details?: unknown }>; goalControlFailure?: unknown }>,
) {
    const errorCode = result.diagnostic?.code ?? `agent_session_control_${result.status}`;
    const failure = SessionGoalControlFailureV1Schema.safeParse(result.goalControlFailure);
    const details = readSessionGoalControlDiagnosticDetails(result.diagnostic?.details);
    return Object.freeze({
        ok: false,
        errorCode,
        error: result.diagnostic?.message ?? errorCode,
        ...(details ? { details } : {}),
        ...(failure.success ? { goalControlFailure: failure.data } : {}),
    });
}

export function isNativeAgentSessionModeUnavailable(
    configuration: AgentSessionConfigurationSnapshot | undefined,
    publications: NativeAgentSessionPublications | undefined,
): boolean {
    const modeId = configuration?.mode.value;
    if (!modeId || !publications) return false;
    const snapshot = publications.modesSource.read();
    return isSessionModeSelectionUnavailable(modeId, {
        availableModes: snapshot.modes, currentModeId: snapshot.currentModeId,
    });
}

export type NativeAgentToolExecutionLifecycleObserver = Readonly<{
    capability: NonNullable<AgentRuntime['toolExecution']>['capability'];
    observeAfter(request: Readonly<{
        turnId: string;
        callId: string;
        name: string;
        input: Extract<AgentSessionRuntimeEvent, { kind: 'tool-call' }>['input'];
        outcome: Readonly<
            | { status: 'succeeded'; result: Extract<AgentSessionRuntimeEvent, { kind: 'tool-result' }>['output'] }
            | { status: 'failed'; code: string }
        >;
        timestampMs: number;
    }>): void | Promise<void>;
}>;

export function createNativeAgentSessionOperations(params: Readonly<{
    host: NativeSessionOperationsHost;
    session: AgentSessionRuntime;
    expectedSessionId: string;
    disposeRuntimeScope?: () => void | Promise<void>;
    expectedProviderSessionId?: string;
    usagePublisher?: NativeRuntimeUsagePort;
    initialConfiguration?: AgentSessionConfigurationSnapshot;
    abortSessionScope?: () => void;
    directFacets?: NativeAgentSessionDirectFacets;
    conversation?: Readonly<{
        signal: AbortSignal;
        delivery: AgentSessionCapabilities['delivery'];
        cancellation: NativeAgentSessionCancellation;
    }>;
    publications?: NativeAgentSessionPublications;
    initialRollbackTurns?: readonly Readonly<{
        turnId: string;
        userMessageSeq: number | null;
        providerCheckpoint?: Extract<AgentSessionRuntimeEvent, { kind: 'turn-rollback-boundary' }>['providerCheckpoint'];
        rollbackEligible?: boolean;
    }>[];
    interactionLifecycle?: NativeAgentSessionInteractionLifecycle;
    sanitizeDisposeError?: (error: unknown) => unknown;
    authorizeNewTurn?: (
        witness: NativeAgentNewTurnAdmissionWitness,
        options: NativeAgentNewTurnAdmissionOptions,
    ) => Promise<Readonly<{ status: 'admitted' }>>;
    bindActiveTurnAdmissionWitnessReader?: (
        reader: () => NativeAgentNewTurnAdmissionWitness | null,
    ) => void;
    toolExecutionLifecycle?: NativeAgentToolExecutionLifecycleObserver;
    runtimeIncarnationId?: string;
}>): Readonly<{ operations: NativeSessionOperations; activeControlUnavailable: () => boolean }> {
    const {
        host, session, expectedSessionId, disposeRuntimeScope, expectedProviderSessionId, usagePublisher,
        initialConfiguration, abortSessionScope, directFacets, conversation, publications, initialRollbackTurns = [],
        interactionLifecycle, sanitizeDisposeError, authorizeNewTurn, bindActiveTurnAdmissionWitnessReader,
        toolExecutionLifecycle, runtimeIncarnationId = randomUUID(),
    } = params;
    const controls = directFacets ? {
        signal: directFacets.context.signal,
        delivery: directFacets.capabilities.delivery,
        cancellation: directFacets.cancellation,
    } : conversation;
    if (!controls) {
        throw new PluginError({
            code: 'agent_session_capabilities_missing',
            message: 'Native Agent session operations require declared session capabilities',
        });
    }
    let disposeStarted = false;
    let disposePromise: Promise<void> | null = null;
    let disposeRuntimeScopePromise: Promise<void> | null = null;
    const observeUsage = usagePublisher && usagePublisher.observe(() => !disposeStarted, runtimeIncarnationId);
    const invariant = createAgentSessionTurnInvariant<Readonly<{
        witness: NativeAgentNewTurnAdmissionWitness;
        authorityInputId: string;
    }>>({
        sessionId: expectedSessionId,
        // A respawned runner's adopted Agent finishes the previous runner's turn.
        takeAdoptedTurnId: host.takeAdoptedTurnId,
        ...(expectedProviderSessionId ? { expectedProviderSessionId } : {}),
        ...(session.runtimeCapabilities?.providerContinuations?.supported === true ? {
            providerContinuations: {
                captureToolContext: (turnId: string) => {
                    const witness = readActiveTurnAdmissionWitness();
                    const authority = readCurrentTurnAuthorityInput();
                    return witness?.turnId === turnId && authority
                        ? { witness, authorityInputId: authority.inputId } : null;
                },
            },
        } : {}),
    });
    const declaredSteer = controls.delivery.includes('steer');
    const rollbackControl = directFacets && (directFacets.rollback ?? resolveAgentSessionRollbackControl(
        session.conversationRollback, directFacets.capabilities.conversationRollback,
    ));
    const runtimeSteerSupport = declaredSteer ? session.inFlightSteerSupported : undefined;
    const readRuntimeSteerSupport = () => runtimeSteerSupport === true && !activeControlUnavailable();
    const isRuntimeSteerAvailable = () => readRuntimeSteerSupport() && invariant.read().activeTurnId !== null;
    const publishRuntimeSteerStatus = (observedAt: number | 'open') => {
        if (runtimeSteerSupport === undefined) return;
        publications?.publishRuntimeSteerStatus(readRuntimeSteerSupport(), isRuntimeSteerAvailable(), observedAt);
    };
    let lastProviderSessionEvent: Extract<AgentSessionRuntimeEvent, { kind: 'provider-session-id' }> | null = null;
    let deliveryOutcomeHandler: ((outcome: PluginRuntimePromptDeliveryOutcome) => void) | null = null;
    let providerNativeCommandNames = new Set<string>();
    const inputCorrelations = new Map<string, NativeInputCorrelation>();
    const acceptedInputIds = new Set<string>();
    const rejectedInputIds = new Set<string>();
    const uncertainInputIds = new Set<string>();
    const pendingToolExecutions = new Map<string, Readonly<{
        turnId: string;
        callId: string;
        name: string;
        input: Extract<AgentSessionRuntimeEvent, { kind: 'tool-call' }>['input'];
    }>>();
    const toolExecutionKey = (turnId: string, callId: string): string =>
        `${turnId.length}:${turnId}${callId}`;
    let activeTurnAuthority: NativeTurnAuthority | null = null;
    /** Kept apart: a message sent meanwhile already holds the authority of its own later turn. */
    let continuationTurnAuthority: NativeTurnAuthority | null = null;
    let limitSelfStartedTurn: SelfStartedTurnLimit | null = null;
    let typedInTerminal: TurnTypedInTerminal | undefined;
    let turnWithoutCause: TurnWithoutCause | undefined;
    let selfStartedTurn: Readonly<{ turnId: string; limit: ReturnType<SelfStartedTurnLimit>; own?: true }> | null = null;
    /** The daemon holds one admission. This one is of a turn that began by itself, or of a message that waited for its end. */
    let laterAdmission: Readonly<{ turnId: string; abort: AbortController }> | null = null;
    /** A turn typed in the terminal, or without a known cause, takes the Session's own Git name, and a message that waited for its end brings its name again. */
    const admitLater = (admitted: NativeAgentNewTurnAdmissionWitness | undefined): void => {
        laterAdmission?.abort.abort();
        if (!authorizeNewTurn || !admitted || disposeStarted) return;
        laterAdmission = { turnId: admitted.turnId, abort: new AbortController() };
        const { signal } = laterAdmission.abort;
        void authorizeNewTurn(admitted, Object.freeze({ signal, ...(selfStartedTurn?.own ? {} : { keepsGitName: true as const }) })).catch((error: unknown) => {
            if (!signal.aborted) host.logger.warn('[NativeAgentSession] A turn without a new message was not admitted',
                { code: readActionErrorCodeV1(error) ?? 'action_failed' });
        });
    };
    /** Only a turn that no message, Voice conversation or known work started. */
    const isUnclaimedTurn = (turnId: string): boolean => turnId === invariant.read().activeTurnId
        && selfStartedTurn?.turnId !== turnId && activeTurnAuthority?.admitted.turnId !== turnId
        && rollbackTurns.some(turn => turn.turnId === turnId && turn.localId === undefined);
    const claimOwnTurn = (turnId: string, { person, ...startsWith }: ReturnType<TurnTypedInTerminal>): void => {
        selfStartedTurn = { turnId, limit: { person }, own: true };
        continuationTurnAuthority = { admitted: Object.freeze({
            inputId: `own-turn:${turnId}`,
            sourceInputId: null,
            turnId,
            userMessageSeq: null,
            userMessageSeqs: Object.freeze([]),
            ...(person ? { actionRequestAttributionV1: person } : {}),
            ...startsWith,
        }) };
        admitLater(continuationTurnAuthority.admitted);
    };
    let nativeRealtimeInput: Readonly<{
        admission: NonNullable<NativeAgentNewTurnAdmissionWitness['nativeRealtimeAdmission']>;
        agentStartCaller: AgentStartSessionCallerV1;
        signal: AbortSignal;
        dispose(): void;
    }> | null = null;
    // Diagnostic timing only; custody and event admission remain with the invariant.
    let firstAssistantTextTiming: Readonly<{ turnId: string; localId: string; startedAt: number }> | null = null;
    let nativeTurnOrdinal = 0;
    let runtimeEndedIssue: SessionRuntimeIssueV1 | null = null;
    let configuration = initialConfiguration;
    let providerBinding = directFacets?.providerBinding;
    const projectModelSnapshot = (snapshot: AgentSessionModelsSnapshot): AgentSessionModelsSnapshot => {
        const projected = directFacets?.projectModelId
            ? { ...snapshot, currentModelId: directFacets.projectModelId(snapshot.currentModelId) }
            : snapshot;
        const model = providerBinding?.model;
        const currentModelId = projected.currentModelId;
        const contextWindowTokens = model?.contextWindowTokens;
        if (providerBinding?.source?.kind !== 'team_resource' || !model
            || snapshot.currentModelId !== model.id || !currentModelId || contextWindowTokens === undefined) {
            return projected;
        }

        // Team bindings open inside this runtime, outside the host's Provider handoff.
        // Carry the admitted window as a current-model fact even when native discovery is withheld.
        const models = projected.models?.slice() ?? [];
        const index = models.findIndex(candidate => candidate.id === currentModelId);
        if (index === -1) {
            models.push({ id: currentModelId, name: model.name, contextWindowTokens });
        } else {
            models[index] = { ...models[index]!, contextWindowTokens };
        }
        return { ...projected, models, ...(projected.models === null ? { observedAt: 0 } : {}) };
    };
    const rollbackTurns: Array<Readonly<{
        turnId: string;
        requestAttribution?: UsageRequestAttribution;
        localId?: string;
        userMessageSeq: number | null;
        providerCheckpoint?: Extract<
            AgentSessionRuntimeEvent,
            { kind: 'turn-rollback-boundary' }
        >['providerCheckpoint'];
        rollbackBoundaryEvent?: Extract<
            AgentSessionRuntimeEvent,
            { kind: 'turn-rollback-boundary' }
        >;
        didPublishRollbackBoundary?: boolean;
        didPublishTerminal?: boolean;
        rollbackEligible?: boolean;
    }>> = initialRollbackTurns.map((turn) => Object.freeze({ ...turn, requestAttribution: undefined }));
    const pendingRollbackJoinByLocalId = new Map<string, Readonly<{ turnId: string }>>();
    const readActiveTurnAuthority = (): NativeTurnAuthority | null => {
        const turnId = invariant.read().activeTurnId ?? readPendingNewTurnId();
        const record = continuationTurnAuthority?.admitted.turnId === turnId ? continuationTurnAuthority : activeTurnAuthority;
        if (!record || record.admitted.turnId !== turnId
            || rejectedInputIds.has(record.admitted.inputId)
            || uncertainInputIds.has(record.admitted.inputId)
            || record.admitted.signal?.aborted) return null;
        return record;
    };
    const resolveActiveSteerAuthority = (message: RuntimeSteerCandidate) => {
        const active = readActiveTurnAuthority();
        return resolveNativeSteerAuthority(active?.admitted ?? null, { ...message, inputId: message.localId ?? '' },
            active?.admittedAuthorityInputId);
    };
    const readCurrentTurnAuthorityInput = (): Readonly<{ turnId: string; inputId: string }> | null => {
        const record = readActiveTurnAuthority();
        return record ? {
            turnId: record.admitted.turnId,
            inputId: record.source?.authorityInputId ?? record.admittedAuthorityInputId ?? record.admitted.inputId,
        } : null;
    };
    const readActiveTurnAdmissionWitness = (): NativeAgentNewTurnAdmissionWitness | null => {
        const record = readActiveTurnAuthority();
        if (!record) return null;
        const { admitted, source } = record;
        if (!source) return admitted;
        const { discussionAddressing: _discussionAddressing, ...turn } = admitted;
        return Object.freeze({
            ...turn,
            sourceInputId: source.inputId,
            ...(source.discussionAddressing ? { discussionAddressing: source.discussionAddressing } : {}),
            ...(source.actionRequestAttributionV1 ? { actionRequestAttributionV1: source.actionRequestAttributionV1 } : {}),
            ...(source.causalPermissionAuthority ? { causalPermissionAuthority: source.causalPermissionAuthority } : {}),
        });
    };
    bindActiveTurnAdmissionWitnessReader?.(readActiveTurnAdmissionWitness);
    const prepareInputCorrelation = (inputId: string): void => {
        // Definitive refusal ends this provider attempt. The durable Pending
        // owner may retry the same user input; uncertain custody stays fenced.
        if (rejectedInputIds.has(inputId) && !uncertainInputIds.has(inputId)) {
            inputCorrelations.delete(inputId);
            rejectedInputIds.delete(inputId);
            pendingRollbackJoinByLocalId.delete(inputId);
        }
        if (inputCorrelations.has(inputId)) {
            throw new Error('Native Agent runtime delivery cannot reuse an in-flight Queue localId');
        }
    };
    const listeners = new Set<(event: AgentSessionRuntimeEvent) => void>();
    let pendingEventPublication: Promise<void> | null = null;
    type NativeTurnTerminalEvent = Extract<
        AgentSessionRuntimeEvent,
        { kind: 'turn-complete' | 'turn-cancelled' | 'turn-failed' }
    >;
    type NativeTurnCancelReason = Parameters<NonNullable<AgentSessionRuntime['cancel']>>[0]['reason'];
    type NativeTurnCompletion = {
        readonly observedTurnIds: Set<string>;
        dispatchedInput: { inputId: string; turnId: string; admitted: boolean } | null;
        settled: boolean;
        error: Error | null;
        cancelRequested?: true | { turnId: string; reason: NativeTurnCancelReason };
        readonly waiters: Set<{
            resolve: () => void;
            reject: (error: Error) => void;
            cancelDeadline: (() => void) | null;
        }>;
    };
    let turnCompletion: NativeTurnCompletion | null = null;
    // New prompts and turn-neutral native controls share this dispatch boundary.
    // A Goal queued during a turn must not race the next input out of Queue.
    const inputDispatch = new AsyncLock();
    type WaitingGoal = {
        /** null clears the Goal. */
        readonly mutation: AgentSessionGoalMutation | null;
        readonly setter?: NativeSessionGoalOptions['setter'];
        ended?: 'replaced' | 'turn-stopped';
    };
    // Goals accepted during a turn, applied when it ends.
    const waitingGoals = new Set<WaitingGoal>();
    const stopWaitingGoals = (): void => {
        for (const goal of waitingGoals) {
            const status = goal.mutation && (goal.mutation.status ?? 'active');
            if (status === 'active') goal.ended ??= 'turn-stopped';
        }
    };
    const ensureTurnCompletion = (): NativeTurnCompletion => {
        if (!turnCompletion || turnCompletion.settled) {
            turnCompletion = {
                observedTurnIds: new Set(),
                dispatchedInput: null,
                settled: false,
                error: null,
                waiters: new Set(),
            };
        }
        return turnCompletion;
    };
    const settleTurnCompletion = (event?: NativeTurnTerminalEvent, error?: Error): void => {
        const completion = turnCompletion;
        if (!completion || completion.settled) return;
        if (event) {
            const turnId = readNonBlankOpaqueIdentifier(event.turnId);
            if (completion.dispatchedInput && turnId !== completion.dispatchedInput.turnId) return;
            if (completion.observedTurnIds.size > 0 && (!turnId || !completion.observedTurnIds.has(turnId))) return;
        }
        // Stopped in the Agent's own terminal, without a host cancellation.
        if (event?.kind === 'turn-cancelled' && !completion.cancelRequested) stopWaitingGoals();
        completion.settled = true;
        completion.error = error ?? (
            event?.kind === 'turn-failed'
                ? createRuntimeTurnFailureAlreadySurfacedError({
                    message: `Native Agent session turn failed${
                            event.diagnostic.message?.trim()
                            ? `: ${event.diagnostic.message.trim()}`
                            : ''
                    }`,
                    event,
                })
                : null
        );
        for (const waiter of Array.from(completion.waiters)) {
            waiter.cancelDeadline?.();
            if (completion.error) waiter.reject(completion.error);
            else waiter.resolve();
        }
        completion.waiters.clear();
    };
    const observeTurnCompletion = (event: AgentSessionRuntimeEvent): void => {
        const completion = turnCompletion;
        if (!completion || completion.settled) return;
        if (event.kind === 'runtime-ended') {
            settleTurnCompletion(undefined, createNativeAgentRuntimeEndedError(runtimeEndedIssue));
            return;
        }
        if (event.kind === 'turn-start') {
            const turnId = readNonBlankOpaqueIdentifier(event.turnId);
            if (turnId && (!completion.dispatchedInput || turnId === completion.dispatchedInput.turnId)) {
                completion.observedTurnIds.add(turnId);
            }
            return;
        }
        if (isNativeAgentTurnTerminal(event)) {
            settleTurnCompletion(event);
        }
    };
    const settleUnstartedTurn = (rejectedInputId?: string): void => {
        const completion = turnCompletion;
        if (completion?.dispatchedInput && completion.dispatchedInput.inputId === rejectedInputId) {
            // A refused dispatch cannot own the wait. An autonomous turn that
            // started during the send can still be active and has its own ID.
            completion.dispatchedInput = null;
        }
        if (!invariant.read().activeTurnId && !readPendingNewTurnId()) {
            settleTurnCompletion();
        }
    };
    const settleUnstartedUnknownSend = (inputId: string): void => {
        const completion = turnCompletion;
        if (!completion || completion.settled || completion.observedTurnIds.size > 0
            || completion.dispatchedInput?.inputId !== inputId
            || (!completion.dispatchedInput.admitted && !completion.cancelRequested)
            || !uncertainInputIds.has(inputId) || acceptedInputIds.has(inputId)) return;
        settleUnstartedTurn();
    };
    let onRollbackBoundary = interactionLifecycle?.onRollbackBoundary;
    let publishCanonicalEvent: ((event: AgentSessionRuntimeEvent) => void) | null = (event) => {
        const publicEvent = projectPublicNativeAgentRuntimeEvent(event, host.projectPublicAuthClassification);
        observeTurnCompletion(event);
        for (const listener of listeners) {
            try {
                listener(publicEvent);
            } catch {
                host.logger.debug('[NativeAgentSession] failed to publish runtime event to subscriber (non-fatal)');
            }
        }
        if (event.kind === 'turn-complete' || event.kind === 'turn-cancelled') {
            const index = rollbackTurns.findIndex((turn) => turn.turnId === event.turnId);
            if (index >= 0) {
                const current = rollbackTurns[index]!;
                rollbackTurns[index] = Object.freeze({ ...current, didPublishTerminal: true });
                if (current.userMessageSeq !== null) publishCachedRollbackBoundary(index, current.userMessageSeq);
            }
        }
    };
    const publishCachedRollbackBoundary = (index: number, userMessageSeq: number): void => {
        const current = rollbackTurns[index];
        if (!current?.rollbackBoundaryEvent || current.didPublishRollbackBoundary === true
            || !current.didPublishTerminal || !onRollbackBoundary) return;
        rollbackTurns[index] = Object.freeze({
            ...current,
            userMessageSeq,
            didPublishRollbackBoundary: true,
        });
        try {
            void Promise.resolve(onRollbackBoundary({
                event: current.rollbackBoundaryEvent,
                startUserMessageSeq: userMessageSeq,
            })).catch(() => {
                host.logger.debug('[NativeAgentSession] failed to publish rollback boundary lifecycle (non-fatal)');
            });
        } catch {
            host.logger.debug('[NativeAgentSession] failed to publish rollback boundary lifecycle (non-fatal)');
        }
    };
    const observeCommittedUserMessageSeq = (
        observation: Readonly<{ localId: string; seq: number }>,
    ): void => {
        if (disposeStarted) return;
        const localId = readNonBlankOpaqueIdentifier(observation.localId);
        if (localId === null
            || !Number.isSafeInteger(observation.seq)
            || observation.seq < 0) {
            return;
        }
        const pendingJoin = pendingRollbackJoinByLocalId.get(localId);
        if (!pendingJoin) return;
        pendingRollbackJoinByLocalId.delete(localId);

        const correlation = inputCorrelations.get(localId);
        if (
            correlation
            && correlation.turnId === pendingJoin.turnId
            && correlation.userMessageSeq === null
        ) {
            inputCorrelations.set(localId, Object.freeze({
                ...correlation,
                userMessageSeq: observation.seq,
                userMessageSeqs: Object.freeze([observation.seq]),
            }));
        }

        const index = rollbackTurns.findIndex(
            (turn) => turn.turnId === pendingJoin.turnId && turn.localId === localId,
        );
        if (index < 0) return;
        const current = rollbackTurns[index]!;
        if (current.userMessageSeq !== null) return;
        rollbackTurns[index] = Object.freeze({
            ...current,
            userMessageSeq: observation.seq,
        });
        publishCachedRollbackBoundary(index, observation.seq);
    };
    let unsubscribeCommittedUserMessageSeq: (() => void) | null = null;
    if (interactionLifecycle?.subscribeCommittedUserMessageSeq) {
        unsubscribeCommittedUserMessageSeq = interactionLifecycle.subscribeCommittedUserMessageSeq(
            observeCommittedUserMessageSeq,
        );
    }
    let unsubscribePendingProviderInputRetirement = interactionLifecycle?.subscribePendingProviderInputRetirement?.(
        (inputId) => {
            if (disposeStarted) return;
            const correlation = inputCorrelations.get(inputId);
            if (!correlation || acceptedInputIds.has(inputId)) return;
            if (correlation.deliveryKind === 'newTurn' && invariant.read().activeTurnId === correlation.turnId) return;
            inputCorrelations.delete(inputId);
            rejectedInputIds.delete(inputId);
            uncertainInputIds.delete(inputId);
            pendingRollbackJoinByLocalId.delete(inputId);
            if (activeTurnAuthority?.admitted.inputId === inputId) activeTurnAuthority = null;
            correlation.admissionAbortController?.abort(new Error('Native Agent input retired before admission'));
            try {
                publications?.readActiveInputBinding()?.onInputRetired?.(inputId);
            } finally {
                settleUnstartedTurn();
            }
        },
    ) ?? null;
    const emitDeliveryOutcome = (outcome: RuntimeExactProviderInputOutcome): void => {
        try {
            const { localInputId, ...rest } = outcome;
            deliveryOutcomeHandler?.({
                ...rest,
                localId: localInputId,
            });
        } catch {
            // Queue settlement owns retry/recovery. A consumer callback cannot corrupt runtime observation.
        }
    };
    /** Not an outcome of the message: whoever handed it over lets it wait for its own turn. */
    const steerRequiresOwnTurn = (inputId: string) => new RuntimeInputRejectionError({
        kind: 'input-rejected', sessionId: expectedSessionId, emittedAtMs: Date.now(), inputIds: [inputId],
        diagnostic: { code: STEER_REQUIRES_OWN_TURN, severity: 'warning' }, retryable: true,
    });
    const retireUndispatchedInput = (correlation: NativeInputCorrelation, reason: Error): void => {
        rejectedInputIds.add(correlation.inputId);
        emitDeliveryOutcome({ type: 'input-rejected-before-provider', localInputId: correlation.inputId,
            userMessageSeq: correlation.userMessageSeq,
            ...(correlation.userMessageSeqs ? { userMessageSeqs: correlation.userMessageSeqs } : {}),
            reason: 'host_retired_before_dispatch',
            diagnostic: { code: 'host_retired_before_dispatch', severity: 'warning' },
            retryable: true, retireLocalCustodyAfterDurableBlock: true });
        correlation.admissionAbortController?.abort(reason);
    };
    const observeInputEvidence = (
        event: Extract<AgentSessionRuntimeEvent, {
            kind: 'input-accepted' | 'input-rejected' | 'input-custody-unknown' | 'input-delivery-failed';
        }>,
    ): void => {
        if (expectedSessionId && event.sessionId !== expectedSessionId) return;
        if (event.inputIds.length !== 1) return;
        const inputId = event.inputIds[0];
        const correlation = inputId ? inputCorrelations.get(inputId) : undefined;
        if (!correlation || !matchesNativeAgentInput(correlation, event)) return;
        if (acceptedInputIds.has(correlation.inputId) && event.kind !== 'input-delivery-failed') return;
        if (rejectedInputIds.has(correlation.inputId) && event.kind !== 'input-rejected') return;
        if (event.kind === 'input-custody-unknown' || event.kind === 'input-delivery-failed') {
            uncertainInputIds.add(correlation.inputId);
            if (
                activeTurnAuthority?.admitted.inputId
                === correlation.inputId
            ) {
                activeTurnAuthority = null;
            }
        }
        if (event.kind === 'input-rejected') {
            const alreadyRejected = rejectedInputIds.has(correlation.inputId);
            rejectedInputIds.add(correlation.inputId);
            uncertainInputIds.delete(correlation.inputId);
            pendingRollbackJoinByLocalId.delete(correlation.inputId);
            if (
                activeTurnAuthority?.admitted.inputId
                === correlation.inputId
            ) {
                activeTurnAuthority = null;
            }
            if (!alreadyRejected && correlation.deliveryKind === 'newTurn') settleUnstartedTurn(correlation.inputId);
        } else if (event.kind === 'input-accepted' && correlation.deliveryKind === 'steer') {
            const authority = readActiveTurnAuthority();
            if (authority?.admitted.turnId === correlation.turnId) {
                const steered = { ...authority, source: correlation };
                if (authority === continuationTurnAuthority) continuationTurnAuthority = steered;
                else activeTurnAuthority = steered;
            }
            inputCorrelations.delete(correlation.inputId);
            acceptedInputIds.delete(correlation.inputId);
            uncertainInputIds.delete(correlation.inputId);
        } else if (event.kind === 'input-accepted') {
            acceptedInputIds.add(correlation.inputId);
            uncertainInputIds.delete(correlation.inputId);
            if (correlation.userMessageSeq === null) {
                pendingRollbackJoinByLocalId.set(correlation.inputId, Object.freeze({
                    turnId: correlation.turnId,
                }));
                const alreadyCommittedSeq = interactionLifecycle?.getCommittedUserMessageSeq?.(
                    correlation.inputId,
                ) ?? null;
                if (alreadyCommittedSeq !== null) {
                    observeCommittedUserMessageSeq({
                        localId: correlation.inputId,
                        seq: alreadyCommittedSeq,
                    });
                }
            }
        } else {
            pendingRollbackJoinByLocalId.delete(correlation.inputId);
        }
        const identity = {
            localInputId: correlation.inputId,
            userMessageSeq: correlation.userMessageSeq,
            ...(correlation.userMessageSeqs ? { userMessageSeqs: correlation.userMessageSeqs } : {}),
        };
        if (event.kind === 'input-accepted') {
            emitDeliveryOutcome({
                type: 'input-accepted',
                ...identity,
                delivery: event.delivery,
                acceptedAtMs: event.emittedAtMs,
            });
            return;
        }
        if (event.kind === 'input-rejected') {
            emitDeliveryOutcome({
                type: 'input-rejected',
                ...identity,
                diagnostic: event.diagnostic,
                retryable: event.retryable,
            });
            return;
        }
        if (event.kind === 'input-custody-unknown') {
            emitDeliveryOutcome({
                type: 'input-custody-unknown',
                ...identity,
                issue: event.issue,
            });
            queueMicrotask(() => settleUnstartedUnknownSend(correlation.inputId));
            return;
        }
        emitDeliveryOutcome({
            type: 'input-delivery-failed',
            ...identity,
            delivery: event.delivery,
            issue: event.issue,
            duplicateRisk: event.duplicateRisk,
        });
    };
    let followCloudTurn: (turnId: string) => void = () => {};
    let followedCloudTurn: Readonly<{ turnId: string; controller: AbortController }> | null = null;
    const observeNativeEvent = (input: AgentSessionRuntimeEvent): void => {
        if (
            input.sessionId === expectedSessionId
            && (
                input.kind === 'input-accepted'
                || input.kind === 'input-rejected'
                || input.kind === 'input-custody-unknown'
                || input.kind === 'input-delivery-failed'
            )
        ) {
            const correlatedInputId = input.inputIds.length === 1 ? input.inputIds[0] : null;
            const correlation = correlatedInputId ? inputCorrelations.get(correlatedInputId) : undefined;
            if (!correlation || !matchesNativeAgentInput(correlation, input)) {
                host.logger.warn('[NativeAgentSession] rejected conflicting Queue correlation evidence', {
                    code: 'agent_runtime_input_correlation_conflict',
                    eventKind: input.kind,
                    sequence: input.sequence,
                    ...(correlation ? { turnId: correlation.turnId } : {}),
                });
                return;
            }
        }
        let runtimeEvent = input;
        if (input.kind === 'turn-rollback-boundary' && input.inputId !== undefined) {
            // Select the opening input before the invariant consumes the turn's boundary.
            const { inputId, ...boundary } = input;
            if (!rollbackTurns.some(turn => turn.turnId === boundary.turnId && turn.localId === inputId)) return;
            runtimeEvent = boundary;
        }
        applyNativeObservation(invariant.observe(runtimeEvent));
    };
    const applyNativeObservation = (observation: ReturnType<typeof invariant.observe>): void => {
        if (observation.status === 'rejected') {
            host.logger.warn('[NativeAgentSession] rejected canonical runtime event', {
                code: observation.diagnostic.code,
                eventKind: observation.diagnostic.details.eventKind,
                sequence: observation.diagnostic.details.sequence,
                ...(observation.diagnostic.details.turnId
                    ? { turnId: observation.diagnostic.details.turnId }
                    : {}),
            });
            return;
        }
        if (observation.status === 'ignored') return;
        const event = observation.event;
        const terminalAdmissionWitness = isNativeAgentTurnTerminal(event)
            ? [continuationTurnAuthority, activeTurnAuthority].find(record => record?.admitted.turnId === event.turnId)?.admitted ?? null
            : null;
        let canonicalEvent: AgentSessionRuntimeEvent = event;
        if (event.kind === 'turn-start') {
            const { startingInputId: suppliedStartingInputId, ...nativeStart } = event;
            void suppliedStartingInputId;
            canonicalEvent = Object.freeze(nativeStart);
            if (!observation.providerContinuationContext) {
                const correlation = [...inputCorrelations.values()].find(
                    (candidate) => candidate.deliveryKind === 'newTurn' && candidate.turnId === event.turnId
                        && acceptedInputIds.has(candidate.inputId)
                        && !uncertainInputIds.has(candidate.inputId) && !rejectedInputIds.has(candidate.inputId),
                );
                // The person Start fact, not provider lifecycle evidence, grants
                // authority. Bind it only to turns observed while that attempt lives.
                if (!correlation && nativeRealtimeInput && !nativeRealtimeInput.signal.aborted) {
                    activeTurnAuthority = { admitted: Object.freeze({
                        inputId: nativeRealtimeInput.admission.admissionId,
                        turnId: event.turnId,
                        userMessageSeq: null,
                        userMessageSeqs: Object.freeze([]),
                        nativeRealtimeAdmission: nativeRealtimeInput.admission,
                        agentStartCaller: nativeRealtimeInput.agentStartCaller,
                        signal: nativeRealtimeInput.signal,
                    }) };
                }
                // Only the host's admitted Queue correlation establishes the start
                // input. Discard any Agent-supplied claim before public publication.
                canonicalEvent = Object.freeze({ ...nativeStart,
                    ...(correlation ? { startingInputId: correlation.inputId } : {}),
                });
                if (!rollbackTurns.some((turn) => turn.turnId === event.turnId)) {
                    // Lifecycle subscribers read the immutable start witness during
                    // publication, before input custody retires below.
                    rollbackTurns.push(Object.freeze({
                        turnId: event.turnId,
                        ...(correlation?.requestAttribution ? { requestAttribution: correlation.requestAttribution } : {}),
                        ...(correlation ? { localId: correlation.inputId } : {}),
                        userMessageSeq: correlation?.userMessageSeq ?? null,
                    }));
                }
            }
            const continuation = observation.providerContinuationContext;
            const goalSetter = !continuation && event.startedBy === 'provider' && isUnclaimedTurn(event.turnId)
                ? directFacets?.goalTurnAuthority?.readSetter() : undefined;
            const goalLimit = goalSetter ? limitSelfStartedTurn?.(undefined, goalSetter) ?? null : null;
            if (continuation || goalLimit) {
                const witness: NativeAgentNewTurnAdmissionWitness = continuation?.witness ?? {
                    inputId: `goal:${event.turnId}`,
                    turnId: event.turnId,
                    userMessageSeq: null,
                    userMessageSeqs: Object.freeze([]),
                };
                const { actionRequestAttributionV1: startedBy, sealedGitIdentityV1: _nameOfTypedMessage, ...started } = witness;
                // Nobody typed this turn. Without an answer to whose limits apply it gets nobody's rights.
                const limit = continuation ? limitSelfStartedTurn?.(startedBy) ?? null : goalLimit;
                selfStartedTurn = { turnId: event.turnId, limit };
                interactionLifecycle?.onSelfStartedTurn?.(event.turnId, limit);
                continuationTurnAuthority = limit && { admitted: Object.freeze({
                    ...started,
                    turnId: event.turnId,
                    // An addressed Discussion question keeps its input: the limits on what the Agent may read there hang on it.
                    ...(started.discussionAddressing ? {} : { sourceInputId: null }),
                    ...(limit.person ? { actionRequestAttributionV1: limit.person } : {}),
                }), ...(continuation ? { admittedAuthorityInputId: continuation.authorityInputId } : {}) };
                admitLater(continuationTurnAuthority?.admitted);
            } else if (turnWithoutCause && isUnclaimedTurn(event.turnId)) {
                void turnWithoutCause(event.turnId).then(own => {
                    if (own && isUnclaimedTurn(event.turnId)) claimOwnTurn(event.turnId, own);
                });
            }
        }
        if (event.kind === 'turn-progress' && event.typedInTerminal && typedInTerminal && isUnclaimedTurn(event.turnId)) {
            claimOwnTurn(event.turnId, typedInTerminal(event.turnId));
        }
        if (event.kind === 'provider-session-id') {
            lastProviderSessionEvent = event;
            directFacets?.observeProviderSessionId?.(event.providerSessionId, event.nativeSessionLogPath?.trim() || null, event.replacesProviderSessionId);
        }
        if (firstAssistantTextTiming
            && isForegroundTurnRuntimeTranscriptEvent(event)
            && event.turnId === firstAssistantTextTiming.turnId
            && ((event.kind === 'message-delta' && event.channel === 'assistant')
                || (event.kind === 'transcript-message-committed' && event.role === 'assistant'))
            && event.text.length > 0) {
            host.logger.infoFile('[NativeAgentSession] Turn phase', {
                phase: 'first_assistant_text', eventKind: event.kind, sessionId: expectedSessionId,
                turnId: event.turnId, localId: firstAssistantTextTiming.localId,
                durationMs: Math.round(performance.now() - firstAssistantTextTiming.startedAt),
            });
            firstAssistantTextTiming = null;
        }
        if (event.kind === 'config-options' && directFacets && interactionLifecycle?.publishControlsMetadata) {
            void interactionLifecycle.publishControlsMetadata({
                sessionConfigOptionsState: {
                    v: 1, agentId: directFacets.context.agent.id, updatedAt: event.emittedAtMs,
                    ...(event.modelConfigOptionId === undefined ? {} : { modelConfigOptionId: event.modelConfigOptionId }),
                    configOptions: event.configOptions.map(({ options, groups, overridesWhenOn, ...option }) => ({ ...option,
                        ...(overridesWhenOn === undefined ? {} : { overridesWhenOn: { ...overridesWhenOn, optionIds: [...overridesWhenOn.optionIds] } }),
                        ...(options === undefined ? {} : { options: [...options] }),
                        ...(groups === undefined ? {} : { groups: groups.map(group => ({ ...group, options: [...group.options] })) }),
                    })),
                },
            }).catch(error => { host.logger.debug('[NativeAgentSession] Config catalog publication failed', error); });
        }
        if (event.kind === 'catalog-changed') publications?.observeCatalogChange(event, runtimeIncarnationId);
        if (event.kind === 'available-commands') {
            const details = normalizeAvailableCommands(event.commands);
            providerNativeCommandNames = new Set(details.map((detail) => detail.command));
            interactionLifecycle?.publishAvailableCommands?.(details);
        }
        if (event.kind === 'runtime-ended') {
            if (event.diagnostic) {
                runtimeEndedIssue = host.classifyRuntimeIssue({
                    diagnostic: event.diagnostic,
                    emittedAtMs: event.emittedAtMs,
                });
            }
            const reason = createNativeAgentRuntimeEndedError(runtimeEndedIssue);
            for (const correlation of inputCorrelations.values()) {
                if (correlation.admissionAbortController) retireUndispatchedInput(correlation, reason);
            }
            nativeRealtimeInput?.dispose();
        }
        if (toolExecutionLifecycle && event.kind === 'tool-call' && isForegroundTurnRuntimeTranscriptEvent(event)) {
            pendingToolExecutions.set(
                toolExecutionKey(event.turnId, event.toolCallId),
                Object.freeze({
                    turnId: event.turnId,
                    callId: event.toolCallId,
                    name: event.toolName,
                    input: event.input,
                }),
            );
        }
        if (toolExecutionLifecycle && event.kind === 'tool-result' && isForegroundTurnRuntimeTranscriptEvent(event)) {
            const key = toolExecutionKey(event.turnId, event.toolCallId);
            const pending = pendingToolExecutions.get(key);
            if (pending) {
                pendingToolExecutions.delete(key);
                try {
                    void Promise.resolve(toolExecutionLifecycle.observeAfter({
                        ...pending,
                        outcome: event.isError === true
                            ? { status: 'failed', code: 'agent_tool_execution_failed' }
                            : { status: 'succeeded', result: event.output },
                        timestampMs: event.emittedAtMs,
                    })).catch(() => {
                        host.logger.debug('[NativeAgentSession] failed to observe Agent tool execution (non-fatal)');
                    });
                } catch {
                    host.logger.debug('[NativeAgentSession] failed to observe Agent tool execution (non-fatal)');
                }
            }
        }
        if (
            event.kind === 'turn-complete'
            || event.kind === 'turn-failed'
            || event.kind === 'turn-cancelled'
        ) {
            for (const [key, pending] of pendingToolExecutions) {
                if (pending.turnId === event.turnId) pendingToolExecutions.delete(key);
            }
        }
        let terminalLifecycleSettlement:
            Promise<void> | null = null;
        if (
            interactionLifecycle
            && (
                event.kind === 'turn-complete'
                || event.kind === 'turn-failed'
                || event.kind === 'turn-cancelled'
            )
        ) {
            try {
                terminalLifecycleSettlement =
                    Promise.resolve(
                        interactionLifecycle
                            .onTurnTerminal(
                                event,
                                terminalAdmissionWitness,
                            ),
                    ).catch(() => {
                        host.logger.debug('[NativeAgentSession] failed to settle turn-scoped interactions (non-fatal)');
                    });
            } catch {
                host.logger.debug('[NativeAgentSession] failed to cancel turn-scoped interactions (non-fatal)');
            }
        }
        if (
            (
                event.kind === 'turn-complete'
                || event.kind === 'turn-failed'
                || event.kind === 'turn-cancelled'
            )
            && activeTurnAuthority?.admitted.turnId
                === event.turnId
        ) {
            activeTurnAuthority = null;
        }
        if (event.kind === 'turn-complete' || event.kind === 'turn-failed' || event.kind === 'turn-cancelled') {
            if (laterAdmission?.turnId === event.turnId) laterAdmission.abort.abort();
            if (continuationTurnAuthority?.admitted.turnId === event.turnId) {
                continuationTurnAuthority = null;
                admitLater(activeTurnAuthority?.admitted);
            }
        }
        if (
            event.kind === 'turn-start' || event.kind === 'turn-complete' || event.kind === 'turn-failed'
            || event.kind === 'turn-cancelled' || event.kind === 'runtime-ended'
        ) {
            publishRuntimeSteerStatus(event.emittedAtMs);
            if (event.kind === 'runtime-ended' || followedCloudTurn?.turnId === event.turnId) {
                followedCloudTurn?.controller.abort();
                followedCloudTurn = null;
            }
            if (event.kind === 'turn-start') followCloudTurn(event.turnId);
        }
        // Commit accepted input authority before lifecycle subscribers consume this event.
        if (
            event.kind === 'input-accepted'
            || event.kind === 'input-rejected'
            || event.kind === 'input-custody-unknown'
            || event.kind === 'input-delivery-failed'
        ) {
            observeInputEvidence(event);
        }
        if (pendingEventPublication || terminalLifecycleSettlement) {
            // Native admission stays synchronous, but no later accepted event may
            // overtake a terminal whose interaction cleanup is still settling.
            const publication = (pendingEventPublication ?? Promise.resolve())
                .then(() => terminalLifecycleSettlement)
                .then(() => { publishCanonicalEvent?.(canonicalEvent); });
            pendingEventPublication = publication;
            void publication.then(() => {
                if (pendingEventPublication === publication) pendingEventPublication = null;
            });
        } else {
            publishCanonicalEvent?.(canonicalEvent);
        }
        if (event.kind === 'usage-observed' && usagePublisher) {
            const latestTurn = rollbackTurns[rollbackTurns.length - 1];
            const requestProof = [...inputCorrelations.values()].find(candidate => candidate.turnId === event.turnId)?.requestAttribution
                ?? (latestTurn?.turnId === event.turnId ? latestTurn
                    : rollbackTurns.find(turn => turn.turnId === event.turnId))?.requestAttribution;
            const nativeProof = UsageRequestAttributionSchema.safeParse(event.attribution);
            const suppliedSource = nativeProof.success && nativeProof.data.turnId === event.turnId
                && nativeProof.data.source.kind === 'native' ? nativeProof.data.source : null;
            const acceptedNativeSource = suppliedSource?.connectedAccount && directFacets?.connectedAccounts.some(selection =>
                selection.account.service.pluginId === suppliedSource.connectedAccount?.service.pluginId
                && selection.account.service.localId === suppliedSource.connectedAccount?.service.localId);
            let attribution = event.scope === 'turn_delta'
                ? requestProof?.source.kind === 'provider' ? requestProof
                    : acceptedNativeSource && nativeProof.success ? nativeProof.data
                        : requestProof?.source.kind === 'native'
                            && (requestProof.source.connectedAccount === null || event.attribution === undefined) ? requestProof : undefined
                : undefined;
            // A native identity without a plan cannot erase dispatch's known
            // workspace scope. Preserve the native identity when accepted, but
            // never substitute a contradicted launch Account.
            if (event.scope === 'turn_delta' && requestProof?.source.kind === 'native'
                && requestProof.source.accountScope === 'workspace' && attribution?.source.kind !== 'provider'
                && !(attribution?.source.kind === 'native' && attribution.source.accountScope !== undefined)) {
                attribution = { v: 1, turnId: requestProof.turnId, source: { kind: 'native', accountScope: 'workspace',
                    connectedAccount: attribution?.source.kind === 'native' ? attribution.source.connectedAccount : null } };
            }
            observeUsage?.(event, attribution);
        }
        if (
            event.kind === 'input-accepted'
            || event.kind === 'input-rejected'
            || event.kind === 'input-custody-unknown'
            || event.kind === 'input-delivery-failed'
        ) {
            return;
        }
        if (event.kind === 'turn-start') {
            for (const [inputId, correlation] of inputCorrelations) {
                if (correlation.turnId !== event.turnId) continue;
                if (uncertainInputIds.has(inputId) || rejectedInputIds.has(inputId)) continue;
                inputCorrelations.delete(inputId);
                acceptedInputIds.delete(inputId);
                uncertainInputIds.delete(inputId);
            }
        }
        let rollbackStartUserMessageSeq: number | undefined;
        if (event.kind === 'turn-rollback-boundary') {
            const index = rollbackTurns.findIndex((turn) => turn.turnId === event.turnId);
            if (index >= 0) {
                const current = rollbackTurns[index]!;
                rollbackStartUserMessageSeq = current.userMessageSeq ?? undefined;
                rollbackTurns[index] = Object.freeze({
                    ...current,
                    rollbackBoundaryEvent: event,
                    ...(event.providerCheckpoint !== undefined
                        ? { providerCheckpoint: event.providerCheckpoint }
                        : {}),
                });
            }
            if (rollbackStartUserMessageSeq === undefined) return;
            publishCachedRollbackBoundary(index, rollbackStartUserMessageSeq);
        }
        if (event.kind === 'turn-failed') {
            for (const [localId, pendingJoin] of pendingRollbackJoinByLocalId) {
                if (pendingJoin.turnId === event.turnId) {
                    pendingRollbackJoinByLocalId.delete(localId);
                }
            }
        }
        const pendingStop = turnCompletion?.cancelRequested;
        if (event.kind === 'turn-start' && turnCompletion && pendingStop && pendingStop !== true
            && pendingStop.turnId === event.turnId && invariant.read().activeTurnId === event.turnId) {
            turnCompletion.cancelRequested = true;
            void requestTurnCancellation(event.turnId, pendingStop.reason, true).catch(() => {
                host.logger.warn('[NativeAgentSession] Could not stop the admitted turn', {
                    sessionId: expectedSessionId, turnId: event.turnId,
                });
            });
        }
    };
    let subscription: ReturnType<AgentSessionRuntime['watch']> | null = null;
    const ensureSubscription = (): void => {
        if (subscription) return;
        let current = true;
        const watch = session.watch((event) => {
            if (current && !disposeStarted) observeNativeEvent(event);
        });
        subscription = {
            dispose() {
                current = false;
                try {
                    // SDK cleanup may reject asynchronously; fence immediately
                    // and contain that failure without delaying runtime retirement.
                    void Promise.resolve(watch.dispose()).catch(() => {
                        host.logger.debug('[NativeAgentSession] failed to dispose native event watch (non-fatal)');
                    });
                } catch {
                    host.logger.debug('[NativeAgentSession] failed to dispose native event watch (non-fatal)');
                }
            },
        };
    };
    const isPendingNewTurn = (correlation: NativeInputCorrelation): boolean =>
        correlation.deliveryKind === 'newTurn'
        && !rejectedInputIds.has(correlation.inputId)
        && !uncertainInputIds.has(correlation.inputId);
    const readPendingNewTurnId = (): string | null => {
        const pendingTurnIds = new Set(
            [...inputCorrelations.values()]
                .filter(isPendingNewTurn)
                .map((correlation) => correlation.turnId),
        );
        return pendingTurnIds.size === 1 ? [...pendingTurnIds][0]! : null;
    };
    const requestTurnCancellation = async (
        turnId: string,
        reason: NativeTurnCancelReason,
        started: boolean,
    ): Promise<void> => {
        if (controls.cancellation.declared === false) return;
        const result = await controls.cancellation.cancel({
            turnId: invariant.toRuntimeTurnId(turnId),
            reason,
        });
        if (result.status === 'requested') return;
        if (result.status === 'notRunning') {
            if (disposeStarted || invariant.read().runtimeEnded) return;
            if (!started) {
                if (invariant.read().activeTurnId === turnId) {
                    await requestTurnCancellation(turnId, reason, true);
                } else if (turnCompletion && !turnCompletion.settled && readPendingNewTurnId() === turnId) {
                    turnCompletion.cancelRequested = { turnId, reason };
                }
                return;
            }
            const observation = invariant.confirmStoppedTurn({
                turnId,
                cause: reason,
                emittedAtMs: Date.now(),
            });
            if (observation) applyNativeObservation(observation);
            return;
        }
        if (result.status === 'unsupported' && reason !== 'user') return;
        if (result.diagnostic) {
            throw new PluginError({
                code: result.diagnostic.code,
                message: diagnosticMessage(result.diagnostic),
            });
        }
        throw new Error(`Native Agent runtime cancel is ${result.status}`);
    };
    const createControlContext = (activity: 'active' | 'inactive'): AgentSessionControlContext => {
        if (!directFacets) throw new Error('Native Agent direct-facet context is unavailable');
        // Controls can be the first demand after Resume. Observe the admitted
        // native identity before reading it, just as prompt dispatch does.
        ensureSubscription();
        const providerSessionId = invariant.read().providerSessionId ?? undefined;
        return createNativeAgentSessionControlContext({
            context: directFacets.context,
            cwd: directFacets.cwd,
            activity,
            connectedAccounts: directFacets.connectedAccounts,
            launchEnvironment: directFacets.launchEnvironment,
            ...(providerSessionId ? { providerSessionId } : {}),
        });
    };
    const activeControlUnavailable = (): boolean => disposeStarted
        || invariant.read().runtimeEnded
        || controls.signal.aborted;
    publishRuntimeSteerStatus('open');
    const readRunningHostTurn = (): NativeTurnCompletion | null => turnCompletion && !turnCompletion.settled
        && (invariant.read().activeTurnId !== null || readPendingNewTurnId() !== null) ? turnCompletion : null;
    const runGoalMutation = async (
        requested: WaitingGoal,
        onWaitsForTurn: (() => void) | undefined,
        effect: (goal: WaitingGoal, context: AgentSessionGoalControlContext) => Promise<AgentSessionGoalMutationResult>,
    ): Promise<AgentSessionGoalMutationResult> => {
        let goal = requested;
        const waitForTurn = (): void => {
            if (waitingGoals.has(goal)) return;
            // The Agent takes one Goal when the turn ends. A status or budget alone changes the Goal
            // that waits, not the older one still shown.
            const waiting = [...waitingGoals].filter(({ ended }) => !ended).at(-1);
            const namesObjective = goal.mutation === null || goal.setter?.objective !== undefined
                || (!goal.setter && goal.mutation.objective !== undefined);
            if (goal.mutation && !namesObjective && waiting?.mutation) {
                const { objective: _shown, ...changes } = goal.mutation;
                goal = {
                    mutation: { ...waiting.mutation, ...changes },
                    setter: goal.setter?.accountId === waiting.setter?.accountId ? waiting.setter : goal.setter,
                };
                waiting.ended = 'replaced';
            } else if (namesObjective) {
                for (const earlier of waitingGoals) earlier.ended ??= 'replaced';
            }
            waitingGoals.add(goal);
            onWaitsForTurn?.();
        };
        if (readRunningHostTurn()) waitForTurn();
        try {
            return await inputDispatch.inLock(async (): Promise<AgentSessionGoalMutationResult> => {
                // Join the incumbent host turn's completion, including its ordered
                // publications. A failed turn can still leave a usable native Session.
                const completion = readRunningHostTurn();
                if (completion) {
                    waitForTurn();
                    await new Promise<void>(resolve => {
                        completion.waiters.add({ resolve, reject: () => resolve(), cancelDeadline: null });
                    });
                }
                if (goal.ended === 'replaced') return { status: 'unchanged', revision: 'replaced' };
                if (goal.ended === 'turn-stopped') {
                    return { status: 'rejected', diagnostic: { code: 'native_goal_turn_stopped', severity: 'error' }, retryable: false };
                }
                if (activeControlUnavailable()) {
                    return { status: 'unavailable', diagnostic: { code: 'native_goal_control_unavailable', severity: 'error' }, retryable: true,
                        goalControlFailure: { phase: 'native_effect' } };
                }
                if (!directFacets) throw new Error('Native Agent direct-facet context is unavailable');
                const context = createControlContext('active');
                try {
                    await directFacets.prepareNativeGoalOwner?.(context.signal);
                } catch (error) {
                    return { status: 'rejected', diagnostic: { code: readActionErrorCodeV1(error) ?? 'action_failed', severity: 'error' }, retryable: false };
                }
                const apply = () => effect(goal, Object.freeze({
                    ...context,
                    goalSource: directFacets.context.workState.publisher(directFacets.capabilities.goals!.source),
                }));
                return await apply();
            });
        } finally {
            waitingGoals.delete(goal);
        }
    };
    const liveGoals = directFacets?.goals;
    const liveUsageLimitRecovery = session.usageLimitRecovery ?? directFacets?.usageLimitRecovery;
    const directHostControls: NativeAgentSessionDirectHostControls = directFacets
        ? Object.freeze({
            readAppliedTeamCredentialModel: () => activeControlUnavailable()
                ? undefined
                : directFacets.readAppliedTeamCredentialModel?.(),
            openedWithoutConnectedServices: () => !activeControlUnavailable()
                && (directFacets.openedWithoutConnectedServices?.() ?? false),
            ...(rollbackControl
                ? {
                    async rollbackConversation(request: SessionRollbackRpcParams): Promise<SessionRollbackRpcResult> {
                        const snapshot = invariant.read();
                        if (disposeStarted || snapshot.runtimeEnded || snapshot.activeTurnId !== null) {
                            return {
                                ok: false,
                                errorCode: 'native_conversation_rollback_not_idle',
                                errorMessage: 'Native Agent conversation rollback requires a live idle session.',
                            };
                        }
                        const providerSessionId = snapshot.providerSessionId;
                        if (!providerSessionId) {
                            return {
                                ok: false,
                                errorCode: 'native_conversation_rollback_provider_session_unavailable',
                                errorMessage: 'Native Agent conversation rollback requires a provider session identity.',
                            };
                        }
                        const targetUserMessageSeq = request.target.type === 'before_user_message'
                            ? request.target.userMessageSeq
                            : null;
                        const targetIndex = targetUserMessageSeq === null
                            ? rollbackTurns.length - 1
                            : rollbackTurns.findIndex(
                                (turn) => turn.userMessageSeq === targetUserMessageSeq,
                            );
                        if (targetIndex < 0) {
                            return {
                                ok: false,
                                errorCode: 'native_conversation_rollback_target_unavailable',
                                errorMessage: 'Native Agent conversation rollback target is unavailable.',
                            };
                        }
                        const targetTurn = rollbackTurns[targetIndex];
                        const affectedTurns = rollbackTurns.slice(targetIndex).map((turn) => Object.freeze({
                            turnId: turn.turnId,
                            ...(turn.providerCheckpoint !== undefined
                                ? { providerCheckpoint: turn.providerCheckpoint }
                                : {}),
                        }));
                        if (!targetTurn || targetTurn.rollbackEligible === false || affectedTurns.length === 0) {
                            return {
                                ok: false,
                                errorCode: 'native_conversation_rollback_target_unavailable',
                                errorMessage: 'Native Agent conversation rollback target is unavailable.',
                            };
                        }
                        const affectedTurnTuple: [
                            (typeof affectedTurns)[number],
                            ...(typeof affectedTurns)[number][],
                        ] = [
                            affectedTurns[0]!,
                            ...affectedTurns.slice(1),
                        ];
                        const rollbackRange = (() => {
                            const startSeqInclusive = targetTurn.userMessageSeq;
                            const endSeqInclusive = interactionLifecycle?.getLastObservedMessageSeq?.();
                            if (
                                startSeqInclusive === null
                                || !Number.isSafeInteger(startSeqInclusive)
                                || startSeqInclusive < 0
                                || typeof endSeqInclusive !== 'number'
                                || !Number.isSafeInteger(endSeqInclusive)
                                || endSeqInclusive < startSeqInclusive
                            ) {
                                return null;
                            }
                            return Object.freeze({
                                startSeqInclusive,
                                endSeqInclusive,
                            });
                        })();
                        const nativeRequest = Object.freeze({
                            operationId: randomUUID(),
                            target: Object.freeze({ kind: 'beforeTurn' as const, turnId: targetTurn.turnId }),
                            ...(request.mode ? { mode: request.mode } : {}),
                            affectedTurns: affectedTurnTuple,
                            providerSessionId,
                            runtimeIncarnationId,
                        });
                        const context = createControlContext('active');
                        const options = Object.freeze({ signal: context.signal });
                        const result = await rollbackControl.rollback(
                            nativeRequest,
                            options,
                        );
                        let effects = result.status === 'applied' ? result.effects : undefined;
                        if (result.status === 'outcomeUnknown') {
                            const reconciled = await rollbackControl.reconcile(
                                nativeRequest,
                                options,
                            );
                            if (reconciled.status === 'applied') {
                                effects = reconciled.effects;
                            } else {
                                if (reconciled.status === 'notApplied') {
                                    return {
                                        ok: false,
                                        errorCode: 'native_conversation_rollback_not_applied',
                                        errorMessage: 'Native Agent conversation rollback was not applied.',
                                    };
                                }
                                if (!('diagnostic' in reconciled)) {
                                    return {
                                        ok: false,
                                        errorCode: 'native_conversation_rollback_reconciliation_invalid',
                                        errorMessage: 'Native Agent conversation rollback reconciliation was inconclusive.',
                                    };
                                }
                                const code = reconciled.diagnostic.code;
                                return {
                                    ok: false,
                                    errorCode: code,
                                    errorMessage: reconciled.diagnostic.message ?? code,
                                };
                            }
                        } else if (result.status !== 'applied') {
                            return {
                                ok: false,
                                errorCode: result.diagnostic.code,
                                errorMessage: result.diagnostic.message ?? result.diagnostic.code,
                            };
                        }
                        const receipt = {
                            ok: true as const,
                            target: request.target,
                            threadId: providerSessionId,
                            ...(effects ? { effects } : {}),
                        };
                        const restoredConversation = effects?.restoredScopes.includes('conversation') ?? request.mode !== 'workspace_only';
                        if (!restoredConversation) return receipt;
                        // The range and the turn marks share one time, so a reopen can rebuild a range
                        // that was not recorded from the marks the turn store kept.
                        const observedAtMs = Date.now();
                        let publicationFailed = !rollbackRange
                            || !interactionLifecycle?.publishRollbackRanges
                            || !interactionLifecycle?.onRollbackApplied;
                        if (rollbackRange && interactionLifecycle?.publishRollbackRanges) {
                            try {
                                const retention = await interactionLifecycle.publishRollbackRanges([{
                                    target: request.target,
                                    ...rollbackRange,
                                    rolledBackAt: observedAtMs,
                                }]);
                                if (retention === 'not_kept') publicationFailed = true;
                            } catch (error) {
                                publicationFailed = true;
                                host.logger.debug('[NativeAgentSession] failed to publish conversation rollback range metadata', error);
                            }
                        }
                        const removedTurns = rollbackTurns.splice(targetIndex);
                        const restoredToTurnId = removedTurns[0]!.turnId;
                        for (const removedTurn of removedTurns) {
                            const boundary = removedTurn.rollbackBoundaryEvent;
                            try {
                                await interactionLifecycle?.onRollbackApplied?.({
                                    turnId: removedTurn.turnId,
                                    restoredToTurnId,
                                    observedAtMs,
                                    ...(boundary?.agentTurnId
                                        ? { agentTurnId: boundary.agentTurnId }
                                        : {}),
                                    ...(typeof boundary?.agentRollbackOrdinal === 'number'
                                        ? { agentRollbackOrdinal: boundary.agentRollbackOrdinal }
                                        : {}),
                                });
                            } catch {
                                publicationFailed = true;
                                host.logger.debug('[NativeAgentSession] failed to publish applied rollback lifecycle');
                            }
                        }
                        for (const removedTurn of removedTurns) {
                            if (removedTurn.localId) {
                                pendingRollbackJoinByLocalId.delete(removedTurn.localId);
                            }
                        }
                        return publicationFailed ? {
                            ...receipt,
                            rangePublicationFailure: { code: 'session_rollback_range_not_recorded' as const },
                        } : receipt;
                    },
                }
                : {}),
            ...(liveGoals
                ? {
                    async refreshGoal() {
                        if (activeControlUnavailable()) {
                            return directControlFailureResult({
                                status: 'unavailable',
                                diagnostic: { code: 'native_goal_control_unavailable' },
                                goalControlFailure: { phase: 'native_effect' },
                            });
                        }
                        const context = createControlContext('active');
                        const goalContext = Object.freeze({
                            ...context,
                            goalSource: directFacets.context.workState.publisher(
                                directFacets.capabilities.goals!.source,
                            ),
                        });
                        const result = await liveGoals.get(goalContext, { signal: context.signal });
                        return result.status === 'applied' || result.status === 'unchanged' || result.status === 'pending'
                            ? result
                            : directControlFailureResult(result);
                    },
                    async setGoal(
                        objective: string | undefined,
                        options?: NativeSessionGoalOptions,
                    ) {
                        if (activeControlUnavailable()) {
                            return directControlFailureResult({
                                status: 'unavailable',
                                diagnostic: { code: 'native_goal_control_unavailable' },
                                goalControlFailure: { phase: 'native_effect' },
                            });
                        }
                        const status = options?.status;
                        if (status !== undefined && status !== 'active' && status !== 'paused' && status !== 'complete') {
                            return directControlFailureResult({
                                status: 'rejected',
                                diagnostic: { code: 'native_goal_status_unsupported' },
                            });
                        }
                        const hasTokenBudget = options !== undefined
                            && Object.prototype.hasOwnProperty.call(options, 'tokenBudget');
                        let mutation: AgentSessionGoalMutation;
                        if (objective !== undefined) {
                            mutation = Object.freeze({
                                objective,
                                ...(status === undefined ? {} : { status }),
                                ...(hasTokenBudget ? { tokenBudget: options?.tokenBudget ?? null } : {}),
                            });
                        } else if (status !== undefined) {
                            mutation = Object.freeze({
                                status,
                                ...(hasTokenBudget ? { tokenBudget: options?.tokenBudget ?? null } : {}),
                            });
                        } else if (hasTokenBudget) {
                            mutation = Object.freeze({ tokenBudget: options?.tokenBudget ?? null });
                        } else {
                            return directControlFailureResult({
                                status: 'rejected',
                                diagnostic: { code: 'native_goal_mutation_required' },
                            });
                        }
                        const result = await runGoalMutation({ mutation, setter: options?.setter }, options?.onWaitsForTurn, async (goal, context) => {
                            const confirmSetter = directFacets.goalTurnAuthority?.beginWrite(goal.setter);
                            const result = await liveGoals.set(goal.mutation ?? mutation, context, { signal: context.signal });
                            if (result.status === 'applied' || result.status === 'unchanged') confirmSetter?.();
                            return result;
                        });
                        return result.status === 'applied'
                            || result.status === 'unchanged'
                            || result.status === 'pending'
                            || result.status === 'scheduledForResume'
                            ? result
                            : directControlFailureResult(result);
                    },
                    async clearGoal(options?: Pick<NativeSessionGoalOptions, 'onWaitsForTurn'>) {
                        if (activeControlUnavailable()) {
                            return directControlFailureResult({
                                status: 'unavailable',
                                diagnostic: { code: 'native_goal_control_unavailable' },
                                goalControlFailure: { phase: 'native_effect' },
                            });
                        }
                        const result = await runGoalMutation({ mutation: null }, options?.onWaitsForTurn, async (_goal, context) => {
                            directFacets.goalTurnAuthority?.beginWrite();
                            return liveGoals.clear(context, { signal: context.signal });
                        });
                        return result.status === 'applied'
                            || result.status === 'unchanged'
                            || result.status === 'pending'
                            || result.status === 'scheduledForResume'
                            ? result
                            : directControlFailureResult(result);
                    },
                }
                : {}),
            ...(directFacets.capabilities.catalog?.active && directFacets.catalog
                ? {
                    ...(directFacets.capabilities.catalog.active.includes('vendorPlugins')
                        ? {
                            async listVendorPlugins() {
                                if (activeControlUnavailable()) {
                                    return {
                                        unsupported: true,
                                        vendorPlugins: [],
                                        diagnostic: 'native_vendor_plugin_catalog_unavailable',
                                    };
                                }
                                const context = createControlContext('active');
                                const result = await directFacets.catalog!.list(
                                    { kind: 'vendorPlugins' },
                                    context,
                                    { signal: context.signal },
                                );
                                return projectNativeVendorPluginCatalog(context.agent.id, result);
                            },
                        }
                        : {}),
                    ...(directFacets.capabilities.catalog.active.includes('skills')
                        ? {
                            async listSkills() {
                                if (activeControlUnavailable()) {
                                    return {
                                        unsupported: true,
                                        skills: [],
                                        diagnostic: 'native_skill_catalog_unavailable',
                                    };
                                }
                                const context = createControlContext('active');
                                const result = await directFacets.catalog!.list(
                                    { kind: 'skills' },
                                    context,
                                    { signal: context.signal },
                                );
                                return projectNativeSkillCatalog(context.agent.id, result);
                            },
                        }
                        : {}),
                }
                : {}),
            ...(directFacets.capabilities.usageLimitRecovery?.active && liveUsageLimitRecovery
                ? {
                    ...(directFacets.capabilities.usageLimitRecovery.active.includes('checkNow')
                        ? {
                            async checkUsageLimitRecoveryNow(request: Readonly<{
                                sessionId: string;
                                agentId?: string;
                                resumePromptMode?: 'standard' | 'off' | 'custom';
                            }>) {
                                if (activeControlUnavailable()) {
                                    return projectNativeUsageLimitRecoveryResult({
                                        status: 'unavailable',
                                        diagnostic: {
                                            code: 'native_usage_limit_recovery_unavailable',
                                            severity: 'error',
                                        },
                                        retryable: true,
                                    });
                                }
                                const context = createControlContext('active');
                                const result = await liveUsageLimitRecovery.execute({
                                    kind: 'checkNow',
                                    ...(request.resumePromptMode
                                        ? { resumePromptMode: request.resumePromptMode }
                                        : {}),
                                }, context, { signal: context.signal });
                                return projectNativeUsageLimitRecoveryResult(result);
                            },
                        }
                        : {}),
                    ...(directFacets.capabilities.usageLimitRecovery.active.includes('consumeResetCredit')
                        ? {
                            async consumeUsageLimitResetCredit(request: Readonly<{
                                sessionId: string;
                                agentId?: string;
                                issueFingerprint?: string;
                                resumePromptMode?: 'standard' | 'off' | 'custom';
                            }>) {
                                if (activeControlUnavailable()) {
                                    return projectNativeUsageLimitRecoveryResult({
                                        status: 'unavailable',
                                        diagnostic: {
                                            code: 'native_usage_limit_recovery_unavailable',
                                            severity: 'error',
                                        },
                                        retryable: true,
                                    });
                                }
                                const context = createControlContext('active');
                                if (!request.issueFingerprint) {
                                    return directControlFailureResult({
                                        status: 'rejected',
                                        diagnostic: { code: 'usage_limit_issue_fingerprint_required' },
                                    });
                                }
                                const result = await liveUsageLimitRecovery.execute({
                                    kind: 'consumeResetCredit',
                                    issueFingerprint: request.issueFingerprint,
                                }, context, { signal: context.signal });
                                return projectNativeUsageLimitRecoveryResult(result);
                            },
                        }
                        : {}),
                }
                : {}),
        })
        : Object.freeze({});
    const compaction = directFacets?.compaction;
    // Stop reaches a compaction through this signal: it runs without a turn to cancel.
    let compactionStop = new AbortController();
    const compact: AgentSessionRuntime['compact'] = compaction?.compact
        ? async (request, options) => {
            if (disposeStarted || invariant.read().runtimeEnded) {
                throw new Error('Native Agent runtime is ended, disposing, or disposed');
            }
            ensureSubscription();
            return await compaction.compact!(request, {
                signal: options?.signal ? AbortSignal.any([options.signal, compactionStop.signal]) : compactionStop.signal,
            });
        }
        : undefined;
    const manageHooks = session.managedSessionHooks && host.bindManagedSessionHooks?.({
        sessionId: expectedSessionId,
        operations: session.managedSessionHooks,
    });
    const manageSessionHooks: NativeSessionOperations['manageSessionHooks'] = manageHooks
        ? async (request, options) => {
            if (activeControlUnavailable()) return { ok: false, diagnostic: { code: 'session_unavailable', retryable: false } };
            const signal = options?.signal
                ? AbortSignal.any([options.signal, controls.signal])
                : controls.signal;
            return await manageHooks(request, { signal });
        }
        : undefined;
    const controlNativeSubagent: NativeSessionOperations['controlNativeSubagent'] = session.controlNativeSubagent
        ? async (request, options) => {
            if (activeControlUnavailable()) return { status: 'unavailable' };
            return await session.controlNativeSubagent!(request, options);
        }
        : undefined;
    const cloudTranscript = directFacets?.createCloudTranscriptProjection && session.readCloudTranscript
        ? createCloudTranscriptObservation({
            ...directFacets.createCloudTranscriptProjection(),
            accountKey: JSON.stringify([directFacets.context.agent.id, directFacets.connectedAccounts.map(selection => selection.account)]),
            lifetime: controls.signal,
            readCloudTranscript: session.readCloudTranscript.bind(session),
            observeTerminalTurn: (event) => {
                if (!activeControlUnavailable() && invariant.read().activeTurnId === event.turnId) {
                    observeNativeEvent(event);
                }
            },
        }) : undefined;
    followCloudTurn = (turnId) => {
        const intervalMs = session.cloudTranscriptReadingIntervalMs;
        if (!cloudTranscript || intervalMs === undefined) return;
        const controller = new AbortController();
        followedCloudTurn = { turnId, controller };
        void cloudTranscript.followTurn(intervalMs, controller.signal, () => {
            host.logger.warn('[NativeAgentSession] reading a running cloud Turn failed', { code: 'cloud_turn_reading_failed' });
        }, session.cloudTranscriptReadingSpacingMs);
    };
    const observeCloudTranscript: NativeSessionOperations['observeCloudTranscript'] =
        !directFacets?.createCloudTranscriptProjection ? undefined
            : cloudTranscript ? cloudTranscript.observe : async () => ({ status: 'unsupported', code: 'unsupported_operation' });
    const operations: NativeSessionOperations = Object.freeze({
        ...directHostControls,
        ...(observeCloudTranscript ? { observeCloudTranscript } : {}),
        ...(session.takeUpCloudTurn ? { takeUpCloudTurn: session.takeUpCloudTurn.bind(session) } : {}),
        ...(manageSessionHooks ? { manageSessionHooks } : {}),
        ...(controlNativeSubagent ? { controlNativeSubagent } : {}),
        ...(session.runtimeAuth ? { runtimeAuth: session.runtimeAuth } : {}),
        admitAgentSessionRealtimeInput(input) {
            const caller = AgentStartSessionCallerV1Schema.safeParse(input.agentStartCaller);
            if (activeControlUnavailable() || input.signal.aborted || nativeRealtimeInput
                || !('realtimeConversation' in session) || session.realtimeConversation !== input.conversation
                || !caller.success || caller.data.sessionId !== expectedSessionId || caller.data.turnDepth !== 0) return null;
            const controller = new AbortController();
            const signal = AbortSignal.any([input.signal, controller.signal, controls.signal]);
            const admission = Object.freeze({ ...input.admission });
            const dispose = () => {
                if (nativeRealtimeInput?.admission === admission) {
                    nativeRealtimeInput = null;
                    if (activeTurnAuthority?.admitted.nativeRealtimeAdmission === admission) activeTurnAuthority = null;
                }
                input.signal.removeEventListener('abort', dispose);
                controller.abort();
            };
            nativeRealtimeInput = Object.freeze({ admission, agentStartCaller: Object.freeze({ ...caller.data }), signal, dispose });
            input.signal.addEventListener('abort', dispose, { once: true });
            if (input.signal.aborted) dispose();
            return Object.freeze({ signal, dispose });
        },
        readAgentSessionRealtimeConversation: () => {
            if (activeControlUnavailable() || !('realtimeConversation' in session) || session.realtimeConversation == null) return null;
            // Called only after Voice admits the matching contribution. Keep
            // SDK validation here, where the actual native Session is owned.
            return assertAgentSessionRealtimeRuntime(session).realtimeConversation;
        },
        isProviderNativeCommand(prompt: string) {
            const commandName = readLeadingSlashCommandName(prompt);
            return commandName !== null && providerNativeCommandNames.has(commandName);
        },
        ...(publications
            ? {
                models: Object.freeze({
                    read: () => projectModelSnapshot(publications.modelsSource.read()),
                    subscribe: (listener: (snapshot: AgentSessionModelsSnapshot) => void) =>
                        publications.modelsSource.subscribe(snapshot => listener(projectModelSnapshot(snapshot))),
                }),
                modes: publications.modesSource,
                supportsInFlightSteer: () => declaredSteer && (
                    publications.readActiveInputBinding() !== null || readRuntimeSteerSupport()
                ),
                isTurnInFlight: () => {
                    try {
                        return publications.readActiveInputBinding()?.isTurnInFlight() ?? (invariant.read().activeTurnId ?? readPendingNewTurnId()) !== null;
                    } catch {
                        return false;
                    }
                },
                canSteerPrompt: (message?: RuntimeSteerCandidate) => {
                    try {
                        return (publications.readActiveInputBinding()?.canSteer() ?? isRuntimeSteerAvailable())
                            && (!message || resolveActiveSteerAuthority(message) !== null);
                    } catch {
                        return false;
                    }
                },
                canInterruptForPendingInput: () => {
                    try {
                        return publications.readActiveInputBinding()?.canInterruptForPendingInput?.() !== false;
                    } catch {
                        return false;
                    }
                },
                notifyPromptQueuedDuringTurn: () => {
                    try {
                        publications.readActiveInputBinding()?.onPromptQueued();
                    } catch {
                        // Queue ownership cannot be corrupted by a provider notification failure.
                    }
                },
                async applyConfigDeltaInFlight(delta: Readonly<{ permissionMode: string }>) {
                    const binding = publications.readActiveInputBinding();
                    const permissionIntent = parsePermissionIntentAlias(delta.permissionMode);
                    if (!binding || !permissionIntent) {
                        return {
                            status: 'unsupported' as const,
                            reason: binding
                                ? 'native_agent_permission_intent_invalid'
                                : 'native_agent_active_input_unavailable',
                        };
                    }
                    try {
                        return await binding.applyPermissionIntentDuringTurn(permissionIntent);
                    } catch (error) {
                        return {
                            status: 'failed' as const,
                            reason: error instanceof Error ? error.message : 'native_agent_in_flight_configuration_failed',
                        };
                    }
                },
                async clearTerminalComposer(request: Readonly<{
                    sessionId: string;
                    expectedStateAtMs?: number;
                }>) {
                    const binding = publications.readActiveInputBinding();
                    if (request.sessionId !== expectedSessionId || !binding) {
                        return {
                            ok: false as const,
                            status: 'unsupported' as const,
                            sessionId: expectedSessionId,
                            errorCode: 'unsupported_session_runtime_method',
                            error: request.sessionId !== expectedSessionId
                                ? 'native_agent_terminal_composer_session_mismatch'
                                : 'native_agent_active_input_unavailable',
                        };
                    }
                    try {
                        const result = await binding.clearTerminalComposer({
                            ...(request.expectedStateAtMs === undefined
                                ? {}
                                : { expectedStateAtMs: request.expectedStateAtMs }),
                        });
                        return { ...result, sessionId: expectedSessionId };
                    } catch (error) {
                        return {
                            ok: false as const,
                            status: 'failed' as const,
                            sessionId: expectedSessionId,
                            errorCode: 'native_agent_terminal_composer_clear_failed',
                            error: error instanceof Error ? error.message : 'native_agent_terminal_composer_clear_failed',
                        };
                    }
                },
                async interruptPendingInputAndRun(request: Readonly<{
                    sessionId: string;
                    localId: string;
                    expectedStateAtMs?: number;
                }>) {
                    const binding = publications.readActiveInputBinding();
                    if (request.sessionId !== expectedSessionId || !binding) {
                        return {
                            ok: false as const,
                            status: 'unsupported' as const,
                            sessionId: expectedSessionId,
                            localId: request.localId,
                            errorCode: 'unsupported_session_runtime_method',
                            error: 'native_agent_active_input_unavailable',
                        };
                    }
                    try {
                        const result = await binding.interruptPendingInputAndRun({
                            localId: request.localId,
                            ...(request.expectedStateAtMs === undefined
                                ? {}
                                : { expectedStateAtMs: request.expectedStateAtMs }),
                        });
                        return { ...(result as Record<string, unknown>), sessionId: expectedSessionId, localId: request.localId };
                    } catch (error) {
                        return {
                            ok: false as const,
                            status: 'interrupt_failed' as const,
                            sessionId: expectedSessionId,
                            localId: request.localId,
                            error: error instanceof Error ? error.message : 'native_agent_pending_input_interrupt_failed',
                        };
                    }
                },
            }
            : {}),
        beginTurnLifecycle() {
            if (disposeStarted) return;
            ensureTurnCompletion();
        },
        setOnRollbackBoundary(handler) {
            onRollbackBoundary = handler ?? undefined;
        },
        readActiveTurnPermissionWitness() {
            const witness = readActiveTurnAdmissionWitness();
            return witness
                ? Object.freeze({
                    turnId: witness.turnId,
                    ...(witness.causalPermissionAuthority
                        ? { causalPermissionAuthority: witness.causalPermissionAuthority }
                        : {}),
                })
                : null;
        },
        readActiveTurnInputId() {
            return readActiveTurnAdmissionWitness()?.inputId ?? null;
        },
        readTurnStartingInputId(turnId: string) {
            return rollbackTurns.find((turn) => turn.turnId === turnId)?.localId ?? null;
        },
        readActiveTurnAdmissionWitness,
        readCurrentTurnAuthorityInput,
        subscribeRuntimeEvents(handler) {
            if (disposeStarted) return () => undefined;
            const refreshCurrentSnapshot = listeners.size === 0 && subscription !== null;
            const providerIdentity = refreshCurrentSnapshot ? lastProviderSessionEvent : null;
            listeners.add(handler);
            if (refreshCurrentSnapshot) {
                subscription?.dispose();
                subscription = null;
            }
            ensureSubscription();
            // An earlier control may have demanded the initial identity with
            // no transcript listener. Replay that accepted snapshot, without
            // re-admitting it as a new native event or losing it on re-watch.
            if (providerIdentity && providerIdentity === lastProviderSessionEvent) {
                publishCanonicalEvent?.(providerIdentity);
            }
            return () => listeners.delete(handler);
        },
        async sendTurnPrompt(prompt: string, meta?: RuntimeTurnPromptMeta): Promise<void> {
            const preparationStartedAt = performance.now();
            const fallbackTurnId = meta?.turnId
                || `native-turn-${runtimeIncarnationId}-${++nativeTurnOrdinal}`;
            const correlation = resolveNativeInputCorrelation(meta, 'newTurn', fallbackTurnId, expectedSessionId);
            if (!correlation) {
                throw new Error('Native Agent runtime delivery requires exactly one Queue localId');
            }
            if (disposeStarted) {
                throw new Error('Native Agent runtime is ended, disposing, or disposed');
            }
            if (invariant.read().runtimeEnded) {
                const error = createNativeAgentRuntimeEndedError(runtimeEndedIssue);
                ensureTurnCompletion();
                settleTurnCompletion(undefined, error);
                throw error;
            }
            const structuredInput = parseNativeStructuredInput(meta);
            const admissionWitness = createNativeAgentTurnAdmissionWitness(correlation);
            ensureTurnCompletion();
            ensureSubscription();
            prepareInputCorrelation(correlation.inputId);
            const admissionAbortController = new AbortController();
            const pendingCorrelation = Object.freeze({
                ...correlation,
                admissionAbortController,
            });
            inputCorrelations.set(
                correlation.inputId,
                pendingCorrelation,
            );
            return await inputDispatch.inLock(async () => {
                const phaseIdentity = { sessionId: expectedSessionId, localId: correlation.inputId };
                host.logger.infoFile('[NativeAgentSession] Turn phase', { ...phaseIdentity, phase: 'input_dispatch_lock_acquired' });
                try {
                    const binding = publications?.readActiveInputBinding();
                    // A turn-neutral control may acknowledge before its native
                    // query releases transport. Keep Queue custody in the host.
                    if (!disposeStarted && !invariant.read().runtimeEnded
                        && inputCorrelations.get(correlation.inputId) === pendingCorrelation
                        && binding?.waitForInputReady) {
                        const signal = admissionAbortController.signal;
                        signal.throwIfAborted();
                        const readiness = binding.waitForInputReady();
                        await new Promise<void>((resolve, reject) => {
                            const onAbort = () => {
                                signal.removeEventListener('abort', onAbort);
                                reject(signal.reason);
                            };
                            signal.addEventListener('abort', onAbort, { once: true });
                            readiness.then(() => {
                                signal.removeEventListener('abort', onAbort);
                                resolve();
                            }, error => {
                                signal.removeEventListener('abort', onAbort);
                                reject(error);
                            });
                            if (signal.aborted) onAbort();
                        });
                    }
                    // Queue retirement and Stop must still find an input while a native
                    // Goal holds dispatch. Recheck custody before authorization/effects.
                    if (disposeStarted || invariant.read().runtimeEnded
                        || inputCorrelations.get(correlation.inputId) !== pendingCorrelation) {
                        throw admissionAbortController.signal.reason
                            ?? new Error('Native Agent runtime delivery was retired before dispatch');
                    }
                    host.logger.infoFile('[NativeAgentSession] Turn phase', { ...phaseIdentity, phase: 'input_readiness_resolved' });
                    ensureTurnCompletion();
                    if (authorizeNewTurn) {
                        const signal = admissionAbortController.signal;
                        host.logger.infoFile('[NativeAgentSession] Turn phase', { ...phaseIdentity, phase: 'turn_authorization_requested' });
                        try {
                            const result = await authorizeNewTurn(
                                admissionWitness,
                                Object.freeze({ signal }),
                            );
                            signal.throwIfAborted();
                            host.logger.infoFile('[NativeAgentSession] Turn phase', { ...phaseIdentity,
                                phase: 'turn_authorization_settled', outcomeCode: result.status });
                        } catch (error) {
                            const cause = readSessionRuntimeFailureCause(error, 'turn_start');
                            host.logger.infoFile('[NativeAgentSession] Turn phase', { ...phaseIdentity,
                                phase: 'turn_authorization_settled', outcomeCode: cause?.code ?? cause?.actionCause?.errorCode
                                    ?? readActionErrorCodeV1(error) ?? (signal.aborted ? 'aborted' : 'action_failed') });
                            throw error;
                        } finally {
                            // This input isn't let in while the Agent's own turn runs, which keeps its own limits.
                            if (selfStartedTurn && selfStartedTurn.turnId === invariant.read().activeTurnId) {
                                interactionLifecycle?.onSelfStartedTurn?.(selfStartedTurn.turnId, selfStartedTurn.limit);
                                admitLater(continuationTurnAuthority?.admitted);
                            }
                        }
                    }
                    const signal = admissionAbortController.signal;
                    for (;;) {
                        signal.throwIfAborted();
                        const activeTurnId = invariant.read().activeTurnId;
                        // Recovery continues the same dispatched input. A second
                        // input can be refused while the first one still owns the turn.
                        if (activeTurnId !== null && activeTurnId === turnCompletion?.dispatchedInput?.turnId) {
                            emitDeliveryOutcome({
                                type: 'input-rejected',
                                localInputId: correlation.inputId,
                                userMessageSeq: correlation.userMessageSeq,
                                ...(correlation.userMessageSeqs
                                    ? { userMessageSeqs: correlation.userMessageSeqs }
                                    : {}),
                                diagnostic: { code: 'agent_runtime_turn_already_active', severity: 'warning' },
                                retryable: true,
                            });
                            throw new Error('Native Agent runtime already has an active turn');
                        }
                        // A report may start during admission. Wait for its
                        // terminal and any terminal publication already underway.
                        if (activeTurnId === null
                            && (!turnCompletion || turnCompletion.settled || turnCompletion.observedTurnIds.size === 0)) break;
                        const completion = ensureTurnCompletion();
                        await new Promise<void>((resolve, reject) => {
                            const onAbort = () => {
                                completion.waiters.delete(waiter);
                                reject(signal.reason);
                            };
                            const finish = () => {
                                signal.removeEventListener('abort', onAbort);
                                resolve();
                            };
                            const waiter = { resolve: finish, reject: finish, cancelDeadline: null };
                            completion.waiters.add(waiter);
                            signal.addEventListener('abort', onAbort, { once: true });
                        });
                    }
                } catch (error) {
                    const resetBeforeEffect = host.isStaleTeamEndpointAdmissionRefusal?.(error);
                    if (host.classifyNativeAgentSessionEffectBoundaryError?.(error) === 'authority_unavailable_before_effect'
                        && !meta?.hostRetainsInputOnAdmissionFailure?.(error)) {
                        emitDeliveryOutcome({
                            type: 'input-rejected-before-provider',
                            localInputId: correlation.inputId,
                            userMessageSeq: correlation.userMessageSeq,
                            ...(correlation.userMessageSeqs
                                ? { userMessageSeqs: correlation.userMessageSeqs }
                                : {}),
                            reason: resetBeforeEffect ? 'team_credential_binding_not_current' : 'provider_unavailable_before_acceptance',
                            diagnostic: {
                                code: resetBeforeEffect ? 'team_credential_binding_not_current' : 'daemon_turn_admission_unavailable',
                                severity: 'error',
                            },
                            retryable: !resetBeforeEffect,
                            retireLocalCustodyAfterDurableBlock: true,
                        });
                    }
                    if (inputCorrelations.get(correlation.inputId) === pendingCorrelation) {
                        inputCorrelations.delete(correlation.inputId);
                    }
                    settleUnstartedTurn();
                    throw error;
                }
                if (
                    inputCorrelations.get(correlation.inputId)
                        !== pendingCorrelation
                ) {
                    throw admissionAbortController.signal.reason
                        ?? new DOMException(
                            'Native Agent runtime delivery was cancelled before admission',
                            'AbortError',
                        );
                }
                let requestAttribution = usagePublisher?.captureRequestAttribution?.(correlation.turnId);
                // The service, not the Agent or Session metadata, classifies the
                // actual admitted credential. Multiple possible upstream Accounts
                // cannot establish which one served this turn.
                const selections = directFacets?.connectedAccounts ?? [];
                const selection = selections[0];
                if (!requestAttribution && !directFacets?.readAppliedTeamCredentialModel?.()
                    && selection?.usageAccountScope !== undefined
                    && selections.every(candidate => candidate.account.service.pluginId === selection.account.service.pluginId
                        && candidate.account.service.localId === selection.account.service.localId
                        && candidate.account.accountId === selection.account.accountId
                        && candidate.usageAccountScope === selection.usageAccountScope)) {
                    requestAttribution = { v: 1, turnId: correlation.turnId, source: {
                        kind: 'native', connectedAccount: { service: { ...selection.account.service }, accountId: selection.account.accountId },
                        ...(selection.usageAccountScope === 'unknown' ? {} : { accountScope: selection.usageAccountScope }),
                    } };
                } else if (!requestAttribution && !directFacets?.readAppliedTeamCredentialModel?.()
                    && selections.some(candidate => candidate.usageAccountScope === 'workspace')) {
                    // Unknown selection among workspace candidates must remain
                    // excluded; it cannot become unknown/countable public usage.
                    requestAttribution = { v: 1, turnId: correlation.turnId,
                        source: { kind: 'native', connectedAccount: null, accountScope: 'workspace' } };
                }
                inputCorrelations.set(correlation.inputId, { ...correlation, requestAttribution });
                activeTurnAuthority = { admitted: admissionWitness };
                const sendStartedAt = performance.now();
                firstAssistantTextTiming = { turnId: correlation.turnId, localId: correlation.inputId,
                    startedAt: sendStartedAt };
                host.logger.infoFile('[NativeAgentSession] Turn phase', {
                    phase: 'send_entered', sessionId: expectedSessionId,
                    turnId: correlation.turnId, localId: correlation.inputId,
                    durationMs: Math.round(sendStartedAt - preparationStartedAt),
                });
                const completion = ensureTurnCompletion();
                // A late answer may arrive after the next send. Only the
                // dispatched turn can complete that send's wait.
                const dispatchedInput = { inputId: correlation.inputId, turnId: correlation.turnId, admitted: false };
                completion.dispatchedInput = dispatchedInput;
                let result: Awaited<ReturnType<AgentSessionRuntime['send']>>;
                try {
                    const request = createNativeAgentInputRequest(
                        correlation,
                        {
                            text: prompt,
                            ...(structuredInput === undefined ? {} : { structuredInput }),
                            ...(meta?.outputSchema === undefined ? {} : { outputSchema: meta.outputSchema }),
                        },
                        { kind: 'newTurn', turnId: correlation.turnId },
                        correlation.causalPermissionAuthority
                            ? copyCausalPermissionAuthorityForNativeRuntime(correlation.causalPermissionAuthority)
                            : undefined,
                    );
                    meta?.onBeforeProviderSend?.();
                    result = await session.send(meta?.[nativePendingVerifiedPresentOwner] === true
                        ? { ...request, verifiedPresentOwner: true }
                        : request);
                    host.logger.infoFile('[NativeAgentSession] Turn phase', {
                        phase: 'send_returned', sessionId: expectedSessionId,
                        turnId: correlation.turnId, localId: correlation.inputId, status: result.status,
                        ...(result.status !== 'admitted' ? {
                            diagnosticCode: result.diagnostic.code,
                            ...('retryable' in result ? { retryable: result.retryable } : {}),
                        } : {}),
                        durationMs: Math.round(performance.now() - sendStartedAt),
                    });
                } catch (error) {
                    if (rejectedInputIds.has(correlation.inputId)) {
                        throw createRuntimeTurnFailureAlreadySurfacedError({ message: error instanceof Error ? error.message : 'Native Agent refused the prompt' });
                    }
                    if (!acceptedInputIds.has(correlation.inputId) && !uncertainInputIds.has(correlation.inputId)) {
                        uncertainInputIds.add(correlation.inputId);
                        if (
                            activeTurnAuthority?.admitted.inputId
                            === correlation.inputId
                        ) {
                            activeTurnAuthority = null;
                        }
                        emitDeliveryOutcome({
                            type: 'input-custody-unknown',
                            localInputId: correlation.inputId,
                            userMessageSeq: correlation.userMessageSeq,
                            ...(correlation.userMessageSeqs ? { userMessageSeqs: correlation.userMessageSeqs } : {}),
                            issue: {
                                code: 'native_send_outcome_unknown',
                                severity: 'error',
                            },
                        });
                    }
                    settleUnstartedUnknownSend(correlation.inputId);
                    throw error;
                }
                if (result.status === 'admitted') {
                    dispatchedInput.admitted = true;
                    settleUnstartedUnknownSend(correlation.inputId);
                }
                if (result.status !== 'admitted') {
                    if (rejectedInputIds.has(correlation.inputId)) {
                        throw createRuntimeTurnFailureAlreadySurfacedError({ message: diagnosticMessage(result.diagnostic) });
                    }
                    if (activeTurnAuthority?.admitted.inputId === correlation.inputId) {
                        activeTurnAuthority = null;
                    }
                    if (
                        !acceptedInputIds.has(correlation.inputId)
                        && !uncertainInputIds.has(correlation.inputId)
                    ) {
                        rejectedInputIds.add(correlation.inputId);
                        uncertainInputIds.delete(correlation.inputId);
                        emitDeliveryOutcome({
                            type: 'input-rejected',
                            localInputId: correlation.inputId,
                            userMessageSeq: correlation.userMessageSeq,
                            ...(correlation.userMessageSeqs ? { userMessageSeqs: correlation.userMessageSeqs } : {}),
                            diagnostic: result.diagnostic,
                            retryable: result.retryable,
                        });
                        settleUnstartedTurn(correlation.inputId);
                        if (result.status === 'rejected') {
                            throw new RuntimeInputRejectionError({
                                kind: 'input-rejected', sessionId: expectedSessionId, emittedAtMs: Date.now(),
                                inputIds: [correlation.inputId], diagnostic: result.diagnostic, retryable: result.retryable,
                            });
                        }
                    }
                    throw new Error(
                        `Native Agent runtime rejected prompt with status '${result.status}': ${
                            diagnosticMessage(result.diagnostic)
                        }`,
                    );
                }
            });
        },
        async steerInFlightTurn(message: string, meta?: RuntimeTurnPromptMeta): Promise<void> {
            const activeTurnId = invariant.read().activeTurnId ?? readPendingNewTurnId();
            if (!activeTurnId) {
                const inputId = resolveSingleNativeInputId(meta);
                throw inputId ? steerRequiresOwnTurn(inputId) : new Error('Native Agent runtime delivery requires exactly one Queue localId');
            }
            const correlation = resolveNativeInputCorrelation(
                meta ? { ...meta, turnId: activeTurnId } : { turnId: activeTurnId },
                'steer',
                activeTurnId,
                expectedSessionId,
            );
            if (!correlation) {
                throw new Error('Native Agent runtime delivery requires exactly one Queue localId');
            }
            if (disposeStarted || invariant.read().runtimeEnded) {
                throw new Error('Native Agent runtime is ended, disposing, or disposed');
            }
            const structuredInput = parseNativeStructuredInput(meta);
            ensureTurnCompletion();
            ensureSubscription();
            prepareInputCorrelation(correlation.inputId);
            const resolved = resolveActiveSteerAuthority({ ...correlation, localId: correlation.inputId });
            if (resolved === null) throw steerRequiresOwnTurn(correlation.inputId);
            const authority = resolved.permissionAuthority;
            inputCorrelations.set(correlation.inputId, Object.freeze({
                ...correlation,
                authorityInputId: resolved.inputId,
                ...(authority ? { causalPermissionAuthority: authority } : {}),
            }));
            let result: Awaited<ReturnType<AgentSessionRuntime['send']>>;
            try {
                const request = createNativeAgentInputRequest(
                    correlation,
                    {
                        text: message,
                        ...(structuredInput === undefined ? {} : { structuredInput }),
                        ...(meta?.outputSchema === undefined ? {} : { outputSchema: meta.outputSchema }),
                    },
                    { kind: 'steer', turnId: activeTurnId },
                    authority ? copyCausalPermissionAuthorityForNativeRuntime(authority) : undefined,
                );
                result = await session.send(meta?.[nativePendingVerifiedPresentOwner] === true
                    ? { ...request, verifiedPresentOwner: true }
                    : request);
            } catch (error) {
                if (!acceptedInputIds.has(correlation.inputId) && !uncertainInputIds.has(correlation.inputId)) {
                    uncertainInputIds.add(correlation.inputId);
                    emitDeliveryOutcome({
                        type: 'input-custody-unknown',
                        localInputId: correlation.inputId,
                        userMessageSeq: correlation.userMessageSeq,
                        ...(correlation.userMessageSeqs ? { userMessageSeqs: correlation.userMessageSeqs } : {}),
                        issue: {
                            code: 'native_send_outcome_unknown',
                            severity: 'error',
                        },
                    });
                }
                throw error;
            }
            if (result.status !== 'admitted') {
                if (result.status === 'rejected' && result.diagnostic.code === STEER_REQUIRES_OWN_TURN) {
                    inputCorrelations.delete(correlation.inputId);
                    throw steerRequiresOwnTurn(correlation.inputId);
                }
                if (
                    !acceptedInputIds.has(correlation.inputId)
                    && !rejectedInputIds.has(correlation.inputId)
                    && !uncertainInputIds.has(correlation.inputId)
                ) {
                    rejectedInputIds.add(correlation.inputId);
                    emitDeliveryOutcome({
                        type: 'input-rejected',
                        localInputId: correlation.inputId,
                        userMessageSeq: correlation.userMessageSeq,
                        ...(correlation.userMessageSeqs ? { userMessageSeqs: correlation.userMessageSeqs } : {}),
                        diagnostic: result.diagnostic,
                        retryable: result.retryable,
                    });
                }
                if (result.status === 'rejected') {
                    throw new RuntimeInputRejectionError({
                        kind: 'input-rejected', sessionId: expectedSessionId, emittedAtMs: Date.now(),
                        inputIds: [correlation.inputId], diagnostic: result.diagnostic, retryable: result.retryable,
                    });
                }
                throw new Error(
                    `Native Agent runtime rejected steer with status '${result.status}': ${
                        diagnosticMessage(result.diagnostic)
                    }`,
                );
            }
        },
        async waitForTurnCompletion(opts?: RuntimeTurnCompletionOptions): Promise<void> {
            const completion = turnCompletion ?? ensureTurnCompletion();
            if (completion.settled) {
                if (completion.error) throw completion.error;
                return;
            }
            const requestedTimeoutMs = opts?.timeoutMs;
            const timeoutMs = requestedTimeoutMs === null
                ? null
                : (
                    typeof requestedTimeoutMs === 'number' && Number.isFinite(requestedTimeoutMs)
                        ? Math.max(0, Math.trunc(requestedTimeoutMs))
                        : null
                );
            await new Promise<void>((resolve, reject) => {
                const waiter = {
                    resolve: () => {
                        completion.waiters.delete(waiter);
                        resolve();
                    },
                    reject: (error: Error) => {
                        completion.waiters.delete(waiter);
                        reject(error);
                    },
                    cancelDeadline: null as (() => void) | null,
                };
                completion.waiters.add(waiter);
                if (timeoutMs !== null) {
                    waiter.cancelDeadline = armDeadlineTimer(Date.now() + timeoutMs, () => {
                        completion.waiters.delete(waiter);
                        const turnIds = [...completion.observedTurnIds];
                        reject(
                            new Error(
                                `Native Agent session turn did not complete within ${timeoutMs}ms${
                                    turnIds.length > 0 ? ` (${turnIds.join(', ')})` : ''
                                }`,
                            ),
                        );
                    }, { unref: true });
                }
            });
        },
        ...(typeof session.prepareTerminalPresentation === 'function'
            ? {
                async prepareTerminalPresentation(request: Parameters<NonNullable<AgentSessionRuntime['prepareTerminalPresentation']>>[0]) {
                    return await session.prepareTerminalPresentation!(request);
                },
            }
            : {}),
        ...(typeof session.observeTerminalExecution === 'function' ? {
            async observeTerminalExecution(input: Parameters<NonNullable<AgentSessionRuntime['observeTerminalExecution']>>[0]) {
                await session.observeTerminalExecution!(input);
            },
        } : {}),
        readSessionIdentity() {
            return { sessionId: invariant.read().providerSessionId };
        },
        ...(session.describeExternalTranscriptSource && {
            describeExternalTranscriptSource: (identity: Parameters<NonNullable<AgentSessionRuntime['describeExternalTranscriptSource']>>[0]) =>
                session.describeExternalTranscriptSource!(identity),
        }),
        canStartNewTurn() {
            const state = invariant.read();
            return controls.delivery.includes('newTurn')
                && !disposeStarted
                && !controls.signal.aborted
                && !state.runtimeEnded
                && state.activeTurnId === null
                && ![...inputCorrelations.values()].some(isPendingNewTurn);
        },
        setOnPromptDeliveryOutcome(handler) {
            deliveryOutcomeHandler = handler;
        },
        setSelfStartedTurnLimit(limit, readTypedInTerminal, readTurnWithoutCause) {
            limitSelfStartedTurn = limit;
            typedInTerminal = readTypedInTerminal;
            turnWithoutCause = readTurnWithoutCause;
        },
        async updateSessionRuntimeConfig(update) {
            const reportOutcome = (
                outcome: RuntimeConfigUpdateOutcomeV1,
                diagnosticCode?: string,
                nativeStatus?: string,
            ): RuntimeConfigUpdateOutcomeV1 => {
                if (update.workspaceWrites !== undefined && outcome.status !== 'applied') {
                    // Role preparation has a deliberately closed public refusal. Preserve
                    // the native cause privately without its message or configuration values.
                    host.logger.infoFile('[NativeAgentSession] Workspace policy preparation refused', {
                        sessionId: expectedSessionId,
                        workspaceWrites: update.workspaceWrites,
                        status: nativeStatus ?? outcome.status,
                        ...(diagnosticCode ? { diagnosticCode } : {}),
                    });
                }
                return outcome;
            };
            if (disposeStarted || invariant.read().runtimeEnded) {
                return reportOutcome({
                    status: 'failed',
                    reason: NATIVE_AGENT_RUNTIME_ENDED_CODE,
                }, NATIVE_AGENT_RUNTIME_ENDED_CODE);
            }
            if (!directFacets?.configuration.declared || !configuration) {
                const { permissionMode, configOption, ...otherUpdates } = update;
                const permissionIntent = parsePermissionIntentAlias(permissionMode);
                // The successful native open already received this permission intent.
                if (configuration && !('configOption' in update) && permissionIntent !== null && configuration.permissionIntent.value === permissionIntent
                    && Object.keys(otherUpdates).length === 0
                    && (!directFacets?.getWorkspaceWrites || directFacets.getWorkspaceWrites() === configuration.workspaceWrites)) {
                    return reportOutcome({ status: 'applied', timing: 'current_window' });
                }
                // A launch choice confirmed by the running model needs no live configuration call.
                if (configOption && permissionMode === undefined && Object.keys(otherUpdates).length === 0
                    && Object.is(configuration?.options[configOption.id]?.value, configOption.value)) {
                    const snapshot = publications?.modelsSource.read();
                    const model = snapshot?.currentModelId ? findCurrentSessionModel({
                        currentModelId: snapshot.currentModelId,
                        currentModel: snapshot.currentModel,
                        availableModels: snapshot.models ?? [],
                    }) : undefined;
                    if (model?.modelOptions?.some(option => option.id === configOption.id && Object.is(option.currentValue, configOption.value))) {
                        return reportOutcome({ status: 'applied', timing: 'current_window' });
                    }
                }
                return reportOutcome({
                    status: 'unsupported',
                    timing: 'not_applicable',
                    reason: 'native_agent_configuration_unsupported',
                }, 'native_agent_configuration_unsupported');
            }
            const { providerBinding: requestedBinding, ...controls } = update;
            // A model change repeats the Provider an Agent was just reopened with. Most Agents take it only when they open.
            const nextConfiguration = applyNativeAgentConfigurationUpdate(configuration,
                isDeepStrictEqual(requestedBinding, providerBinding) ? controls : update, directFacets.getWorkspaceWrites, providerBinding);
            if (isNativeAgentSessionModeUnavailable(nextConfiguration.snapshot, publications)) {
                return reportOutcome({ status: 'failed', reason: 'native_agent_session_mode_unavailable' }, 'native_agent_session_mode_unavailable');
            }
            if (nextConfiguration.snapshot.workspaceWrites === 'deny' && !supportsAgentWorkspaceWriteDenial(directFacets.capabilities)) {
                return reportOutcome({ status: 'failed', reason: 'role_policy_unenforceable' }, 'role_policy_unenforceable');
            }
            const result = await directFacets.configuration.updateConfiguration(
                nextConfiguration.request,
            );
            if (result.status === 'applied' || result.status === 'deferred') {
                configuration = nextConfiguration.snapshot;
                providerBinding = update.providerBinding ?? providerBinding;
            }
            return reportOutcome(toHostConfigurationOutcome(result), 'diagnostic' in result ? result.diagnostic.code : undefined, result.status);
        },
        ...(controls.cancellation.declared === false && controls.cancellation.explicitCancellationUnsupported
            ? { explicitTurnCancellationSupported: false } : {}),
        async cancelTurn(reason = 'user') {
            if (disposeStarted || invariant.read().runtimeEnded) return;
            ensureSubscription();
            const withdrawUnreadInput = (input: NativeInputCorrelation) => {
                inputCorrelations.delete(input.inputId);
                input.admissionAbortController?.abort(
                    new DOMException('Native Agent input stopped before dispatch', 'AbortError'),
                );
                emitDeliveryOutcome({
                    type: 'input-rejected',
                    localInputId: input.inputId,
                    userMessageSeq: input.userMessageSeq,
                    ...(input.userMessageSeqs ? { userMessageSeqs: input.userMessageSeqs } : {}),
                    diagnostic: { code: INPUT_STOPPED_BEFORE_READ, severity: 'warning' },
                    retryable: false,
                });
            };
            const startedTurnId = invariant.read().activeTurnId;
            const turnId = startedTurnId ?? readPendingNewTurnId();
            if (reason === 'user') {
                stopWaitingGoals();
                const waiting = startedTurnId
                    ? [...inputCorrelations.values()].find(correlation => isPendingNewTurn(correlation)
                        && correlation.turnId !== startedTurnId && correlation.admissionAbortController)
                    : undefined;
                if (waiting) withdrawUnreadInput(waiting);
            }
            if (turnCompletion) turnCompletion.cancelRequested ??= true;
            if (!turnId) {
                compactionStop.abort();
                compactionStop = new AbortController();
                const dispatchedInput = turnCompletion?.dispatchedInput;
                if (dispatchedInput) settleUnstartedUnknownSend(dispatchedInput.inputId);
                return;
            }
            const pendingAdmission = [...inputCorrelations.values()]
                .find((correlation) =>
                    correlation.deliveryKind === 'newTurn'
                    && correlation.turnId === turnId
                    && correlation.admissionAbortController
                );
            if (pendingAdmission) {
                withdrawUnreadInput(pendingAdmission);
                settleUnstartedTurn();
                return;
            }
            await requestTurnCancellation(turnId, reason, startedTurnId === turnId);
        },
        readSessionCompactionCapability: () => compaction?.capability ?? null,
        ...(compact ? { compact } : {}),
        ...(compaction?.capability?.manual === true && compact
            ? {
                async compactContext(command: string) {
                    const normalized = command.trim();
                    const instructions = normalized.replace(/^\/compact(?:\s+|$)/u, '').trim();
                    const stop = compactionStop.signal;
                    const result = await compact({
                        compactionId: `host-compact-${randomUUID()}`,
                        trigger: 'manual',
                        ...(instructions ? { instructions } : {}),
                    });
                    // The Agent reports a stopped compaction as cancelled; that is no failure of the command.
                    if (result.status !== 'admitted' && !stop.aborted) {
                        throw new Error('diagnostic' in result
                            ? diagnosticMessage(result.diagnostic)
                            : 'Native Agent compaction is unavailable');
                    }
                },
            }
            : {}),
        async resetOrDisposeRuntime(reason) {
            disposeStarted = true;
            laterAdmission?.abort.abort();
            nativeRealtimeInput?.dispose();
            disposePromise ??= Promise.resolve().then(async () => {
                // Native evidence is fenced as soon as retirement begins. Preserve
                // exact unresolved custody before native cleanup can block or fail.
                for (const correlation of inputCorrelations.values()) {
                    if (acceptedInputIds.has(correlation.inputId)) continue;
                    if (rejectedInputIds.has(correlation.inputId)) continue;
                    if (uncertainInputIds.has(correlation.inputId)) continue;
                    if (correlation.admissionAbortController) {
                        retireUndispatchedInput(correlation,
                            new Error('Native Agent runtime delivery was retired before dispatch'),
                        );
                        continue;
                    }
                    uncertainInputIds.add(correlation.inputId);
                    emitDeliveryOutcome({
                        type: 'input-custody-unknown',
                        localInputId: correlation.inputId,
                        userMessageSeq: correlation.userMessageSeq,
                        ...(correlation.userMessageSeqs ? { userMessageSeqs: correlation.userMessageSeqs } : {}),
                        issue: {
                            code: 'native_runtime_disposed_with_input_in_flight',
                            severity: 'warning',
                        },
                    });
                }
                try {
                    abortSessionScope?.();
                    try {
                        await session.dispose(reason);
                    } catch (error) {
                        throw sanitizeDisposeError
                            ? sanitizeDisposeError(error)
                            : error;
                    }
                } finally {
                    inputCorrelations.clear();
                    acceptedInputIds.clear();
                    rejectedInputIds.clear();
                    uncertainInputIds.clear();
                    pendingRollbackJoinByLocalId.clear();
                    pendingToolExecutions.clear();
                    unsubscribeCommittedUserMessageSeq?.();
                    unsubscribeCommittedUserMessageSeq = null;
                    unsubscribePendingProviderInputRetirement?.();
                    unsubscribePendingProviderInputRetirement = null;
                    invariant.fence();
                    // Retirement abandons unsettled publication without waiting on
                    // plugin cleanup or letting late settlement revive this scope.
                    // Settle current and future waits without manufacturing a
                    // provider terminal event or replacing an observed completion.
                    if (!turnCompletion) ensureTurnCompletion();
                    const disposedError = new Error('Native Agent session was disposed before turn completion');
                    disposedError.name = 'AbortError';
                    settleTurnCompletion(undefined, disposedError);
                    publishCanonicalEvent = null;
                    pendingEventPublication = null;
                    deliveryOutcomeHandler = null;
                    onRollbackBoundary = undefined;
                    subscription?.dispose();
                    subscription = null;
                    listeners.clear();
                }
            });
            const failures: unknown[] = [];
            const disposingNativeSession = disposePromise;
            try {
                await disposingNativeSession;
            } catch (error) {
                // A later explicit reset must retry failed native cleanup before
                // a successor can open, as runtime-scope cleanup already does.
                if (disposePromise === disposingNativeSession) disposePromise = null;
                failures.push(error);
            }
            if (!disposeRuntimeScopePromise) {
                const attempt = Promise.resolve().then(async () => {
                    await disposeRuntimeScope?.();
                });
                let trackedAttempt!: Promise<void>;
                trackedAttempt = attempt.catch((error: unknown) => {
                    if (disposeRuntimeScopePromise === trackedAttempt) {
                        disposeRuntimeScopePromise = null;
                    }
                    throw error;
                });
                disposeRuntimeScopePromise = trackedAttempt;
            }
            try {
                await disposeRuntimeScopePromise;
            } catch (error) {
                failures.push(error);
            }
            if (failures.length === 1) throw failures[0];
            if (failures.length > 1) {
                throw new AggregateError(
                    failures,
                    'Failed to dispose native Agent session',
                );
            }
        },
    });
    if (directFacets?.observeProviderSessionIdOnStartup) ensureSubscription();
    return { operations, activeControlUnavailable };
}
