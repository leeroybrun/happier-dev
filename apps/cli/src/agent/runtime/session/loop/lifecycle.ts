import { isFromAnotherPersonV1, type ActionRequestAttributionV1 } from '@happier-dev/protocol/actions/actionRequestAttributionV1';
import { readAccountIdFromToken } from '@/cloud/decodeJwtPayload';
import type { SessionLifecycleStateReason } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import { applySessionLifecycleExit, writeSessionOwnerRuntimeFacts, type PublishSessionOwnerRuntimeFacts } from '@/agent/runtime/identity/metadata/ownerRuntimeFacts';
import type { SessionBrokerApplicationFailureEvidence } from '@/providers/broker/sessionBrokerApplicationEvidence';
import { buildUsageLimitIssueFingerprint } from '@happier-dev/protocol/sessions/state/valueSchemas/usageLimitRecovery';
import { projectActionFailureCauseV1, readUnexpectedActionErrorDiagnosticV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { isForegroundTurnRuntimeTranscriptEvent, isSessionScopedRuntimeTranscriptEvent } from '@happier-dev/agent-session-host/runtimeTranscriptScope';
import { readNonBlankOpaqueIdentifier } from '@happier-dev/protocol/strings/opaqueIdentifier';
import { readSessionExplicitStopV1FromMetadata } from '@happier-dev/protocol/sessions/metadata/sessionExplicitStopV1';
import { buildBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { isRecord } from '@happier-dev/plugin-sdk';
import { SessionCompactRequestV1Schema } from '@happier-dev/protocol/sessions/control/index';
import { SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { readRpcErrorCode, RpcError } from '@happier-dev/protocol/rpcErrors';
import type { ManualCompactionQueue } from '@/agent/runtime/queueSpecialCommands';
import { validatePluginHookPayloadV1 } from '@happier-dev/protocol/plugins/hooks';
import type { AgentSessionRuntimeEvent, SessionTurnFactsV1, SessionRolePromptContextV1 } from '@happier-dev/protocol';
import type { render } from 'ink';
import type React from 'react';

import type { ApiClient } from '@/api/api';
import type { ApiSessionClient } from '@/api/session/sessionClient';
import type { SessionModelRef } from '@happier-dev/protocol/providers/selection/v2';
import type { RuntimeSessionTurnMutationV1 } from '@/api/session/client/transport/mutations/createRuntimeSessionClientDurableMutationOutbox';
import { createRegisteredSessionStateFieldMutation } from '@/api/session/client/transport/mutations/sessionClientDurableMutationTypes';
import type { ACPMessageData, ACPProvider } from '@/api/session/sessionMessageTypes';
import type { RegisterProviderAcceptedEffect } from '@happier-dev/agent-session-host/providerInputOutcome';
import { createKeyedStreamedTranscriptBridge } from '@/api/session/createKeyedStreamedTranscriptBridge';
import { acceptHeldSessionTerminalTurn, consumeAdoptedSessionTurn, hasExitingHeldSessionTranscript } from '@/subprocess/supervision/sessionHolder';
import { HOLDER_REPLAY_METADATA_KEY, type CommittedHolderReplayRow } from '@/api/session/streamedTranscriptWriter/holderReplayCoverage';
import { isTerminalSessionTurnMutationAction } from '@/api/session/sessionTurnStatusSnapshot';
import type { Metadata, PermissionMode } from '@/api/types';
import { cleanupBackendRunResources } from '@/agent/runtime/cleanupBackendRunResources';
import {
  createRuntimeOverrideSynchronizers,
  createRuntimeOverrideTarget,
  type RuntimeOverrideSynchronizers,
  type RuntimeOverrideTarget,
} from '@/agent/runtime/createRuntimeOverrideSynchronizers';
import { registerRunnerTerminationHandlers } from '@/agent/runtime/lifecycle/runnerTerminationHandlers';
import { onHostedSessionHandover, sessionProcessEnvironment } from '@/agent/runtime/lifecycle/hostedSessionScope';
import type { CapabilitySelectionSynchronizerInput } from '@/agent/runtime/capabilitySelectionSynchronizer';
import { classifyPrimarySessionRuntimeIssue } from '@/agent/runtime/session/errors/classifyPrimarySessionRuntimeIssue';
import { surfacePrimarySessionRuntimeIssue } from '@/agent/runtime/session/errors/surfacePrimarySessionRuntimeIssue';
import {
  runPermissionModePromptLoop,
  projectSessionComposerAttachmentDispatchInput,
  type PromptLoopPermissionHandler,
  type PermissionModePromptLoopTurnOperations,
  type PromptLoopOverrideSynchronizer,
  type PromptLoopBoundaryReason,
  type PromptLoopResetReason,
} from '@/agent/runtime/runPermissionModePromptLoop';
import { createReadyNotificationDispatcher, type ReadyNotificationTurnContext } from '@/agent/runtime/notifications/createReadyNotificationDispatcher';
import { sendReadyWithPushNotification } from '@/agent/runtime/notifications/sendReadyWithPushNotification';
import { resetAssistantTextSnapshotTurnScope, type AssistantTextSnapshotTurnScope } from '@/agent/runtime/turns/assistantTextSnapshotTurnScope';
import {
  resolveAgentCompositionPromptText,
} from '@/agent/prompting/coding/resolveEffectiveCodingPrompt';
import { createSessionPromptPlanResolver, type SessionPromptPlanResolver } from '@/agent/prompting/coding/sessionPromptPlan';
import type { InFlightSteerController } from '@/agent/runtime/permissions/bindModeQueue';
import type { UnsettledReplaySeedRetirement } from '@/agent/runtime/replaySeed/unsettledReplaySeedRetirement';
import { nameTurnStoppedByPerson } from '@/agent/runtime/session/turn/nameTurnStoppedByPerson';
import type { TurnRequester } from '@/agent/runtime/session/turn/turnRequester';
import { registerKillSessionHandler } from '@/rpc/handlers/killSession';
import type { MessageBuffer } from '@/ui/ink/messageBuffer';
import {
  resolveRemoteModeControlSurface,
  startRemoteModeStaticControl,
  type RemoteModeStaticControl,
} from '@/ui/remoteControl/remoteModeControl';
import { logger } from '@/ui/logger';
import type { StructuredInputCatalogReaders } from '@/agent/runtime/turns/resolveStructuredInputProviderContext';
import { resolveCliFeatureDecision } from '@/features/featureDecisionService';
import { readServerEnabledBit } from '@happier-dev/protocol/features/serverEnabledBit';
import { readAgentCatalogSnapshot } from '@/agent/catalog/snapshot';
import { findCatalogEntry, readDeclaredCatalogConnectedAccountServiceIds } from '@/agent/catalog/registry';
import { readAgentSessionCapabilities } from '@/plugins/projection/registry/agentContributionDefinition';
import { NormalizedToolTurnChangeTracker } from '@/agent/tools/diff/normalizedToolTurnChangeTracker';
import { createRepositoryCheckpointPromptLifecycle } from '@/agent/runtime/checkpoints/repositoryCheckpointPromptLifecycle';
import { repositoryCheckpointPhaseUnavailable } from '@/scm/checkpoints/repositoryCheckpointPhase';
import { notifyDaemonConnectedServiceRuntimeAuthFailure, notifyDaemonConnectedServiceTurnLifecycle } from '@/daemon/controlClient';
import { classifySelectedConnectedServiceRuntimeFailure } from '@/daemon/connectedServices/runtimeAuth/sanitizeConnectedServiceRuntimeFailureClassification';
import { reportConnectedServiceRuntimeAuthFailureToDaemon } from '@/daemon/connectedServices/runtimeAuth/reportConnectedServiceRuntimeAuthFailureToDaemon';
import { projectConnectedServiceRuntimeAuthRecoveryReport } from '@/daemon/connectedServices/runtimeAuth/projection/connectedServiceRuntimeAuthRecoverySessionEvent';
import { HAPPIER_CONNECTED_SERVICE_ACCESS_ENDS_AT_MS_ENV_KEY, HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY, readConnectedServiceChildSelectionsFromEnv } from '@/daemon/connectedServices/connectedServiceChildEnvironment';
import { MessageQueue2 } from '@/agent/runtime/modeMessageQueue';
import type {
  PermissionModeQueuedPrompt,
  PermissionModeQueuedPromptMode,
} from '@/agent/runtime/permissions/queuedPrompt';
import {
  resolveSessionPendingQueueDeliveryTiming,
} from '@/agent/runtime/session/input/pendingQueueDrainPolicy';
import { resolvePendingQueueHandoff } from '@/agent/runtime/mode/switching/pendingQueueHandoffOrchestrator';
import { createTerminalTurnStateMachine } from '@/agent/runtime/terminal/turnStateMachine';
import { mapRuntimeMessageToTerminalLifecycleObservation } from '@/agent/runtime/terminal/runtimeMessageObservationAdapter';
import {
  abortAndDisposeRunnerRuntime,
  requestExplicitRunnerStop,
  resolveRunnerRuntimeDisposalReason,
} from './runnerRuntimeDisposal';
import {
  createSessionTurnLifecycle,
} from '@/agent/runtime/session/turn/lifecycle';
import {
  createRuntimeTranscriptProjector,
  RuntimeTranscriptRequiredAdmissionError,
  type RuntimeTranscriptProjectionResult,
} from '@/agent/runtime/session/transcripts/projectRuntimeTranscriptEvent';
import {
  observeAgentStreamTokenThroughPluginHooks,
  resolveAgentCompositionThroughPluginHooks,
  transformAgentContextThroughPluginHooks,
  type AgentCompositionToolSelection,
} from '@/plugins/runtime/hooks/execution/dispatchAgentTurnHooks';
import type {
  DaemonAgentRuntimeTurnContributionsBridge,
} from '@/agent/runtime/session/process/agentRuntimeDaemonTurnContributionsBridge';
import type {
  HostSessionRuntimeConfig,
  HostSessionKeepAliveMode,
  HostSessionRuntimeHookRuntime,
  HostSessionRuntimeLoopApi,
  CanonicalHostSessionRuntimeRunOptions,
  HostSessionRuntimeSessionSwapStrategy,
} from '@/agent/runtime/session/loop/runHostSessionRuntime';
import {
  RuntimeInputRejectionError,
  type RuntimeTurnCancelReason,
  type RuntimeTurnDisposeReason,
  type RuntimeTurnOperations,
} from '@happier-dev/agent-session-host/runtimeTurnOperations';
import type { RemoteOnlyTerminalDisplayProps } from './display/types';
import { resolveStartingMode } from './resolveStartingMode';
import { runTerminalRemoteSessionModeLoop, type TerminalRemoteSessionMode } from './runTerminalRemoteSessionModeLoop';
import type {
  HostSessionTerminalRemoteHandoffReason,
  HostSessionTerminalRemoteHandoffResult,
  HostSessionTerminalRemoteModeLoop,
} from './terminalRemoteModeRuntime';
import { createSessionReviewAnswerDescriber } from '@/agent/reviews/normalize/sessionReviewAnswer';
import { stampTurnFacts } from '@/agent/runtime/session/turn/stampTurnFacts';
import type { HostedSessionModelTransitionResult, RunPromptWithActiveModelSelection, SessionModelTransitionRestart } from '@/providers/sessions/sessionModelTransitionCoordinator';
import type { SessionRouteModelTransitionDividerV2 } from '@happier-dev/protocol/sessions/agentTransitionDivider';
import { createRuntimeFailureTranscriptProjector, readStopAndSendRefusal } from '@/agent/runtime/session/transcripts/runtimeFailureTranscript';
import { configuration } from '@/configuration';
import { explainRejectedProviderModel } from '@/providers/lifecycle/explainRejectedProviderModel';
import { readSessionProviderBindingMetadataV1 } from '@happier-dev/protocol/providers/sessions/bindingMetadataV1';

const KEEP_ALIVE_DUPLICATE_SUPPRESSION_MS = 100;

function normalizeAcpProvider(value: string | null | undefined, fallback: string): ACPProvider {
  const normalized = typeof value === 'string' ? value.trim() : '';
  if (normalized.length > 0) return normalized as ACPProvider;
  const fallbackNormalized = fallback.trim();
  return (fallbackNormalized.length > 0 ? fallbackNormalized : 'agent') as ACPProvider;
}

export type SessionLoopLifecycleDeps = Readonly<{
  daemonTurnContributionsBridge?: DaemonAgentRuntimeTurnContributionsBridge;
  readTeamCredentialFailureEvidence?: (turnId: string) => Promise<SessionBrokerApplicationFailureEvidence | null>;
  cleanupBackendRunResourcesFn?: typeof cleanupBackendRunResources;
  createRuntimeOverrideSynchronizersFn?: typeof createRuntimeOverrideSynchronizers;
  runPermissionModePromptLoopFn?: typeof runPermissionModePromptLoop;
  observeAgentStreamToken?: (payload: Record<string, unknown>) => void | Promise<void>;
  notifyDaemonConnectedServiceTurnLifecycleFn?: typeof notifyDaemonConnectedServiceTurnLifecycle;
  registerRunnerTerminationHandlersFn?: typeof registerRunnerTerminationHandlers;
  sendReadyWithPushNotificationFn?: typeof sendReadyWithPushNotification;
  registerKillSessionHandlerFn?: typeof registerKillSessionHandler;
  renderFn?: typeof render;
  startRemoteModeStaticControlFn?: typeof startRemoteModeStaticControl;
  runTerminalRemoteSessionModeLoopFn?: typeof runTerminalRemoteSessionModeLoop;
  onBeforeSessionClose?: (params: Readonly<{
    session: ApiSessionClient;
    runtime: HostSessionRuntimeHookRuntime;
  }>) => void | Promise<void>;
  remoteOnlyTerminalDisplayComponent?: React.ComponentType<RemoteOnlyTerminalDisplayProps>;
}>;

async function observeAgentStreamTokenEvent(params: Readonly<{
  event: AgentSessionRuntimeEvent;
  agentId: string;
  observeAgentStreamToken?: (payload: Record<string, unknown>) => void | Promise<void>;
  uiLogPrefix: string;
}>): Promise<void> {
  if (!params.observeAgentStreamToken || params.event.kind !== 'message-delta'
    || !isForegroundTurnRuntimeTranscriptEvent(params.event)) {
    return;
  }
  const tokenText = params.event.text;
  const payload = {
    sessionId: params.event.sessionId,
    agentId: params.agentId,
    runtimeFamily: 'hostSession',
    turnId: params.event.turnId,
    tokenText,
    streamKind: params.event.channel === 'reasoning' ? 'thinking' : 'assistant',
    timestampMs: params.event.emittedAtMs,
  };
  const validation = validatePluginHookPayloadV1({
    hookId: 'agent.stream.token',
    payload,
  });
  if (!validation.success) {
    logger.debug(`${params.uiLogPrefix} agent.stream.token payload validation failed (non-fatal)`, {
      error: validation.message,
    });
    return;
  }
  try {
    await params.observeAgentStreamToken(validation.payload as Record<string, unknown>);
  } catch {
    logger.debug(`${params.uiLogPrefix} agent.stream.token observer failed (non-fatal)`);
  }
}

export type SessionLoopLifecycleParams = Readonly<{
  readReferenceAction?: StructuredInputCatalogReaders['readReferenceAction'];
  /** A protected runner's owner facts go to its daemon, which seals them with the person's key. */
  publishOwnerRuntimeFacts?: PublishSessionOwnerRuntimeFacts;
  readWidgetMentions?: StructuredInputCatalogReaders['readWidgetMentions'];
  opts: CanonicalHostSessionRuntimeRunOptions;
  config: HostSessionRuntimeConfig;
  api: HostSessionRuntimeLoopApi;
  session: ApiSessionClient;
  sessionIsNew?: boolean;
  runtime: RuntimeTurnOperations;
  hookRuntime: HostSessionRuntimeHookRuntime;
  capabilitySelection?: Pick<CapabilitySelectionSynchronizerInput, 'agent' | 'skillsRunner' | 'admittedSkillSelection' | 'readSkillRules' | 'initialSkillRules' | 'readMcpRules' | 'initialMcpRules' | 'subscribeAccountSettings' | 'ownerMetadata'>;
  registerProviderAcceptedEffect: RegisterProviderAcceptedEffect;
  prepareAcceptedTitleInput?: (input: PermissionModeQueuedPrompt) => (() => void) | undefined;
  terminalRemoteModeLoop?: HostSessionTerminalRemoteModeLoop | null;
  prepareStartupPresentation?: () => Promise<Readonly<{
    terminalRemoteModeLoop: HostSessionTerminalRemoteModeLoop | null;
    ownsCurrentTerminalDisplay: boolean;
  }>>;
  messageBuffer: MessageBuffer;
  permissionHandler: PromptLoopPermissionHandler;
  permissionModeState: Readonly<{
    rebindSession: (session: ApiSessionClient) => void;
    getCurrentPermissionMode: () => PermissionMode | undefined;
    getCurrentPermissionModeUpdatedAt: () => number;
    setCurrentPermissionMode: (mode: PermissionMode | undefined) => void;
    setCurrentPermissionModeUpdatedAt: (updatedAt: number) => void;
    readConfigurationMetadata?: (session: ApiSessionClient) => Metadata | null;
    messageQueue: MessageQueue2<PermissionModeQueuedPromptMode, PermissionModeQueuedPrompt>;
    manualCompaction: ManualCompactionQueue<PermissionModeQueuedPromptMode, PermissionModeQueuedPrompt>;
    replaySeedRetirement: UnsettledReplaySeedRetirement;
    turnRequester?: Pick<TurnRequester, 'resolve'>;
  }>;
  sessionSwapStrategy: HostSessionRuntimeSessionSwapStrategy;
  runtimeDirectory: string;
  runtimeMetadata: Metadata;
  machineId: string;
  memoryRecallGuidanceEnabled: boolean;
  policyAgentId: string;
  agentCatalogEntry?: import('@/plugins/projection/registry/types').ResolvedCatalogEntry | null;
  /** The Session's own Agent facts (lease or exact admitted Agent); absent → current catalog. */
  sessionAgentCatalog?: Pick<ReturnType<typeof readAgentCatalogSnapshot>, 'agentDefinitionsById'>;
  setActiveAgentCompositionToolSelection: (
    selection: AgentCompositionToolSelection | null,
  ) => void;
  happyMcpServerStop: () => void | Promise<void>;
  reconnectionHandle: { cancel: () => void } | null;
  startupCoordinator: Readonly<{
    start?: (() => void | Promise<void>) | null;
    cancel?: (() => void) | null;
    cleanup?: (() => void | Promise<void>) | null;
  }> | null;
  runtimeState: {
    thinking: boolean;
  };
  setAbortRequestedCallback: (callback: ((inputIds?: readonly string[]) => void | Promise<void>) | null, readSignal?: () => AbortSignal) => void;
  transitionModelSelection: (
    selection: SessionModelRef,
    source: 'metadata' | 'prompt',
    runWithActiveSelection?: RunPromptWithActiveModelSelection,
    restartRuntime?: SessionModelTransitionRestart,
  ) => Promise<HostedSessionModelTransitionResult>;
  readActiveModelSelection?: () => SessionModelRef;
  readArmedModelSelection?: () => SessionModelRef | null;
  commitRouteModelTransitionDivider?: (
    localId: string,
    change: Pick<SessionRouteModelTransitionDividerV2, 'from' | 'to'>,
    signal: AbortSignal,
  ) => Promise<void>;
  resolveSessionRolePromptContext?: (signal?: AbortSignal) => Promise<SessionRolePromptContextV1 | null>;
  resolveFreshSessionSystemPrompt?: SessionPromptPlanResolver;
  prepareSessionRolePromptPolicy?: () => Promise<void>;
  deps: SessionLoopLifecycleDeps;
  initialResumeId: string;
  onStrictInitialResumeFailure?: ((params: Readonly<{
    resumeId: string;
    error: unknown;
  }>) => void | Promise<void>) | null;
}>;

export type RuntimeEventSubscriptionRequiredFailureReason =
  | 'subscription_failed'
  | 'invalid_unsubscribe';

export class RuntimeEventSubscriptionRequiredError extends Error {
  readonly code = 'runtime_event_subscription_required' as const;

  constructor(readonly reason: RuntimeEventSubscriptionRequiredFailureReason) {
    super(`Required runtime event subscription failed: ${reason}`);
    this.name = 'RuntimeEventSubscriptionRequiredError';
  }
}

export async function runSessionLoopLifecycle(params: SessionLoopLifecycleParams): Promise<void> {
  const environment = sessionProcessEnvironment();
  const cleanupBackendRunResourcesFn = params.deps.cleanupBackendRunResourcesFn ?? cleanupBackendRunResources;
  const createRuntimeOverrideSynchronizersFn = params.deps.createRuntimeOverrideSynchronizersFn ?? createRuntimeOverrideSynchronizers;
  const runPermissionModePromptLoopFn = params.deps.runPermissionModePromptLoopFn ?? runPermissionModePromptLoop;
  const registerRunnerTerminationHandlersFn = params.deps.registerRunnerTerminationHandlersFn ?? registerRunnerTerminationHandlers;
  const sendReadyWithPushNotificationFn = params.deps.sendReadyWithPushNotificationFn;
  const registerKillSessionHandlerFn = params.deps.registerKillSessionHandlerFn ?? registerKillSessionHandler;
  const startRemoteModeStaticControlFn = params.deps.startRemoteModeStaticControlFn ?? startRemoteModeStaticControl;
  const runTerminalRemoteSessionModeLoopFn = params.deps.runTerminalRemoteSessionModeLoopFn ?? runTerminalRemoteSessionModeLoop;
  const onBeforeSessionClose = params.deps.onBeforeSessionClose;
  const notifyDaemonConnectedServiceTurnLifecycleFn =
    params.deps.notifyDaemonConnectedServiceTurnLifecycleFn ?? notifyDaemonConnectedServiceTurnLifecycle;
  const daemonTurnContributionsBridge =
    params.deps.daemonTurnContributionsBridge;
  const observeAgentStreamToken = params.deps.observeAgentStreamToken
    ?? (daemonTurnContributionsBridge
      ? undefined
      : observeAgentStreamTokenThroughPluginHooks);

  const hasTTY = process.stdout.isTTY && process.stdin.isTTY;
  let shouldRenderTerminalDisplay = params.config.shouldRenderTerminalDisplay?.({ opts: params.opts, session: params.session, metadata: params.runtimeMetadata }) ?? true;
  const remoteControlSurface = resolveRemoteModeControlSurface({
    stdoutIsTTY: process.stdout.isTTY,
    stdinIsTTY: process.stdin.isTTY,
    startedBy: params.opts.startedBy,
    terminalMode: params.opts.terminalRuntime?.mode ?? null,
  });
  const hookRuntime = params.hookRuntime;
  const hookRuntimeForCallbacks = hookRuntime;
  let preparedTurnFacts: SessionTurnFactsV1 | null = null;
  let describeAnswer: ReturnType<typeof createSessionReviewAnswerDescriber>;
  type HostReadyCapture = {
    turnId: string | null;
    snapshotScope: AssistantTextSnapshotTurnScope | null;
    context?: ReadyNotificationTurnContext;
  };
  let hostReadyCapture: HostReadyCapture | null = null;
  const buildSendReady = () => params.config.createSendReady
    ? params.config.createSendReady({ session: params.session, api: params.api })
    : createReadyNotificationDispatcher({
        session: params.session,
        // A process that holds only the person's launch choices can't open their notification channels: their Home sends the notice.
        pushSender: params.opts.accountSettingsContext?.sessionHostLaunchOnly ? null : params.api.push(),
        waitingForCommandLabel: params.config.waitingForCommandLabel,
        logPrefix: params.config.uiLogPrefix,
        accountSettings: params.opts.accountSettingsContext?.settings ?? null,
        settingsSecretsReadKeys: params.opts.accountSettingsContext?.settingsSecretsReadKeys ?? [],
        readIncludeAssistantPreviewText: () => {
          const settings = params.session.getProtectedSessionSettings?.();
          return settings === undefined
            ? params.opts.accountSettingsContext?.settings?.notificationsSettingsV1?.readyIncludeMessageText !== false
            : settings?.readyIncludeMessageText === true;
        },
        sendReadyWithPushNotificationFn,
      });
  let sendReady: ReturnType<typeof buildSendReady> | undefined;
  let releaseFinishedObservation: (() => void) | undefined;
  const sendReadyAfterSettlement = async (context?: ReadyNotificationTurnContext): Promise<void> => {
    const dispatchReady = sendReady ??= buildSendReady();
    if (!context?.completedTurn) {
      await dispatchReady(context);
      return;
    }
    releaseFinishedObservation?.();
    let published = false;
    releaseFinishedObservation = params.session.observeFinishedTurn?.(context.completedTurn.turnId, () => {
      if (published) return;
      published = true;
      void Promise.resolve().then(() => dispatchReady(context)).catch(error => {
        logger.debug(`${params.config.uiLogPrefix} Finished notification could not be committed`, { error });
      });
    });
  };
  // The foreground Runner owns current-generation Composer callbacks through its authenticated
  // daemon bridge. The prompt loop only receives these narrow dispatch operations; it never
  // gains registry or PluginInvocationContext authority of its own.
  const requestAttributionByInputLocalId = new Map<string, ActionRequestAttributionV1>();
  const ownAccountId = params.opts.credentials ? readAccountIdFromToken(params.opts.credentials.token) : null;
  /** Someone other than the Session's own Account this process may still work for, by name if it knows it. */
  let latestOtherPerson: ActionRequestAttributionV1 | null = null;
  /** Only the crashed process knew who asked for the turn this one took over. */
  let tookOverTurn = false;
  /** Its Home's identity, kept once seen: a Session that lost its connection no longer reports it. */
  let takenOverHomeId: string | null | undefined;
  // Names nobody and no message, so whoever reads it can't settle on a person.
  const withoutKnownPerson = (attribution: ActionRequestAttributionV1, turnId: string): ActionRequestAttributionV1 =>
    ({ ...attribution, requestRef: turnId, requester: null, origin: null });
  const runtimeForPromptLoop: PermissionModePromptLoopTurnOperations =
    Object.freeze({
      ...hookRuntimeForCallbacks,
      beginTurnLifecycle: hookRuntimeForCallbacks.beginTurnLifecycle.bind(hookRuntimeForCallbacks),
      waitForTurnCompletion: hookRuntimeForCallbacks.waitForTurnCompletion.bind(hookRuntimeForCallbacks),
      // The decorated operations own event normalization; native hooks retain controls.
      subscribeRuntimeEvents: params.runtime.subscribeRuntimeEvents.bind(params.runtime),
      cancelTurn: hookRuntimeForCallbacks.cancelTurn.bind(hookRuntimeForCallbacks),
      readSessionIdentity: hookRuntimeForCallbacks.readSessionIdentity.bind(hookRuntimeForCallbacks),
      updateSessionRuntimeConfig: hookRuntimeForCallbacks.updateSessionRuntimeConfig.bind(hookRuntimeForCallbacks),
      resetOrDisposeRuntime: async (...args) => {
        await hookRuntimeForCallbacks.resetOrDisposeRuntime(...args);
        params.permissionModeState.manualCompaction.setRunning(false);
      },
      sendTurnPrompt: (prompt, meta) => {
        if (meta?.localId && meta.actionRequestAttributionV1) {
          if (isFromAnotherPersonV1(meta.actionRequestAttributionV1, ownAccountId)) latestOtherPerson = meta.actionRequestAttributionV1;
          requestAttributionByInputLocalId.set(meta.localId, meta.actionRequestAttributionV1);
        }
        const starterDepth = params.session.getWorkDepth?.();
        const turnDepth = preparedTurnFacts?.workDepth;
        return hookRuntimeForCallbacks.sendTurnPrompt(prompt, {
          ...meta,
          agentStartCaller: starterDepth !== undefined && turnDepth !== undefined
            ? { kind: 'session', sessionId: params.session.sessionId, starterDepth, turnDepth }
            : undefined,
        });
      },
      steerInFlightTurn: (prompt, meta) => hookRuntimeForCallbacks.steerInFlightTurn(prompt, {
        ...meta,
        agentStartCaller: hookRuntimeForCallbacks.readActiveTurnAdmissionWitness?.()?.agentStartCaller,
      }),
      ...(daemonTurnContributionsBridge ? {
          resolveComposerReference: async (input: Parameters<NonNullable<PermissionModePromptLoopTurnOperations['resolveComposerReference']>>[0]) =>
            await daemonTurnContributionsBridge.resolveComposerReference({
              sessionId: params.session.sessionId,
              reference: input.reference,
              candidateId: input.candidateId,
              signal: input.signal,
            }),
      } : {}),
    });
  const toolNormalizationSource = params.config.checkpointToolSource;
  const configuredCheckpointLifecycle = await params.config.lifecycleHooks?.createCheckpointLifecycle?.({
    session: params.session,
    runtime: hookRuntimeForCallbacks,
    runtimeDirectory: params.runtimeDirectory,
    policyAgentId: params.policyAgentId,
  }) ?? null;
  const repositoryCheckpointLifecycle = configuredCheckpointLifecycle || !toolNormalizationSource ? null : createRepositoryCheckpointPromptLifecycle({
    session: params.session,
    sessionIsNew: params.sessionIsNew,
    runtimeDirectory: params.runtimeDirectory,
    provider: params.config.agentMessageType,
    source: toolNormalizationSource,
    scmCommandRunner: input => hookRuntimeForCallbacks.runScmCommand?.(input)
      ?? Promise.resolve({ success: false, stdout: '', stderr: 'scm_exec_unavailable', exitCode: -1 }),
    scmCheckpointPhaseRunner: (request, onCaptured) => hookRuntimeForCallbacks.runScmCheckpointPhase?.(request, onCaptured)
      ?? Promise.resolve(repositoryCheckpointPhaseUnavailable()),
  });
  const checkpointLifecycle = configuredCheckpointLifecycle ?? repositoryCheckpointLifecycle;
  let terminalRemoteModeLoop = params.terminalRemoteModeLoop ?? null;
  const readStartingMode = () => resolveStartingMode({
    terminalCapable: terminalRemoteModeLoop !== null,
    userIntent: (params.opts as Readonly<{ startingMode?: unknown }>).startingMode,
    providerHint: terminalRemoteModeLoop?.ownsCurrentTerminalDisplay === true && !hasTTY
      ? 'remote' : terminalRemoteModeLoop?.startingMode,
  });
  let resolvedStartingMode = readStartingMode();
  const terminalTurnStateMachine = createTerminalTurnStateMachine();
  /** Each unfinished transcript write with the number of the event it belongs to; an ending turn's own write has 0. */
  const pendingRuntimeTranscriptProjections = new Map<Promise<void>, number>();
  let runtimeTranscriptEventNumber = 0;
  /** Set once the Home refused this process for good: what it saves here is then a finished turn's whole record. */
  let homeRefused = false;
  const runtimeTranscriptStateByTurnId = new Map<string, {
    failure?: RuntimeTranscriptRequiredAdmissionError;
    userLocalIds: Set<string>;
    hasAssistantText?: true;
    changedFiles?: boolean | null;
    finalAssistantMessageSeq?: number;
    failureMessageSeq?: number;
    /** The number of the event that ended this turn; its end waits for no later write. */
    endEventNumber?: number;
    /** Lets the next turn's rows through once this turn's failure line is written. */
    releaseNextTurnRows?: () => void;
    failureEvent?: Extract<AgentSessionRuntimeEvent, { kind: 'turn-failed' }>;
    terminalSourceMessage?: NonNullable<Extract<RuntimeTranscriptProjectionResult, { projected: true }>['terminalSourceMessage']>;
    startSeqExclusive?: number;
    adoptedReadyCapture?: HostReadyCapture;
    /** The person this turn works for; absent when nobody but the Session's own Account does. */
    actionRequestAttributionV1?: ActionRequestAttributionV1;
    hasAcceptedInput?: boolean;
    /** Started without a message after a crash, so nobody here knows whose work it is. */
    requesterLost?: true;
  }>();
  /** Home's identity can arrive after the turn started, so a lost requester is named only here. */
  const readClosingRowRequester = (turnId: string): ActionRequestAttributionV1 | undefined => {
    const state = runtimeTranscriptStateByTurnId.get(turnId);
    const serverId = state?.requesterLost && !state.hasAcceptedInput
      ? takenOverHomeId ??= params.session.getServerIdentityId() : null;
    return serverId ? { requestRef: turnId, requester: null, persona: { serverId, sessionId: params.session.sessionId }, origin: null }
      : state?.actionRequestAttributionV1;
  };
  const pendingInputSettlementsByLocalId = new Map<string, Promise<void>>();
  const retireTurnTranscriptState = (turnId: string): void => {
    for (const localId of runtimeTranscriptStateByTurnId.get(turnId)?.userLocalIds ?? []) {
      pendingInputSettlementsByLocalId.delete(localId);
      requestAttributionByInputLocalId.delete(localId);
    }
    runtimeTranscriptStateByTurnId.delete(turnId);
    if (activeRuntimeTranscriptTurnId === turnId) activeRuntimeTranscriptTurnId = null;
  };
  const registerProviderAcceptedEffect: RegisterProviderAcceptedEffect = (localId, onAccepted, representedInputs) => {
    // This prompt-loop registration also owns anchor ordering when the prompt
    // has no optional accepted effect. Canonical rejection retires its entry.
    if (!onAccepted) params.registerProviderAcceptedEffect(localId, null, representedInputs);
    params.registerProviderAcceptedEffect(localId, pendingSettlement => {
      if (pendingSettlement) pendingInputSettlementsByLocalId.set(localId, pendingSettlement);
      onAccepted?.(pendingSettlement);
    }, representedInputs);
  };
  const readTurnTranscriptState = (turnId: string) => {
    let state = runtimeTranscriptStateByTurnId.get(turnId);
    if (!state) {
      state = { userLocalIds: new Set<string>() };
      runtimeTranscriptStateByTurnId.set(turnId, state);
    }
    return state;
  };
  let activeRuntimeTranscriptTurnId: string | null = null;
  const trackRuntimeTranscriptProjection = (projection: Promise<void>, eventNumber = 0): void => {
    pendingRuntimeTranscriptProjections.set(projection, eventNumber);
    const removeSettledProjection = (): void => {
      pendingRuntimeTranscriptProjections.delete(projection);
    };
    void projection.then(removeSettledProjection, removeSettledProjection);
  };
  // Delivery and runner termination own their budgets. A shorter projection
  // deadline would release ordering and fail valid output still awaiting its ACK.
  const drainRuntimeTranscriptProjections = async (): Promise<void> => {
    while (pendingRuntimeTranscriptProjections.size > 0) {
      await Promise.allSettled([...pendingRuntimeTranscriptProjections.keys()]);
    }
  };
  const enqueueSessionTurnMutation = (
    mutation: RuntimeSessionTurnMutationV1,
    transcriptPreview?: string,
  ): void | Promise<void | Readonly<{ terminalStatusOverride: 'failed' }>> => {
    if (!isTerminalSessionTurnMutationAction(mutation.action)) {
      return params.session.enqueueSessionTurnMutation?.(mutation);
    }
    const endEventNumber = 'turnId' in mutation
      ? runtimeTranscriptStateByTurnId.get(mutation.turnId)?.endEventNumber ?? Infinity : Infinity;
    const projectionsBeforeTerminalMutation = [...pendingRuntimeTranscriptProjections]
      .flatMap(([projection, eventNumber]) => eventNumber <= endEventNumber ? [projection] : []);
    const cancellationAdmission = mutation.action === 'cancel' ? (async () => {
      if (!params.session.enqueueSessionTurnMutation) {
        throw new RuntimeTranscriptRequiredAdmissionError('durable_enqueue_unavailable', mutation.action);
      }
      await params.session.enqueueSessionTurnMutation(mutation);
    })() : null;
    void cancellationAdmission?.catch(() => undefined);
    const terminalMutation = (async () => {
      const enqueueTerminalMutation = params.session.enqueueSessionTurnMutation?.bind(params.session);
      if (!enqueueTerminalMutation) {
        throw new RuntimeTranscriptRequiredAdmissionError(
          'durable_enqueue_unavailable',
          mutation.action,
        );
      }
      await cancellationAdmission;
      let transcriptAdmissionFailure: RuntimeTranscriptRequiredAdmissionError | null = null;
      try {
        await Promise.all(projectionsBeforeTerminalMutation);
        if ('turnId' in mutation) {
          const earlierFailure = runtimeTranscriptStateByTurnId.get(mutation.turnId)?.failure;
          if (earlierFailure) throw earlierFailure;
        }
      } catch (error) {
        transcriptAdmissionFailure = error instanceof RuntimeTranscriptRequiredAdmissionError
          ? error
          : new RuntimeTranscriptRequiredAdmissionError(
              'durable_enqueue_failed',
              mutation.action,
            );
      }

      let terminalStatusOverride: 'failed' | undefined;
      if (transcriptAdmissionFailure && mutation.action === 'complete') {
        const { transcriptAnchors: _uncommittedAnchors, ...base } = mutation;
        mutation = { ...base, mutationId: `${mutation.mutationId}:transcript-custody-failed`, action: 'fail',
          issue: { v: 1, scope: 'primary_session', status: 'failed',
            code: 'runtime_transcript_required_admission_failed', source: 'stream_error', occurredAt: mutation.observedAt,
            ...(mutation.agentId ? { agentId: mutation.agentId } : {}),
            ...(mutation.agentTurnId ? { agentTurnId: mutation.agentTurnId } : {}),
            sanitizedPreview: 'Required transcript output could not be stored durably' } };
        terminalStatusOverride = 'failed';
        transcriptAdmissionFailure = null;
      }
      try {
        const turnState = 'turnId' in mutation ? readTurnTranscriptState(mutation.turnId) : null;
        if (mutation.action === 'fail') {
          // History consumes the lifecycle's enriched issue, after preceding
          // transcript output settles, including failures without a native event.
          // Reuse any native marker's exact receipt rather than writing it twice.
          const marker = await runtimeFailureTranscriptProjector(turnState?.failureEvent ?? {
            kind: 'turn-failed', sessionId: mutation.sessionId, turnId: mutation.turnId,
            sequence: 0, emittedAtMs: mutation.observedAt,
            ...(mutation.agentTurnId ? { agentTurnId: mutation.agentTurnId } : {}),
            diagnostic: { code: mutation.issue.code, severity: 'error',
              ...(mutation.issue.sanitizedPreview ? { message: mutation.issue.sanitizedPreview } : {}),
              details: { v: 1, source: mutation.issue.source, occurredAt: mutation.issue.occurredAt } },
          }, {
            // Attachment labels are Session content. Only the encrypted
            // transcript receives them, never Home's public turn mutation.
            issue: transcriptPreview === undefined || terminalStatusOverride
              ? mutation.issue : { ...mutation.issue, sanitizedPreview: transcriptPreview },
            terminalSourceMessage: turnState?.terminalSourceMessage,
            actionRequestAttributionV1: readClosingRowRequester(mutation.turnId),
          });
          turnState?.releaseNextTurnRows?.();
          if (turnState && marker) {
            turnState.terminalSourceMessage = marker;
            if (marker.committedSequence !== undefined) turnState.failureMessageSeq = marker.committedSequence;
          }
        }
        // Join the existing Pending write before reading its acknowledged-row
        // projection. A settled attempt is ordering, not invented commit evidence.
        await Promise.all([...turnState?.userLocalIds ?? []]
          .map(localId => pendingInputSettlementsByLocalId.get(localId)));
        // Resolve only acknowledged rows after prior transcript projections.
        // Native acceptance can precede both begin-marker admission and HTTP ACKs.
        const userMessageSeqs = 'turnId' in mutation
          ? [...new Set([...readTurnTranscriptState(mutation.turnId).userLocalIds]
              .map(localId => params.session.getCommittedUserMessageSeq?.(localId))
              .filter((seq): seq is number => typeof seq === 'number' && Number.isSafeInteger(seq) && seq >= 0))]
              .sort((left, right) => left - right)
          : [];
        const startUserMessageSeq = userMessageSeqs[0];
        const finalAssistantMessageSeq = turnState?.finalAssistantMessageSeq ?? null;
        const failureMessageSeq = mutation.action === 'fail' ? turnState?.failureMessageSeq : undefined;
        // Context-only turns have no user row. Their turn-start frontier
        // still bounds the reply; a non-null final anchor requires that range.
        const startSeqInclusive = startUserMessageSeq ?? (finalAssistantMessageSeq === null
          ? failureMessageSeq
          : turnState?.startSeqExclusive != null
            ? turnState.startSeqExclusive + 1
            : finalAssistantMessageSeq);
        const observedSeq = mutation.action === 'fail' ? failureMessageSeq : params.session.getLastObservedMessageSeq?.();
        const endSeqs = [...userMessageSeqs,
          ...(typeof observedSeq === 'number' && Number.isSafeInteger(observedSeq) && observedSeq >= 0 ? [observedSeq] : []),
          ...(finalAssistantMessageSeq === null ? [] : [finalAssistantMessageSeq])];
        // Terminal mutations are turn-scoped; Session-scoped session_opened never anchors a turn.
        if ('turnId' in mutation
          && (transcriptAdmissionFailure || mutation.action === 'fail' || mutation.action === 'cancel' || mutation.action === 'wait')
          && (mutation.action === 'fail' || startSeqInclusive !== undefined || finalAssistantMessageSeq !== null)) {
          await enqueueTerminalMutation({
            v: mutation.v, sessionId: mutation.sessionId,
            mutationId: `${mutation.mutationId}:input-anchors`, observedAt: mutation.observedAt,
            ...(mutation.agentId ? { agentId: mutation.agentId } : {}),
            action: 'append_transcript_anchors', turnId: mutation.turnId,
            transcriptAnchors: {
              ...(startUserMessageSeq !== undefined ? { startUserMessageSeq, userMessageSeqs } : {}),
              ...(startSeqInclusive !== undefined ? { startSeqInclusive } : {}),
              endSeqInclusive: mutation.action === 'fail' ? failureMessageSeq ?? null : Math.max(...endSeqs),
              finalAssistantMessageSeq,
            },
          });
        }
        if (transcriptAdmissionFailure) throw transcriptAdmissionFailure;
        if (mutation.action === 'complete' || mutation.action === 'fail') {
          mutation = { ...mutation, automationLifecycleFacts: {
            ...mutation.automationLifecycleFacts, changedFiles: turnState?.changedFiles ?? null,
          } };
        }
        const settledMutation: RuntimeSessionTurnMutationV1 =
          mutation.action === 'complete'
            ? {
                ...mutation,
                transcriptAnchors: {
                  ...mutation.transcriptAnchors,
                  ...(startUserMessageSeq !== undefined ? { startUserMessageSeq, userMessageSeqs } : {}),
                  ...(startSeqInclusive !== undefined ? {
                    startSeqInclusive, endSeqInclusive: Math.max(...endSeqs),
                  } : {}),
                  finalAssistantMessageSeq,
                },
              }
            : mutation;
        if (mutation.action !== 'cancel') await enqueueTerminalMutation(settledMutation);
        if (mutation.action !== 'wait' && !terminalStatusOverride) acceptHeldSessionTerminalTurn();
        const adoptedReady = turnState?.adoptedReadyCapture?.context;
        if (mutation.action === 'complete' && adoptedReady?.completedTurn && !terminalStatusOverride) {
          void sendReadyAfterSettlement(adoptedReady).catch(() => {
            logger.debug(`${params.config.uiLogPrefix} Adopted turn finished observation unavailable`);
          });
        }
        if ((mutation.action === 'fail' || mutation.action === 'cancel') && turnState?.terminalSourceMessage) {
          const marker = turnState.terminalSourceMessage;
          const settledTurn = 'turnId' in mutation
            ? { id: mutation.turnId, status: mutation.action === 'fail' ? 'failed' as const : 'cancelled' as const } : null;
          const notifyTerminalOriginal = async (original: Readonly<{ localId: string; committedSequence: number }>) => {
            try {
              const evidence = params.session.captureSessionFollowRuleEvidence({ kind: 'failed_or_stopped' });
              // This hosting Machine reports the Turn it just settled.
              if (evidence) await params.session.notifySessionFollowRuleMessageCommitted({
                localId: original.localId, seq: original.committedSequence, evidence,
                sourceTurn: settledTurn,
              });
            } catch {
              logger.debug(`${params.config.uiLogPrefix} Runtime terminal Follow observation unavailable`, {
                error: 'runtime_terminal_follow_observation_failed', action: mutation.action,
              });
            }
          };
          if (marker.committedSequence !== undefined) void notifyTerminalOriginal({
            localId: marker.localId, committedSequence: marker.committedSequence,
          });
          else if (marker.whenCommitted) {
            // Reuse the append's existing observation under this Session lifetime;
            // cancellation does not gain a new wait, retry or delivery lifetime.
            void marker.whenCommitted.then(original => original ? notifyTerminalOriginal(original) : undefined)
              .catch(() => undefined);
          }
        }
        if ('turnId' in mutation) {
          retireTurnTranscriptState(mutation.turnId);
        }
        if (terminalStatusOverride) return { terminalStatusOverride };
      } catch (error) {
        logger.debug(`${params.config.uiLogPrefix} Runtime terminal turn mutation failed`, {
          error: 'runtime_terminal_turn_mutation_failed',
          action: mutation.action,
        });
        throw error;
      }
      return undefined;
    })();
    trackRuntimeTranscriptProjection(terminalMutation.then(() => undefined));
    // Cancellation status is independent of reply custody. The tracked work
    // still joins every transcript write and publishes its exact anchors.
    return cancellationAdmission ?? terminalMutation;
  };
  let capabilityOverrideSync: RuntimeOverrideSynchronizers | null = null;
  const readCapabilityOverrideSync = (): RuntimeOverrideSynchronizers | null => capabilityOverrideSync;
  let lastCapabilitySettledTurnId: string | undefined;
  const sessionTurnLifecycle = createSessionTurnLifecycle({
    session: {
      get sessionId() {
        return params.session.sessionId;
      },
      enqueueSessionTurnMutation,
      awaitTurnPublication: (turnId, signal) => params.session.awaitTurnPublication(turnId, signal),
      getMetadataSnapshot: () => params.session.getMetadataSnapshot(),
      readQuestionWaitTurnId: () => params.session.readQuestionWaitTurnId?.() ?? null,
    },
    agentId: params.policyAgentId,
    ...(params.deps.readTeamCredentialFailureEvidence || daemonTurnContributionsBridge?.readTeamCredentialFailureEvidence ? {
      readTeamCredentialFailureEvidence: params.deps.readTeamCredentialFailureEvidence ?? (async (turnId: string) =>
        await daemonTurnContributionsBridge?.readTeamCredentialFailureEvidence?.({ sessionId: params.session.sessionId, turnId }) ?? null),
    } : {}),
    readTurnFacts: () => preparedTurnFacts ?? stampTurnFacts({
      sessionWorkDepth: params.session.getWorkDepth?.() ?? 0, hostContextOnly: true,
    }),
    readStartingInput: (turnId) => {
      const snapshot = params.session.getServerFeaturesSnapshot();
      if (snapshot?.status !== 'ready'
        || readServerEnabledBit(snapshot.features, 'sessions.autonomousExchange') !== true) return null;
      const inputId = runtimeForPromptLoop.readTurnStartingInputId?.(turnId);
      return inputId ? { turnId, inputId } : null;
    },
    readCurrentTurnInput: () => runtimeForPromptLoop.readCurrentTurnAuthorityInput?.() ?? null,
    onTurnProgressChanged: ({ progress, observedAt }) => {
      void params.session.enqueueRegisteredSessionStateFieldMutation(createRegisteredSessionStateFieldMutation({
        sessionId: params.session.sessionId,
        fieldId: 'runtime.turnProgress',
        source: 'runtime',
        deliveryClass: 'durable_best_effort',
        observedAt,
        op: progress ? { kind: 'set', value: progress } : { kind: 'clear' },
      })).catch(() => {
        logger.debug('[session-turn] Progress metadata publication unavailable');
      });
    },
    onTurnFactsChanged: (input) => {
      params.session.observeHostTurnFacts?.({ ...input, ...(describeAnswer ? { describeAnswer } : {}) });
      if (input.facts === null) {
        preparedTurnFacts = null;
        lastCapabilitySettledTurnId = input.turnId;
        // Do not join this wake to transcript/marker custody: a restart waits
        // for this runner to exit, whose cleanup drains those same owners.
        void flushCapabilitiesAfterSettlement(input.turnId).catch(() => {
          logger.debug('[CapabilitySelection] Settled-turn apply unavailable; selection remains pending');
        });
      }
    },
    onTurnAdmissionRejected: ({ turnId, error }) => {
      if (sessionTurnLifecycle.hasActiveTurn(turnId)) {
        void cancelCurrentTurn('session', 'runtimeRecovery').completed.catch(() => {
          logger.infoFile('[session-turn] Native turn cancellation failed after admission refusal');
        });
      }
      void surfacePrimarySessionRuntimeIssue({
        provider: params.policyAgentId,
        cause: 'usage_limit',
        error,
        session: { sessionId: params.session.sessionId, sessionTurnLifecycle },
        allocateTurnWhenIdle: true,
      }).catch(() => {
        logger.infoFile('[session-turn] Could not publish concurrent-run refusal');
      });
    },
    onAcceptedTurnFailure: async (event, issue) => {
      // A recovery reply can wait for a replacement runner. The retiring runner
      // must drain the accepted turn write without joining that reply.
      void (async () => {
        const catalogEntry = params.agentCatalogEntry !== undefined ? params.agentCatalogEntry
          : params.sessionAgentCatalog ? params.sessionAgentCatalog.agentDefinitionsById.get(params.policyAgentId)?.catalogEntry
          : findCatalogEntry(params.policyAgentId);
        const parsed = classifySelectedConnectedServiceRuntimeFailure(
          event.diagnostic,
          readConnectedServiceChildSelectionsFromEnv(environment)?.values() ?? [],
          readDeclaredCatalogConnectedAccountServiceIds(catalogEntry),
        );
        const runtimeIssueFingerprint = buildUsageLimitIssueFingerprint(issue);
        const activeModel = params.readActiveModelSelection?.()
          ?? (params.opts.modelSelection?.v === 2 ? params.opts.modelSelection.ref : undefined);
        const gatewayTurnFailed = issue.failureCause?.failureReason === 'unclassified_provider_error'
          && activeModel !== undefined && 'source' in activeModel && activeModel.source === 'connected_account';
        // The gateway's request-auth owner has the original refusal. An Agent may
        // return an opaque error instead of naming the limit it saw upstream.
        if (!parsed && (issue.source === 'usage_limit' || gatewayTurnFailed)) {
          try {
            await notifyDaemonConnectedServiceRuntimeAuthFailure({
              reportId: runtimeIssueFingerprint, sessionId: params.session.sessionId, modelSourceFailure: { runtimeIssueFingerprint },
            }, { timeoutMs: null });
          } catch {
            logger.warn('[connected-services] Failed-turn report for the model source could not complete');
          }
          return;
        }
        if (!parsed || parsed.connectedServiceRecovery === 'unavailable') return;
        const classification = { ...parsed, runtimeIssueFingerprint };
        try {
          const report = await reportConnectedServiceRuntimeAuthFailureToDaemon({
            sessionId: params.session.sessionId,
            classification,
          });
          if (shouldExit) return;
          if (report.report === null) {
            logger.warn('[connected-services] Failed-turn recovery report was not accepted by the daemon');
          }
          const projection = projectConnectedServiceRuntimeAuthRecoveryReport({ report, classification });
          const transcriptEvent = report.projection?.transcriptEvent;
          if (transcriptEvent && isRecord(report.result) && report.result.status === 'scoped_access_ended') {
            await params.session.enqueueSessionEventCommitted(transcriptEvent);
            endAfterCurrentTurn();
          } else if (projection.localTranscriptEvent) {
            await params.session.enqueueSessionEventCommitted(projection.localTranscriptEvent);
          } else if (projection.requiresFallback && report.statusMessage) {
            await params.session.enqueueSessionEventCommitted({ type: 'message', message: report.statusMessage });
          }
        } catch {
          logger.warn('[connected-services] Failed-turn recovery reporting could not complete');
        }
      })().catch(() => {
        logger.warn('[connected-services] Could not report accepted turn failure');
      });
    },
    ...(params.opts.startedBy === 'daemon'
      ? {
          onAcceptedTurnLifecycle: async (input) => {
            const result = await notifyDaemonConnectedServiceTurnLifecycleFn({
              sessionId: params.session.sessionId,
              ...input,
              ...(environment[HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]
                ? {
                    connectedServiceSelectionsEnvRaw:
                      environment[HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY],
                  }
                : {}),
            });
            const response = result && typeof result === 'object'
              ? result as Readonly<Record<string, unknown>>
              : null;
            const turnCustody = response?.turnCustody && typeof response.turnCustody === 'object'
              ? response.turnCustody as Readonly<Record<string, unknown>>
              : null;
            if (response?.status !== 'continue' || turnCustody?.status !== 'recorded') {
              throw new Error('Daemon did not record exact turn marker custody');
            }
          },
        }
      : {}),
  });
  async function flushCapabilitiesAfterSettlement(turnId?: string): Promise<void> {
    await drainRuntimeTranscriptProjections();
    await sessionTurnLifecycle.drainAcceptedLifecycle();
    if (!shouldExit) await capabilityOverrideSync?.flushAfterSettledTurn?.(turnId);
  }
  const runtimeTranscriptProvider = normalizeAcpProvider(params.config.agentMessageType, 'agent');
  const normalizedToolTurnChangeTracker = new NormalizedToolTurnChangeTracker({
    provider: runtimeTranscriptProvider,
  });
  const runtimeMessageDeltaBridge = createKeyedStreamedTranscriptBridge({
    provider: runtimeTranscriptProvider,
    createSessionForStream: () => params.session,
    async loadCommittedHolderReplayMetadata() {
      // The existing Session outbox may have admitted a snapshot before the host crashed.
      await params.session.flushDurableMutationDelivery();
      const metadata: CommittedHolderReplayRow[] = [];
      const baseline = await params.session.fetchCommittedTranscriptLocalIdBaseline({
        signal: abortController.signal,
        observeCommittedMeta(meta, seq) {
          if (meta && typeof meta === 'object' && HOLDER_REPLAY_METADATA_KEY in meta) {
            metadata.push({ meta, seq });
          }
        },
      });
      if (!baseline.complete) throw new Error('Committed holder replay baseline was incomplete');
      return metadata;
    },
  });
  const runtimeFailureTranscriptProjector = createRuntimeFailureTranscriptProjector({
    session: params.session,
    provider: runtimeTranscriptProvider,
    providerName: params.config.providerName,
    explainCause: cause => {
      const metadata = params.session.getMetadataSnapshot();
      return explainRejectedProviderModel(cause, { happyHomeDir: configuration.happyHomeDir,
        machineId: metadata?.machineId, binding: readSessionProviderBindingMetadataV1(metadata) ?? undefined });
    },
  });
  let activeTerminalRemoteMode: TerminalRemoteSessionMode =
    resolvedStartingMode.kind === 'switching' ? resolvedStartingMode.startingMode : 'remote';
  let runtimeTranscriptProjectionSerial = Promise.resolve();
  // A planned host hand-over: the Agent output this Session already took is acknowledged to its
  // holder and never replayed, so its streamed transcript is saved before the holder is released.
  const disposeHandoverSave = onHostedSessionHandover(async () => {
    await runtimeTranscriptProjectionSerial;
    await runtimeMessageDeltaBridge.flushAll({ reason: 'turn-end' });
  });
  // Identity lookup mutates the recorded account, so preserve native arrival
  // order without making daemon/metadata I/O part of transcript durability.
  let connectedAccountObservationSerial = Promise.resolve();
  const projectRuntimeTranscript = createRuntimeTranscriptProjector();
  // A native runtime ending can mean observer/protocol loss or a crash. It
  // cannot establish a clean process end, even when host cleanup exits zero.
  let runtimeEndedWithoutCleanExit = false;
  let requestRuntimeEndedTermination = (): void => undefined;
  // Who asked for the end of a turn, a person or a restart, is known here.
  let turnStoppedByPerson: string | null = null;
  const observeRuntimeLifecycleMessage = (reported: AgentSessionRuntimeEvent): void => {
    const message = nameTurnStoppedByPerson(reported, 'turnId' in reported && reported.turnId === turnStoppedByPerson);
    if (message.kind === 'connected-account-identity-observed') {
      const signal = abortController.signal;
      connectedAccountObservationSerial = connectedAccountObservationSerial.then(async () => {
        if (signal.aborted) return;
        try {
          if (!daemonTurnContributionsBridge?.observeConnectedAccountIdentity) {
            throw new Error('connected_account_identity_observation_unavailable');
          }
          await daemonTurnContributionsBridge.observeConnectedAccountIdentity(message, { signal });
        } catch {
          if (!signal.aborted) {
            logger.warn('[connected-services] Provider account observation was not accepted by the daemon');
          }
        }
      });
    }
    if (message.kind === 'turn-cancelled') {
      logger.debug(`${params.config.uiLogPrefix} Runtime cancellation observed`, {
        turnId: message.turnId,
        emittedAtMs: message.emittedAtMs,
        pendingTranscriptProjections: pendingRuntimeTranscriptProjections.size,
      });
    }
    const questionWaitTurnId = params.session.readQuestionWaitTurnId?.() ?? null;
    if (message.kind === 'turn-start') {
      if (hostReadyCapture?.turnId === null && message.startedBy === 'host') {
        hostReadyCapture.turnId = message.turnId;
      }
      activeRuntimeTranscriptTurnId = message.turnId;
      const state = readTurnTranscriptState(message.turnId);
      if (consumeAdoptedSessionTurn(message.turnId, environment)) {
        state.adoptedReadyCapture = { turnId: message.turnId, snapshotScope: null };
        tookOverTurn = true;
      }
      delete state.failure;
      // A turn the Agent starts itself has no input; its admission says whom it goes on for.
      const admission = hookRuntimeForCallbacks.readActiveTurnAdmissionWitness?.();
      if (admission?.turnId === message.turnId) {
        if (admission.actionRequestAttributionV1) state.actionRequestAttributionV1 = admission.actionRequestAttributionV1;
      } else if (!state.hasAcceptedInput && latestOtherPerson) {
        // Without an admission it may still finish what another person asked for earlier.
        state.actionRequestAttributionV1 = withoutKnownPerson(latestOtherPerson, message.turnId);
      } else if (!state.hasAcceptedInput && tookOverTurn) {
        state.requesterLost = true;
      }
      const startSeq = params.session.getLastObservedMessageSeq?.();
      if (typeof startSeq === 'number' && Number.isSafeInteger(startSeq) && startSeq >= 0) state.startSeqExclusive = startSeq;
    }
    if (message.kind === 'turn-progress' && message.typedInTerminal) {
      const admission = hookRuntimeForCallbacks.readActiveTurnAdmissionWitness?.();
      // Until now it could have been anybody's.
      if (admission?.turnId === message.turnId) readTurnTranscriptState(message.turnId).actionRequestAttributionV1 = admission.actionRequestAttributionV1;
    }
    if (tookOverTurn) takenOverHomeId ??= params.session.getServerIdentityId();
    const state = activeRuntimeTranscriptTurnId ? runtimeTranscriptStateByTurnId.get(activeRuntimeTranscriptTurnId) : undefined;
    if (state && !state.hasAcceptedInput && !state.actionRequestAttributionV1) {
      const admission = hookRuntimeForCallbacks.readActiveTurnAdmissionWitness?.();
      // Whose turn it is without a known cause is only decided after it began.
      if (admission?.turnId === activeRuntimeTranscriptTurnId) {
        delete state.requesterLost;
        state.actionRequestAttributionV1 = admission.actionRequestAttributionV1;
      }
    }
    if (message.kind === 'input-accepted') {
      const event = message;
      const state = readTurnTranscriptState(event.delivery.turnId);
      for (const localId of event.inputIds) {
        state.userLocalIds.add(localId);
        const requester = requestAttributionByInputLocalId.get(localId);
        const previous = state.actionRequestAttributionV1;
        const either = requester ?? previous;
        // A turn several people worked on has no single requester.
        const fromAnotherPerson = requester?.fromAnotherPerson ?? previous?.fromAnotherPerson;
        state.actionRequestAttributionV1 = state.hasAcceptedInput && either && (requester?.requester?.accountId !== previous?.requester?.accountId
          || requester?.fromAnotherPerson !== previous?.fromAnotherPerson)
          ? withoutKnownPerson({ ...either, ...(fromAnotherPerson ? { fromAnotherPerson } : {}) }, event.delivery.turnId) : requester;
        state.hasAcceptedInput = true;
      }
    }
    if (message.kind === 'transcript-message-committed'
      && message.role === 'user' && message.turnId) {
      readTurnTranscriptState(message.turnId).userLocalIds.add(message.messageId);
    }
    const parsedProjectionTurnId = message.kind === 'input-accepted'
      ? message.delivery.turnId
      : 'turnId' in message ? message.turnId : null;
    const projectionTurnId = isSessionScopedRuntimeTranscriptEvent(message)
      ? null
      : typeof parsedProjectionTurnId === 'string'
        ? parsedProjectionTurnId
        : activeRuntimeTranscriptTurnId;
    if (projectionTurnId
      && isForegroundTurnRuntimeTranscriptEvent(message)
      && ((message.kind === 'message-delta' && message.channel === 'assistant')
        || (message.kind === 'transcript-message-committed' && message.role === 'assistant'))
      && message.text.trim().length > 0) {
      readTurnTranscriptState(projectionTurnId).hasAssistantText = true;
    }
    if (params.config.publishHostRuntimeEvent) {
      try {
        params.config.publishHostRuntimeEvent(message);
      } catch {
        logger.debug(`${params.config.uiLogPrefix} Host Event publication failed (non-fatal)`, {
          error: 'host_event_publication_failed',
          eventKind: message.kind,
        });
      }
    }
    const readyCapture = hostReadyCapture?.turnId === projectionTurnId ? hostReadyCapture
      : projectionTurnId ? runtimeTranscriptStateByTurnId.get(projectionTurnId)?.adoptedReadyCapture : undefined;
    const projectedTranscript = projectRuntimeTranscript({
      session: params.session,
      provider: runtimeTranscriptProvider,
      runtimeMessageDeltaBridge,
      normalizedToolTurnChangeTracker,
      toolNormalizationSource,
      publishTurnChangeSet: repositoryCheckpointLifecycle?.publishTurnChangeSet,
      onTurnChangeFacts: ({ turnId, changedFiles }) => { readTurnTranscriptState(turnId).changedFiles = changedFiles; },
      mcpServerIdentities: params.config.mcpServerIdentities,
      skillDelivery: params.config.readSkillDelivery?.(),
      usageAccount: params.config.skillUsageAccount,
      event: message,
      ...(message.kind === 'turn-failed' ? { actionRequestAttributionV1: readClosingRowRequester(message.turnId) } : {}),
      questionWaitTurnId,
      priorProjection: runtimeTranscriptProjectionSerial,
    });
    const transcriptProjection = (async () => {
      let transcriptProjectionError: unknown = null;
      let projectionResult: RuntimeTranscriptProjectionResult | undefined;
      try {
        projectionResult = await projectedTranscript;
      } catch (error) {
        transcriptProjectionError = error;
      }
      if (projectionTurnId && projectionResult?.projected && projectionResult.finalAssistantMessageSeq !== undefined) {
        const state = readTurnTranscriptState(projectionTurnId);
        state.finalAssistantMessageSeq = Math.max(state.finalAssistantMessageSeq ?? 0, projectionResult.finalAssistantMessageSeq);
      }
      if (projectionTurnId && projectionResult?.projected && projectionResult.terminalSourceMessage) {
        readTurnTranscriptState(projectionTurnId).terminalSourceMessage = projectionResult.terminalSourceMessage;
      }
      try {
        await observeAgentStreamTokenEvent({
          event: message,
          agentId: params.policyAgentId,
          observeAgentStreamToken,
          uiLogPrefix: params.config.uiLogPrefix,
        });
        // Accepted failures are projected with their enriched lifecycle issue
        // at terminal mutation admission. Input rejections have no accepted turn.
        if (message.kind === 'turn-failed' && projectionTurnId) {
          readTurnTranscriptState(projectionTurnId).failureEvent = message;
        } else {
          await runtimeFailureTranscriptProjector(message);
        }
      } catch (error) {
        transcriptProjectionError ??= error;
      }
      if (
        projectionTurnId
        && (message.kind === 'turn-complete' || message.kind === 'turn-failed'
          || message.kind === 'turn-cancelled')
      ) {
        const state = readTurnTranscriptState(projectionTurnId);
        if (message.kind === 'turn-complete' && state.hasAssistantText
          && state.finalAssistantMessageSeq === undefined && !homeRefused && !params.session.isTranscriptKeptOutsideHome?.()) {
          transcriptProjectionError ??= new RuntimeTranscriptRequiredAdmissionError('delivery_not_confirmed', message.kind);
        }
      }
      if (
        readyCapture && readyCapture.context === undefined
        && (message.kind === 'turn-complete' || message.kind === 'turn-failed'
          || message.kind === 'turn-cancelled')
      ) {
        // The ordered terminal projection has flushed this host turn's text.
        // Capture it before a successor can update the Session snapshot.
        readyCapture.context = {
          assistantPreviewText: transcriptProjectionError ? null : params.session.getTurnAssistantTextSnapshotStore?.()
            ?.getCurrentTurnSnapshot({ turnToken: readyCapture.snapshotScope?.turnToken ?? null })?.normalizedText ?? null,
          ...(!transcriptProjectionError && message.kind === 'turn-complete'
            && questionWaitTurnId !== message.turnId && projectionResult?.projected ? {
              completedTurn: { turnId: message.turnId,
                ...(projectionResult.terminalSourceMessage ? { original: projectionResult.terminalSourceMessage } : {}),
              },
            } : {}),
        };
      }
      if (transcriptProjectionError) {
        throw transcriptProjectionError;
      }
    })();
    const loggedTranscriptProjection = transcriptProjection.then(
      () => undefined,
      (error) => {
        if (
          projectionTurnId
          && error instanceof RuntimeTranscriptRequiredAdmissionError
        ) {
          readTurnTranscriptState(projectionTurnId).failure = error;
        }
        const causeDiagnostic = error instanceof RuntimeTranscriptRequiredAdmissionError && error.cause !== undefined
          ? {
            ...readUnexpectedActionErrorDiagnosticV1(error.cause),
            ...projectActionFailureCauseV1(error.cause, undefined, { allowUnknownErrorCode: false }),
          }
          : null;
        const originalCauseDiagnostic = error instanceof RuntimeTranscriptRequiredAdmissionError && error.cause instanceof Error
          ? readUnexpectedActionErrorDiagnosticV1(error.cause.cause)
          : null;
        logger.debug(
          error instanceof RuntimeTranscriptRequiredAdmissionError
            ? `${params.config.uiLogPrefix} Required runtime transcript admission failed`
            : `${params.config.uiLogPrefix} Runtime transcript projection failed (non-fatal)`,
          {
            error: error instanceof RuntimeTranscriptRequiredAdmissionError
              ? error.code
              : 'runtime_transcript_projection_failed',
            eventKind: message.kind,
            ...(error instanceof RuntimeTranscriptRequiredAdmissionError
              ? { reason: error.reason }
              : {}),
            ...(message.kind === 'transcript-message-committed' ? { role: message.role } : {}),
            ...(causeDiagnostic ? {
              causeErrorClass: causeDiagnostic.errorClass,
              causeErrorCode: causeDiagnostic.errorCode,
              causeStackFrames: [...(originalCauseDiagnostic?.stackFrames ?? []), ...causeDiagnostic.stackFrames],
            } : {}),
          },
        );
      },
    );
    void loggedTranscriptProjection;
    trackRuntimeTranscriptProjection(transcriptProjection, ++runtimeTranscriptEventNumber);
    runtimeTranscriptProjectionSerial = transcriptProjection.then(
      () => undefined,
      () => undefined,
    );
    let failureLineWritten: Promise<void> | null = null;
    if (message.kind === 'turn-complete' || message.kind === 'turn-failed' || message.kind === 'turn-cancelled') {
      const state = readTurnTranscriptState(message.turnId);
      state.endEventNumber = runtimeTranscriptEventNumber;
      if (message.kind === 'turn-failed') failureLineWritten = new Promise(resolve => { state.releaseNextTurnRows = resolve; });
    }
    sessionTurnLifecycle.observeRuntimeEvent(message);
    if (failureLineWritten) {
      // A turn's failure line stands before every row of the next one. A turn whose end writes no line
      // (never accepted, or the write failed) holds nothing back once that end is settled.
      const settled = Promise.race([failureLineWritten, sessionTurnLifecycle.drainAcceptedLifecycle()]);
      runtimeTranscriptProjectionSerial = runtimeTranscriptProjectionSerial.then(() => settled);
    }
    setThinkingState(sessionTurnLifecycle.hasActiveTurn());
    const observation = mapRuntimeMessageToTerminalLifecycleObservation({
      agentId: params.policyAgentId,
      message,
    });
    if (observation) {
      terminalTurnStateMachine.observe(observation);
    }
    if (message.kind === 'runtime-ended') {
      runtimeEndedWithoutCleanExit = true;
      if (message.cause === 'processExited' && hasExitingHeldSessionTranscript()) {
        // Transcript replay and terminal turn publication still need the
        // Session transport and its current cancellation scope.
        void drainRuntimeTranscriptProjections().then(() => requestRuntimeEndedTermination());
      } else {
        requestRuntimeEndedTermination();
      }
    }
  };
  let unsubscribeRuntimeEvents = (): void => undefined;
  const subscribeRuntimeEventsRequired = (): void => {
    let unsubscribe: unknown;
    try {
      hookRuntimeForCallbacks.setOnRollbackBoundary?.((input) => sessionTurnLifecycle.observeRollbackBoundary(input));
      unsubscribe = runtimeForPromptLoop.subscribeRuntimeEvents(observeRuntimeLifecycleMessage);
    } catch {
      throw new RuntimeEventSubscriptionRequiredError('subscription_failed');
    }
    if (typeof unsubscribe !== 'function') {
      throw new RuntimeEventSubscriptionRequiredError('invalid_unsubscribe');
    }
    unsubscribeRuntimeEvents = () => {
      hookRuntimeForCallbacks.setOnRollbackBoundary?.(null);
      unsubscribe();
    };
  };
  let runtimeEventsUnsubscribed = false;
  const unsubscribeRuntimeEventsOnce = (): void => {
    if (runtimeEventsUnsubscribed) return;
    runtimeEventsUnsubscribed = true;
    sessionTurnLifecycle.dispose();
    unsubscribeRuntimeEvents();
  };
  const runtimeOverrideTarget: RuntimeOverrideTarget = createRuntimeOverrideTarget({
    runtime: runtimeForPromptLoop,
    transitionModelSelection: params.transitionModelSelection,
  });
  const resolveFreshSessionSystemPrompt = params.resolveFreshSessionSystemPrompt
    ?? createSessionPromptPlanResolver({
      opts: params.opts, session: params.session, agentId: params.policyAgentId,
      agentCatalog: params.agentCatalogEntry,
      machineId: params.machineId, directory: params.runtimeDirectory,
      memoryRecallGuidanceEnabled: params.memoryRecallGuidanceEnabled,
      readNativeSessionId: () => runtimeForPromptLoop.readSessionIdentity().sessionId,
      resolveRoleContext: params.resolveSessionRolePromptContext,
      daemonBridge: daemonTurnContributionsBridge,
    });
  const runtimeForInFlightSteer: { current: RuntimeTurnOperations | null } = { current: runtimeForPromptLoop };
  let shouldExit = false;
  let requesterAccessLost = false;
  // Ends intake; the admitted turn keeps its own lifetime.
  const endAfterCurrentTurn = (): void => {
    requesterAccessLost = true;
    shouldExit = true;
    params.permissionModeState.messageQueue.close();
  };
  // The next start of the Session gets the sign-ins it was lent anew; this process keeps the ones it started with.
  const lentAccessEndsAtMs = Number(environment[HAPPIER_CONNECTED_SERVICE_ACCESS_ENDS_AT_MS_ENV_KEY]);
  let lentAccessTimer: NodeJS.Timeout | undefined;
  const awaitLentAccessEnd = (): void => {
    const remainingMs = lentAccessEndsAtMs - Date.now();
    if (remainingMs <= 0) return endAfterCurrentTurn();
    lentAccessTimer = setTimeout(awaitLentAccessEnd, Math.min(2_147_483_647, remainingMs));
  };
  if (lentAccessEndsAtMs) awaitLentAccessEnd();
  // This process keeps the sign-in it started with, so a refusal is final here; the next start brings the present one.
  const unsubscribeHomeConnection = params.session.subscribeToSessionConnectionState?.(state => {
    if (state.phase !== 'auth_failed') return;
    homeRefused = true;
    // A program somebody has open in their terminal stays with them.
    if (params.opts.startedBy !== 'terminal') endAfterCurrentTurn();
  });
  let abortController = new AbortController();
  let cleanupPromise: Promise<void> | null = null;
  let runnerTerminationWork: Promise<void> | null = null;
  let runtimeDisposeReason: RuntimeTurnDisposeReason = 'runtime_recovery';
  let runtimeDisposePromise: Promise<void> | null = null;
  const disposeRuntimeOnce = (reason: RuntimeTurnDisposeReason): Promise<void> => {
    runtimeDisposePromise ??= (async () => {
      // Physical runner retirement owns every child Run in this generation.
      // Start child cleanup before native or transport cleanup can suspend it.
      // A mode handoff/recovery retains the Session's independent child work.
      const outcomes = await Promise.allSettled([
        ...(reason === 'host_shutdown' || reason === 'session_closed'
          ? [Promise.resolve().then(() => params.session.disposeExecutionRuns(reason))]
          : []),
        Promise.resolve().then(() => runtimeForPromptLoop.resetOrDisposeRuntime(reason)),
      ]);
      const failures = outcomes.filter((outcome): outcome is PromiseRejectedResult => outcome.status === 'rejected');
      if (failures.length === 1) throw failures[0]!.reason;
      if (failures.length > 1) throw new AggregateError(failures.map(failure => failure.reason), 'Runner retirement failed');
    })().catch((error: unknown) => {
      runtimeDisposePromise = null;
      throw error;
    });
    return runtimeDisposePromise;
  };
  let startupCoordinatorStarted = false;

  const startStartupCoordinator = async (): Promise<void> => {
    if (startupCoordinatorStarted) return;
    if (!params.startupCoordinator?.start) return;
    startupCoordinatorStarted = true;
    await params.startupCoordinator.start();
  };

  const cancelCurrentTurn = (permissionScope: 'foreground' | 'session', reason: RuntimeTurnCancelReason, replacementInputIds?: readonly string[]) => {
    logger.debug(`${params.config.uiLogPrefix} Abort requested`);
    resetAssistantTextSnapshotTurnScope(params.session, 'abort');
    abortController.abort();
    abortController = new AbortController();
    // Permission withdrawal may await Home persistence. Native cancellation
    // must propagate while that independent write is still pending.
    let explicitStop = permissionScope === 'foreground';
    const permissions = (async () => {
      if (!explicitStop) {
        try {
          // Daemon Stop commits its intent before signalling, but the local
          // socket projection can lag. Read the canonical snapshot before
          // deciding whether this physical retirement withdraws questions.
          await params.session.refreshSessionSnapshotFromServerRequired({ reason: 'explicit-drain', afterCurrentRead: true });
          const stop = readSessionExplicitStopV1FromMetadata(params.session.getMetadataSnapshot());
          explicitStop = stop !== null && !('status' in stop);
        } catch {
          logger.infoFile(`${params.config.uiLogPrefix} Stop intent unavailable during runtime retirement; preserving questions`, {
            error: 'retirement_stop_intent_unavailable',
          });
        }
      }
      try {
        await params.permissionHandler.reset(explicitStop ? { scope: 'foreground' } : undefined);
      } catch {
        logger.infoFile(`${params.config.uiLogPrefix} Permission reset failed during Stop; continuing runtime cancellation`, {
          error: 'permission_reset_failed',
        });
      }
    })();
    const completed = Promise.all([
      permissions,
      (async () => {
        try {
          await runtimeForPromptLoop.cancelTurn(reason);
        } catch (error) {
          let errorCode = 'runtime_cancel_failed';
          try {
            errorCode = readRpcErrorCode(error) || errorCode;
          } catch { /* An exception with hostile accessors is an untyped failure. */ }
          logger.infoFile(`${params.config.uiLogPrefix} Failed to cancel current operation`, {
            error: errorCode,
          });
          const [firstInputId, ...laterInputIds] = replacementInputIds ?? [];
          if (firstInputId !== undefined) {
            const diagnostic = readStopAndSendRefusal(error);
            if (diagnostic) {
              void runtimeFailureTranscriptProjector({ kind: 'input-rejected', sessionId: params.session.sessionId,
                inputIds: [firstInputId, ...laterInputIds], emittedAtMs: Date.now(), diagnostic, retryable: false })?.catch(() => {
                logger.infoFile(`${params.config.uiLogPrefix} Failed to record the reason Stop and send was refused`);
              });
            }
          }
          throw new RpcError('The active turn could not be interrupted', errorCode);
        }
      })(),
    ]).then(() => undefined);
    return { permissions, completed, isExplicitStop: () => explicitStop };
  };
  const handleAbort = (replacementInputIds?: readonly string[]) => {
    turnStoppedByPerson = activeRuntimeTranscriptTurnId;
    return cancelCurrentTurn('foreground', 'user', replacementInputIds).completed;
  };
  const settleExplicitlyStoppedTurn = async (): Promise<void> => {
    if (!sessionTurnLifecycle.hasActiveTurn() || !activeRuntimeTranscriptTurnId) return;
    if (runtimeForPromptLoop.explicitTurnCancellationSupported === false) {
      // Best effort: the Session's own close delivers what it still can.
      const { providerName } = params.config;
      const localId = `${activeRuntimeTranscriptTurnId}:disconnected`;
      void Promise.resolve().then(() => params.session.enqueueAgentMessageCommitted?.(runtimeTranscriptProvider, {
        type: 'message',
        message: `Happier only disconnected. This turn goes on at ${providerName}. Open ${providerName} to check it.`,
      }, { localId, provenance: { kind: 'non_dependent', source: 'background' } })).catch(() => {
        logger.debug(`${params.config.uiLogPrefix} The line about the running turn was not written`);
      });
    }
    // Successful disposal after an admitted person Stop establishes host
    // cancellation even when native cleanup retires its event subscribers.
    // Reuse terminal projection and reply custody; an abort request alone
    // cannot establish this outcome, nor replace an observed native terminal.
    observeRuntimeLifecycleMessage({
      sequence: 0,
      sessionId: params.session.sessionId,
      emittedAtMs: Date.now(),
      kind: 'turn-cancelled',
      turnId: activeRuntimeTranscriptTurnId,
      cause: 'user',
    });
    await drainRuntimeTranscriptProjections();
    await sessionTurnLifecycle.drainAcceptedLifecycle();
  };
  params.setAbortRequestedCallback(handleAbort, () => abortController.signal);
  let inkInstance: ReturnType<typeof render> | null = null;
  let staticControl: RemoteModeStaticControl | null = null;
  let terminalDisplayRequested = false;
  let terminalDisplayMount: Promise<void> | null = null;
  const requestTerminalExit = async (): Promise<void> => {
    terminationHandlers.requestTermination({
      kind: 'signal',
      signal: 'SIGINT',
    });
    await terminationHandlers.whenTerminated;
  };
  const mountTerminalDisplay = async (): Promise<void> => {
    if (!hasTTY || shouldExit || inkInstance || staticControl) return;
    terminalDisplayRequested = true;
    const startingMode = resolvedStartingMode;
    const shouldMountRemoteOnlyTerminalDisplay =
      startingMode.kind === 'remote-only' && remoteControlSurface !== 'none';
    if (!shouldMountRemoteOnlyTerminalDisplay && remoteControlSurface === 'static') {
      staticControl = startRemoteModeStaticControlFn({
        providerName: params.config.providerName,
        stdin: process.stdin,
        stdout: process.stdout,
        allowSwitchToTerminal: false,
        onExit: requestTerminalExit,
      });
      return;
    }
    if (!shouldMountRemoteOnlyTerminalDisplay && remoteControlSurface !== 'ink') return;
    terminalDisplayMount ??= (async () => {
      // The catalog/daemon can construct plans without initializing the TUI.
      // Only this existing Ink-render branch owns loading its complete subtree.
      const displayProps = {
        messageBuffer: params.messageBuffer,
        logPath: environment.DEBUG ? logger.getLogPath() : undefined,
        onExit: requestTerminalExit,
      };
      const reactModule = import('react').then(module => ({ ...module.default, ...module }));
      const displayElement = shouldMountRemoteOnlyTerminalDisplay
        ? Promise.all([
            reactModule,
            params.deps.remoteOnlyTerminalDisplayComponent
              ? Promise.resolve(params.deps.remoteOnlyTerminalDisplayComponent)
              : import('./display/remoteOnlyTerminal').then(module => module.RemoteOnlyTerminalDisplay),
          ]).then(([React, Display]) => React.createElement(Display, {
            ...displayProps,
            backendDisplayName: params.config.backendDisplayName,
            requestedMode: startingMode.requestedMode,
          }))
        : Promise.all([reactModule, params.config.loadTerminalDisplay()])
          .then(([React, Display]) => React.createElement(Display, displayProps));
      const [{ render }, element] = await Promise.all([import('ink'), displayElement]);
      // An attach/unmount or termination can retire this request while its
      // module loads. Do not clear or redraw the newly owned terminal then.
      if (!terminalDisplayRequested || shouldExit) return;
      console.clear();
      inkInstance = (params.deps.renderFn ?? render)(element, { exitOnCtrlC: false, patchConsole: false });
    })().catch((error: unknown) => {
      // The display only follows the Session: other devices keep working with it, and a later mount tries again.
      logger.warnLocalFile(`${params.config.uiLogPrefix} Failed to show the terminal display`, error);
      if (terminalDisplayRequested && !shouldExit) {
        process.stdout.write("The terminal display isn't available. The session continues.\n");
      }
    }).finally(() => {
      terminalDisplayMount = null;
    });
    await terminalDisplayMount;
  };
  const unmountTerminalDisplay = async (): Promise<void> => {
    terminalDisplayRequested = false;
    if (staticControl) {
      await staticControl.stop();
      staticControl = null;
    }
    if (!inkInstance) return;
    inkInstance.unmount();
    inkInstance = null;
  };

  const getKeepAliveMode = (): HostSessionKeepAliveMode =>
    params.config.resolveKeepAliveMode?.()
    ?? (terminalRemoteModeLoop ? activeTerminalRemoteMode : 'remote');
  let lastKeepAliveSentAt = 0;
  let lastKeepAliveSignature: string | null = null;
  let keepAliveStopped = false;
  const stopKeepAlive = (): void => {
    keepAliveStopped = true;
  };
  const publishKeepAlive = (): void => {
    if (keepAliveStopped) return;
    const now = Date.now();
    const mode = getKeepAliveMode() === 'terminal' ? 'local' : 'remote';
    const signature = `${params.session.sessionId}:${params.runtimeState.thinking ? 'thinking' : 'idle'}:${mode}`;
    if (lastKeepAliveSignature === signature && now - lastKeepAliveSentAt < KEEP_ALIVE_DUPLICATE_SUPPRESSION_MS) return;
    params.session.keepAlive(params.runtimeState.thinking, mode);
    lastKeepAliveSignature = signature;
    lastKeepAliveSentAt = now;
  };
  const setThinkingState = (value: boolean): void => {
    const thinking = value || sessionTurnLifecycle.hasActiveTurn();
    if (params.runtimeState.thinking === thinking) return;
    params.runtimeState.thinking = thinking;
    publishKeepAlive();
  };
  publishKeepAlive();

  // Another person's Session without their sign-in: this process holds the Session key only, and of the exit
  // facts just the reason lies under that key. The App reads it once the Session has ended.
  const writeReasonUnderSessionKey = async (reason?: SessionLifecycleStateReason): Promise<void> =>
    await params.session.updateMetadata(({ lifecycleStateReason: _previous, ...metadata }) => ({
      ...metadata, ...(reason ? { lifecycleStateReason: reason } : {}) }));
  if (!params.session.hasOwnerMetadataAuthority() && params.session.getMetadataSnapshot()?.lifecycleStateReason) {
    void writeReasonUnderSessionKey().catch(() => logger.debug('[SESSION] Earlier end reason was not cleared'));
  }
  let closeFailedSession = false;
  const endSessionAfterProcessExit = async (cleanExit: boolean,
    lifecycleStateReason?: SessionLifecycleStateReason): Promise<void> => {
    try {
      if (cleanExit && params.session.hasOwnerMetadataAuthority()) {
        // One exit write; a reason named by the host's own Stop rides on it.
        const lifecycleExit = { stoppedAt: Date.now(), ...(lifecycleStateReason ? { reason: lifecycleStateReason } : {}) };
        await writeSessionOwnerRuntimeFacts({
          session: params.session,
          facts: { lifecycleExit },
          writeLocally: () => params.session.updateMetadataAsCurrentPublisher(metadata =>
            applySessionLifecycleExit(metadata, lifecycleExit)),
          publishToDaemon: params.publishOwnerRuntimeFacts,
        });
      } else if (cleanExit && lifecycleStateReason) {
        await writeReasonUnderSessionKey(lifecycleStateReason);
      }
    } finally {
      // Metadata failure or a superseded publisher must not skip the existing
      // semantic-end/transport cleanup; its own authority checks still apply.
      await params.session.endSessionAndClose();
    }
  };
  const cleanupOnce = (): Promise<void> => {
    cleanupPromise ??= (async () => {
      unsubscribeHomeConnection?.();
      clearTimeout(lentAccessTimer);
      if (closeFailedSession) params.session.prepareForClose();
      unsubscribeRuntimeEventsOnce();
      await drainRuntimeTranscriptProjections();
      // Normal completion retains accepted marker custody until it drains.
      // Termination retires publication separately when the daemon is quiescing.
      await sessionTurnLifecycle.drainAcceptedLifecycle();
      sessionTurnLifecycle.retireAcceptedLifecyclePublication();
      releaseFinishedObservation?.();
      if (closeFailedSession) {
        // Failed startup/terminal admission still owns an open Session RPC
        // channel. Withdraw controls and settle its callers through normal
        // close before native cleanup can wait on those same observers.
        try {
          try {
            await onBeforeSessionClose?.({ session: params.session, runtime: hookRuntimeForCallbacks });
          } finally {
            await params.session.close();
          }
        } catch {
          logger.debug(`${params.config.uiLogPrefix} Failed Session close rejected (non-fatal)`, {
            error: 'failed_session_close_failed',
          });
        }
      }
      await params.config.lifecycleHooks?.onBeforeDispose?.({ session: params.session, runtime: hookRuntimeForCallbacks });
      await cleanupBackendRunResourcesFn({
        stopKeepAlive,
        reconnectionHandle: params.reconnectionHandle,
        stopMcpServer: () => params.happyMcpServerStop(),
        resetRuntime: () => disposeRuntimeOnce(runtimeDisposeReason),
        unmountUi: unmountTerminalDisplay,
      });
      await params.startupCoordinator?.cleanup?.();
      await params.config.onDispose?.({ session: params.session, runtime: hookRuntimeForCallbacks });
    })();
    return cleanupPromise;
  };

  const terminationHandlers = registerRunnerTerminationHandlersFn({
    process,
    exit: (code) => process.exit(code),
    ...(params.config.processLifecycleOwnership
      ? { processLifecycleOwnership: params.config.processLifecycleOwnership }
      : {}),
    sessionExitReport: { sessionId: params.session.sessionId },
    onTerminate: (event, outcome) => {
      const cleanProcessExit = outcome.exitCode === 0 && !runtimeEndedWithoutCleanExit;
      const work = (async () => {
        const stoppedByPerson = event.kind === 'signal' && (event.stoppedByPerson || params.session.wasStoppedByPerson?.());
        runtimeDisposeReason = stoppedByPerson ? 'session_closed' : resolveRunnerRuntimeDisposalReason(event);
        if (stoppedByPerson) turnStoppedByPerson = activeRuntimeTranscriptTurnId;
        shouldExit = true;
        try {
          let permissionRetirement = Promise.resolve();
          let isExplicitStop = () => false;
          await abortAndDisposeRunnerRuntime({
            retireUndispatchedInput: () => params.session.retireUndispatchedProviderInput(),
            // Physical retirement keeps durable questions for the replacement
            // runner. Only explicit Stop withdraws them at the foreground owner.
            abortActiveTurn: () => {
              const cancellation = event.kind === 'killSession'
                ? cancelCurrentTurn('foreground', 'sessionDispose')
                : cancelCurrentTurn('session', 'hostShutdown');
              permissionRetirement = cancellation.permissions;
              isExplicitStop = cancellation.isExplicitStop;
              return cancellation.completed;
            },
            disposeRuntime: disposeRuntimeOnce,
            reason: runtimeDisposeReason,
          });
          // Native disposal stays independent of provider cancellation. Keep
          // the transport alive until request retirement has read Stop intent.
          await permissionRetirement;
          if (stoppedByPerson || isExplicitStop()) await settleExplicitlyStoppedTurn();
          params.session.prepareForClose();
          unsubscribeRuntimeEventsOnce();
          await drainRuntimeTranscriptProjections();
          sessionTurnLifecycle.retireAcceptedLifecyclePublication();
          await sessionTurnLifecycle.drainAcceptedLifecycle();
          await onBeforeSessionClose?.({
            session: params.session,
            runtime: hookRuntimeForCallbacks,
          });
          // Termination ends the runtime, never the Happy session's lifecycle intent:
          // the session becomes inactive and stays resumable. Archiving is a separate
          // user-intent action owned by the session archive service.
          await endSessionAfterProcessExit(cleanProcessExit, event.kind === 'signal'
            ? event.lifecycleStateReason ?? params.session.getStopReason?.() ?? undefined : undefined);
        } finally {
          await cleanupOnce();
        }
      })();
      runnerTerminationWork = work.then(
        () => undefined,
        () => undefined,
      );
      return work;
    },
  });
  requestRuntimeEndedTermination = () => {
    terminationHandlers.requestTermination({ kind: 'exit', code: 0 });
  };

  params.session.rpcHandlerManager.registerHandler('abort', async () => {
    if (runtimeForPromptLoop.explicitTurnCancellationSupported === false) {
      return { ok: false, errorCode: 'unsupported_action', error: 'unsupported_action:session.turn.cancel' };
    }
    await handleAbort();
    return undefined;
  });
  params.session.rpcHandlerManager.registerHandler(SESSION_RPC_METHODS.SESSION_COMPACT, async (request: unknown) => {
    const { instructions } = SessionCompactRequestV1Schema.parse(request);
    return params.permissionModeState.manualCompaction.enqueue({
      text: instructions === undefined ? '/compact' : `/compact ${instructions}`,
      localId: null,
    }, {
      permissionMode: params.permissionModeState.getCurrentPermissionMode() ?? params.opts.permissionMode ?? 'default',
      suppressUserEcho: true,
    });
  });
  const requestRuntimeStop = async () => {
    logger.debug(`${params.config.uiLogPrefix} Kill session requested`);
    await requestExplicitRunnerStop({
      retireUndispatchedInput: () => params.session.retireUndispatchedProviderInput(),
      abortActiveTurn: () => cancelCurrentTurn('foreground', 'sessionDispose').completed,
      disposeRuntime: disposeRuntimeOnce,
      requestTermination: terminationHandlers.requestTermination,
      whenTerminated: terminationHandlers.whenTerminated,
    });
  };
  params.config.onRuntimeStopReady?.(requestRuntimeStop);
  registerKillSessionHandlerFn(params.session.rpcHandlerManager, requestRuntimeStop);

  try {
    if (!shouldExit) {
      // Preparing native presentation can start a resumed provider turn.
      // Its start and completion must reach the same lifecycle as queued input.
      subscribeRuntimeEventsRequired();
      const presentation = params.prepareStartupPresentation ? await params.prepareStartupPresentation() : null;
      if (presentation) {
        terminalRemoteModeLoop = presentation.terminalRemoteModeLoop;
        if (presentation.ownsCurrentTerminalDisplay) shouldRenderTerminalDisplay = false;
      }
    }
    resolvedStartingMode = readStartingMode();
    activeTerminalRemoteMode = resolvedStartingMode.kind === 'switching' ? resolvedStartingMode.startingMode : 'remote';
    params.config.onTerminalDisplayControllerReady?.({
      mount: mountTerminalDisplay,
      unmount: unmountTerminalDisplay,
      isMounted: () => inkInstance !== null || staticControl !== null,
    });
    if (!shouldExit) {
      // An Agent that opens its own screen here never shows the following view first.
      const opensAgentScreen = terminalRemoteModeLoop?.ownsCurrentTerminalDisplay === true
        && activeTerminalRemoteMode === 'terminal';
      if (hasTTY && shouldRenderTerminalDisplay && !opensAgentScreen) await mountTerminalDisplay();
      if (!shouldExit) {
        await startStartupCoordinator();
      }
    }
  } catch (error) {
    terminationHandlers.dispose();
    shouldExit = true;
    abortController.abort();
    closeFailedSession = true;
    try {
      await cleanupOnce();
    } catch {
      logger.debug(
        `${params.config.uiLogPrefix} Shared startup coordinator cleanup failed after startup rejection (non-fatal)`,
        { error: 'startup_coordinator_cleanup_failed' },
      );
    }
    throw error;
  }

  // Opaque Agent identity: presence gates the strict-resume path below, and
  // the value itself reaches the prompt loop byte for byte.
  const initialResumeId = readNonBlankOpaqueIdentifier(params.initialResumeId) ?? '';
  const resolvePendingCountForHandoff = async (): Promise<number> => {
    const pendingQueueState = params.session.getPendingQueueState?.();
    if (pendingQueueState?.known) {
      return Math.max(0, pendingQueueState.pendingCount);
    }
    if (typeof params.session.shouldAttemptPendingMaterialization === 'function'
      && !params.session.shouldAttemptPendingMaterialization()) {
      return 0;
    }
    return 1;
  };
  const resolveResumeReadiness = (): { ready: boolean; detail?: string } => {
    const adapterReadiness = terminalRemoteModeLoop?.getResumeReadiness?.();
    if (adapterReadiness?.ready) {
      return adapterReadiness;
    }
    try {
      const runtimeIdentity = runtimeForPromptLoop.readSessionIdentity();
      const sessionId = typeof runtimeIdentity.sessionId === 'string' ? runtimeIdentity.sessionId.trim() : '';
      if (sessionId.length > 0 || initialResumeId.length > 0) {
        return { ready: true };
      }
    } catch {
      return adapterReadiness ?? { ready: false, detail: 'runtime_session_identity_unavailable' };
    }
    return adapterReadiness ?? { ready: false, detail: 'missing_runtime_session_identity' };
  };
  const normalizeRemoteHandoffResult = (result: unknown): HostSessionTerminalRemoteHandoffResult => {
    if (result === false) {
      return { ok: false, detail: 'remote_handoff_rejected' };
    }
    if (result && typeof result === 'object') {
      const record = result as Readonly<Record<string, unknown>>;
      if (record.ok === false) {
        return { ok: false, detail: 'remote_handoff_rejected' };
      }
      if (record.ok === true) {
        return { ok: true };
      }
    }
    return { ok: true };
  };
  const requestGracefulRemoteHandoff = async (
    reason: HostSessionTerminalRemoteHandoffReason,
  ): Promise<HostSessionTerminalRemoteHandoffResult> => {
    try {
      if (terminalRemoteModeLoop?.requestGracefulRemoteHandoff) {
        return normalizeRemoteHandoffResult(await terminalRemoteModeLoop.requestGracefulRemoteHandoff(reason));
      }
      const result = await params.session.rpcHandlerManager.invokeLocal('switch', { to: 'remote', reason });
      if (result && typeof result === 'object') {
        const record = result as Readonly<Record<string, unknown>>;
        if (typeof record.error === 'string') {
          return { ok: false, detail: 'remote_handoff_rejected' };
        }
      }
      return normalizeRemoteHandoffResult(result);
    } catch {
      logger.debug(`${params.config.uiLogPrefix} Failed to request remote handoff`, {
        error: 'remote_handoff_failed',
        reason,
      });
      return {
        ok: false,
        detail: 'remote_handoff_failed',
      };
    }
  };
  const beforePendingMaterialize = async (): Promise<boolean> => {
    const decision = resolvePendingQueueHandoff({
      currentMode: activeTerminalRemoteMode,
      remoteTurnInFlight: sessionTurnLifecycle.hasActiveTurn(),
      terminalTopology: terminalRemoteModeLoop?.topology ?? (terminalRemoteModeLoop ? 'exclusive' : null),
      terminalRemoteWritable: terminalRemoteModeLoop?.remoteWritable === true,
      terminalTurnState: terminalTurnStateMachine.getState(),
      pendingCount: await resolvePendingCountForHandoff(),
      resumeReadiness: resolveResumeReadiness(),
      intent: 'queue',
      nowMs: Date.now(),
    });
    if (decision.action.type === 'materialize_remote_pending') return true;
    if (decision.action.type === 'request_graceful_remote_handoff') {
      // Refused while the terminal is still starting: its readiness wakes the message again.
      await requestGracefulRemoteHandoff(decision.action.reason);
      return false;
    }
    if (decision.action.type === 'cancel_terminal_turn_then_handoff') {
      try {
        await runtimeForPromptLoop.cancelTurn();
        terminalTurnStateMachine.observe({
          type: 'turn_aborted',
          agentId: params.policyAgentId,
          reason: decision.action.abortReason,
          detail: decision.action.detail,
          source: 'lifecycle_event',
        });
      } catch {
        return false;
      }
      await requestGracefulRemoteHandoff('switch_now');
      return false;
    }
    return false;
  };
  let terminalRemoteModeLoopError: unknown = null;
  let terminalProcessExited = false;
  let terminalProcessExitedCleanly = false;
  const terminalRemoteModeLoopPromise = !shouldExit && terminalRemoteModeLoop && resolvedStartingMode.kind === 'switching'
    ? runTerminalRemoteSessionModeLoopFn({
        ...terminalRemoteModeLoop,
        startingMode: resolvedStartingMode.startingMode,
        onBeforeIteration: async (mode) => {
          activeTerminalRemoteMode = mode;
          if (terminalRemoteModeLoop.ownsCurrentTerminalDisplay === true) {
            if (mode === 'terminal') {
              await unmountTerminalDisplay();
            } else {
              await mountTerminalDisplay();
            }
          }
          await terminalRemoteModeLoop.onBeforeIteration?.(mode);
        },
        runTerminal: async (loopParams) => {
          if (shouldExit) return { type: 'exit', code: 0 };
          const result = await terminalRemoteModeLoop.runTerminal(loopParams);
          if (result.type === 'exit') {
            terminalProcessExited = true;
            terminalProcessExitedCleanly = result.code === 0;
            terminalTurnStateMachine.observe({
              type: 'process_exited',
              agentId: params.policyAgentId,
              exitCode: result.code,
            });
          } else if (result.followerNotice && hasTTY && !shouldExit) {
            if (remoteControlSurface === 'static') {
              process.stdout.write(`${result.followerNotice}\n`);
            } else if (remoteControlSurface === 'ink') {
              params.messageBuffer.addMessage(result.followerNotice, 'system');
            }
          }
          return result;
        },
        runRemote: async () => {
          if (shouldExit) return 'exit';
          activeTerminalRemoteMode = 'remote';
          return await terminalRemoteModeLoop.runRemote();
        },
        onModeChange: async (mode) => {
          activeTerminalRemoteMode = mode;
          await terminalRemoteModeLoop.onModeChange(mode);
          publishKeepAlive();
          // The pass that asked for the hand-over took nothing; the message still waits.
          if (mode === 'remote') params.session.wakePendingMaterialization?.();
        },
      }).catch((error: unknown) => {
        terminalRemoteModeLoopError = error;
        closeFailedSession = true;
      }).finally(() => {
        shouldExit = true;
        abortController.abort();
      })
    : null;

  let promptLoopError: unknown = null;
  try {
    await runPermissionModePromptLoopFn({
      providerName: params.config.providerName,
      agentMessageType: params.config.agentMessageType,
      explicitPermissionMode: params.opts.permissionMode,
      session: params.session,
      messageQueue: params.permissionModeState.messageQueue,
      manualCompaction: params.permissionModeState.manualCompaction,
      replaySeedRetirement: params.permissionModeState.replaySeedRetirement,
      turnRequester: params.permissionModeState.turnRequester,
      permissionHandler: params.permissionHandler,
      runtime: runtimeForPromptLoop,
      createOverrideSynchronizer: (isStarted, isInputSettled, onPermissionModeApplied): PromptLoopOverrideSynchronizer | RuntimeOverrideSynchronizers => {
        const sync = createRuntimeOverrideSynchronizersFn({
        agentTargetKey: buildBackendTargetKeyV2(params.opts.backendTarget
          ? params.opts.backendTarget
          : { kind: 'backend', backendId: params.policyAgentId, sourceKind: 'built_in' }),
        session: params.session,
        ...(params.permissionModeState.readConfigurationMetadata
          ? { readConfigurationMetadata: () => params.permissionModeState.readConfigurationMetadata!(params.session) } : {}),
        runtime: runtimeOverrideTarget,
        models: hookRuntime.models,
        isStarted,
        onPermissionModeApplied,
        configOptionRejectionTranscript: {
          session: params.session,
          provider: normalizeAcpProvider(params.config.agentMessageType, params.policyAgentId),
        },
        ...(params.capabilitySelection ? { capabilitySelection: {
          ...params.capabilitySelection,
          session: params.session,
          isStarted,
          isSettled: () => isInputSettled() && !sessionTurnLifecycle.hasActiveTurn() && !params.runtimeState.thinking,
        } } : {}),
        });
        capabilityOverrideSync = sync;
        return sync;
      },
      messageBuffer: params.messageBuffer,
      shouldExit: () => shouldExit,
      getAbortSignal: () => abortController.signal,
      keepAlive: () => publishKeepAlive(),
      setThinking: setThinkingState,
      onInputHandedOver: turnId => {
        const end = sessionTurnLifecycle.beginHandedOverTurn(turnId);
        setThinkingState(true);
        return end;
      },
      sendReady: sendReadyAfterSettlement,
      currentPermissionModeUpdatedAt: params.permissionModeState.getCurrentPermissionModeUpdatedAt(),
      getCurrentPermissionMode: params.permissionModeState.getCurrentPermissionMode,
      setCurrentPermissionMode: params.permissionModeState.setCurrentPermissionMode,
      setCurrentPermissionModeUpdatedAt: params.permissionModeState.setCurrentPermissionModeUpdatedAt,
      registerProviderAcceptedEffect,
      prepareAcceptedTitleInput: params.prepareAcceptedTitleInput,
      onBeforeTurnBegin: (input, snapshotScope) => {
        releaseFinishedObservation?.();
        const capture: HostReadyCapture = { turnId: null, snapshotScope };
        hostReadyCapture = capture;
        const contextOnly = input.hostContextOnly;
        describeAnswer = createSessionReviewAnswerDescriber({ review: input.reviewInput, provenance: input.inputProvenance,
          localInputId: input.localId, agentId: params.policyAgentId });
        preparedTurnFacts = stampTurnFacts({
          sessionWorkDepth: params.session.getWorkDepth?.() ?? 0,
          provenance: input.inputProvenance,
          hostContextOnly: contextOnly !== undefined,
          ...(contextOnly?.kind === 'workflow_step' ? {
            workflowInvocation: contextOnly.workflowInvocation,
            workflowWorkDepth: contextOnly.workDepth,
          } : {}),
        });
        return () => capture.context;
      },
      initialResumeId: initialResumeId || undefined,
      strictInitialResume: initialResumeId.length > 0,
      onPromptFailure: async (error, context) => {
        if (error instanceof RuntimeInputRejectionError) {
          await runtimeFailureTranscriptProjector(error.rejection);
          return;
        }
        await surfacePrimarySessionRuntimeIssue({
          provider: params.policyAgentId,
          cause: 'session_error',
          error,
          ...context,
          session: { sessionId: params.session.sessionId, sessionTurnLifecycle },
          allocateTurnWhenIdle: true,
        });
      },
      onStrictInitialResumeFailure: async (failure) => {
        try {
          await params.onStrictInitialResumeFailure?.(failure);
        } finally {
          await surfacePrimarySessionRuntimeIssue({
            provider: params.policyAgentId,
            cause: 'status_error',
            error: failure.error,
            session: {
              sessionId: params.session.sessionId,
              sessionTurnLifecycle,
            },
            allocateTurnWhenIdle: true,
          });
        }
      },
      startRuntimeBeforeFirstPrompt: params.config.startRuntimeBeforeFirstPrompt === true,
      pendingQueueDeliveryTiming: resolveSessionPendingQueueDeliveryTiming(params.opts.accountSettingsContext?.settings ?? null),
      setActiveAgentCompositionToolSelection: params.setActiveAgentCompositionToolSelection,
      readReferenceAction: params.readReferenceAction,
      readWidgetMentions: params.readWidgetMentions,
      ...(daemonTurnContributionsBridge
        ? {
            resolveComposerAttachmentForDispatch: async (input) =>
              await daemonTurnContributionsBridge.resolveComposerAttachment(
                projectSessionComposerAttachmentDispatchInput(input, params.session.sessionId),
              ),
          }
        : {}),
      resolveFreshSessionSystemPrompt: Object.assign(async (args: NonNullable<Parameters<SessionPromptPlanResolver>[0]> & { signal: AbortSignal }) => {
        const prompt = await resolveFreshSessionSystemPrompt(args);
        await params.prepareSessionRolePromptPolicy?.();
        resolveFreshSessionSystemPrompt.assertPreparedPlanCurrent?.();
        return prompt;
      }, {
        assertPreparedPlanCurrent: resolveFreshSessionSystemPrompt.assertPreparedPlanCurrent,
        ...(resolveFreshSessionSystemPrompt.supportsDeferredExcludePluginIds
          ? { supportsDeferredExcludePluginIds: true as const }
          : {}),
      }),
      readSessionPromptPlanDeliveryState: () => {
        const startup = resolveFreshSessionSystemPrompt.readStartupInstructions?.();
        const capabilities = readAgentSessionCapabilities((params.sessionAgentCatalog ?? readAgentCatalogSnapshot({ agentId: params.policyAgentId }))
          .agentDefinitionsById.get(params.policyAgentId)?.richDefinition?.definition);
        return {
          ...(startup ? { marker: { v: startup.v, id: startup.id, revision: startup.revision } } : {}),
          startupInstructionsSupported: capabilities?.startupInstructions?.versions.includes(1) === true,
          ...(capabilities?.startupInstructions?.revisionChanges
            ? { revisionChanges: capabilities.startupInstructions.revisionChanges } : {}),
          // Spawn custody is not proof that the complete plan reached a native channel.
          // The native delivered marker is supplied only by the accepted full-plan producer.
        };
      },
      readSessionPromptPlanComposition: () => resolveFreshSessionSystemPrompt.readComposition?.() ?? null,
      resolveAgentCompositionBeforeDispatch: async ({ signal }) => {
        const executionRunsFeatureEnabled = resolveCliFeatureDecision({
          featureId: 'execution.runs',
          env: environment,
        }).state === 'enabled';
        try {
          const composition = daemonTurnContributionsBridge
            ? await daemonTurnContributionsBridge.resolveAgentComposition({
                sessionId: params.session.sessionId,
                runtimeFamily: 'hostSession',
                machineId: params.machineId,
                featureIds: executionRunsFeatureEnabled ? ['execution.runs'] : [],
                signal,
              })
            : await resolveAgentCompositionThroughPluginHooks({
                sessionId: params.session.sessionId,
                agentId: params.policyAgentId,
                agentCatalogEntry: params.agentCatalogEntry,
                runtimeFamily: 'hostSession',
                machineId: params.machineId,
                featureIds: executionRunsFeatureEnabled ? ['execution.runs'] : [],
                signal,
              });
          return {
            managedPluginIds: composition.managedPluginIds,
            selectedTools: composition.selectedTools,
            selectedToolBindings: composition.selectedToolBindings,
            prompt: resolveAgentCompositionPromptText(composition),
          };
        } catch (error) {
          if (signal.aborted) throw error;
          logger.debug('[plugins] Agent composition unavailable; retaining the static prompt contribution path', {
            error: 'agent_composition_unavailable',
          });
          return {
            managedPluginIds: Object.freeze([]),
            selectedTools: Object.freeze([]),
            selectedToolBindings: Object.freeze([]),
            prompt: null,
          };
        }
      },
      transformAgentContextBeforeDispatch: daemonTurnContributionsBridge
        ? async (payload, signal) => await daemonTurnContributionsBridge
            .transformAgentContext({
              sessionId: params.session.sessionId,
              payload,
              signal,
            })
        : transformAgentContextThroughPluginHooks,
      transformAgentContextErrorPolicy: daemonTurnContributionsBridge
        ? 'throw'
        : 'fallback',
      transitionModelSelectionBeforePrompt: async (
        selection,
        runWithActiveSelection,
        restartRuntime,
      ) =>
        await params.transitionModelSelection(
          selection,
          'prompt',
          runWithActiveSelection,
          restartRuntime,
        ),
      ...(params.readActiveModelSelection
        ? { readActiveModelSelection: params.readActiveModelSelection }
        : {}),
      ...(params.readArmedModelSelection
        ? { readArmedModelSelection: params.readArmedModelSelection }
        : {}),
      commitRouteModelTransitionDivider: params.commitRouteModelTransitionDivider,
      onBeforeReset: params.config.lifecycleHooks?.onBeforeReset
        ? (loopParams) => params.config.lifecycleHooks?.onBeforeReset?.({ ...loopParams, session: params.session, runtime: hookRuntimeForCallbacks })
        : undefined,
      onStartupSettled: params.config.onStartupSettled,
      onAfterStart: params.config.onAfterStart ? () => params.config.onAfterStart?.({ session: params.session, runtime: hookRuntimeForCallbacks }) : undefined,
      onAfterReset:
        params.config.lifecycleHooks?.onAfterReset || params.config.onAfterReset
          ? async (loopParams) => {
              await params.config.lifecycleHooks?.onAfterReset?.({ ...loopParams, session: params.session, runtime: hookRuntimeForCallbacks });
              await params.config.onAfterReset?.({ session: params.session, runtime: hookRuntimeForCallbacks });
            }
          : undefined,
      onAfterLoopBoundary:
        async (loopParams) => {
          await drainRuntimeTranscriptProjections();
          await flushCapabilitiesAfterSettlement(lastCapabilitySettledTurnId);
          await params.sessionSwapStrategy.flushPendingSessionSwap?.();
          await params.config.lifecycleHooks?.onAfterLoopBoundary?.({ ...loopParams, session: params.session, runtime: hookRuntimeForCallbacks });
        },
      checkpointLifecycle: checkpointLifecycle ? {
        ...checkpointLifecycle,
        onTurnFinal: async (input) => {
          // Native terminal projection normally finalizes the combined card. Drain it
          // before the prompt-loop fallback so cleanup cannot publish it a second time.
          await drainRuntimeTranscriptProjections();
          await checkpointLifecycle.onTurnFinal?.(input);
        },
      } : null,
      beforePendingMaterialize,
      formatPromptErrorMessage: params.config.formatPromptErrorMessage,
    });
    // A background Run finishes like the turn did; the end below would cut it. A Stop still ends both at once.
    if (homeRefused && requesterAccessLost) {
      let unsubscribeRunActivity: (() => void) | undefined;
      await Promise.race([terminationHandlers.whenTerminated, new Promise<void>(resolve => {
        unsubscribeRunActivity = params.session.subscribeExecutionRunActivitySnapshots?.(working => { if (working === 0) resolve(); });
        if (!unsubscribeRunActivity) resolve();
      })]);
      unsubscribeRunActivity?.();
    }
  } catch (error) {
    promptLoopError = error;
    closeFailedSession = true;
    throw error;
  } finally {
    releaseFinishedObservation?.();
    disposeHandoverSave();
    terminationHandlers.dispose();
    shouldExit = true;
    abortController.abort();
    await readCapabilityOverrideSync()?.dispose?.();
    const activeRunnerTerminationWork = runnerTerminationWork;
    if (activeRunnerTerminationWork) {
      await activeRunnerTerminationWork;
    } else {
      try {
        if (requesterAccessLost) {
          // The current turn has settled. Release this runner and transport
          // without a new semantic Stop write through the refused publisher.
          await disposeRuntimeOnce('host_shutdown');
          try {
            await onBeforeSessionClose?.({ session: params.session, runtime: hookRuntimeForCallbacks });
          } finally {
            await params.session.close();
          }
        } else if (terminalProcessExited) {
          // Publish unresolved native input custody while Pending settlement
          // still has the Session transport. Physical exit does not prove
          // whether the native process accepted an in-flight input.
          try {
            await disposeRuntimeOnce('session_closed');
          } finally {
            await onBeforeSessionClose?.({
              session: params.session,
              runtime: hookRuntimeForCallbacks,
            });
            await endSessionAfterProcessExit(terminalProcessExitedCleanly);
          }
        }
      } finally {
        await cleanupOnce();
      }
    }
    await terminalRemoteModeLoopPromise;
    if (!promptLoopError && terminalRemoteModeLoopError) {
      throw terminalRemoteModeLoopError;
    }
  }
}
