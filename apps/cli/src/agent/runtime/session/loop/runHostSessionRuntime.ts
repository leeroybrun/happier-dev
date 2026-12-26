import { isSessionAccountWithheld, WITHHELD_SESSION_CREDENTIALS } from '@/agent/runtime/lifecycle/withheldSessionAccount';
import { PluginError } from '@happier-dev/plugin-sdk';
import { isPluginError } from '@happier-dev/cli-common/plugins/errors';
import { REQUESTER_ADMITTED_FACTS_UNAVAILABLE } from '@/agent/runtime/session/process/agentRuntimeDaemonServiceProtocol';
import { unavailableWidgetMentions } from '@/agent/runtime/turns/resolveWidgetMentionReferences';
import { resolvePermissionModeForQueueingUserMessage } from '@/agent/runtime/permissions/modeFromUserMessage';
import { areConnectedAccountSessionModelRefsEqual, createPersonalSessionModelSelection, isSessionModelRefSourceBound, SessionModelSelectionSchema, readSessionModelSelectionProviderConnectionId, type ConnectedAccountSessionModelRefV2, type SessionModelSelection } from '@happier-dev/protocol/providers/selection/v2';
import { createProviderErrorV1, ProviderErrorCodeV1Schema } from '@happier-dev/protocol/providers/errors';
import { resolveSessionMcpNativeLaunchMaterial } from '@/mcp/runtime/sessionMcpNativeLaunchMaterial';
import { resolveAgentLaunchNativeHomeDirectory } from '@/daemon/agentIsolation/agentLaunchNativeHome';
import { randomUUID } from 'node:crypto';
import { readRunnerAgentSessionBootstrap } from '@/agent/runtime/session/process/runnerAgentSessionBootstrap';
import type { SessionMcpLocalContext } from '@/mcp/runtime/sessionMcpLocalTransport';
import { SessionStartupInputRefusalError } from '@/agent/runtime/session/input/sessionStartupInputRefusal';
import { serveFailedStartupInputs, type FailedStartupInputs } from './serveFailedStartupInputs';
import type { ScmCommandRunner } from '@/scm/runtime';
import { agentReceivesUserMcpServersV1 } from '@happier-dev/protocol/plugins/contributions/agentContributionV2';
import { createInvocationSavedSecretOperationContextV1, type SavedSecretOperationContextV1 } from "@/settings/secrets/savedSecretOperationContext";
import { refreshSavedSecretCatalogForOperation } from "@/settings/secrets/hydrateSavedSecretCatalog";
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { configuration } from '@/configuration';
import { formatProcessOwnerTag, PROCESS_OWNER_ENV_KEY } from '@/processes/ownerTag';
import { joinCurrentWindowsSessionProcessCustody } from '@/subprocess/supervision/processCustody';
import { buildToolIdleTimeoutEnvironmentOverlay } from '@/processes/toolIdleTimeouts';
import { readMachineResourcesPolicySnapshot } from '@/api/machine/machineResourcesPolicy';
import { qualifyMcpExecutionSourceForHost, readMcpExecutionSource, refuseMcpExecutionSource } from '@/mcp/runtime/mcpExecutionSource';
import { readStoredCredentialsForServerId, sameSessionLaunchCredentials, sameStoredCredentials } from '@/persistence';
import { readInstallationIdentityIfExistsSync } from '@/daemon/identity/store';
import { hasExplicitlyEmptyManagedMcpSelection } from '@/mcp/servers/resolveSessionCapabilitiesForDirectory';

import type {
  AccountSettings,
  AgentExecutionTargetV1,
  BackendTargetRefV2,
  BackendTargetRefV2Input,
  ProviderBoundModelRef,
  AgentSessionRuntimeEvent,
  SessionPendingMessageComposerAdmissionAcceptedRequestV1,
  SessionPendingMessageComposerAdmissionAbandonedRequestV1,
  SessionMetadataPublisherPreconditionV1,
  SessionContextUsageSnapshotV1,
  WorkerUpdateV1,
} from '@happier-dev/protocol';
import type {
  AgentSessionHostServices,
  AgentSessionModelsSnapshot,
  AgentSessionModelsSource,
  AgentSessionModesSource,
  AgentSessionRuntime,
  AgentSessionRuntimeAuthControl,
} from '@happier-dev/plugin-sdk/agents/runtime';
import { buildBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { AgentExecutionTargetV1Schema } from '@happier-dev/protocol/agents/executionTargetV1';
import { BackendTargetRefV2InputSchema, readBackendTargetRefV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { applySessionProviderBindingMetadataV1, projectAgentSessionProviderBindingV1 } from '@happier-dev/protocol/providers/sessions/bindingMetadataV1';
import { MachinePoolSelectionOriginV1Schema } from '@happier-dev/protocol/machines/pools/v1';
import { SESSION_FOLLOW_WAKE_EVENT_MESSAGE } from '@happier-dev/protocol/sessions/follow/sessionFollowTransportV1';
import { SessionCreationCorrespondenceV1Schema } from '@happier-dev/protocol/sessions/creation/sessionCreationCorrespondenceV1';
import { SessionCreationTagV1Schema } from '@happier-dev/protocol/sessions/creation/sessionCreationIdentityV1';
import { SessionModelSelectionV1Schema } from '@happier-dev/protocol/providers/model-selection';
import { createSessionActiveModelSelection, type SessionActiveModelSelection } from '@happier-dev/protocol/providers/selection/v2';
import { createSessionModelTransitionRpc } from './createSessionModelTransitionRpc';
import { renderWorkerUpdatePromptBlockV1 } from '@happier-dev/protocol/sessions/messages/sessionInputPromptContextV1';
import { readSessionRolesV1 } from '@happier-dev/protocol/prompts/roles/sessionRolesSnapshot';
import { readNonBlankOpaqueIdentifier } from '@happier-dev/protocol/strings/opaqueIdentifier';
import { resolveModelDisplayName } from '@happier-dev/protocol/models/descriptor';
import { clearSessionExplicitStopV1FromMetadata, readSessionExplicitStopV1FromMetadata } from '@happier-dev/protocol/sessions/metadata/sessionExplicitStopV1';
import type { SessionModelMutationScopeV1 } from '@happier-dev/protocol/sessions/control/modelTransitionV1';
import { answerGoalDuringTurn } from '@/session/goalControls/answerGoalDuringTurn';
import { WORKFLOW_STEP_INPUT_EVENT_MESSAGE, isSessionContextOnlyHostInput } from '@/session/shared/sessionTurnLifecycle';
import { createWorkflowOriginContextInputPort, type WorkflowOriginDeliveryReader } from '@/agent/runtime/session/contextOnly/workflowOriginInput';
import { readSessionWorkflowOriginBinding } from '@/api/session/snapshotSync';
import { createWorkflowRunStorageClient } from '@/daemon/workflows/workflowRunStorageClient';
import { readAppliedParentConnectedServices, stopDaemonSession } from '@/daemon/controlClient';
import type { ExecutionRunAppliedParentSelection, ExecutionRunAppliedParentSelectionReader } from '@/agent/runtime/bridges/executionRun/runtime/openInputs';
import { readSessionReasoningEffortChoice } from '@/agent/runtime/sessionConfigOptionOverrideSync';
import { hasConnectedAccountSuppressedBy } from '@/providers/spawn/authorize';
import { SESSION_START_LEFT_SIGN_IN_OUT_ENV_KEY } from '@/session/runtime/control/sessionControlEnvironment';
import { projectAppliedChildConnectedServices } from './appliedChildConnectedServices';
import { resolveAutomationWorkerAccountEncryption } from '@/plugins/runtime/automations/automationAccountCurrentness';
import { findTranscriptEncryptedMessageByLocalIdV2 } from '@/api/session/transcriptMessageLookup';
import { openSessionMessageContent } from '@/session/transport/encryption/sessionEncryptionContext';
import { resolveServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { readHttpStatus } from '@/api/client/httpStatusError';
import { isRetryableAccountEncryptionCurrentnessError } from '@/api/client/accountEncryptionCurrentness';
import { isRetryableMcpServerCatalogUnavailableError } from '@/mcp/servers/readMcpServersSettingsFromAccountSettings';
import { resolveCliVoicePromptPreparation } from '@/agent/prompts/library/resolveCliVoicePromptStackBlocks';
import { HomeReadPreparationError } from '@/agent/prompts/library/homeReadPreparationError';
import { clearInitialGoalFromEnv, readInitialGoalFromEnv } from '@/daemon/spawn/initialGoal';
import { SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc/methods';

import { ApiClient } from '@/api/api';
import { SessionRuntimeActivitySnapshotRejectedError } from '@/api/session/stateUpdates';
import type { RpcHandlerManagerLike } from '@/api/rpc/types';
import type {
  ApiSessionClient,
  ApiSessionClientOptions,
  StartupSessionPublisherAuthorityClaimResult,
} from '@/api/session/sessionClient';
import type { ACPProvider } from '@/api/session/sessionMessageTypes';
import type { TranscriptSessionPort } from '@/api/session/transcriptPort';
import type { PushNotificationClient } from '@/api/pushNotifications';
import { createCurrentSessionTranscriptPort } from '@/api/session/createCurrentSessionTranscriptPort';
import { connectionState } from '@/api/offline/serverConnectionErrors';
import type { MachineMetadata, Metadata, PermissionMode } from '@/api/types';
import { buildTerminalMetadataFromRuntimeFlags } from '@/terminal/runtime/terminalMetadata';
import type { McpServerConfig } from '@/agent';
import { createProviderEnforcedPermissionHandler } from '@/agent/permissions/providerEnforced/createHandler';
import type { ProviderEnforcedPermissionHandler } from '@/agent/permissions/providerEnforced/handler';
import { createPermissionModeQueueState } from '@/agent/runtime/createPermissionModeQueueState';
import {
  captureSessionLaunchControlMetadata,
  createSessionMetadata,
  type CreateSessionMetadataOptions,
  type SessionLaunchControlMetadata,
} from '@/agent/runtime/createSessionMetadata';
import { createStartupMetadataOverrides } from '@/agent/runtime/createStartupMetadataOverrides';
import { initializeBackendApiContext } from '@/agent/runtime/initializeBackendApiContext';
import {
  initializeBackendRunSession,
  type InitializeBackendRunSessionOptions,
} from '@/agent/runtime/initializeBackendRunSession';
import {
  extractComposerStagedMediaAdmissionSettlement,
  HAPPIER_AGENT_RUNTIME_RUNNER_BOOTSTRAP_FILE_ENV_KEY,
} from '@/agent/runtime/session/process/agentRuntimeRunnerProtocol';
import { HAPPIER_AGENT_RUNTIME_DAEMON_SERVICE_AUTHORITY_FILE_ENV_KEY } from '@/daemon/agentRuntime/sessionBridgeAuthorization';
import { createPreparedDeferredStartupBootstrap } from '@/agent/runtime/startup/createPreparedDeferredStartupBootstrap';
import { adaptAgentSessionRuntimeAuthControl } from './runtimeAuthControlAdapter';
import type { DeferredStartupBootstrapResult } from '@/agent/runtime/startup/deferredStartupTypes';
import type { RuntimeTurnPromptMeta } from '@happier-dev/agent-session-host/runtimeTurnOperations';
import { followCurrentSessionCommittedTranscriptLocalIds } from '@happier-dev/agent-session-host/committedTranscriptLocalIdBaseline';
import type { InFlightSteerController } from '@/agent/runtime/permissions/bindModeQueue';
import {
  runPermissionModePromptLoop,
  projectSessionComposerAttachmentDispatchInput,
  type PromptLoopBoundaryReason,
  type PromptLoopCheckpointLifecycle,
  type PromptLoopResetReason,
} from '@/agent/runtime/runPermissionModePromptLoop';
import { describeProviderAccountSlashCommand } from '@/agent/runtime/providerAccountSlashCommands';
import type { AgentCompositionToolSelection } from '@/plugins/runtime/hooks/execution/dispatchAgentTurnHooks';
import { resolvePermissionModeSeedForAgentStart } from '@/settings/permissions/permissionModeSeed';
import {
  getActiveAccountSettingsSnapshot,
  getActiveAccountSettingsSnapshotLifetimeToken,
  readAccountRoleOverridesFromSnapshot,
  subscribeActiveAccountSettingsKeys,
  type AccountSettingsSnapshotResolver,
} from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import { prepareActiveMcpServerCatalog } from '@/settings/mcp/hydrateMcpServerCatalog';
import { resolveAccountSettingsScopeKey, resolveAccountSettingsScopeKeyForAccount } from '@/settings/accountSettings/accountSettingsScopeKey';
import { createActionSettingsProvider, type RuntimeActionSettingsProvider } from '@/settings/actionsSettingsProvider';
import { createRetainedAccountExecutionRuntime, type RetainedAccountExecutionRuntime,
  type AccountExecutionRuntimeRegistryLease as PluginRuntimeRegistryLease } from '@/plugins/runtime/accountExecutionRuntime';
import { resolveRunnerMcpServers } from '@/mcp/runtime/resolveRunnerMcpServers';
import { createSessionMcpStdioRuntime } from '@/mcp/runtime/createSessionMcpStdioRuntime';
import type { ExecService } from '@happier-dev/plugin-sdk/exec';
import type { AgentLaunchMaterialization } from '@/daemon/agentIsolation/agentLaunchMaterials';
import type { AgentIsolationMemberNativeIdentity } from '@/daemon/agentIsolation/agentIsolationNativeIdentity';
import { readMcpServersSettingsFromAccountSettings } from '@/mcp/servers/readMcpServersSettingsFromAccountSettings';
import type { McpServerIdentity } from '@/mcp/runtime/assignMcpWireNames';
import type { McpToolPolicyContext } from '@/mcp/runtime/resolveMcpToolIdentity';
import { readAgentCatalogSnapshot } from '@/agent/catalog/snapshot';
import { parseAgentPermissionIntentV1Alias } from '@happier-dev/protocol/runtime/permissionIntentV1';
import { readRunnerDeliveredSkillItems, resolveRunnerSkills, type RunnerSkillsResult } from '@/prompts/skills/runtime/resolveRunnerSkills';
import { resolveAgentSkillsCapability } from '@/agent/skills/resolveAgentSkillsCapability';
import { readAppliedSessionSkillDelivery } from '@/prompts/skills/runtime/reapplySessionSkills';
import { prepareCapabilityApplyAgentFacts, type ReadCapabilityApplyAgentFacts } from '@/session/runtime/capabilityApplyFacts';
import type { AgentCatalogEntry } from '@/agent/catalog/types';
import { createResolvedContributionRegistry } from '@/plugins/projection/registry/createResolvedContributionRegistry';
import type { ResolvedAgentContribution } from '@/plugins/projection/registry/types';
import { publishRunnerSkillNotice } from '@/prompts/skills/runtime/publishRunnerSkillNotice';
import { readPromptLibraryCatalogRecordV1 } from '@happier-dev/protocol/prompts/library/promptLibraryCatalogV1';
import { applyRunnerMcpSessionContext } from '@/mcp/runtime/applyRunnerMcpSessionContext';
import { createScheduledSessionWakes } from '@/agent/runtime/session/contextOnly/scheduledSessionWakes';
import { buildTrustedHostSessionInputAdmissionV1 } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { createAdmittedSkillReader } from '@/prompts/skills/runtime/createAdmittedSkillReader';
import { bindHappierSessionTasks } from '@/agent/runtime/registry/engineRegistry/nativeAgentSessionWorkState';
import { createSessionRoleContext } from '@/session/roles/sessionRoleContext';
import { createAdmittedRoleOverridesSource } from '@/session/roles/admittedRoleOverrides';
import { createWorkspaceWritesPolicyPreparation } from '@/session/roles/workspaceWritesPolicyPreparation';
import { prepareActiveAccountRoleOverrides } from '@/settings/prompts/hydratePromptLibraryCatalog';
import { createRoleSourceReader } from '@/session/roles/roleSources';
import { createSessionPromptPlanResolver, type SessionPromptPlanResolver } from '@/agent/prompting/coding/sessionPromptPlan';
import { usesBackgroundSessionTitleV1 } from '@happier-dev/protocol/prompts/codingPromptBehaviorV1';
import { generateBackgroundSessionTitle, isSessionTitleInputForAccount, nameSessionAfterFirstMessage } from '@/agent/executionRuns/tasks/sessionTitle';
import { createCredentialedAccountArtifactStore } from '@/api/artifacts/accountArtifactStore';
import { readAccountIdFromToken } from '@/cloud/decodeJwtPayload';
import { registerHappierSessionAgentToolRpc } from '@/mcp/sessionAgentToolRpc';
import type { StructuredInputCatalogReaders } from '@/agent/runtime/turns/resolveStructuredInputProviderContext';
import { createSessionTurnLifecycle } from '@/agent/runtime/session/turn/lifecycle';
import { stampTurnFacts } from '@/agent/runtime/session/turn/stampTurnFacts';
import { createRuntimeFailureTranscriptProjector } from '@/agent/runtime/session/transcripts/runtimeFailureTranscript';
import { classifyPrimarySessionRuntimeIssue, readSessionPreparationFailureDiagnostic } from '@/agent/runtime/session/errors/classifyPrimarySessionRuntimeIssue';
import { isPersonMustActStartRefusal } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import { resolveCliMemoryRecallGuidanceEnabled } from '@/agent/prompts/library/resolveCliMemoryRecallGuidanceEnabled';
import { resolveAgentToolsDelivery } from '@/agent/tools/happierTools/runtime/resolveAgentToolsDelivery';
import {
  resolveSessionPendingQueueDeliveryTiming,
} from '@/agent/runtime/session/input/pendingQueueDrainPolicy';
import type { ToolNormalizationSourceV3 } from '@happier-dev/protocol/tools/v2/meta';
import { resolveAttachedRunRuntimeContext } from '@/agent/runtime/resolveAttachedRunRuntimeContext';
import { MessageBuffer } from '@/ui/ink/messageBuffer';
import { MessageQueue2 } from '@/agent/runtime/modeMessageQueue';
import {
  type PermissionModeQueuedPrompt,
  type PermissionModeQueuedPromptMode,
} from '@/agent/runtime/permissions/queuedPrompt';
import {
  createNativeSessionIdentityPublicationError,
  isSavedNativeSessionIdentity,
  subscribeSessionRuntimePublicationToMetadata,
  type NativeSessionIdentityPublication,
} from '@/agent/runtime/identity/metadata/subscription';
import { createCliRuntimeSessionStateBridge } from '@/agent/runtime/state/bridge';
import { observeCanonicalSessionStateMetadata } from '@/agent/runtime/state/observeCanonicalSessionStateMetadata';
import type { HostRuntimeLimitMeasurementRecorder } from '@/agent/runtime/state/runtimeLimitMeasurement';
import type { runSessionLoopLifecycle, SessionLoopLifecycleDeps } from '@/agent/runtime/session/loop/lifecycle';
import { createModelIntentV2MetadataCasCandidate } from '@happier-dev/agents/session/state/metadataWriters';
import {
  registerSessionRollbackRpcHandler,
  resolveSessionRollbackRuntimeFacet,
  type SessionRollbackRuntimeFacet,
} from '@/agent/runtime/session/loop/sessionRollbackRpc';
import {
  resolveHostSessionRuntimeFactoryResult,
  type HostSessionRuntimeFactoryResult as SharedHostSessionRuntimeFactoryResult,
} from '@/agent/runtime/session/loop/factoryResult';
import { createSwapAwareRpcHandlerRegistrar } from '@/agent/runtime/session/loop/createSwapAwareRpcHandlerRegistrar';
import { createSessionProviderInputConsumer } from '@/agent/runtime/session/input/sessionProviderInputConsumer';
import { createSessionIdleCompactionScheduler } from '@/agent/runtime/session/createSessionIdleCompactionScheduler';
import { resolveSessionIdleCompactionSeed } from '@/settings/agents/idleCompactionSeed';
import {
  createSessionFollowWakeSignal,
} from '@/agent/runtime/session/follow/sessionFollowWakeSignal';
import type { SessionProviderInputConsumer } from '@/agent/runtime/session/input/_types';
import {
  bindSessionProviderInputOutcome,
  createSessionProviderInputOutcomeBinding,
  type SessionProviderInputOutcomePort,
} from '@happier-dev/agent-session-host/providerInputOutcome';
import { createSessionRunnerRestartAdmission, registerSessionProviderInputAdmissionRpc } from '@/agent/runtime/session/input/sessionProviderInputAdmissionRpc';
import { clearSessionGuardStateOnRunnerStart, type SessionGuardNoticeOwner } from '@/agent/runtime/session/input/sessionGuardNoticeRpc';
import { dispatchActivityNotificationAsync } from '@/notifications/activity/dispatchActivityNotification';
import { notifyDaemonSessionActivityChanged } from '@/daemon/controlClient';
import { publishSessionLiveWorkToDaemon } from '@/agent/runtime/session/input/sessionLiveWorkPublisher';
import { createSessionProviderInputConsumerSessionAdapter } from '@/agent/runtime/waitForNextPermissionModeMessage';
import { createHostWorkerUpdatePublication } from '@/agent/runtime/session/contextOnly/hostWorkerUpdatePublication';
import { resolveInitialHostSessionModelSelection } from '@/agent/runtime/session/loop/resolveInitialModelSelection';
import { resolveModelSelectionSource } from '@/providers/sessions/resolveModelSelectionSource';
import { createSessionRuntimeModelsPublisher } from '@/agent/runtime/controls/sessionRuntimeModelsPublisher';
import { applySessionRuntimeModes, createSessionRuntimeModesPublisher } from '@/agent/runtime/controls/sessionRuntimeModesPublisher';
import type { RuntimeTurnOperations } from '@happier-dev/agent-session-host/runtimeTurnOperations';
import type { HostCurrentSessionPresentationService } from '@/agent/runtime/state/currentSessionUiTypes';
import { createCurrentSessionPresentationHost, type CurrentSessionPresentationHost } from '@/session/presentation/currentSessionPresentationService';
import {
  createInitialHostRuntimeActivityMutation,
  createHostRuntimeActivityProjection,
  type HostRuntimeActivityProjection,
  type HostRuntimeActivitySnapshot,
} from '@/agent/runtime/session/activity/createHostRuntimeActivityProjection';
import type { RuntimeActivityApplicability } from '@/agent/runtime/session/activity/runtimeActivityApplicability';
import type { TerminalRemoteSessionMode } from './runTerminalRemoteSessionModeLoop';
import type { SessionStateCapabilitiesV1 } from '@happier-dev/protocol';
import type { MetadataUpdatePort, SessionStateFacet, SessionStateSyncEngine } from '@happier-dev/agents';
import { areSameAgentRoutingIdentity } from '@happier-dev/agents';
import {
  getAgentModelConfig,
  readProviderSessionIdSessionState,
  resolveModelSelectionIntentFromSessionMetadata,
} from '@happier-dev/agents';
import { applyProviderSessionIdSessionMetadata } from '@happier-dev/agents/session/state/metadataWriters';
import { readSessionModelSelectionV2FromMetadata } from '@happier-dev/agents/session/state/metadataReaders';
import { applyDisplayTitleSessionMetadata } from '@happier-dev/agents/session/state/metadataWriters';
import type { RuntimeCheckpointToolSourceV1 } from '@happier-dev/agents/session/controls/checkpoints';
import type { SessionRuntimeControls } from '@/rpc/handlers/sessionControls';
import { buildScopedProcessEnv, normalizeUnsetEnvKeys } from '@/utils/processEnv/buildScopedProcessEnv';
import { isAgentSessionContinuationUnreachableError } from '@/session/shared/spawnSessionContract';
import {
  createLocalAgentNativeResumeRecordStore,
  hasMatchingAgentNativeReturnIdentity,
  invalidateFailedAgentNativeReturnIdentity,
  isAgentNativeResumeIdentityMismatchError,
} from '@/session/agentTransition/agentNativeReturn';
import {
  assertProviderBindingHandoffMatchesSelection,
  consumeProviderBindingLaunchHandoffFromEnvironments,
  providerBindingLaunchFailure,
  type ProviderBindingLaunchHandoffV1,
} from '@/plugins/runtime/providerBindings/handoff';
import { classifyServerEndpointError } from '@/api/client/classifyServerEndpointError';
import { logger } from '@/ui/logger';
import { bindHostedSessionActiveRuns, bindHostedSessionId, bindHostedSessionLiveWork, bindHostedSessionProjectFilesSource, bindHostedSessionWorkingDirectory, readHostedSessionScope, runInHostedSessionScope, sessionProcessEnvironment } from '@/agent/runtime/lifecycle/hostedSessionScope';
import { bindPlacedSessionWorkspaceSource } from '@/workspaces/source/placedSessionWorkspaceSource';
import { bindHostedSessionStop } from '@/agent/runtime/lifecycle/runnerTerminationHandlers';
import {
  consumePersistedTakeoverAdmissionFromEnv,
  parsePersistedTakeoverAdmission,
  type HostPrivatePersistedTakeoverAdmission,
} from '@/daemon/spawn/persistedTakeoverAdmission';
import {
  admitPersistedTakeoverBeforeRuntime as admitPersistedTakeoverBeforeRuntimeViaDaemon,
  reportPersistedTakeoverRuntimeBound as reportPersistedTakeoverRuntimeBoundViaDaemon,
} from '@/agent/runtime/startupSideEffects';
import {
  registerAgentSessionRealtimeVoiceRpc,
  type AgentSessionRealtimeVoiceAuthority,
} from '@/agent/runtime/session/realtime/registerAgentSessionRealtimeVoiceRpc';
import {
  createSessionModelTransitionCoordinator,
  mapRuntimeConfigUpdateOutcomeToSessionModelTransitionApplyResult,
  type AuthorizedSessionModelTransitionTarget,
  type SessionAppliedModelTransitionUnavailableReason,
} from '@/providers/sessions/sessionModelTransitionCoordinator';
import {
  createSessionModelTransitionAuthorizer,
  type SessionModelTransitionProviderTargetAuthorizer,
} from '@/providers/sessions/authorizeSessionModelTransitionTarget';
import { resolveNativeAgentModelApplyPolicy } from '@/providers/sessions/resolveNativeAgentModelApplyPolicy';
import { applyActiveModelFacts } from '@/providers/sessions/applyActiveModelFacts';
import { createSessionModelIntentCandidate, writeSessionOwnerRuntimeFacts, type PublishSessionOwnerRuntimeFacts } from '@/agent/runtime/identity/metadata/ownerRuntimeFacts';
import { readProcessIdentityByPid } from '@/daemon/processIdentity';
import { notifyComposerAttachmentsAfterMessageAccepted } from '@/session/composer/notifyComposerAttachmentsAfterMessageAccepted';
import {
  fitWorkerUpdateWithinHostContextAllowance,
  type HostContextOnlyInputPort,
  type HostPreparedContext,
} from '@/agent/runtime/session/contextOnly/hostContextOnlyInput';
import { createWorkflowStepWithdrawal } from '@/agent/runtime/session/contextOnly/workflowStepWithdrawal';
import { createSessionFollowContextReconciler } from '@/agent/runtime/session/follow/sessionFollowContextReconciler';
import type { createDiscussionFollowInputIntake } from '@/agent/runtime/session/follow/discussionFollowInput';
import type { createSessionFollowSourceHydrator } from '@/agent/runtime/session/follow/sessionFollowSourceHydrator';
import type { SessionFollowSourceMaterialController } from '@/agent/runtime/session/follow/sessionFollowSourceMaterialResolver';
import { measureSessionFollowUtf8Bytes, resolveSessionFollowContextUtf8AllowanceV1, sameSessionFollowContextAllowanceUsage } from '@/agent/runtime/session/follow/sessionFollowContextBudget';
import { createLiveWorkPrompt } from '@/agent/prompting/coding/liveWorkPrompt';
import { isAgentStructuredQuestionRequest } from '@/agent/permissions/requestKind';
import { readSessionWorkStateV1FromMetadata } from '@happier-dev/protocol/sessions/work/state/sessionWorkStateV1';

type TransformSessionInputBeforeCommit = NonNullable<
  ApiSessionClientOptions['transformSessionInputBeforeCommit']
>;
type AfterComposerAttachmentMessageAccepted = NonNullable<
  ApiSessionClientOptions['afterComposerAttachmentMessageAccepted']
>;
type MachineAdmissionTransport = NonNullable<
  ApiSessionClientOptions['machineAdmissionTransport']
>;

function createScopedSessionInputTransformer(
  bridge: SessionLoopLifecycleDeps['daemonTurnContributionsBridge'],
): TransformSessionInputBeforeCommit | undefined {
  if (!bridge) return undefined;
  return async (payload) => {
    const rawSessionId = payload.sessionId;
    if (typeof rawSessionId !== 'string' || rawSessionId.trim().length === 0) {
      throw new Error('Session input transform requires a canonical session id');
    }
    const transformed = await bridge.transformSessionInput({
      sessionId: rawSessionId.trim(),
      payload,
    });
    const stagedMedia = extractComposerStagedMediaAdmissionSettlement(transformed);
    if (!stagedMedia.settlement) return { ...stagedMedia.transformed };
    if (!bridge.settleComposerStagedMedia) {
      throw new Error('Daemon staged-media settlement authority is unavailable');
    }

    let settledOutcome: 'accepted' | 'definitiveFailure' | null = null;
    const settle = async (outcome: 'accepted' | 'definitiveFailure'): Promise<void> => {
      if (settledOutcome !== null) return;
      await bridge.settleComposerStagedMedia!({
        sessionId: rawSessionId.trim(),
        outcome,
        settlement: stagedMedia.settlement!,
      });
      settledOutcome = outcome;
    };
    return {
      transformed: { ...stagedMedia.transformed },
      settlement: {
        onAccepted: async () => await settle('accepted'),
        onDefinitiveAdmissionFailure: async () => await settle('definitiveFailure'),
        stagedMediaHandles: stagedMedia.settlement.releaseIntents.map(({ handle }) => handle),
        stagedMediaReleaseIntents: stagedMedia.settlement.releaseIntents,
        createdWorkspaceRelativePaths: stagedMedia.settlement.createdWorkspaceRelativePaths,
        workingDirectory: stagedMedia.settlement.workingDirectory,
      },
    };
  };
}

function createScopedComposerAttachmentAcceptanceNotifier(
  bridge: SessionLoopLifecycleDeps['daemonTurnContributionsBridge'],
): AfterComposerAttachmentMessageAccepted | undefined {
  if (!bridge) return undefined;
  return async ({ attachment, event, signal }) => {
    await bridge.afterComposerAttachmentMessageAccepted({
      sessionId: event.sessionId,
      attachment,
      event,
      signal,
    });
  };
}

function resolvePendingComposerMediaReleaseIntents(
  request: Pick<SessionPendingMessageComposerAdmissionAcceptedRequestV1,
    'structuredInput' | 'stagedMediaHandles' | 'stagedMediaReleaseIntents'>,
  sessionId: string,
): NonNullable<SessionPendingMessageComposerAdmissionAcceptedRequestV1['stagedMediaReleaseIntents']> {
  const stagedAttachments = (request.structuredInput.composerAttachments ?? []).filter(
    (attachment) => attachment.content?.kind === 'sessionMedia',
  );
  if (request.stagedMediaReleaseIntents) {
    if (request.stagedMediaReleaseIntents.length !== request.stagedMediaHandles.length) {
      throw new Error('Pending Composer media settlement is missing its attachment custody');
    }
    const attachmentById = new Map(stagedAttachments.map((attachment) => [attachment.instanceId, attachment]));
    const seenHandles = new Set<string>();
    for (const [index, intent] of request.stagedMediaReleaseIntents.entries()) {
      const attachment = attachmentById.get(intent.claimant.attachmentInstanceId);
      if (!attachment
        || request.stagedMediaHandles[index]?.id !== intent.handle.id
        || intent.owner.pluginId !== attachment.attachment.pluginId
        || intent.owner.localId !== attachment.attachment.localId
        || intent.handle.owner.pluginId !== intent.owner.pluginId
        || intent.handle.owner.localId !== intent.owner.localId
        || intent.handle.executionTarget.serverId !== intent.executionTarget.serverId
        || intent.handle.executionTarget.machineId !== intent.executionTarget.machineId
        || seenHandles.has(intent.handle.id)) {
        throw new Error('Pending Composer media settlement is missing its attachment custody');
      }
      seenHandles.add(intent.handle.id);
    }
    return request.stagedMediaReleaseIntents;
  }
  const releaseIntents = request.stagedMediaHandles.flatMap((handle, index) => {
    const attachment = stagedAttachments[index];
    return attachment ? [{
      handle,
      executionTarget: handle.executionTarget,
      owner: handle.owner,
      claimant: {
        composer: { kind: 'session' as const, sessionId },
        attachmentInstanceId: attachment.instanceId,
      },
    }] : [];
  });
  if (releaseIntents.length !== request.stagedMediaHandles.length) {
    throw new Error('Pending Composer media settlement is missing its attachment custody');
  }
  return releaseIntents;
}

function createPendingMessageComposerAdmissionAcceptedControl(
  bridge: SessionLoopLifecycleDeps['daemonTurnContributionsBridge'],
  sessionId: string,
): ((request: SessionPendingMessageComposerAdmissionAcceptedRequestV1) => Promise<void>) | undefined {
  if (!bridge) return undefined;
  return async (request) => {
    if (request.sessionId !== sessionId) {
      throw new Error('Pending Composer acceptance belongs to a different Session');
    }

    notifyComposerAttachmentsAfterMessageAccepted({
      sessionId,
      localId: request.localId,
      attachments: request.structuredInput.composerAttachments ?? [],
      notify: createScopedComposerAttachmentAcceptanceNotifier(bridge),
      signal: new AbortController().signal,
    });

    const releaseIntents = resolvePendingComposerMediaReleaseIntents(request, sessionId);
    if (releaseIntents.length > 0) {
      if (!bridge.settleComposerStagedMedia) {
        throw new Error('Daemon staged-media settlement authority is unavailable');
      }
      await bridge.settleComposerStagedMedia({
        sessionId,
        outcome: 'accepted',
        settlement: {
          v: 1,
          releaseIntents: [...releaseIntents],
          createdWorkspaceRelativePaths: [],
          workingDirectory: 'accepted-pending-message',
        },
      });
    }

  };
}

function createPendingMessageComposerAdmissionAbandonedControl(
  bridge: SessionLoopLifecycleDeps['daemonTurnContributionsBridge'],
  sessionId: string,
): ((request: SessionPendingMessageComposerAdmissionAbandonedRequestV1) => Promise<void>) | undefined {
  if (!bridge) return undefined;
  return async (request) => {
    if (request.sessionId !== sessionId) {
      throw new Error('Pending Composer abandonment belongs to a different Session');
    }
    const releaseIntents = resolvePendingComposerMediaReleaseIntents(request, sessionId);
    if (!bridge.settleComposerStagedMedia) {
      throw new Error('Daemon staged-media settlement authority is unavailable');
    }
    await bridge.settleComposerStagedMedia({
      sessionId,
      outcome: 'definitiveFailure',
      settlement: {
        v: 1,
        releaseIntents: [...releaseIntents],
        createdWorkspaceRelativePaths: [...request.sessionMediaCleanup.createdWorkspaceRelativePaths],
        workingDirectory: request.sessionMediaCleanup.workingDirectory,
      },
    });
  };
}

function createScopedMachineAdmissionTransport(
  bridge: SessionLoopLifecycleDeps['daemonTurnContributionsBridge'],
): MachineAdmissionTransport | undefined {
  const admitSessionInput = bridge?.admitSessionInput;
  if (!admitSessionInput) return undefined;
  return async (request, options) => await admitSessionInput({
    sessionId: request.sessionId,
    request,
    ...(options?.signal ? { signal: options.signal } : {}),
  });
}

export type HostRuntimeReplacementLifecycle = Readonly<{
  beforeReplacement(): Promise<void>;
  readPersonalModelSelection?: () => SessionModelSelection | undefined;
  onSuccessorProviderBindingAdmitted?: (
    handoff: ProviderBindingLaunchHandoffV1,
  ) => Promise<void>;
  onSuccessorBound(): void | Promise<void>;
  onSuccessorUsable(): Promise<void>;
  onReplacementFailed?(): Promise<void>;
}>;

export type HostSessionRuntimeHookRuntime = SessionProviderInputOutcomePort & Readonly<{
  readNativeLaunchAuthority?: import('@/plugins/runtime/runtimeCore/plugin/sessionRuntimeHooks').PluginRuntimeHookOperations['readNativeLaunchAuthority'];
  runScmCommand?: ScmCommandRunner;
  runScmCheckpointPhase?: import('@/scm/checkpoints/repositoryCheckpointPhaseWire').RepositoryCheckpointPhaseRunner;
  admitAgentSessionRealtimeInput?: import('@/plugins/runtime/runtimeCore/plugin/sessionRuntimeHooks').PluginRuntimeHookOperations['admitAgentSessionRealtimeInput'];
  readAppliedTeamCredentialModel?: () => import('@happier-dev/protocol').TeamCredentialProviderModelSelectionV1 | null | undefined;
  openedWithoutConnectedServices?: () => boolean;
  setSelfStartedTurnLimit?: import('@/plugins/runtime/runtimeCore/plugin/sessionRuntimeHooks').PluginRuntimeHookOperations['setSelfStartedTurnLimit'];
  prepareRunTeamCredentialProviderBinding?: SessionRuntimeControls['prepareRunTeamCredentialProviderBinding'];
  managedProviderRunServices?: SessionRuntimeControls['managedProviderRunServices'];
  setRuntimeReplacementLifecycle?: (lifecycle: HostRuntimeReplacementLifecycle) => void;
  connectedServiceApplicationSettled?: AgentSessionRuntime['connectedServiceApplicationSettled'];
  models?: AgentSessionModelsSource;
  modes?: AgentSessionModesSource;
  shouldResumeAfterPermissionModeChange?: () => boolean;
  supportsInFlightSteer?: () => boolean;
  isProviderNativeCommand?: InFlightSteerController['isProviderNativeCommand'];
  isTurnInFlight?: () => boolean;
  canSteerPrompt?: InFlightSteerController['canSteerPrompt'];
  canInterruptForPendingInput?: () => boolean;
  steerPrompt?: (
    prompt: string,
    options?: RuntimeTurnPromptMeta,
  ) => Promise<void>;
  notifyPromptQueuedDuringTurn?: () => void;
  /**
   * Lane Q: apply a steered message's permission-mode delta to the RUNNING turn so the message
   * can steer instead of deferring to turn end. Runtimes without the capability leave it
   * undefined; their mode-changing messages keep the queue path.
   */
  applyConfigDeltaInFlight?: (delta: Readonly<{ permissionMode: string }>) => Promise<
    Readonly<
      | { status: 'applied' }
      | { status: 'scheduled_in_turn' }
      | { status: 'unsupported'; reason?: string | undefined }
      | { status: 'failed'; reason?: string | undefined }
    >
  >;
  getSessionId?: () => string | null;
  readExecutionRunRolePolicy?: SessionRuntimeControls['readExecutionRunRolePolicy'];
  controlNativeSubagent?: SessionRuntimeControls['controlNativeSubagent'];
  manageSessionHooks?: SessionRuntimeControls['manageSessionHooks'];
  refreshGoal?: SessionRuntimeControls['refreshGoal'];
  observeCloudTranscript?: SessionRuntimeControls['observeCloudTranscript'];
  refreshSkills?: AgentSessionRuntime['refreshSkills'];
  setGoal?: SessionRuntimeControls['setGoal'];
  clearGoal?: SessionRuntimeControls['clearGoal'];
  listVendorPlugins?: SessionRuntimeControls['listVendorPlugins'];
  listSkills?: SessionRuntimeControls['listSkills'];
  startInlineReview?: SessionRuntimeControls['startInlineReview'];
  invalidateConnectedServiceAuthTransports?: SessionRuntimeControls['invalidateConnectedServiceAuthTransports'];
  runtimeAuth?: AgentSessionRuntimeAuthControl;
  enableUsageLimitWaitResume?: SessionRuntimeControls['enableUsageLimitWaitResume'];
  cancelUsageLimitWaitResume?: SessionRuntimeControls['cancelUsageLimitWaitResume'];
  checkUsageLimitRecoveryNow?: SessionRuntimeControls['checkUsageLimitRecoveryNow'];
  consumeUsageLimitResetCredit?: SessionRuntimeControls['consumeUsageLimitResetCredit'];
  clearTerminalComposer?: SessionRuntimeControls['clearTerminalComposer'];
  interruptPendingInputAndRun?: SessionRuntimeControls['interruptPendingInputAndRun'];
  readActiveTurnInputId?: SessionRuntimeControls['readActiveTurnInputId'];
  handleUserMessage?: SessionRuntimeControls['handleUserMessage'];
}> & RuntimeTurnOperations;

export type HostSessionRuntimeFactoryParams = Readonly<{
  directory: string;
  metadata: Metadata;
  /** Ends an open that still waits, for example for an answer about the Project's setup steps. It never aborts once the Agent opened. */
  openStopSignal?: AbortSignal;
  /** Retire retained Keep going before applying a native Goal transition. */
  prepareNativeGoalOwner?: (signal: AbortSignal) => Promise<void>;
  /** Actual host protocol selected while the admitted Agent opens its Session. */
  onToolNormalizationSource?: (source: ToolNormalizationSourceV3) => void;
  deferNativeStartupFailureAttestation?: (report: () => Promise<void>) => void;
  deferNativeForkOpenAttestation?: (commit: () => Promise<void>) => void;
  /** Verified invocation placement, never reconstructed from persisted Session metadata. */
  currentTerminalMetadata?: Readonly<Pick<Metadata, 'terminal' | 'startedBy'>>;
  machineId: string;
  agentTargetKey: string;
  session: ApiSessionClient;
  transcriptSession: TranscriptSessionPort;
  /** The logical Session's presentation survives native runtime replacement. */
  currentSessionPresentation: () => HostCurrentSessionPresentationService;
  messageQueue?: MessageQueue2<PermissionModeQueuedPromptMode, PermissionModeQueuedPrompt>;
  messageBuffer: MessageBuffer;
  mcpServers: Record<string, McpServerConfig>;
  /** Host-private bridge authority for the admitted launch frame, never plugin input. */
  sessionMcpContext?: SessionMcpLocalContext;
  /** Exact selected MCP projection beside the incumbent native qualifier. */
  mcpLaunchMaterial?: AgentLaunchMaterialization & Readonly<{
    nativeIdentity: Pick<AgentIsolationMemberNativeIdentity, 'agentUid' | 'agentGid' | 'home'>;
  }>;
  bindMcpExecService?(service: ExecService): () => void;
  memberTranscriptFilesystem?: import('@/plugins/runtime/context/transcripts/fileFollowGrants').MemberTranscriptFilesystemWithNativeHome;
  agentEnvironment?: Readonly<Record<string, string>>;
  resolveMcpToolNaming?: import('@happier-dev/plugin-sdk/agents/runtime').AgentSessionMcpService['resolveToolNaming'];
  mcpServersStrictMode?: boolean;
  mcpToolPolicy?: import('@happier-dev/plugin-sdk/agents/runtime').AgentSessionOpenRequest['mcpToolPolicy'];
  mcpServerIdentities?: Readonly<Record<string, McpServerIdentity>>;
  resolvedMcpServers?: readonly import('@/mcp/runtimeTypes').ResolvedSessionMcpServer[];
  getMcpToolContext?: () => McpToolPolicyContext | null;
  skills?: import('@happier-dev/plugin-sdk/agents/runtime').AgentSessionOpenRequest['skills'];
  accountSettings?: AccountSettings | null;
  resolveAccountSettingsSnapshot?: AccountSettingsSnapshotResolver;
  /** Explicit scope for Account-settings consumers; Session scope is fail-closed. */
  accountSettingsAuthority?: HostSessionRuntimeAuthority['scope'];
  /** Explicit runtime credential reader for scoped compositions; ordinary hosts use their existing persistence reader. */
  readCredentials?: () => Promise<import('@/persistence').StoredCredentials | null>;
  providerBindingLaunchHandoff?: ProviderBindingLaunchHandoffV1;
  replacementPersonalModelSelection?: SessionModelSelection;
  /** True only for the exact matching local cross-agent native-return record. */
  strictNativeResumeIdentity?: boolean;
  pendingQueueDeliveryTiming?: AccountSettings['sessionPendingQueueDeliveryTiming'];
  permissionHandler: ProviderEnforcedPermissionHandler;
  getPermissionMode: () => PermissionMode;
  /** Where the chosen Mode and options are read when the Agent is reopened; the Session's metadata by default. */
  readConfigurationMetadata?: () => Metadata | null;
  getWorkspaceWrites?: () => 'allow' | 'deny' | undefined;
  resolveFreshSessionSystemPrompt?: SessionPromptPlanResolver;
  // Effective thinking/keepalive is host-owned: the session loop's
  // `setThinkingState` is the single writer, because it is the only path that
  // also publishes the keepalive that carries the fact. Session-runtime
  // factories are deliberately given no thinking authority.
  memoryRecallGuidanceEnabled: boolean;
  sessionState?: SessionStateSyncEngine;
  waitForProviderSessionIdPublication?: (providerSessionId: string, signal: AbortSignal) => Promise<void>;
  /** Reports the daemon's identity write for a protected Create; every replacement runtime shares it. */
  observeDaemonIdentityPublication?: (publication: NativeSessionIdentityPublication) => void;
  /** Undefined while the Agent's catalog facts still load: saving the opened conversation never waits for them. */
  readCapabilityApplyAgentFacts?: (metadata: Parameters<ReadCapabilityApplyAgentFacts>[0]) => ReturnType<ReadCapabilityApplyAgentFacts> | undefined;
  recordRuntimeLimitMeasurement?: HostRuntimeLimitMeasurementRecorder;
  runnerProcessIdentity: Readonly<{
    pid: number;
    processStartTimeMs: number;
  }> | null;
  startupModelSelection: ProviderBoundModelRef | null;
  runWithTerminalModelSelection: <T>(
    effect: (
      selection: ProviderBoundModelRef | null,
      runWithCurrentPublisherPermit: <U>(
        localEffect: () => Promise<U>,
      ) => Promise<
        | Readonly<{ status: 'completed'; value: U }>
        | Readonly<{ status: 'blocked' }>
      >,
    ) => Promise<T>,
  ) => Promise<
    | Readonly<{ status: 'completed'; value: T }>
    | Readonly<{ status: 'blocked' }>
  >;
}>;

export type HostSessionRuntimeInitialModelSelection = SessionModelSelection;

export type HostSessionRuntimeSessionSwapStrategy = Readonly<{
  requestSessionSwap: (params: Readonly<{
    nextSession: ApiSessionClient;
    applyImmediately: () => Promise<void>;
  }>) => Promise<void> | void;
  flushPendingSessionSwap?: () => Promise<void> | void;
}>;

export type HostSessionRuntimeLifecycleHooks = Readonly<{
  resolveInitialModelSelection?: (params: Readonly<{
    opts: HostSessionRuntimeRunOptions;
    accountSettings: Record<string, unknown> | null;
    nowMs: number;
  }>) =>
    | HostSessionRuntimeInitialModelSelection
    | null
    | Promise<HostSessionRuntimeInitialModelSelection | null>;
  createSessionSwapStrategy?: (params: Readonly<{
    applySessionSwap: (nextSession: ApiSessionClient) => Promise<void>;
  }>) => HostSessionRuntimeSessionSwapStrategy;
  onRuntimeCreated?: (params: Readonly<{
    session: ApiSessionClient;
    runtime: HostSessionRuntimeHookRuntime;
  }>) => void | Promise<void>;
  onSessionInitialized?: (params: Readonly<{
    session: ApiSessionClient;
    opts: HostSessionRuntimeRunOptions;
    metadata: Metadata;
    attachedToExistingSession: boolean;
    machineId: string;
    signal: AbortSignal;
  }>) => void | Promise<void>;
  onBeforeReset?: (params: Readonly<{
    reason: PromptLoopResetReason;
    session: ApiSessionClient;
    runtime: HostSessionRuntimeHookRuntime;
  }>) => void | Promise<void>;
  onAfterReset?: (params: Readonly<{
    reason: PromptLoopResetReason;
    session: ApiSessionClient;
    runtime: HostSessionRuntimeHookRuntime;
  }>) => void | Promise<void>;
  onAfterLoopBoundary?: (params: Readonly<{
    reason: PromptLoopBoundaryReason;
    session: ApiSessionClient;
    runtime: HostSessionRuntimeHookRuntime;
  }>) => void | Promise<void>;
  onBeforeDispose?: (params: Readonly<{
    session: ApiSessionClient;
    runtime: HostSessionRuntimeHookRuntime;
  }>) => void | Promise<void>;
  createCheckpointLifecycle?: (params: Readonly<{
    session: ApiSessionClient;
    runtime: HostSessionRuntimeHookRuntime;
    runtimeDirectory: string;
    policyAgentId: string;
  }>) => PromptLoopCheckpointLifecycle | null | Promise<PromptLoopCheckpointLifecycle | null>;
}>;

function createCurrentSessionClient(
  getSession: () => ApiSessionClient,
  rpcHandlerManager?: RpcHandlerManagerLike,
): ApiSessionClient {
  const currentSession = new Proxy({} as ApiSessionClient, {
    get(_target, prop, receiver) {
      if (prop === 'rpcHandlerManager' && rpcHandlerManager) {
        return rpcHandlerManager;
      }
      const session = getSession();
      const value = Reflect.get(session, prop, receiver);
      return typeof value === 'function' ? value.bind(session) : value;
    },
    set(_target, prop, value) {
      return Reflect.set(getSession(), prop, value);
    },
  });
  followCurrentSessionCommittedTranscriptLocalIds(currentSession, getSession);
  return currentSession;
}

function createActiveSessionStateMetadataPort(
  session: Pick<ApiSessionClient, 'updateMetadataAsCurrentPublisher'>,
): MetadataUpdatePort {
  return {
    update: async (_sessionId, updater) => {
      try {
        await session.updateMetadataAsCurrentPublisher(
          (metadata) => updater(metadata) as typeof metadata,
        );
        return { ok: true, version: 0 };
      } catch (error) {
        const code = typeof (error as { code?: unknown } | null)?.code === 'string'
          ? (error as { code: string }).code
          : 'unknown_error';
        if (code === 'unsupported' || code === 'conflict' || code === 'forbidden' || code === 'unknown_error') {
          return { ok: false, reason: code };
        }
        return { ok: false, reason: 'unknown_error' };
      }
    },
  };
}

function resolveHostActiveModelSelection(params: Readonly<{
  agentTargetKey: string;
  runtimeSelection?: SessionModelSelection;
}>): ProviderBoundModelRef {
  return params.runtimeSelection ? {
      agentTargetKey: params.runtimeSelection.ref.agentTargetKey,
      providerConnectionId: readSessionModelSelectionProviderConnectionId(params.runtimeSelection),
      modelId: params.runtimeSelection.ref.modelId,
    } : {
      agentTargetKey: params.agentTargetKey,
      providerConnectionId: null,
      modelId: 'default',
    };
}

export type HostSessionKeepAliveMode = 'terminal' | 'remote';

type TerminalDisplayProps = {
  messageBuffer: MessageBuffer;
  logPath?: string;
  onExit: () => void | Promise<void>;
};

type TerminalDisplayController = Readonly<{
  mount: () => Promise<void>;
  unmount: () => Promise<void>;
  isMounted: () => boolean;
}>;

export type HostSessionRuntimeRunOptions = {
  credentials: import('@/persistence').StoredCredentials;
  /** Machine admitted by the daemon for this Session Host launch. */
  admittedMachineId?: string;
  /** Caller content is composed by the session PromptPlan owner, never delivered separately. */
  agentSessionStartupInstructionsV1?: import('@happier-dev/protocol').AgentSessionStartupInstructionsV1;
  /** Opaque host-derived tag for an admitted create-or-rejoin request. */
  sessionCreationTag?: import('@happier-dev/protocol').SessionCreationTagV1;
  /** Immutable correspondence admitted with sessionCreationTag. */
  sessionCreationCorrespondence?: import('@happier-dev/protocol').SessionCreationCorrespondenceV1;
  /** Informational origin written only into a fresh Session creation envelope. */
  placementOrigin?: import('@happier-dev/protocol').MachinePoolSelectionOriginV1;
  /** Mutable presentation state to write within a fresh canonical create envelope. */
  initialTitle?: string;
  initialAccess?: import('@happier-dev/protocol').SessionInitialAccessDraftV1;
  primaryTeamId?: string | null;
  teamCredentialBindings?: import('@happier-dev/protocol/teams').SessionTeamCredentialBindingIntentListV1;
  directory?: string;
  runtimeDescriptorV1?: import('@happier-dev/protocol').RuntimeDescriptorV1;
  backendTarget?: BackendTargetRefV2Input;
  startedBy?: 'daemon' | 'terminal';
  terminalRuntime?: import('@/terminal/runtime/terminalRuntimeFlags').TerminalRuntimeFlags | null;
  startingMode?: TerminalRemoteSessionMode | 'local';
  permissionMode?: PermissionMode;
  permissionModeUpdatedAt?: number;
  sessionModeId?: string;
  sessionModeUpdatedAt?: number;
  modelSelection?: SessionModelSelection;
  existingSessionId?: string;
  sessionAttachFilePath?: string;
  sessionAttachSecret?: import('@/agent/runtime/sessionAttach').SessionAttachSecret;
  resume?: string;
  accountSettingsContext?: import('@/settings/accountSettings/bootstrapAccountSettingsContext').AccountSettingsContext | null;
  environmentVariables?: Record<string, string>;
  unsetEnvironmentVariables?: readonly string[];
  resolveLateEnvironment?: import('@/plugins/runtime/runtimeCore/plugin/sessionLaunch').HostPrivateLateSessionEnvironmentResolver;
  launchControlMetadata?: SessionLaunchControlMetadata;
  /**
   * Host-private, attempt-scoped correlation for an explicit persisted takeover.
   *
   * This value is consumed by the host loop and is never projected into runtime factory params,
   * session metadata, plugin input, or the ordinary respawn path.
   */
  persistedTakeoverAdmission?: HostPrivatePersistedTakeoverAdmission;
};

export type CanonicalHostSessionRuntimeRunOptions = Omit<
  HostSessionRuntimeRunOptions,
  'backendTarget'
> & Readonly<{
  backendTarget?: BackendTargetRefV2 | AgentExecutionTargetV1;
}>;

export type HostSessionRuntimePushSender = Pick<PushNotificationClient, 'sendToAllDevices' | 'sendToAllDevicesAsync'>;

/**
 * Explicit credentials and scope for host-owned Action/MCP composition.
 * Ordinary runtimes omit this and retain Account authority; restricted
 * runtimes provide their verified Session principal's transport credentials
 * with no Account credential.
 */
export type HostSessionRuntimeAuthority = Readonly<{
  sessionCredentials: import('@/persistence').StoredCredentials;
} & (
  | {
      scope: 'account';
      accountCredentials: import('@/persistence').StoredCredentials;
    }
  | {
      scope: 'session';
      accountCredentials: null;
    }
)>;

export type HostSessionRuntimeStartupSeed = Readonly<{
  permissionMode: PermissionMode;
  permissionModeUpdatedAt: number;
  permissionModeSource:
    | import('@/settings/permissions/permissionModeSeed').PermissionModeSeedSource
    | 'released_cache_v1';
  modelSelection: SessionModelSelection | null;
}>;

export type HostSessionRuntimeLoopApi = Readonly<{
  push: () => HostSessionRuntimePushSender | null;
}>;

export type HostSessionRuntimeConfig = {
  /** Explicit direct local CLI composition; never restored from metadata. */
  localWorkflow?: boolean;
  flavor: CreateSessionMetadataOptions['flavor'];
  policyAgentId: string;
  /** The native factory admits a managed binding after canonical Session acknowledgement. */
  providerBindingAdmission?: 'runtime';
  publishHostRuntimeEvent?: (event: AgentSessionRuntimeEvent) => void;
  agentSessionRealtimeVoiceAuthority?: AgentSessionRealtimeVoiceAuthority;
  backendDisplayName: string;
  uiLogPrefix: string;
  providerName: string;
  waitingForCommandLabel: string;
  agentMessageType: ACPProvider;
  providerSessionMetadataKey?: string | null;
  checkpointToolSource?: RuntimeCheckpointToolSourceV1;
  mcpServerIdentities?: Readonly<Record<string, McpServerIdentity>>;
  runtimeActivityApplicability: RuntimeActivityApplicability;
  /** Reads the acknowledged current delivery, including live reload and refusal. */
  readSkillDelivery?: () => import('@happier-dev/plugin-sdk/agents/runtime').AgentSessionSkillDelivery | undefined;
  skillUsageAccount?: import('@/prompts/skills/store/skillUsage').SkillUsageAccount;
  /** Scoped source DEKs for restricted runtimes; ordinary runtimes omit this. */
  sessionFollowSourceMaterialResolver?: SessionFollowSourceMaterialController | null;
  hostContextOnlyInput?: HostContextOnlyInputPort;
  machineMetadata: MachineMetadata;
  loadTerminalDisplay: () => Promise<React.ComponentType<TerminalDisplayProps>>;
  formatPromptErrorMessage: (error: unknown) => string;
  resolvePermissionModeQueueKey?: (permissionMode: PermissionMode) => string;
  augmentSessionMetadata?: (metadata: Metadata) => Metadata;
  createSessionRuntime?: (
    params: HostSessionRuntimeFactoryParams,
  ) => SharedHostSessionRuntimeFactoryResult<HostSessionRuntimeHookRuntime>
    | Promise<SharedHostSessionRuntimeFactoryResult<HostSessionRuntimeHookRuntime>>;
  resolveRuntimeDirectory?: (params: { session: ApiSessionClient; metadata: Metadata }) => string;
  createSendReady?: (params: { session: ApiSessionClient; api: HostSessionRuntimeLoopApi }) => () => void | Promise<void>;
  beforeInitializeSession?: (params: { metadata: Metadata; opts: HostSessionRuntimeRunOptions }) => void;
  resolveInitialResumeId?: (params: { opts: HostSessionRuntimeRunOptions; session: ApiSessionClient; metadata: Metadata }) => string | null | undefined;
  initializeSession?: Readonly<{
    startupSideEffectsOrder?: InitializeBackendRunSessionOptions['startupSideEffectsOrder'];
    retainedTerminalRecovery?: InitializeBackendRunSessionOptions['retainedTerminalRecovery'];
    terminalHostOwner?: InitializeBackendRunSessionOptions['terminalHostOwner'];
  }>;
  onAttachMetadataSnapshotMissing?: (error: unknown | null) => void;
  onAttachMetadataSnapshotError?: (error: unknown) => void;
  onSessionSwap?: (params: { session: ApiSessionClient }) => void | Promise<void>;
  onAfterStart?: (params: { session: ApiSessionClient; runtime: HostSessionRuntimeHookRuntime }) => void | Promise<void>;
  onStartupSettled?: () => void;
  onAfterReset?: (params: { session: ApiSessionClient; runtime: HostSessionRuntimeHookRuntime }) => void | Promise<void>;
  onDispose?: (params: { session: ApiSessionClient; runtime: HostSessionRuntimeHookRuntime }) => void | Promise<void>;
  lifecycleHooks?: HostSessionRuntimeLifecycleHooks;
  /** Process signals/exits are caller-owned for compositions with a close-decision UI. */
  processLifecycleOwnership?: 'self' | 'caller';
  startRuntimeBeforeFirstPrompt?: boolean;
  onTerminalDisplayControllerReady?: (controller: TerminalDisplayController) => void;
  onRuntimeStopReady?: (stop: () => Promise<void>) => void;
  shouldRenderTerminalDisplay?: (params: { opts: HostSessionRuntimeRunOptions; session: ApiSessionClient; metadata: Metadata }) => boolean;
  resolveRunnerMcpServersAccountSettings?: (params: { opts: HostSessionRuntimeRunOptions; session: ApiSessionClient; metadata: Metadata }) => AccountSettings | null;
  /** Exact host-admitted Action policy; restricted runtimes must not consult ambient Account settings. */
  runtimeActionSettingsProvider?: RuntimeActionSettingsProvider;
  /** Exact caller-owned executable registry for daemonless scoped runtimes. */
  pluginRuntimeRegistryLease?: PluginRuntimeRegistryLease;
  pluginMcpRuntimeRegistry?: PluginRuntimeRegistryLease['registry'];
  /** Reads the Session's exact admitted Agent (after retained native-source preparation). */
  readSessionAgent?: () => ResolvedAgentContribution;
  /** Reviewed activation-local MCP material already resolved by the canonical owner. */
  resolvedMcpServers?: Record<string, McpServerConfig>;
  /** Explicit host Action/MCP authority; absent for ordinary Account runtimes. */
  runtimeAuthority?: HostSessionRuntimeAuthority;
  resolveKeepAliveMode?: () => HostSessionKeepAliveMode;
  /** Exact runtime-registry currentness for a mediated permission source. */
  isMediatorPluginCurrent?: (pluginId: string) => boolean;
  /** Exact runtime-registry currentness for a mediator contribution. */
  isMediatorContributionCurrent?: (mediator: Readonly<{
    pluginId: string;
    contributionLocalId: string;
  }>) => boolean;
  sessionState?: Readonly<{
    facet?: SessionStateFacet | null;
    capabilities?: SessionStateCapabilitiesV1;
  }>;
  startupBootstrap?: Readonly<{
    resolveSeed?: (params: Readonly<{
      opts: HostSessionRuntimeRunOptions;
      seed: HostSessionRuntimeStartupSeed;
    }>) => HostSessionRuntimeStartupSeed | Promise<HostSessionRuntimeStartupSeed>;
    shouldCreate?: (params: {
      opts: HostSessionRuntimeRunOptions;
      seed: HostSessionRuntimeStartupSeed;
    }) => boolean;
    create: (params: {
      opts: HostSessionRuntimeRunOptions & Readonly<{ launchControlMetadata: SessionLaunchControlMetadata }>;
      seed: HostSessionRuntimeStartupSeed;
      createPreparedDeferredStartupBootstrap: typeof createPreparedDeferredStartupBootstrap;
    }) =>
      DeferredStartupBootstrapResult
      | Promise<DeferredStartupBootstrapResult>;
    writeRuntimeOverrides?: (params: Readonly<{
      permissionMode: PermissionMode;
      permissionModeUpdatedAt: number;
      modelSelection: SessionModelSelection | null;
    }>) => void;
  }>;
};

export type HostSessionRuntimeDeps = {
  daemonModelTransitionAuthorizer?:
    SessionModelTransitionProviderTargetAuthorizer;
  initializeBackendApiContextFn?: typeof initializeBackendApiContext;
  createPreparedDeferredStartupBootstrapFn?: typeof createPreparedDeferredStartupBootstrap;
  /** Test seam for the canonical Follow hydrator; production always uses the incumbent owner. */
  createSessionFollowSourceHydratorFn?: typeof createSessionFollowSourceHydrator;
  createSessionMetadataFn?: typeof createSessionMetadata;
  initializeBackendRunSessionFn?: typeof initializeBackendRunSession;
  resolveRunnerMcpServersFn?: typeof resolveRunnerMcpServers;
  createProviderEnforcedPermissionHandlerFn?: typeof createProviderEnforcedPermissionHandler;
  createPermissionModeQueueStateFn?: typeof createPermissionModeQueueState;
  /** Test/embedding seam for the canonical Follow hydrator factory; production uses the owner directly. */
  cleanupBackendRunResourcesFn?: SessionLoopLifecycleDeps['cleanupBackendRunResourcesFn'];
  createRuntimeOverrideSynchronizersFn?: SessionLoopLifecycleDeps['createRuntimeOverrideSynchronizersFn'];
  registerRunnerTerminationHandlersFn?: SessionLoopLifecycleDeps['registerRunnerTerminationHandlersFn'];
  sendReadyWithPushNotificationFn?: SessionLoopLifecycleDeps['sendReadyWithPushNotificationFn'];
  registerKillSessionHandlerFn?: SessionLoopLifecycleDeps['registerKillSessionHandlerFn'];
  renderFn?: SessionLoopLifecycleDeps['renderFn'];
  startRemoteModeStaticControlFn?: SessionLoopLifecycleDeps['startRemoteModeStaticControlFn'];
  remoteOnlyTerminalDisplayComponent?: SessionLoopLifecycleDeps['remoteOnlyTerminalDisplayComponent'];
  runPermissionModePromptLoopFn?: typeof runPermissionModePromptLoop;
  runSessionLoopLifecycleFn?: typeof runSessionLoopLifecycle;
  sessionLoopLifecycleDeps?: SessionLoopLifecycleDeps;
  admitPersistedTakeoverBeforeRuntimeFn?: (
    correlation: HostPrivatePersistedTakeoverAdmission & Readonly<{
      publisherPrecondition: SessionMetadataPublisherPreconditionV1;
    }>,
  ) => Promise<void>;
  reportPersistedTakeoverRuntimeBoundFn?: (
    correlation: HostPrivatePersistedTakeoverAdmission & Readonly<{
      publisherPrecondition: SessionMetadataPublisherPreconditionV1;
    }>,
  ) => Promise<void>;
  readProcessIdentityByPidFn?: typeof readProcessIdentityByPid;
};

function readPersistedTakeoverAdmission(
  value: HostPrivatePersistedTakeoverAdmission | undefined,
): HostPrivatePersistedTakeoverAdmission | null {
  if (value === undefined) return null;
  try {
    return parsePersistedTakeoverAdmission(value);
  } catch {
    throw new Error('Persisted takeover admission requires bounded operationId and attemptId values');
  }
}

/**
 * Run one Session. The process hosting it may host others; this Session's
 * environment, owner tag and fatal errors stay in its own scope.
 */
export function runHostSessionRuntime(
  opts: HostSessionRuntimeRunOptions,
  config: HostSessionRuntimeConfig,
  deps: HostSessionRuntimeDeps = {},
): Promise<void> {
  return runInHostedSessionScope({}, () => runHostedSessionRuntime(opts, config, deps));
}

async function runHostedSessionRuntime(
  opts: HostSessionRuntimeRunOptions,
  config: HostSessionRuntimeConfig,
  deps: HostSessionRuntimeDeps,
): Promise<void> {
  // Children of this Session inherit this environment, never another Session's.
  const sessionEnvironment = sessionProcessEnvironment();
  let toolNormalizationSource = config.checkpointToolSource ?? null;
  const startupStartedAt = performance.now();
  let startupPhaseStartedAt = startupStartedAt;
  let startupPhase = 'entered';
  const recordStartupPhase = (phase: string): void => {
    const now = performance.now();
    logger.infoFile(`${config.uiLogPrefix} Startup phase`, {
      phase,
      ...(opts.existingSessionId ? { sessionId: opts.existingSessionId } : {}),
      durationMs: Math.round(now - startupPhaseStartedAt),
      elapsedMs: Math.round(now - startupStartedAt),
      processUptimeMs: Math.round(process.uptime() * 1_000),
    });
    startupPhaseStartedAt = now;
    startupPhase = phase;
  };
  recordStartupPhase('entered');
  const traceStartupAuthority = async <T>(
    phase: string,
    claimedSession: ApiSessionClient,
    operation: () => Promise<T>,
  ): Promise<T> => {
    const startedAt = performance.now();
    const record = (status: 'started' | 'completed' | 'failed'): void => {
      logger.infoFile(`${config.uiLogPrefix} Startup authority phase`, {
        sessionId: claimedSession.sessionId,
        phase,
        status,
        elapsedMs: Math.round(performance.now() - startupStartedAt),
        durationMs: Math.round(performance.now() - startedAt),
      });
    };
    record('started');
    try {
      const result = await operation();
      record('completed');
      return result;
    } catch (error) {
      record('failed');
      throw error;
    }
  };
  const startupRegistrationLifetime = new AbortController();
  const startupStop = new AbortController();
  const agentOpenStop = new AbortController();
  let agentOpening = false;
  let sessionAccountRuntime: RetainedAccountExecutionRuntime | undefined;
  let workerUpdatePublication: ReturnType<typeof createHostWorkerUpdatePublication> | null = null;
  let currentSessionPresentationHost: CurrentSessionPresentationHost | null = null;
  let runtimeStopRequested = false;
  let runtimeStopDelegate: (() => Promise<void>) | null = null;
  let runtimeStopDispatchPromise: Promise<void> | null = null;
  let resolveRuntimeStop!: () => void;
  let rejectRuntimeStop!: (error: unknown) => void;
  const runtimeStopCompletion = new Promise<void>((resolve, reject) => {
    resolveRuntimeStop = resolve;
    rejectRuntimeStop = reject;
  });
  const dispatchRuntimeStop = (): void => {
    if (!runtimeStopRequested || runtimeStopDelegate === null || runtimeStopDispatchPromise !== null) {
      return;
    }
    runtimeStopDispatchPromise = runtimeStopDelegate().then(
      () => resolveRuntimeStop(),
      (error) => rejectRuntimeStop(error),
    );
  };
  const requestRuntimeStop = (): Promise<void> => {
    runtimeStopRequested = true;
    startupStop.abort();
    // Once the Agent opened, the loop ends it in order.
    if (agentOpening) agentOpenStop.abort();
    dispatchRuntimeStop();
    return runtimeStopCompletion;
  };
  // This is the stable ordinary Session/process terminal owner. Expose it before
  // deferred Session attachment so a materialization/Stop race cannot fall back
  // to bootstrap-key cleanup or admit an Agent before termination is observed.
  bindHostedSessionStop(requestRuntimeStop, config.processLifecycleOwnership);
  config.onRuntimeStopReady?.(requestRuntimeStop);

  const initializeBackendApiContextFn = deps.initializeBackendApiContextFn ?? initializeBackendApiContext;
  const createPreparedDeferredStartupBootstrapFn =
    deps.createPreparedDeferredStartupBootstrapFn ?? createPreparedDeferredStartupBootstrap;
  const createSessionMetadataFn = deps.createSessionMetadataFn ?? createSessionMetadata;
  const initializeBackendRunSessionFn = deps.initializeBackendRunSessionFn ?? initializeBackendRunSession;
  const resolveRunnerMcpServersFn = deps.resolveRunnerMcpServersFn ?? resolveRunnerMcpServers;
  const createProviderEnforcedPermissionHandlerFn = deps.createProviderEnforcedPermissionHandlerFn ?? createProviderEnforcedPermissionHandler;
  const createPermissionModeQueueStateFn = deps.createPermissionModeQueueStateFn ?? createPermissionModeQueueState;
  const daemonTurnContributionsBridge =
    deps.sessionLoopLifecycleDeps?.daemonTurnContributionsBridge;
  const protectedRequesterLaunch = readHostedSessionScope()?.protectedRequesterLaunch;
  if (protectedRequesterLaunch && daemonTurnContributionsBridge?.readAdmittedFacts) {
    protectedRequesterLaunch.readLiveSettings = async (minimumVersion, signal) => {
      const facts = await daemonTurnContributionsBridge.readAdmittedFacts?.({ kind: 'session_settings', minimumVersion }, signal);
      return facts?.kind === 'session_settings' ? facts.settings : null;
    };
  }
  const teamModelIntentCandidate = (() => {
    const binding = opts.teamCredentialBindings?.find((candidate) => candidate.slot.kind === 'provider_model');
    const selection = opts.modelSelection;
    // A pool, or a gateway that spends one, stays the person's choice while a shared account of it pays.
    return !(selection && isSessionModelRefSourceBound(selection.ref) && !('source' in selection.ref && selection.ref.source === 'team_resource'))
      && binding?.slot.kind === 'provider_model'
      && binding.resourceId !== null
      && typeof opts.primaryTeamId === 'string'
      && selection
      ? createModelIntentV2MetadataCasCandidate({
          selection: {
            v: 2,
            updatedAt: selection.updatedAt,
            ref: {
              source: 'team_resource',
              resourceId: binding.resourceId,
              teamId: opts.primaryTeamId,
              expectedResourceRevision: binding.expectedResourceRevision,
              deliveryMode: binding.deliveryMode,
              agentTargetKey: selection.ref.agentTargetKey,
              modelId: selection.ref.modelId,
            },
          },
        })
      : null;
  })();
  const transformSessionInputBeforeCommit = createScopedSessionInputTransformer(
    daemonTurnContributionsBridge,
  );
  const afterComposerAttachmentMessageAccepted =
    createScopedComposerAttachmentAcceptanceNotifier(
      daemonTurnContributionsBridge,
    );
  const machineAdmissionTransport = createScopedMachineAdmissionTransport(
    daemonTurnContributionsBridge,
  );
  const createPendingMessageComposerAdmissionControls = (sessionId: string) => ({
    acceptPendingMessageComposerAdmission: createPendingMessageComposerAdmissionAcceptedControl(
      daemonTurnContributionsBridge, sessionId,
    ),
    abandonPendingMessageComposerAdmission: createPendingMessageComposerAdmissionAbandonedControl(
      daemonTurnContributionsBridge, sessionId,
    ),
  });

  const persistedTakeoverAdmissionFromEnv =
    consumePersistedTakeoverAdmissionFromEnv();
  const persistedTakeoverAdmission = readPersistedTakeoverAdmission(
    opts.persistedTakeoverAdmission
      ?? persistedTakeoverAdmissionFromEnv
      ?? undefined,
  );
  const canonicalRuntimeOpts = createCanonicalHostSessionRuntimeRunOptions(opts);
  // Another person's Session without their sign-in: this process has no Account at all.
  const runtimeAuthority: HostSessionRuntimeAuthority = config.runtimeAuthority ?? (isSessionAccountWithheld() ? {
    scope: 'session',
    sessionCredentials: WITHHELD_SESSION_CREDENTIALS,
    accountCredentials: null,
  } : {
    scope: 'account',
    sessionCredentials: canonicalRuntimeOpts.credentials,
    accountCredentials: canonicalRuntimeOpts.credentials,
  });
  // A restricted Session/Runner runtime must not expose the hosting Account's
  // settings through any downstream lifecycle or plugin callback. Sanitize the
  // one canonical options object once, before any settings-dependent callback
  // can run, instead of relying on every consumer to remember the scope.
  const runtimeOpts = runtimeAuthority.scope === 'session'
    ? { ...canonicalRuntimeOpts, accountSettingsContext: null }
    : canonicalRuntimeOpts;
  const hasLateEnvironmentAdmission =
    typeof runtimeOpts.resolveLateEnvironment === 'function'
    || config.providerBindingAdmission === 'runtime';
  // Canonicalization owns this scoped clone, so deletion prevents later launch projection
  // without mutating the caller's run options.
  const providerBindingHandoff = consumeProviderBindingLaunchHandoffFromEnvironments([
    ...(runtimeOpts.environmentVariables ? [runtimeOpts.environmentVariables] : []),
    sessionEnvironment,
  ]);
  const startLeftSignInOut = sessionEnvironment[SESSION_START_LEFT_SIGN_IN_OUT_ENV_KEY] === '1';
  delete sessionEnvironment[SESSION_START_LEFT_SIGN_IN_OUT_ENV_KEY];
  const launchModelRef = runtimeOpts.modelSelection ? resolveHostActiveModelSelection({
    agentTargetKey: runtimeOpts.modelSelection.ref.agentTargetKey, runtimeSelection: runtimeOpts.modelSelection,
  }) : undefined;
  const launchConnectedAccountSelection = runtimeOpts.modelSelection?.v === 2
    && runtimeOpts.modelSelection.ref.source === 'connected_account' ? runtimeOpts.modelSelection.ref : undefined;
  // The shared account a pool runs on is opened from the Home's record, not from a handoff.
  const acceptedLaunchBinding = runtimeOpts.sessionAttachSecret?.snapshot?.acceptedTeamCredentialBinding;
  const launchTeamBinding = acceptedLaunchBinding?.slot.kind === 'provider_model' && acceptedLaunchBinding.resourceId !== null;
  const selectedProviderConnectionId = launchModelRef?.providerConnectionId;
  if (providerBindingHandoff) {
    assertProviderBindingHandoffMatchesSelection({
      selection: launchModelRef,
      connectedAccountSelection: launchConnectedAccountSelection,
      handoff: providerBindingHandoff,
    });
  } else if ((selectedProviderConnectionId || launchConnectedAccountSelection) && !launchTeamBinding && !hasLateEnvironmentAdmission) {
    throw providerBindingLaunchFailure('provider_materialization_failed', 'Provider-bound model selection requires a validated provider binding handoff');
  }
  const providerBindingMetadataUpdate = providerBindingHandoff?.sessionBindingMetadata
    ?? (launchModelRef?.providerConnectionId === null || launchTeamBinding ? null : undefined);
  let disposeAgentSessionRealtimeVoiceRpc: (() => void) | null = null;
  let disposeSessionFollowWake: (() => void) | null = null;
  try {
  const sessionTag = runtimeOpts.sessionCreationTag
    ? SessionCreationTagV1Schema.parse(runtimeOpts.sessionCreationTag)
    : randomUUID();
  const sessionCreationCorrespondence = runtimeOpts.sessionCreationCorrespondence
    ? SessionCreationCorrespondenceV1Schema.parse(runtimeOpts.sessionCreationCorrespondence)
    : null;
  const recordedProjectFilesSource = sessionCreationCorrespondence?.recipe.projectFiles?.kind === 'git_clone'
    ? sessionCreationCorrespondence.recipe.projectFiles.source
    : undefined;
  if (recordedProjectFilesSource) bindHostedSessionProjectFilesSource(recordedProjectFilesSource);
  if (
    sessionCreationCorrespondence !== null
    && sessionCreationCorrespondence.sessionCreationTag !== sessionTag
  ) {
    throw new Error('Session creation correspondence does not match the admitted creation tag');
  }
  const selfProcessIdentity = await (
    deps.readProcessIdentityByPidFn ?? readProcessIdentityByPid
  )(process.pid);
  recordStartupPhase('process_identity');
  const runnerProcessIdentity =
    selfProcessIdentity === null
    || typeof selfProcessIdentity.processStartTimeMs !== 'number'
      ? null
      : {
          pid: selfProcessIdentity.pid,
          processStartTimeMs: selfProcessIdentity.processStartTimeMs,
        };
  connectionState.setBackend(config.backendDisplayName);

  const policyAgentId = config.policyAgentId;
  const modelTargetKey = runtimeOpts.backendTarget
    ? buildBackendTargetKeyV2(runtimeOpts.backendTarget)
    : buildBackendTargetKeyV2({ kind: 'backend', backendId: policyAgentId, sourceKind: 'built_in' });
  let api: HostSessionRuntimeLoopApi;
  let machineId: string;
  let metadata: Metadata;
  let session: ApiSessionClient;
  let initialPermissionMode: PermissionMode;
  let permissionHandler: ProviderEnforcedPermissionHandler;
  let abortRequestedCallback: ((inputIds?: readonly string[]) => void | Promise<void>) | null = null;
  let readHostTurnAbortSignal: (() => AbortSignal) | undefined;
  let currentControlRpcRegistrar: ReturnType<typeof createSwapAwareRpcHandlerRegistrar> | null = null;
  let rebindPermissionModeQueueSession: ((session: ApiSessionClient) => void) | null = null;
  let pendingPermissionModeQueueSessionSwap: ApiSessionClient | null = null;
  let runtimeForInFlightSteer: HostSessionRuntimeHookRuntime | null = null;
  let readMcpToolContext: () => McpToolPolicyContext | null = () => null;
  let runtimeForSessionRollback: HostSessionRuntimeHookRuntime | null = null;
  let runtimeActivityProjection: HostRuntimeActivityProjection | null = null;
  let idleCompactionScheduler: ReturnType<typeof createSessionIdleCompactionScheduler> | null = null;
  let agentRuntimeActivityBinding: ReturnType<HostRuntimeActivityProjection['bindAgentRuntime']> | null = null;
  let executionRunsActivityBinding: ReturnType<HostRuntimeActivityProjection['bindExecutionRuns']> | null = null;
  let unsubscribeExecutionRunActivity: (() => void) | null = null;
  let runtimeActivitySourceSessionId: string | null = null;
  let modelTransitionCoordinator: ReturnType<
    typeof createSessionModelTransitionCoordinator
  > | null = null;
  let modelMutationScope: SessionModelMutationScopeV1 | undefined;
  let modelTransitionOwnerCurrent = true;
  let modelTransitionAdmissionFenced = false;
  let latestSessionContextUsage: SessionContextUsageSnapshotV1 | null = null;
  // This Session's Follow wake; hosted siblings are not woken by its own facts.
  // Its durable Session changes (incl. workflow origin delivery) address it by id.
  const sessionFollowWake = createSessionFollowWakeSignal(() => session?.sessionId);
  disposeSessionFollowWake = sessionFollowWake.dispose;
  const runtimeState = { thinking: false };
  let reconnectionHandle: { cancel: () => void } | null = null;
  let publishStartupSkillNotices: (() => Promise<void>) | undefined;
  let startupSkillDeliveryRefused = false;
  let startupCoordinatorStart: (() => void | Promise<void>) | null = null;
  let deferredStartupStart: DeferredStartupBootstrapResult['start'] = null;
  let startupBootstrapCancel: (() => void) | null = null;
  let startupBootstrapCleanup: (() => void | Promise<void>) | null = null;
  let pendingSessionInitializedHook:
    | Readonly<{ attachedToExistingSession: boolean }>
    | null = null;
  let sessionIsNew: boolean | undefined;
  let firstBackgroundTitleInputAccepted = false;
  let initialSessionId: string | undefined;
  let pendingAttachedProviderBindingMetadataUpdate = false;

  const observeRuntimeActivityPublication = (
    publication: Promise<void>,
    source: string,
  ): void => {
    void publication
      .catch(() => {
        logger.debug(
          `${config.uiLogPrefix} Runtime Activity ${source} publication failed (non-fatal)`,
          {
            error: 'runtime_activity_publication_failed',
            source,
          },
        );
      })
      .catch(() => undefined);
  };
  const reportHostedActiveRuns = bindHostedSessionActiveRuns();
  const observeExecutionRunActivity = (activeCount: number): void => {
    reportHostedActiveRuns(activeCount);
    const binding = executionRunsActivityBinding;
    if (!binding) return;
    observeRuntimeActivityPublication(
      binding.observeSnapshot(activeCount > 0
        ? { state: 'active', activeCount }
        : { state: 'idle', activeCount: 0 }),
      'execution-run',
    );
  };

  const reportRuntimeActivityPublicationError = (_error: unknown, snapshot: HostRuntimeActivitySnapshot): void => {
    logger.warn(`${config.uiLogPrefix} Runtime Activity publication failed (non-fatal)`, {
      error: 'runtime_activity_publication_failed',
      ...snapshot,
    });
  };

  const runtimeActivityApplicability = config.runtimeActivityApplicability;

  const bindAgentRuntimeActivityProducer = (sourceSessionId: string): void => {
    agentRuntimeActivityBinding = null;
    runtimeActivitySourceSessionId = null;
    if (runtimeActivityApplicability !== 'supported') return;
    const projection = runtimeActivityProjection;
    if (!projection) throw new Error('Runtime Activity producer binding requires an active projection');
    agentRuntimeActivityBinding = projection.bindAgentRuntime({ applicability: 'supported' });
    runtimeActivitySourceSessionId = sourceSessionId;
  };

  const observeAgentRuntimeActivityEvent = (event: AgentSessionRuntimeEvent): void => {
    const binding = agentRuntimeActivityBinding;
    if (!binding || event.sessionId !== runtimeActivitySourceSessionId) return;
    const targetSessionId = session.sessionId;
    observeRuntimeActivityPublication(
      binding.observeEvent(event.sessionId === targetSessionId
        ? event
        : { ...event, sessionId: targetSessionId }),
      'agent-runtime',
    );
  };

  const augmentSessionMetadata = (metadata: Metadata): Metadata => {
    const base = config.augmentSessionMetadata ? config.augmentSessionMetadata(metadata) : metadata;
    const augmented = teamModelIntentCandidate
      ? teamModelIntentCandidate.update(base)
      : base;
    return providerBindingMetadataUpdate !== undefined
      ? applySessionProviderBindingMetadataV1(augmented, providerBindingMetadataUpdate) as Metadata
      : augmented;
  };
  let bindSessionClientObservers: ((client: ApiSessionClient) => void) | null = null;
  // The checklist binds before the runtime exists; a protected runner's daemon publisher comes with the runtime.
  let ownerRuntimeFactsPublisher: PublishSessionOwnerRuntimeFacts | undefined;
  const makeSessionTaskPublisher = (target: ApiSessionClient) => bindHappierSessionTasks({
    session: target, agentId: policyAgentId, occurrenceId: sessionTag,
    isCurrent: () => session === target && !startupRegistrationLifetime.signal.aborted,
    readOwnerRuntimeFactsPublisher: () => ownerRuntimeFactsPublisher,
  });
  const applySessionSwap = async (newSession: ApiSessionClient): Promise<void> => {
    const previousSession = typeof session === 'undefined' ? null : session;
    const previousMcp = previousSession as import('@/mcp/runtime/applyRunnerMcpSessionContext').RunnerMcpSessionWithContext<ApiSessionClient> | null;
    const roleContext = previousMcp?.getSessionRoleContext;
    if (previousSession && previousSession.sessionId !== newSession.sessionId) {
      latestSessionContextUsage = null;
      idleCompactionScheduler?.dispose();
    }
    const retainsRuntimeActivityProjection = runtimeActivityProjection !== null
      && previousSession?.sessionId === newSession.sessionId;
    const retainedRuntimeActivitySourceSessionId = runtimeActivitySourceSessionId
      ?? previousSession?.sessionId
      ?? newSession.sessionId;
    if (previousSession && previousSession !== newSession) {
      previousSession.deactivateDurableMutationDelivery();
      try {
        await newSession.stageInitialDurableMutationSnapshots();
      } catch (error) {
        await previousSession.activateDurableMutationDelivery();
        throw error;
      }
      if (retainsRuntimeActivityProjection) {
        unsubscribeExecutionRunActivity?.();
        unsubscribeExecutionRunActivity = null;
        await executionRunsActivityBinding?.revoke();
        executionRunsActivityBinding = null;
      } else {
        await agentRuntimeActivityBinding?.revoke();
        await executionRunsActivityBinding?.revoke();
        unsubscribeExecutionRunActivity?.();
        unsubscribeExecutionRunActivity = null;
        agentRuntimeActivityBinding = null;
        executionRunsActivityBinding = null;
        runtimeActivityProjection?.dispose();
        runtimeActivityProjection = null;
      }
    }
    if (ownerRuntimeFactsPublisher && previousSession?.sessionId === newSession.sessionId) {
      newSession.bindOwnerRuntimeFactsPublisher?.(ownerRuntimeFactsPublisher);
    }
    await newSession.activateDurableMutationDelivery();
    if (previousSession && previousSession.sessionId !== newSession.sessionId) {
      currentSessionPresentationHost?.retire();
    }
    session = newSession;
    workerUpdatePublication?.bind(newSession);
    const admittedSkillReader = previousSession?.sessionId === newSession.sessionId ? previousMcp?.readAdmittedSkill : undefined;
    if (roleContext || previousMcp?.readCodingPromptBehavior || admittedSkillReader || previousMcp?.sessionWakeControl) applyRunnerMcpSessionContext(newSession, {
      ...(previousMcp?.sessionWakeControl ? { sessionWakeControl: previousMcp.sessionWakeControl } : {}),
      ...(roleContext ? { getSessionRoleContext: roleContext } : {}),
      ...(admittedSkillReader ? { readAdmittedSkill: admittedSkillReader } : {}),
      ...(previousMcp?.readCodingPromptBehavior ? { readCodingPromptBehavior: previousMcp.readCodingPromptBehavior } : {}),
    });
    if (previousSession !== newSession && previousMcp?.publishHappierSessionTasks) {
      applyRunnerMcpSessionContext(newSession, { publishHappierSessionTasks: makeSessionTaskPublisher(newSession) });
    }
    currentSessionPresentationHost?.bindCurrentSession();
    sessionEnvironment[PROCESS_OWNER_ENV_KEY] = formatProcessOwnerTag({ happierHomeDir: configuration.happyHomeDir,
      owner: { kind: 'session', sessionId: newSession.sessionId } });
    bindHostedSessionId(newSession.sessionId);
    if (previousSession && previousSession !== newSession) {
      await previousSession.close();
    }
    await newSession.flushDurableMutationDelivery();
    if (retainsRuntimeActivityProjection) {
      if (previousSession !== newSession) {
        executionRunsActivityBinding = runtimeActivityProjection!.bindExecutionRuns();
        unsubscribeExecutionRunActivity = newSession.subscribeExecutionRunActivitySnapshots(observeExecutionRunActivity);
        await runtimeActivityProjection!.reofferCurrentSnapshot();
      }
    } else {
      runtimeActivityProjection = createHostRuntimeActivityProjection({
        sessionId: newSession.sessionId,
        agentRuntimeApplicability: runtimeActivityApplicability,
        enqueueRegisteredSessionStateFieldMutation: (mutation) =>
          newSession.enqueueRegisteredSessionStateFieldMutation(mutation),
        onPublicationError: reportRuntimeActivityPublicationError,
      });
      executionRunsActivityBinding = runtimeActivityProjection.bindExecutionRuns();
      unsubscribeExecutionRunActivity = newSession.subscribeExecutionRunActivitySnapshots(observeExecutionRunActivity);
      if (runtimeForInFlightSteer) {
        bindAgentRuntimeActivityProducer(
          retainedRuntimeActivitySourceSessionId,
        );
      }
      await runtimeActivityProjection.reofferCurrentSnapshot();
    }
    if (modelMutationScope) {
      // Replace the current scope so receipts already issued keep their exact
      // Session identity while the existing model owner follows this binding.
      modelMutationScope = { ...modelMutationScope, sessionId: newSession.sessionId };
    }
    currentControlRpcRegistrar?.rebindTo(newSession.rpcHandlerManager);
    bindSessionClientObservers?.(newSession);
    permissionHandler?.updateSession(newSession);
    if (rebindPermissionModeQueueSession) {
      rebindPermissionModeQueueSession(newSession);
    } else {
      pendingPermissionModeQueueSessionSwap = newSession;
    }
    await config.onSessionSwap?.({ session: newSession });
  };

  const sessionSwapStrategy = config.lifecycleHooks?.createSessionSwapStrategy?.({
    applySessionSwap,
  }) ?? {
    requestSessionSwap: async ({ applyImmediately }) => {
      await applyImmediately();
    },
  } satisfies HostSessionRuntimeSessionSwapStrategy;

  const accountSettings = runtimeOpts.accountSettingsContext?.settings ?? null;
  const initialModelSelection = await config.lifecycleHooks?.resolveInitialModelSelection?.({
    opts: runtimeOpts,
    accountSettings,
    nowMs: Date.now(),
  }) ?? null;
  const modelSelection = resolveInitialHostSessionModelSelection({
    agentTargetKey: modelTargetKey,
    runtimeSelection: runtimeOpts.modelSelection,
    lifecycleSelection: initialModelSelection ?? undefined,
  });
  const admittedSessionAgent = config.readSessionAgent?.();
  const sessionAgentCatalog = config.pluginRuntimeRegistryLease?.registry.contributes
    ?? (admittedSessionAgent ? createResolvedContributionRegistry({ agents: [admittedSessionAgent] }) : undefined);
  const policyCatalog = sessionAgentCatalog ?? readAgentCatalogSnapshot({ agentId: policyAgentId });
  const permissionAgent = admittedSessionAgent ?? policyCatalog.agentDefinitionsById.get(policyAgentId);
  const agentToolCapabilities = admittedSessionAgent
    ? admittedSessionAgent.catalogEntry ?? null
    : policyCatalog.catalogEntriesById[policyAgentId] ?? null;
  const permissionModeSeed = resolvePermissionModeSeedForAgentStart({
    agentId: policyAgentId,
    sessionModeDescriptor: permissionAgent
      ? permissionAgent.richDefinition?.definition.sessionModeDescriptor ?? null
      : undefined,
    backendTarget: runtimeOpts.backendTarget,
    explicitPermissionMode: runtimeOpts.permissionMode,
    accountSettings,
  });
  const canonicalStartupSeed: HostSessionRuntimeStartupSeed = Object.freeze({
    permissionMode: permissionModeSeed.mode,
    permissionModeUpdatedAt:
      typeof runtimeOpts.permissionModeUpdatedAt === 'number'
        ? runtimeOpts.permissionModeUpdatedAt
        : Date.now(),
    permissionModeSource: permissionModeSeed.source,
    modelSelection: modelSelection ?? null,
  });
  const startupSeed = await config.startupBootstrap?.resolveSeed?.({
    opts: runtimeOpts,
    seed: canonicalStartupSeed,
  }) ?? canonicalStartupSeed;
  const startupActiveModelRef = startupSeed.modelSelection ? resolveHostActiveModelSelection({
    agentTargetKey: modelTargetKey, runtimeSelection: startupSeed.modelSelection,
  }) : null;
  recordStartupPhase('startup_seed');
  const createPreparedDeferredStartupBootstrapForRuntime:
    typeof createPreparedDeferredStartupBootstrap = async (params) =>
      await createPreparedDeferredStartupBootstrapFn({
        ...params,
        hostProcessStartTimeMs: runnerProcessIdentity?.processStartTimeMs,
        retainedTerminalRecovery: config.initializeSession?.retainedTerminalRecovery,
        terminalHostOwner: config.initializeSession?.terminalHostOwner,
        augmentSessionMetadata,
        transformSessionInputBeforeCommit,
        afterComposerAttachmentMessageAccepted,
        createPendingMessageComposerAdmissionControls,
        machineAdmissionTransport,
        createInitialRegisteredSessionStateFieldMutations: (sessionId) => [
          createInitialHostRuntimeActivityMutation({
            sessionId,
            agentRuntimeApplicability: runtimeActivityApplicability,
          }),
        ],
      });
  const startupBootstrap =
    config.startupBootstrap?.create && (config.startupBootstrap.shouldCreate?.({
      opts: runtimeOpts,
      seed: startupSeed,
    }) ?? true)
      ? await config.startupBootstrap.create({
          opts: runtimeOpts,
          seed: startupSeed,
          createPreparedDeferredStartupBootstrap:
            createPreparedDeferredStartupBootstrapForRuntime,
        })
      : null;

  recordStartupPhase('deferred_bootstrap');
  const deferOwnerStartupMetadata = persistedTakeoverAdmission?.mode === 'persisted';
  let publishDeferredOwnerStartupMetadata: (() => Promise<void>) | undefined;
  if (startupBootstrap) {
    sessionIsNew = !startupBootstrap.attachedToExistingSession;
    api = startupBootstrap.api;
    machineId = startupBootstrap.machineId;
    metadata = startupBootstrap.metadata;
    session = startupBootstrap.session;
    initialSessionId = session.sessionId;
    initialPermissionMode = startupSeed.permissionMode;
    reconnectionHandle = startupBootstrap.reconnectionHandle;
    deferredStartupStart = startupBootstrap.start ?? null;
    startupBootstrapCancel = startupBootstrap.cancel ?? null;
    startupBootstrapCleanup = startupBootstrap.cleanup ?? null;
    pendingSessionInitializedHook = {
      attachedToExistingSession: startupBootstrap.attachedToExistingSession,
    };
  } else {
    const initializedApiContext = await initializeBackendApiContextFn({
      credentials: runtimeOpts.credentials,
      machineMetadata: config.machineMetadata,
      admittedMachineId: runtimeOpts.admittedMachineId,
    });
    recordStartupPhase('api_context');
    const initializationApi = initializedApiContext.api;
    api = initializationApi;
    machineId = initializedApiContext.machineId;
    const runtimeSessionApi: InitializeBackendRunSessionOptions['api'] = {
      sessionSyncClient: (sessionRow, options) => {
        return initializationApi.sessionSyncClient(sessionRow, {
          ...options,
          initialRegisteredSessionStateFieldMutations: [createInitialHostRuntimeActivityMutation({
            sessionId: sessionRow.id,
            agentRuntimeApplicability: runtimeActivityApplicability,
          })],
          durableMutationDeliveryInitiallyActive: false,
          transformSessionInputBeforeCommit,
          afterComposerAttachmentMessageAccepted,
          pendingMessageComposerAdmissionControls: createPendingMessageComposerAdmissionControls(sessionRow.id),
          machineAdmissionTransport,
        });
      },
    };

    initialPermissionMode = startupSeed.permissionMode;
    const createdSessionMetadata = createSessionMetadataFn({
      flavor: config.flavor,
      runtimeDescriptorV1: runtimeOpts.runtimeDescriptorV1,
      machineId,
      hostProcessStartTimeMs: runnerProcessIdentity?.processStartTimeMs,
      directory: runtimeOpts.directory,
      startedBy: runtimeOpts.startedBy,
      terminalRuntime: runtimeOpts.terminalRuntime ?? null,
      permissionMode: initialPermissionMode,
      permissionModeUpdatedAt: startupSeed.permissionModeUpdatedAt,
      sessionModeId: runtimeOpts.sessionModeId,
      sessionModeUpdatedAt: runtimeOpts.sessionModeUpdatedAt,
      modelSelectionIntent: startupSeed.modelSelection
        ? startupSeed.modelSelection.v === 2 ? startupSeed.modelSelection : {
            v: 1,
            updatedAt: startupSeed.modelSelection.updatedAt,
            selection: startupSeed.modelSelection.ref,
          }
        : undefined,
      augmentMetadata: (current) => {
        const augmented = augmentSessionMetadata?.(current) ?? current;
        const withInitialTitle = runtimeOpts.initialTitle
          ? applyDisplayTitleSessionMetadata(augmented, {
              title: runtimeOpts.initialTitle,
              staleBehavior: 'bump-if-value-changed',
            })
          : augmented;
        return {
          ...withInitialTitle,
          ...(sessionCreationCorrespondence
            ? { sessionCreationCorrespondenceV1: sessionCreationCorrespondence }
            : {}),
          ...(runtimeOpts.placementOrigin
            ? { placementOrigin: runtimeOpts.placementOrigin }
            : {}),
        };
      },
      launchControlMetadata: runtimeOpts.launchControlMetadata,
    });
    metadata = createdSessionMetadata.metadata;
    config.beforeInitializeSession?.({ metadata, opts: runtimeOpts });
    const requireDaemonAckOnAttach =
      typeof runtimeOpts.existingSessionId === 'string'
      && runtimeOpts.existingSessionId.trim().length > 0
      && String(
        sessionEnvironment[
          HAPPIER_AGENT_RUNTIME_RUNNER_BOOTSTRAP_FILE_ENV_KEY
        ] ?? '',
      ).trim().length > 0
      && String(
        sessionEnvironment[
          HAPPIER_AGENT_RUNTIME_DAEMON_SERVICE_AUTHORITY_FILE_ENV_KEY
        ] ?? '',
      ).trim().length > 0;

    const initializedSession = await initializeBackendRunSessionFn({
      api: runtimeSessionApi,
      credentials: runtimeOpts.credentials,
      metadata,
      state: createdSessionMetadata.state,
      existingSessionId: runtimeOpts.existingSessionId,
      ...(runtimeOpts.sessionAttachFilePath ? { sessionAttachFilePath: runtimeOpts.sessionAttachFilePath } : {}),
      ...(runtimeOpts.sessionAttachSecret ? { sessionAttachSecret: runtimeOpts.sessionAttachSecret } : {}),
      uiLogPrefix: config.uiLogPrefix,
      terminalAgentLabel: config.policyAgentId,
      startupMetadataOverrides: createStartupMetadataOverrides({
        permissionMode: startupSeed.permissionMode,
        permissionModeUpdatedAt: startupSeed.permissionModeUpdatedAt,
        modelSelection: startupSeed.modelSelection ?? undefined,
      }),
      onSessionSwap: async (newSession) => {
        await sessionSwapStrategy.requestSessionSwap({
          nextSession: newSession,
          applyImmediately: () => applySessionSwap(newSession),
        });
      },
      startupSideEffectsOrder: config.initializeSession?.startupSideEffectsOrder,
      retainedTerminalRecovery: config.initializeSession?.retainedTerminalRecovery,
      terminalHostOwner: config.initializeSession?.terminalHostOwner,
      deferOwnerStartupMetadata,
      onAttachMetadataSnapshotMissing: config.onAttachMetadataSnapshotMissing,
      onAttachMetadataSnapshotError: config.onAttachMetadataSnapshotError,
      ...(requireDaemonAckOnAttach
        ? { requireDaemonAckOnAttach: true }
        : {}),
    });

    session = initializedSession.session;
    publishDeferredOwnerStartupMetadata = initializedSession.publishDeferredOwnerStartupMetadata;
    initialSessionId = session.sessionId;
    sessionIsNew = !initializedSession.attachedToExistingSession;
    if (initializedSession.attachedToExistingSession && providerBindingMetadataUpdate !== undefined) {
      const binding = providerBindingMetadataUpdate;
      pendingAttachedProviderBindingMetadataUpdate = true;
      metadata = applySessionProviderBindingMetadataV1(
        runtimeContextMetadataFallback(metadata, session),
        binding,
      ) as Metadata;
    }
    reconnectionHandle = initializedSession.reconnectionHandle;
    pendingSessionInitializedHook = {
      attachedToExistingSession: initializedSession.attachedToExistingSession,
    };
  }
  recordStartupPhase('session_construction');

  sessionEnvironment[PROCESS_OWNER_ENV_KEY] = formatProcessOwnerTag({ happierHomeDir: configuration.happyHomeDir,
    owner: { kind: 'session', sessionId: session.sessionId } });
  bindHostedSessionId(session.sessionId);
  const startupCustody = await joinCurrentWindowsSessionProcessCustody();
  if (startupCustody?.state === 'unavailable') logger.debug('[session] Windows process custody unavailable');

  let claimedSessionForAuthorityPreparation: ApiSessionClient | null = null;
  let claimedSessionAuthorityPreparation:
    | Promise<StartupSessionPublisherAuthorityClaimResult>
    | null = null;
  const sessionBeforeCustody = session;
  currentControlRpcRegistrar = createSwapAwareRpcHandlerRegistrar(() =>
    (session === sessionBeforeCustody && claimedSessionForAuthorityPreparation
      ? claimedSessionForAuthorityPreparation : session).rpcHandlerManager);
  const modelTransitionRpc = createSessionModelTransitionRpc({
    signal: startupRegistrationLifetime.signal,
    readAuthorityPreparation: () => claimedSessionAuthorityPreparation,
  });
  let takeoverAdmissionPublisherPrecondition:
    | SessionMetadataPublisherPreconditionV1
    | null = null;
  let hostOwnsSessionConstructionCleanup = deferredStartupStart === null;
  let lifecycleOwnsConstructionResources = false;
  let unsubscribePendingQueueDeliveryTimingForConstructionCleanup:
    | (() => void)
    | null = null;
  let unsubscribeSessionLiveWorkForConstructionCleanup: (() => void) | null = null;
  let mcpServerForConstructionCleanup: { stop: () => void | Promise<void> } | null = null;
  let sessionStateMetadataObserverForConstructionCleanup:
    | { dispose: () => void }
    | null = null;
  let constructedRuntimeForConstructionCleanup:
    | HostSessionRuntimeHookRuntime
    | null = null;
  let constructionFailureCleanupPromise: Promise<void> | null = null;
  let reportNativeStartupFailure: (() => Promise<void>) | undefined;
  let startupInputRefusal: Readonly<{ code: string; severity: 'error' }> | null = null;
  let serveRefusedStartupInputs: ((diagnostic: NonNullable<typeof startupInputRefusal>, retireAfterInput: boolean, retryable: boolean) => Promise<FailedStartupInputs>) | null = null;
  const cleanupFailedConstruction = (
    continuationUnreachable: boolean,
  ): Promise<void> => {
    constructionFailureCleanupPromise ??= (async () => {
      const cleanupLabel = continuationUnreachable
        ? 'continuation verification failure'
        : 'runtime construction failure';
      const cleanupCodePrefix = continuationUnreachable
        ? 'continuation'
        : 'runtime_construction';
      const runCleanupStep = async (
        action: string,
        effect: () => void | Promise<void>,
      ): Promise<void> => {
        try {
          await effect();
        } catch {
          logger.debug(
            `${config.uiLogPrefix} Failed to ${action} after ${cleanupLabel} (non-fatal)`,
            {
              error: `${cleanupCodePrefix}_${action
                .toLowerCase()
                .replaceAll(/[^a-z0-9]+/g, '_')}_failed`,
            },
          );
        }
      };

      await runCleanupStep('deactivate durable delivery', () => {
        session.deactivateDurableMutationDelivery();
      });
      await runCleanupStep('dispose constructed runtime', async () => {
        await constructedRuntimeForConstructionCleanup?.resetOrDisposeRuntime();
        constructedRuntimeForConstructionCleanup = null;
      });
      await runCleanupStep('unsubscribe execution-run Activity', () => {
        unsubscribeExecutionRunActivity?.();
        unsubscribeExecutionRunActivity = null;
      });
      await runCleanupStep('dispose runtime Activity projection', () => {
        idleCompactionScheduler?.dispose();
        runtimeActivityProjection?.dispose();
        runtimeActivityProjection = null;
      });
      await runCleanupStep('unsubscribe pending delivery timing', () => {
        unsubscribePendingQueueDeliveryTimingForConstructionCleanup?.();
        unsubscribePendingQueueDeliveryTimingForConstructionCleanup = null;
        unsubscribeSessionLiveWorkForConstructionCleanup?.();
        unsubscribeSessionLiveWorkForConstructionCleanup = null;
      });
      await runCleanupStep('dispose session-state metadata observer', () => {
        sessionStateMetadataObserverForConstructionCleanup?.dispose();
        sessionStateMetadataObserverForConstructionCleanup = null;
      });
      await runCleanupStep('cancel reconnection', () => {
        reconnectionHandle?.cancel();
      });
      await runCleanupStep('stop MCP server', async () => {
        await mcpServerForConstructionCleanup?.stop();
        mcpServerForConstructionCleanup = null;
      });
      await runCleanupStep('clean up startup bootstrap', async () => {
        await startupBootstrapCleanup?.();
      });
      await runCleanupStep('close session', async () => {
        await session.close();
      });
    })();
    return constructionFailureCleanupPromise;
  };
  const terminalizeBeforeAgentAdmission = async (): Promise<boolean> => {
    if (!runtimeStopRequested) return false;
    modelTransitionRpc.settle(null);
    try {
      await publishStartupSkillNotices?.();
      await session.endSessionAndClose();
      await cleanupFailedConstruction(false);
      resolveRuntimeStop();
      return true;
    } catch (error) {
      rejectRuntimeStop(error);
      throw error;
    }
  };
  const establishClaimedSessionCustody = async (
    claimedSession: ApiSessionClient,
    publishDeferredMetadata?: () => Promise<void>,
  ): Promise<StartupSessionPublisherAuthorityClaimResult> => {
    // Deferred startup still holds a placeholder until this callback returns.
    // Register on the real claimed client before the Home can route work to it.
    currentControlRpcRegistrar!.registrar.registerHandler(
      SESSION_RPC_METHODS.SESSION_MODEL_TRANSITION,
      modelTransitionRpc.handler,
    );
    const publisherAuthority =
      await traceStartupAuthority('publisher_claim', claimedSession,
        () => claimedSession.claimCurrentSessionPublisherAuthorityForStartup(startupStop.signal));
    startupStop.signal.throwIfAborted();
    if (!claimedSession.hasCommittedLaunchSnapshot) {
      await traceStartupAuthority('required_snapshot', claimedSession,
        () => claimedSession.refreshSessionSnapshotFromServerRequired({ reason: 'startup-drain' }));
    }

    if (persistedTakeoverAdmission) {
      takeoverAdmissionPublisherPrecondition =
        publisherAuthority.status === 'claimed'
          ? await traceStartupAuthority('takeover_publisher_precondition', claimedSession,
            () => claimedSession.readCurrentPublisherPreconditionForStartup(startupStop.signal))
          : null;
      if (!takeoverAdmissionPublisherPrecondition) {
        throw Object.assign(
          new Error('Takeover admission requires exact current publisher authority'),
          {
            code: 'takeover_admission_publisher_authority_unavailable' as const,
            retryable: false as const,
          },
        );
      }
      const admitPersistedTakeoverBeforeRuntime =
        deps.admitPersistedTakeoverBeforeRuntimeFn
        ?? ((correlation: HostPrivatePersistedTakeoverAdmission & Readonly<{
          publisherPrecondition: SessionMetadataPublisherPreconditionV1;
        }>) =>
          admitPersistedTakeoverBeforeRuntimeViaDaemon({
            sessionId: claimedSession.sessionId,
            metadata: runtimeContextMetadataFallback(metadata, claimedSession),
            correlation,
          }));
      const takeoverCorrelation = {
        ...persistedTakeoverAdmission,
        publisherPrecondition: takeoverAdmissionPublisherPrecondition,
      };
      await traceStartupAuthority('takeover_admission', claimedSession,
        () => admitPersistedTakeoverBeforeRuntime(takeoverCorrelation));
      if (deferOwnerStartupMetadata) {
        // Admission can change the linked row through the daemon while the
        // runner still holds its earlier attach snapshot.
        await claimedSession.refreshSessionSnapshotFromServerRequired({ reason: 'startup-drain', afterCurrentRead: true });
        startupStop.signal.throwIfAborted();
        await publishDeferredMetadata?.();
      }
    }

    if (
      pendingAttachedProviderBindingMetadataUpdate
      && providerBindingMetadataUpdate !== undefined
      // A protected runner holds only the Session key; its daemon seals the binding it admitted at Open.
      && claimedSession.hasOwnerMetadataAuthority() && claimedSession.canWriteOwnerMetadata()
    ) {
      const binding = providerBindingMetadataUpdate;
      const updateBinding = (current: Metadata) =>
        applySessionProviderBindingMetadataV1(
          current,
          binding,
        ) as typeof current;
      if (publisherAuthority.status === 'claimed') {
        await traceStartupAuthority('provider_binding_publication', claimedSession,
          () => claimedSession.updateMetadataAsCurrentPublisher(updateBinding));
      } else {
        await traceStartupAuthority('provider_binding_publication', claimedSession,
          () => claimedSession.updateMetadata(updateBinding));
      }
      pendingAttachedProviderBindingMetadataUpdate = false;
    }

    // The next message of another person can then bring their Git name; until then Git refuses. The start doesn't wait.
    void traceStartupAuthority('git_identity_key_publication', claimedSession, () => claimedSession.publishGitIdentityKey())
      .catch(error => { logger.debug('[session] Git identity key publication failed', error); });

    if (publisherAuthority.status === 'unsupported') {
      modelTransitionOwnerCurrent = false;
    }
    if (!persistedTakeoverAdmission) {
      await traceStartupAuthority('durable_delivery_activation', claimedSession,
        () => claimedSession.activateDurableMutationDelivery());
    }
    return publisherAuthority;
  };

  const prepareClaimedSession = async (
    claimedSession: ApiSessionClient,
    publishDeferredMetadata?: () => Promise<void>,
  ): Promise<void> => {
    claimedSessionForAuthorityPreparation = claimedSession;
    const preparation = establishClaimedSessionCustody(claimedSession, publishDeferredMetadata);
    claimedSessionAuthorityPreparation = preparation;
    try {
      await preparation;
    } catch (error) {
      if (!startupStop.signal.aborted || error !== startupStop.signal.reason) throw error;
      // Keep the real client for semantic End and drop deferred work before it can drain.
      startupBootstrapCancel?.();
    }
  };

  try {
    if (deferredStartupStart) {
      await deferredStartupStart({ prepareSession: prepareClaimedSession, deferOwnerStartupMetadata });
      deferredStartupStart = null;
      const attachedSession = claimedSessionForAuthorityPreparation;
      if (!attachedSession) {
        throw new Error(
          'Deferred Session startup completed without transferring real Session custody',
        );
      }
      session = attachedSession;
      initialSessionId = session.sessionId;
      hostOwnsSessionConstructionCleanup = true;
    } else {
      await prepareClaimedSession(session, publishDeferredOwnerStartupMetadata);
    }
    if (await terminalizeBeforeAgentAdmission()) return;
    recordStartupPhase('session_custody');
  runtimeActivityProjection = createHostRuntimeActivityProjection({
    sessionId: session.sessionId,
    agentRuntimeApplicability: runtimeActivityApplicability,
    enqueueRegisteredSessionStateFieldMutation: (mutation) =>
      session.enqueueRegisteredSessionStateFieldMutation(mutation),
    onPublicationError: reportRuntimeActivityPublicationError,
  });
  executionRunsActivityBinding = runtimeActivityProjection.bindExecutionRuns();
  unsubscribeExecutionRunActivity = session.subscribeExecutionRunActivitySnapshots(observeExecutionRunActivity);
  const currentLifecycleSession = createCurrentSessionClient(() => session, currentControlRpcRegistrar.registrar);
  // A protected launch never holds its requester's Account snapshot; its daemon answers these reads.
  const readProtectedAdmittedFacts = () => protectedRequesterLaunch?.projection.sessionId === currentLifecycleSession.sessionId
    ? daemonTurnContributionsBridge?.readAdmittedFacts : undefined;
  // A start without a sign-in may have brought Skills too, and the daemon holds them.
  const readAdmittedSkillFacts = () => isSessionAccountWithheld() ? daemonTurnContributionsBridge?.readAdmittedFacts : readProtectedAdmittedFacts();
  const presentationHost = createCurrentSessionPresentationHost({
    session: currentLifecycleSession,
    signal: startupRegistrationLifetime.signal,
  });
  currentSessionPresentationHost = presentationHost;
  // Home, credentials and Account lifetime come from the admitted Session once.
  // Finite material reads may refresh their snapshot without selecting another Home or Account.
  const sessionOpenContext = {
    home: session.getServerBinding(),
    serverIdentityId: session.getServerIdentityId() ?? undefined,
    credentials: runtimeAuthority.accountCredentials,
    scopeKey: runtimeAuthority.accountCredentials
      ? runtimeOpts.accountSettingsContext?.scopeKey ?? resolveAccountSettingsScopeKey(runtimeAuthority.accountCredentials)
      : null,
    lifetimeToken: getActiveAccountSettingsSnapshotLifetimeToken(),
  };
  const scheduledWakeAccountId = readAccountIdFromToken(runtimeAuthority.sessionCredentials.token);
  let scheduledWakeOwner: { sessionId: string; wakes: ReturnType<typeof createScheduledSessionWakes> } | undefined;
  const readScheduledWakes = () => {
    if (!scheduledWakeAccountId) return undefined;
    const sessionId = currentLifecycleSession.sessionId;
    if (scheduledWakeOwner?.sessionId !== sessionId) {
      scheduledWakeOwner = { sessionId, wakes: createScheduledSessionWakes({
        homeDir: configuration.happyHomeDir, deviceKeyFile: configuration.deviceLocalSecretKeyFile,
        // Use the startup routing anchor, which is available before the socket reports Home features.
        home: sessionOpenContext.home.serverUrl,
        accountId: scheduledWakeAccountId, sessionId,
        connection: {
          readEpoch: () => currentLifecycleSession.getEphemeralStreamConnectionEpoch(),
          subscribe: (listener) => currentLifecycleSession.subscribeToSessionConnectionState((state) => {
            if (state.phase === 'online') listener();
          }),
        },
        onError: (cause) => logger.warn('[SESSION] Scheduled wake delivery unavailable', {
          sessionId, cause: typeof cause === 'string' ? cause : cause instanceof Error ? cause.name : 'unknown',
        }),
      }) };
    }
    return scheduledWakeOwner.wakes;
  };
  const sessionWakeControl: NonNullable<import('@happier-dev/protocol').ActionExecutorDeps['sessionWakeControl']> = async (input) => {
    const wakes = readScheduledWakes();
    if (!wakes || startupRegistrationLifetime.signal.aborted) return { ok: false, errorCode: 'not_authenticated' };
    return await wakes.control(input);
  };
  const isSessionOpenAccountCurrent = () => sessionOpenContext.scopeKey !== null
    && getActiveAccountSettingsSnapshot()?.scopeKey === sessionOpenContext.scopeKey
    && getActiveAccountSettingsSnapshotLifetimeToken() === sessionOpenContext.lifetimeToken;
  let referenceActionExecutor: ReturnType<typeof import('@/session/actions/createCliActionExecutorFromCredentials')['createCliActionExecutorFromCredentials']> | undefined;
  const readReferenceAction: StructuredInputCatalogReaders['readReferenceAction'] = async (actionId, input, signal) => {
    if (actionId === 'workflow.definition.get' && protectedRequesterLaunch?.projection.sessionId === currentLifecycleSession.sessionId) {
      return undefined;
    }
    if (protectedRequesterLaunch) return null;
    const credentials = sessionOpenContext.credentials;
    if (!credentials || !isSessionOpenAccountCurrent()) return null;
    signal?.throwIfAborted();
    if (!referenceActionExecutor) {
      const { createCliActionExecutorFromCredentials } = await import('@/session/actions/createCliActionExecutorFromCredentials');
      referenceActionExecutor ??= createCliActionExecutorFromCredentials({ credentials,
        serverId: sessionOpenContext.home.serverId, serverApiUrl: sessionOpenContext.home.serverUrl,
        readCredentials: async () => isSessionOpenAccountCurrent() ? credentials : null,
        ...(config.runtimeActionSettingsProvider ? { actionsSettingsProvider: config.runtimeActionSettingsProvider } : {}) });
    }
    if (!isSessionOpenAccountCurrent()) return null;
    const result = await referenceActionExecutor.execute(actionId, input, { surface: 'cli', authority: 'account_automation', actionCaller: { kind: 'host' }, signal });
    signal?.throwIfAborted();
    return isSessionOpenAccountCurrent() && result.ok ? result.result : null;
  };
  const readWidgetMentions: StructuredInputCatalogReaders['readWidgetMentions'] = protectedRequesterLaunch
    ? async (references, signal) => {
        const unavailable = (code: string) => unavailableWidgetMentions(references, code);
        if (protectedRequesterLaunch.projection.sessionId !== currentLifecycleSession.sessionId
          || !daemonTurnContributionsBridge?.readAdmittedFacts) return unavailable(REQUESTER_ADMITTED_FACTS_UNAVAILABLE);
        try {
          const facts = await daemonTurnContributionsBridge.readAdmittedFacts({ kind: 'widget_references', references: [...references] },
            signal ?? startupRegistrationLifetime.signal);
          return facts.kind === 'widget_references' ? facts.references : unavailable(REQUESTER_ADMITTED_FACTS_UNAVAILABLE);
        } catch (error) {
          signal?.throwIfAborted();
          // A label that can't be read never stops the person's message.
          return unavailable(error instanceof PluginError ? error.code : 'unavailable');
        }
      } : undefined;
  let capturedOpenAccountOperation: SavedSecretOperationContextV1 | undefined;
  const readSessionOpenAccountOperation = (): SavedSecretOperationContextV1 | undefined => {
    const snapshot = getActiveAccountSettingsSnapshot();
    if (!sessionOpenContext.credentials) return undefined;
    if (!snapshot || !isSessionOpenAccountCurrent()) {
      // Once this open admitted Account material, a later consumer cannot fall
      // back to ambient state and capture the replacement lifetime as its own.
      if (capturedOpenAccountOperation) throw Object.assign(new Error('context_source_unavailable'), {
        code: 'context_source_unavailable', reason: 'scope-retired',
        // Another Session of this host opened the same Account with a newer key: the message waits for the next host.
        ...(snapshot?.scopeKey === sessionOpenContext.scopeKey ? { status: 'preparation_pending' } : {}),
      });
      return undefined;
    }
    if (!capturedOpenAccountOperation) {
      capturedOpenAccountOperation = runWithServerHttpBaseUrl(sessionOpenContext.home.serverUrl, () =>
        createInvocationSavedSecretOperationContextV1({ credentials: sessionOpenContext.credentials!, snapshot,
          readSourceSnapshot: () => isSessionOpenAccountCurrent() ? getActiveAccountSettingsSnapshot() : null,
          serverHttpBaseUrl: sessionOpenContext.home.serverUrl, isCurrent: async () => isSessionOpenAccountCurrent() }));
    }
    return capturedOpenAccountOperation;
  };
  if (sessionOpenContext.credentials && config.pluginRuntimeRegistryLease) {
    const credentials = sessionOpenContext.credentials;
    const nativeCredentialRuntimeRegistry = config.pluginRuntimeRegistryLease.registry;
    sessionAccountRuntime = createRetainedAccountExecutionRuntime(() => {
      const operationContext = readSessionOpenAccountOperation();
      if (!operationContext) throw new Error('saved_secret_account_snapshot_unavailable');
      return {
        happyHomeDir: config.machineMetadata.happyHomeDir,
        nativeCredentialRuntimeRegistry,
        signal: startupRegistrationLifetime.signal,
        resolveServerFeaturesSnapshot: () => currentLifecycleSession.getServerFeaturesSnapshot(),
        accountExecution: { credentials, serverUrl: sessionOpenContext.home.serverUrl,
          serverId: sessionOpenContext.home.serverId, serverIdentityId: sessionOpenContext.serverIdentityId, machineId,
          savedSecretOperationContext: operationContext,
          isCurrent: () => !startupRegistrationLifetime.signal.aborted && isSessionOpenAccountCurrent(),
          isCredentialCurrent: operationContext.isCurrent },
      };
    });
  }
  const sessionPluginRuntimeRegistryLease = config.pluginRuntimeRegistryLease && sessionAccountRuntime
    ? { ...config.pluginRuntimeRegistryLease, accountRuntime: sessionAccountRuntime }
    : config.pluginRuntimeRegistryLease;
  // Daemon launches already captured this policy in their admitted environment.
  // Manual/deferred launches read it only after the real Session supplies its Home.
  if (runtimeOpts.startedBy !== 'daemon' && runtimeAuthority.scope === 'account') {
    const initialPolicySession = session;
    const policy = await readMachineResourcesPolicySnapshot({
      machineId,
      readMachine: async () => runWithServerHttpBaseUrl(sessionOpenContext.home.serverUrl,
        async () => (await ApiClient.create(runtimeAuthority.accountCredentials)).getMachine(machineId)),
      isCurrent: () => session === initialPolicySession,
    });
    Object.assign(sessionEnvironment, buildToolIdleTimeoutEnvironmentOverlay({
      environment: buildScopedProcessEnv({
        baseEnv: sessionEnvironment,
        explicitEnv: runtimeOpts.environmentVariables,
        unsetEnvKeys: runtimeOpts.unsetEnvironmentVariables,
      }),
      policy,
      unsetEnvKeys: runtimeOpts.unsetEnvironmentVariables,
    }));
  }
  if (pendingSessionInitializedHook) {
    await config.lifecycleHooks?.onSessionInitialized?.({
      session,
      opts: runtimeOpts,
      metadata: runtimeContextMetadataFallback(metadata, session),
      attachedToExistingSession: pendingSessionInitializedHook.attachedToExistingSession,
      machineId,
      signal: startupRegistrationLifetime.signal,
    });
    pendingSessionInitializedHook = null;
  }
  const accountCredentials = runtimeAuthority.accountCredentials;
  const workflowAccountId = accountCredentials ? readAccountIdFromToken(accountCredentials.token) : null;
  let currentWorkflowInput: Readonly<{ sessionId: string; port: HostContextOnlyInputPort }> | undefined;
  const readWorkflowDispatchFact = async (localInputId: string, signal: AbortSignal) => {
    const originSessionId = currentLifecycleSession.sessionId;
    const lookup = await findTranscriptEncryptedMessageByLocalIdV2({
      token: runtimeAuthority.sessionCredentials.token, serverUrl: resolveServerHttpBaseUrl(),
      sessionId: originSessionId, localId: localInputId, signal,
    });
    if (currentLifecycleSession.sessionId !== originSessionId) throw new Error('workflow_origin_session_changed');
    if (lookup.type === 'not_found') return 'not_dispatched' as const;
    if (lookup.type !== 'found') throw lookup.error;
    const crypto = session.getStoredContentEncryptionContext();
    const content = openSessionMessageContent({ ...(crypto.mode === 'plain'
      ? { mode: 'plain' as const, ctx: null } : crypto), content: lookup.message.content });
    if (!isSessionContextOnlyHostInput(content)) throw new Error('workflow_origin_input_commitment_invalid');
    return 'dispatched' as const;
  };
  const readWorkflowInputPort = (): HostContextOnlyInputPort | undefined => {
    if (config.hostContextOnlyInput) return config.hostContextOnlyInput;
    const originSessionId = currentLifecycleSession.sessionId;
    const protectedOrigin = protectedRequesterLaunch?.projection.sessionId === originSessionId;
    if (!protectedOrigin && (!accountCredentials || !workflowAccountId)) return undefined;
    if (currentWorkflowInput?.sessionId !== originSessionId) {
      const deliverWorkflowOrigin = async (demand: import('@/agent/runtime/session/process/workflowOriginDaemonProtocol').WorkflowOriginDaemonDemand,
        signal: AbortSignal) => {
        if (currentLifecycleSession.sessionId !== originSessionId || !daemonTurnContributionsBridge?.deliverWorkflowOrigin) {
          throw new Error('workflow_origin_delivery_unavailable');
        }
        return await daemonTurnContributionsBridge.deliverWorkflowOrigin(demand, signal);
      };
      const admittedOwner: WorkflowOriginDeliveryReader = {
        async readPage(cursor, signal) {
          const page = await deliverWorkflowOrigin({ kind: 'page', ...(cursor === undefined ? {} : { cursor }) }, signal);
          if (page.kind !== 'page') throw new Error('workflow_origin_delivery_unavailable');
          const workers = page.workers.map(worker => {
            if (worker.update.workerKind !== 'workflow_run') throw new Error('workflow_origin_delivery_unavailable');
            return { ...worker, update: worker.update };
          });
          return { ...page, workers };
        },
        async isStepDeliverable(localInputId, offer, signal) {
          const result = await deliverWorkflowOrigin({ kind: 'step_current', localInputId, offer }, signal);
          return result.kind === 'step_current' && result.current;
        },
        async reportStepWithdrawn(localInputId, offer, signal) {
          await deliverWorkflowOrigin({ kind: 'step_withdrawn', localInputId, offer }, signal);
        },
        async isWorkerCurrent(worker, signal) {
          const result = await deliverWorkflowOrigin({ kind: 'worker_current', worker }, signal);
          return result.kind === 'worker_current' && result.current;
        },
      };
      const token = protectedOrigin ? runtimeAuthority.sessionCredentials.token : accountCredentials?.token;
      if (!token) return undefined;
      const owner = protectedOrigin ? { admittedOwner } : accountCredentials && workflowAccountId ? {
        accountId: workflowAccountId, originSessionId, machineId,
        resolveEncryption: async (signal: AbortSignal) => await resolveAutomationWorkerAccountEncryption({
          token, credentials: accountCredentials, signal,
        }),
      } : null;
      if (!owner) return undefined;
      currentWorkflowInput = { sessionId: originSessionId, port: createWorkflowOriginContextInputPort({
        ...owner,
        storage: createWorkflowRunStorageClient({ token, machineId }),
        readOriginBinding: () => readSessionWorkflowOriginBinding({ token, sessionId: originSessionId }),
        readDispatchFact: async (localInputId, signal) => {
          if (currentLifecycleSession.sessionId !== originSessionId) throw new Error('workflow_origin_session_changed');
          return await readWorkflowDispatchFact(localInputId, signal);
        },
        onDispatchedInput: (input) => workflowStepWithdrawal.observeWorkflowStepDispatched(input),
        onError: () => logger.warnLocalFile(`${config.uiLogPrefix} Workflow origin context unavailable`, { originSessionId }),
        deliveryWake: sessionFollowWake.workflowOrigin,
      }) };
    }
    return currentWorkflowInput.port;
  };
  // Canonical production Follow consumer: exactly one reconciler per host Session runtime,
  // bound to the destination-owned lifecycle proxy (so swaps/reconnects keep one owner and
  // never duplicate accepted context) and the canonical source-content hydrator. The server
  // remains the feature/authorization gate: when `sessions.following` is off or the edge is
  // revoked, observe returns empty/unsupported and this resolves to no optional context.
  // The production wrapper resolves capacity from the current provider usage/model pair at
  // final composition, falling back only to the measured owner-local V1 allowance when those
  // facts are unavailable.
  // Restricted runtimes inject only their process-local prepared source DEKs into this
  // same hydrator; they do not construct another Follow reconciler or source reader.
  const followSource = {
    session: currentLifecycleSession,
    credentials: runtimeOpts.credentials,
    sourceMaterialResolver: config.sessionFollowSourceMaterialResolver,
  };
  let discussionIntake: ReturnType<typeof createDiscussionFollowInputIntake> | undefined;
  let hydrateFollowSource = deps.createSessionFollowSourceHydratorFn?.(followSource);
  const defaultSessionFollowContextReconciler = createSessionFollowContextReconciler({
    session: currentLifecycleSession,
    intakeDiscussionObservation: async (request) => {
      if (!discussionIntake) {
        const { createDiscussionFollowInputIntake } = await import('@/agent/runtime/session/follow/discussionFollowInput');
        if (request.signal.aborted) return false;
        discussionIntake ??= createDiscussionFollowInputIntake(followSource);
      }
      return discussionIntake(request);
    },
    hydrateObservation: async (request) => {
      if (!hydrateFollowSource) {
        const { createSessionFollowSourceHydrator } = await import('@/agent/runtime/session/follow/sessionFollowSourceHydrator');
        request.signal.throwIfAborted();
        hydrateFollowSource ??= createSessionFollowSourceHydrator(followSource);
      }
      return hydrateFollowSource(request);
    },
    sourceMaterialController: config.sessionFollowSourceMaterialResolver,
  });
  let liveWorkSessionId: string | undefined;
  let prepareLiveWorkPrompt = createLiveWorkPrompt();
  const effectivePrepareHostContext = async ({ signal, requiredPrompt, contextOnlyWorkerUpdate, contextOnlyWorkerLocalId, followDeliveries, deliveryIntent = 'natural', includeExecutionRunWorkerUpdates = true }: Readonly<{
    signal: AbortSignal;
    requiredPrompt: string;
    contextOnlyWorkerUpdate?: WorkerUpdateV1;
    contextOnlyWorkerLocalId?: string;
    followDeliveries?: PermissionModeQueuedPrompt['followDeliveries'];
    deliveryIntent?: 'natural' | 'wake';
    includeExecutionRunWorkerUpdates?: boolean;
  }>): Promise<HostPreparedContext | null> => {
    const activeModelId = modelTransitionCoordinator?.readActiveTarget().selection.modelId ?? null;
    const allowance = resolveSessionFollowContextUtf8AllowanceV1({
      requiredPrompt,
      activeModelId,
      contextUsage: latestSessionContextUsage,
    });
    if (followDeliveries?.length) logger.debug('[Session Follow] Context allowance resolved', {
      basis: allowance.basis, maxUtf8Bytes: allowance.maxUtf8Bytes, activeModelId,
      contextUsageModelId: latestSessionContextUsage?.modelId ?? null,
      contextUsageSource: latestSessionContextUsage?.source ?? null,
      windowTokens: latestSessionContextUsage?.windowTokens ?? null,
      usedTokens: latestSessionContextUsage?.usedTokens ?? null,
      requiredPromptUtf8Bytes: measureSessionFollowUtf8Bytes(requiredPrompt),
      inputLocalIds: followDeliveries.map(delivery => delivery.localInputId),
    });
    const fittedWake = contextOnlyWorkerUpdate
      ? fitWorkerUpdateWithinHostContextAllowance(contextOnlyWorkerUpdate, allowance.maxUtf8Bytes)
      : undefined;
    if (fittedWake === null) return {
      updates: [], contextOnlyWorkerUpdate: null, contextOnlyWorkerDisposition: 'deferred', acknowledgeAccepted: () => undefined,
    };
    let remainingBytes = Math.max(0, allowance.maxUtf8Bytes - (fittedWake
      ? measureSessionFollowUtf8Bytes(renderWorkerUpdatePromptBlockV1(fittedWake)) + 2
      : 0));
    const [executionRunWorkerUpdates, workflowWorkerUpdates] = await Promise.all([
      includeExecutionRunWorkerUpdates ? currentLifecycleSession.prepareExecutionRunWorkerUpdates?.({ signal }) ?? [] : [],
      readWorkflowInputPort()?.prepareWorkerUpdates?.({ signal, maxUtf8Bytes: remainingBytes }) ?? [],
    ]);
    const workerCandidates = [
      ...executionRunWorkerUpdates,
      ...workflowWorkerUpdates,
    ];
    const workerItems = workerCandidates.flatMap((candidate) => {
      if (candidate.localId === contextOnlyWorkerLocalId) return [];
      const update = fitWorkerUpdateWithinHostContextAllowance(candidate.update, Math.max(0, remainingBytes - 2));
      if (!update) return [];
      remainingBytes -= measureSessionFollowUtf8Bytes(renderWorkerUpdatePromptBlockV1(update)) + 2;
      return [{ ...candidate, update }];
    });
    const preparedExecutionRunReports = followDeliveries?.length && workerItems.length
      ? new Map(workerItems.flatMap(({ localId, update }) => update.workerKind === 'execution_run' ? [[localId, update] as const] : []))
      : undefined;
    const follow = await defaultSessionFollowContextReconciler({
      signal,
      maxFollowContextUtf8Bytes: remainingBytes,
      deliveryIntent: contextOnlyWorkerUpdate ? 'wake' : deliveryIntent,
      ...(followDeliveries?.length ? { followDeliveries } : {}),
      ...(preparedExecutionRunReports?.size ? { preparedExecutionRunReports } : {}),
    });
    let acceptedLiveWork: (() => void) | undefined;
    const followEvents = follow?.workerUpdateEvents ?? [];
    const followReportIds = followEvents.length && executionRunWorkerUpdates.length
      ? new Set(followEvents.flatMap(event => event.followInputLocalId && event.update.workerKind === 'execution_run' ? [event.localId] : []))
      : undefined;
    const independentWorkerItems = followReportIds?.size
      ? workerItems.filter(item => !followReportIds.has(item.localId)) : workerItems;
    // The compact Follow outcome can fit even when its matching parent report does not.
    // Retire that report on the same provider acceptance without adding its body to the prompt.
    const acceptedWorkerItems = followReportIds?.size
      ? [...workerItems, ...executionRunWorkerUpdates.filter(({ localId }) => localId !== contextOnlyWorkerLocalId
        && followReportIds.has(localId) && !preparedExecutionRunReports?.has(localId))]
      : workerItems;
    const workerUpdateEvents = [...independentWorkerItems.map(({ localId, update }) => ({ localId, update })), ...followEvents];
    return {
      updates: follow?.updates ?? [],
      ...(follow?.representedFollowLocalInputIds ? { representedFollowLocalInputIds: follow.representedFollowLocalInputIds } : {}),
      ...(follow?.withdrawnFollowLocalInputIds ? { withdrawnFollowLocalInputIds: follow.withdrawnFollowLocalInputIds } : {}),
      workerUpdates: [...independentWorkerItems.map((item) => item.update), ...(follow?.workerUpdates ?? [])],
      workerUpdateEvents,
      commitWorkerUpdateEvents: () => commitWorkerUpdateEvents(workerUpdateEvents),
      ...(follow?.wakeEventLocalId ? { wakeEventLocalId: follow.wakeEventLocalId } : {}),
      ...(follow?.onlyOwnSources ? { onlyOwnSources: true as const } : {}),
      ...(follow?.setByAnotherPerson ? { setByAnotherPerson: true as const } : {}),
      ...(fittedWake ? { contextOnlyWorkerUpdate: fittedWake } : {}),
      prepareLiveWorkPrompt: (readUsedOptionalUtf8Bytes) => {
        if (liveWorkSessionId !== currentLifecycleSession.sessionId) {
          liveWorkSessionId = currentLifecycleSession.sessionId;
          prepareLiveWorkPrompt = createLiveWorkPrompt();
        }
        const snapshot = runtimeActivityProjection?.readSnapshot();
        const requests = currentLifecycleSession.getAgentStateRequestStore?.()?.listOutstandingRequests() ?? [];
        const work = readSessionWorkStateV1FromMetadata(currentLifecycleSession.getMetadataSnapshot());
        const prepared = prepareLiveWorkPrompt(snapshot, () => allowance.maxUtf8Bytes - readUsedOptionalUtf8Bytes() - 2, {
          questionCount: requests.filter(isAgentStructuredQuestionRequest).length,
          activeItemCount: work?.items.filter(item => item.status === 'active').length ?? 0,
        });
        acceptedLiveWork = prepared?.acknowledgeAccepted;
        return prepared?.text;
      },
      recheckAdmission: async (recheckSignal) => {
        if (follow && !await follow.recheckAdmission(recheckSignal)) return false;
        for (const item of acceptedWorkerItems) if (!await item.recheckAdmission(recheckSignal)) return false;
        return !recheckSignal.aborted;
      },
      acknowledgeAccepted: (input, pendingSettlement) => {
        acceptedLiveWork?.();
        follow?.acknowledgeAccepted(input, pendingSettlement);
        for (const item of acceptedWorkerItems) item.acknowledgeAccepted();
      },
    };
  };
  let modelTransitionMetadataSession: Pick<
    ApiSessionClient,
    | 'canWriteOwnerMetadata'
    | 'hasOwnerMetadataAuthority'
    | 'checkCurrentPublisherAuthority'
    | 'getMetadataSnapshot'
    | 'updateMetadataAsCurrentPublisher'
  > = currentLifecycleSession;
  const checkCurrentModelPublisherAuthority = async (): Promise<boolean> => {
    if (!modelTransitionOwnerCurrent) return false;
    // Only a clear no is final. A check without an answer fails this attempt; the next one asks again.
    const current = await modelTransitionMetadataSession.checkCurrentPublisherAuthority();
    if (!current) modelTransitionOwnerCurrent = false;
    return current;
  };
  const runWithCurrentModelPublisherPermit = async <T>(
    localEffect: () => Promise<T>,
  ): Promise<
    | Readonly<{ status: 'completed'; value: T }>
    | Readonly<{ status: 'blocked' }>
  > => {
    if (!await checkCurrentModelPublisherAuthority()) {
      return { status: 'blocked' };
    }
    return {
      status: 'completed',
      // Consume the exact-current check with this immediate local invocation.
      value: await localEffect(),
    };
  };
  const activityPushSender = api.push();
  const roleAccountScopeKey = sessionOpenContext.scopeKey;
  const roleAccountLifetimeToken = sessionOpenContext.lifetimeToken;
  const readRoleAccountSnapshot = () => {
    if (runtimeAuthority.scope !== 'account') return null;
    return readSessionOpenAccountOperation()?.readSnapshot() ?? null;
  };
  const readRoleSources = createRoleSourceReader(protectedRequesterLaunch?.projection.sessionId === currentLifecycleSession.sessionId
    ? { readAdmittedAccountSources: async (signal, options) => {
        const facts = await readProtectedAdmittedFacts()?.({
          kind: 'role_sources', ...(options?.roleIds ? { roleIds: [...options.roleIds] } : {}),
        }, signal);
        if (facts?.kind !== 'role_sources') throw new PluginError({
          code: REQUESTER_ADMITTED_FACTS_UNAVAILABLE, message: 'Requester Session Role sources are unavailable',
        });
        return facts.inventory;
      } }
    : runtimeAuthority.scope === 'account' && runtimeAuthority.accountCredentials
    ? { artifactStore: runWithServerHttpBaseUrl(sessionOpenContext.home.serverUrl,
          () => createCredentialedAccountArtifactStore(runtimeAuthority.accountCredentials!)),
        accountId: readAccountIdFromToken(runtimeAuthority.accountCredentials.token) ?? undefined,
        readRawAccountSettings: async () => {
          const current = readRoleAccountSnapshot();
          if (!current?.rawSettings || current.source === 'none') {
            throw Object.assign(new Error('role_overrides_unavailable'), {
              code: 'role_overrides_unavailable', reason: 'source-unavailable', contextSource: 'account_lifetime',
            });
          }
          return current.rawSettings;
        }, }
    : {});
  // The last overrides this protected launch's daemon answered for its own requester.
  const admittedRoleOverrides = protectedRequesterLaunch && daemonTurnContributionsBridge?.readAdmittedFacts
    ? createAdmittedRoleOverridesSource(daemonTurnContributionsBridge.readAdmittedFacts, protectedRequesterLaunch.projection.accountId)
    : undefined;
  const sessionRoleContext = createSessionRoleContext({
    readOperationContext: readSessionOpenAccountOperation,
    readMetadata: () => currentLifecycleSession.getMetadataSnapshot?.() ?? runtimeMetadata,
    readRetainedSessionCrewRowsAsRuns: () =>
      protectedRequesterLaunch?.projection.sessionId === currentLifecycleSession.sessionId
        ? protectedRequesterLaunch.projection.settingsWithheld : undefined,
    readRoleSources,
    readAccountRoleOverrides: () => {
      if (runtimeAuthority.scope !== 'account') return { status: 'ready', overrides: {} };
      if (admittedRoleOverrides && readProtectedAdmittedFacts()) return admittedRoleOverrides.read();
      const snapshot = readRoleAccountSnapshot();
      return snapshot ? readAccountRoleOverridesFromSnapshot(snapshot)
        : { status: 'unavailable', reason: 'source-unavailable' };
    },
    prepareAccountRoleOverrides: async (signal) => {
      if (runtimeAuthority.scope === 'account' && admittedRoleOverrides && readProtectedAdmittedFacts()) {
        await admittedRoleOverrides.prepare(signal);
        return;
      }
      if (runtimeAuthority.scope === 'account' && roleAccountScopeKey && runtimeAuthority.accountCredentials) {
        await runWithServerHttpBaseUrl(sessionOpenContext.home.serverUrl, () =>
          prepareActiveAccountRoleOverrides({ credentials: runtimeAuthority.accountCredentials!,
            scopeKey: roleAccountScopeKey, lifetimeToken: roleAccountLifetimeToken,
            operationContext: readSessionOpenAccountOperation(), signal }));
      }
    },
    readDefaultEngine: () => ({ agentTargetKey: modelTargetKey }),
    readAppliedChildSelection: options => readAppliedChildSelection(options),
    readAgentCatalogSnapshot: () => config.pluginRuntimeRegistryLease?.registry.contributes ?? readAgentCatalogSnapshot(),
    readOrganization: (signal) => session.readRolePromptOrganization(signal),
  });
  const prepareWorkspaceWritesPolicy = createWorkspaceWritesPolicyPreparation({
    update: async (workspaceWrites) => await runtimeForInFlightSteer?.updateSessionRuntimeConfig({ workspaceWrites }),
  });
  const resolveSessionRolePromptContext = (signal?: AbortSignal) => sessionRoleContext.resolvePromptContext(signal);
  const prepareSessionRolePromptPolicy = async () => {
    await sessionRoleContext.prepare();
    const workspaceWrites = sessionRoleContext.readWorkspaceWrites();
    if (runtimeForInFlightSteer) {
      const prepared = await prepareWorkspaceWritesPolicy(workspaceWrites);
      if (!prepared.ok) throw Object.assign(new Error(prepared.errorCode), {
        code: prepared.errorCode,
        diagnostic: prepared.diagnostic,
      });
    }
  };
  let resolveFreshSessionSystemPrompt: SessionPromptPlanResolver | null = null;
  permissionHandler = createProviderEnforcedPermissionHandlerFn({
    session,
    requestCoverage: permissionAgent?.richDefinition?.definition.requestCoverage,
    logPrefix: config.uiLogPrefix,
    pushSender: activityPushSender,
    getAccountSettings: () => runtimeOpts.accountSettingsContext?.settings ?? null,
    getCodingPromptBehavior: () => resolveFreshSessionSystemPrompt?.readCodingPromptBehavior?.() ?? null,
    getWorkspaceWrites: sessionRoleContext.readWorkspaceWrites,
    getMcpToolContext: () => readMcpToolContext(),
    getAccountSettingsSecretsReadKeys: () => runtimeOpts.accountSettingsContext?.settingsSecretsReadKeys ?? [],
    onAbortRequested: () => abortRequestedCallback?.(),
    toolTrace: () => toolNormalizationSource,
    ...(config.isMediatorPluginCurrent
      ? { isMediatorPluginCurrent: config.isMediatorPluginCurrent }
      : {}),
    ...(config.isMediatorContributionCurrent
      ? { isMediatorContributionCurrent: config.isMediatorContributionCurrent }
      : {}),
  });
  const { registerProviderAcceptedEffect, observeProviderInputOutcome, clearAcceptedEffects } = createSessionProviderInputOutcomeBinding({
    getTarget: () => session,
  });
  let inputConsumer: SessionProviderInputConsumer<PermissionModeQueuedPromptMode, PermissionModeQueuedPrompt> | null = null;
  const inFlightSteerController: InFlightSteerController = {
    readActivePermissionMode: () => permissionHandler.getPermissionMode(),
    readActiveModelSelection: () =>
      modelTransitionCoordinator?.readEffectiveModelSelection() ?? null,
    isActivePromptModelSelection: selection =>
      modelTransitionCoordinator?.isActivePromptModelSelection(selection) === true,
    readArmedModelSelection: () => modelTransitionCoordinator?.readArmedSelection() ?? null,
    supportsInFlightSteer: () => runtimeForInFlightSteer?.supportsInFlightSteer?.() === true,
    isProviderNativeCommand: (prompt) => runtimeForInFlightSteer?.isProviderNativeCommand?.(prompt) === true,
    isLocallyAnsweredCommand: (prompt) =>
      describeProviderAccountSlashCommand(config.agentMessageType, prompt, config.providerName) !== null,
    isTurnInFlight: () => runtimeForInFlightSteer?.isTurnInFlight?.() === true,
    canSteerPrompt: message => (
      runtimeForInFlightSteer?.canSteerPrompt?.(message)
      ?? runtimeForInFlightSteer?.isTurnInFlight?.()
      ?? false
    ) === true,
    isProviderInputAdmitted: () => inputConsumer?.readProviderInputAdmission().kind === 'admitted',
    runProviderInputDispatch: async (dispatchOpts) => {
      const consumer = inputConsumer;
      if (!consumer) {
        return { status: 'cancelled' };
      }
      return await consumer.runProviderInputDispatch(dispatchOpts);
    },
    registerProviderAcceptedEffect,
    // Child completion context waits for idle intake even when authored input steers this turn.
    prepareHostContext: input => effectivePrepareHostContext({ ...input, includeExecutionRunWorkerUpdates: false }),
    readStructuredInputDispatchServices: () => {
      const targetSession = currentLifecycleSession;
      return {
        sessionId: targetSession.sessionId,
        uploadWorkspace,
        materializeDiscussionAttachmentsForDispatch: input => targetSession.materializeDiscussionAttachmentsForDispatch(input),
        reconcileSessionInputForProviderDispatch: input => targetSession.reconcileSessionInputForProviderDispatch(input),
        retainPromptComposition: async composition => {
          await targetSession.enqueueSessionEventCommitted({ type: 'prompt-composition', composition });
        },
        catalogs: {
          readReferenceAction,
          readWidgetMentions,
          ...(runtimeForInFlightSteer?.listSkills ? { listSkills: () => runtimeForInFlightSteer!.listSkills!() } : {}),
          ...(runtimeForInFlightSteer?.listVendorPlugins ? { listVendorPlugins: () => runtimeForInFlightSteer!.listVendorPlugins!() } : {}),
        },
        ...(daemonTurnContributionsBridge ? {
          resolveComposerReference: async (input) => await daemonTurnContributionsBridge.resolveComposerReference({
            sessionId: currentLifecycleSession.sessionId,
            ...input,
          }),
          resolveComposerAttachmentForDispatch: async (input) => await daemonTurnContributionsBridge.resolveComposerAttachment(input),
        } : {}),
      };
    },
    steerText: async (text, options) => {
      const runtime = runtimeForInFlightSteer;
      if (!runtime?.steerPrompt) {
        throw new Error('in-flight steer is not available');
      }
      currentLifecycleSession.markPendingProviderInputDispatched([
        ...(options?.localIds ?? []), ...(options?.localId ? [options.localId] : []),
      ]);
      if (options === undefined) {
        await runtime.steerPrompt(text);
        return;
      }
      const promptMeta = options;
      await runtime.steerPrompt(text, promptMeta);
    },
    rejectPromptBeforeProvider: (info) => {
      if (info.failure) {
        for (const localInputId of info.localIds ?? []) {
          observeProviderInputOutcome({
            type: 'input-rejected',
            localInputId,
            userMessageSeq: info.userMessageSeq,
            ...(info.userMessageSeqs ? { userMessageSeqs: info.userMessageSeqs } : {}),
            diagnostic: { code: info.failure.code, severity: 'error' },
            retryable: info.failure.retryable,
          });
        }
        return;
      }
      observeProviderInputOutcome({ type: 'rejected_before_write', ...info });
    },
    reportPromptEffectMayHaveOccurred: (info) => {
      observeProviderInputOutcome({
        type: 'possible_write',
        reason: 'provider_steer_outcome_unknown',
        ...info,
      });
    },
    interruptActiveTurn: async (replacementInputIds) => {
      if (runtimeForInFlightSteer?.canInterruptForPendingInput?.() === false) {
        return { status: 'deferred_until_turn_end' };
      }
      const interrupt = abortRequestedCallback;
      if (!interrupt) {
        return { status: 'unsupported', reason: 'runtime_without_interrupt' };
      }
      await interrupt(replacementInputIds);
      return { status: 'interrupted' };
    },
    onPromptQueuedDuringTurn: () => {
      runtimeForInFlightSteer?.notifyPromptQueuedDuringTurn?.();
    },
    // Lane Q: a mode-changing message may steer only when the active runtime can own the delta
    // mid-turn. The runtime can swap, so the capability resolves at call time; a runtime without
    // the hook reports `unsupported`, after which ambient input queues and exact claimed steer
    // input is rejected.
    applyConfigDeltaInFlight: async (delta) => {
      const apply = runtimeForInFlightSteer?.applyConfigDeltaInFlight;
      if (typeof apply !== 'function') {
        return { status: 'unsupported', reason: 'runtime_without_in_flight_config_capability' };
      }
      const outcome = await apply(delta);
      if (outcome.status === 'applied') {
        const mode = parseAgentPermissionIntentV1Alias(delta.permissionMode);
        if (mode) permissionHandler.setPermissionMode(mode);
      }
      return outcome;
    },
  };

  const permissionModeState = createPermissionModeQueueStateFn({
    session,
    readManualCompactionAvailable: () => typeof runtimeForInFlightSteer?.compactContext === 'function',
    agentTargetKey: modelTargetKey,
    initialPermissionMode,
    inFlightSteer: inFlightSteerController,
    resolvePermissionModeQueueKey: config.resolvePermissionModeQueueKey,
  });
  permissionHandler.setPermissionMode(permissionModeState.getCurrentPermissionMode() ?? initialPermissionMode);
  rebindPermissionModeQueueSession = permissionModeState.rebindSession;
  if (pendingPermissionModeQueueSessionSwap) {
    rebindPermissionModeQueueSession(pendingPermissionModeQueueSessionSwap);
    pendingPermissionModeQueueSessionSwap = null;
  }

  const {
    resolvedMetadata: runtimeMetadata,
    runtimeDirectory,
    sessionMetadataSnapshot: runtimeSessionMetadataSnapshot,
  } = resolveAttachedRunRuntimeContext({
    session,
    metadata,
    resolveRuntimeDirectory: config.resolveRuntimeDirectory,
    fallbackDirectory: runtimeOpts.directory,
    preferStartupMetadata: pendingAttachedProviderBindingMetadataUpdate,
  });
  // Claude file tools can run from a shell cwd that differs from its opened Session workspace.
  const uploadWorkspace = areSameAgentRoutingIdentity(policyAgentId, 'claude') ? runtimeDirectory : undefined;
  if (runtimeDirectory) bindHostedSessionWorkingDirectory(runtimeDirectory);
  // A placed Session's checkpoints, review fingerprints and media act on its target, not this Machine's path.
  bindPlacedSessionWorkspaceSource();
  let rollbackCode: SessionRollbackRuntimeFacet['checkpointCodeRollback'];
  const checkpointCodeRollback: NonNullable<SessionRollbackRuntimeFacet['checkpointCodeRollback']> = async (request) => {
    if (!rollbackCode) {
      const { createRepositoryCheckpointCodeRollback } = await import('@/agent/runtime/checkpoints/repositoryCheckpointPromptLifecycle');
      rollbackCode ??= createRepositoryCheckpointCodeRollback({
        session: currentLifecycleSession,
        runtimeDirectory,
        scmCommandRunner: input => runtimeForSessionRollback?.runScmCommand?.(input)
          ?? Promise.resolve({ success: false, stdout: '', stderr: 'scm_exec_unavailable', exitCode: -1 }),
      });
    }
    return rollbackCode(request);
  };
  registerSessionRollbackRpcHandler(
    currentControlRpcRegistrar.registrar,
    () => ({
      ...resolveSessionRollbackRuntimeFacet(runtimeForSessionRollback),
      runtimeBound: runtimeForSessionRollback !== null,
      checkpointCodeRollback,
    }),
  );
  const transcriptSession = createCurrentSessionTranscriptPort(() => session);
  const { messageQueue } = permissionModeState;
  const readPendingQueueDeliveryTiming = () => {
    const protectedSettings = currentLifecycleSession.getProtectedSessionSettings?.();
    if (protectedSettings !== undefined) return protectedSettings?.sessionPendingQueueDeliveryTiming ?? 'after_runtime_idle';
    return resolveSessionPendingQueueDeliveryTiming(runtimeAuthority.scope === 'session' ? null
      : runtimeOpts.accountSettingsContext?.sessionHostLaunchOnly ? runtimeOpts.accountSettingsContext.settings
        : getActiveAccountSettingsSnapshot()?.settings ?? runtimeOpts.accountSettingsContext?.settings ?? null);
  };
  const pendingQueueDeliveryTiming = readPendingQueueDeliveryTiming();
  let observedSessionFollowWakeGeneration = sessionFollowWake.readGeneration() - 1;
  const workflowStepWithdrawal = createWorkflowStepWithdrawal({
    reportWithdrawn: async (input) => { await readWorkflowInputPort()?.reportWorkflowStepWithdrawn(input); },
  });
  workerUpdatePublication = createHostWorkerUpdatePublication({ getSession: () => session, agentId: config.agentMessageType });
  workerUpdatePublication.bind(session);
  const { commitHostEvent: commitContextOnlyHostEvent, commitContextOnlyWorkerEvents, commitWorkerUpdateEvents } = workerUpdatePublication;
  inputConsumer = createSessionProviderInputConsumer({
    messageQueue,
    session: createSessionProviderInputConsumerSessionAdapter(currentLifecycleSession, {
      readNativeRuntimeActivitySnapshot: () => runtimeActivityProjection?.readAgentRuntimeSnapshot()
        ?? { state: 'unknown', activeCount: 0 },
    }),
    reconcileWhenEmpty: 'skip',
    pendingQueueDeliveryTiming,
    resolvePendingQueueDeliveryTiming: readPendingQueueDeliveryTiming,
    refreshBeforeQueuedBatch: false,
    waitForContextOnlyInputChange: async (signal) => {
      const controller = new AbortController();
      const abort = () => controller.abort(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
      if (signal.aborted) abort();
      try {
        const scheduledWakes = startupInputRefusal ? undefined : readScheduledWakes();
        return await Promise.race([
          ...(scheduledWakes ? [scheduledWakes.waitForDue(controller.signal)] : []),
          // Retain a change between passes until taken; a refused host has no context to take.
          sessionFollowWake.waitForChange(startupInputRefusal
            ? sessionFollowWake.readGeneration() : observedSessionFollowWakeGeneration, controller.signal),
          ...(!startupInputRefusal && currentLifecycleSession.waitForExecutionRunWorkerUpdateChange
            ? [currentLifecycleSession.waitForExecutionRunWorkerUpdateChange(controller.signal)] : []),
          ...(!startupInputRefusal && readWorkflowInputPort() ? [readWorkflowInputPort()!.waitForChange(controller.signal)] : []),
        ]);
      } finally {
        controller.abort();
        signal.removeEventListener('abort', abort);
      }
    },
    takeContextOnlyInput: async (signal) => {
      if (startupInputRefusal) return null;
      const target = session;
      await readScheduledWakes()?.flushDue(({ actionRequestAttributionV1, ...input }) => {
        if (target !== session || signal.aborted) return Promise.resolve({ status: 'held', localId: input.localId, code: 'session_input_target_unavailable' });
        return target.enqueueSessionUserMessageWithDisposition({ ...input,
          requestedAction: { v: 1, kind: 'enqueue' }, inputAdmission: buildTrustedHostSessionInputAdmissionV1(null, actionRequestAttributionV1),
        });
      }, signal);
      const source = await readWorkflowInputPort()?.take(signal)
        ?? await currentLifecycleSession.takeExecutionRunWorkerUpdate?.(signal);
      if (signal.aborted) return null;
      // The turn goes on with the work that started it: in the Session's current mode, and never above that work's own ceiling.
      const resolveMode = (authority: Pick<Parameters<typeof resolvePermissionModeForQueueingUserMessage>[0], 'causalPermissionAuthority'>) => {
        const admittedMode = resolvePermissionModeForQueueingUserMessage({
          currentPermissionMode: permissionModeState.getCurrentPermissionMode() ?? initialPermissionMode,
          messagePermissionModeRaw: undefined, ...authority,
        });
        if (!admittedMode.ok) throw new PluginError({ code: admittedMode.reason, message: admittedMode.reason, retryable: false });
        return { permissionMode: admittedMode.queuePermissionMode, ...authority,
          suppressUserEcho: true, providerPromptAlreadyResolved: true };
      };
      if (source) {
        const localId = source.kind === 'workflow_step' ? source.localInputId : source.localId;
        const startedBy = source.actionRequestAttributionV1 ? { actionRequestAttributionV1: source.actionRequestAttributionV1 } : {};
        const authority = source.causalPermissionAuthority ? { causalPermissionAuthority: source.causalPermissionAuthority } : {};
        const mode = resolveMode(authority);
        if (source.kind === 'workflow_step') {
          await workflowStepWithdrawal.offerWorkflowStepInput({ localInputId: localId });
          return {
            message: { text: source.text, localId, ...startedBy, ...authority, hostContextOnly: {
              ...source, withdrawal: workflowStepWithdrawal,
              isWorkflowStepDeliverable: async (input) => await readWorkflowInputPort()?.isWorkflowStepDeliverable(input) ?? false,
              commitHostEvent: () => commitContextOnlyHostEvent(localId, { type: 'message', message: WORKFLOW_STEP_INPUT_EVENT_MESSAGE }),
            } },
            mode,
            isolate: true, hash: localId,
          };
        }
        return {
          message: { text: '', localId, ...startedBy, ...authority, hostContextOnly: {
            kind: source.kind, update: source.update, recheckAdmission: source.recheckAdmission,
            acknowledgeAccepted: source.acknowledgeAccepted,
            commitHostEvent: (events) => commitContextOnlyWorkerEvents(localId, events ?? [{ localId, update: source.update }], { type: 'worker-update', update: source.update }),
          } },
          mode, isolate: true, hash: localId,
        };
      }
      const currentGeneration = sessionFollowWake.readGeneration();
      if (currentGeneration === observedSessionFollowWakeGeneration) return null;
      observedSessionFollowWakeGeneration = currentGeneration;
      const prepared = await effectivePrepareHostContext({
        signal,
        requiredPrompt: '',
        deliveryIntent: 'wake',
      });
      if (!prepared?.recheckAdmission || signal.aborted) return null;
      const localId = prepared.wakeEventLocalId;
      if (!localId) return null;
      // Own Sessions wake their lead to go on in its current mode. Another person's Session, or one that
      // somebody else let report here, has the owner asked first.
      const permissionMode = permissionModeState.getCurrentPermissionMode() ?? initialPermissionMode;
      const causalPermissionAuthority = { kind: 'admittedSessionInputV1' as const,
        admittedPermissionCeiling: (prepared.onlyOwnSources ? parseAgentPermissionIntentV1Alias(permissionMode) : null) ?? 'default' as const };
      // A wake is admitted only with the Home's features read, which name the Home. Without that name nobody could be
      // marked for the turn, so it doesn't start; the unacknowledged wake comes again with the next change.
      const serverId = currentLifecycleSession.getServerIdentityId();
      if (prepared.setByAnotherPerson && !serverId) return null;
      return {
        message: {
          text: '',
          localId,
          ...(prepared.setByAnotherPerson && serverId ? { actionRequestAttributionV1: { requestRef: localId, requester: null, fromAnotherPerson: true as const,
            persona: { serverId, sessionId: currentLifecycleSession.sessionId }, origin: null } } : {}),
          causalPermissionAuthority,
          hostContextOnly: {
            kind: 'session_follow', prepared: { ...prepared, recheckAdmission: prepared.recheckAdmission },
            commitHostEvent: (events) => commitContextOnlyWorkerEvents(localId, events ?? prepared.workerUpdateEvents ?? [],
              { type: 'message', message: SESSION_FOLLOW_WAKE_EVENT_MESSAGE }, localId),
          },
        },
        mode: resolveMode({ causalPermissionAuthority }),
        isolate: true,
        hash: localId,
      };
    },
  });
  const startupInputConsumer = inputConsumer;
  serveRefusedStartupInputs = (diagnostic, retireAfterInput, retryable) => serveFailedStartupInputs({
    consumer: startupInputConsumer, signal: startupRegistrationLifetime.signal,
    diagnostic, observe: observeProviderInputOutcome,
    retireAfterInput, retryable,
    readHasHeldMessages: async () => {
      const pending = await session.readPendingQueueStateForLiveWork();
      return pending.known && pending.pendingBlockedCount > 0 && pending.pendingCount > pending.pendingBlockedCount;
    },
  });
  let connectedServiceApplicationSettledHandler: ((request: Readonly<{
    serviceId: string;
    groupId: string;
  }>) => Promise<void>) | null = null;
  const unsubscribeLiveWork = publishSessionLiveWorkToDaemon({
    consumer: inputConsumer,
    readSessionId: () => currentLifecycleSession.sessionId,
    onUnavailable: () => { logger.debug('[HOST RUNTIME] Session live work could not reach daemon'); },
  });
  // A restarted daemon holds no earlier push; its host answers one read with the same facts.
  const hostedLiveWork = bindHostedSessionLiveWork(readOpts => inputConsumer.readLiveWork(readOpts));
  const unsubscribeHostedLiveWork = inputConsumer.subscribeLiveWork(hostedLiveWork.changed);
  let unsubscribeSessionClientObservers: (() => void) | undefined;
  bindSessionClientObservers = client => {
    unsubscribeSessionClientObservers?.();
    const unbindPromptOperation = client.bindPromptLibraryAccountOperation?.(
      () => isSessionOpenAccountCurrent() ? capturedOpenAccountOperation : undefined,
    );
    const publish = () => {
      const ready = client.readRpcHandlerAvailability?.(SESSION_RPC_METHODS.SESSION_PROVIDER_INPUT_ADMISSION);
      if (ready === undefined) return;
      // A host waiting to hand over could not read Pending without this connection.
      hostedLiveWork.changed();
      void notifyDaemonSessionActivityChanged(client.sessionId, undefined, undefined, ready).catch(() => {
        logger.debug('[HOST RUNTIME] Provider input availability could not reach daemon');
      });
    };
    const unsubscribeProviderInput = client.subscribeToRpcHandlerAvailability?.(SESSION_RPC_METHODS.SESSION_PROVIDER_INPUT_ADMISSION, publish);
    unsubscribeSessionClientObservers = () => {
      unbindPromptOperation?.();
      unsubscribeProviderInput?.();
    };
    // The subscription catches up ready; the owner also publishes actual pending.
    if (client.readRpcHandlerAvailability?.(SESSION_RPC_METHODS.SESSION_PROVIDER_INPUT_ADMISSION) === false) publish();
  };
  const unsubscribeSessionLiveWork = () => {
    unsubscribeHostedLiveWork();
    hostedLiveWork.unbind();
    unsubscribeLiveWork();
    unsubscribeSessionClientObservers?.();
    bindSessionClientObservers = null;
  };
  unsubscribeSessionLiveWorkForConstructionCleanup = unsubscribeSessionLiveWork;
  bindSessionClientObservers(session);
  const guardNotice: SessionGuardNoticeOwner = {
    get session() { return currentLifecycleSession; },
    machineId,
    agentId: config.agentMessageType,
    sessionOnly: runtimeAuthority.scope === 'session'
      || protectedRequesterLaunch?.projection.sessionId === currentLifecycleSession.sessionId,
    notify: async event => {
      const operationContext = readSessionOpenAccountOperation();
      if (!operationContext || runtimeAuthority.scope !== 'account') throw new Error('Guard notification Account scope is unavailable');
      await dispatchActivityNotificationAsync({
        settings: undefined,
        operationContext,
        expoPushSender: activityPushSender,
        event,
      });
    },
  };
  await clearSessionGuardStateOnRunnerStart(guardNotice);
  recordStartupPhase('host_input_setup');
  registerSessionProviderInputAdmissionRpc({
    consumer: inputConsumer,
    runnerRestartAdmission: createSessionRunnerRestartAdmission(() => session.rpcHandlerManager),
    guardNotice,
    rpcHandlerRegistrar: currentControlRpcRegistrar.registrar,
    onApplicationSettled: async (request) => {
      await connectedServiceApplicationSettledHandler?.(request);
    },
  });
  let lastPendingQueueDeliveryTiming = pendingQueueDeliveryTiming;
  let observeCapabilityAccountSettings: (() => void) | null = null;
  const unsubscribePendingQueueDeliveryTiming = runtimeAuthority.scope === 'session'
    ? () => undefined
    : subscribeActiveAccountSettingsKeys({
      settings: ['sessionPendingQueueDeliveryTiming'],
      facets: ['mcpServerCatalog', 'promptLibraryCatalog'],
    }, () => {
      observeCapabilityAccountSettings?.();
      const nextPendingQueueDeliveryTiming = readPendingQueueDeliveryTiming();
      const broadenedEligibility = lastPendingQueueDeliveryTiming === 'after_runtime_idle'
        && nextPendingQueueDeliveryTiming === 'after_foreground_ready';
      lastPendingQueueDeliveryTiming = nextPendingQueueDeliveryTiming;
      if (broadenedEligibility) {
        currentLifecycleSession.wakePendingMaterialization?.();
      }
    });
  unsubscribePendingQueueDeliveryTimingForConstructionCleanup =
    unsubscribePendingQueueDeliveryTiming;
  const agentToolsDelivery = resolveAgentToolsDelivery(
    policyAgentId,
    agentToolCapabilities,
  );
  const receivesUserMcpServers = agentReceivesUserMcpServersV1(agentToolsDelivery);
  const managedMcpExplicitlyEmpty = Object.keys(config.resolvedMcpServers ?? {}).length === 0
    && hasExplicitlyEmptyManagedMcpSelection(runtimeSessionMetadataSnapshot ?? runtimeMetadata);
  let mcpExecutionSource: ReturnType<typeof readMcpExecutionSource> | undefined;
  // The Session socket reports its Home only once connected, which can be after
  // startup. Bind the first observed Home; a different Home is never accepted
  // afterwards, and an unobserved Home is never captured as this Session's.
  let agentExecutionHome: string | undefined;
  const readAgentExecutionHome = () => {
    const observed = session.getServerIdentityId() || undefined;
    agentExecutionHome ??= observed;
    return observed !== undefined && observed === agentExecutionHome ? observed : undefined;
  };
  // The protected Session credential already binds the requester, Session and
  // Home. A launch preference projection supplies no live Account operation.
  const mcpUsesAccountCurrentness = runtimeAuthority.accountCredentials !== null
    && !(runtimeOpts.accountSettingsContext?.sessionHostLaunchOnly
      && runtimeAuthority.sessionCredentials.requesterSessionCredentialScope?.requesterSession);
  const readSessionMcpExecutionSource = async (signal?: AbortSignal) => {
    signal?.throwIfAborted();
    if (mcpUsesAccountCurrentness && !isSessionOpenAccountCurrent()) {
      return refuseMcpExecutionSource('requester_authority_unavailable');
    }
    const homeServerIdentityId = readAgentExecutionHome();
    const pending = mcpExecutionSource ?? readMcpExecutionSource({ credentials: runtimeAuthority.sessionCredentials,
      catalogCredentials: runtimeAuthority.accountCredentials, sessionId: currentLifecycleSession.sessionId,
      machineId, serverHttpBaseUrl: sessionOpenContext.home.serverUrl, localWorkflow: config.localWorkflow,
      ...(daemonTurnContributionsBridge || runtimeOpts.accountSettingsContext?.sessionHostLaunchOnly
        ? { readAdmittedSessionHome: async (serviceSignal?: AbortSignal) => {
            const facts = await daemonTurnContributionsBridge?.readAdmittedFacts?.({ kind: 'session_home' }, serviceSignal);
            return facts?.kind === 'session_home' ? facts : null;
          } }
        : {}),
      accountSession: { serverId: sessionOpenContext.home.serverId,
        homeServerIdentityId,
        admittedOwnerRead: session.hasCommittedLaunchSnapshot ? session.readCommittedLaunchOwner() : undefined,
        isCurrent: isSessionOpenAccountCurrent },
      signal: startupRegistrationLifetime.signal });
    // A result read before the Home was observed is not this Session's answer.
    if (homeServerIdentityId) mcpExecutionSource = pending;
    const source = await pending;
    signal?.throwIfAborted();
    if (mcpUsesAccountCurrentness && !isSessionOpenAccountCurrent()) {
      return refuseMcpExecutionSource('requester_authority_unavailable');
    }
    return source;
  };
  if (!managedMcpExplicitlyEmpty && runtimeAuthority.accountCredentials && (receivesUserMcpServers || agentToolsDelivery !== 'unsupported')) {
    await readSessionMcpExecutionSource();
  }
  const runnerMcpAccountSettings = !managedMcpExplicitlyEmpty && runtimeAuthority.scope === 'account'
    && config.resolveRunnerMcpServersAccountSettings
    ? config.resolveRunnerMcpServersAccountSettings({
      opts: runtimeOpts,
      session,
      metadata: runtimeSessionMetadataSnapshot ?? runtimeMetadata,
    })
    : !managedMcpExplicitlyEmpty && runtimeAuthority.scope === 'account'
      ? runtimeOpts.accountSettingsContext?.settings ?? null
      : null;
  // A Session-scoped runtime must never materialize Account settings or saved
  // secrets. The explicit authority is the only owner of this distinction;
  // absence of encryption material is not used as a scope signal.
  const effectiveRunnerMcpAccountSettings = runtimeAuthority.accountCredentials
    ? runnerMcpAccountSettings
    : null;
  const mcpToolControl = agentToolCapabilities?.mcpToolControl;
  const mcpAccountLifetimeToken = sessionOpenContext.lifetimeToken;
  const mcpAccountScopeKey = sessionOpenContext.scopeKey;
  // A runner that works for another person holds no Account snapshot: it offers the Actions
  // the daemon admitted at the start and pushes after a change.
  let admittedRequesterSettings = runtimeOpts.accountSettingsContext?.sessionHostLaunchOnly ? runtimeOpts.accountSettingsContext.settings : null;
  const requesterLaunch = protectedRequesterLaunch?.projection.sessionId === currentLifecycleSession.sessionId
    ? protectedRequesterLaunch.projection : undefined;
  const startApprovalProfile = requesterLaunch?.approvalProfile;
  const agentActionSettingsProvider = config.runtimeActionSettingsProvider
    ?? (admittedRequesterSettings && runtimeAuthority.accountCredentials && mcpAccountScopeKey ? createActionSettingsProvider({
      credentials: runtimeAuthority.accountCredentials, scopeKey: mcpAccountScopeKey,
      ...(startApprovalProfile || requesterLaunch?.settingsWithheld
        ? {
          admittedApprovalProfiles: startApprovalProfile ? [{ id: startApprovalProfile.id, profile: startApprovalProfile }] : [],
          getFollowedApprovalProfile: () => currentLifecycleSession.getFollowedApprovalProfile?.(),
        } : {}),
      getAccountSettings: () => {
        const actionsSettingsV1 = currentLifecycleSession.getProtectedSessionSettings?.()?.actionsSettingsV1;
        if (admittedRequesterSettings && actionsSettingsV1 && actionsSettingsV1 !== admittedRequesterSettings.actionsSettingsV1) {
          admittedRequesterSettings = { ...admittedRequesterSettings, actionsSettingsV1 };
        }
        return admittedRequesterSettings;
      },
    }) : undefined);
  const resolveSessionAccountSettingsSnapshot: NonNullable<HostSessionRuntimeFactoryParams['resolveAccountSettingsSnapshot']> = async input => {
    input?.signal?.throwIfAborted();
    startupRegistrationLifetime.signal.throwIfAborted();
    if (!runtimeAuthority.accountCredentials || !mcpAccountScopeKey) return null;
    const current = isSessionOpenAccountCurrent;
    if (!current()) return null;
    // The captured Account serves Providers and selected launch secrets even
    // when managed MCP is disabled. Only MCP demand acquires its source/catalog.
    if (input?.mcpServerCatalog) {
      await readSessionMcpExecutionSource(input.signal);
      if (!current()) return null;
      await runWithServerHttpBaseUrl(sessionOpenContext.home.serverUrl, () =>
        prepareActiveMcpServerCatalog({ credentials: runtimeAuthority.accountCredentials!, scopeKey: mcpAccountScopeKey,
          lifetimeToken: mcpAccountLifetimeToken, signal: input.signal }));
    }
    if (input?.secretReferenceOverlay || input?.savedSecretReferences?.length) {
      if (!current()) return null;
      const serverHttpBaseUrl = sessionOpenContext.home.serverUrl;
      await runWithServerHttpBaseUrl(serverHttpBaseUrl, async () => {
        const operationContext = readSessionOpenAccountOperation();
        if (!operationContext) return;
        await refreshSavedSecretCatalogForOperation({ expectedScopeKey: mcpAccountScopeKey,
          secretReferenceOverlay: input.secretReferenceOverlay, references: input.savedSecretReferences,
          operationContext, signal: input.signal });
      });
    }
    input?.signal?.throwIfAborted();
    startupRegistrationLifetime.signal.throwIfAborted();
    return current() ? readSessionOpenAccountOperation()?.readSnapshot() ?? null : null;
  };
  // Child Runs inherit this exact captured reader. Neither their authored input
  // nor ambient Account state can manufacture a replacement execution source.
  let agentExecutionSource: ReturnType<typeof readMcpExecutionSource> | undefined;
  const readSessionAgentExecutionSource = () => {
    if (agentExecutionSource) return agentExecutionSource;
    const homeServerIdentityId = readAgentExecutionHome();
    const pending = (async () => {
      const parent = await readSessionMcpExecutionSource(startupRegistrationLifetime.signal);
      // Local person presence is not an Agent proof. Qualify the same held
      // Account/Machine source once, without creating a Session birth.
      const source = parent.kind === 'local_user'
        ? await readMcpExecutionSource({ credentials: runtimeAuthority.sessionCredentials,
          catalogCredentials: runtimeAuthority.accountCredentials,
          sessionId: currentLifecycleSession.sessionId, machineId,
          serverHttpBaseUrl: sessionOpenContext.home.serverUrl,
          accountSession: { serverId: sessionOpenContext.home.serverId,
            homeServerIdentityId,
            admittedOwnerRead: session.hasCommittedLaunchSnapshot ? session.readCommittedLaunchOwner() : undefined,
            isCurrent: isSessionOpenAccountCurrent },
          signal: startupRegistrationLifetime.signal })
        : parent;
      return qualifyMcpExecutionSourceForHost(source, startupRegistrationLifetime.signal);
    })();
    if (homeServerIdentityId) agentExecutionSource = pending;
    return pending;
  };
  Object.assign(resolveSessionAccountSettingsSnapshot, {
    readOperationContext: () => readSessionOpenAccountOperation() ?? null,
    ...(protectedRequesterLaunch?.projection.sessionId === currentLifecycleSession.sessionId
      ? { admittedAccountScopeKey: resolveAccountSettingsScopeKeyForAccount(protectedRequesterLaunch.projection.accountId) } : {}),
    // The daemon selected these facts under the protected requester launch.
    // Attached Runs consume that selection rather than attempting a second
    // Account/isolation admission through their Session client wrapper.
    readAdmittedFacts: protectedRequesterLaunch?.projection.sessionId === currentLifecycleSession.sessionId
      ? async (demand, signal) => {
        signal?.throwIfAborted();
        startupRegistrationLifetime.signal.throwIfAborted();
        const facts = await daemonTurnContributionsBridge?.readAdmittedFacts?.(demand, signal);
        signal?.throwIfAborted();
        startupRegistrationLifetime.signal.throwIfAborted();
        if (!facts) throw new PluginError({ code: REQUESTER_ADMITTED_FACTS_UNAVAILABLE,
          message: 'Requester Session facts are unavailable' });
        return facts;
      }
      : undefined,
    releaseAdmittedFacts: protectedRequesterLaunch?.projection.sessionId === currentLifecycleSession.sessionId
      ? daemonTurnContributionsBridge?.releaseAdmittedFacts
      : undefined,
    readAgentExecutionContext: async (signal?: AbortSignal) => {
      signal?.throwIfAborted();
      startupRegistrationLifetime.signal.throwIfAborted();
      const operation = readSessionOpenAccountOperation();
      const home = readAgentExecutionHome();
      if (!home) {
        return refuseMcpExecutionSource('requester_authority_unavailable',
          agentExecutionHome ? 'session_home_changed' : 'session_home_unobserved');
      }
      if (!operation || !isSessionOpenAccountCurrent() || !await operation.isCurrent(signal)) {
        return refuseMcpExecutionSource('requester_authority_unavailable');
      }
      const source = await readSessionAgentExecutionSource();
      signal?.throwIfAborted();
      startupRegistrationLifetime.signal.throwIfAborted();
      if (source.kind !== 'requester' || source.identity.kind !== 'isolated'
        || source.identity.accountAutomation || source.hostHomeServerIdentityId !== home
        || readAgentExecutionHome() !== home || !isSessionOpenAccountCurrent()
        || !source.credentials || !sameStoredCredentials(operation.credentials, runtimeAuthority.accountCredentials)
        || readInstallationIdentityIfExistsSync()?.installationId !== source.identity.requester.installationId) {
        return refuseMcpExecutionSource('requester_authority_unavailable');
      }
      // A private Session bearer legitimately differs from profile sign-in.
      // Only the ordinary Account branch is withdrawn by replacing that sign-in.
      if (!('requesterSessionCredentialScope' in source.credentials)
        && !sameSessionLaunchCredentials(source.credentials,
          await readStoredCredentialsForServerId(sessionOpenContext.home.serverId))) {
        return refuseMcpExecutionSource('requester_authority_unavailable');
      }
      signal?.throwIfAborted();
      startupRegistrationLifetime.signal.throwIfAborted();
      if (!isSessionOpenAccountCurrent() || readAgentExecutionHome() !== home
        || readInstallationIdentityIfExistsSync()?.installationId !== source.identity.requester.installationId
        || !await operation.isCurrent(signal)) return refuseMcpExecutionSource('requester_authority_unavailable');
      return { requesterIdentity: { kind: 'isolated' as const, requester: source.identity.requester,
        separationRequired: source.identity.separationRequired },
      isolationEnabled: config.machineMetadata.agentIsolation?.enabled === true };
    },
  } satisfies Pick<AccountSettingsSnapshotResolver,
    'readOperationContext' | 'admittedAccountScopeKey' | 'readAdmittedFacts' | 'releaseAdmittedFacts' | 'readAgentExecutionContext'>);
  let runnerSkills: RunnerSkillsResult | null = null;
  const recordAppliedSkills = (result: RunnerSkillsResult) => {
    runnerSkills = result;
    void publishRunnerSkillNotice(currentLifecycleSession, result).catch(error =>
      logger.debug('[HOST RUNTIME] Skill notice publication failed', { error: String(error) }));
  };
  let activeAgentCompositionToolSelection: AgentCompositionToolSelection | null = null;
  const traceCapabilityPreparation = async <T>(phase: string, work: () => Promise<T>): Promise<T> => {
    const startedAt = performance.now();
    try { return await work(); }
    finally {
      logger.infoFile(`${config.uiLogPrefix} Startup phase`, { phase,
        durationMs: Math.round(performance.now() - startedAt), elapsedMs: Math.round(performance.now() - startupStartedAt),
        processUptimeMs: Math.round(process.uptime() * 1_000) });
    }
  };
  // Skills and MCP have independent source/materialization owners. Their
  // captured Account fences still run; neither needs the other's IO to finish.
  const readProtectedSkills = async (
    lifecycle: 'start' | 'reapply' | 'observe', signal: AbortSignal, accountChangesCursor?: number,
  ): Promise<RunnerSkillsResult> => {
    const facts = await readAdmittedSkillFacts()?.({ kind: 'selected_skills', lifecycle,
      ...(accountChangesCursor !== undefined ? { accountChangesCursor } : {}),
    }, signal);
    if (facts?.kind !== 'selected_skills') throw new PluginError({
      code: REQUESTER_ADMITTED_FACTS_UNAVAILABLE, message: 'Requester Session Skills are unavailable',
    });
    return facts;
  };
  const skillsPreparation = traceCapabilityPreparation('skills_preparation', async () => {
    if (isSessionAccountWithheld() || protectedRequesterLaunch?.projection.sessionId === currentLifecycleSession.sessionId) {
      if (agentToolsDelivery === 'unsupported' && resolveAgentSkillsCapability(policyAgentId, sessionAgentCatalog).delivery === 'none') return null;
      try {
        return await readProtectedSkills('start', startupRegistrationLifetime.signal);
      } catch (error) {
        if (startupRegistrationLifetime.signal.aborted || !isPluginError(error)
          || error.code !== REQUESTER_ADMITTED_FACTS_UNAVAILABLE) throw error;
        return { plan: { plan: 'none', items: [], nativeDisables: [], diagnostics: [] },
          indexItems: [], unavailable: true, unavailableReason: error.code } satisfies RunnerSkillsResult;
      }
    }
    if (runtimeAuthority.scope !== 'account' || !runtimeAuthority.accountCredentials) return null;
    const accountSnapshot = getActiveAccountSettingsSnapshot();
    return await runWithServerHttpBaseUrl(sessionOpenContext.home.serverUrl, () => resolveRunnerSkills({
      ownerKey: currentLifecycleSession.sessionId,
      agentId: policyAgentId, machineId, directory: runtimeDirectory,
      sessionMetadata: runtimeSessionMetadataSnapshot ?? runtimeMetadata,
      credentials: runtimeAuthority.accountCredentials,
      accountSnapshot: accountSnapshot?.scopeKey === mcpAccountScopeKey ? accountSnapshot : null,
      operationContext: readSessionOpenAccountOperation(),
      contributes: sessionAgentCatalog,
      agentHasActionChannel: agentToolsDelivery !== 'unsupported',
      isCurrent: () => getActiveAccountSettingsSnapshot()?.scopeKey === mcpAccountScopeKey
        && getActiveAccountSettingsSnapshotLifetimeToken() === mcpAccountLifetimeToken,
    }));
  });
  let nativeMcpRuntime: ReturnType<typeof createSessionMcpStdioRuntime> | undefined;
  let agentRunsAsAnotherUser = config.machineMetadata.agentIsolation?.enabled === true;
  let nativeAttachmentRequester: import('@/rpc/handlers/fileSystem/sessionAttachmentIntake').SessionAttachmentRequester | undefined;
  let nativeMcpLaunchMaterial: HostSessionRuntimeFactoryParams['mcpLaunchMaterial'];
  const mcpPreparation = traceCapabilityPreparation('mcp_preparation', async () => {
    const readAdmittedMcp = protectedRequesterLaunch?.projection.sessionId === currentLifecycleSession.sessionId
      && receivesUserMcpServers && !managedMcpExplicitlyEmpty && !config.resolvedMcpServers;
    const readAdmittedManagedMcp = async (signal: AbortSignal) => {
      const facts = await daemonTurnContributionsBridge?.readAdmittedFacts?.({ kind: 'selected_mcp' }, signal);
      if (facts?.kind !== 'selected_mcp') throw new Error('requester_admitted_facts_unavailable');
      return facts;
    };
    const admittedManagedMcp = readAdmittedMcp ? await readAdmittedManagedMcp(startupRegistrationLifetime.signal) : undefined;
    if (isSessionAccountWithheld() && receivesUserMcpServers) {
      // No server of its person starts here. The daemon says so in the Session, which goes on without that word if it can't.
      await daemonTurnContributionsBridge?.readAdmittedFacts?.({ kind: 'selected_mcp' }, startupRegistrationLifetime.signal)
        .catch(error => logger.debug('[mcp] The tool servers that do not start here could not be named', { error: String(error) }));
    }
    const activeRunnerMcpAccountSnapshot = !readAdmittedMcp && receivesUserMcpServers && !managedMcpExplicitlyEmpty
      ? await resolveSessionAccountSettingsSnapshot({ mcpServerCatalog: true }) : null;
    const runnerMcpSavedSecretResources = activeRunnerMcpAccountSnapshot?.savedSecretResources;
    const skillSessionId = currentLifecycleSession.sessionId;
    const readAdmittedFacts = readAdmittedSkillFacts();
    const runnerMcpSession = applyRunnerMcpSessionContext(currentLifecycleSession, {
      ...(scheduledWakeAccountId ? { sessionWakeControl } : {}),
      ...(agentToolsDelivery !== 'unsupported' ? { publishHappierSessionTasks: makeSessionTaskPublisher(session) } : {}),
      getSessionRoleContext: () => sessionRoleContext,
      readCodingPromptBehavior: () => resolveFreshSessionSystemPrompt?.readCodingPromptBehavior?.() ?? null,
      getCurrentSessionSkillItems: () => readRunnerDeliveredSkillItems(runnerSkills),
      ...(readAdmittedFacts ? { readAdmittedSkill: createAdmittedSkillReader({
        sessionId: skillSessionId,
        signal: startupRegistrationLifetime.signal,
        isCurrent: () => currentLifecycleSession.sessionId === skillSessionId && readAdmittedSkillFacts() === readAdmittedFacts,
        readItems: () => readRunnerDeliveredSkillItems(runnerSkills),
        readAdmittedFacts,
      }) } : {}),
      getCurrentResolvedRoles: sessionRoleContext.readResolvedRoles,
      getPluginMcpRuntimeRegistry: () => config.pluginMcpRuntimeRegistry ?? config.pluginRuntimeRegistryLease?.registry ?? null,
      getPluginMcpPort: () => daemonTurnContributionsBridge?.pluginMcp ?? null,
      readRoleSources,
      getCurrentWorkspaceWrites: sessionRoleContext.readWorkspaceWrites,
      prepareWorkspaceWritesPolicy,
      getPermissionMode: () => permissionModeState.getCurrentPermissionMode() ?? initialPermissionMode,
      // The Session tool bridge is registered before the native runtime. This closure is
      // intentionally read at tool-call time: it is null before construction and
      // after the canonical active-turn witness is cleared.
      getActiveTurnPermissionWitness: () => {
        const witness = runtimeForInFlightSteer?.readActiveTurnPermissionWitness?.() ?? null;
        if (!witness) return null;
        const workDepth = currentLifecycleSession.getHostTurnWorkDepth?.(witness.turnId);
        const inputId = runtimeForInFlightSteer?.readActiveTurnInputId?.() ?? null;
        return {
          turnId: witness.turnId,
          ...(inputId ? { inputId } : {}),
          ...(witness.causalPermissionAuthority ? { causalPermissionAuthority: witness.causalPermissionAuthority } : {}),
          ...(workDepth === undefined ? {} : { workDepth }),
        };
      },
      getActiveTurnAdmissionWitness: () => runtimeForInFlightSteer?.readActiveTurnAdmissionWitness?.() ?? null,
      getRuntimeLifetimeSignal: () => runtimeForInFlightSteer?.getRuntimeLifetimeSignal?.() ?? null,
      getHostTurnAbortSignal: () => readHostTurnAbortSignal?.() ?? null,
      getBackendTarget: () => runtimeOpts.backendTarget ?? null,
      getCurrentSessionLocation: () => ({
        path: runtimeDirectory,
        host: config.machineMetadata.host,
        machineId,
      }),
      getActiveAgentCompositionToolSelection: () => activeAgentCompositionToolSelection,
    });
    if (agentToolsDelivery !== 'unsupported') {
      const accountOperation = readSessionOpenAccountOperation();
      registerHappierSessionAgentToolRpc(runnerMcpSession, {
        sessionCredentials: runtimeAuthority.sessionCredentials,
        credentials: runtimeAuthority.accountCredentials,
        isCredentialCurrent: accountOperation?.isCurrent,
        authorityScope: runtimeAuthority.scope,
        accountSettings: effectiveRunnerMcpAccountSettings,
        // An explicit Session-scoped authority is also the live settings
        // authority. Do not let the getter fall back to the ambient Account
        // snapshot after construction; that would make a later tool call regain
        // Account policy even though the Runner was admitted only for its
        // Session. Ordinary Account runtimes retain the existing snapshot path.
        getAccountSettings: runtimeAuthority.scope === 'session'
          ? () => effectiveRunnerMcpAccountSettings
          : () => getActiveAccountSettingsSnapshot()?.settings ?? runnerMcpAccountSettings,
        ...(agentActionSettingsProvider ? { actionsSettingsProvider: agentActionSettingsProvider } : {}),
        ...(sessionPluginRuntimeRegistryLease
          ? { pluginRuntimeRegistryLease: sessionPluginRuntimeRegistryLease }
          : {}),
      });
    }
    currentLifecycleSession.bindMcpRequestAuthPort(daemonTurnContributionsBridge?.mcpRequestAuth);
    const bootstrapFile = sessionEnvironment[HAPPIER_AGENT_RUNTIME_RUNNER_BOOTSTRAP_FILE_ENV_KEY];
    const launch = bootstrapFile
      ? (await readRunnerAgentSessionBootstrap(bootstrapFile)).launch
      : undefined;
    const isolationEnabled = config.machineMetadata.agentIsolation?.enabled === true;
    agentRunsAsAnotherUser ||= launch?.agentIsolationRuntimeHome !== undefined;
    const nativeExecutionSource = launch?.agentIsolationMemberIdentity || launch?.agentIsolationRuntimeHome || isolationEnabled
      ? await readSessionAgentExecutionSource() : { kind: 'local_user' as const };
    const isolatedMaterial = await resolveSessionMcpNativeLaunchMaterial({
      launch, isolationEnabled, homeServerIdentityId: readAgentExecutionHome(),
      source: nativeExecutionSource,
      signal: startupRegistrationLifetime.signal,
    });
    const isolatedIdentity = isolatedMaterial?.identity;
    const managedHappierBinaryPath = isolatedMaterial?.target ? launch?.agentIsolationManagedHappierBinaryPath : undefined;
    if (isolatedMaterial?.target) nativeMcpRuntime = createSessionMcpStdioRuntime({
      target: isolatedMaterial.target, nativeIdentity: isolatedMaterial.identity,
      // Only the canonical native HOME and existing public executable search
      // path aid authored command resolution; no Account/provider environment.
      environment: Object.freeze({ HOME: isolatedMaterial.identity.home,
        ...(sessionEnvironment.PATH === undefined ? {} : { PATH: sessionEnvironment.PATH }) }),
      directory: runtimeDirectory, signal: startupRegistrationLifetime.signal,
    });
    if (isolatedMaterial?.target && nativeExecutionSource.kind === 'requester'
      && nativeExecutionSource.identity.kind === 'isolated') nativeAttachmentRequester = Object.freeze({
        // The native material owner above bound this captured nonempty Home.
        sessionId: currentLifecycleSession.sessionId, homeServerIdentityId: nativeExecutionSource.hostHomeServerIdentityId!,
        identity: nativeExecutionSource.identity,
      });
    const result = receivesUserMcpServers || agentToolsDelivery !== 'unsupported'
    ? await runWithServerHttpBaseUrl(sessionOpenContext.home.serverUrl, () => resolveRunnerMcpServersFn({
      session: runnerMcpSession,
      credentials: runtimeAuthority.sessionCredentials,
      accountCredentials: admittedManagedMcp ? null : runtimeAuthority.accountCredentials,
      accountSettings: effectiveRunnerMcpAccountSettings,
      accountSettingsSnapshot: activeRunnerMcpAccountSnapshot,
      ...(admittedManagedMcp ? { admittedManagedMcp, readAdmittedManagedMcp } : {}),
      operationContext: readSessionOpenAccountOperation(),
      ...(runtimeOpts.accountSettingsContext?.sessionHostLaunchOnly
        ? { persistCapabilityNoticeInOwnerMetadata: false } : {}),
      ...(agentActionSettingsProvider ? { actionsSettingsProvider: agentActionSettingsProvider } : {}),
      ...(sessionPluginRuntimeRegistryLease
        ? { pluginRuntimeRegistryLease: sessionPluginRuntimeRegistryLease }
        : {}),
      ...(runnerMcpSavedSecretResources
        ? { savedSecretResources: runnerMcpSavedSecretResources }
        : {}),
      machineId,
      directory: runtimeDirectory,
      agentId: policyAgentId,
      agentAcceptsUserMcp: receivesUserMcpServers,
      mcpToolControl,
      mcpToolCallIdMetaKey: agentToolCapabilities?.mcpToolCallIdMetaKey,
      mcpPermissionHandler: permissionHandler,
      includeHappierMcpServer: agentToolsDelivery === 'native_mcp',
      isolationEnabled: config.machineMetadata.agentIsolation?.enabled === true,
      localWorkflow: config.localWorkflow,
      readExecutionSource: readSessionMcpExecutionSource,
      ...(nativeMcpRuntime ? { admittedStdio: nativeMcpRuntime.runtime } : {}),
      managedHappierBinaryPath,
      ...(isolatedIdentity ? { localTransport: { agentUid: isolatedIdentity.agentUid } }
        : process.platform !== 'win32' && process.getuid ? { localTransport: { agentUid: process.getuid() } } : {}),
      sessionMetadata: runtimeSessionMetadataSnapshot ?? runtimeMetadata,
      ...(config.resolvedMcpServers ? { resolvedMcpServers: config.resolvedMcpServers } : {}),
    }))
    : { happierMcpServer: { stop: async () => undefined }, mcpServers: {}, mcpServersStrictMode: undefined, mcpServerIdentities: undefined, mcpToolPolicy: undefined, resolveMcpToolNaming: undefined, resolvedServers: undefined, reach: undefined, sessionMcpContext: undefined, agentEnvironment: undefined };
    mcpServerForConstructionCleanup = result.happierMcpServer;
    if (isolatedMaterial?.target) nativeMcpLaunchMaterial = Object.freeze({
      ...isolatedMaterial.target, nativeIdentity: isolatedMaterial.identity,
      environment: Object.freeze({ ...result.agentEnvironment }),
      selectedMaterials: Object.freeze(('selectedMaterials' in result ? result.selectedMaterials ?? [] : [])
        .map(file => Object.freeze({ ...file }))),
    });
    return { profile: result, managedHappierBinaryPath };
  });
  // A failed preparation cannot return while its sibling is still creating
  // resources. Construction cleanup already owns the completed MCP profile.
  const [mcpPrepared, skillsPrepared] = await Promise.allSettled([mcpPreparation, skillsPreparation]);
  if (mcpPrepared.status === 'rejected') throw mcpPrepared.reason;
  if (skillsPrepared.status === 'rejected') throw skillsPrepared.reason;
  const { profile: mcpProfile, managedHappierBinaryPath } = mcpPrepared.value;
  const { happierMcpServer, mcpServers, mcpServersStrictMode, mcpServerIdentities, mcpToolPolicy,
    resolveMcpToolNaming, resolvedServers, reach: runnerMcpReach } = mcpProfile;
  runnerSkills = skillsPrepared.value;
  if (runnerSkills) {
    const startupSkills = runnerSkills;
    const startupSession = session;
    let admission: Promise<void> | undefined;
    publishStartupSkillNotices = () => {
      admission ??= (async () => {
        await publishRunnerSkillNotice(startupSession, startupSkills);
        if (startupSkillDeliveryRefused) await publishRunnerSkillNotice(startupSession, startupSkills, false);
      })();
      return admission;
    };
  }
  startupPhaseStartedAt = performance.now();
  startupPhase = 'skills_preparation';
  readMcpToolContext = () => ({ mcpServerIdentities: mcpServerIdentities ?? {},
    ...('happier' in mcpServers && mcpServers.happier ? { hasManagedHappierMcp: true as const } : {}),
    prepareCatalog: () => resolveSessionAccountSettingsSnapshot({ mcpServerCatalog: true }),
    catalog: mcpAccountScopeKey && getActiveAccountSettingsSnapshot()?.scopeKey === mcpAccountScopeKey
      && getActiveAccountSettingsSnapshotLifetimeToken() === mcpAccountLifetimeToken
      ? getActiveAccountSettingsSnapshot()?.mcpServerCatalog ?? null : null });
  const messageBuffer = new MessageBuffer();
  const sessionStateBridge = createCliRuntimeSessionStateBridge({
    credentials: runtimeOpts.credentials,
    session: currentLifecycleSession,
    facet: config.sessionState?.facet ?? null,
    capabilities: config.sessionState?.capabilities ?? config.sessionState?.facet?.capabilities ?? {},
    metadataPort: createActiveSessionStateMetadataPort(currentLifecycleSession),
  });
  const sessionStateMetadataObserver = observeCanonicalSessionStateMetadata({
    session: currentLifecycleSession,
    sessionState: sessionStateBridge.engine,
  });
  sessionStateMetadataObserverForConstructionCleanup =
    sessionStateMetadataObserver;
  const initialResumeId = (() => {
    const explicitResumeId = readNonBlankOpaqueIdentifier(runtimeOpts.resume);
    if (explicitResumeId) return explicitResumeId;
    return readNonBlankOpaqueIdentifier(
      config.resolveInitialResumeId?.({ opts: runtimeOpts, session, metadata: runtimeMetadata }),
    ) ?? '';
  })();
  const nativeReturnRecordStore = initialResumeId
    ? createLocalAgentNativeResumeRecordStore()
    : null;
  const readStartupRoleId = () => readSessionRolesV1(currentLifecycleSession.getMetadataSnapshot?.() ?? runtimeMetadata)?.roleId;
  const startupRoleId = readStartupRoleId();
  const prepareStartupRole = () => traceCapabilityPreparation('role_preparation',
    () => sessionRoleContext.resolvePromptContext(startupRegistrationLifetime.signal));
  const [memoryRecall, nativeReturn, role] = await Promise.allSettled([
    traceCapabilityPreparation('memory_recall_guidance', resolveCliMemoryRecallGuidanceEnabled),
    nativeReturnRecordStore ? traceCapabilityPreparation('native_return_identity',
      () => hasMatchingAgentNativeReturnIdentity({
        store: nativeReturnRecordStore,
        sessionId: currentLifecycleSession.sessionId,
        targetAgentId: policyAgentId,
        vendorResumeId: initialResumeId,
      })) : false,
    startupRoleId ? prepareStartupRole() : null,
  ]);
  if (memoryRecall.status === 'rejected') throw memoryRecall.reason;
  if (nativeReturn.status === 'rejected') throw nativeReturn.reason;
  const memoryRecallGuidanceEnabled = memoryRecall.value;
  const isTrackedNativeReturn = nativeReturn.value;
  // The selected Role supplies a launch-only policy. Recheck the selection
  // after the other reads in case it changed while its source was being read.
  const launchRoleId = readStartupRoleId();
  if (role.status === 'rejected' && launchRoleId === startupRoleId) throw role.reason;
  if (launchRoleId && (role.status === 'rejected' || role.value?.role?.roleId !== launchRoleId)) {
    await prepareStartupRole();
  }
  const strictInitialResumeMetadataKey = typeof config.providerSessionMetadataKey === 'string'
    && config.providerSessionMetadataKey.trim().length > 0
    ? config.providerSessionMetadataKey.trim()
    : null;
  const clearTrackedNativeReturnIdentity = async (): Promise<void> => {
    if (!isTrackedNativeReturn || !initialResumeId) return;
    await currentLifecycleSession.updateMetadataAsCurrentPublisher((metadata) => {
      const current = metadata as Record<string, unknown>;
      const currentProviderSessionId = strictInitialResumeMetadataKey
        ? readNonBlankOpaqueIdentifier(current[strictInitialResumeMetadataKey]) ?? ''
        : readProviderSessionIdSessionState(metadata).value ?? '';
      if (currentProviderSessionId !== initialResumeId) return metadata;
      return applyProviderSessionIdSessionMetadata(current, {
        metadataKey: strictInitialResumeMetadataKey,
        value: null,
      }) as typeof metadata;
    });
  };
  const invalidateTrackedNativeReturnIdentity = async (resumeId: string): Promise<void> => {
    if (!nativeReturnRecordStore || !isTrackedNativeReturn) return;
    await invalidateFailedAgentNativeReturnIdentity({
      store: nativeReturnRecordStore,
      sessionId: currentLifecycleSession.sessionId,
      targetAgentId: policyAgentId,
      vendorResumeId: resumeId,
    });
    await clearTrackedNativeReturnIdentity();
  };
  resolveFreshSessionSystemPrompt = createSessionPromptPlanResolver({
    opts: runtimeOpts, session: currentLifecycleSession, agentId: policyAgentId,
    agentCatalog: agentToolCapabilities,
    serverId: sessionOpenContext.home.serverId,
    machineId, directory: runtimeDirectory, memoryRecallGuidanceEnabled,
    codeMode: 'codeMode' in mcpProfile ? mcpProfile.codeMode : undefined,
    readNativeSessionId: () => runtimeForInFlightSteer?.readSessionIdentity().sessionId ?? null,
    resolveRoleContext: resolveSessionRolePromptContext,
    daemonBridge: daemonTurnContributionsBridge,
    accountWithheld: runtimeAuthority.scope === 'session',
    pluginRuntimeRegistry: config.pluginRuntimeRegistryLease?.registry,
    readSessionSkills: () => runnerSkills,
    readOperationContext: readSessionOpenAccountOperation,
  });
  let runtimePublicationMetadata: ReturnType<typeof subscribeSessionRuntimePublicationToMetadata> | null = null;
  let daemonIdentityPublication: NativeSessionIdentityPublication | null = null;
  // A runner without the owner key cannot open the saved native id. It uses the id this
  // reopen launched with: the daemon's saved id, or one the request named explicitly.
  const readSavedProviderSessionId = (): string | null => {
    const metadata = currentLifecycleSession.getMetadataSnapshot();
    const saved = metadata ? readProviderSessionIdSessionState(metadata).value : null;
    if (saved !== null || currentLifecycleSession.canWriteOwnerMetadata()) return saved;
    return runtimeOpts.existingSessionId === currentLifecycleSession.sessionId ? readNonBlankOpaqueIdentifier(runtimeOpts.resume) : null;
  };
  let commitNativeForkOpen: (() => Promise<void>) | undefined;
  let readCapabilityApplyAgentFacts: ReadCapabilityApplyAgentFacts | undefined;
  const capabilityApplyAgentFacts = prepareCapabilityApplyAgentFacts({ agentId: policyAgentId,
    registry: config.pluginRuntimeRegistryLease?.registry,
    ...(admittedSessionAgent ? { catalogEntry: agentToolCapabilities } : {}), sessionRunning: true });
  // A failure reaches the start where it awaits these facts, after the Agent opened.
  void capabilityApplyAgentFacts.then(read => { readCapabilityApplyAgentFacts = read; }, () => undefined);
  const sessionRuntimeParams: HostSessionRuntimeFactoryParams = {
    readCapabilityApplyAgentFacts: metadata => readCapabilityApplyAgentFacts?.(metadata),
    deferNativeForkOpenAttestation: commit => { commitNativeForkOpen = commit; },
    prepareNativeGoalOwner: async signal => {
      const credentials = sessionOpenContext.credentials;
      if (!credentials) throw Object.assign(new Error('content_unavailable'), { code: 'content_unavailable' });
      const { createCliActionDeps } = await import('@/session/actions/createCliActionDeps');
      await createCliActionDeps({
        ...currentLifecycleSession.getStoredContentEncryptionContext(),
        token: credentials.token, credentials, sessionId: currentLifecycleSession.sessionId,
        serverId: sessionOpenContext.home.serverId,
        serverIdentityId: sessionOpenContext.serverIdentityId,
        serverHttpBaseUrl: sessionOpenContext.home.serverUrl,
        resolveServerFeaturesSnapshot: () => currentLifecycleSession.getServerFeaturesSnapshot(),
        ...(config.runtimeActionSettingsProvider ? { actionsSettingsProvider: config.runtimeActionSettingsProvider } : {}),
      }).prepareNativeGoalOwner(signal);
    },
    openStopSignal: agentOpenStop.signal,
    onToolNormalizationSource: (source) => { toolNormalizationSource = source; },
    ...(hostOwnsSessionConstructionCleanup ? {
      deferNativeStartupFailureAttestation: (report: () => Promise<void>) => { reportNativeStartupFailure = report; },
    } : {}),
    directory: runtimeDirectory,
    metadata: runtimeMetadata,
    ...(runtimeOpts.terminalRuntime ? {
      currentTerminalMetadata: {
        terminal: buildTerminalMetadataFromRuntimeFlags(runtimeOpts.terminalRuntime),
        startedBy: runtimeOpts.startedBy ?? 'terminal',
      },
    } : {}),
    machineId,
    agentTargetKey: modelTargetKey,
    session: currentLifecycleSession,
    transcriptSession,
    currentSessionPresentation: presentationHost.bindCurrentSession,
    messageQueue,
    messageBuffer,
    mcpServers,
    get sessionMcpContext() { return mcpProfile.sessionMcpContext; },
    get mcpLaunchMaterial() { return nativeMcpLaunchMaterial; },
    ...(nativeMcpRuntime && nativeMcpLaunchMaterial?.memberIdentity ? {
      memberTranscriptFilesystem: {
        home: nativeMcpLaunchMaterial.memberIdentity.home,
        nativeHome: resolveAgentLaunchNativeHomeDirectory(nativeMcpLaunchMaterial.runtimeHome),
        open: nativeMcpRuntime.prepareFilesystemEffect,
      },
    } : {}),
    ...(nativeMcpRuntime ? { bindMcpExecService: (service: ExecService) => {
      const native = nativeMcpRuntime!;
      const releaseExec = native.bindExec(service);
      const releaseAttachments = nativeAttachmentRequester
        ? currentLifecycleSession.bindSessionAttachmentNativeRuntime({ requester: nativeAttachmentRequester,
          workingDirectory: runtimeDirectory,
          prepareFilesystemEffect: native.prepareFilesystemEffect }) : undefined;
      return () => { releaseAttachments?.(); releaseExec(); };
    } } : {}),
    get agentEnvironment() { return mcpProfile.agentEnvironment; },
    resolveMcpToolNaming,
    mcpServerIdentities,
    ...(mcpServersStrictMode !== undefined ? { mcpServersStrictMode } : {}),
    resolvedMcpServers: resolvedServers,
    mcpToolPolicy,
    getMcpToolContext: () => readMcpToolContext(),
    ...(runnerSkills?.delivery ? { skills: runnerSkills.delivery } : {}),
    // A protected Session has no Account snapshot; it starts from its requester's admitted launch choices.
    accountSettings: protectedRequesterLaunch ? accountSettings
      : readSessionOpenAccountOperation()?.readSnapshot()?.settings ?? null,
    resolveAccountSettingsSnapshot: resolveSessionAccountSettingsSnapshot,
    accountSettingsAuthority: runtimeAuthority.scope,
    ...(runtimeAuthority.scope === 'session'
      ? { readCredentials: async () => runtimeAuthority.sessionCredentials }
      : {}),
    ...(providerBindingHandoff ? { providerBindingLaunchHandoff: providerBindingHandoff } : {}),
    ...(isTrackedNativeReturn ? { strictNativeResumeIdentity: true } : {}),
    pendingQueueDeliveryTiming,
    permissionHandler,
    getPermissionMode: () => permissionHandler.getPermissionMode(),
    readConfigurationMetadata: () => permissionModeState.readConfigurationMetadata(session),
    getWorkspaceWrites: sessionRoleContext.readWorkspaceWrites,
    resolveFreshSessionSystemPrompt,
    memoryRecallGuidanceEnabled,
    sessionState: sessionStateBridge.engine,
    observeDaemonIdentityPublication: publication => { daemonIdentityPublication = publication; },
    waitForProviderSessionIdPublication: async (providerSessionId, signal) => {
      if (!runtimePublicationMetadata) {
        // A resumed runtime can bind while its factory opens.
        signal.throwIfAborted();
        if (isSavedNativeSessionIdentity({ requested: providerSessionId, saved: readSavedProviderSessionId(), published: null })) return;
        throw createNativeSessionIdentityPublicationError('Native Session identity publisher is not bound');
      }
      await runtimePublicationMetadata.waitForProviderSessionIdPublication(providerSessionId, signal);
    },
    runnerProcessIdentity,
    startupModelSelection: startupActiveModelRef,
    runWithTerminalModelSelection: async (effect) => {
      if (!modelTransitionCoordinator) {
        if (
          !modelTransitionOwnerCurrent
          || modelTransitionAdmissionFenced
        ) {
          return { status: 'blocked' };
        }
        return {
          status: 'completed',
          value: await effect(
            startupActiveModelRef,
            runWithCurrentModelPublisherPermit,
          ),
        };
      }
      if (
        !modelTransitionOwnerCurrent
        || modelTransitionAdmissionFenced
      ) {
        return { status: 'blocked' };
      }
      return await modelTransitionCoordinator.runWithStableActiveTarget(
        async (target, runWithCurrentPublisherPermit) =>
          await effect(target.selection, runWithCurrentPublisherPermit),
      );
    },
  };
  let createdRuntime: SharedHostSessionRuntimeFactoryResult<HostSessionRuntimeHookRuntime>;
  if (!config.createSessionRuntime) {
    throw new Error('Host session runtime config must define createSessionRuntime');
  }
  if (await terminalizeBeforeAgentAdmission()) return;
  // Session RPC availability belongs to the host lifetime, including native startup.
  const voiceAuthority = config.agentSessionRealtimeVoiceAuthority;
  if (voiceAuthority) {
    disposeAgentSessionRealtimeVoiceRpc =
      registerAgentSessionRealtimeVoiceRpc({
        rpc: currentControlRpcRegistrar.registrar,
        get runtime() { return constructedRuntimeForConstructionCleanup; },
        getHappierSessionId: () => session.sessionId,
        resolvePromptPreparation: async ({ sessionId, signal }) => {
          if (currentLifecycleSession.sessionId !== sessionId) throw new Error('Voice Session changed');
          const credentials = runtimeAuthority.scope === 'account' ? runtimeAuthority.accountCredentials
            : isSessionAccountWithheld() ? null : runtimeAuthority.sessionCredentials;
          const accountId = credentials ? readAccountIdFromToken(credentials.token) : null;
          const serverId = credentials?.requesterSessionCredentialScope?.serverId ?? configuration.activeServerId;
          const prepared = await resolveCliVoicePromptPreparation({
            credentials,
            sessionId,
            sessionMetadata: currentLifecycleSession.getMetadataSnapshot?.() ?? runtimeMetadata,
            roleContext: await sessionRoleContext.resolvePromptContext(signal, { modality: 'voice' }),
            machineId, directory: runtimeDirectory, signal,
            serverId, scope: accountId ? { serverId, accountId, sessionId } : null,
          });
          if (currentLifecycleSession.sessionId !== sessionId) throw new Error('Voice Session changed');
          return prepared;
        },
        ownerId: sessionTag,
        agentGeneration: voiceAuthority.occurrenceId,
        admitNativeInput: async ({ admission, conversation, sessionId, signal }) => {
          const { admitNativeRealtimeInput } = await import('@/agent/runtime/session/realtime/admitNativeRealtimeInput');
          return admitNativeRealtimeInput({
            runtime: hookRuntime, admission, conversation, sessionId, signal, starterDepth: currentLifecycleSession.getWorkDepth?.(),
          });
        },
        isOccurrenceCurrent: voiceAuthority.isCurrent,
        resolveProviderOccurrenceId: voiceAuthority.resolveProviderOccurrenceId,
        resolveRetirementSignal: voiceAuthority.resolveRetirementSignal,
        resolveConversation: voiceAuthority.resolveConversation,
      }).dispose;
  }
  // Only an explicit standalone Resume releases its observed Stop after native open.
  // Daemon Resume retains its existing launch/hold owner.
  const standaloneResumeStop = runtimeOpts.startedBy === 'terminal'
    && runtimeOpts.existingSessionId === currentLifecycleSession.sessionId
    && initialResumeId
    ? readSessionExplicitStopV1FromMetadata(currentLifecycleSession.getMetadataSnapshot())
    : null;
  // Until the loop is up there is no turn to stop, so Stop ends the start. The daemon stops it, as Stop Session does,
  // and then knows that nothing failed; without a daemon this process ends by itself.
  currentControlRpcRegistrar.registrar.registerHandler('abort', async () => {
    void stopDaemonSession(currentLifecycleSession.sessionId).catch(() => null)
      .then(() => requestRuntimeStop()).catch(() => {});
    return undefined;
  });
  startupPhase = 'agent_runtime_open';
  agentOpening = true;
  try {
    createdRuntime = await config.createSessionRuntime(sessionRuntimeParams);
    recordStartupPhase('agent_runtime_open');
  } catch (error) {
    if (agentOpenStop.signal.aborted && await terminalizeBeforeAgentAdmission()) return;
    if (error instanceof SessionStartupInputRefusalError) {
      startupInputRefusal = { code: error.code, severity: 'error' };
    }
    if (isAgentNativeResumeIdentityMismatchError(error)) {
      await invalidateTrackedNativeReturnIdentity(initialResumeId);
    }
    throw error;
  } finally {
    agentOpening = false;
  }
  const {
    runtime,
    nativeRuntime,
    runtimeDescriptorV1: openedRuntimeDescriptor,
    daemonOpenIdentityPublication,
    publishOwnerRuntimeFacts,
    terminalRemoteModeLoop: initialTerminalRemoteModeLoop,
    admittedProviderBindingHandoff,
    skillsDelivered,
  } = resolveHostSessionRuntimeFactoryResult(createdRuntime);
  ownerRuntimeFactsPublisher = publishOwnerRuntimeFacts;
  if (publishOwnerRuntimeFacts) session.bindOwnerRuntimeFactsPublisher?.(publishOwnerRuntimeFacts);
  const hookRuntime = (nativeRuntime ?? runtime) as HostSessionRuntimeHookRuntime;
  const idleCompactionCapability = hookRuntime.readSessionCompactionCapability?.()?.idle;
  const idleCompactionPreference = resolveSessionIdleCompactionSeed({
    accountSettings,
    backendTarget: runtimeOpts.backendTarget ?? { kind: 'backend', backendId: policyAgentId, sourceKind: 'built_in' },
    idle: idleCompactionCapability,
  });
  if (idleCompactionPreference && idleCompactionCapability?.mode === 'host') {
    idleCompactionScheduler = createSessionIdleCompactionScheduler({
      mode: idleCompactionCapability.mode,
      preference: idleCompactionPreference,
      signal: startupRegistrationLifetime.signal,
      compact: hookRuntime.compact?.bind(hookRuntime),
      readLiveWork: () => inputConsumer!.readLiveWork(),
      onError: () => logger.debug(`${config.uiLogPrefix} Idle compaction attempt failed`, {
        error: 'session_idle_compaction_failed',
      }),
    });
  }
  startupSkillDeliveryRefused = skillsDelivered === false && Boolean(runnerSkills?.delivery);
  constructedRuntimeForConstructionCleanup = hookRuntime;
  await createSessionTurnLifecycle({ session: currentLifecycleSession, agentId: policyAgentId }).confirmSessionOpened();
  if (standaloneResumeStop && !('status' in standaloneResumeStop)) {
    await currentLifecycleSession.updateMetadataAsCurrentPublisher(metadata =>
      clearSessionExplicitStopV1FromMetadata(metadata, standaloneResumeStop.requestId) as typeof metadata);
  }
  const parentRegistrationStartedAt = performance.now();
  // The accepted native open already admits ordinary input. Registration is
  // needed by child inheritance and later auth changes, which join this same
  // startup operation before using the daemon's applied authority.
  const initialParentSelectionRegistration = hookRuntime.openedWithoutConnectedServices?.()
    ? readAppliedParentConnectedServices({
      sessionId: currentLifecycleSession.sessionId, runnerPid: process.pid,
      agentId: policyAgentId, initialEmpty: true,
    }, { signal: startupRegistrationLifetime.signal }).catch(() => ({ status: 'unavailable' as const })).then((result) => {
      logger.infoFile(`${config.uiLogPrefix} Startup parent selection registration`, {
        status: result.status,
        durationMs: Math.round(performance.now() - parentRegistrationStartedAt),
      });
    })
    : Promise.resolve();
  if (typeof hookRuntime.setOnPromptDeliveryOutcome !== 'function') {
    throw new Error(
      'An admitted host Session runtime must provide the canonical provider delivery outcome port',
    );
  }
  const { turnRequester } = permissionModeState;
  const startOwnTurn = (whose: ReturnType<typeof turnRequester.typedInTerminal>) => {
    const { sessionId } = currentLifecycleSession;
    const starterDepth = currentLifecycleSession.getWorkDepth?.();
    const permissionMode = permissionModeState.getCurrentPermissionMode() ?? initialPermissionMode;
    return { ...whose,
      // As a message from the App: what this turn sends on has at most the Session's current mode.
      causalPermissionAuthority: { kind: 'admittedSessionInputV1' as const, admittedPermissionCeiling: parseAgentPermissionIntentV1Alias(permissionMode) ?? 'default' },
      ...(starterDepth === undefined ? {} : { agentStartCaller: { kind: 'session' as const, sessionId, starterDepth, turnDepth: 0 } }) };
  };
  hookRuntime.setSelfStartedTurnLimit?.(turnRequester.limit, turnId => startOwnTurn(turnRequester.typedInTerminal(turnId)), async turnId => {
    const whose = await turnRequester.withoutCause(turnId);
    return whose && startOwnTurn(whose);
  });
  connectedServiceApplicationSettledHandler =
    typeof hookRuntime.connectedServiceApplicationSettled === 'function'
      ? hookRuntime.connectedServiceApplicationSettled.bind(hookRuntime)
      : null;
  if (await terminalizeBeforeAgentAdmission()) return;
  const unbindProviderInputOutcome = bindSessionProviderInputOutcome({
    runtime: hookRuntime,
    observe: observeProviderInputOutcome,
    wakePendingMaterialization: () => currentLifecycleSession.wakePendingMaterialization?.(),
  });
  let runtimeModelsPublisher:
    | ReturnType<typeof createSessionRuntimeModelsPublisher>
    | null = null;
  let runtimeModesPublisher: ReturnType<typeof createSessionRuntimeModesPublisher> | null = null;
  const disposeRuntimeModelsPublisher = (): void => {
    runtimeModelsPublisher?.dispose();
    runtimeModesPublisher?.dispose();
  };
  const initialActiveSelection = resolveHostActiveModelSelection({
    agentTargetKey: modelTargetKey,
    runtimeSelection: startupSeed.modelSelection ?? undefined,
  });
  const initialConnectedAccountSelection = startupSeed.modelSelection?.v === 2
    && startupSeed.modelSelection.ref.source === 'connected_account' ? startupSeed.modelSelection.ref : undefined;
  const activeProviderBindingHandoff =
    admittedProviderBindingHandoff ?? providerBindingHandoff;
  if (activeProviderBindingHandoff) {
    assertProviderBindingHandoffMatchesSelection({
      selection: initialActiveSelection,
      connectedAccountSelection: initialConnectedAccountSelection,
      handoff: activeProviderBindingHandoff,
    });
  } else if ((initialActiveSelection.providerConnectionId !== null || initialConnectedAccountSelection)
    && !hookRuntime.readAppliedTeamCredentialModel?.()) {
    throw providerBindingLaunchFailure('provider_materialization_failed', 'Provider-bound model selection requires a validated provider binding handoff');
  }
  const initialActiveTargetBasis: AuthorizedSessionModelTransitionTarget = {
    selection: initialActiveSelection,
    ...(activeProviderBindingHandoff?.selection ? { connectedAccountSelection: activeProviderBindingHandoff.selection }
      : initialConnectedAccountSelection ? { connectedAccountSelection: initialConnectedAccountSelection } : {}),
    ...(activeProviderBindingHandoff?.connectedAccountBinding ? { connectedAccountBinding: activeProviderBindingHandoff.connectedAccountBinding } : {}),
    ...(hookRuntime.readAppliedTeamCredentialModel
      ? { readAppliedTeamCredentialModel: hookRuntime.readAppliedTeamCredentialModel.bind(hookRuntime) }
      : {}),
    policy: 'live',
    providerBinding: activeProviderBindingHandoff
      ? activeProviderBindingHandoff.providerBinding ?? projectAgentSessionProviderBindingV1({
          metadata: activeProviderBindingHandoff.sessionBindingMetadata,
          materialization: activeProviderBindingHandoff.materialization,
        })
      : null,
    sessionBindingMetadata:
      activeProviderBindingHandoff?.sessionBindingMetadata ?? null,
    runtimeBindingBasis:
      activeProviderBindingHandoff?.sessionBindingMetadata?.runtimeBindingBasis
      ?? null,
    // The exact launch handoff already admitted Connected Account custody.
    // The canonical authorizer binds native and external Provider route proofs.
    revalidateBeforeEffect: async () => true,
  };
  const createActiveSelectionFact = (
    target: AuthorizedSessionModelTransitionTarget,
    source: SessionActiveModelSelection['source'],
  ): SessionActiveModelSelection | null =>
    runnerProcessIdentity
      ? createSessionActiveModelSelection({
          selection: target.selection,
          source,
          runner: runnerProcessIdentity,
          teamCredentialModel: hookRuntime.readAppliedTeamCredentialModel && !target.connectedAccountSelection
            && target.selection.providerConnectionId === null
            ? hookRuntime.readAppliedTeamCredentialModel() : null,
          connectedAccountSelection: target.connectedAccountSelection,
        })
      : null;
  let adoptedModelSelection = startupSeed.modelSelection;
  let lastAcceptedModelIntentUpdatedAt = startupSeed.modelSelection?.updatedAt ?? 0;
  let permissionModeAuthoritativelyAdopted =
    startupSeed.permissionModeSource !== 'fallback';
  let runtimeOverrideInitialSyncComplete = false;
  let permissionModeTimestampCommitPending = false;
  const publishRuntimeOverrides = (): void => {
    if (
      !runtimeOverrideInitialSyncComplete
      || !permissionModeAuthoritativelyAdopted
      || permissionModeTimestampCommitPending
    ) return;
    config.startupBootstrap?.writeRuntimeOverrides?.({
      permissionMode:
        permissionModeState.getCurrentPermissionMode()
        ?? startupSeed.permissionMode,
      permissionModeUpdatedAt:
        permissionModeState.getCurrentPermissionModeUpdatedAt()
        || startupSeed.permissionModeUpdatedAt,
      modelSelection: adoptedModelSelection,
    });
  };
  const daemonModelTransitionAuthorizer =
    deps.daemonModelTransitionAuthorizer;
  // An Agent that contributes no bundled model config keeps the live policy.
  const policyAgentModelConfig = getAgentModelConfig(policyAgentId);
  const authorizeModelTransition = createSessionModelTransitionAuthorizer({
    signal: startupRegistrationLifetime.signal,
    get sessionId() { return session.sessionId; },
    machineId,
    agentId: policyAgentId,
    agentTargetKey: modelTargetKey,
    nativeModelApplyPolicy: policyAgentModelConfig
      ? resolveNativeAgentModelApplyPolicy(policyAgentModelConfig)
      : 'live',
    readActiveTarget: () =>
      modelTransitionCoordinator?.readActiveTarget()
      ?? initialActiveTargetBasis,
    ...(daemonModelTransitionAuthorizer
      ? { authorizeProviderTarget: daemonModelTransitionAuthorizer }
      : {}),
  });
  const initialActiveTarget =
    authorizeModelTransition.bindCurrentAuthorizationProof(
      initialActiveTargetBasis,
    );
  // Startup configuration admits the route; it does not observe execution.
  let latestExactActiveSelectionFact: SessionActiveModelSelection | null = null;
  // While the Session starts, its first models save carries the confirmed model too.
  let firstModelsSaveAhead = false;
  const modelMutationAccountCredentials = runtimeAuthority.scope === 'account' ? runtimeAuthority.accountCredentials : null;
  const modelMutationAccountId = modelMutationAccountCredentials ? readAccountIdFromToken(modelMutationAccountCredentials.token) : null;
  modelMutationScope = modelMutationAccountId ? {
    serverId: modelMutationAccountCredentials?.requesterSessionCredentialScope?.serverId ?? configuration.activeServerId,
    accountId: modelMutationAccountId,
    sessionId: session.sessionId,
  } : undefined;
  const writeActiveModelFacts = async (
    target: AuthorizedSessionModelTransitionTarget,
    activeSelectionV1: SessionActiveModelSelection | null,
  ): Promise<void> => {
    await writeSessionOwnerRuntimeFacts({
      session: modelTransitionMetadataSession,
      facts: { activeModel: {
        modelId: target.selection.modelId,
        activeSelectionV1,
        sessionBindingMetadata: target.sessionBindingMetadata,
      } },
      writeLocally: () => modelTransitionMetadataSession.updateMetadataAsCurrentPublisher((current) =>
        applyActiveModelFacts(current, target, policyAgentId, activeSelectionV1)),
      publishToDaemon: publishOwnerRuntimeFacts,
    });
  };
  const readObservedModelId = (snapshot: AgentSessionModelsSnapshot | undefined): string | null =>
    snapshot?.currentModelEvidence === 'request_ack'
      ? null
      : readNonBlankOpaqueIdentifier(snapshot?.currentModelId);
  // Where nobody on this computer can write the owner's record, this process keeps the Session's model choice.
  let heldModelIntent: Metadata | null = null;
  modelTransitionCoordinator = createSessionModelTransitionCoordinator({
    runId: sessionTag,
    agentTargetKey: modelTargetKey,
    get ownerScope() { return modelMutationScope; },
    initialActiveTarget,
    initialActiveTargetConfirmed: false,
    conversation: { agentId: policyAgentId, hasMessages: sessionIsNew === false
      && (currentLifecycleSession.getLastObservedMessageSeq?.() ?? 0) > 0 },
    readModelSelectionIntent: () => {
      const metadata = heldModelIntent ?? currentLifecycleSession.getMetadataSnapshot();
      const typedIntent = readSessionModelSelectionV2FromMetadata(metadata);
      if (typedIntent) return typedIntent;
      if (metadata?.modelSelectionIntentV2 !== undefined) return null;
      const intent = resolveModelSelectionIntentFromSessionMetadata(metadata, modelTargetKey);
      if (intent) return intent.selection ? { v: 1, updatedAt: intent.updatedAt, ref: intent.selection } : null;
      // A protected runner receives the admitted launch selection but cannot
      // read the owner envelope where that intent was committed.
      return currentLifecycleSession.canWriteOwnerMetadata() ? null : startupSeed.modelSelection;
    },
    startedInTerminal: runtimeOpts.startedBy === 'terminal',
    getRuntimeLifetimeSignal: () => runtime.getRuntimeLifetimeSignal?.(),
    startLeftAccountOut: () => startLeftSignInOut || hasConnectedAccountSuppressedBy(currentLifecycleSession.getMetadataSnapshot()?.connectedServices,
      initialActiveTargetBasis.runtimeBindingBasis?.agentSupport.authIsolation.suppressConnectedServiceIds ?? []),
    isCurrentRun: () => modelTransitionOwnerCurrent,
    checkCurrentPublisherAuthority:
      checkCurrentModelPublisherAuthority,
    authorize: authorizeModelTransition,
    publishIntent: async (selection, expected, requiredBefore) => {
      const modelIntent = { selection, ...(expected ? { expected } : {}), ...(requiredBefore ? { requiredBefore } : {}),
        notBefore: lastAcceptedModelIntentUpdatedAt + 1 };
      let state: Readonly<{ accepted: boolean; updatedAt: number | null }> = { accepted: false, updatedAt: null };
      const written = await writeSessionOwnerRuntimeFacts({
        session: modelTransitionMetadataSession,
        facts: { modelIntent },
        writeLocally: async () => {
          const candidate = createSessionModelIntentCandidate(modelIntent, modelMutationScope);
          await modelTransitionMetadataSession.updateMetadataAsCurrentPublisher(candidate.update);
          state = candidate.readState();
        },
        publishToDaemon: publishOwnerRuntimeFacts && (async facts => {
          const receipt = await publishOwnerRuntimeFacts(facts);
          if (receipt?.modelIntent) state = receipt.modelIntent;
        }),
      });
      if (written === 'not_kept') {
        if (requiredBefore) throw new Error('exact_model_mutation_requires_owner_record');
        const candidate = createSessionModelIntentCandidate(modelIntent, modelMutationScope);
        heldModelIntent = candidate.update(heldModelIntent ?? currentLifecycleSession.getMetadataSnapshot() ?? {} as Metadata);
        state = candidate.readState();
      }
      if (state.accepted && state.updatedAt !== null) {
        lastAcceptedModelIntentUpdatedAt = Math.max(
          lastAcceptedModelIntentUpdatedAt,
          state.updatedAt,
        );
      }
      return {
        accepted: state.accepted,
        updatedAt: state.updatedAt ?? lastAcceptedModelIntentUpdatedAt,
        ...(written === 'not_kept' ? { unsaved: true as const } : {}),
      };
    },
    applyRuntime: async (target) => {
      if (
        target.selection.providerConnectionId !== null
        && target.providerBinding === null
      ) {
        return {
          status: 'unsupported',
          reason: 'authorized_provider_binding_unavailable',
        };
      }
      const outcome = await hookRuntime.updateSessionRuntimeConfig({
        modelId: target.selection.modelId,
        modelSelectionSource: resolveModelSelectionSource({
          selection: target.selection,
          metadata: heldModelIntent ?? session.getMetadataSnapshot(),
          launchSelection: startupSeed.modelSelection,
        }),
        ...(target.providerBinding
          ? { providerBinding: target.providerBinding }
          : {}),
      });
      return mapRuntimeConfigUpdateOutcomeToSessionModelTransitionApplyResult(
        outcome,
      );
    },
    publishActive: async (target, evidence = 'runtime_apply') => {
      const activeSelectionV1 = evidence === 'retained'
        ? latestExactActiveSelectionFact
        : evidence === null ? null : createActiveSelectionFact(target, evidence);
      const publishActive = () => writeActiveModelFacts(target, activeSelectionV1);
      let unansweredSave: Readonly<{ error: unknown }> | null = null;
      try {
        if (runtimeModelsPublisher) {
          await runtimeModelsPublisher.publishActiveSelection({
            selection: target.selection,
            activeSelectionV1,
            publishActive,
          });
        } else if (!firstModelsSaveAhead) {
          await publishActive();
        }
      } catch (error) {
        if (
          typeof (error as { code?: unknown } | null)?.code === 'string'
          && (error as { code: string }).code
            === 'session_publisher_authority_lost'
        ) {
          modelTransitionOwnerCurrent = false;
        }
        if (!classifyServerEndpointError(error).retryable) throw error;
        // The Agent runs this model whether or not the Home could save it.
        unansweredSave = { error };
      }
      latestExactActiveSelectionFact = activeSelectionV1;
      if (evidence !== 'runtime_readback' && evidence !== 'retained') {
        const retainedTypedIntent = readSessionModelSelectionV2FromMetadata(heldModelIntent ?? modelTransitionMetadataSession.getMetadataSnapshot());
        const ref = retainedTypedIntent?.ref;
        const matchesAppliedSource = ref?.source === 'connected_account' || target.connectedAccountSelection
          ? areConnectedAccountSessionModelRefsEqual(
              ref?.source === 'connected_account' ? ref : null, target.connectedAccountSelection,
            )
          : retainedTypedIntent !== null
            && ref?.agentTargetKey === target.selection.agentTargetKey
            && ref.modelId === target.selection.modelId
            && readSessionModelSelectionProviderConnectionId(retainedTypedIntent) === target.selection.providerConnectionId;
        const updatedAt = lastAcceptedModelIntentUpdatedAt || Date.now();
        adoptedModelSelection = matchesAppliedSource ? retainedTypedIntent
          : target.connectedAccountSelection
            ? createPersonalSessionModelSelection(target.connectedAccountSelection, updatedAt)
            : SessionModelSelectionV1Schema.parse({ v: 1, updatedAt, ref: target.selection });
        publishRuntimeOverrides();
      }
      if (unansweredSave) throw unansweredSave.error;
    },
    revokeActiveSelectionProof: async (selection) => {
      const revokesPublishedSelection = Boolean(
        latestExactActiveSelectionFact
        && latestExactActiveSelectionFact.selection.agentTargetKey
          === selection.agentTargetKey
        && latestExactActiveSelectionFact.selection.providerConnectionId
          === selection.providerConnectionId
        && latestExactActiveSelectionFact.selection.modelId
          === selection.modelId
      );
      if (revokesPublishedSelection) {
        latestExactActiveSelectionFact = null;
      }
      if (runtimeModelsPublisher) {
        await runtimeModelsPublisher.releaseActiveSelectionAuthority({
          selection,
        });
        return;
      }
      const activeTarget =
        modelTransitionCoordinator?.readActiveTarget()
        ?? initialActiveTarget;
      if (
        !revokesPublishedSelection
        && (activeTarget.selection.agentTargetKey !== selection.agentTargetKey
          || activeTarget.selection.providerConnectionId !== selection.providerConnectionId
          || activeTarget.selection.modelId !== selection.modelId)
      ) {
        return;
      }
      await writeActiveModelFacts(activeTarget, null);
    },
    fencePromptAdmission: async (epochId) => {
      modelTransitionAdmissionFenced = true;
      await inputConsumer.enforceProviderInputAdmission({
        kind: 'action_required',
        reason: 'generation_pending',
        serviceId: 'host-runtime',
        groupId: 'model-transition',
        epochId,
      });
    },
    clearPromptAdmission: async (epochId) => {
      const result = await inputConsumer.clearProviderInputAdmission({
        serviceId: 'host-runtime',
        groupId: 'model-transition',
        epochId,
      });
      if (result.status !== 'cleared') {
        throw new Error('Model transition input admission fence could not be cleared');
      }
      modelTransitionAdmissionFenced = false;
    },
    transferPromptAdmission: async (epochId, dispatchOpts) => {
      const result = await inputConsumer.runProviderInputDispatchFromAdmission({
        admission: {
          kind: 'action_required',
          reason: 'generation_pending',
          serviceId: 'host-runtime',
          groupId: 'model-transition',
          epochId,
        },
        ...dispatchOpts,
      });
      modelTransitionAdmissionFenced = false;
      return result;
    },
    readRuntimeModelId: () => readObservedModelId(hookRuntime.models?.read()),
    ...(hookRuntime.models
      ? {
          subscribeRuntimeModelChanges: (
            handler: (currentModelId?: string | null, committedNativeSelection?: boolean) => void,
          ) =>
            {
              const subscription = hookRuntime.models!.subscribe((snapshot) =>
                handler(readObservedModelId(snapshot), snapshot.currentModelEvidence === 'provider_selection_committed'));
              return () => subscription.dispose();
            },
        }
      : {}),
  });
  runtimeForInFlightSteer = hookRuntime;
  bindAgentRuntimeActivityProducer(session.sessionId);

  const completeClaimedSessionAuthorityPreparation = async (
    claimedSession: ApiSessionClient,
    publisherAuthority: StartupSessionPublisherAuthorityClaimResult,
  ): Promise<StartupSessionPublisherAuthorityClaimResult> => {
    const previousMetadataSession = modelTransitionMetadataSession;
    modelTransitionMetadataSession = claimedSession;
    try {
      if (publisherAuthority.status === 'unsupported') {
        return publisherAuthority;
      }
      firstModelsSaveAhead = !runtimeModelsPublisher && !!hookRuntime.models && claimedSession.canWriteOwnerMetadata();

      const freshTypedIntent = readSessionModelSelectionV2FromMetadata(claimedSession.getMetadataSnapshot());
      const freshLegacyIntent = freshTypedIntent ? null
        : resolveModelSelectionIntentFromSessionMetadata(
          claimedSession.getMetadataSnapshot(),
          modelTargetKey,
        );
      const freshSelection = freshTypedIntent ? resolveHostActiveModelSelection({
        agentTargetKey: modelTargetKey, runtimeSelection: freshTypedIntent,
      }) : freshLegacyIntent?.selection;
      const freshUpdatedAt = freshTypedIntent?.updatedAt ?? freshLegacyIntent?.updatedAt;
      if (freshUpdatedAt !== undefined) {
        lastAcceptedModelIntentUpdatedAt = Math.max(
          lastAcceptedModelIntentUpdatedAt,
          freshUpdatedAt,
        );
        if (freshSelection) {
          const selection = freshSelection;
          adoptedModelSelection = freshTypedIntent ?? SessionModelSelectionV1Schema.parse({
            v: 1,
            updatedAt: freshUpdatedAt,
            ref: selection,
          });
          await traceStartupAuthority('model_intent_reconciliation', claimedSession, async () => {
            const result = await modelTransitionCoordinator!.submit(freshTypedIntent?.ref ?? selection, {
              source: 'metadata',
              reuseInitialAdmission: true,
            });
            // Another model picked while this process was starting may need the Agent
            // reopened. It stays armed and the first message applies it.
            if (!result.ok && !(result.status === 'restart_required' && result.reason === undefined)) {
              const { originalCode } = readSessionPreparationFailureDiagnostic({ code: result.reason });
              const code = originalCode === 'unknown' ? 'agent_startup_model_reconciliation_failed' : originalCode;
              logger.infoFile(`${config.uiLogPrefix} Startup model intent refused`, {
                sessionId: claimedSession.sessionId,
                requestedModelId: selection.modelId,
                observedModelId: readObservedModelId(hookRuntime.models?.read()),
                status: result.status,
                code,
              });
              throw Object.assign(new Error(`Startup model intent reconciliation failed: ${result.status}`), {
                code,
                ...(result.failureCause ? { failureCause: result.failureCause } : {}),
              });
            }
          });
        }
      }

      await traceStartupAuthority('active_model_readback', claimedSession,
        () => modelTransitionCoordinator!.reconcileRuntimeModel());
      const writesOwnerMetadata = claimedSession.canWriteOwnerMetadata();
      if (writesOwnerMetadata) {
        const activeTarget =
          modelTransitionCoordinator!.readActiveTarget();
        const activeSelection = latestExactActiveSelectionFact;
        const initialModes = runtimeModesPublisher ? undefined : hookRuntime.modes?.read();
        const applyInitialMetadata = (metadata: Metadata): Metadata => initialModes
          ? applySessionRuntimeModes(metadata, config.policyAgentId, initialModes)
          : metadata;
        if (!runtimeModelsPublisher && hookRuntime.models) {
          runtimeModelsPublisher = createSessionRuntimeModelsPublisher({
            agentId: config.policyAgentId,
            agentTargetKey: modelTargetKey,
            runnerProcessIdentity,
            initialActiveSelection: activeSelection,
            initialActiveTarget: activeTarget,
            applyInitialMetadata,
            session: currentLifecycleSession,
            source: hookRuntime.models,
          });
        } else if (!activeSelection) {
          await traceStartupAuthority('active_model_facts', claimedSession,
            () => claimedSession.updateMetadataAsCurrentPublisher((current) =>
              applyInitialMetadata(applyActiveModelFacts(current, activeTarget, policyAgentId, null))));
        }
        if (runtimeModelsPublisher) {
          const publisher = runtimeModelsPublisher;
          await traceStartupAuthority('models_publication', claimedSession, () => publisher.flush());
        }
      } else if (publishOwnerRuntimeFacts && initialActiveTarget.sessionBindingMetadata
        && modelTransitionCoordinator!.readActiveTarget() === initialActiveTarget
        && latestExactActiveSelectionFact === null) {
        // The protected runner supplies an admitted binding even before the
        // coordinator confirms an applied model.
        await traceStartupAuthority('active_model_facts', claimedSession, () =>
          writeActiveModelFacts(initialActiveTarget, null));
      }
      if (!runtimeModesPublisher && hookRuntime.modes && (writesOwnerMetadata
        || (publishOwnerRuntimeFacts && claimedSession.hasOwnerMetadataAuthority()))) {
        runtimeModesPublisher = createSessionRuntimeModesPublisher({
          agentId: config.policyAgentId,
          session: currentLifecycleSession,
          source: hookRuntime.modes,
          ...(!writesOwnerMetadata && publishOwnerRuntimeFacts ? {
            publishToDaemon: async snapshot => {
              await publishOwnerRuntimeFacts({
                nativeModes: { ...snapshot, agentId: config.policyAgentId, modes: snapshot.modes && [...snapshot.modes] },
              });
            },
          } : {}),
        });
      }
      if (runtimeModesPublisher) {
        const publisher = runtimeModesPublisher;
        await traceStartupAuthority('modes_publication', claimedSession, () => publisher.flush());
      }
      return publisherAuthority;
    } finally {
      firstModelsSaveAhead = false;
      modelTransitionMetadataSession = previousMetadataSession;
    }
  };

  const claimedSession = claimedSessionForAuthorityPreparation;
  const preparation = claimedSessionAuthorityPreparation;
  if (!claimedSession || !preparation) {
    throw new Error('Session runtime startup requires established Session custody');
  }
  await completeClaimedSessionAuthorityPreparation(
    claimedSession,
    await preparation,
  );
  modelTransitionRpc.settle(modelTransitionCoordinator);
  recordStartupPhase('model_authority_publication');
  const initialGoal = readInitialGoalFromEnv();
  if (initialGoal) {
    startupCoordinatorStart = async () => {
      if (typeof nativeRuntime?.setGoal !== 'function') {
        throw new Error('Initial goal control is unavailable for the opened Agent runtime');
      }
      const goalOptions = {
        ...(initialGoal.status && initialGoal.status !== 'active' && initialGoal.status !== 'pending'
          ? { status: initialGoal.status }
          : {}),
        ...('tokenBudget' in initialGoal ? { tokenBudget: initialGoal.tokenBudget } : {}),
      };
      turnRequester.goalSet();
      const result = await nativeRuntime.setGoal(
        initialGoal.objective,
        Object.keys(goalOptions).length > 0 ? goalOptions : undefined,
      );
      if (result && typeof result === 'object' && (
        ('ok' in result && result.ok === false)
        || ('status' in result && ['unavailable', 'unsupported', 'rejected'].includes(String(result.status)))
      )) {
        throw new Error('Initial goal was refused by the opened Agent runtime');
      }
      clearInitialGoalFromEnv();
    };
  }

  let runtimeReplacementEpoch = 0;
  let activeRuntimeReplacementEpoch: string | null = null;
  const clearRuntimeReplacementAdmission = async (epochId: string) => {
    const result = await inputConsumer.clearProviderInputAdmission({
      serviceId: 'host-runtime', groupId: 'primary-runtime', epochId,
    });
    if (result.status === 'cleared' && activeRuntimeReplacementEpoch === epochId) {
      activeRuntimeReplacementEpoch = null;
    }
    return result;
  };
  const admitSuccessorProviderBindingHandoff = async (
    handoff: ProviderBindingLaunchHandoffV1,
  ): Promise<void> => {
    const coordinator = modelTransitionCoordinator;
    if (!coordinator) {
      throw new Error('Runtime replacement requires an active model transition coordinator');
    }
    const activeTarget = coordinator.readReplacementTarget();
    assertProviderBindingHandoffMatchesSelection({
      selection: activeTarget.selection,
      connectedAccountSelection: activeTarget.connectedAccountSelection ?? undefined,
      handoff,
    });
    const admittedTarget = authorizeModelTransition.bindCurrentAuthorizationProof({
      selection: activeTarget.selection,
      ...(handoff.selection ? { connectedAccountSelection: handoff.selection } : {}),
      ...(handoff.connectedAccountBinding ? { connectedAccountBinding: handoff.connectedAccountBinding } : {}),
      policy: activeTarget.policy,
      providerBinding: handoff.providerBinding ?? projectAgentSessionProviderBindingV1({
        metadata: handoff.sessionBindingMetadata,
        materialization: handoff.materialization,
      }),
      sessionBindingMetadata: handoff.sessionBindingMetadata ?? null,
      runtimeBindingBasis:
        handoff.sessionBindingMetadata?.runtimeBindingBasis ?? null,
      revalidateBeforeEffect: async () => true,
    });
    await coordinator.admitReplacementTarget(admittedTarget);
  };
  hookRuntime.setRuntimeReplacementLifecycle?.({
    readPersonalModelSelection: () => modelTransitionCoordinator?.readReplacementPersonalModelSelection(),
    beforeReplacement: async () => {
      const epochId = `runtime-replacement:${++runtimeReplacementEpoch}`;
      activeRuntimeReplacementEpoch = epochId;
      await inputConsumer.enforceProviderInputAdmission({
        kind: 'action_required',
        reason: 'generation_pending',
        serviceId: 'host-runtime',
        groupId: 'primary-runtime',
        epochId,
      });
      try {
        await agentRuntimeActivityBinding?.revoke();
      } catch (error) {
        if (runtimeActivityApplicability === 'supported') {
          bindAgentRuntimeActivityProducer(session.sessionId);
        }
        await clearRuntimeReplacementAdmission(epochId).catch(() => {
          logger.debug(
            `${config.uiLogPrefix} Runtime replacement admission restore failed after Activity publication rejection`,
            {
              error: 'runtime_replacement_admission_restore_failed',
            },
          );
          return null;
        });
        throw error;
      }
    },
    onSuccessorProviderBindingAdmitted:
      admitSuccessorProviderBindingHandoff,
    onSuccessorBound: () => {
      bindAgentRuntimeActivityProducer(session.sessionId);
    },
    onSuccessorUsable: async () => {
      const epochId = activeRuntimeReplacementEpoch;
      if (!epochId) return;
      await runtimeActivityProjection?.reofferCurrentSnapshot();
      const result = await clearRuntimeReplacementAdmission(epochId);
      if (result.status !== 'cleared') {
        throw new Error('Runtime replacement input admission could not be reopened for the exact successor epoch');
      }
    },
    onReplacementFailed: async () => {
      const epochId = activeRuntimeReplacementEpoch;
      if (!epochId) return;
      // Release this replacement's gate so new input can enter the loop's
      // native-lifetime recovery. Activity remains unknown until a successor binds.
      try {
        const result = await clearRuntimeReplacementAdmission(epochId);
        if (result.status !== 'cleared') {
          throw new Error('Runtime replacement input admission could not be reopened after failure');
        }
      } catch (error) {
        logger.infoFile('[HostSessionRuntime] Failed replacement admission could not be released', {
          code: 'runtime_replacement_admission_restore_failed',
        });
        throw error;
      }
    },
  });
  runtimeForSessionRollback = nativeRuntime;
  // A Session-key-only runner reads its capability selection through its daemon and sends marker writes there.
  // Without a launch read there is no applied baseline, so the synchronizer keeps today's behavior.
  const readCapabilitySelectionFacts = !currentLifecycleSession.canWriteOwnerMetadata() && publishOwnerRuntimeFacts
    && protectedRequesterLaunch?.projection.sessionId === currentLifecycleSession.sessionId
    ? daemonTurnContributionsBridge?.readAdmittedFacts : undefined;
  const readCapabilitySelectionOwnerMetadata = readCapabilitySelectionFacts
    ? async (signal: AbortSignal) => {
      const facts = await readCapabilitySelectionFacts({ kind: 'capability_selection' }, signal)
        .catch((error: unknown) => {
          signal.throwIfAborted();
          logger.debug('[HostSessionRuntime] Capability selection read unavailable', { error: String(error) });
          return null;
        });
      return facts?.kind === 'capability_selection' ? facts.metadata : null;
    } : undefined;
  const capabilitySelectionInitialOwnerMetadata = readCapabilitySelectionOwnerMetadata
    ? await readCapabilitySelectionOwnerMetadata(startupRegistrationLifetime.signal) : null;
  const capabilitySelectionAgentFacts = (await capabilityApplyAgentFacts)(
    { runtimeDescriptorV1: openedRuntimeDescriptor ?? runtimeOpts.runtimeDescriptorV1 });
  const unsubscribeRuntimePublication = subscribeSessionRuntimePublicationToMetadata({
    session: currentLifecycleSession,
    sessionState: sessionStateBridge.engine,
    runtime,
    providerSessionMetadataKey: config.providerSessionMetadataKey,
    publishOwnerMetadata: currentLifecycleSession.canWriteOwnerMetadata(),
    ...(daemonOpenIdentityPublication ? { daemonOpenIdentityPublication } : {}),
    readDaemonIdentityPublication: () => daemonIdentityPublication,
    readSavedProviderSessionId,
    ...(publishOwnerRuntimeFacts ? { publishOwnerRuntimeFacts } : {}),
    observeOwnConversation: ({ providerSessionId, source }) => currentLifecycleSession.setOwnConversationAddress?.({
      agentId: policyAgentId, remoteSessionId: providerSessionId, source, ...(agentRunsAsAnotherUser ? { agentRunsAsAnotherUser } : {}) }),
    capabilitySelection: capabilitySelectionAgentFacts,
    resolveCapabilitySelectionForDescriptor: async descriptor => (await capabilityApplyAgentFacts)({ runtimeDescriptorV1: descriptor }),
  });
  runtimePublicationMetadata = unsubscribeRuntimePublication;
  async function readAppliedChildSelection(
    options?: Parameters<ExecutionRunAppliedParentSelectionReader>[0],
  ): Promise<ExecutionRunAppliedParentSelection> {
    const unavailable = (
      reason: 'model_coordinator_unavailable' | 'model_transition_unavailable'
        | 'native_applied_selection_unavailable' | 'team_model_mismatch'
        | 'connected_services_read_failed' | 'connected_services_unavailable' | 'session_retired',
      transition?: Readonly<{
        phase: 'before_connected_services' | 'after_connected_services';
        reason: SessionAppliedModelTransitionUnavailableReason;
      }>,
      result: Extract<ExecutionRunAppliedParentSelection, { status: 'unavailable' }> = { status: 'unavailable' },
    ): ExecutionRunAppliedParentSelection => {
      logger.infoFile(`${config.uiLogPrefix} Applied parent selection unavailable`, {
        sessionId: currentLifecycleSession.sessionId, runnerPid: process.pid, reason,
        ...(transition ? { transitionPhase: transition.phase, transitionReason: transition.reason } : {}),
      });
      return result;
    };
    await initialParentSelectionRegistration;
    if (!modelTransitionCoordinator) return unavailable('model_coordinator_unavailable');
    if (hookRuntime.readAppliedTeamCredentialModel?.()?.deliveryMode === 'direct') return { status: 'unavailable', reason: 'direct_custody' };
    const before = await modelTransitionCoordinator.readChildStartTarget(options);
    if (before.status !== 'applied') return unavailable('model_transition_unavailable', {
      phase: 'before_connected_services', reason: before.reason,
    }, { status: 'unavailable', ...(before.failureCause ? { failureCause: before.failureCause } : {}) });
    const appliedTarget = before.target;
    const teamCredentialModel = hookRuntime.readAppliedTeamCredentialModel?.();
    if (teamCredentialModel?.deliveryMode === 'direct') return { status: 'unavailable', reason: 'direct_custody' };
    if (teamCredentialModel === undefined) return unavailable('native_applied_selection_unavailable');
    if (teamCredentialModel && teamCredentialModel.modelId !== appliedTarget.selection.modelId) return unavailable('team_model_mismatch');
    const modelSelection = appliedTarget.connectedAccountSelection ?? appliedTarget.selection;
    const connected = await readAppliedParentConnectedServices({
      sessionId: currentLifecycleSession.sessionId, runnerPid: process.pid, agentId: policyAgentId,
    }, { signal: startupRegistrationLifetime.signal }).catch(() => null);
    if (startupRegistrationLifetime.signal.aborted) return unavailable('session_retired');
    if (!modelTransitionCoordinator) return unavailable('model_coordinator_unavailable');
    // A Session still starting may report its model anew meanwhile; the same wait applies.
    const after = await modelTransitionCoordinator.readChildStartTarget(options);
    if (after.status !== 'applied') return unavailable('model_transition_unavailable', {
      phase: 'after_connected_services', reason: after.reason,
    }, { status: 'unavailable', ...(after.failureCause ? { failureCause: after.failureCause } : {}) });
    // The Session's choice changed during this read: answer with the new one.
    if (after.target !== appliedTarget
      || JSON.stringify(hookRuntime.readAppliedTeamCredentialModel?.()) !== JSON.stringify(teamCredentialModel)) return await readAppliedChildSelection(options);
    if (connected === null) return unavailable('connected_services_read_failed');
    if (connected.status !== 'applied') return unavailable('connected_services_unavailable', undefined, connected);
    const unknownNativeModel = !teamCredentialModel && modelSelection.modelId === 'default'
      && !isSessionModelRefSourceBound(modelSelection);
    const reasoningEffort = readSessionReasoningEffortChoice({
      metadata: currentLifecycleSession.getMetadataSnapshot(),
      ...(unknownNativeModel ? {} : { modelSelection }),
    });
    return {
      status: 'applied',
      backendTarget: runtimeOpts.backendTarget ?? { kind: 'backend', backendId: policyAgentId },
      modelId: unknownNativeModel ? null : modelSelection.modelId,
      // A child Run gets the pool or gateway and decides at its own start which account pays.
      ...(teamCredentialModel && !isSessionModelRefSourceBound(modelSelection) ? { teamCredentialModel } : unknownNativeModel ? {} : { modelSelection }),
      connectedServices: projectAppliedChildConnectedServices({
        applied: connected.connectedServices,
        suppressConnectedServiceIds: appliedTarget.runtimeBindingBasis?.agentSupport.authIsolation.suppressConnectedServiceIds ?? [],
        modelSelection, modelAccount: appliedTarget.connectedAccountBinding?.target, metadata: currentLifecycleSession.getMetadataSnapshot(),
      }),
      ...(reasoningEffort ? { reasoningEffort } : {}),
    };
  }
  if (nativeRuntime) {
    const runtimeAuthControl = nativeRuntime.runtimeAuth;
    const runtimeAuthControls = runtimeAuthControl
      ? adaptAgentSessionRuntimeAuthControl({
          apply: async (request) => {
            await initialParentSelectionRegistration;
            return await runtimeAuthControl.apply(request);
          },
          readIdentity: (request) => runtimeAuthControl.readIdentity(request),
        })
      : null;
    const showLateGoalFailure = (message: string): void => {
      void currentLifecycleSession.enqueueSessionEventCommitted({ type: 'message', message }, undefined, { awaitDelivery: false })
        .catch(() => logger.warn(`${config.uiLogPrefix} Goal event publication failed`));
    };
    currentLifecycleSession.setSessionRuntimeControls({
      readToolNormalizationSource: () => toolNormalizationSource,
      resolveAccountSettingsSnapshot: resolveSessionAccountSettingsSnapshot,
      managedHappierBinaryPath,
      readReferenceAction,
      readWidgetMentions,
      readPermissionHandler: () => permissionHandler,
      readCodingPromptBehavior: () => resolveFreshSessionSystemPrompt?.readCodingPromptBehavior?.() ?? null,
      ...(initialTerminalRemoteModeLoop?.openAgentTerminalPresentation
        ? { openAgentTerminalPresentation: initialTerminalRemoteModeLoop.openAgentTerminalPresentation }
        : {}),
      readEffectiveInputConfiguration: () => ({
        modelSelection: modelTransitionCoordinator?.readEffectiveModelSelection() ?? null,
        permissionMode: permissionModeState.getCurrentPermissionMode() ?? initialPermissionMode,
      }),
      readAppliedChildSelection,
      ...(readWorkflowInputPort() ? { withdrawWorkflowStepInput: async (input: Readonly<{ localInputId: string }>) => {
        if (!config.hostContextOnlyInput && await readWorkflowDispatchFact(input.localInputId, new AbortController().signal) === 'dispatched') {
          workflowStepWithdrawal.observeWorkflowStepDispatched(input);
        }
        return workflowStepWithdrawal.withdrawWorkflowStepInput(input);
      } } : {}),
      ...(daemonTurnContributionsBridge
        ? {
            resolveComposerReference: async (input) =>
              await daemonTurnContributionsBridge.resolveComposerReference({
                sessionId: currentLifecycleSession.sessionId,
                ...input,
              }),
            resolveComposerAttachmentForDispatch: async (input) =>
              await daemonTurnContributionsBridge.resolveComposerAttachment(
                projectSessionComposerAttachmentDispatchInput(input, currentLifecycleSession.sessionId),
              ),
          }
        : {}),
      ...(nativeRuntime.managedProviderRunServices ? { managedProviderRunServices: nativeRuntime.managedProviderRunServices } : {}),
      ...(typeof nativeRuntime.prepareRunTeamCredentialProviderBinding === 'function'
        ? { prepareRunTeamCredentialProviderBinding: nativeRuntime.prepareRunTeamCredentialProviderBinding.bind(nativeRuntime) }
        : {}),
      ...(typeof nativeRuntime.readExecutionRunRolePolicy === 'function'
        ? { readExecutionRunRolePolicy: nativeRuntime.readExecutionRunRolePolicy.bind(nativeRuntime) } : {}),
      ...(typeof nativeRuntime.controlNativeSubagent === 'function'
        ? { controlNativeSubagent: nativeRuntime.controlNativeSubagent.bind(nativeRuntime) } : {}),
      ...(typeof nativeRuntime.manageSessionHooks === 'function'
        ? { manageSessionHooks: nativeRuntime.manageSessionHooks.bind(nativeRuntime) } : {}),
      ...(typeof nativeRuntime.refreshGoal === 'function' ? { refreshGoal: nativeRuntime.refreshGoal.bind(nativeRuntime) } : {}),
      ...(nativeRuntime.observeCloudTranscript ? { observeCloudTranscript: nativeRuntime.observeCloudTranscript } : {}),
      ...(typeof nativeRuntime.setGoal === 'function' ? { setGoal: async (...goal: Parameters<NonNullable<typeof nativeRuntime.setGoal>>) => {
        turnRequester.goalSet(goal[1]?.setter?.accountId);
        return await answerGoalDuringTurn(
          onWaitsForTurn => nativeRuntime.setGoal!(goal[0], { ...goal[1], onWaitsForTurn }), showLateGoalFailure);
      } } : {}),
      ...(typeof nativeRuntime.clearGoal === 'function' ? { clearGoal: async () => await answerGoalDuringTurn(
        onWaitsForTurn => nativeRuntime.clearGoal!({ onWaitsForTurn }), showLateGoalFailure) } : {}),
      ...(typeof nativeRuntime.listVendorPlugins === 'function' ? { listVendorPlugins: nativeRuntime.listVendorPlugins.bind(nativeRuntime) } : {}),
      ...(typeof nativeRuntime.listSkills === 'function' ? { listSkills: nativeRuntime.listSkills.bind(nativeRuntime) } : {}),
      readSkillDelivery: () => readAppliedSessionSkillDelivery({
        current: runnerSkills,
        initialDelivery: sessionRuntimeParams.skills,
        skillsDelivered,
      }),
      ...(typeof nativeRuntime.startInlineReview === 'function' ? { startInlineReview: nativeRuntime.startInlineReview.bind(nativeRuntime) } : {}),
      ...(typeof nativeRuntime.invalidateConnectedServiceAuthTransports === 'function'
        ? { invalidateConnectedServiceAuthTransports: nativeRuntime.invalidateConnectedServiceAuthTransports.bind(nativeRuntime) }
        : {}),
      ...(runtimeAuthControls
        ? runtimeAuthControls
        : {}),
      ...(typeof nativeRuntime.enableUsageLimitWaitResume === 'function' ? { enableUsageLimitWaitResume: nativeRuntime.enableUsageLimitWaitResume.bind(nativeRuntime) } : {}),
      ...(typeof nativeRuntime.cancelUsageLimitWaitResume === 'function' ? { cancelUsageLimitWaitResume: nativeRuntime.cancelUsageLimitWaitResume.bind(nativeRuntime) } : {}),
      ...(typeof nativeRuntime.checkUsageLimitRecoveryNow === 'function' ? { checkUsageLimitRecoveryNow: nativeRuntime.checkUsageLimitRecoveryNow.bind(nativeRuntime) } : {}),
      ...(typeof nativeRuntime.consumeUsageLimitResetCredit === 'function' ? { consumeUsageLimitResetCredit: nativeRuntime.consumeUsageLimitResetCredit.bind(nativeRuntime) } : {}),
      ...(typeof nativeRuntime.clearTerminalComposer === 'function' ? { clearTerminalComposer: nativeRuntime.clearTerminalComposer.bind(nativeRuntime) } : {}),
      ...(typeof nativeRuntime.interruptPendingInputAndRun === 'function'
        ? { interruptPendingInputAndRun: nativeRuntime.interruptPendingInputAndRun.bind(nativeRuntime) }
        : {}),
      ...(typeof nativeRuntime.readActiveTurnInputId === 'function'
        ? { readActiveTurnInputId: nativeRuntime.readActiveTurnInputId.bind(nativeRuntime) }
        : {}),
      ...(typeof nativeRuntime.readTurnStartingInputId === 'function'
        ? { readTurnStartingInputId: nativeRuntime.readTurnStartingInputId.bind(nativeRuntime) }
        : {}),
      ...(typeof nativeRuntime.readCurrentTurnAuthorityInput === 'function'
        ? { readCurrentTurnAuthorityInput: nativeRuntime.readCurrentTurnAuthorityInput.bind(nativeRuntime) }
        : {}),
      ...(nativeRuntime.explicitTurnCancellationSupported === false ? {} : {
        cancelActiveTurn: async (options?: Readonly<{ intent: 'stop' }>) => {
          if (options?.intent === 'stop') {
            if (!abortRequestedCallback) throw new Error('Session turn cancellation is unavailable');
            await abortRequestedCallback();
            return;
          }
          await nativeRuntime.cancelTurn();
        },
      }),
      ...(typeof nativeRuntime.handleUserMessage === 'function' ? { handleUserMessage: nativeRuntime.handleUserMessage.bind(nativeRuntime) } : {}),
    });
    await config.lifecycleHooks?.onRuntimeCreated?.({ session, runtime: nativeRuntime });
  }
  if (persistedTakeoverAdmission) {
    const publisherPrecondition = takeoverAdmissionPublisherPrecondition;
    if (!publisherPrecondition) {
      throw new Error('Takeover admission publisher authority was not established');
    }
    const reportPersistedTakeoverRuntimeBound =
      deps.reportPersistedTakeoverRuntimeBoundFn
      ?? ((correlation: HostPrivatePersistedTakeoverAdmission & Readonly<{
        publisherPrecondition: SessionMetadataPublisherPreconditionV1;
      }>) =>
        reportPersistedTakeoverRuntimeBoundViaDaemon({
          sessionId: currentLifecycleSession.sessionId,
          metadata: runtimeMetadata,
          correlation,
        }));
    await reportPersistedTakeoverRuntimeBound({
      ...persistedTakeoverAdmission,
      publisherPrecondition,
    });
    await session.activateDurableMutationDelivery();
  }
  // Activity publication waits for durable delivery, which takeover starts only
  // after the exact runtime binding is acknowledged.
  await runtimeActivityProjection.reofferCurrentSnapshot();
  const originalOnAfterStart = config.onAfterStart;
  config.onAfterStart = async (params) => {
    await originalOnAfterStart?.(params);
    await sessionStateMetadataObserver.mirrorCurrentDisplayTitle('reconciliation');
    runtimeOverrideInitialSyncComplete = true;
    publishRuntimeOverrides();
  };
  const runtimePermissionModeState = {
    ...permissionModeState,
    setCurrentPermissionMode: (mode: PermissionMode | undefined) => {
      permissionModeState.setCurrentPermissionMode(mode);
      permissionModeTimestampCommitPending =
        runtimeOverrideInitialSyncComplete && mode !== undefined;
      permissionModeAuthoritativelyAdopted =
        permissionModeAuthoritativelyAdopted
        || (
          runtimeOverrideInitialSyncComplete
          && mode !== undefined
          && mode !== startupSeed.permissionMode
        );
    },
    setCurrentPermissionModeUpdatedAt: (updatedAt: number) => {
      permissionModeState.setCurrentPermissionModeUpdatedAt(updatedAt);
      permissionModeTimestampCommitPending = false;
      permissionModeAuthoritativelyAdopted =
        permissionModeAuthoritativelyAdopted
        || (
          runtimeOverrideInitialSyncComplete
          && updatedAt > 0
          && updatedAt !== startupSeed.permissionModeUpdatedAt
        );
      publishRuntimeOverrides();
    },
  };

  // Ordinary transcript custody is available on Homes without exact metadata publisher authority.
  const runtimeModels = hookRuntime.models;
  let lastObservedModelId: string | null = null;
  const modelChangeSubscription = runtimeModels?.subscribe((snapshot) => {
    if (snapshot.currentModelEvidence !== 'provider_observed') return;
    const modelId = readNonBlankOpaqueIdentifier(snapshot.currentModelId);
    if (!modelId || modelId === lastObservedModelId) return;
    const previousModelId = lastObservedModelId;
    lastObservedModelId = modelId;
    if (!previousModelId) return;
    const name = resolveModelDisplayName({ id: modelId }, snapshot.models ?? []);
    void currentLifecycleSession.enqueueSessionEventCommitted(
      { type: 'message', message: `Model changed to ${name}` }, undefined, { awaitDelivery: false },
    ).catch(() => {
      logger.warn(`${config.uiLogPrefix} Model change event publication failed`);
    });
  });
  const runSessionLoopLifecycleFn = deps.runSessionLoopLifecycleFn ?? (await import('./lifecycle')).runSessionLoopLifecycle;
  lifecycleOwnsConstructionResources = true;
  recordStartupPhase('runtime_controls');
  try {
    await runSessionLoopLifecycleFn({
      readReferenceAction,
      ...(publishOwnerRuntimeFacts ? { publishOwnerRuntimeFacts } : {}),
      readWidgetMentions,
      opts: runtimeOpts,
      config: {
        ...config,
        onStartupSettled: () => {
          config.onStartupSettled?.();
          modelTransitionCoordinator?.markStartupSettled();
        },
        ...(toolNormalizationSource ? { checkpointToolSource: toolNormalizationSource } : {}),
        mcpServerIdentities,
        readSkillDelivery: () => readAppliedSessionSkillDelivery({ current: runnerSkills,
          initialDelivery: sessionRuntimeParams.skills, skillsDelivered }),
        skillUsageAccount: runtimeAuthority.scope === 'account' && runtimeAuthority.accountCredentials
          && readAccountIdFromToken(runtimeAuthority.accountCredentials.token)
          ? { accountId: readAccountIdFromToken(runtimeAuthority.accountCredentials.token)!,
              serverId: currentLifecycleSession.getServerBinding().serverId,
              serverHttpBaseUrl: currentLifecycleSession.getServerBinding().serverUrl }
          : undefined,
        onRuntimeStopReady: (stop) => {
          runtimeStopDelegate = stop;
          dispatchRuntimeStop();
        },
        publishHostRuntimeEvent: (event) => {
          observeAgentRuntimeActivityEvent(event);
          unsubscribeRuntimePublication.observeRuntimeEvent(event);
          if (event.kind === 'turn-start' || event.kind === 'input-accepted') {
            idleCompactionScheduler?.notifyForegroundActivity();
          }
          if (event.kind === 'usage-observed') idleCompactionScheduler?.observeUsage(event);
          if (event.kind === 'usage-observed' && event.context) {
            const allowanceChanged = !sameSessionFollowContextAllowanceUsage(latestSessionContextUsage, event.context);
            latestSessionContextUsage = event.context;
            // A changed allowance can admit deferred optional context for this Session only.
            if (allowanceChanged) sessionFollowWake.publish();
          }
          config.publishHostRuntimeEvent?.(event);
        },
      },
      api,
      session: currentLifecycleSession,
      sessionIsNew: currentLifecycleSession.sessionId === initialSessionId ? sessionIsNew : false,
      runtime,
      hookRuntime,
      terminalRemoteModeLoop: initialTerminalRemoteModeLoop,
      prepareStartupPresentation: async () => {
        if (commitNativeForkOpen) {
          // The opening identity may arrive after the lifecycle attaches its watch.
          const nativeLifetime = runtime.getRuntimeLifetimeSignal?.();
          const signal = nativeLifetime
            ? AbortSignal.any([startupRegistrationLifetime.signal, nativeLifetime])
            : startupRegistrationLifetime.signal;
          await unsubscribeRuntimePublication.waitForProviderSessionIdPublication(null, signal);
          await commitNativeForkOpen();
        }
        const presentation = await createdRuntime.prepareStartupPresentation?.();
        recordStartupPhase('startup_presentation');
        return presentation ?? {
          terminalRemoteModeLoop: initialTerminalRemoteModeLoop ?? null,
          ownsCurrentTerminalDisplay: false,
        };
      },
      capabilitySelection: {
        agent: capabilitySelectionAgentFacts,
        ...(capabilitySelectionInitialOwnerMetadata && readCapabilitySelectionOwnerMetadata && publishOwnerRuntimeFacts
          ? { ownerMetadata: { initial: capabilitySelectionInitialOwnerMetadata, read: readCapabilitySelectionOwnerMetadata,
            publish: publishOwnerRuntimeFacts } } : {}),
        ...(protectedRequesterLaunch?.projection.sessionId === currentLifecycleSession.sessionId && runnerSkills?.selectedIds
          ? { admittedSkillSelection: {
            initial: runnerSkills.selectedIds,
            read: async (signal: AbortSignal, accountChangesCursor?: number) =>
              (await readProtectedSkills('observe', signal, accountChangesCursor)).selectedIds ?? null,
          } } : {}),
        initialSkillRules: runnerSkills?.reach,
        initialMcpRules: runnerMcpReach,
        readMcpRules: () => {
          if (!isSessionOpenAccountCurrent() || !runnerMcpReach) return null;
          const snapshot = readSessionOpenAccountOperation()?.readSnapshot();
          if (snapshot?.mcpServerCatalog?.status !== 'ready' || snapshot.mcpServerCatalog.authority !== 'active') return null;
          const settings = readMcpServersSettingsFromAccountSettings(snapshot);
          return { context: runnerMcpReach.context, settings,
            catalog: { revision: snapshot.mcpServerCatalog.revision, authority: snapshot.mcpServerCatalog.authority },
            mcpPluginItems: runnerMcpReach.mcpPluginItems.map(item => ({ ...item,
              rules: settings.bindings.filter(rule => rule.serverId === item.itemId) })) };
        },
        readSkillRules: () => {
          if (!isSessionOpenAccountCurrent() || !runnerSkills?.reach) return null;
          const snapshot = readSessionOpenAccountOperation()?.readSnapshot();
          if (!snapshot?.promptLibraryCatalog) return null;
          const read = readPromptLibraryCatalogRecordV1({ catalog: snapshot.promptLibraryCatalog, key: 'skill-rules',
            rawSettings: snapshot.source === 'none' ? undefined : snapshot.rawSettings });
          return read.status === 'ready' && read.record.key === 'skill-rules'
            ? { context: runnerSkills.reach.context, rules: read.record.value.rules, featureEnabled: runnerSkills.reach.featureEnabled,
                catalog: { revision: read.revision, authority: read.authority } } : null;
        },
        subscribeAccountSettings: listener => {
          if (protectedRequesterLaunch?.projection.sessionId === currentLifecycleSession.sessionId) {
            return currentLifecycleSession.subscribeProtectedPromptLibraryChange?.(listener) ?? (() => {});
          }
          observeCapabilityAccountSettings = listener;
          return () => { if (observeCapabilityAccountSettings === listener) observeCapabilityAccountSettings = null; };
        },
        ...(protectedRequesterLaunch?.projection.sessionId === currentLifecycleSession.sessionId ? { skillsRunner: {
          readPrepared: (signal: AbortSignal) => readProtectedSkills('reapply', signal),
          runtime: hookRuntime,
          onApplied: recordAppliedSkills,
        } } : runtimeAuthority.scope === 'account' && runtimeAuthority.accountCredentials ? { skillsRunner: {
          readInput: () => ({
            ownerKey: currentLifecycleSession.sessionId, agentId: policyAgentId, machineId, directory: runtimeDirectory,
            sessionMetadata: currentLifecycleSession.getMetadataSnapshot(), credentials: runtimeAuthority.accountCredentials,
            accountSnapshot: readSessionOpenAccountOperation()?.readSnapshot() ?? null,
            operationContext: readSessionOpenAccountOperation(),
            contributes: sessionAgentCatalog, agentHasActionChannel: agentToolsDelivery !== 'unsupported',
            isCurrent: () => getActiveAccountSettingsSnapshot()?.scopeKey === mcpAccountScopeKey
              && getActiveAccountSettingsSnapshotLifetimeToken() === mcpAccountLifetimeToken,
          }),
          runtime: hookRuntime,
          onApplied: recordAppliedSkills,
        } } : {}),
      },
      messageBuffer,
      permissionHandler,
      permissionModeState: runtimePermissionModeState,
      sessionSwapStrategy,
      runtimeDirectory,
      runtimeMetadata,
      machineId,
      memoryRecallGuidanceEnabled,
      policyAgentId,
      agentCatalogEntry: agentToolCapabilities,
      ...(sessionAgentCatalog ? { sessionAgentCatalog } : {}),
      setActiveAgentCompositionToolSelection: (selection) => {
        activeAgentCompositionToolSelection = selection;
      },
      happyMcpServerStop: () => happierMcpServer.stop(),
      reconnectionHandle,
      startupCoordinator: startupCoordinatorStart || startupBootstrapCleanup
        ? {
            start: startupCoordinatorStart,
            cancel: startupBootstrapCancel,
            cleanup: startupBootstrapCleanup,
          }
        : null,
      runtimeState,
      registerProviderAcceptedEffect,
      prepareAcceptedTitleInput: (input) => {
        const credentials = sessionOpenContext.credentials;
        const behavior = resolveFreshSessionSystemPrompt?.readCodingPromptBehavior?.();
        if (!behavior || (credentials && !isSessionOpenAccountCurrent())) return;
        const target = session;
        if (!usesBackgroundSessionTitleV1(behavior, target.getMetadataSnapshot()?.createdAsBot === true)) return;
        const firstPromptOnly = behavior.sessionTitleUpdates === 'background';
        if (firstPromptOnly && (!sessionIsNew || target.sessionId !== initialSessionId || firstBackgroundTitleInputAccepted)) return;
        if (!credentials) {
          // Another person's Session: no Account to ask a model with, so its first message names it.
          if (!firstPromptOnly) return;
          return () => {
            if (firstBackgroundTitleInputAccepted || session !== target) return;
            firstBackgroundTitleInputAccepted = true;
            void nameSessionAfterFirstMessage({ session: target, userText: input.text, startedAt: Date.now() }).catch(() => {
              logger.debug(`${config.uiLogPrefix} Session title from the first message was not stored`);
            });
          };
        }
        const accountId = readAccountIdFromToken(credentials.token);
        if (!accountId || !isSessionTitleInputForAccount(input, accountId, target.getServerIdentityId())) return;
        const signal = startupRegistrationLifetime.signal;
        const isCurrent = () => !signal.aborted && session === target && isSessionOpenAccountCurrent();
        return () => {
          if (!isCurrent() || (firstPromptOnly && firstBackgroundTitleInputAccepted)) return;
          if (firstPromptOnly) firstBackgroundTitleInputAccepted = true;
          void runWithServerHttpBaseUrl(sessionOpenContext.home.serverUrl, async () => {
            await generateBackgroundSessionTitle({ credentials, behavior, metadata: target.getMetadataSnapshot(),
              sessionId: target.sessionId, sessionAgentTargetKey: modelTargetKey, userText: input.text, signal, isCurrent,
              requester: { machineId,
                ...(sessionOpenContext.home.serverId ? { home: { serverId: sessionOpenContext.home.serverId,
                  serverApiUrl: sessionOpenContext.home.serverUrl } } : {}),
                savedSecretOperationContext: readSessionOpenAccountOperation(),
                actionRequestAttributionV1: input.actionRequestAttributionV1 } });
          }).catch(() => {
            if (isCurrent()) logger.debug(`${config.uiLogPrefix} Background Session title generation did not complete`);
          });
        };
      },
      resolveSessionRolePromptContext,
      resolveFreshSessionSystemPrompt,
      prepareSessionRolePromptPolicy,
      setAbortRequestedCallback: (callback, readSignal) => {
        abortRequestedCallback = callback;
        readHostTurnAbortSignal = readSignal;
      },
      transitionModelSelection: async (
        selection,
        source,
        runWithActiveSelection,
        restartRuntime,
      ) =>
        await modelTransitionCoordinator!.submit(selection, {
          source,
          ...(source === 'prompt' && runWithActiveSelection
            ? { runWithActiveSelection }
            : {}),
          ...(source === 'prompt' && restartRuntime ? { restartRuntime } : {}),
        }),
      readActiveModelSelection: () => modelTransitionCoordinator!.readEffectiveModelSelection(),
      readArmedModelSelection: () => modelTransitionCoordinator!.readArmedSelection(),
      commitRouteModelTransitionDivider: (localId, change, signal) =>
        currentLifecycleSession.commitRouteModelTransitionDivider(localId, {
          v: 2, kind: 'route_model', agentId: policyAgentId, ...change,
        }, signal),
      deps: {
        ...(deps.sessionLoopLifecycleDeps ?? {}),
        daemonTurnContributionsBridge,
        cleanupBackendRunResourcesFn: deps.cleanupBackendRunResourcesFn ?? deps.sessionLoopLifecycleDeps?.cleanupBackendRunResourcesFn,
        createRuntimeOverrideSynchronizersFn: deps.createRuntimeOverrideSynchronizersFn ?? deps.sessionLoopLifecycleDeps?.createRuntimeOverrideSynchronizersFn,
        registerRunnerTerminationHandlersFn: deps.registerRunnerTerminationHandlersFn ?? deps.sessionLoopLifecycleDeps?.registerRunnerTerminationHandlersFn,
        sendReadyWithPushNotificationFn: deps.sendReadyWithPushNotificationFn ?? deps.sessionLoopLifecycleDeps?.sendReadyWithPushNotificationFn,
        registerKillSessionHandlerFn: deps.registerKillSessionHandlerFn ?? deps.sessionLoopLifecycleDeps?.registerKillSessionHandlerFn,
        renderFn: deps.renderFn ?? deps.sessionLoopLifecycleDeps?.renderFn,
        startRemoteModeStaticControlFn: deps.startRemoteModeStaticControlFn ?? deps.sessionLoopLifecycleDeps?.startRemoteModeStaticControlFn,
        remoteOnlyTerminalDisplayComponent: deps.remoteOnlyTerminalDisplayComponent ?? deps.sessionLoopLifecycleDeps?.remoteOnlyTerminalDisplayComponent,
        onBeforeSessionClose: async (params) => {
          startupRegistrationLifetime.abort();
          // Let the journal take custody before the Session client closes.
          await publishStartupSkillNotices?.();
          modelChangeSubscription?.dispose();
          await runtimeModelsPublisher?.stopAndDrain();
          await runtimeModesPublisher?.stopAndDrain();
          await deps.sessionLoopLifecycleDeps?.onBeforeSessionClose?.(params);
        },
        runPermissionModePromptLoopFn: async (loopParams) => {
          void publishStartupSkillNotices?.();
          await (deps.runPermissionModePromptLoopFn ?? runPermissionModePromptLoop)({
            ...loopParams,
            inputConsumer,
            uploadWorkspace,
            prepareHostContext: effectivePrepareHostContext,
          });
        },
      },
      initialResumeId,
      onStrictInitialResumeFailure: async ({ resumeId, error }) => {
        if (isAgentNativeResumeIdentityMismatchError(error)) {
          await invalidateTrackedNativeReturnIdentity(resumeId);
        }
      },
    });
  } finally {
    modelChangeSubscription?.dispose();
    idleCompactionScheduler?.dispose();
    await modelTransitionCoordinator.dispose();
    modelTransitionOwnerCurrent = false;
    modelTransitionCoordinator = null;
    unbindProviderInputOutcome();
    clearAcceptedEffects();
    currentLifecycleSession.setSessionRuntimeControls(null);
    config.onAfterStart = originalOnAfterStart;
    sessionStateMetadataObserver.dispose();
    disposeRuntimeModelsPublisher();
    unsubscribeExecutionRunActivity?.();
    runtimeActivityProjection?.dispose();
    unsubscribePendingQueueDeliveryTiming();
    unsubscribeSessionLiveWork();
    unsubscribeRuntimePublication();
    await publishStartupSkillNotices?.();
    if (!startupCoordinatorStart) {
      await startupBootstrapCleanup?.();
    }
  }
  } catch (error) {
    modelTransitionRpc.settle(null);
    if (runtimeStopRequested) rejectRuntimeStop(error);
    let preparationFailurePublished = false;
    let waitingInputsHeld = false;
    const metadataPublicationPending = error instanceof Error && 'code' in error
      && error.code === 'metadata_tuple_ambiguous';
    const retryPreparationInReplacementRunner = metadataPublicationPending
      || readHttpStatus(error) !== null
      || isRetryableAccountEncryptionCurrentnessError(error)
      || isRetryableMcpServerCatalogUnavailableError(error)
      || (error instanceof Error && error.cause instanceof HomeReadPreparationError);
    if (!lifecycleOwnsConstructionResources) {
      await publishStartupSkillNotices?.();
      if (hostOwnsSessionConstructionCleanup) {
        const startupIssue = !runtimeStopRequested ? classifyPrimarySessionRuntimeIssue({
          cause: 'session_error', error: startupInputRefusal ?? error, provider: policyAgentId, startupPhase: 'client_start',
        }) : null;
        if (!runtimeStopRequested) logger.infoFile(`${config.uiLogPrefix} Session construction failed`, {
          sessionId: session.sessionId,
          phase: startupPhase,
          ...readSessionPreparationFailureDiagnostic(error),
          ...(startupIssue?.failureCause ? { failureCause: startupIssue.failureCause } : {}),
        });
        // Typed Home admission refusals happen before a provider turn exists.
        // A synthetic failed turn here would replay on a later admitted start.
        const startupAdmissionRefusal = error instanceof SessionRuntimeActivitySnapshotRejectedError;
        const deferredFailureProjection: { afterInput?: () => Promise<void> } = {};
        if (startupIssue && !startupInputRefusal && !startupAdmissionRefusal) {
          const preparationPending = startupIssue.code === 'preparation_pending'
            && startupIssue.source === 'dependency_failure';
          const retainPendingForReplacement = constructedRuntimeForConstructionCleanup !== null
            && preparationPending && retryPreparationInReplacementRunner;
          // Construction failures happen after Session custody but before the live
          // loop can own a turn. Publish through the same canonical lifecycle owner
          // before releasing durable delivery so the Session cannot become an
          // unexplained offline row with retained input.
          const projectFailure = createRuntimeFailureTranscriptProjector({
            session, provider: config.agentMessageType, providerName: config.providerName,
          });
          await createSessionTurnLifecycle({ session, agentId: policyAgentId,
            // No message began this turn: a waiting one is refused by its own settlement below.
            readTurnFacts: () => stampTurnFacts({ sessionWorkDepth: session.getWorkDepth?.() ?? 0, hostContextOnly: true }),
            onAcceptedTurnFailure: async (event, issue) => {
              const project = async () => {
                try { await projectFailure(event, { issue }); }
                catch {
                  // Unavailable history custody must not mask the original startup
                  // failure or prevent releasing construction resources.
                  logger.infoFile(`${config.uiLogPrefix} Startup failure transcript could not be retained`, {
                    sessionId: session.sessionId, failureCode: issue.code,
                  });
                }
              };
              // After a successful open, transient Home preparation failure
              // leaves the original Pending for the replacement runner.
              if (startupPhase === 'agent_runtime_open' && serveRefusedStartupInputs && !retainPendingForReplacement) {
                // The caller can offer its original only after Session creation.
                // Publish failed status now; order the transcript after that input.
                deferredFailureProjection.afterInput = project;
              } else await project();
            },
          }).failTurn({
            issue: startupIssue,
            allocateWhenIdle: true,
          });
          preparationFailurePublished = preparationPending;
        }
        // A refusal wakes the daemon's exact-runner Stop owner. Put the failed
        // turn in the Session's durable delivery path before sending it.
        await reportNativeStartupFailure?.();
        // A proven native-open refusal precedes input admission. Its startup
        // operation and Pending outcome carry the failure; allocating a turn
        // here can leave a phantom begin when exact-runner Stop retires us.
        const retireAfterInput = deferredFailureProjection.afterInput !== undefined;
        if (retireAfterInput && startupIssue) startupInputRefusal = { code: startupIssue.code, severity: 'error' };
        if (startupInputRefusal && await terminalizeBeforeAgentAdmission()) return;
        if (startupInputRefusal && serveRefusedStartupInputs && !runtimeStopRequested) {
          const providerRefusal = ProviderErrorCodeV1Schema.safeParse(startupInputRefusal.code);
          const retryable = retireAfterInput && !isAgentSessionContinuationUnreachableError(error)
            && !isPersonMustActStartRefusal(startupInputRefusal.code)
            && (!providerRefusal.success || createProviderErrorV1(providerRefusal.data).retryable);
          const serving = serveRefusedStartupInputs(startupInputRefusal, retireAfterInput, retryable).then(async served => {
            waitingInputsHeld = served === 'held';
            if (served === 'refused') {
              // Outcome normalization starts the canonical Pending settlement.
              // Drain its existing writes before retiring this failed receiver.
              await session.flush();
            }
            // With no admitted original, the refusal still needs its transcript
            // projection before construction cleanup withdraws durable delivery.
            await deferredFailureProjection.afterInput?.();
          });
          runtimeStopDelegate = async () => {
            startupRegistrationLifetime.abort();
            session.prepareForClose();
            try { await serving; }
            finally {
              await session.endSessionAndClose();
              await cleanupFailedConstruction(false);
            }
          };
          dispatchRuntimeStop();
          try { await serving; }
          finally {
            if (runtimeStopRequested) await runtimeStopDispatchPromise;
            else await cleanupFailedConstruction(false);
          }
          if (runtimeStopRequested) {
            return;
          }
        }
        await cleanupFailedConstruction(
          isAgentSessionContinuationUnreachableError(error),
        );
      } else {
        try {
          await startupBootstrapCleanup?.();
        } catch {
          logger.debug(
            `${config.uiLogPrefix} Failed to clean up startup bootstrap after deferred startup failure (non-fatal)`,
            { error: 'deferred_startup_bootstrap_cleanup_failed' },
          );
        }
      }
    }
    // Required context can become unavailable before a native runtime exists.
    // Keep the existing disposition for other typed preparation refusals.
    // A transient Home read needs a nonzero process exit so the daemon's existing
    // respawn policy can consume preparation_pending and retain the initial input.
    if (preparationFailurePublished && !retryPreparationInReplacementRunner) return;
    // Every waiting message stands behind one only the person can send again. Starting over by
    // ourselves would only fail and report the same once more, so this runner ends quietly.
    if (waitingInputsHeld && !isAgentSessionContinuationUnreachableError(error)) return;
    throw error;
  }
  } finally {
    disposeSessionFollowWake?.();
    workerUpdatePublication?.dispose();
    startupRegistrationLifetime.abort();
    await sessionAccountRuntime?.dispose();
    disposeAgentSessionRealtimeVoiceRpc?.();
  }
}

function runtimeContextMetadataFallback(
  metadata: Metadata,
  session: ApiSessionClient,
): Metadata {
  const snapshot = session.getMetadataSnapshot();
  return snapshot ?? metadata;
}

function createCanonicalHostSessionRuntimeRunOptions(
  opts: HostSessionRuntimeRunOptions,
): CanonicalHostSessionRuntimeRunOptions & Readonly<{ launchControlMetadata: SessionLaunchControlMetadata }> {
  const parsedAgentTarget = opts.backendTarget
    ? AgentExecutionTargetV1Schema.safeParse(opts.backendTarget)
    : null;
  return {
    credentials: opts.credentials,
    ...(opts.admittedMachineId !== undefined ? { admittedMachineId: opts.admittedMachineId } : {}),
    ...(opts.initialAccess !== undefined ? { initialAccess: opts.initialAccess } : {}),
    ...(opts.primaryTeamId !== undefined ? { primaryTeamId: opts.primaryTeamId } : {}),
    ...(opts.teamCredentialBindings !== undefined ? { teamCredentialBindings: opts.teamCredentialBindings } : {}),
    ...(opts.sessionCreationTag
      ? { sessionCreationTag: SessionCreationTagV1Schema.parse(opts.sessionCreationTag) }
      : {}),
    ...(opts.sessionCreationCorrespondence
      ? { sessionCreationCorrespondence: SessionCreationCorrespondenceV1Schema.parse(opts.sessionCreationCorrespondence) }
      : {}),
    ...(opts.placementOrigin
      ? { placementOrigin: MachinePoolSelectionOriginV1Schema.parse(opts.placementOrigin) }
      : {}),
    ...(typeof opts.initialTitle === 'string' && opts.initialTitle.trim().length > 0
      ? { initialTitle: opts.initialTitle.trim() }
      : {}),
    directory: opts.directory,
    ...(opts.backendTarget
      ? {
          backendTarget: parsedAgentTarget?.success
            ? parsedAgentTarget.data
            : readBackendTargetRefV2(BackendTargetRefV2InputSchema.parse(opts.backendTarget)),
        }
      : {}),
    startedBy: opts.startedBy,
    terminalRuntime: opts.terminalRuntime ?? null,
    startingMode: opts.startingMode,
    permissionMode: opts.permissionMode,
    permissionModeUpdatedAt: opts.permissionModeUpdatedAt,
    sessionModeId: typeof opts.sessionModeId === 'string' ? opts.sessionModeId.trim() || undefined : undefined,
    sessionModeUpdatedAt: opts.sessionModeUpdatedAt,
    ...(opts.modelSelection ? { modelSelection: SessionModelSelectionSchema.parse(opts.modelSelection) } : {}),
    existingSessionId: opts.existingSessionId,
    ...(opts.sessionAttachFilePath ? { sessionAttachFilePath: opts.sessionAttachFilePath } : {}),
    ...(opts.sessionAttachSecret ? { sessionAttachSecret: opts.sessionAttachSecret } : {}),
    resume: opts.resume,
    accountSettingsContext: opts.accountSettingsContext ?? null,
    ...(opts.environmentVariables ? { environmentVariables: { ...opts.environmentVariables } } : {}),
    ...(opts.unsetEnvironmentVariables
      ? { unsetEnvironmentVariables: normalizeUnsetEnvKeys(opts.unsetEnvironmentVariables) }
      : {}),
    ...(opts.resolveLateEnvironment
      ? { resolveLateEnvironment: opts.resolveLateEnvironment }
      : {}),
    launchControlMetadata: opts.launchControlMetadata ?? captureSessionLaunchControlMetadata({
      explicitEnvironment: opts.environmentVariables ?? null,
    }),
  };
}
